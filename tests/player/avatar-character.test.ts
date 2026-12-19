import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { PlayerAvatar } from '@/player/PlayerAvatar';
import { sharedGeometries, sharedMaterials, sharedTextures } from '@/character/materials';
import { BROW_STYLES, FACE_SHAPES, HAIR_STYLES, HEADWEAR, DEFAULT_APPEARANCE } from '@/character/appearance';
import { PRESET_IDS, presetAppearance } from '@/character/presets';
import { IDLE_INPUT } from '@/character/animation';

interface Internals {
  rig: { lidL: THREE.Group; lidR: THREE.Group; browL: THREE.Mesh; browR: THREE.Mesh; irisL: THREE.Mesh; cornerL: THREE.Mesh; cavity: THREE.Mesh; lipLower: THREE.Mesh };
  head: THREE.Group; pivot: THREE.Group; hairExtras: Record<string, THREE.Group>; headwear: Record<string, THREE.Group>;
}
const inner = (a: PlayerAvatar): Internals => a as unknown as Internals;
const meshes = (a: PlayerAvatar): THREE.Mesh[] => { const out: THREE.Mesh[] = []; a.group.traverse((o) => { if (o instanceof THREE.Mesh) out.push(o); }); return out; };
const geoms = (a: PlayerAvatar): Set<THREE.BufferGeometry> => new Set(meshes(a).map((m) => m.geometry));
const mats = (a: PlayerAvatar): Set<THREE.Material> => new Set(meshes(a).map((m) => m.material as THREE.Material));
const frames = (a: PlayerAvatar, n: number, input: Partial<typeof IDLE_INPUT> = {}): void => { for (let i = 0; i < n; i++) a.step(1 / 60, { ...IDLE_INPUT, ...input }); };

describe('shared character resources', () => {
  it('reuses geometry between avatars instead of duplicating it', () => {
    const one = new PlayerAvatar(); const single = geoms(one).size;
    const crowd = Array.from({ length: 10 }, () => new PlayerAvatar());
    const all = new Set<THREE.BufferGeometry>(); for (const c of crowd) for (const g of geoms(c)) all.add(g);
    expect(all.size).toBeLessThanOrEqual(single + 3);
    expect(single).toBeLessThan(meshes(one).length / 2); // far fewer unique geometries than meshes
    for (const c of [one, ...crowd]) c.dispose();
  });
  it('disposes shared geometry and materials only when the last avatar is disposed', () => {
    const a = new PlayerAvatar(); const b = new PlayerAvatar();
    const sharedGeo = [...geoms(a)].find((g) => geoms(b).has(g)) as THREE.BufferGeometry;
    const sharedMat = [...mats(a)].find((m) => mats(b).has(m)) as THREE.Material;
    expect(sharedGeo).toBeDefined(); expect(sharedMat).toBeDefined();
    let geoDisposed = 0; let matDisposed = 0;
    sharedGeo.addEventListener('dispose', () => geoDisposed++); sharedMat.addEventListener('dispose', () => matDisposed++);
    a.dispose();
    expect(geoDisposed).toBe(0); expect(matDisposed).toBe(0);
    b.dispose();
    expect(geoDisposed).toBe(1); expect(matDisposed).toBe(1);
  });
  it('leaks nothing after create, level-of-detail churn, petrify and dispose', () => {
    const list = Array.from({ length: 6 }, (_, i) => { const a = new PlayerAvatar({ privateMaterials: i === 0 }); a.applyPreset(PRESET_IDS[i % 5] as (typeof PRESET_IDS)[number]); return a; });
    for (const a of list) { a.setLod(1); a.setLod(2); a.setLod(0); a.setLod(2); }
    list[1]?.petrify(0x888888, 1); list[2]?.petrify(0x777777, 0);
    for (const a of list) { a.dispose(); a.dispose(); }
    expect(sharedGeometries.size).toBe(0); expect(sharedMaterials.size).toBe(0); expect(sharedTextures.size).toBe(0);
  });
  it('private materials never leak tints onto shared ones', () => {
    const normal = new PlayerAvatar(); const own = new PlayerAvatar({ privateMaterials: true });
    const shared = [...mats(normal)].filter((m) => mats(own).has(m));
    expect(shared.length).toBe(0);
    for (const m of mats(own)) (m as THREE.MeshStandardMaterial).color.set(0xff0000);
    for (const m of mats(normal)) expect((m as THREE.MeshStandardMaterial).color.getHex()).not.toBe(0xff0000);
    normal.dispose(); own.dispose();
  });
  it('petrifying one avatar leaves another avatar sharing its materials intact', () => {
    const a = new PlayerAvatar(); const b = new PlayerAvatar();
    const stone = a.petrify(0x888888, 1);
    expect(stone.transparent).toBe(true);
    a.setStoneOpacity(0.4); expect(stone.opacity).toBe(0.4);
    for (const m of mats(b)) expect((m as unknown as { disposed?: boolean }).disposed ?? false).toBe(false);
    for (const m of meshes(a)) expect([stone].includes(m.material as THREE.MeshStandardMaterial) || (m.material as THREE.MeshStandardMaterial).color.getHex() === 0x59694a).toBe(true);
    a.dispose(); b.dispose();
  });
});

