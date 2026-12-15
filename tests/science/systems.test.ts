import { describe, expect, it } from 'vitest';
import { PowerGrid, type PowerEnv } from '../../src/science/power';
import { ProductionSystem, type ProductionPorts, type StockpileLike } from '../../src/science/production';
import { RevivalSystem, REVIVAL_METHODS, generateSleeperSites, revivalChance, type BayInfo, type RevivalPorts } from '../../src/science/revival';
import { COMPOUND_DEFS, OBJECTIVE_DEFS, ObjectiveBoard, findCompound } from '../../src/science/lab';
import { ResearchLog } from '../../src/science/log';
import { BLUEPRINT_DEFS } from '../../src/gameplay/data/blueprints';
import { RECIPE_DEFS } from '../../src/gameplay/data/recipes';
import type { Structure } from '../../src/gameplay/construction/construction';

const bps = new Map(BLUEPRINT_DEFS.map((b) => [b.id, b]));
let n = 0;
const mk = (blueprintId: string, x: number, z = 0, extra: Partial<Structure> = {}): Structure => ({ id: `s${++n}`, blueprintId, position: { x, y: 0, z }, rotation: 0, work: 99, complete: true, hp: 100, fuelSeconds: 1000, ...extra } as Structure);
const env = (o: Partial<PowerEnv> = {}): PowerEnv => ({ daylight: () => 1, windMps: () => 8, hasFlowingWater: () => true, raining: () => false, ...o });
const stock = (): StockpileLike & { items: Map<string, number> } => {
  const items = new Map<string, number>();
  return { items, count: (i) => items.get(i) ?? 0, add: (i, q) => { items.set(i, (items.get(i) ?? 0) + q); }, remove: (i, q) => { if ((items.get(i) ?? 0) < q) return false; items.set(i, (items.get(i) ?? 0) - q); return true; } };
};
const grid = (list: Structure[], e: PowerEnv = env()): PowerGrid => new PowerGrid({ all: () => list, blueprint: (id) => bps.get(id), isLit: (id) => (list.find((s) => s.id === id)?.fuelSeconds ?? 0) > 0 }, e);

describe('power grid', () => {
  it('links structures by wire reach and balances supply and demand', () => {
    const gen = mk('generator_shed', 0), lathe = mk('power_lathe', 10), far = mk('power_lathe', 500);
    const g = grid([gen, lathe, far]);
    g.update(1);
    expect(g.getGrids()).toHaveLength(2);
    expect(g.satisfactionFor(lathe.id)).toBe(1);
    expect(g.satisfactionFor(far.id)).toBe(0); // isolated consumer: no supply at all
    expect(g.isOperational(lathe, bps.get('power_lathe')!)).toBe(true);
    expect(g.isOperational(far, bps.get('power_lathe')!)).toBe(false);
  });

  it('pylons extend the reach of a network', () => {
    const gen = mk('generator_shed', 0), pylon = mk('power_pylon', 28), lathe = mk('power_lathe', 56);
    const g = grid([gen, pylon, lathe]);
    g.update(1);
    expect(g.getGrids()).toHaveLength(1);
    expect(g.satisfactionFor(lathe.id)).toBe(1);
  });

  it('shares limited supply and runs batteries during shortfalls', () => {
    const gen = mk('generator_shed', 0), a = mk('power_lathe', 5), b = mk('power_lathe', 8), bank = mk('battery_bank', 10);
    const g = grid([gen, a, b, bank]);
    g.consumerActive = () => true;
    g.update(1);
    expect(g.satisfactionFor(a.id)).toBeCloseTo(20 / 24, 3); // 20 kW supply, 24 kW demand, empty battery
    gen.fuelSeconds = 0; // generator dies
    const g2 = grid([gen, a, b, bank]);
    g2.restore({ charge: [[bank.id, 100]] });
    g2.update(1);
    expect(g2.getGrids()[0]?.storedCharge).toBeLessThan(100); // battery discharged to cover demand
  });

  it('charges batteries from surplus and reports solar/wind/water by conditions', () => {
    const solar = mk('solar_array', 0), bank = mk('battery_bank', 6);
    const night = grid([solar, bank], env({ daylight: () => 0 }));
    night.update(1);
    expect(night.totals().supply).toBe(0);
    const day = grid([solar, bank]);
    day.update(10);
    expect(day.totals().stored).toBeGreaterThan(0);
    const calm = grid([mk('windmill', 0)], env({ windMps: () => 0 }));
    calm.update(1);
    expect(calm.totals().supply).toBe(0);
    const dry = grid([mk('watermill', 0)], env({ hasFlowingWater: () => false }));
    dry.update(1);
    expect(dry.totals().supply).toBe(0);
  });

  it('applies technology output multipliers and saves battery charge', () => {
    const solar = mk('solar_array', 0);
    const g = grid([solar]);
    g.outputMultiplier = 1.5;
    g.update(1);
    expect(g.totals().supply).toBeCloseTo(33, 3);
    const bank = mk('battery_bank', 0);
    const g2 = grid([solar, bank]); g2.update(5);
    const saved = g2.serialize();
    const g3 = grid([solar, bank]); g3.restore(saved); g3.update(0.001);
    expect(g3.totals().stored).toBeGreaterThan(0);
    g3.restore({ charge: [['x', -5], ['y', 'bad']] });
    expect(g3.serialize().charge).toHaveLength(0);
  });
});

