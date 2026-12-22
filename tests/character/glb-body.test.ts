import * as THREE from 'three';
import { afterEach, describe, expect, it } from 'vitest';
import { GlbCharacterBody } from '@/character/glb/GlbCharacterBody';
import { loadGlbCharacterAssets, resetGlbCharacterAssetCache, type GlbCharacterAssets } from '@/character/glb/GlbAssets';
import { createAvatar, useGlbBodies } from '@/character/avatarFactory';
import { IDLE_INPUT } from '@/character/animation';
import { PlayerAvatar } from '@/player/PlayerAvatar';

/** A tiny fake rig: 12 chained bones named like the mannequin plus the two clips the loader insists on. */
function fakeGltf(clipNames: string[] = ['Idle_A', 'Walking_A', 'Running_A']) {
  const root = new THREE.Group();
  let parent: THREE.Object3D = root;
  const names = ['root', 'hips', 'spine', 'chest', 'head', 'upperarm.l', 'lowerarm.l', 'hand.l', 'upperarm.r', 'lowerarm.r', 'hand.r', 'upperleg.l'];
  for (const n of names) { const b = new THREE.Bone(); b.name = n; parent.add(b); parent = n === 'head' ? parent.parent! : b; }
  const clips = clipNames.map((n) => new THREE.AnimationClip(n, 1, [new THREE.QuaternionKeyframeTrack('hips.quaternion', [0, 1], [0, 0, 0, 1, 0, 0, 0, 1]), new THREE.VectorKeyframeTrack('missing_bone.position', [0, 1], [0, 0, 0, 0, 0, 0])]));
  return { scene: root, animations: clips };
}

afterEach(() => resetGlbCharacterAssetCache());

describe('GLB character pipeline', () => {
  it('strips animation tracks that target bones the model does not have', async () => {
    const a = await loadGlbCharacterAssets({ baseUrl: 'x/', loadGltf: async () => fakeGltf() });
    const idle = a.clips.get('Idle_A')!;
    expect(idle.tracks.map((t) => t.name)).toEqual(['hips.quaternion']);
  });

  it('rejects (and caches the rejection) when the download fails or times out', async () => {
    let calls = 0;
    const opts = { baseUrl: 'x/', loadGltf: async () => { calls++; throw new Error('offline'); } };
    await expect(loadGlbCharacterAssets(opts)).rejects.toThrow('offline');
    const first = calls;
    await expect(loadGlbCharacterAssets(opts)).rejects.toThrow('offline');
    expect(calls).toBe(first); // no retry loop
    resetGlbCharacterAssetCache();
    await expect(loadGlbCharacterAssets({ baseUrl: 'x/', timeoutMs: 20, loadGltf: () => new Promise(() => undefined) })).rejects.toThrow('timed out');
  });

  it('falls back to the original uncompressed files when the compressed ones fail to load', async () => {
    const urls: string[] = [];
    const a = await loadGlbCharacterAssets({ baseUrl: 'models/characters/', loadGltf: async (url) => { urls.push(url); if (!url.includes('/original/')) throw new Error('decoder missing'); return fakeGltf(); } });
    expect(a.clips.has('Idle_A')).toBe(true);
    expect(urls.some((u) => u.startsWith('models/characters/original/'))).toBe(true);
  });

  it('rejects a model without a skeleton or an incomplete animation set', async () => {
    await expect(loadGlbCharacterAssets({ baseUrl: 'x/', loadGltf: async () => ({ scene: new THREE.Group(), animations: [] }) })).rejects.toThrow('skeleton');
    resetGlbCharacterAssetCache();
    await expect(loadGlbCharacterAssets({ baseUrl: 'x/', loadGltf: async () => fakeGltf(['Idle_A']) })).rejects.toThrow('incomplete');
  });

  it('falls back to the procedural body when loading fails, and keeps working', async () => {
    const body = new GlbCharacterBody({}, () => Promise.reject(new Error('no network')));
    await Promise.resolve(); await Promise.resolve();
    expect(body.glbState).toBe('failed');
    expect(() => { body.step(0.016, { ...IDLE_INPUT }); body.setHeld('axe'); body.petrify(0x888888); body.dispose(); }).not.toThrow();
  });

  it('switches to the skinned body once assets arrive, animates, petrifies and disposes cleanly', async () => {
    const assets: GlbCharacterAssets = await loadGlbCharacterAssets({ baseUrl: 'x/', loadGltf: async () => fakeGltf() });
    const body = new GlbCharacterBody({}, async () => assets);
    await Promise.resolve(); await Promise.resolve(); await Promise.resolve();
    expect(body.glbState).toBe('ready');
    for (let i = 0; i < 5; i++) body.step(0.016, { ...IDLE_INPUT, speed: 2 });
    body.setOutfitColor(0x3366cc);
    body.setHeld('pickaxe');
    expect(() => { body.petrify(0x777777, 1); body.dispose(); }).not.toThrow();
  });

  it('uses the procedural avatar by default and the GLB body only on request', () => {
    expect(useGlbBodies()).toBe(false); // node/test environment
    expect(createAvatar()).toBeInstanceOf(PlayerAvatar);
    expect(createAvatar()).not.toBeInstanceOf(GlbCharacterBody);
  });
});
