import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { createAvatar } from '@/character/avatarFactory';
import { buildFarProxy } from '@/character/farProxy';

const meshes = (o: THREE.Object3D): THREE.Mesh[] => { const out: THREE.Mesh[] = []; o.traverseVisible((c) => { if (c instanceof THREE.Mesh) out.push(c); }); return out; };
const triangles = (list: THREE.Mesh[]): number => list.reduce((n, m) => n + (m.geometry.index?.count ?? m.geometry.getAttribute('position').count) / 3, 0);

describe('distant character stand-in', () => {
  it('replaces the far-level body with three shadowless meshes holding the same triangles', () => {
    const avatar = createAvatar();
    avatar.setLod(2);
    const before = meshes(avatar.group);
    const proxy = buildFarProxy(avatar.group, avatar.legPivots);
    const after = meshes(proxy.group);
    expect(before.length).toBeGreaterThan(20);
    expect(after).toHaveLength(3);
    expect(after.every((m) => !m.castShadow)).toBe(true);
    expect(triangles(after)).toBe(triangles(before));
    // Box3.setFromObject also counts hidden parts, so measure only what is drawn.
    const box = (list: THREE.Mesh[]): THREE.Box3 => list.reduce((acc, m) => { m.geometry.computeBoundingBox(); return acc.union(m.geometry.boundingBox!.clone().applyMatrix4(m.matrixWorld)); }, new THREE.Box3());
    avatar.group.updateWorldMatrix(true, true);
    proxy.group.updateWorldMatrix(true, true);
    const a = box(before);
    const b = box(after);
    expect(b.min.distanceTo(a.min)).toBeLessThan(0.02);
    expect(b.max.distanceTo(a.max)).toBeLessThan(0.02);
    proxy.dispose();
    avatar.dispose();
  });
});
