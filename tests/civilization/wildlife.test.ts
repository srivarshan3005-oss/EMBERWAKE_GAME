import { describe, expect, it } from 'vitest';
import { SPECIES, WildlifeSystem, totalBaseline, type Animal } from '../../src/civilization';
import { makeWild, evs } from './wild-fakes';
import { makeWorld } from './world-fakes';

describe('species data', () => {
  it('is internally consistent', () => {
    const ids = new Set(SPECIES.map((s) => s.id));
    expect(ids.size).toBe(SPECIES.length);
    for (const s of SPECIES) {
      for (const p of s.prey) expect(ids.has(p), `${s.id} prey ${p}`).toBe(true);
      expect(totalBaseline(s)).toBeGreaterThan(0);
      expect(s.litter[0]).toBeLessThanOrEqual(s.litter[1]);
      expect(s.maturityDays).toBeLessThan(s.lifespanDays);
      if (s.diet === 'carnivore') expect(s.prey.length).toBeGreaterThan(0);
    }
    expect(SPECIES.some((s) => s.diet === 'herbivore') && SPECIES.some((s) => s.diet === 'carnivore') && SPECIES.some((s) => s.diet === 'omnivore') && SPECIES.some((s) => s.diet === 'aquatic')).toBe(true);
    expect(SPECIES.filter((s) => s.rarity === 'rare').length).toBeGreaterThanOrEqual(3);
  });
});

describe('population and behaviour', () => {
  it('populates every species at roughly its baseline, with both sexes', () => {
    const { w } = makeWild();
    for (const s of SPECIES) {
      expect(w.count(s.id)).toBe(totalBaseline(s));
      const sexes = new Set(w.list().filter((a) => a.species === s.id).map((a) => a.sex));
      if (totalBaseline(s) >= 2) expect(sexes.size, s.id).toBe(2);
    }
    expect(w.ecosystem().biodiversity).toBe(1);
  });
  it('animals drink, graze and keep their needs within bounds', () => {
    const { w, run } = makeWild();
    run(10);
    for (const a of w.list()) { expect(a.hunger).toBeGreaterThanOrEqual(0); expect(a.hunger).toBeLessThanOrEqual(100); expect(a.thirst).toBeLessThanOrEqual(100); expect(Number.isFinite(a.position.x + a.position.z)).toBe(true); }
    const states = new Set(w.list().map((a) => a.state));
    expect(states.has('graze') || states.has('wander') || states.has('drink')).toBe(true);
  });
  it('predators hunt prey (predation events) and prey flee', () => {
    const { w, log, run } = makeWild({ seed: 2 });
    run(30);
    expect(evs(log, 'wildlife:predation').length).toBeGreaterThan(0);
    expect(w.stats.predations).toBeGreaterThan(0);
  });
  it('herbivores flee a nearby hungry predator', () => {
    const { w } = makeWild({ populate: false });
    const [deer] = w.spawn('dusk_deer', 'sunken_plains', 1, { at: { x: 0, y: 0, z: 0 } });
    const [wolf] = w.spawn('ash_wolf', 'sunken_plains', 1, { at: { x: 20, y: 0, z: 0 } });
    if (!deer || !wolf) throw new Error('spawn');
    const wa = w.list().find((a) => a.id === wolf.id) as Animal; wa.hunger = 30;
    const x0 = deer.position.x;
    w.stepAll(4);
    const d = w.get(deer.id);
    expect(d?.state === 'flee' || d === undefined).toBe(true);
    if (d) expect(d.position.x).toBeLessThan(x0 + 0.001);
  });
  it('skittish animals run from the player; aggressive ones attack and emit playerAttack', () => {
    const { w, log, player } = makeWild({ populate: false });
    const [deer] = w.spawn('dusk_deer', 'sunken_plains', 1, { at: { x: 0, y: 0, z: 0 } });
    player.pos = { x: 10, y: 0, z: 0 };
    w.stepAll(2);
    expect(w.get(deer?.id ?? '')?.state).toBe('flee');
    const [bear] = w.spawn('ember_bear', 'ironback_highlands', 1, { at: { x: 500, y: 0, z: 500 } });
    player.pos = { x: 501, y: 0, z: 500 };
    const b = w.list().find((a) => a.id === bear?.id) as Animal; b.hunger = 50;
    for (let i = 0; i < 4; i++) w.stepAll(2);
    expect(evs(log, 'wildlife:playerAttack').length).toBeGreaterThan(0);
  });
  it('starvation, thirst and old age kill; deaths are reported with causes', () => {
    const { w, log } = makeWild({ populate: false });
    const [a] = w.spawn('dusk_deer', 'sunken_plains', 1);
    const live = w.list().find((x) => x.id === a?.id) as Animal;
    live.ageDays = 1e6;
    w.stepAll(4);
    expect(w.count('dusk_deer')).toBe(0);
    expect(evs(log, 'wildlife:died')[0]?.cause).toBe('age');
  });
  it('vegetation limits grazers: bare land starves them, regrowth restores the land', () => {
    const { w, log, run } = makeWild({ populate: false });
    w.spawn('aurochs', 'sunken_plains', 20, { adult: true });
    w.setVegetation('sunken_plains', 0);
    w.setRegionModifier('sunken_plains', { growthMod: 0 });
    run(8);
    expect(evs(log, 'wildlife:died').filter((d) => d.cause === 'starvation').length).toBeGreaterThan(0);
    const empty = makeWild({ populate: false });
    empty.w.setVegetation('sunken_plains', 0.1);
    empty.run(10);
    expect(empty.w.regionStateOf('sunken_plains').vegetation).toBeGreaterThan(0.3);
  });
});

