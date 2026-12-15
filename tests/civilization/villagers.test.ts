import { describe, expect, it } from 'vitest';
import { VillagerManager } from '../../src/civilization';
import { makeDeps, run } from './fakes';

const at = (x: number, z: number) => ({ x, y: 0, z });

describe('gatherer loop', () => {
  it('walks to a node, harvests, delivers to the stockpile and gains xp', () => {
    const f = makeDeps();
    f.world.addNode('t1', 'wood', 10, 0);
    const m = new VillagerManager(f.deps, 7);
    const v = m.spawnVillager({ position: at(0, 0), job: 'gatherer', traits: [] });
    const xp = v.skills.gathering;
    run((dt) => m.update(dt), 120);
    expect(f.stockpile.count('wood')).toBeGreaterThan(0);
    expect(v.skills.gathering).toBeGreaterThan(xp);
    expect(f.log.some(([t]) => t === 'villager:delivered')).toBe(true);
  });
  it('prioritises the scarcest resource', () => {
    const f = makeDeps();
    f.world.addNode('t1', 'wood', 5, 0); f.world.addNode('b1', 'forage', 5, 5);
    f.stockpile.add('wood', 100);
    const m = new VillagerManager(f.deps, 3);
    m.spawnVillager({ position: at(0, 0), job: 'gatherer', traits: [] });
    run((dt) => m.update(dt), 90);
    expect(f.stockpile.count('food')).toBeGreaterThan(0);
    expect(f.stockpile.count('wood')).toBe(100);
  });
});

describe('needs-driven behaviour', () => {
  it('eats from the stockpile when hungry', () => {
    const f = makeDeps(); f.stockpile.add('food', 5);
    const m = new VillagerManager(f.deps, 1);
    const v = m.spawnVillager({ position: at(3, 0), job: 'gatherer', traits: [] });
    v.needs.hunger = 20;
    run((dt) => m.update(dt), 15);
    expect(v.needs.hunger).toBeGreaterThan(40);
    expect(f.stockpile.count('food')).toBeLessThan(5);
  });
  it('sleeps at night and recovers rest, then wakes in the morning', () => {
    const f = makeDeps(); f.clock.hour = 23;
    const m = new VillagerManager(f.deps, 1);
    const v = m.spawnVillager({ position: at(2, 0), job: 'gatherer', traits: [] });
    v.needs.rest = 30;
    run((dt) => m.update(dt), 10);
    expect(v.activity?.type).toBe('sleep');
    run((dt) => m.update(dt), 60);
    expect(v.needs.rest).toBeGreaterThan(90);
    f.clock.hour = 8;
    run((dt) => m.update(dt), 2);
    expect(v.activity?.type).not.toBe('sleep');
  });
  it('does not work at night', () => {
    const f = makeDeps(); f.clock.hour = 23; f.world.addNode('t1', 'wood', 5, 0);
    const m = new VillagerManager(f.deps, 1);
    m.spawnVillager({ position: at(0, 0), job: 'gatherer', traits: [] });
    run((dt) => m.update(dt), 30);
    expect(f.stockpile.count('wood')).toBe(0);
  });
  it('socialises, refilling social need and building a bond', () => {
    const f = makeDeps();
    const m = new VillagerManager(f.deps, 5);
    const a = m.spawnVillager({ position: at(0, 0), traits: ['sociable'] });
    const b = m.spawnVillager({ position: at(5, 0), traits: ['sociable'] });
    a.needs.social = 10;
    run((dt) => m.update(dt), 30);
    expect(a.needs.social).toBeGreaterThan(30);
    expect(m.relationships.get(a.id, b.id).affinity).toBeGreaterThan(0);
  });
  it('reports a critical need once', () => {
    const f = makeDeps(); f.clock.hour = 10;
    const m = new VillagerManager(f.deps, 1);
    const v = m.spawnVillager({ position: at(0, 0), traits: [] });
    v.needs.hunger = 11;
    run((dt) => m.update(dt), 20);
    expect(f.log.filter(([t, p]) => t === 'villager:needCritical' && (p as { need: string }).need === 'hunger')).toHaveLength(1);
  });
});

