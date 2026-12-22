import { describe, expect, it } from 'vitest';
import { DEFAULT_RENDER_PREFS, sanitizeRenderPrefs, setRenderPrefs, getRenderPrefs, initRenderPrefs } from '@/game/renderPrefs';
import { runtimeSettings } from '@/config/runtimeSettings';

describe('render prefs: visual style and ambient occlusion', () => {
  it('default to the original behaviour', () => {
    expect(DEFAULT_RENDER_PREFS.style).toBe('auto');
    expect(DEFAULT_RENDER_PREFS.ambientOcclusion).toBe(false);
  });
  it('accept known values and reject junk, and old saves without the new keys still load', () => {
    expect(sanitizeRenderPrefs({ style: 'realistic', ambientOcclusion: true })).toMatchObject({ style: 'realistic', ambientOcclusion: true });
    expect(sanitizeRenderPrefs({ style: 'neon', ambientOcclusion: 'yes' })).toMatchObject({ style: 'auto', ambientOcclusion: false });
    expect(sanitizeRenderPrefs({ premium: 'ultra', targetHeight: 1440 })).toMatchObject({ premium: 'ultra', targetHeight: 1440, style: 'auto', ambientOcclusion: false });
    expect(sanitizeRenderPrefs(null)).toEqual({ ...DEFAULT_RENDER_PREFS });
  });
  it('publish to the live runtime values the renderer reads', () => {
    initRenderPrefs(null);
    setRenderPrefs({ style: 'anime', ambientOcclusion: true }, null);
    expect(getRenderPrefs().style).toBe('anime');
    expect(runtimeSettings.visualStyle).toBe('anime');
    expect(runtimeSettings.ambientOcclusion).toBe(true);
    expect(runtimeSettings.aoFullResolution).toBe(false); // standard preset
    setRenderPrefs({ style: 'auto', ambientOcclusion: false }, null);
  });
});