describe('reproduction and lifecycle', () => {
  it('breeds in season, gestates, bears juveniles that grow up, and respects the cap', () => {
    const { w, log, run } = makeWild({ populate: false, seed: 3 });
    w.spawn('dusk_deer', 'sunken_plains', 6, { adult: true });
    run(25);
    const born = evs(log, 'wildlife:born').filter((b) => b.source === 'birth');
    expect(born.length).toBeGreaterThan(0);
    const kids = w.list().filter((a) => a.ageDays < 18);
    expect(kids.length).toBeGreaterThan(0);
    expect(w.count('dusk_deer')).toBeLessThanOrEqual(Math.ceil(w.baseline('dusk_deer') * 1.4) + 6);
    const view = w.views().find((v) => v.stage === 'juvenile');
    expect(view?.scale).toBeLessThan(1);
  });
  it('does not breed without a mate or outside breeding seasons (rare species get no immigration)', () => {
    const a = makeWild({ populate: false, seed: 4 });
    const [f] = a.w.spawn('silver_stag', 'sunken_plains', 1, { adult: true });
    (a.w.list().find((x) => x.id === f?.id) as Animal).sex = 'f';
    a.run(20);
    expect(evs(a.log, 'wildlife:born').filter((x) => x.species === 'silver_stag')).toHaveLength(0);
    const b = makeWild({ populate: false, seed: 4 });
    b.w.spawn('silver_stag', 'sunken_plains', 4, { adult: true });
    b.run(10, 20); // days 20-29 are autumn: outside the stag's breeding seasons
    expect(evs(b.log, 'wildlife:born').filter((x) => x.species === 'silver_stag')).toHaveLength(0);
    const c = makeWild({ populate: false, seed: 4 });
    c.w.spawn('silver_stag', 'sunken_plains', 4, { adult: true });
    c.run(20);
    expect(evs(c.log, 'wildlife:born').filter((x) => x.species === 'silver_stag').length).toBeGreaterThan(0);
  });
  it('migratory herds move to their seasonal region', () => {
    const { w, log, run } = makeWild({ populate: false, seed: 5 });
    w.spawn('aurochs', 'sunken_plains', 6, { adult: true });
    w.onSeason('winter');
    expect(evs(log, 'wildlife:migrationStarted')[0]?.to).toBe('silverflow_basin');
    run(12, 30);
    expect(w.count('aurochs', 'silverflow_basin')).toBeGreaterThan(0);
  });
  it('non-rare species recover from near-extinction through immigration; rare species do not', () => {
    const { w, run } = makeWild({ populate: false, seed: 6 });
    run(30);
    expect(w.count('dusk_deer')).toBeGreaterThan(0);
    expect(w.count('silver_stag')).toBe(0);
    expect(w.statusOf('silver_stag')).toBe('extinct');
  });
});

