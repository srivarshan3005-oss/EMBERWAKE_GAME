import { describe, expect, it } from 'vitest';
import { resolveToonEnabled } from '../../src/engine/ToonPost';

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
});
