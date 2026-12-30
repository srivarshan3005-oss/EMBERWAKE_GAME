import { describe, expect, it } from 'vitest';
import { REGIONS } from '../../src/shared/regions';
import { TECH_DEFS } from '../../src/gameplay/data/tech';
import { bearingText, CLUE_DEFS, ClueBook, describeClueFailure, dossierEffects, EXAMINE_RADIUS, validateClues } from '../../src/science/clues';
import { rig } from './rig';

const techIds = new Set(TECH_DEFS.map((t) => t.id));
const land = () => true;
const allTech = { isResearched: () => true };
const noTech = { isResearched: () => false };

describe('Stilling Dossier content', () => {
  it('is structurally valid against the real technology list', () => { expect(validateClues(CLUE_DEFS, techIds)).toEqual([]); });
  it('has three pieces of evidence in each of the seven regions', () => {
    for (const r of REGIONS) expect(CLUE_DEFS.filter((d) => d.region === r.id), r.id).toHaveLength(3);
    expect(CLUE_DEFS).toHaveLength(21);
  });
  it('can always be completed: every clue is reachable by following requirements and researchable techs', () => {
    const book = new ClueBook(); book.place(7, land);
    let progress = true;
    while (progress) {
      progress = false;
      for (const d of CLUE_DEFS) {
        if (book.isCollected(d.id)) continue;
        const p = book.placement(d.id)!;
        if (book.examine(d.id, { x: p.x, z: p.z }, allTech, 1).ok) progress = true;
      }
    }
    expect(book.collectedCount()).toBe(CLUE_DEFS.length);
  });
  it('detects broken content (unknown requirement, cycle, unknown tech)', () => {
    const bad = [{ ...CLUE_DEFS[0]!, id: 'a', requires: ['b'] }, { ...CLUE_DEFS[0]!, id: 'b', requires: ['a'], needsTech: 'nope' }];
    const problems = validateClues(bad, techIds).join('|');
    expect(problems).toContain('cycle'); expect(problems).toContain('unknown tech');
    expect(validateClues([{ ...CLUE_DEFS[0]!, requires: ['ghost'] }], techIds).join()).toContain('unknown clue');
  });
});

describe('placement', () => {
  it('is deterministic for a seed, different for another seed, and stays on land', () => {
    const a = new ClueBook(), b = new ClueBook(), c = new ClueBook();
    const isLand = (x: number) => x > -2000;
    a.place(11, isLand); b.place(11, isLand); c.place(12, isLand);
    for (const d of CLUE_DEFS) expect(a.placement(d.id)).toEqual(b.placement(d.id));
    expect(CLUE_DEFS.some((d) => a.placement(d.id)!.x !== c.placement(d.id)!.x)).toBe(true);
  });
  it('searches for land and falls back to the region anchor rather than the sea', () => {
    const book = new ClueBook(); book.place(3, () => false);
    for (const d of CLUE_DEFS) { const anchor = REGIONS.find((r) => r.id === d.region)!.anchor; expect(book.placement(d.id)).toMatchObject({ x: anchor.x, z: anchor.z }); }
  });
  it('keeps every clue inside the world bounds', () => {
    const book = new ClueBook(); book.place(99, land);
    for (const d of CLUE_DEFS) { const p = book.placement(d.id)!; expect(Math.abs(p.x)).toBeLessThanOrEqual(980); expect(Math.abs(p.z)).toBeLessThanOrEqual(980); }
  });
});

