import { describe, expect, it } from 'vitest';
import { MAX_RESTORED_STRUCTURES, MAX_STRUCTURES } from '../../src/gameplay/construction/construction';
import { buildNow, makeGame, unlockTechs } from '../helpers/gameHelpers';

type Game = ReturnType<typeof makeGame>;
const contributor = (t: Game) => {
  const c = t.saves.contributors.get('gameplay');
  if (!c) throw new Error('gameplay contributor missing');
  return c;
};
const roundTrip = (t: Game): void => { const c = contributor(t); c.deserialize(JSON.parse(JSON.stringify(c.serialize())), c.version); };

describe('inventory sorting', () => {
  it('merges partial stacks, orders by category, conserves every item and keeps tool wear', () => {
    const { g } = makeGame();
    g.inventory.add('stone', 20);
    g.inventory.add('wood', 30);
    g.inventory.add('stone_axe', 1);
    g.inventory.add('wood', 40); // 30 + 40 -> stacks of 50 + 20 after sorting
    const axe = g.inventory.getSlots().findIndex((s) => s?.itemId === 'stone_axe');
    g.inventory.damageTool(axe, 5);
    const wear = g.inventory.getSlots()[axe]?.durability;
    const before = { wood: g.inventory.count('wood'), stone: g.inventory.count('stone') };
    g.inventory.sort();
    const slots = g.inventory.getSlots();
    expect(slots[0]?.itemId).toBe('stone_axe'); // tools first
    expect(slots[0]?.durability).toBe(wear);
    expect(g.inventory.count('wood')).toBe(before.wood);
    expect(g.inventory.count('stone')).toBe(before.stone);
    expect(slots.filter((s) => s?.itemId === 'wood').map((s) => s?.count)).toEqual([50, 20]);
    expect(slots.slice(4).every((s) => s === null)).toBe(true);
    const snapshot = JSON.stringify(g.inventory.serialize());
    g.inventory.sort();
    expect(JSON.stringify(g.inventory.serialize())).toBe(snapshot); // idempotent
  });
});

describe('discard validation', () => {
  it('only accepts sane counts of items that are actually held', () => {
    const { g } = makeGame();
    g.inventory.add('stone', 5);
    for (const bad of [0, -1, 1.5, Number.NaN, Infinity, 10_000]) expect(g.discardItem('stone', bad)).toEqual({ ok: false, reason: 'invalid_count' });
    expect(g.discardItem('nope', 1)).toEqual({ ok: false, reason: 'unknown_item' });
    expect(g.discardItem('stone', 6)).toEqual({ ok: false, reason: 'missing_item' });
    expect(g.inventory.count('stone')).toBe(5);
    expect(g.discardItem('stone', 5)).toEqual({ ok: true });
    expect(g.inventory.count('stone')).toBe(0);
  });
  it('cannot be used by a dead player', () => {
    const { g } = makeGame();
    g.inventory.add('stone', 2);
    g.vitals.restore({ ...g.vitals.serialize(), health: 0, dead: true });
    expect(g.discardItem('stone', 1)).toEqual({ ok: false, reason: 'dead' });
  });
});

describe('nearby storage and consume', () => {
  it('lists only finished storage within reach', () => {
    const { g, player } = makeGame();
    unlockTechs(g, ['communal_hearth']);
    const near = buildNow(g, 'storage_chest', 10, 10);
    buildNow(g, 'storage_chest', 400, 400);
    player.moveTo(10, 10);
    expect(g.getNearbyStorage().map((s) => s.id)).toEqual([near]);
    player.moveTo(300, 300);
    expect(g.getNearbyStorage()).toEqual([]);
  });

  it('applyConsumedEffect changes vitals but never touches the pack', () => {
    const { g } = makeGame();
    g.vitals.restore({ ...g.vitals.serialize(), hunger: 20 });
    g.inventory.add('bandage', 2);
    expect(g.applyConsumedEffect('bandage')).toEqual({ ok: true });
    expect(g.inventory.count('bandage')).toBe(2);
    expect(g.applyConsumedEffect('stone')).toEqual({ ok: false, reason: 'not_consumable' });
    expect(g.applyConsumedEffect('ghost')).toEqual({ ok: false, reason: 'not_consumable' });
  });
});