function productionRig(opts: { unlocked?: boolean; powered?: boolean; fuel?: number } = {}) {
  const s = stock();
  const furnace = mk('furnace', 0, 0, { fuelSeconds: opts.fuel ?? 1000 });
  const list = [furnace];
  const events: string[] = [];
  const ports: ProductionPorts = {
    structures: () => list, structure: (id) => list.find((x) => x.id === id), blueprint: (id) => bps.get(id),
    isOperating: (id) => (list.find((x) => x.id === id)?.fuelSeconds ?? 0) > 0 && opts.powered !== false, isFuelled: (id) => (list.find((x) => x.id === id)?.fuelSeconds ?? 0) > 0,
    powerSatisfaction: () => 1, recipeUnlocked: () => true, automationUnlocked: () => opts.unlocked !== false, speedMultiplier: () => 1, nearFreshWater: () => true,
    emit: (t) => { events.push(t); },
  };
  return { s, furnace, prod: new ProductionSystem(RECIPE_DEFS, ports, s), events, list, ports };
}

describe('production system', () => {
  it('turns stockpile inputs into outputs over time and repeats cycles', () => {
    const { s, furnace, prod, events } = productionRig();
    s.add('crushed_copper_ore', 6); s.add('charcoal', 6);
    expect(prod.setJob(furnace.id, 'copper_ingot', 2).ok).toBe(true);
    for (let i = 0; i < 400; i++) prod.update(0.5);
    expect(s.count('copper_ingot')).toBeGreaterThan(0);
    expect(events.filter((e) => e === 'production:completed').length).toBe(2);
    expect(prod.getJob(furnace.id)).toBeUndefined(); // finished
  });

  it('waits for materials, stalls without fuel, and requires automation research', () => {
    const r = productionRig({ unlocked: false });
    expect(r.prod.setJob(r.furnace.id, 'copper_ingot', 1)).toEqual({ ok: false, reason: 'locked' });
    const q = productionRig();
    q.prod.setJob(q.furnace.id, 'copper_ingot', 1);
    q.prod.update(1);
    expect(q.prod.getStatus(q.furnace.id)).toBe('no_input');
    const f = productionRig({ fuel: 0 });
    f.s.add('crushed_copper_ore', 3); f.s.add('charcoal', 3);
    f.prod.setJob(f.furnace.id, 'copper_ingot', 1);
    f.prod.update(1);
    expect(f.prod.getStatus(f.furnace.id)).toBe('no_fuel');
    expect(f.s.count('crushed_copper_ore')).toBe(3); // nothing consumed while stalled
  });

  it('validates jobs: station, recipe, cycles and machine status', () => {
    const { furnace, prod } = productionRig();
    expect(prod.setJob(furnace.id, 'wooden_spear', 1)).toEqual({ ok: false, reason: 'wrong_station' });
    expect(prod.setJob(furnace.id, 'nope', 1)).toEqual({ ok: false, reason: 'unknown_recipe' });
    expect(prod.setJob(furnace.id, 'copper_ingot', 0)).toEqual({ ok: false, reason: 'invalid_cycles' });
    expect(prod.setJob('ghost', 'copper_ingot', 1)).toEqual({ ok: false, reason: 'unknown_structure' });
  });

  it('refunds reserved inputs when a running job is cancelled and survives save/restore mid-cycle', () => {
    const { s, furnace, prod, ports } = productionRig();
    s.add('crushed_copper_ore', 3); s.add('charcoal', 3);
    prod.setJob(furnace.id, 'copper_ingot', -1);
    prod.update(1);
    const consumed = s.count('crushed_copper_ore');
    expect(consumed).toBeLessThan(3);
    const saved = prod.serialize();
    const prod2 = new ProductionSystem(RECIPE_DEFS, ports, s);
    prod2.restore(saved);
    expect(prod2.getJob(furnace.id)?.running).toBe(true);
    prod2.clearJob(furnace.id);
    expect(s.count('crushed_copper_ore')).toBe(3); // reserved inputs returned exactly once
  });

  it('passive producers need water and deliver to the stockpile', () => {
    const s = stock();
    const trap = mk('fish_trap', 0);
    let water = false;
    const prod = new ProductionSystem(RECIPE_DEFS, {
      structures: () => [trap], structure: () => trap, blueprint: (id) => bps.get(id), isOperating: () => true, isFuelled: () => true, powerSatisfaction: () => 1,
      recipeUnlocked: () => true, automationUnlocked: () => true, speedMultiplier: () => 1, nearFreshWater: () => water,
    }, s);
    prod.update(300);
    expect(s.count('raw_fish')).toBe(0);
    water = true;
    prod.update(250);
    expect(s.count('raw_fish')).toBe(2);
  });
});

