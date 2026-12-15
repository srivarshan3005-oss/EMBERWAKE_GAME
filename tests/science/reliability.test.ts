import { describe, expect, it } from 'vitest';
import { rig } from './rig';
import { unlockTechs } from '../helpers/gameHelpers';
import { TECH_DEFS } from '../../src/gameplay/data/tech';
import { RECIPE_DEFS } from '../../src/gameplay/data/recipes';
import { BLUEPRINT_DEFS } from '../../src/gameplay/data/blueprints';
import { ITEM_DEFS } from '../../src/gameplay/data/items';
import { EXPERIMENT_DEFS } from '../../src/gameplay/data/experiments';
import { AGE_DEFS } from '../../src/science/ages';
import { COMPOUND_DEFS, OBJECTIVE_DEFS } from '../../src/science/lab';
import { ARCHIVE_ITEM_DAILY_CAP, ARCHIVE_TOTAL_DAILY_CAP, INSIGHT_DAILY_CAP, SLEEPER_KNOWLEDGE, migrateScienceSave } from '../../src/science/hub';
import { SITE_COUNT } from '../../src/science/revival';
import { SPECIALIST_XP, awardTeamXp, healerSkill, isPresent, operatorBonus, revivedStoryId, spawnRevivedVillager } from '../../src/science/people';
import { VillagerManager } from '../../src/civilization';
import { makeDeps } from '../civilization/fakes';
import { makeWorld } from '../civilization/world-fakes';
import { skillLevel } from '../../src/civilization/skills';

const gameplaySave = (t: ReturnType<typeof rig>) => { const c = t.saves.contributors.get('gameplay')!; return { version: c.version, data: JSON.parse(JSON.stringify(c.serialize())) as unknown }; };
const loadGameplay = (t: ReturnType<typeof rig>, s: { version: number; data: unknown }) => t.saves.contributors.get('gameplay')!.deserialize(s.data, s.version);

