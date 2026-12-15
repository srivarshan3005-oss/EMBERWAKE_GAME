import { describe, expect, it } from 'vitest';
import { ITEM_DEFS } from '../../src/gameplay/data/items';
import { RESOURCE_NODE_DEFS } from '../../src/gameplay/data/nodes';
import { Inventory } from '../../src/gameplay/inventory/inventory';
import { ItemRegistry } from '../../src/gameplay/inventory/items';
import { ResourceNodeManager } from '../../src/gameplay/resources/resourceNodes';
import { SaveDataError } from '../../src/gameplay/util/errors';
import { TestBus, TestWorld } from '../helpers/testPorts';

const items = new ItemRegistry(ITEM_DEFS);
const AREA = { minX: 0, minZ: 0, maxX: 96, maxZ: 96 };
const CENTER = { x: 48, y: 0, z: 48 };

function setup(seed = 7, configure?: (w: TestWorld) => void) {
  const world = new TestWorld();
  configure?.(world);
  const bus = new TestBus();
  const mgr = new ResourceNodeManager(RESOURCE_NODE_DEFS, items, world, bus, seed);
  const inv = new Inventory('p', 30, items);
  return { world, bus, mgr, inv };
}
const find = (mgr: ResourceNodeManager, defId: string) => {
  const n = mgr.getNodesNear(CENTER, 200).find((x) => x.defId === defId);
  if (!n) throw new Error(`no ${defId} node generated`);
  return n;
};

describe('ResourceNodeManager generation', () => {
  it('is deterministic per seed, different across seeds, and idempotent', () => {
    const a = setup(7);
    const b = setup(7);
    const c = setup(8);
    expect(a.mgr.populateArea(AREA)).toBeGreaterThan(20);
    b.mgr.populateArea(AREA);
    c.mgr.populateArea(AREA);
    const ids = (m: ResourceNodeManager) => m.getNodesNear(CENTER, 200).map((n) => n.id).sort();
    expect(ids(a.mgr)).toEqual(ids(b.mgr));
    expect(ids(a.mgr)).not.toEqual(ids(c.mgr));
    expect(a.mgr.populateArea(AREA)).toBe(0);
  });

  it('respects biome density: ironback has ore, verdant does not', () => {
    const iron = setup(3, (w) => (w.biome = 'ironback_highlands'));
    const green = setup(3, (w) => (w.biome = 'verdant_expanse'));
    iron.mgr.populateArea({ minX: 0, minZ: 0, maxX: 256, maxZ: 256 });
    green.mgr.populateArea({ minX: 0, minZ: 0, maxX: 256, maxZ: 256 });
    const has = (m: ResourceNodeManager, d: string) => m.getNodesNear({ x: 128, y: 0, z: 128 }, 400).some((n) => n.defId === d);
    expect(has(iron.mgr, 'copper_vein')).toBe(true);
    expect(has(green.mgr, 'copper_vein')).toBe(false);
    expect(has(green.mgr, 'broadleaf_tree')).toBe(true);
  });

  it('places water nodes only in water and land nodes only on land', () => {
    const s = setup(5, (w) => { w.biome = 'endless_coast'; w.water = (x) => (x > 128 ? 'salt' : 'none'); });
    s.mgr.populateArea({ minX: 0, minZ: 0, maxX: 256, maxZ: 256 });
    const all = s.mgr.getNodesNear({ x: 128, y: 0, z: 128 }, 400);
    const fish = all.filter((n) => n.defId === 'fish_spot');
    expect(fish.length).toBeGreaterThan(0);
    expect(fish.every((n) => n.position.x > 128)).toBe(true);
    expect(all.filter((n) => n.defId !== 'fish_spot').every((n) => n.position.x <= 128)).toBe(true);
  });

  it('populates a large area quickly and answers spatial queries from the grid', () => {
    const s = setup(11);
    const t0 = Date.now();
    const n = s.mgr.populateArea({ minX: 0, minZ: 0, maxX: 512, maxZ: 512 });
    const populateMs = Date.now() - t0;
    expect(n).toBeGreaterThan(1500);
    expect(populateMs).toBeLessThan(2000); // generous: guards against accidental O(n^2), not a benchmark
    const near = s.mgr.getNodesNear({ x: 256, y: 0, z: 256 }, 10);
    expect(near.length).toBeLessThan(40);
    expect(near.every((x) => Math.hypot(x.position.x - 256, x.position.z - 256) <= 10)).toBe(true);
  });
});