describe('examining evidence', () => {
  const setup = () => { const b = new ClueBook(); b.place(5, land); return b; };
  const at = (b: ClueBook, id: string) => { const p = b.placement(id)!; return { x: p.x, z: p.z }; };

  it('needs the player to be beside it', () => {
    const b = setup();
    const p = at(b, 'verdant_handprints');
    expect(b.examine('verdant_handprints', { x: p.x + EXAMINE_RADIUS + 1, z: p.z }, noTech, 1)).toMatchObject({ ok: false, reason: 'too_far' });
    expect(b.examine('verdant_handprints', { x: p.x + EXAMINE_RADIUS - 1, z: p.z }, noTech, 1).ok).toBe(true);
  });
  it('refuses evidence whose earlier clue is missing, naming what to find', () => {
    const b = setup();
    const r = b.examine('verdant_moss_ring', at(b, 'verdant_moss_ring'), allTech, 1);
    expect(r).toMatchObject({ ok: false, reason: 'needs_clue', detail: 'Handprints in Pale Stone' });
    expect(describeClueFailure(`needs_clue:Handprints in Pale Stone`)).toContain('Handprints in Pale Stone');
  });
  it('refuses evidence that needs research, then reads it once the research is done', () => {
    const b = setup();
    b.examine('verdant_handprints', at(b, 'verdant_handprints'), noTech, 1); b.examine('verdant_moss_ring', at(b, 'verdant_moss_ring'), noTech, 1);
    expect(b.status('verdant_camp_ledger', noTech)).toBe('locked_tech');
    expect(b.examine('verdant_camp_ledger', at(b, 'verdant_camp_ledger'), noTech, 1)).toMatchObject({ ok: false, reason: 'needs_tech', detail: 'record_keeping' });
    expect(describeClueFailure('needs_tech:record_keeping')).toContain('record keeping');
    expect(b.examine('verdant_camp_ledger', at(b, 'verdant_camp_ledger'), allTech, 1).ok).toBe(true);
  });
  it('pays exactly once: a repeat is refused and the count does not move', () => {
    const b = setup(); const p = at(b, 'verdant_handprints');
    expect(b.examine('verdant_handprints', p, noTech, 4).ok).toBe(true);
    expect(b.examine('verdant_handprints', p, noTech, 5)).toMatchObject({ ok: false, reason: 'already_collected' });
    expect(b.collectedCount()).toBe(1); expect(b.collectedDay('verdant_handprints')).toBe(4);
  });
  it('rejects unknown ids, including prototype names', () => {
    const b = setup();
    for (const id of ['nope', '__proto__', 'constructor', '']) expect(b.examine(id, { x: 0, z: 0 }, allTech, 1)).toMatchObject({ ok: false, reason: 'unknown_clue' });
  });
  it('notices clues within range once and never again', () => {
    const b = setup(); const p = at(b, 'verdant_handprints');
    expect(b.scan({ x: p.x + 5, z: p.z }).map((d) => d.id)).toContain('verdant_handprints');
    expect(b.scan({ x: p.x + 5, z: p.z })).toEqual([]);
    expect(b.isNoticed('verdant_handprints')).toBe(true);
  });
  it('finds the nearest available evidence and gives a compass direction', () => {
    const b = setup();
    const n = b.nearest({ x: 0, z: 0 }, allTech, 'available')!;
    expect(n.clue.requires).toEqual([]);
    expect(bearingText(0, -10)).toBe('north'); expect(bearingText(10, 0)).toBe('east'); expect(bearingText(0, 10)).toBe('south'); expect(bearingText(-10, 0)).toBe('west');
  });
});

describe('persistence', () => {
  it('round-trips progress and survives malformed or hostile data without throwing', () => {
    const a = new ClueBook(); a.place(5, land);
    const p = a.placement('verdant_handprints')!; a.examine('verdant_handprints', { x: p.x, z: p.z }, noTech, 9); a.scan({ x: a.placement('ironback_mineral_vein')!.x, z: a.placement('ironback_mineral_vein')!.z });
    const b = new ClueBook(); b.place(5, land); b.restore(JSON.parse(JSON.stringify(a.serialize())));
    expect(b.isCollected('verdant_handprints')).toBe(true); expect(b.collectedDay('verdant_handprints')).toBe(9); expect(b.isNoticed('ironback_mineral_vein')).toBe(true);
    for (const junk of [null, undefined, 5, 'x', [], { collected: 'x' }, { collected: [null, 7, ['ghost', 1], ['verdant_handprints', Number.NaN], ['verdant_handprints', 3]], noticed: [1, 'ghost', 'verdant_handprints'] }]) {
      expect(() => b.restore(junk)).not.toThrow();
      expect(b.collectedCount()).toBeLessThanOrEqual(1);
    }
    b.restore({ collected: [['verdant_handprints', 3], ['verdant_handprints', 8]] });
    expect(b.collectedCount()).toBe(1); expect(b.collectedDay('verdant_handprints')).toBe(3);
  });
});

describe('dossier bonuses', () => {
  it('grant a bonus per fully understood region and a larger one for the whole dossier', () => {
    expect(dossierEffects(new Set())).toEqual([]);
    const region = new Set(CLUE_DEFS.filter((d) => d.region === 'verdant_expanse').map((d) => d.id));
    expect(dossierEffects(region)).toEqual([{ kind: 'knowledgeGain', value: 0.01 }, { kind: 'researchSpeed', value: 0.01 }]);
    const partial = new Set([...region].slice(0, 2)); expect(dossierEffects(partial)).toEqual([]);
    const all = dossierEffects(new Set(CLUE_DEFS.map((d) => d.id)));
    expect(all.filter((e) => e.kind === 'researchSpeed').reduce((s, e) => s + e.value, 0)).toBeCloseTo(0.1, 6);
  });
});