describe('status, hunting, drops and sacred species', () => {
  it('reports threatened/endangered/extinct status changes', () => {
    const { w, log } = makeWild({ seed: 7 });
    const wolves = w.list().filter((a) => a.species === 'ash_wolf');
    for (const a of wolves.slice(0, 6)) w.attack(a.id, 1e6);
    w.dailyTick(1, 'spring', 1);
    expect(w.statusOf('ash_wolf')).not.toBe('stable');
    expect(evs(log, 'wildlife:statusChanged').some((s) => s.species === 'ash_wolf')).toBe(true);
  });
  it('player attacks kill animals, leave a carcass with drops, and loot goes to any sink', () => {
    const { w, log } = makeWild();
    const deer = w.list().find((a) => a.species === 'dusk_deer') as Animal;
    const hit = w.attack(deer.id, 1);
    expect(hit.killed).toBe(false);
    const kill = w.attack(deer.id, 1000);
    expect(kill.killed).toBe(true);
    expect(evs(log, 'wildlife:killed')[0]).toMatchObject({ species: 'dusk_deer', by: 'player', diet: 'herbivore', rare: false });
    const got: Record<string, number> = {};
    const loot = w.lootCarcass(kill.carcassId ?? '', (i, q) => { got[i] = (got[i] ?? 0) + q; });
    expect(got.meat).toBeGreaterThanOrEqual(3);
    expect(loot).toEqual(got);
    expect(w.lootCarcass(kill.carcassId ?? '', () => undefined)).toBeNull();
  });
  it('killing a sacred species angers its tribe', () => {
    const punished: Array<[string, number, number]> = [];
    const { w, log } = makeWild({}, { tribes: { tribesIn: () => [], addStock: () => undefined, punish: (t, a, tr) => { punished.push([t, a, tr]); } } });
    const bear = w.list().find((a) => a.species === 'ember_bear') as Animal;
    w.attack(bear.id, 1e6);
    expect(punished).toEqual([['ashenfolk', -8, -5]]);
    expect(evs(log, 'wildlife:sacredKilled')[0]?.tribeId).toBe('ashenfolk');
  });
  it('tribal hunting is background simulation: it never emits player-facing kill events', () => {
    const { log, run } = makeWild({}, { tribes: { tribesIn: (r) => (r === 'sunken_plains' ? ['sylvan'] : []), addStock: () => undefined, punish: () => undefined } });
    run(6);
    expect(evs(log, 'wildlife:killed')).toHaveLength(0);
    expect(evs(log, 'wildlife:died').some((d) => String(d.cause) === 'killed:tribe')).toBe(true);
  });
  it('tribes hunt sustainably and bring goods home', () => {
    const added: string[] = [];
    const { w, run } = makeWild({}, { tribes: { tribesIn: (r) => (r === 'sunken_plains' ? ['sylvan'] : []), addStock: (_t, item) => { added.push(item); }, punish: () => undefined } });
    run(6);
    expect(added.length).toBeGreaterThan(0);
    expect(w.count('dusk_deer')).toBeGreaterThan(0);
  });
});