describe('ResourceNodeManager gathering', () => {
  it('hand-gathers branches, grants wood, emits events, then reports depleted', () => {
    const s = setup();
    s.mgr.populateArea(AREA);
    const node = find(s.mgr, 'fallen_branches');
    const r = s.mgr.gather(node.id, node.position, s.inv);
    expect(r.ok && r.depleted).toBe(true);
    expect(s.inv.count('wood')).toBeGreaterThanOrEqual(1);
    expect(s.inv.count('wood')).toBeLessThanOrEqual(3);
    expect(s.bus.events('resource:gathered')[0]).toMatchObject({ itemId: 'wood', nodeId: node.id });
    expect(s.bus.count('resource:depleted')).toBe(1);
    expect(s.mgr.gather(node.id, node.position, s.inv)).toEqual({ ok: false, reason: 'depleted' });
  });

  it('enforces range and unknown ids', () => {
    const s = setup();
    s.mgr.populateArea(AREA);
    const node = find(s.mgr, 'fallen_branches');
    expect(s.mgr.gather(node.id, { x: node.position.x + 10, y: 0, z: node.position.z }, s.inv)).toEqual({ ok: false, reason: 'out_of_range' });
    expect(s.mgr.gather('nope', node.position, s.inv)).toEqual({ ok: false, reason: 'unknown_node' });
    expect(s.mgr.getNode(node.id)?.hitsRemaining).toBe(1);
  });

  it('trees need an axe; a stone axe fells one in 3 strikes and wears down', () => {
    const s = setup();
    s.mgr.populateArea(AREA);
    const tree = find(s.mgr, 'broadleaf_tree');
    expect(s.mgr.gather(tree.id, tree.position, s.inv)).toEqual({ ok: false, reason: 'wrong_tool' });
    s.inv.add('stone_axe', 1);
    const r1 = s.mgr.gather(tree.id, tree.position, s.inv);
    const r2 = s.mgr.gather(tree.id, tree.position, s.inv);
    expect(r1.ok && r1.depleted).toBe(false);
    expect(r2.ok && r2.depleted).toBe(false);
    const r3 = s.mgr.gather(tree.id, tree.position, s.inv);
    expect(r3.ok && r3.depleted).toBe(true);
    expect(s.inv.count('wood')).toBeGreaterThanOrEqual(4);
    expect(s.inv.getSlots().find((x) => x?.itemId === 'stone_axe')?.durability).toBe(37);
  });

  it('higher tool tiers are faster and tier gates are enforced', () => {
    const s = setup(3, (w) => (w.biome = 'ironback_highlands'));
    s.mgr.populateArea({ minX: 0, minZ: 0, maxX: 256, maxZ: 256 });
    const iron = s.mgr.getNodesNear({ x: 128, y: 0, z: 128 }, 400).find((n) => n.defId === 'iron_vein');
    if (!iron) throw new Error('no iron vein generated');
    s.inv.add('stone_pickaxe', 1);
    expect(s.mgr.gather(iron.id, iron.position, s.inv)).toEqual({ ok: false, reason: 'wrong_tool' });
    s.inv.add('copper_pickaxe', 1);
    let strikes = 0;
    for (;;) {
      const r = s.mgr.gather(iron.id, iron.position, s.inv);
      strikes++;
      expect(r.ok).toBe(true);
      if (r.ok && r.depleted) break;
    }
    expect(strikes).toBe(4); // hits 10, power 1 + tier 2 = 3 -> ceil(10/3)
    expect(s.inv.count('iron_ore')).toBeGreaterThanOrEqual(2);
  });

  it('refuses to strike when the final yield would not fit, leaving the node untouched', () => {
    const world = new TestWorld();
    const mgr = new ResourceNodeManager(RESOURCE_NODE_DEFS, items, world, new TestBus(), 7);
    mgr.populateArea(AREA);
    const full = new Inventory('p', 1, items);
    full.add('stone', 50);
    const node = find(mgr, 'fallen_branches');
    expect(mgr.gather(node.id, node.position, full)).toEqual({ ok: false, reason: 'inventory_full' });
    expect(mgr.getNode(node.id)?.hitsRemaining).toBe(1);
    expect(mgr.getNode(node.id)?.respawnAt).toBeNull();
  });

  it('respawns after the configured time', () => {
    const s = setup();
    s.mgr.populateArea(AREA);
    const node = find(s.mgr, 'fallen_branches');
    s.mgr.gather(node.id, node.position, s.inv);
    s.mgr.update(599);
    expect(s.mgr.getNode(node.id)?.respawnAt).not.toBeNull();
    s.mgr.update(2);
    expect(s.mgr.getNode(node.id)?.respawnAt).toBeNull();
    expect(s.mgr.getNode(node.id)?.hitsRemaining).toBe(1);
  });

  it('keeps depleted state across chunk unload/reload, including respawns that elapse while unloaded', () => {
    const s = setup();
    s.mgr.populateArea(AREA);
    const a = find(s.mgr, 'fallen_branches');
    const aId = a.id;
    s.mgr.gather(aId, a.position, s.inv);
    expect(s.mgr.unloadArea(AREA)).toBeGreaterThan(20);
    expect(s.mgr.getNodeCount()).toBe(0);
    s.mgr.populateArea(AREA);
    expect(s.mgr.getNode(aId)?.respawnAt).not.toBeNull(); // still depleted after reload
    s.mgr.unloadArea(AREA);
    s.mgr.update(5000); // time passes while unloaded
    s.mgr.populateArea(AREA);
    expect(s.mgr.getNode(aId)?.respawnAt).toBeNull();
  });

  it('persists partial and depleted node state through serialize/restore', () => {
    const s = setup();
    s.mgr.populateArea(AREA);
    const tree = find(s.mgr, 'broadleaf_tree');
    const branches = find(s.mgr, 'fallen_branches');
    s.inv.add('stone_axe', 1);
    s.mgr.gather(tree.id, tree.position, s.inv); // 1 of 3 strikes
    s.mgr.gather(branches.id, branches.position, s.inv);
    const saved = JSON.parse(JSON.stringify(s.mgr.serialize()));

    const t = setup();
    t.mgr.restore(saved);
    t.mgr.populateArea(AREA);
    expect(t.mgr.getNode(tree.id)?.hitsRemaining).toBe(4);
    expect(t.mgr.getNode(branches.id)?.respawnAt).not.toBeNull();
    expect(t.mgr.serialize()).toEqual(s.mgr.serialize());
  });

  it('restore reconciles nodes that are already loaded and rejects bad data', () => {
    const s = setup();
    s.mgr.populateArea(AREA);
    const b = find(s.mgr, 'fallen_branches');
    const saved = JSON.parse(JSON.stringify(s.mgr.serialize()));
    s.mgr.gather(b.id, b.position, s.inv);
    s.mgr.restore(saved); // roll back to before the gather
    expect(s.mgr.getNode(b.id)?.respawnAt).toBeNull();
    expect(() => s.mgr.restore({ gameTime: -5, rng: 1, overrides: [] })).toThrow(SaveDataError);
    expect(() => s.mgr.restore({ gameTime: 1, rng: 1, overrides: [['x', 'bad', null]] })).toThrow(SaveDataError);
  });

  it('hasActiveNodeIn ignores depleted nodes', () => {
    const s = setup();
    s.mgr.populateArea(AREA);
    const b = find(s.mgr, 'fallen_branches');
    const box = [b.position.x - 0.5, b.position.z - 0.5, b.position.x + 0.5, b.position.z + 0.5] as const;
    expect(s.mgr.hasActiveNodeIn(...box)).toBe(true);
    s.mgr.gather(b.id, b.position, s.inv);
    expect(s.mgr.hasActiveNodeIn(...box)).toBe(false);
  });

  it('node definitions only reference real items', () => {
    expect(setup().mgr.validateAgainst()).toEqual([]);
  });
});
