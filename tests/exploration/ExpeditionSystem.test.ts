import { describe, expect, it } from 'vitest';
import { ExpeditionSystem } from '../../src/exploration/ExpeditionSystem';
import { ISLAND_BIOMES, SHIP_PARTS } from '../../src/exploration/definitions';

function readyShip(seed = 42): ExpeditionSystem {
  const system = new ExpeditionSystem(seed);
  for (const [item, qty] of Object.entries({ hardwood: 50, resin: 12, plant_fiber: 24 })) system.addMaterials(item, qty);
  for (const part of Object.keys(SHIP_PARTS) as Array<keyof typeof SHIP_PARTS>) expect(system.buildPart(part).ok).toBe(true);
  return system;
}

describe('Phase 4 exploration', () => {
  it('removes requested ship cargo without allowing negative quantities', () => {
    const system = new ExpeditionSystem(6);
    system.addMaterials('hardwood', 5);
    expect(system.removeMaterials('hardwood', 3)).toBe(3);
    expect(system.cargoCount('hardwood')).toBe(2);
    expect(system.removeMaterials('hardwood', 99)).toBe(2);
    expect(system.cargoCount('hardwood')).toBe(0);
    expect(system.removeMaterials('hardwood', 1)).toBe(0);
  });

  it('generates deterministic island maps from the same seed', () => {
    const a = new ExpeditionSystem(1234);
    const b = new ExpeditionSystem(1234);
    expect(a.listIslands()).toEqual(b.listIslands());
    expect(a.listIslands()).toHaveLength(18);
    expect(new Set(a.listIslands().map((i) => i.id)).size).toBe(18);
  });

  it('uses all six biome definitions and valid resource lists', () => {
    expect(ISLAND_BIOMES).toHaveLength(6);
    for (const island of new ExpeditionSystem(7).listIslands()) {
      expect(ISLAND_BIOMES.some((b) => b.id === island.biome)).toBe(true);
      expect(island.resources.length).toBeGreaterThan(0);
      expect(island.hazard).toBeGreaterThanOrEqual(0);
      expect(island.hazard).toBeLessThanOrEqual(1);
    }
  });

  it('requires all ship components and atomically consumes construction materials', () => {
    const s = new ExpeditionSystem(1);
    expect(s.beginVoyage('isle-001').ok).toBe(false);
    s.addMaterials('hardwood', 30); s.addMaterials('resin', 8);
    expect(s.buildPart('hull').ok).toBe(true);
    expect(s.cargoCount('hardwood')).toBe(0);
    expect(s.buildPart('hull').ok).toBe(false);
  });

  it('recruits a bounded crew and rejects duplicate names', () => {
    const s = new ExpeditionSystem(2);
    expect(s.recruit('Ari', 'navigator').ok).toBe(true);
    expect(s.recruit('ari', 'sailor').ok).toBe(false);
    for (const name of ['Bea', 'Cal', 'Dee', 'Eli']) expect(s.recruit(name, 'sailor').ok).toBe(true);
    expect(s.recruit('Fia', 'cook').ok).toBe(false);
  });

  it('completes a voyage, discovers the island and permits exploration', () => {
    const s = readyShip();
    s.recruit('Neri', 'navigator', 5); s.recruit('Toma', 'sailor', 5);
    const target = s.listIslands().find((i) => i.id === 'isle-001')!;
    const start = s.beginVoyage(target.id);
    expect(start.ok).toBe(true);
    expect(s.getShip().atSea).toBe(true);
    for (let i = 0; i < 2000 && s.getShip().atSea; i++) s.advance(10);
    expect(s.getShip().atSea).toBe(false);
    expect(s.getIsland(target.id)?.discovered).toBe(true);
    expect(s.landAndExplore(target.id).ok).toBe(true);
  });

  it('allows a discovered treasure to be claimed only once', () => {
    const s = readyShip(3);
    const island = s.listIslands().find((i) => i.id !== 'isle-000' && i.treasure)!;
    expect(s.beginVoyage(island.id).ok).toBe(true);
    for (let i = 0; i < 2000 && s.getShip().atSea; i++) s.advance(10);
    expect(s.landAndExplore(island.id).ok).toBe(true);
    expect(s.claimTreasure(island.id).ok).toBe(true);
    expect(s.cargoCount('ancient_coin')).toBe(1);
    expect(s.claimTreasure(island.id).ok).toBe(false);
  });

  it('prevents harvesting before exploration and caps per-resource yield', () => {
    const s = readyShip(5);
    const island = s.listIslands().find((i) => i.id === 'isle-000')!;
    expect(s.gather(island.id, island.resources[0]!, 5).ok).toBe(false);
    expect(s.landAndExplore(island.id).ok).toBe(true);
    expect(s.gather(island.id, island.resources[0]!, 50).ok).toBe(true);
    expect(s.gather(island.id, island.resources[0]!, 1).ok).toBe(false);
    expect(s.cargoCount(island.resources[0]!)).toBe(30);
  });

  it('records deterministic sea events during risky weather and persists the event log', () => {
    const a = readyShip(19);
    a.setWeather('storm');
    expect(a.beginVoyage('isle-001').ok).toBe(true);
    for (let i = 0; i < 300 && a.getShip().atSea; i++) a.advance(10);
    expect(a.getSeaEvents().length).toBeGreaterThan(0);
    const b = new ExpeditionSystem(1); b.deserialize(a.serialize(), 1);
    expect(b.getSeaEvents()).toEqual(a.getSeaEvents());
  });

  it('round-trips save data and resumes an active voyage deterministically', () => {
    const a = readyShip(9);
    const island = a.listIslands().find((i) => i.id === 'isle-001')!;
    expect(a.beginVoyage(island.id).ok).toBe(true);
    a.advance(7);
    const saved = a.serialize();
    const b = new ExpeditionSystem(99);
    b.deserialize(saved, 1);
    expect(b.serialize()).toEqual(saved);
    a.advance(10); b.advance(10);
    expect(b.serialize()).toEqual(a.serialize());
  });

  it('rejects malformed and unsupported save versions', () => {
    const s = new ExpeditionSystem(1);
    expect(() => s.deserialize({}, 1)).toThrow(/Unsupported|Malformed/);
    const saved = s.serialize();
    expect(() => s.deserialize({ ...saved, version: 2 }, 2)).toThrow(/Unsupported/);
  });

  it('re-seeds the archipelago and ship state for a newly selected world seed', () => {
    const s = readyShip(88);
    const previous = s.listIslands();
    s.reseed(99);
    expect(s.listIslands()).toEqual(new ExpeditionSystem(99).listIslands());
    expect(s.listIslands()).not.toEqual(previous);
    expect(s.getShip().parts).toEqual({});
    expect(s.getShip().position).toEqual({ x: 0, z: 0 });
  });

  it('resets ship, weather and discoveries without changing the world seed', () => {
    const s = readyShip(88);
    s.setWeather('storm'); s.recruit('Mika', 'carpenter');
    s.reset();
    expect(s.getWeather()).toBe('breeze');
    expect(s.getShip().crew).toHaveLength(0);
    expect(s.getShip().parts).toEqual({});
    expect(s.listIslands()).toEqual(new ExpeditionSystem(88).listIslands());
  });
});