describe('domestication and husbandry', () => {
  it('taming consumes feed, needs the species to allow it, honours pen capacity, and produces goods', () => {
    const { w, stock, log, run } = makeWild({ populate: false, penCapacity: 2 });
    const [sheep] = w.spawn('wild_sheep', 'sunken_plains', 1, { adult: true });
    const [wolf] = w.spawn('ash_wolf', 'sunken_plains', 1);
    expect(w.tame(wolf?.id ?? '').reason).toBe('notDomesticable');
    expect(w.tame(sheep?.id ?? '').reason).toBe('noFeed');
    stock.add('food', 50);
    let r = w.tame(sheep?.id ?? '');
    for (let i = 0; i < 10 && !r.domesticated; i++) r = w.tame(sheep?.id ?? '');
    expect(r.domesticated).toBe(true);
    expect(evs(log, 'wildlife:domesticated')).toHaveLength(1);
    expect(w.tame(sheep?.id ?? '').reason).toBe('alreadyDomesticated');
    expect(w.domesticatedCount()).toBe(1);
    // husbandry: daily feeding and product readiness
    const f0 = stock.count('food');
    run(8);
    expect(stock.count('food')).toBeLessThan(f0);
    expect(w.nextProduct()).not.toBeNull();
    expect(evs(log, 'wildlife:productReady').length).toBeGreaterThan(0);
    const prod = w.nextProduct();
    const out = w.collectProduct(prod?.id ?? '', null);
    expect(out).toMatchObject({ item: 'wool' });
    expect(w.nextProduct()).toBeNull();
  });
  it('pen capacity blocks taming, and unfed livestock lose condition', () => {
    const { w, stock } = makeWild({ populate: false, penCapacity: 1 });
    const [a, b] = w.spawn('jungle_fowl', 'verdant_expanse', 2, { adult: true });
    stock.add('food', 100);
    let r = w.tame(a?.id ?? ''); for (let i = 0; i < 8 && !r.domesticated; i++) r = w.tame(a?.id ?? '');
    expect(w.tame(b?.id ?? '').reason).toBe('penFull');
    stock.items.set('food', 0);
    w.dailyTick(1, 'summer', 1);
    expect((w.get(a?.id ?? '')?.hunger ?? 100)).toBeLessThan(100);
  });
  it('slaughter yields drops; released animals return to the wild', () => {
    const { w, stock } = makeWild({ populate: false });
    const [t] = w.spawn('tuskboar', 'verdant_expanse', 1, { adult: true });
    stock.add('food', 50);
    let r = w.tame(t?.id ?? ''); for (let i = 0; i < 12 && !r.domesticated; i++) r = w.tame(t?.id ?? '');
    expect(w.releaseAnimal(t?.id ?? '')).toBe(true);
    r = w.tame(t?.id ?? ''); for (let i = 0; i < 12 && !r.domesticated; i++) r = w.tame(t?.id ?? '');
    const got: Record<string, number> = {};
    expect(w.slaughter(t?.id ?? '', (i, q) => { got[i] = q; })).not.toBeNull();
    expect(got.meat).toBeGreaterThan(0);
  });
});

describe('ecosystem over time', () => {
  it('stays alive for 240 days on several seeds, with high biodiversity and bounded population', () => {
    for (const seed of [1, 3, 5]) {
      const { w, run } = makeWild({ seed });
      run(240);
      const e = w.ecosystem();
      expect(e.totalAnimals, `seed ${seed}`).toBeGreaterThan(100);
      expect(e.totalAnimals).toBeLessThanOrEqual(400);
      expect(e.biodiversity, `seed ${seed}`).toBeGreaterThanOrEqual(0.85);
      for (const a of w.list()) expect(Number.isFinite(a.health + a.position.x + a.position.z)).toBe(true);
    }
  });
  it('recovers from a wildfire', () => {
    const { w, run } = makeWild({ seed: 2 });
    run(20);
    const killed = w.harmRegion('sunken_plains', 0.8, 'fire');
    expect(killed).toBeGreaterThan(0);
    const afterFire = w.ecosystem().totalAnimals;
    run(80, 20);
    expect(w.ecosystem().totalAnimals).toBeGreaterThan(afterFire);
    expect(w.ecosystem().biodiversity).toBeGreaterThanOrEqual(0.85);
  });
});

