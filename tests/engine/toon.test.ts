import { describe, expect, it } from 'vitest';
import { aoResolutionScale, resolveAoEnabled, resolveToonEnabled } from '../../src/engine/ToonPost';

describe('resolveToonEnabled', () => {
  it('is on by default for medium and high quality', () => {
    expect(resolveToonEnabled('', 'medium')).toBe(true);
    expect(resolveToonEnabled('', 'high')).toBe(true);
  });
  it('is off by default on low quality to protect weak devices', () => {
    expect(resolveToonEnabled('', 'low')).toBe(false);
  });
  it('?style=classic always disables it', () => {
    expect(resolveToonEnabled('?style=classic', 'high')).toBe(false);
  });
  it('?style=anime forces it on even at low quality', () => {
    expect(resolveToonEnabled('?style=anime', 'low')).toBe(true);
  });
  it('follows the Settings style when no URL parameter is given', () => {
    expect(resolveToonEnabled('', 'high', 'realistic')).toBe(false);
    expect(resolveToonEnabled('', 'low', 'anime')).toBe(true);
    expect(resolveToonEnabled('', 'medium', 'auto')).toBe(true);
  });
  it('lets the URL parameter beat the Settings style', () => {
    expect(resolveToonEnabled('?style=classic', 'high', 'anime')).toBe(false);
    expect(resolveToonEnabled('?style=realistic', 'high', 'anime')).toBe(false);
    expect(resolveToonEnabled('?style=anime', 'high', 'realistic')).toBe(true);
  });
});

describe('resolveAoEnabled', () => {
  it('only runs when requested and on the High tier (Ultra and Cinematic are High-tier presets)', () => {
    expect(resolveAoEnabled(true, 'high')).toBe(true);
    expect(resolveAoEnabled(true, 'medium')).toBe(false);
    expect(resolveAoEnabled(true, 'low')).toBe(false);
    expect(resolveAoEnabled(false, 'high')).toBe(false);
  });
});

describe('aoResolutionScale', () => {
  it('is full size up to 1440 px tall and for any size when Ultra/Cinematic was chosen', () => {
    expect(aoResolutionScale(720, false)).toBe(1);
    expect(aoResolutionScale(1080, false)).toBe(1);
    expect(aoResolutionScale(1440, false)).toBe(1);
    expect(aoResolutionScale(2160, true)).toBe(1);
  });
  it('drops to half resolution on a 4K buffer unless Ultra/Cinematic was chosen', () => {
    expect(aoResolutionScale(2160, false)).toBe(0.5);
  });
});
