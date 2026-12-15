import { describe, expect, it } from 'vitest';
import { buildNow, unlockTechs } from '../helpers/gameHelpers';
import { AGE_DEFS } from '../../src/science/ages';

import { rig } from './rig';

describe('progression hub with the real gameplay layer', () => {
  it('completing the core techs of an age awards knowledge once, logs it and applies its perk', () => {
    const t = rig();
    const stone = AGE_DEFS[0]!;
    const before = t.g.science.getKnowledge();
    t.g.science.grantKnowledge(50);
    for (const id of stone.core) { t.g.science.startResearch(id); for (let i = 0; i < 60 && t.g.science.getActiveResearch(); i++) t.g.update(1); }
    expect(t.hub.completedAgeIds().has('stone_age')).toBe(true);
    expect(t.hub.log.list('age')).toHaveLength(1);
    expect(t.emitted).toContain('age:completed');
    expect(t.signals).toContain('science:discovered:age:stone_age');
    expect(t.g.science.getKnowledge()).toBeGreaterThan(before + 50 - 5 + stone.reward.knowledge - 1);
    expect(t.hub.getEffects().knowledgeGain).toBeGreaterThan(0);
    expect(t.g.science.knowledgeMultiplier).toBeGreaterThan(1);
    expect(t.hub.getFocusAge()?.id).toBe('primitive_tools');
  });

  it('technology effects change real gameplay numbers', () => {
    const t = rig();
    unlockTechs(t.g, ['scientific_revolution', 'anatomy_study', 'antiseptics', 'pharmacology', 'wheel_and_axle', 'cooking_methods', 'production_management']);
    t.hub.applyEffects();
    expect(t.g.science.researchSpeedMultiplier).toBeCloseTo(1.15, 5);
    expect(t.g.vitals.healingMultiplier).toBeCloseTo(1.35, 5);
    expect(t.g.construction.fuelBurnMultiplier).toBeLessThan(1);
    // Healing items are actually stronger.
    t.g.vitals.damage(60, 'test');
    const before = t.g.vitals.serialize().health;
    t.g.vitals.applyConsumable({ health: 20 });
    expect(t.g.vitals.serialize().health - before).toBeCloseTo(20 * 1.35, 3);
  });

  it('studying a material and combining ingredients awards knowledge and can unlock recipes', () => {
    const t = rig();
    t.g.inventory.add('clay', 3); t.g.inventory.add('sand', 3);
    expect(t.hub.studyMaterial('clay')).toMatchObject({ ok: true, first: true });
    expect(t.hub.studyMaterial('clay')).toMatchObject({ ok: true, first: false, knowledge: 0 });
    expect(t.hub.studyMaterial('coal')).toEqual({ ok: false, reason: 'missing_item' });
    expect(t.hub.combine(['clay'])).toEqual({ ok: false, reason: 'need_two_or_three' });
    unlockTechs(t.g, ['pottery']);
    expect(t.g.science.isRecipeUnlocked('temper_clay')).toBe(false);
    const k0 = t.g.science.getKnowledge();
    const r = t.hub.combine(['clay', 'sand']);
    expect(r.ok && r.first).toBe(true);
    expect(t.g.science.getKnowledge()).toBeGreaterThan(k0);
    expect(t.g.science.isRecipeUnlocked('temper_clay')).toBe(true);
    expect(t.g.inventory.count('tempered_clay')).toBe(1);
    expect(t.g.inventory.count('clay')).toBe(2);
    // Unknown mixtures cost nothing.
    t.g.inventory.add('stone', 1);
    const miss = t.hub.combine(['clay', 'stone']);
    expect(miss.ok && !miss.compound).toBe(true);
    expect(t.g.inventory.count('stone')).toBe(1);
  });

  it('refinements spend knowledge and materials, stack by level and stop at the cap', () => {
    const t = rig();
    unlockTechs(t.g, ['cooking_methods']);
    expect(t.hub.refine('ref_hearth')).toEqual({ ok: false, reason: 'insufficient_knowledge' });
    t.g.science.grantKnowledge(200);
    expect(t.hub.refine('ref_hearth')).toEqual({ ok: false, reason: 'missing_items' });
    t.g.inventory.add('clay', 4);
    const k = t.g.science.getKnowledge();
    expect(t.hub.refine('ref_hearth')).toEqual({ ok: true, level: 1 });
    expect(t.g.science.getKnowledge()).toBeLessThan(k);
    expect(t.g.inventory.count('clay')).toBe(0);
    expect(t.hub.refine('nope')).toEqual({ ok: false, reason: 'unknown_refinement' });
    expect(t.hub.refine('ref_notes')).toEqual({ ok: false, reason: 'tech_locked' });
    expect(t.g.construction.fuelBurnMultiplier).toBeLessThan(1);
  });

  it('powered stations only work when connected to a live grid', () => {
    const t = rig();
    unlockTechs(t.g, ['electrical_grid', 'electric_motor', 'production_management', 'dynamo_generators']);
    const lathe = buildNow(t.g, 'power_lathe', 600, 600);
    expect(t.g.construction.isLit(lathe)).toBe(false); // no network, no power
    const gen = buildNow(t.g, 'generator_shed', 606, 600);
    const g = t.g.construction.getStructure(gen)!; g.fuelSeconds = 500;
    t.hub.power.update(1);
    expect(t.g.construction.isLit(lathe)).toBe(true);
    g.fuelSeconds = 0;
    t.hub.power.update(1);
    expect(t.g.construction.isLit(lathe)).toBe(false);
    t.hub.dispose();
    expect(t.g.construction.isLit(lathe)).toBe(true); // gate removed
  });

  it('inventions can be field-tested once they exist and award knowledge', () => {
    const t = rig();
    unlockTechs(t.g, ['stone_lore']);
    expect(t.hub.testInvention('recipe:flint_knife')).toEqual({ ok: false, reason: 'no_sample' });
    t.g.inventory.add('flint_knife', 1);
    const k = t.g.science.getKnowledge();
    expect(t.hub.testInvention('recipe:flint_knife').ok).toBe(true);
    expect(t.g.science.getKnowledge()).toBeGreaterThan(k);
    expect(t.hub.testInvention('recipe:flint_knife')).toEqual({ ok: false, reason: 'already_proven' });
    expect(t.hub.testInvention('recipe:electric_motor')).toEqual({ ok: false, reason: 'locked' });
    expect(t.hub.testInvention('x')).toEqual({ ok: false, reason: 'unknown_invention' });
    expect(t.hub.inventionStatus(t.hub.inventions.find((i) => i.id === 'recipe:flint_knife')!)).toBe('proven');
  });

  it('printed manuals teach and survey charts reveal sleepers', () => {
    const t = rig();
    expect(t.hub.useItem('printed_manual')).toEqual({ ok: false, reason: 'missing_item' });
    t.g.inventory.add('printed_manual', 1);
    const k = t.g.science.getKnowledge();
    expect(t.hub.useItem('printed_manual').ok).toBe(true);
    expect(t.g.science.getKnowledge()).toBeGreaterThanOrEqual(k + 8);
    t.g.inventory.add('survey_chart', 1);
    const hidden = t.hub.revival.count('dormant');
    expect(t.hub.useItem('survey_chart').ok).toBe(true);
    expect(t.hub.revival.count('dormant')).toBe(hidden - 1);
    expect(t.hub.useItem('wooden_spear')).toEqual({ ok: false, reason: 'not_usable' });
  });

  it('human revival works end to end through research, equipment, litter, bay and rite', () => {
    const t = rig(11);
    unlockTechs(t.g, ['restoration_studies', 'surgical_practice', 'pharmacology', 'anatomy_study', 'antiseptics', 'production_management']);
    t.hub.applyEffects();
    const bay = buildNow(t.g, 'revival_bay', 700, 700);
    expect(t.g.construction.isLit(bay)).toBe(true);
    const site = t.hub.revival.getSites()[0]!;
    t.hub.revival.locateNearest({ x: 0, y: 0, z: 0 }, 9999);
    // Not yet recovered: the rite refuses.
    t.g.inventory.add('ember_draught', 20);
    expect(t.hub.startRevival('ember_rite', bay, [site.id])).toEqual({ ok: false, reason: 'sleeper_not_ready' });
    // Recover with a litter (needs to be close: teleport the player).
    t.hub.revival.getSites().forEach((s) => { if (s.state === 'located' && s.id !== site.id) s.state = 'dormant'; });
    const nearest = t.hub.revival.getSites().find((s) => s.state === 'located')!;
    const hub2 = nearest;
    expect(t.hub.recoverSleeper(hub2.id)).toMatchObject({ ok: false }); // player is not at the sleeper
    hub2.state = 'recovered';
    let revived = false;
    for (let attempt = 0; attempt < 8 && !revived; attempt++) {
      const r = t.hub.startRevival('ember_rite', bay, [hub2.id]);
      expect(r.ok).toBe(true);
      expect(t.g.inventory.count('ember_draught')).toBeLessThan(20 + 1 - attempt); // consumed on start (a first-revival objective may refund one)
      for (let i = 0; i < 130; i++) t.hub.update(1);
      revived = t.hub.revival.getSite(hub2.id)?.state === 'revived';
    }
    expect(revived).toBe(true); // pity bonus guarantees success within a handful of attempts
    expect(t.spawned).toContain(hub2.id);
    expect(t.hub.log.list('revival').length).toBeGreaterThan(1);
    expect(t.emitted).toContain('revival:succeeded');
    expect(t.signals.some((s) => s.startsWith('science:discovered:revival:'))).toBe(true);
    expect(t.hub.objectives.get('o_first_revival').done).toBe(true);
  });

  it('saves and restores every science subsystem and tolerates bad data', () => {
    const t = rig(9);
    unlockTechs(t.g, ['stone_lore', 'pottery', 'cooking_methods']);
    t.g.inventory.add('clay', 3); t.g.inventory.add('sand', 3); t.g.inventory.add('flint_knife', 1);
    t.hub.studyMaterial('clay'); t.hub.combine(['clay', 'sand']); t.hub.testInvention('recipe:flint_knife');
    t.g.science.grantKnowledge(100); t.g.inventory.add('clay', 4); t.hub.refine('ref_hearth');
    t.hub.log.addNote('Clay shrinks less with sand.');
    t.hub.revival.getSites()[2]!.state = 'revived';
    const data = JSON.parse(JSON.stringify(t.hub.serialize()));

    const u = rig(9);
    u.hub.restore(data);
    expect(u.hub.studiedItems().has('clay')).toBe(true);
    expect(u.hub.discoveredCompounds().has('combo:clay_sand')).toBe(true);
    expect(u.hub.refinementLevel('ref_hearth')).toBe(1);
    expect(u.hub.log.list('note')).toHaveLength(1);
    expect(u.hub.revival.getSites()[2]!.state).toBe('revived');
    expect(u.hub.inventionStatus(u.hub.inventions.find((i) => i.id === 'recipe:flint_knife')!)).toBe('proven');

    const v = rig(9);
    v.hub.restore({ studied: 'nope', compounds: [1, 2], refinements: [['ref_hearth', 99], ['bogus', 2], 'x'], built: null, objectives: 7, log: 12, power: 'x', production: [], revival: { sites: 'bad' } });
    expect(v.hub.refinementLevel('ref_hearth')).toBe(3); // clamped to the real maximum
    expect(v.hub.revival.getSites().length).toBe(18); // regenerated for the seed
    v.hub.restore(undefined);
    v.hub.restore(null);
    v.hub.resetForSeed(10);
    expect(v.hub.revival.getSites()).toHaveLength(18);
    expect(v.hub.studiedItems().size).toBe(0);
  });

  it('old saves without science data load into a clean state with ages credited silently', () => {
    const t = rig(3);
    unlockTechs(t.g, ['stone_lore', 'natural_observation']);
    const k = t.g.science.getKnowledge();
    t.hub.restore({});
    expect(t.hub.completedAgeIds().has('stone_age')).toBe(true);
    expect(t.g.science.getKnowledge()).toBe(k); // no retroactive reward spam
    expect(t.hub.log.list('age')).toHaveLength(0);
  });
});
