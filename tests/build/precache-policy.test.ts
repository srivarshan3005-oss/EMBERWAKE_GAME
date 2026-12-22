import { describe, expect, it } from 'vitest';
import { shouldPrecache } from '../../tools/precachePolicy';

describe('service-worker precache policy', () => {
  it('precaches the app shell and hashed build output', () => {
    for (const f of ['index.html', 'assets/index-abc123.js', 'assets/three-abc.js', 'manifest.webmanifest', 'icons/icon-192.png']) expect(shouldPrecache(f)).toBe(true);
  });
  it('never precaches the optional rigged-character models or the KTX2 transcoder (cached at runtime instead)', () => {
    for (const f of ['models/characters/mannequin_medium.glb', 'models/characters/anim_tools.glb', 'models/characters/original/anim_tools.glb', 'models/characters/LICENSE-KayKit-CC0.txt', 'basis/basis_transcoder.wasm', 'basis/basis_transcoder.js']) expect(shouldPrecache(f)).toBe(false);
  });
  it('skips housekeeping files', () => {
    for (const f of ['sw.js', 'precache.json', 'assets/index.js.map', '.nojekyll']) expect(shouldPrecache(f)).toBe(false);
  });
});