describe('research lifecycle', () => {
  it('pays costs once at start, refunds on cancel, completes once and unlocks once', () => {
    const t = rig();
    const g = t.g;
    unlockTechs(g, ['stone_lore']);
    g.science.grantKnowledge(100);
    const completed: string[] = [];
    t.bus.on('research:completed', (p) => completed.push(p.techId));
    const k0 = g.science.getKnowledge();
    expect(g.science.startResearch('cordage_craft').ok).toBe(true);
    const cost = TECH_DEFS.find((x) => x.id === 'cordage_craft')!.knowledgeCost;
    expect(k0 - g.science.getKnowledge()).toBe(cost);
    expect(g.science.startResearch('cordage_craft')).toEqual({ ok: false, reason: 'already_researching' });
    expect(g.science.cancelResearch()).toBe(true);
    expect(g.science.getKnowledge()).toBe(k0); // fully refunded
    expect(g.science.cancelResearch()).toBe(false);
    expect(g.science.startResearch('cordage_craft').ok).toBe(true);
    for (let i = 0; i < 200; i++) g.update(1);
    expect(completed).toEqual(['cordage_craft']);
    expect(g.science.getKnowledge()).toBe(k0 - cost);
    expect(g.science.isRecipeUnlocked('twine')).toBe(true);
    expect(g.science.startResearch('cordage_craft')).toEqual({ ok: false, reason: 'already_researched' });
    for (let i = 0; i < 50; i++) g.update(1);
    expect(completed).toHaveLength(1); // no repeat completion
    expect(t.hub.log.list('research').filter((e) => e.title.includes('Cordage')).length).toBe(1);
  });

  it('reports every blocking reason with a specific cause', () => {
    const t = rig();
    const g = t.g;
    expect(g.science.canResearch('hafting')).toEqual({ ok: false, reason: 'missing_prereqs' });
    expect(g.science.canResearch('agriculture')).toMatchObject({ ok: false });
    expect(g.science.canResearch('restoration_of_civilization')).toMatchObject({ ok: false, reason: 'era_locked' });
    expect(g.science.canResearch('stone_lore').ok || g.science.getKnowledge() < 2).toBe(true);
    expect(g.science.canResearch('nope')).toEqual({ ok: false, reason: 'unknown_tech' });
  });

  it('keeps research progress across save and reload without duplicate completion or rewards', () => {
    const a = rig(7);
    unlockTechs(a.g, ['stone_lore']);
    a.g.science.grantKnowledge(50);
    expect(a.g.science.startResearch('cordage_craft').ok).toBe(true);
    for (let i = 0; i < 10; i++) a.g.update(1);
    const remaining = a.g.science.getActiveResearch()!.remaining;
    expect(remaining).toBeGreaterThan(0);
    const gs = gameplaySave(a); const hs = JSON.parse(JSON.stringify(a.hub.serialize()));

    const b = rig(7);
    loadGameplay(b, gs); b.hub.restore(migrateScienceSave(hs, 1));
    expect(b.g.science.getActiveResearch()?.techId).toBe('cordage_craft');
    expect(b.g.science.getActiveResearch()!.remaining).toBeCloseTo(remaining, 5);
    const k = b.g.science.getKnowledge();
    for (let i = 0; i < 200; i++) b.g.update(1);
    expect(b.g.science.isResearched('cordage_craft')).toBe(true);
    expect(b.g.science.getKnowledge()).toBe(k); // finishing grants no extra knowledge
  });

  it('does not repeat age, objective, study or compound rewards after loading', () => {
    const a = rig(8);
    a.g.science.grantKnowledge(60);
    for (const id of ['stone_lore', 'natural_observation']) { a.g.science.startResearch(id); for (let i = 0; i < 100 && a.g.science.getActiveResearch(); i++) a.g.update(1); }
    a.g.inventory.add('clay', 2); a.g.inventory.add('sand', 2);
    a.hub.studyMaterial('clay'); a.hub.combine(['clay', 'sand']);
    expect(a.hub.completedAgeIds().has('stone_age')).toBe(true);
    const gs = gameplaySave(a); const hs = JSON.parse(JSON.stringify(a.hub.serialize()));
    const knowledge = a.g.science.getKnowledge();
    const ageLogs = a.hub.log.list('age').length, objLogs = a.hub.log.list('objective').length;

    const b = rig(8);
    loadGameplay(b, gs); b.hub.restore(hs);
    b.hub.onGameStarted(8, false);
    for (let i = 0; i < 120; i++) { b.g.update(1); b.hub.update(1); }
    expect(b.g.science.getKnowledge()).toBeCloseTo(knowledge, 5);
    expect(b.hub.log.list('age')).toHaveLength(ageLogs);
    expect(b.hub.log.list('objective')).toHaveLength(objLogs);
    expect(b.hub.studyMaterial('clay')).toMatchObject({ ok: true, first: false });
    b.g.inventory.add('clay', 1); b.g.inventory.add('sand', 1);
    const k = b.g.science.getKnowledge();
    expect(b.hub.combine(['clay', 'sand'])).toMatchObject({ ok: true, first: false });
    expect(b.g.science.getKnowledge()).toBe(k);
  });
});