describe('three level character LOD', () => {
  it('draws fewer meshes and triangles at each successive level and restores at LOD 0', () => {
    const a = new PlayerAvatar();
    const m0 = a.meshCount; const t0 = a.triangleEstimate;
    a.setLod(1); const m1 = a.meshCount; const t1 = a.triangleEstimate;
    a.setLod(2); const m2 = a.meshCount; const t2 = a.triangleEstimate;
    expect(m0).toBeGreaterThan(m1); expect(m1).toBeGreaterThan(m2);
    expect(t0).toBeGreaterThan(t1 * 1.5); expect(t1).toBeGreaterThan(t2 * 2);
    expect(t2).toBeLessThan(t0 / 6);
    a.setLod(0); expect(a.meshCount).toBe(m0); expect(a.triangleEstimate).toBe(t0);
    a.dispose();
  });
  it('re-tessellates shared geometry and trims shadow casting and fine details far away', () => {
    const a = new PlayerAvatar();
    const sample = meshes(a).find((m) => m.scale.x < 0.03 && m.scale.x > 0) as THREE.Mesh; // a tiny fine-detail part
    expect(sample.visible).toBe(true);
    a.setLod(2);
    expect(sample.visible).toBe(false); expect(sample.castShadow).toBe(false);
    const big = meshes(a).filter((m) => m.visible); expect(big.length).toBeGreaterThan(20);
    expect(big.some((m) => m.castShadow)).toBe(true);
    a.setLod(0); expect(sample.visible).toBe(true); expect(sample.geometry).toBeDefined();
    a.dispose();
  });
  it('selects levels from camera distance with hysteresis and reports culling', () => {
    const a = new PlayerAvatar();
    expect(a.updateLod(2).lod).toBe(0);
    expect(a.updateLod(30).lod).toBe(1); expect(a.lod).toBe(1);
    expect(a.updateLod(80).lod).toBe(2);
    expect(a.updateLod(1000).culled).toBe(true); expect(a.isCulled).toBe(true);
    expect(a.updateLod(5).culled).toBe(false); expect(a.lod).toBe(0);
    a.dispose();
  });
  it('samples animation at a reduced rate when far away and every frame when near', () => {
    const near = new PlayerAvatar(); const far = new PlayerAvatar(); far.setLod(2);
    const changes = (a: PlayerAvatar): number => { let n = 0; let last = inner(a).pivot.position.y; for (let i = 0; i < 60; i++) { a.step(1 / 60, { ...IDLE_INPUT, speed: 6 }); const y = inner(a).pivot.position.y; if (y !== last) n++; last = y; } return n; };
    const nearChanges = changes(near); const farChanges = changes(far);
    expect(nearChanges).toBeGreaterThan(40); expect(farChanges).toBeLessThan(nearChanges / 2); expect(farChanges).toBeGreaterThan(2);
    near.dispose(); far.dispose();
  });
  it('keeps working (no throw, no NaN) when switching levels mid-animation', () => {
    const a = new PlayerAvatar();
    for (let i = 0; i < 240; i++) { if (i % 20 === 0) a.setLod(((i / 20) % 3) as 0 | 1 | 2); a.animate(1 / 60, 5, true); }
    a.group.traverse((o) => { for (const v of [o.position.x, o.position.y, o.position.z, o.rotation.x, o.rotation.y, o.rotation.z, o.scale.x, o.scale.y, o.scale.z]) expect(Number.isFinite(v)).toBe(true); });
    a.dispose();
  });
});