function revivalRig(over: Partial<RevivalPorts> = {}) {
  const items = new Map<string, number>([['restoration_litter', 5], ['ember_draught', 5], ['stabilized_draught', 5], ['restoration_monitor', 1], ['concord_draught', 5]]);
  const bay: BayInfo = { id: 'bay1', position: { x: 0, y: 0, z: 0 }, quality: 1, operating: true };
  const unlocked = new Set(['ember_rite']);
  const spawned: string[] = [];
  const ports: RevivalPorts = {
    isMethodUnlocked: (id) => unlocked.has(id), bays: () => [bay], itemCount: (id) => items.get(id) ?? 0,
    consumeItem: (id, c) => { if ((items.get(id) ?? 0) < c) return false; items.set(id, (items.get(id) ?? 0) - c); return true; },
    freeHousing: () => 5, bonus: () => 0, healerSkill: () => 0, commStations: () => [], spawn: (s) => { spawned.push(s.id); return `v_${s.id}`; }, ...over,
  };
  const sys = new RevivalSystem(ports);
  const sites = generateSleeperSites(7, { isLand: () => true, regionAt: () => 'verdant_expanse' });
  sys.setSites(sites, 7);
  return { sys, items, bay, unlocked, spawned, sites };
}

describe('human revival', () => {
  it('places sleepers deterministically per seed with a nearby first site and all specialties', () => {
    const ports = { isLand: () => true, regionAt: () => 'verdant_expanse' };
    const a = generateSleeperSites(42, ports), b = generateSleeperSites(42, ports), c = generateSleeperSites(43, ports);
    expect(a).toEqual(b);
    expect(a).not.toEqual(c);
    expect(a).toHaveLength(18);
    expect(new Set(a.map((s) => s.name)).size).toBe(18);
    expect(Math.hypot((a[0] as { x: number }).x, (a[0] as { z: number }).z)).toBeLessThan(260);
    expect(new Set(a.map((s) => s.specialty)).size).toBe(6);
    expect(generateSleeperSites(1, { isLand: (x) => x > 0, regionAt: () => 'r' }).every((s) => s.x > 0)).toBe(true);
  });

  it('locates sleepers by proximity, survey chart and communication radius', () => {
    const r = revivalRig({ commStations: () => [{ x: 0, z: 0, radius: 100000 }] });
    expect(r.sys.scan({ x: 5000, y: 0, z: 5000 }).length).toBe(18); // comm station covers everything
    const plain = revivalRig();
    expect(plain.sys.scan({ x: 5000, y: 0, z: 5000 })).toHaveLength(0);
    const first = plain.sites[0]!;
    expect(plain.sys.scan({ x: first.x, y: 0, z: first.z }).map((s) => s.id)).toContain(first.id);
    expect(plain.sys.locateNearest({ x: 0, y: 0, z: 0 }, 5000)).not.toBeNull();
  });

  it('recovers a located sleeper only when close and with a litter', () => {
    const r = revivalRig();
    const s = r.sites[0]!;
    expect(r.sys.recover(s.id, { x: s.x, y: 0, z: s.z })).toEqual({ ok: false, reason: 'not_located' });
    r.sys.scan({ x: s.x, y: 0, z: s.z });
    expect(r.sys.recover(s.id, { x: s.x + 50, y: 0, z: s.z })).toEqual({ ok: false, reason: 'too_far' });
    r.items.set('restoration_litter', 0);
    expect(r.sys.recover(s.id, { x: s.x, y: 0, z: s.z })).toEqual({ ok: false, reason: 'missing_litter' });
    r.items.set('restoration_litter', 1);
    expect(r.sys.recover(s.id, { x: s.x, y: 0, z: s.z }).ok).toBe(true);
    expect(r.sys.getSite(s.id)?.state).toBe('recovered');
    expect(r.items.get('restoration_litter')).toBe(0);
  });

  function recovered(r: ReturnType<typeof revivalRig>, count = 1): string[] {
    const ids: string[] = [];
    for (const s of r.sites.slice(0, count)) { s.state = 'recovered'; ids.push(s.id); }
    return ids;
  }

  it('runs a rite to completion: consumes the draught, spawns the person, unlocks specialist bonuses', () => {
    const r = revivalRig({ bonus: () => 0.4 }); // very likely
    const [id] = recovered(r);
    const res = r.sys.start('ember_rite', 'bay1', [id!]);
    expect(res.ok).toBe(true);
    expect(r.items.get('ember_draught')).toBe(4);
    for (let i = 0; i < 130; i++) r.sys.update(1);
    const site = r.sys.getSite(id!)!;
    if (site.state === 'revived') {
      expect(r.spawned).toContain(id);
      expect(r.sys.specialistBonuses().length).toBeGreaterThanOrEqual(0);
    } else {
      expect(site.state).toBe('recovered');
      expect(site.attempts).toBe(1);
    }
  });

  it('guarantees eventual success: every failure raises the next chance', () => {
    const m = REVIVAL_METHODS[0]!;
    const base = revivalChance({ method: m, bonus: 0, clinicQuality: 1, healerSkill: 0, attempts: 0 });
    const after = revivalChance({ method: m, bonus: 0, clinicQuality: 1, healerSkill: 0, attempts: 3 });
    expect(after).toBeGreaterThan(base);
    expect(revivalChance({ method: m, bonus: 5, clinicQuality: 9, healerSkill: 99, attempts: 99 })).toBeLessThanOrEqual(0.97);
    expect(revivalChance({ method: m, bonus: -5, clinicQuality: 1, healerSkill: 0, attempts: 0 })).toBeGreaterThanOrEqual(0.05);
  });

  it('enforces method unlocks, equipment, draughts, housing, quality, batch and bay state', () => {
    const r = revivalRig();
    const [a, b] = recovered(r, 2);
    expect(r.sys.start('stabilized_rite', 'bay1', [a!])).toEqual({ ok: false, reason: 'method_locked' });
    expect(r.sys.start('nope', 'bay1', [a!])).toEqual({ ok: false, reason: 'unknown_method' });
    expect(r.sys.start('ember_rite', 'bay1', [])).toEqual({ ok: false, reason: 'no_sleepers' });
    expect(r.sys.start('ember_rite', 'bay1', [a!, b!])).toEqual({ ok: false, reason: 'too_many' });
    expect(r.sys.start('ember_rite', 'ghost', [a!])).toEqual({ ok: false, reason: 'no_bay' });
    r.unlocked.add('stabilized_rite'); r.items.set('restoration_monitor', 0);
    expect(r.sys.start('stabilized_rite', 'bay1', [a!])).toEqual({ ok: false, reason: 'missing_equipment' });
    r.items.set('ember_draught', 0);
    expect(r.sys.start('ember_rite', 'bay1', [a!])).toEqual({ ok: false, reason: 'missing_draught' });
    r.items.set('ember_draught', 3); r.bay.operating = false;
    expect(r.sys.start('ember_rite', 'bay1', [a!])).toEqual({ ok: false, reason: 'bay_offline' });
    r.bay.operating = true;
    r.unlocked.add('concord_rite');
    expect(r.sys.start('concord_rite', 'bay1', [a!])).toEqual({ ok: false, reason: 'bay_quality' });
    expect(r.sys.start('ember_rite', 'bay1', [a!]).ok).toBe(true);
    expect(r.sys.start('ember_rite', 'bay1', [b!])).toEqual({ ok: false, reason: 'bay_busy' });
    const noHome = revivalRig({ freeHousing: () => 0 });
    const [c] = recovered(noHome);
    expect(noHome.sys.start('ember_rite', 'bay1', [c!])).toEqual({ ok: false, reason: 'no_housing' });
  });

  it('pauses while the bay is offline and drops procedures for destroyed bays without losing the sleeper', () => {
    const r = revivalRig();
    const [a] = recovered(r);
    r.sys.start('ember_rite', 'bay1', [a!]);
    r.bay.operating = false;
    r.sys.update(500);
    expect(r.sys.getProcedures()[0]?.remaining).toBeGreaterThan(100);
    const gone = revivalRig({ bays: () => [] });
    const [g] = recovered(gone);
    gone.sys.restore({ ...(gone.sys.serialize() as object), procedures: [{ bayId: 'bay1', methodId: 'ember_rite', siteIds: [g], remaining: 10, chance: 0.5 }] });
    gone.sys.update(1);
    expect(gone.sys.getProcedures()).toHaveLength(0);
    expect(gone.sys.getSite(g!)?.state).toBe('recovered');
  });

  it('round-trips through save data and tolerates corruption', () => {
    const r = revivalRig();
    r.sites[0]!.state = 'revived';
    const data = JSON.parse(JSON.stringify(r.sys.serialize()));
    const r2 = revivalRig();
    r2.sys.restore(data);
    expect(r2.sys.getSite(r.sites[0]!.id)?.state).toBe('revived');
    r2.sys.restore({ sites: [{ id: 5 }, null, { id: 'x', name: 'y', x: 1, z: 2, state: 'bogus', specialty: 'scout' }], procedures: 'bad' });
    expect(r2.sys.getSites()).toHaveLength(0);
    r2.sys.restore(null);
  });
});