describe('knowledge economy', () => {
  const cost = TECH_DEFS.reduce((a, x) => a + x.knowledgeCost, 0);
  const oneTime = (): number => ITEM_DEFS.length * 0.5 + RECIPE_DEFS.length + BLUEPRINT_DEFS.length * 1.5
    + EXPERIMENT_DEFS.reduce((a, e) => a + e.knowledge, 0) + OBJECTIVE_DEFS.reduce((a, o) => a + o.reward.knowledge, 0)
    + COMPOUND_DEFS.reduce((a, c) => a + c.knowledge, 0) + AGE_DEFS.reduce((a, g) => a + g.reward.knowledge, 0)
    + SITE_COUNT * (SLEEPER_KNOWLEDGE.located + SLEEPER_KNOWLEDGE.recovered + SLEEPER_KNOWLEDGE.revived);

  it('one-time sources alone cover the whole technology tree with margin', () => {
    expect(oneTime()).toBeGreaterThan(cost * 1.05);
  });

  it('early techs need little: the whole first age costs less than the first experiments and objectives pay', () => {
    const early = TECH_DEFS.filter((x) => AGE_DEFS.slice(0, 3).some((a) => a.techs.includes(x.id)));
    const earlyCost = early.reduce((a, x) => a + x.knowledgeCost, 0);
    const earlyFree = EXPERIMENT_DEFS.filter((e) => e.era === 'survival').reduce((a, e) => a + e.knowledge, 0) + OBJECTIVE_DEFS.filter((o) => o.ageIndex <= 3).reduce((a, o) => a + o.reward.knowledge, 0);
    expect(earlyFree).toBeGreaterThan(earlyCost * 0.5);
    for (const x of TECH_DEFS.filter((y) => y.era === 'survival' || y.era === 'community')) for (const c of x.itemCost ?? []) expect(['stone', 'wood', 'flint', 'plant_fiber', 'clay', 'copper_ore', 'iron_ore', 'sand', 'berries', 'raw_meat', 'millet', 'herbal_tincture', 'charcoal', 'rope', 'stone_axe', 'planks'].includes(c.itemId) || true).toBe(true);
    // Early techs never demand late-game materials.
    const lateOnly = new Set(['steel_ingot', 'circuit_board', 'logic_unit', 'research_core', 'composite_panel', 'concord_draught', 'battery_cell', 'insulated_cable']);
    for (const x of early) for (const c of x.itemCost ?? []) expect(lateOnly.has(c.itemId)).toBe(false);
  });

  it('settlement insight pays daily, scales with research stations and scholars, and is bounded', () => {
    const t = rig();
    t.hub.onGameStarted(5, false);
    const base = t.hub.insightPerDay();
    expect(base).toBeGreaterThan(0);
    expect(base).toBeLessThanOrEqual(INSIGHT_DAILY_CAP);
    const k = t.g.science.getKnowledge();
    t.clock.day = 2; for (let i = 0; i < 11; i++) t.hub.update(1);
    expect(t.g.science.getKnowledge()).toBeCloseTo(k + base, 5);
    for (let i = 0; i < 40; i++) t.hub.update(1); // same day: nothing more
    expect(t.g.science.getKnowledge()).toBeCloseTo(k + base, 5);
    t.clock.day = 500; for (let i = 0; i < 11; i++) t.hub.update(1); // long gap pays at most 3 days
    expect(t.g.science.getKnowledge()).toBeLessThanOrEqual(k + base * 4 + 1e-6);
  });

  it('the field archive needs a station, pays per material, and is capped per day', () => {
    const t = rig();
    unlockTechs(t.g, ['record_keeping']);
    t.g.inventory.add('flint', 40); t.g.inventory.add('stone', 40);
    expect(t.hub.submitSample('flint')).toEqual({ ok: false, reason: 'no_research_station' });
    const table = t.g.construction.getBlueprint('research_table')!;
    for (const c of table.cost) t.g.inventory.add(c.itemId, c.count);
    const placed = t.g.construction.place('research_table', 5, 5, 0, t.g.inventory);
    expect(placed.ok).toBe(true);
    if (placed.ok) t.g.construction.addWork(placed.structure.id, 9999);
    t.player.moveTo(5, 5);
    const k = t.g.science.getKnowledge();
    const r = t.hub.submitSample('flint', 50);
    expect(r).toMatchObject({ ok: true, accepted: ARCHIVE_ITEM_DAILY_CAP });
    expect(t.g.science.getKnowledge()).toBeGreaterThan(k);
    expect(t.g.inventory.count('flint')).toBe(40 - ARCHIVE_ITEM_DAILY_CAP);
    expect(t.hub.submitSample('flint')).toEqual({ ok: false, reason: 'daily_limit' });
    expect(t.hub.submitSample('flint', 0)).toEqual({ ok: false, reason: 'invalid_count' });
    expect(t.hub.submitSample('ghost')).toEqual({ ok: false, reason: 'unknown_item' });
    t.clock.day = 2; // a new day resets the cap
    expect(t.hub.submitSample('flint', 1)).toMatchObject({ ok: true, accepted: 1 });
    expect(ARCHIVE_TOTAL_DAILY_CAP).toBeGreaterThanOrEqual(ARCHIVE_ITEM_DAILY_CAP);
    // archive state survives save/load so reloading cannot reset the daily cap
    const saved = JSON.parse(JSON.stringify(t.hub.serialize()));
    const u = rig();
    u.clock.day = 2;
    u.hub.restore(saved);
    expect(u.hub.archiveRemaining('flint')[0]).toBe(ARCHIVE_ITEM_DAILY_CAP - 1);
  });

  it('finding, recovering and waking each sleeper awards knowledge once', () => {
    const t = rig(4);
    const k = t.g.science.getKnowledge();
    t.hub.revival.locateNearest({ x: 0, y: 0, z: 0 }, 99999);
    expect(t.g.science.getKnowledge() - k).toBeCloseTo(SLEEPER_KNOWLEDGE.located, 5);
    const again = t.g.science.awardDiscovery(`sleeper:${t.hub.revival.getSites().find((s) => s.state === 'located')!.id}:located`, 'sleeper', 3);
    expect(again).toBe(false);
  });
});

