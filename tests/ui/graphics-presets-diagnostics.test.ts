import { describe, expect, it } from 'vitest';
import { resolveGraphics } from '@/game/GraphicsController';
import { DEFAULT_GRAPHICS, GRAPHICS_PRESETS, loadSettings, sanitizeGraphics, saveSettings, withGraphicsChange, withPreset } from '@/game/settingsModel';
import { buildDiagnostics } from '@/ui/renderDiagnostics';

const vp = (cssWidth: number, cssHeight: number, maxBufferEdge = 8192) => ({ cssWidth, cssHeight, maxBufferEdge });

describe('graphics presets', () => {
  it('offers Ultra and Cinematic with concrete values', () => {
    const u = withPreset(DEFAULT_GRAPHICS, 'ultra', 'medium');
    const c = withPreset(DEFAULT_GRAPHICS, 'cinematic', 'medium');
    expect(u.preset).toBe('ultra'); expect(u.shadows).toBe(true);
    expect(c.preset).toBe('cinematic'); expect(c.targetHeight).toBe(2160);
    expect(c.renderDistance).toBeGreaterThan(u.renderDistance);
  });
  it('editing a value turns any preset into custom', () => {
    expect(withGraphicsChange(withPreset(DEFAULT_GRAPHICS, 'ultra', 'medium'), { shadows: false }).preset).toBe('custom');
  });
  it('sanitises unknown presets, bad target heights and out-of-range scale', () => {
    const g = sanitizeGraphics({ preset: 'bogus', targetHeight: 999, renderScale: 9 });
    expect(g.preset).toBe('auto'); expect(g.targetHeight).toBe(0); expect(g.renderScale).toBe(2);
  });
  it('keeps old saved settings (no targetHeight) loading with defaults', () => {
    const store = new Map<string, string>();
    store.set('emberwake.settings.v2', JSON.stringify({ graphics: { preset: 'high', renderDistance: 6, renderScale: 1.15 } }));
    const s = loadSettings({ getItem: (k) => store.get(k) ?? null });
    expect(s.graphics.preset).toBe('high'); expect(s.graphics.targetHeight).toBe(0);
  });
  it('persists the new preset round-trip', () => {
    const store = new Map<string, string>();
    const all = loadSettings(null);
    saveSettings({ setItem: (k, v) => void store.set(k, v) }, { ...all, graphics: withPreset(all.graphics, 'cinematic', 'medium') });
    expect(loadSettings({ getItem: (k) => store.get(k) ?? null }).graphics.preset).toBe('cinematic');
  });
  it('every concrete preset stays inside sanitiser limits', () => {
    for (const p of Object.values(GRAPHICS_PRESETS)) expect(sanitizeGraphics({ ...p, preset: 'custom' })).toMatchObject({ renderDistance: p.renderDistance, renderScale: p.renderScale });
  });
});

describe('render target resolution', () => {
  it('reaches a real 3840x2160 buffer on a 1920x1080 CSS viewport at dpr 1', () => {
    const r = resolveGraphics({ ...DEFAULT_GRAPHICS, targetHeight: 2160 }, 1, false, vp(1920, 1080));
    expect(r.bufferWidth).toBe(3840); expect(r.bufferHeight).toBe(2160); expect(r.targetReached).toBe(true);
  });
  it('reports NOT reached when the GPU edge limit is smaller', () => {
    const r = resolveGraphics({ ...DEFAULT_GRAPHICS, targetHeight: 2160 }, 1, false, vp(1920, 1080, 2048));
    expect(r.targetReached).toBe(false); expect(r.bufferWidth).toBeLessThanOrEqual(2048);
  });
  it('never applies a 4K target in mobile mode', () => {
    const r = resolveGraphics({ ...DEFAULT_GRAPHICS, targetHeight: 2160, mobileMode: true }, 3, true, vp(900, 400));
    expect(r.targetHeight).toBe(0); expect(r.bufferWidth).toBeLessThanOrEqual(900 * 3 * 0.85 + 1);
  });
  it('without a target it keeps the previous dpr x scale behaviour', () => {
    const r = resolveGraphics({ ...DEFAULT_GRAPHICS, renderScale: 1 }, 2, false, vp(1000, 500));
    expect(r.pixelRatio).toBe(2); expect(r.bufferWidth).toBe(2000);
  });
});

describe('render diagnostics', () => {
  const base = { screenWidth: 1920, screenHeight: 1080, devicePixelRatio: 1, cssWidth: 1920, cssHeight: 1080, fps: 60, frameMs: 16.7, drawCalls: 120, triangles: 90000, heapMb: null };
  it('flags 4K only when the buffer is really 3840x2160', () => {
    expect(buildDiagnostics({ ...base, bufferWidth: 3840, bufferHeight: 2160 }).is4K).toBe(true);
    expect(buildDiagnostics({ ...base, bufferWidth: 2560, bufferHeight: 1440 }).is4K).toBe(false);
  });
  it('reports actual render resolution and scale, not a label', () => {
    const d = buildDiagnostics({ ...base, bufferWidth: 1536, bufferHeight: 864 });
    expect(d.renderResolution).toBe('1536×864'); expect(d.renderScale).toBeCloseTo(0.8, 2);
    expect(d.lines.join('\n')).toContain('calls 120');
    expect(d.lines.join('\n')).toContain('heap n/a');
  });
  it('handles a zero-size viewport safely', () => {
    expect(buildDiagnostics({ ...base, cssWidth: 0, cssHeight: 0, bufferWidth: 0, bufferHeight: 0 }).renderScale).toBe(0);
  });
});