describe('well fed', () => {
  const hearty = (g: Game['g']): string => {
    const food = g.items.all().find((d) => d.consumable && (d.consumable.hunger ?? 0) >= 30 && !d.consumable.sicknessSeconds);
    if (!food) throw new Error('no hearty food in data');
    return food.id;
  };

  it('hearty safe food grants a bonus that slows hunger and boosts healing; raw food does not', () => {
    const { g } = makeGame();
    const id = hearty(g);
    g.vitals.restore({ ...g.vitals.serialize(), hunger: 40 });
    g.vitals.applyConsumable(g.items.get(id).consumable!);
    expect(g.vitals.getWellFedSeconds()).toBe(120);
    expect(g.getSurvivalStatus().some((e) => e.id === 'well_fed')).toBe(true);
    const raw = makeGame().g;
    raw.vitals.applyConsumable({ hunger: 30, sicknessSeconds: 40 });
    expect(raw.vitals.getWellFedSeconds()).toBe(0);
    // Slower hunger drain while well fed.
    const a = makeGame().g; const b = makeGame().g;
    a.vitals.applyConsumable({ hunger: 0 });
    b.vitals.applyConsumable({ hunger: 30 });
    a.vitals.restore({ ...a.vitals.serialize(), hunger: 80 });
    b.vitals.restore({ ...b.vitals.serialize(), hunger: 80, wellFedSeconds: 120 });
    for (let i = 0; i < 100; i++) { a.update(1); b.update(1); }
    expect(b.vitals.state.hunger).toBeGreaterThan(a.vitals.state.hunger);
    // Expires and is capped.
    for (let i = 0; i < 6; i++) b.vitals.applyConsumable(g.items.get(id).consumable!);
    expect(b.vitals.getWellFedSeconds()).toBeLessThanOrEqual(300);
    for (let i = 0; i < 400; i++) b.vitals.update(1, { position: { x: 0, y: 0, z: 0 }, ambientC: 18, raining: false });
    expect(b.vitals.getWellFedSeconds()).toBe(0);
  });

  it('persists, tolerates old saves without the field, and clamps absurd values', () => {
    const t = makeGame();
    t.g.vitals.applyConsumable({ hunger: 40 });
    roundTrip(t);
    expect(t.g.vitals.getWellFedSeconds()).toBeGreaterThan(100);
    const c = contributor(t);
    const data = JSON.parse(JSON.stringify(c.serialize())) as { vitals: Record<string, unknown> };
    delete data.vitals.wellFedSeconds;
    c.deserialize(data, c.version);
    expect(t.g.vitals.getWellFedSeconds()).toBe(0);
    data.vitals.wellFedSeconds = 1e9;
    c.deserialize(data, c.version);
    expect(t.g.vitals.getWellFedSeconds()).toBe(300); // clamped, not rejected
    data.vitals.wellFedSeconds = 'lots';
    expect(() => c.deserialize(data, c.version)).toThrow(); // wrong type is a corrupt save
  });
});

describe('sleeping', () => {
  it('beds restore stamina and health, ease sickness, cost food and water, and have a cooldown', () => {
    const { g, player } = makeGame();
    const bed = buildNow(g, 'lean_to', 5, 5);
    const stone = buildNow(g, 'campfire', 30, 30);
    player.moveTo(5, 5);
    expect(g.getInteractables({ x: 5, y: 0, z: 5 }).find((i) => i.id === bed)?.actions).toContain('rest');
    g.vitals.restore({ ...g.vitals.serialize(), health: 50, stamina: 10, sicknessSeconds: 90, hunger: 60, thirst: 60 });
    expect(g.perform(bed, { type: 'rest' })).toMatchObject({ ok: true });
    const s = g.vitals.state;
    expect(s).toMatchObject({ stamina: 100, health: 75, sicknessSeconds: 30, hunger: 52, thirst: 52 });
    expect(g.perform(bed, { type: 'rest' })).toEqual({ ok: false, reason: 'cooldown' });
    player.moveTo(30, 30);
    expect(g.perform(stone, { type: 'rest' })).toEqual({ ok: false, reason: 'not_a_bed' });
  });

  it('refuses when too hungry or thirsty and when dead, changing nothing', () => {
    const { g, player } = makeGame();
    const bed = buildNow(g, 'lean_to', 5, 5);
    player.moveTo(5, 5);
    g.vitals.restore({ ...g.vitals.serialize(), health: 50, hunger: 10 });
    expect(g.perform(bed, { type: 'rest' })).toEqual({ ok: false, reason: 'too_hungry' });
    g.vitals.restore({ ...g.vitals.serialize(), health: 50, hunger: 90, thirst: 5 });
    expect(g.perform(bed, { type: 'rest' })).toEqual({ ok: false, reason: 'too_thirsty' });
    expect(g.vitals.state.health).toBe(50);
    g.vitals.restore({ ...g.vitals.serialize(), health: 0, dead: true });
    expect(g.perform(bed, { type: 'rest' })).toEqual({ ok: false, reason: 'dead' });
  });
});

