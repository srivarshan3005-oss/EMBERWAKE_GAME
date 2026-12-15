import { describe, expect, it } from 'vitest';
import { TECH_DEFS } from '../../src/gameplay/data/tech';
import { buildNow, makeGame, unlockTechs } from '../helpers/gameHelpers';

// Controlled fixture: prerequisites, the research table and materials are granted directly.
const TECH = 'structural_engineering'; // costs 6 planks + 10 nails
const PLANKS = 6;
const NAILS = 10;

function started(slots = 6) {
  const t = makeGame(1, slots);
  const { g } = t;
  unlockTechs(g, TECH_DEFS.map((d) => d.id).filter((id) => id !== TECH));
  buildNow(g, 'research_table', 0, 0);
  g.science.grantKnowledge(500);
  const knowledge = g.science.getKnowledge();
  g.inventory.add('planks', PLANKS);
  g.inventory.add('nails', NAILS);
  expect(g.science.startResearch(TECH)).toEqual({ ok: true });
  expect(g.inventory.count('planks') + g.inventory.count('nails')).toBe(0);
  return { ...t, knowledge };
}

const stoneStack = 50;
const fillWithStone = (g: ReturnType<typeof started>['g']): void => {
  const free = g.inventory.getSlots().filter((s) => s === null).length;
  if (free) g.inventory.add('stone', free * stoneStack);
};
const held = (g: ReturnType<typeof started>['g'], id: string): number =>
  g.inventory.count(id) + g.crafting.getPending().filter((p) => p.itemId === id).reduce((n, p) => n + p.count, 0);

describe('research cancellation with a crowded backpack', () => {
  it('holds the whole refund when the backpack is full, then returns it as space opens', () => {
    const { g, knowledge } = started();
    fillWithStone(g);
    expect(g.science.cancelResearch()).toBe(true);
    expect(g.science.getKnowledge()).toBe(knowledge);
    expect(held(g, 'planks')).toBe(PLANKS);
    expect(held(g, 'nails')).toBe(NAILS);
    g.inventory.remove('stone', 2 * stoneStack);
    g.update(1);
    expect(g.inventory.count('planks')).toBe(PLANKS);
    expect(g.inventory.count('nails')).toBe(NAILS);
    expect(g.crafting.getPending()).toEqual([]);
  });

  it('splits a refund between a partially full backpack and the holding tray', () => {
    const { g } = started();
    g.inventory.add('planks', 47); // room for 3 more planks on this stack
    fillWithStone(g);
    g.science.cancelResearch();
    expect(g.inventory.count('planks')).toBe(50);
    expect(held(g, 'planks')).toBe(47 + PLANKS);
    expect(held(g, 'nails')).toBe(NAILS);
  });

  it('cannot be used to duplicate or restart from held materials', () => {
    const { g } = started();
    fillWithStone(g);
    expect(g.science.cancelResearch()).toBe(true);
    expect(g.science.cancelResearch()).toBe(false);
    expect(g.science.startResearch(TECH)).toEqual({ ok: false, reason: 'missing_items' });
    expect(held(g, 'planks')).toBe(PLANKS);
    expect(held(g, 'nails')).toBe(NAILS);
  });

  it('keeps held refunds through save and load, exactly once', () => {
    const a = started();
    fillWithStone(a.g);
    a.g.science.cancelResearch();
    const source = a.saves.contributors.get('gameplay')!;
    const data = JSON.parse(JSON.stringify(source.serialize())) as unknown;
    const b = makeGame(1, 6);
    b.saves.contributors.get('gameplay')!.deserialize(data, source.version);
    expect(held(b.g, 'planks')).toBe(PLANKS);
    expect(held(b.g, 'nails')).toBe(NAILS);
    b.g.inventory.remove('stone', 2 * stoneStack);
    b.g.update(1);
    b.g.update(1);
    expect(b.g.inventory.count('planks')).toBe(PLANKS);
    expect(b.g.inventory.count('nails')).toBe(NAILS);
    expect(b.g.crafting.getPending()).toEqual([]);
  });

  it('uses no holding tray when everything fits', () => {
    const { g } = started();
    g.science.cancelResearch();
    expect(g.inventory.count('planks')).toBe(PLANKS);
    expect(g.inventory.count('nails')).toBe(NAILS);
    expect(g.crafting.getPending()).toEqual([]);
  });
});