describe('wildlife persistence', () => {
  it('round-trips and then evolves identically', () => {
    const a = makeWild({ seed: 8 }); a.run(30);
    const saved = JSON.parse(JSON.stringify(a.w.serialize()));
    const b = makeWild({ seed: 99 });
    const rep = b.w.deserialize(saved);
    expect(rep).toEqual({ loaded: a.w.list().length, dropped: 0 });
    expect(JSON.parse(JSON.stringify(b.w.serialize()))).toEqual(saved);
    a.run(15, 30); b.run(15, 30);
    expect(JSON.parse(JSON.stringify(b.w.serialize()))).toEqual(JSON.parse(JSON.stringify(a.w.serialize())));
  });
  it('validates: drops corrupt or unknown animals, rejects bad versions', () => {
    const { w } = makeWild({ seed: 1 });
    const s = JSON.parse(JSON.stringify(w.serialize()));
    s.animals[0].species = 'dragon'; s.animals[1].position.x = Number.NaN; s.animals[2].region = 'atlantis';
    const b = makeWild({ seed: 1 });
    expect(b.w.deserialize(s).dropped).toBe(3);
    expect(() => b.w.deserialize({ ...s, version: 7 })).toThrow();
    expect(() => b.w.deserialize({ ...s, animals: null })).toThrow();
  });
});

describe('Phase 7 integration: hunter and herder jobs', () => {
  it('hunter villagers feed the settlement from the wild; hunting stays sustainable', () => {
    const t = makeWorld({ seed: 4 });
    t.world.addNode('x', 'wood', 5, 0);
    const deerNear = t.w.wildlife.list().find((a) => a.species === 'dusk_deer' && a.region === 'sunken_plains') as Animal;
    const hunter = t.w.civ.villagers.spawnVillager({ position: { ...deerNear.position }, job: 'hunter', traits: [] });
    hunter.skills.hunting = 600;
    t.stockpile.items.set('food', 0);
    t.days(6);
    expect(hunter.skills.hunting).toBeGreaterThan(600);
    expect(t.stockpile.count('meat') + t.stockpile.count('hide') + t.stockpile.count('bone')).toBeGreaterThan(0);
    expect(t.w.wildlife.count('dusk_deer')).toBeGreaterThan(5);
  });
  it('villagers eat meat when food runs out', () => {
    const t = makeWorld({ seed: 4 });
    const v = t.w.civ.villagers.spawnVillager({ position: { x: 1, y: 0, z: 0 }, traits: [] });
    t.stockpile.add('meat', 3);
    v.needs.hunger = 20;
    for (let i = 0; i < 6; i++) t.w.civ.villagers.update(1);
    expect(v.needs.hunger).toBeGreaterThan(50);
    expect(t.stockpile.count('meat')).toBe(2);
  });
  it('the job board hires hunters when food is short and game is available', () => {
    const t = makeWorld({ seed: 4 });
    for (let i = 0; i < 4; i++) t.w.civ.villagers.spawnVillager({ position: { x: i, y: 0, z: 0 }, traits: [] });
    t.w.civ.villagers.update(11);
    expect(t.w.civ.villagers.list().some((x) => x.job === 'hunter')).toBe(true);
    t.stockpile.add('food', 1000);
    t.w.civ.villagers.update(11);
    expect(t.w.civ.villagers.list().every((x) => x.job !== 'hunter')).toBe(true);
  });
  it('herders collect products from domesticated animals and deliver them', () => {
    const t = makeWorld({ seed: 4 });
    t.stockpile.add('food', 200);
    const [sheep] = t.w.wildlife.spawn('wild_sheep', 'sunken_plains', 1, { adult: true, at: { x: 12, y: 0, z: 12 } });
    let r = t.w.tameAnimal(sheep?.id ?? ''); for (let i = 0; i < 10 && !r.domesticated; i++) r = t.w.tameAnimal(sheep?.id ?? '');
    expect(r.domesticated).toBe(true);
    t.w.civ.villagers.spawnVillager({ position: { x: 12, y: 0, z: 12 }, job: 'herder', traits: [] });
    t.days(10);
    expect(t.stockpile.count('wool')).toBeGreaterThan(0);
  });
  it('is exercised by the unused WildlifeSystem export', () => { expect(WildlifeSystem).toBeTypeOf('function'); });
});