describe('structure limits and restore', () => {
  const fakeStructures = (n: number) => Array.from({ length: n }, (_, i) => ({
    id: `s${i}`, blueprintId: 'campfire', position: { x: 3000 + i * 5, y: 0, z: 3000 }, rotationY: 0, complete: true, workDone: 3, hp: 20, fuelSeconds: 0, storage: null,
  }));

  it('loads an over-cap legacy save in full with a warning, blocks new building, and allows it again after demolition', () => {
    const t = makeGame();
    const c = contributor(t);
    const data = JSON.parse(JSON.stringify(c.serialize())) as { construction: { structures: unknown[]; nextId: number } };
    data.construction.structures = fakeStructures(MAX_STRUCTURES + 5);
    data.construction.nextId = 10_000;
    c.deserialize(data, c.version);
    expect(t.g.construction.getStructureCount()).toBe(MAX_STRUCTURES + 5);
    t.g.inventory.add('wood', 3); t.g.inventory.add('stone', 3);
    expect(t.g.construction.place('campfire', 0, 0, 0, t.g.inventory)).toEqual({ ok: false, reason: 'structure_limit' });
    for (let i = 0; i < 6; i++) t.g.construction.demolish(`s${i}`, t.g.inventory);
    expect(t.g.construction.place('campfire', 0, 0, 0, t.g.inventory).ok).toBe(true);
  });

  it('rejects an absurd structure count as corrupt WITHOUT touching the live game', () => {
    const t = makeGame();
    const keep = buildNow(t.g, 'campfire', 30, 30);
    const c = contributor(t);
    const data = JSON.parse(JSON.stringify(c.serialize())) as { construction: { structures: unknown[] } };
    data.construction.structures = fakeStructures(MAX_RESTORED_STRUCTURES + 1);
    expect(() => c.deserialize(data, c.version)).toThrow();
    expect(t.g.construction.getStructure(keep)).toBeDefined();
    expect(t.g.construction.getStructureCount()).toBe(1);
  });

  it('upgrades are allowed at the cap (in place) because they do not add a structure', () => {
    const { g } = makeGame();
    unlockTechs(g, ['shelter_building']);
    const id = buildNow(g, 'lean_to', 60, 60);
    const map = (g.construction as unknown as { structures: Map<string, unknown> }).structures;
    for (let i = 0; map.size < MAX_STRUCTURES; i++) map.set(`f${i}`, { id: `f${i}`, blueprintId: 'campfire', position: { x: 5000 + i * 10, y: 0, z: 5000 }, rotationY: 0, complete: true, workDone: 3, hp: 20, fuelSeconds: 0 });
    for (const c of g.construction.upgradeCost(id) ?? []) g.inventory.add(c.itemId, c.count);
    expect(g.construction.upgrade(id, g.inventory).ok).toBe(true);
  });
});

describe('guest clothing held in trust by the host', () => {
  it('survives saving the host world without being lost or leaking into shared state', () => {
    const t = makeGame();
    t.g.inventory.add('hide_wrap', 1);
    expect(t.g.peerEquipment.equip('guest-1', 'hide_wrap')).toEqual({ ok: true });
    expect(t.g.inventory.count('hide_wrap')).toBe(0);
    const shared = t.g.serializeSharedState() as Record<string, unknown>;
    expect(shared.peerWorn).toBeUndefined();
    expect(shared.equipment).toBeUndefined();
    const saved = contributor(t).serialize() as Record<string, unknown>;
    expect(saved.peerWorn).toEqual(['hide_wrap']);
    roundTrip(t);
    expect(t.g.inventory.count('hide_wrap')).toBe(1); // folded back into the host's pack on load
  });

  it('a guest cannot wear an item another player already wears, and releasing returns it', () => {
    const { g } = makeGame();
    g.inventory.add('hide_wrap', 1);
    expect(g.peerEquipment.equip('a', 'hide_wrap')).toEqual({ ok: true });
    expect(g.peerEquipment.equip('b', 'hide_wrap')).toEqual({ ok: false, reason: 'missing_item' });
    expect(g.peerEquipment.worn('b')).toEqual({});
    expect(g.peerEquipment.release('a')).toEqual({ returned: 1, kept: 0 });
    expect(g.inventory.count('hide_wrap')).toBe(1);
  });
});

describe('crafting queue cancellation', () => {
  it('refunds exactly the ingredients that were consumed', () => {
    const { g } = makeGame();
    g.inventory.add('hide', 3); g.inventory.add('rope', 1);
    const q = g.crafting.enqueue('hide_wrap');
    if (!q.ok) throw new Error(q.reason);
    expect(g.inventory.count('hide')).toBe(0);
    expect(g.crafting.cancel(q.queueId)).toBe(true);
    expect(g.inventory.count('hide')).toBe(3);
    expect(g.inventory.count('rope')).toBe(1);
    expect(g.crafting.cancel(q.queueId)).toBe(false); // cannot refund twice
    expect(g.inventory.count('hide')).toBe(3);
  });
});