describe('facial rig', () => {
  it('closes the eyelids for sleep, blinks while awake, and opens again', () => {
    const a = new PlayerAvatar(); a.setExpression('asleep');
    frames(a, 60);
    expect(inner(a).rig.lidL.scale.y).toBeGreaterThan(0.95); expect(inner(a).rig.lidR.scale.y).toBeGreaterThan(0.95);
    a.setExpression('neutral'); a.face.triggerBlink();
    let peak = 0; let min = 1;
    for (let i = 0; i < 240; i++) { a.step(1 / 60, IDLE_INPUT); peak = Math.max(peak, inner(a).rig.lidL.scale.y); if (i > 60) min = Math.min(min, inner(a).rig.lidL.scale.y); }
    expect(peak).toBeGreaterThan(0.9); expect(min).toBeLessThan(0.1);
    a.dispose();
  });
  it('raises, lowers and tilts the brows symmetrically for different expressions', () => {
    const a = new PlayerAvatar();
    a.setExpression('surprised'); frames(a, 90);
    const raised = inner(a).rig.browL.position.y;
    a.setExpression('angry'); frames(a, 90);
    expect(inner(a).rig.browL.position.y).toBeLessThan(raised);
    expect(Math.sign(inner(a).rig.browL.rotation.z)).toBe(-Math.sign(inner(a).rig.browR.rotation.z));
    a.dispose();
  });
  it('smiles by lifting the mouth corners and opens the mouth while speaking', () => {
    const a = new PlayerAvatar();
    frames(a, 60); const rest = inner(a).rig.cornerL.position.y;
    a.setExpression('happy'); frames(a, 90);
    expect(inner(a).rig.cornerL.position.y).toBeGreaterThan(rest + 0.005);
    a.setExpression('neutral'); frames(a, 90);
    const closed = inner(a).rig.cavity.scale.y;
    a.face.speak('Ahh, hello old friend, I am awake'); let open = 0;
    for (let i = 0; i < 60; i++) { a.step(1 / 60, IDLE_INPUT); open = Math.max(open, inner(a).rig.cavity.scale.y); }
    expect(open).toBeGreaterThan(closed + 0.004);
    a.dispose();
  });
  it('moves the eyes when asked to look aside', () => {
    const a = new PlayerAvatar(); a.face.lookAt(1, 0, 3); frames(a, 30);
    const right = inner(a).rig.irisL.position.x; a.face.lookAt(-1, 0, 3); frames(a, 30);
    expect(right).toBeGreaterThan(inner(a).rig.irisL.position.x + 0.015);
    a.dispose();
  });
  it('shows action-driven expressions without any explicit call', () => {
    const a = new PlayerAvatar(); a.anim.playAction('reaction', 1.5); frames(a, 40);
    expect(inner(a).rig.cavity.scale.y).toBeGreaterThan(0.004);
    a.dispose();
  });
  it('does not change mesh visibility (that belongs to LOD and appearance)', () => {
    const a = new PlayerAvatar(); const before = meshes(a).map((m) => m.visible);
    a.face.speak('abc'); a.setExpression('surprised'); frames(a, 120);
    expect(meshes(a).map((m) => m.visible)).toEqual(before);
    a.dispose();
  });
});