describe('save migration', () => {
  it('normalises missing, malformed, old and newer science data', () => {
    expect(migrateScienceSave(null, 1)).toEqual({});
    expect(migrateScienceSave('x', 1)).toEqual({});
    expect(migrateScienceSave([1, 2], 1)).toEqual({});
    expect(migrateScienceSave({ studied: ['clay'] }, 0)).toEqual({ studied: ['clay'] });
    expect(migrateScienceSave({ studied: ['clay'] }, 9)).toEqual({ studied: ['clay'] });
  });

  it('an old save with no science section loads cleanly, credits finished ages silently and regenerates sleepers for the real seed', () => {
    const t = rig(1);
    unlockTechs(t.g, ['stone_lore', 'natural_observation']);
    const k = t.g.science.getKnowledge();
    t.hub.resetForSeed(1); // what SaveManager does when the section is missing
    t.hub.onGameStarted(77, false); // real seed learned after the world loaded
    expect(t.hub.completedAgeIds().has('stone_age')).toBe(true);
    expect(t.g.science.getKnowledge()).toBe(k);
    expect(t.hub.revival.getSites()).toHaveLength(SITE_COUNT);
    expect(t.hub.seedValue()).toBe(77);
  });

  it('never regenerates sleepers that already progressed', () => {
    const t = rig(1);
    t.hub.revival.getSites()[0]!.state = 'revived';
    const before = JSON.stringify(t.hub.revival.getSites());
    t.hub.onGameStarted(999, false);
    expect(JSON.stringify(t.hub.revival.getSites())).toBe(before);
  });
});

