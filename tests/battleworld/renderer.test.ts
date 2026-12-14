import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { getBattleWorld } from '@/battleworld/layout';
import { SettlementRenderer } from '@/battleworld/SettlementRenderer';

describe('settlement renderer', () => {
  const { layout } = getBattleWorld(1337);
  const r = new SettlementRenderer(false);

  const finite = (g: THREE.Group): void => {
    g.traverse((o) => {
      if (o instanceof THREE.InstancedMesh) {
        for (const v of o.instanceMatrix.array) if (!Number.isFinite(v)) throw new Error('non-finite matrix in ' + g.name);
        expect(o.count).toBeGreaterThan(0);
        expect(o.boundingSphere).not.toBeNull();
      }
    });
  };

  it('builds every site at full detail with one draw call per primitive kind', () => {
    let maxMeshes = 0;
    for (const s of layout.sites) {
      const v = r.buildFull(s);
      finite(v.group);
      maxMeshes = Math.max(maxMeshes, v.group.children.length);
      v.dispose();
    }
    expect(maxMeshes).toBeLessThanOrEqual(7);
  });

  it('far proxies are a single instanced mesh and much lighter than full detail', () => {
    const city = layout.sites.find((s) => s.kind === 'city')!;
    const full = r.buildFull(city);
    const proxy = r.buildProxy(city);
    const count = (g: THREE.Group): number => g.children.reduce((a, c) => a + (c instanceof THREE.InstancedMesh ? c.count : 0), 0);
    expect(proxy.children.length).toBe(1);
    expect(count(proxy)).toBeLessThan(count(full.group) / 3);
    full.dispose();
    r.disposeView(proxy);
  });

  it('hides and restores a building roof when the player goes inside', () => {
    const site = layout.sites.find((s) => s.buildings.some((b) => b.enterable && b.height > 5))!;
    const b = site.buildings.find((bb) => bb.enterable && bb.height > 5 && !bb.damaged)!;
    const v = r.buildFull(site);
    const sum = (): number => v.group.children.reduce((a, c) => a + (c instanceof THREE.InstancedMesh ? Array.from(c.instanceMatrix.array as ArrayLike<number>).reduce((x, y) => x + Math.abs(y), 0) : 0), 0);
    const before = sum();
    v.setRoofHidden(b.id, true);
    expect(sum()).toBeLessThan(before);
    v.setRoofHidden(b.id, false);
    expect(sum()).toBeCloseTo(before, 3);
    v.dispose();
  });

  it('builds bridges', () => {
    for (const br of layout.bridges) finite(r.buildBridge(br));
  });

  it('lights windows at night', () => {
    r.setNight(1);
    expect(r.nightLevel).toBe(1);
    r.setNight(0);
  });
});