describe('new appearance options and named characters', () => {
  it('applies every hair style, headwear, face shape and brow style without error or NaN', () => {
    const a = new PlayerAvatar();
    for (const hairStyle of HAIR_STYLES) for (const headwear of HEADWEAR) for (const face of FACE_SHAPES) for (const brows of BROW_STYLES) {
      a.setAppearance({ ...DEFAULT_APPEARANCE, hairStyle, headwear, face, brows });
    }
    frames(a, 30);
    a.group.traverse((o) => { for (const v of [o.scale.x, o.scale.y, o.scale.z, o.position.y]) expect(Number.isFinite(v)).toBe(true); });
    a.dispose();
  });
  it('shows exactly the selected hair style and headwear extras', () => {
    const a = new PlayerAvatar();
    for (const hairStyle of ['bun', 'spiky', 'curly', 'long', 'short'] as const) {
      a.setAppearance({ ...DEFAULT_APPEARANCE, hairStyle });
      const shown = Object.entries(inner(a).hairExtras).filter(([, g]) => g.visible).map(([k]) => k);
      expect(shown).toEqual(hairStyle === 'short' ? [] : [hairStyle]);
    }
    a.setAppearance({ ...DEFAULT_APPEARANCE, headwear: 'hood' });
    expect(inner(a).headwear.hood?.visible).toBe(true); expect(inner(a).headwear.hat?.visible).toBe(false);
    a.dispose();
  });
  it('gives each face shape a different head, with the head smaller than the original oversized proportion', () => {
    const a = new PlayerAvatar(); const sizes = new Set<string>();
    for (const face of FACE_SHAPES) { a.setAppearance({ ...DEFAULT_APPEARANCE, face }); const s = inner(a).head.scale; sizes.add(`${s.x.toFixed(3)}|${s.y.toFixed(3)}`); expect(s.y).toBeLessThan(0.9); }
    expect(sizes.size).toBe(FACE_SHAPES.length);
    a.dispose();
  });
  it('applies each named preset: distinct body proportions, hair and face personality', () => {
    const a = new PlayerAvatar(); const looks = new Set<string>(); const profiles = new Set<string>();
    for (const id of PRESET_IDS) {
      a.applyPreset(id);
      expect(a.currentAppearance.hairStyle).toBe(presetAppearance(id).hairStyle);
      looks.add(`${a.group.scale.x.toFixed(2)}|${a.group.scale.y.toFixed(2)}|${a.currentAppearance.hairStyle}`);
      profiles.add(JSON.stringify(a.face.profile));
    }
    expect(looks.size).toBe(5); expect(profiles.size).toBe(5);
    a.dispose();
  });
  it('keeps the legacy (skin, hair) bridge and face preset API working', () => {
    const a = new PlayerAvatar();
    expect(() => a.setAppearance(0xb98262, 0x211d1a)).not.toThrow();
    for (const f of ['classic', 'round', 'angular'] as const) expect(() => a.setFacePreset(f)).not.toThrow();
    a.dispose();
  });
});

describe('physical-body animation integration', () => {
  it('survives a long mixed session with every transform finite', () => {
    const a = new PlayerAvatar();
    const inputs = [{}, { speed: 4.6 }, { speed: 7.8, turnRate: 2 }, { grounded: false, vy: 6 }, { grounded: false, vy: -12 }, { crouched: true }, { swimming: true }, { climbing: true, climbDir: 1 }];
    for (let i = 0; i < 1200; i++) {
      if (i === 300) a.anim.playAction('gather', 1, 'chop');
      if (i === 500) a.anim.playAction('death', Infinity);
      if (i === 700) { a.anim.clearAction('death'); a.anim.playAction('recover', 2); }
      a.step(1 / 60, { ...IDLE_INPUT, ...(inputs[Math.floor(i / 150) % inputs.length] as object) });
    }
    a.group.traverse((o) => { for (const v of [o.position.x, o.position.y, o.position.z, o.rotation.x, o.rotation.y, o.rotation.z, o.scale.x, o.scale.y, o.scale.z]) expect(Number.isFinite(v)).toBe(true); });
    a.dispose();
  });
  it('does nothing and does not throw after disposal', () => {
    const a = new PlayerAvatar(); a.dispose();
    expect(() => { a.step(1 / 60, IDLE_INPUT); a.setLod(2); a.updateLod(50); a.dispose(); }).not.toThrow();
    expect(a.isDisposed).toBe(true);
  });
});