describe('hub integration', () => {
  const finishAll = (t: ReturnType<typeof rig>) => {
    for (const tech of TECH_DEFS) t.g.science.restore({ knowledge: 0, completed: [...t.g.science.getCompletedTechs(), tech.id], active: null, discoveries: [], experimentRuns: [] });
  };

  it('pays knowledge once, writes the journal, sets story flags and survives save/load without paying again', () => {
    const t = rig(5);
    const k0 = t.g.science.getKnowledge();
    const p = t.hub.clues.placement('verdant_handprints')!; t.pos.x = p.x; t.pos.z = p.z;
    const r = t.hub.examineClue('verdant_handprints');
    expect(r).toMatchObject({ ok: true, knowledge: 4 });
    expect(t.g.science.getKnowledge()).toBeGreaterThan(k0);
    const k1 = t.g.science.getKnowledge();
    expect(t.hub.log.list('discovery').some((e) => e.title === 'Handprints in Pale Stone')).toBe(true);
    expect(t.hub.examineClue('verdant_handprints')).toMatchObject({ ok: false, reason: 'already_collected' });
    expect(t.g.science.getKnowledge()).toBe(k1);
    const saved = JSON.parse(JSON.stringify(t.hub.serialize())); const sciSaved = JSON.parse(JSON.stringify(t.g.science.serialize()));
    const u = rig(5); u.g.science.restore(sciSaved); u.hub.restore(saved);
    const p2 = u.hub.clues.placement('verdant_handprints')!; u.pos.x = p2.x; u.pos.z = p2.z;
    expect(u.hub.clues.isCollected('verdant_handprints')).toBe(true);
    const k2 = u.g.science.getKnowledge();
    expect(u.hub.examineClue('verdant_handprints').ok).toBe(false);
    expect(u.g.science.getKnowledge()).toBe(k2);
  });

  it('judges proximity at the acting player position (a guest beside the clue, not the host)', () => {
    const t = rig(5); const p = t.hub.clues.placement('verdant_handprints')!;
    t.pos.x = p.x + 500; t.pos.z = p.z; // host is far away
    expect(t.hub.examineClue('verdant_handprints')).toMatchObject({ ok: false, reason: 'too_far' });
    t.pos.x = p.x; // the port reports the guest's position while the host acts for them
    expect(t.hub.examineClue('verdant_handprints').ok).toBe(true);
  });

  it('turns a completed region into a real, permanent research bonus', () => {
    const t = rig(5); finishAll(t); t.hub.applyEffects();
    const before = { ...t.hub.getEffects() };
    for (const d of CLUE_DEFS.filter((x) => x.region === 'verdant_expanse')) { const p = t.hub.clues.placement(d.id)!; t.pos.x = p.x; t.pos.z = p.z; expect(t.hub.examineClue(d.id).ok, d.id).toBe(true); }
    t.hub.applyEffects();
    const after = t.hub.getEffects();
    expect(after.researchSpeed - before.researchSpeed).toBeCloseTo(0.01, 6);
    expect(after.knowledgeGain - before.knowledgeGain).toBeCloseTo(0.01, 6);
    expect(t.g.science.researchSpeedMultiplier).toBeCloseTo(1 + after.researchSpeed, 6);
    expect(t.hub.log.list('discovery').some((e) => e.title === 'A region understood')).toBe(true);
  });

  it('loads an old save that has no evidence section as "nothing found yet"', () => {
    const t = rig(5); const old = JSON.parse(JSON.stringify(t.hub.serialize())) as Record<string, unknown>; delete old.clues;
    const u = rig(5); expect(() => u.hub.restore(old)).not.toThrow();
    expect(u.hub.clues.collectedCount()).toBe(0); expect(u.hub.clues.placement('verdant_handprints')).toBeDefined();
  });

  it('records a blocked experiment once per reason per day', () => {
    const t = rig(5);
    t.hub.noteBlockedExperiment('germination_study', 'Germination Study', 'Needs a research table.');
    t.hub.noteBlockedExperiment('germination_study', 'Germination Study', 'Needs a research table.');
    expect(t.hub.log.list('experiment').filter((e) => e.title === 'Germination Study: not run')).toHaveLength(1);
    t.clock.day = 2; t.hub.noteBlockedExperiment('germination_study', 'Germination Study', 'Needs a research table.');
    expect(t.hub.log.list('experiment').filter((e) => e.title === 'Germination Study: not run')).toHaveLength(2);
  });
});