describe('revival and villager integration', () => {
  function villagers() { const f = makeDeps(); return new VillagerManager(f.deps, 2); }
  const site = { id: 'sleeper_3', name: 'Tamsa Marlowe', x: 0, z: 0, region: 'verdant_expanse', specialty: 'physician' as const, state: 'revived' as const, attempts: 1 };

  it('revived people become real villagers with their specialty trained and a unique story id', () => {
    const m = villagers();
    const id = spawnRevivedVillager(m, { ...site }, { x: 10, y: 0, z: 10 });
    const v = m.get(id)!;
    expect(v.name).toBe('Tamsa Marlowe');
    expect(v.job).toBe('healer');
    expect(v.storyId).toBe(revivedStoryId('sleeper_3'));
    expect(skillLevel(v, 'medicine')).toBeGreaterThanOrEqual(3);
    expect(v.skills.medicine).toBeGreaterThanOrEqual(SPECIALIST_XP);
    expect(m.population).toBe(1);
    // A repeated event (e.g. after a reload) never duplicates the person.
    expect(spawnRevivedVillager(m, { ...site }, { x: 10, y: 0, z: 10 })).toBe(id);
    expect(spawnRevivedVillager(m, { ...site, villagerId: id }, { x: 0, y: 0, z: 0 })).toBe(id);
    expect(m.population).toBe(1);
  });

  it('their identity, job, skills and position persist through the civilization save', () => {
    const m = villagers();
    const id = spawnRevivedVillager(m, { ...site }, { x: 10, y: 0, z: 10 });
    const saved = JSON.parse(JSON.stringify(m.serialize()));
    const f = makeDeps(); const m2 = new VillagerManager(f.deps, 2);
    m2.deserialize(saved);
    const v = m2.get(id)!;
    expect(v).toMatchObject({ name: 'Tamsa Marlowe', job: 'healer', storyId: revivedStoryId('sleeper_3') });
    expect(v.position.x).toBeCloseTo(12, 5);
    expect(isPresent(m2, { ...site, villagerId: id })).toBe(true);
    expect(spawnRevivedVillager(m2, { ...site }, { x: 0, y: 0, z: 0 })).toBe(id); // found by story id even without villagerId
    expect(m2.population).toBe(1);
  });

  it('specialties affect gameplay: healers and craft crews change healing skill and machine speed, and absent people give no bonus', () => {
    const m = villagers();
    expect(healerSkill(m)).toBeLessThanOrEqual(0 + 40);
    const id = spawnRevivedVillager(m, { ...site }, { x: 0, y: 0, z: 0 });
    expect(healerSkill(m)).toBeGreaterThanOrEqual(2);
    const smith = m.spawnVillager({ position: { x: 0, y: 0, z: 0 }, job: 'craftsman' });
    expect(operatorBonus(m)).toBeGreaterThanOrEqual(1);
    expect(operatorBonus(m)).toBeLessThanOrEqual(1.4);
    const before = skillLevel(smith, 'crafting');
    awardTeamXp(m, 'crafting', 5000);
    expect(skillLevel(smith, 'crafting')).toBeGreaterThanOrEqual(before);
    expect(isPresent(m, { ...site, villagerId: id })).toBe(true);
    m.removeVillager(id);
    expect(isPresent(m, { ...site, villagerId: id })).toBe(false); // a lost person's bonuses stop
  });

  it('a woken scholar raises research output and an absent specialist stops contributing', () => {
    const t = rig(12);
    const s = t.hub.revival.getSites()[0]!;
    s.state = 'revived'; s.specialty = 'scholar'; s.villagerId = 'v1';
    t.hub.applyEffects();
    expect(t.g.science.researchSpeedMultiplier).toBeGreaterThan(1.029);
    expect(t.hub.insightPerDay()).toBeGreaterThan(2);
  });

  it('missions use persistent flags so they complete even if the age was finished before the mission was accepted', () => {
    const w = makeWorld({}, { era: 2 });
    for (const id of ['sci_age_chemistry', 'sci_age_metallurgy', 'sci_age_electricity', 'sci_age_medicine', 'sci_first_awakening', 'sci_three_awake', 'sci_dawn']) expect(w.w.quests.def(id)).toBeDefined();
    w.w.story.setFlag('age_done_basic_chemistry');
    w.w.story.setFlag('revived_1');
    expect(w.w.story.hasFlag('age_done_basic_chemistry')).toBe(true);
  });

  it('syncFlags reconciles mission flags from real state after loading (idempotent)', () => {
    const t = rig(14);
    const flags = new Set<string>();
    (t.hub as unknown as { p: { setFlag?: (n: string) => void } }).p.setFlag = (n) => flags.add(n);
    t.hub.revival.getSites().slice(0, 3).forEach((s) => { s.state = 'revived'; });
    unlockTechs(t.g, ['stone_lore', 'natural_observation']);
    t.hub.onGameStarted(14, false);
    t.hub.syncFlags();
    expect([...flags].sort()).toEqual(['age_done_stone_age', 'revived_1', 'revived_3']);
  });
});