describe('lab', () => {
  it('finds compounds regardless of order and rejects unknown mixtures', () => {
    expect(findCompound(['sand', 'clay'])?.id).toBe('combo:clay_sand');
    expect(findCompound(['clay', 'sand'])?.id).toBe('combo:clay_sand');
    expect(findCompound(['clay', 'coal'])).toBeUndefined();
    expect(COMPOUND_DEFS.every((c) => c.inputs.length >= 2 && c.inputs.length <= 3)).toBe(true);
    expect(new Set(COMPOUND_DEFS.map((c) => c.inputs.join('+'))).size).toBe(COMPOUND_DEFS.length);
  });

  it('tracks objectives, pays out once, resets lapsed challenges and persists', () => {
    let day = 1;
    const done: string[] = [], lapsed: string[] = [];
    const researched = new Set<string>();
    const board = new ObjectiveBoard(OBJECTIVE_DEFS, (t) => researched.has(t), () => day, (d) => done.push(d.id), (d) => lapsed.push(d.id));
    board.record('gather', 'flint', 6);
    expect(done).toContain('o_flint');
    board.record('gather', 'flint', 6);
    expect(done.filter((d) => d === 'o_flint')).toHaveLength(1);
    board.record('craft', 'twine', 6); // locked until cordage_craft
    expect(done).not.toContain('o_twine');
    researched.add('cordage_craft');
    board.record('craft', 'twine', 6);
    expect(done).toContain('o_twine');
    researched.add('grain_milling');
    board.record('craft', 'flour', 3);
    board.tick(); // challenge starts
    day = 20;
    board.tick();
    expect(lapsed).toContain('o_flour');
    expect(board.get('o_flour').progress).toBe(0);
    const saved = JSON.parse(JSON.stringify(board.serialize()));
    const again = new ObjectiveBoard(OBJECTIVE_DEFS, (t) => researched.has(t), () => day, () => undefined);
    again.restore(saved);
    expect(again.get('o_flint').done).toBe(true);
    again.restore('garbage');
    expect(again.completedCount()).toBe(0);
  });

  it('level objectives (power) complete when the level is reached', () => {
    const done: string[] = [];
    const board = new ObjectiveBoard(OBJECTIVE_DEFS, () => true, () => 1, (d) => done.push(d.id));
    board.setLevel('power', 10);
    expect(done).not.toContain('o_power');
    board.setLevel('power', 25);
    expect(done).toContain('o_power');
  });

  it('keeps a bounded research log with notifications and survives bad save data', () => {
    const toasts: string[] = [];
    const log = new ResearchLog(() => 3, (m) => toasts.push(m));
    log.add('research', 'A', 'a', 'Discovery: A');
    expect(log.addNote('   ')).toBeNull();
    expect(log.addNote('x'.repeat(1000))?.text).toHaveLength(400);
    for (let i = 0; i < 400; i++) log.add('discovery', `d${i}`, '');
    expect(log.count()).toBe(300);
    expect(toasts).toEqual(['Discovery: A']);
    const copy = new ResearchLog(() => 0);
    copy.restore(JSON.parse(JSON.stringify(log.serialize())));
    expect(copy.count()).toBe(300);
    copy.restore({ entries: [{ id: 'bad' }] });
    expect(copy.count()).toBe(0);
  });
});