describe('other jobs', () => {
  it('farmer tends plots and delivers harvest', () => {
    const f = makeDeps();
    f.settlement.plots.push({ id: 'p1', position: at(6, 0), needsWork: true });
    const m = new VillagerManager(f.deps, 2);
    m.spawnVillager({ position: at(0, 0), job: 'farmer', traits: [] });
    run((dt) => m.update(dt), 60);
    expect(f.stockpile.count('food')).toBe(2);
  });
  it('builder completes a construction site', () => {
    const f = makeDeps();
    f.settlement.sites.push({ id: 's1', position: at(4, 0), remainingWork: 12 });
    const m = new VillagerManager(f.deps, 2);
    m.spawnVillager({ position: at(0, 0), job: 'builder', traits: [] });
    run((dt) => m.update(dt), 60);
    expect(f.settlement.sites[0]?.remainingWork).toBe(0);
  });
  it('healer restores an injured villager and earns trust', () => {
    const f = makeDeps();
    const m = new VillagerManager(f.deps, 2);
    const h = m.spawnVillager({ position: at(0, 0), job: 'healer', traits: [] });
    const p = m.spawnVillager({ position: at(5, 0), traits: [] });
    p.needs.health = 30;
    run((dt) => m.update(dt), 30);
    expect(p.needs.health).toBeGreaterThan(50);
    expect(m.relationships.get(h.id, p.id).trust).toBeGreaterThan(0);
  });
  it('abandons an activity when movement is blocked', () => {
    const f = makeDeps(); f.world.addNode('t1', 'wood', 20, 0);
    f.world.blocked = (p) => p.x > 1;
    const m = new VillagerManager(f.deps, 2);
    const v = m.spawnVillager({ position: at(0, 0), job: 'gatherer', traits: [] });
    run((dt) => m.update(dt), 10);
    expect(v.position.x).toBeLessThanOrEqual(1.5);
    expect(f.stockpile.count('wood')).toBe(0);
  });
});

describe('job assignment', () => {
  it('auto-assigns builders when a site exists and respects player locks', () => {
    const f = makeDeps();
    f.settlement.sites.push({ id: 's1', position: at(4, 0), remainingWork: 100 });
    const m = new VillagerManager(f.deps, 4);
    for (let i = 0; i < 5; i++) m.spawnVillager({ position: at(i, 0), traits: [] });
    const locked = m.spawnVillager({ position: at(9, 0), traits: [] });
    m.assignJob(locked.id, 'healer');
    run((dt) => m.update(dt), 11);
    expect(m.list().filter((v) => v.job === 'builder').length).toBeGreaterThanOrEqual(1);
    expect(m.list().filter((v) => v.job === 'gatherer').length).toBeGreaterThanOrEqual(1);
    expect(locked.job).toBe('healer');
  });
  it('releases builders when work is done and emits job change events', () => {
    const f = makeDeps();
    f.settlement.sites.push({ id: 's1', position: at(4, 0), remainingWork: 100 });
    const m = new VillagerManager(f.deps, 4);
    for (let i = 0; i < 4; i++) m.spawnVillager({ position: at(i, 0), traits: [] });
    run((dt) => m.update(dt), 11);
    expect(f.log.some(([t]) => t === 'villager:jobChanged')).toBe(true);
    f.settlement.sites.length = 0;
    run((dt) => m.update(dt), 11);
    expect(m.list().every((v) => v.job === 'gatherer')).toBe(true);
  });
});

describe('persistence', () => {
  it('round-trips through JSON and then evolves identically', () => {
    const mk = () => { const f = makeDeps(); f.world.addNode('t1', 'wood', 12, 3, 1000); f.world.addNode('b1', 'forage', 8, -4, 1000); return f; };
    const f1 = mk(); const m1 = new VillagerManager(f1.deps, 11);
    for (let i = 0; i < 3; i++) m1.spawnVillager({ position: at(i, 0), job: 'gatherer' });
    run((dt) => m1.update(dt), 40);
    const saved = JSON.parse(JSON.stringify(m1.serialize()));

    const f2 = mk(); const m2 = new VillagerManager(f2.deps, 999);
    for (const [k, v] of f1.stockpile.items) f2.stockpile.items.set(k, v);
    for (const [k, n] of f1.world.nodes) f2.world.nodes.set(k, { ...n });
    m2.deserialize(saved);
    run((dt) => m1.update(dt), 40);
    run((dt) => m2.update(dt), 40);
    expect(m2.serialize()).toEqual(m1.serialize());
    expect(f2.stockpile.items).toEqual(f1.stockpile.items);
  });
  it('rejects unknown save versions', () => {
    const m = new VillagerManager(makeDeps().deps);
    expect(() => m.deserialize({ ...m.serialize(), version: 99 })).toThrow();
  });
  it('removing a villager forgets its relationships', () => {
    const m = new VillagerManager(makeDeps().deps);
    const a = m.spawnVillager({ position: at(0, 0) }); const b = m.spawnVillager({ position: at(1, 0) });
    m.relationships.interact(a.id, b.id, 'gift', { next: () => 0.5 } as never);
    m.removeVillager(a.id);
    expect(m.relationships.serialize()).toHaveLength(0);
  });
});
