import { afterEach, describe, expect, it } from 'vitest';
import { runtimeSettings } from '@/config/runtimeSettings';
import { GraphicsController, type GraphicsDeps } from '@/engine/GraphicsController';
import { DEFAULT_RENDER_PREFS, getRenderPrefs, initRenderPrefs, loadRenderPrefs, onRenderPrefsChanged, sanitizeRenderPrefs, setRenderPrefs } from '@/game/renderPrefs';
import { renderTargetRatio } from '@/game/renderTarget';

class Mem { map = new Map<string, string>(); getItem(k: string) { return this.map.get(k) ?? null; } setItem(k: string, v: string) { this.map.set(k, v); } }

function rig(opts: { quality?: 'low' | 'medium' | 'high'; width?: number; height?: number; maxEdge?: number; touch?: boolean; dpr?: number } = {}) {
  const ratios: number[] = [];
  const events: unknown[] = [];
  const deps = {
    render: { scene: { traverse: () => undefined }, camera: { far: 0, updateProjectionMatrix: () => undefined }, renderer: { setPixelRatio: (r: number) => { ratios.push(r); }, shadowMap: { enabled: false } } },
    config: { quality: opts.quality ?? 'high', shadows: false },
    events: { emit: (...a: unknown[]) => { events.push(a); } },
    devicePixelRatio: () => opts.dpr ?? 1,
    viewport: () => ({ cssWidth: opts.width ?? 1920, cssHeight: opts.height ?? 1080, maxBufferEdge: opts.maxEdge ?? 8192 }),
    isTouch: () => opts.touch ?? false,
  } as unknown as GraphicsDeps;
  return { gfx: new GraphicsController(deps), ratios, camera: (deps.render as unknown as { camera: { far: number } }).camera };
}

afterEach(() => { setRenderPrefs({ ...DEFAULT_RENDER_PREFS }, new Mem()); });

describe('render target maths', () => {
  it('computes a 4K buffer from a 1080p viewport', () => {
    expect(renderTargetRatio(2160, 1920, 1080, 8192)).toMatchObject({ pixelRatio: 2, bufferWidth: 3840, bufferHeight: 2160, reached: true });
  });
  it('reports not reached under a GPU edge limit', () => {
    const r = renderTargetRatio(2160, 1920, 1080, 2048);
    expect(r.reached).toBe(false); expect(r.bufferWidth).toBeLessThanOrEqual(2048);
  });
  it('ignores invalid input', () => {
    expect(renderTargetRatio(0, 1920, 1080, 4096).reached).toBe(true);
    expect(renderTargetRatio(2160, 0, 0, 4096).reached).toBe(false);
  });
});

describe('render preferences', () => {
  it('sanitises junk and defaults', () => {
    expect(sanitizeRenderPrefs({ premium: 'x', targetHeight: 7 })).toEqual(DEFAULT_RENDER_PREFS);
    expect(sanitizeRenderPrefs(null)).toEqual(DEFAULT_RENDER_PREFS);
  });
  it('persists, reloads and publishes to the live runtime values', () => {
    const store = new Mem();
    setRenderPrefs({ premium: 'cinematic', targetHeight: 2160 }, store);
    expect(runtimeSettings.renderTargetHeight).toBe(2160); expect(runtimeSettings.viewDistanceBonus).toBe(2);
    expect(loadRenderPrefs(store)).toEqual({ premium: 'cinematic', targetHeight: 2160, style: 'auto', ambientOcclusion: false });
    setRenderPrefs({ ...DEFAULT_RENDER_PREFS }, new Mem());
    initRenderPrefs(store);
    expect(getRenderPrefs().premium).toBe('cinematic'); expect(runtimeSettings.renderTargetHeight).toBe(2160);
  });
  it('survives corrupt stored JSON', () => {
    const store = new Mem(); store.setItem('emberwake.render.v1', '{not json');
    expect(loadRenderPrefs(store)).toEqual(DEFAULT_RENDER_PREFS);
  });
  it('notifies subscribers and unsubscribes cleanly', () => {
    let n = 0; const off = onRenderPrefsChanged(() => { n++; });
    setRenderPrefs({ premium: 'ultra' }, new Mem()); off(); setRenderPrefs({ premium: 'cinematic' }, new Mem());
    expect(n).toBe(1);
  });
});

describe('live GraphicsController with render preferences', () => {
  it('grants a real 3840x2160 buffer on the High tier when the device allows it', () => {
    setRenderPrefs({ premium: 'cinematic', targetHeight: 2160 }, new Mem());
    const { gfx } = rig();
    gfx.setTier('high');
    expect(runtimeSettings.renderReadout).toMatchObject({ bufferWidth: 3840, bufferHeight: 2160, targetReached: true });
    expect(gfx.profile.viewDistanceChunks).toBe(8);
  });
  it('says NOT reached when a device limit shrinks the buffer', () => {
    setRenderPrefs({ targetHeight: 2160 }, new Mem());
    const { gfx } = rig({ maxEdge: 2048 });
    gfx.setTier('high');
    expect(runtimeSettings.renderReadout.targetReached).toBe(false);
    expect(runtimeSettings.renderReadout.bufferWidth).toBeLessThanOrEqual(2048);
  });
  it('ignores the target and bonus on lower tiers and touch devices', () => {
    setRenderPrefs({ premium: 'cinematic', targetHeight: 2160 }, new Mem());
    const low = rig({ quality: 'low' }); low.gfx.setTier('low');
    expect(runtimeSettings.renderReadout.targetHeight).toBe(0); expect(low.gfx.profile.viewDistanceChunks).toBe(3);
    const touch = rig({ touch: true }); touch.gfx.setTier('high');
    expect(runtimeSettings.renderReadout.targetHeight).toBe(0);
  });
  it('follows preference changes through refresh() and drops back when cleared', () => {
    const { gfx } = rig(); gfx.setTier('high');
    const before = runtimeSettings.renderReadout.bufferWidth;
    setRenderPrefs({ targetHeight: 2160 }, new Mem()); gfx.refresh();
    expect(runtimeSettings.renderReadout.bufferWidth).toBe(3840);
    setRenderPrefs({ targetHeight: 0 }, new Mem()); gfx.refresh();
    expect(runtimeSettings.renderReadout.bufferWidth).toBe(before);
  });
  it('reports a target as not met once adaptive scaling lowers the resolution', () => {
    setRenderPrefs({ targetHeight: 2160 }, new Mem());
    const { gfx } = rig(); gfx.setTier('high');
    (gfx as unknown as { resolutionScale: number }).resolutionScale = 0.8; gfx.refresh();
    expect(runtimeSettings.renderReadout.targetReached).toBe(false);
    expect(runtimeSettings.renderReadout.bufferWidth).toBe(3072);
  });
});

describe('GraphicsController robustness', () => {
  it('still applies a tier when the renderer cannot report its viewport', () => {
    setRenderPrefs({ targetHeight: 2160 }, new Mem());
    const { gfx, ratios } = rig();
    (gfx as unknown as { deps: { viewport?: () => undefined } }).deps.viewport = () => undefined;
    expect(() => gfx.setTier('high')).not.toThrow();
    expect(ratios.length).toBeGreaterThan(0);
    expect(runtimeSettings.renderReadout.targetReached).toBe(false);
  });
});
