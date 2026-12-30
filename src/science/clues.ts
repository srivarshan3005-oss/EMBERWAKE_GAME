import { Rng } from '@/civilization/rng';
import { REGIONS } from '@/shared/regions';
import type { TechEffect } from './effects';

/**
 * The Stilling Dossier: original evidence about how humanity was turned to stone, scattered across the seven regions.
 * Everything here is fictional game content. Clues are placed deterministically from the world seed, depend on each other
 * (and sometimes on research), pay one-time knowledge, and grant small permanent research bonuses as regions are understood.
 */
export interface ClueDef {
  id: string;
  region: string;
  title: string;
  /** What the player reads once the clue is understood. */
  text: string;
  /** What the player sees before it is understood. */
  glimpse: string;
  /** Clues that must be understood first. */
  requires: readonly string[];
  /** Research that must be finished before the evidence can be read. */
  needsTech?: string;
  /** One-time knowledge for understanding it. */
  knowledge: number;
  /** Technology this evidence points toward (shown in the journal and used to prioritise suggestions). */
  points?: string;
}

const c = (id: string, region: string, title: string, glimpse: string, text: string, requires: string[], knowledge: number, extra: { needsTech?: string; points?: string } = {}): ClueDef =>
  ({ id, region, title, glimpse, text, requires, knowledge, ...extra });

export const CLUE_DEFS: readonly ClueDef[] = [
  // Verdant Expanse: where the first sleepers wait
  c('verdant_handprints', 'verdant_expanse', 'Handprints in Pale Stone', 'A statue near the roots has fingers pressed into the stone as if it were still wet.', 'The grey is a shell, not a carving: mineral laid down around living flesh. Faint warmth lingers beneath it. Whoever this was, they were caught mid-gesture and kept.', [], 4, { points: 'foraging_lore' }),
  c('verdant_moss_ring', 'verdant_expanse', 'The Bare Ring', 'Moss grows in a perfect ring but never touches the sleeper at its centre.', 'Nothing grows on the shell: not moss, not lichen, not mould. It is preserving what it holds. A body left to the weather should have rotted; this one is merely waiting.', ['verdant_handprints'], 5, { points: 'petrification_studies' }),
  c('verdant_camp_ledger', 'verdant_expanse', 'A Camp Ledger', 'A waxed tablet, half sunk in the soil, covered in tally marks.', 'Day after day of tallies, then a last line scratched in haste: the ground hummed and everything stopped. Written by someone who had time to write, so the pulse did not strike every place at the same moment.', ['verdant_moss_ring'], 6, { needsTech: 'record_keeping', points: 'record_keeping' }),
  // Ironback Highlands: the stone itself
  c('ironback_mineral_vein', 'ironback_highlands', 'A Seam of the Same Stone', 'A seam of pale grey mineral runs through the rock face, and it matches the sleepers\' shells.', 'The very mineral that shells the sleepers, here in the living rock. The Stilling did not make the shell; it drew it out of the ground. Someone chose these hills because the stone was already here.', [], 4, { points: 'pottery' }),
  c('ironback_cave_drawing', 'ironback_highlands', 'Cave Drawings of the Dark Sky', 'Soot drawings cover a cave wall: a bright circle, then a dark one, then rows of stick figures standing very still.', 'Years of dimming sky, drawn as a circle that goes dark, and only after that, people standing still. The darkness came first. Whatever the Stilling was for, it was an answer to the sky.', ['ironback_mineral_vein'], 5),
  c('ironback_assay_table', 'ironback_highlands', 'An Abandoned Assay Bench', 'Scales, crucibles and a rack of labelled samples, all coated in grey dust.', 'Someone was testing the shell when the pulse took them. Their last notes list what softened it: a warm, bitter infusion of marsh herbs, applied patiently. The first written hint that this can be undone.', ['ironback_cave_drawing', 'verdant_moss_ring'], 7, { needsTech: 'pottery', points: 'revival_fluid' }),
  // Silverflow Basin: the people who prepared
  c('silverflow_stilled_river', 'silverflow_basin', 'The River That Stopped', 'Fish hang in a frozen pool, scales gone to grey.', 'Even the fish were shelled. Anything with a living body inside the pulse was fixed where it stood. The river itself still runs clean, and the settlement will need that water.', [], 4, { points: 'water_sanitation' }),
  c('silverflow_flood_marks', 'silverflow_basin', 'Falling-Water Marks', 'Painted bands on a bridge pier show the river\'s level, year by year.', 'Each painted line is lower than the last. In the final seasons the river was thinning and the ash was thick on the water. The long winter had already begun before anyone was stilled.', ['silverflow_stilled_river'], 5),
  c('silverflow_pump_log', 'silverflow_basin', 'The Pump House Log', 'A sealed logbook on a pump-house shelf, strangely clean.', 'The operators were rationing water and grain for a crowded shelter, and wrote a plan in careful hand: those who wake will wake starving. Feed first, everything else after. They were not fighting the Stilling; they were preparing for the waking.', ['silverflow_flood_marks', 'ironback_mineral_vein'], 7, { needsTech: 'water_sanitation', points: 'thaw_refinement' }),
  // Endless Coast: the lines on the map
  c('coast_beached_hull', 'endless_coast', 'The Hull on the Dunes', 'A ship sits far above the tide line, its crew still at their stations in grey.', 'The crew stood at their posts, so the pulse reached them at sea. It did not matter whether you were on land or water, only whether you were near the lines.', [], 4, { points: 'record_keeping' }),
  c('coast_salt_bleach', 'endless_coast', 'Bleached Salt Flats', 'Rock pools along the shore are crusted white instead of grey.', 'Salt water bleaches the shell white and thins it. The sleepers nearest the sea are the most weathered and the most fragile, so the coast is where waking is most urgent.', ['coast_beached_hull'], 5, { points: 'petrification_studies' }),
  c('coast_captains_chart', 'endless_coast', 'A Captain\'s Chart', 'A chart sealed in oilcloth with seven regions circled in red.', 'Seven circles joined by long straight lines drawn across the land. The captain had noticed it before the end: the stilled are not scattered, they lie along these lines, and every line runs toward the Forgotten Reach.', ['coast_salt_bleach', 'silverflow_flood_marks'], 7, { needsTech: 'papermaking', points: 'record_keeping' }),
  // Sunken Plains: the warning
  c('plains_frozen_herd', 'sunken_plains', 'A Herd Mid-Stride', 'A whole herd of grazing animals stands in grey, heads turned the same way.', 'They all faced one direction: toward the Forgotten Reach. The pulse came from a place, and the animals felt it coming before it arrived.', [], 4),
  c('plains_shepherd_song', 'sunken_plains', 'The Shepherd\'s Song', 'A carved flute lies by a sleeper whose hand is still raised to her mouth.', 'The song names four plants to chew against the grey cough that came with the ash winter. The herbs eased the cough; they could not stop the Stilling, but they are cousins of the plants that soften the shell.', ['plains_frozen_herd'], 5, { points: 'foraging_lore' }),
  c('plains_survivor_cairn', 'sunken_plains', 'A Survivor\'s Cairn', 'A stack of stones with a message scratched on the flat top.', 'Some people were deep underground or sheltered when the pulse passed. They waited out the quiet, then walked toward the Reach hoping for answers. The lettering is weathered almost smooth: that was a very long time ago.', ['plains_shepherd_song', 'coast_captains_chart'], 7, { points: 'medicine' }),
  // Mistveil Wetlands: the infusion
  c('mist_pale_flowers', 'mistveil_wetlands', 'Flowers Beside the Sleepers', 'A bed of pale flowers grows untouched around three grey sleepers.', 'The plants were never shelled, and the sleepers beside them have the thinnest crust of any you have seen. The flowers are doing something to the stone.', [], 4, { points: 'foraging_lore' }),
  c('mist_herbalist_notes', 'mistveil_wetlands', 'Herbalist\'s Field Notes', 'A water-stained notebook wedged in a hollow log.', 'She crushed the flowers into warm river water and bathed a sleeper\'s arm. The shell softened. She repeated it patiently for days, and ran out of paper before she ran out of hope.', ['mist_pale_flowers', 'plains_shepherd_song'], 6, { needsTech: 'record_keeping', points: 'revival_fluid' }),
  c('mist_still_pool', 'mistveil_wetlands', 'The Still Pool', 'A pool of unnaturally clear water at the centre of the wetland, ringed with brass cups.', 'Cups, a funnel, a clay vessel with a spout: a place to prepare the infusion in quantity. Someone planned for many sleepers, not one. A prototype for what a settlement will need.', ['mist_herbalist_notes', 'ironback_assay_table'], 8, { needsTech: 'revival_fluid', points: 'restorative_chemistry' }),
  // Forgotten Reach: the lattice
  c('reach_cracked_plinth', 'forgotten_reach', 'The Cracked Plinth', 'A great plinth, split down the middle, with long lines of grey stone running out of it like spokes.', 'Buried lines of stone run from this plinth toward the other six regions. This is the centre of the lattice. The plinth is cracked and has been for a very long time.', [], 5, { points: 'record_keeping' }),
  c('reach_archive_door', 'forgotten_reach', 'The Sealed Archive', 'A door of dark metal, covered in the same marks as the camp ledger.', 'You can read the marks now. They name the people who built the lattice, and its purpose, and say that those who wake first must care for those who wake after. The door stands open; whoever sealed it did not return.', ['reach_cracked_plinth', 'verdant_camp_ledger'], 8, { needsTech: 'record_keeping' }),
  c('reach_last_entry', 'forgotten_reach', 'The Last Entry', 'A single page, pinned inside the archive, lit by a shaft of daylight.', 'It was not a weapon and not a plague. It was a plan: to stop the world\'s clocks until the ash winter had passed. Every piece of evidence agrees. The people of this world are not lost; they were put away to be woken when the ground was warm and the fields were green, and the page ends with a warning to wake them in order, and to feed them first. The ground is warm now.', ['reach_archive_door', 'mist_still_pool', 'plains_survivor_cairn'], 15, { needsTech: 'petrification_studies' }),
];

export const CLUE_BY_ID: ReadonlyMap<string, ClueDef> = new Map(CLUE_DEFS.map((d) => [d.id, d]));
export const NOTICE_RADIUS = 28;
export const EXAMINE_RADIUS = 7;

export type ClueStatus = 'collected' | 'locked_clue' | 'locked_tech' | 'available';
export type ExamineResult =
  | { ok: true; clue: ClueDef; firstTime: true }
  | { ok: false; reason: 'unknown_clue' | 'already_collected' | 'too_far' | 'needs_clue' | 'needs_tech' | 'not_placed'; detail?: string };

export interface ClueContext { isResearched(techId: string): boolean }
export interface CluePlacement { x: number; z: number; region: string }

/** Structural validation for content: unknown requirements, cycles, unknown regions. */
export function validateClues(defs: readonly ClueDef[], techIds: ReadonlySet<string>): string[] {
  const problems: string[] = [];
  const ids = new Set<string>();
  const regions = new Set(REGIONS.map((r) => r.id));
  for (const d of defs) {
    if (ids.has(d.id)) problems.push(`duplicate clue id ${d.id}`);
    ids.add(d.id);
    if (!regions.has(d.region as never)) problems.push(`${d.id}: unknown region ${d.region}`);
    if (d.knowledge <= 0) problems.push(`${d.id}: no reward`);
  }
  for (const d of defs) {
    for (const r of d.requires) if (!ids.has(r)) problems.push(`${d.id}: requires unknown clue ${r}`);
    if (d.needsTech && !techIds.has(d.needsTech)) problems.push(`${d.id}: needs unknown tech ${d.needsTech}`);
    if (d.points && !techIds.has(d.points)) problems.push(`${d.id}: points to unknown tech ${d.points}`);
  }
  const state = new Map<string, 1 | 2>();
  const visit = (id: string, path: string[]): void => {
    if (state.get(id) === 2) return;
    if (state.get(id) === 1) { problems.push(`clue cycle: ${[...path, id].join(' -> ')}`); return; }
    state.set(id, 1);
    for (const r of defs.find((x) => x.id === id)?.requires ?? []) visit(r, [...path, id]);
    state.set(id, 2);
  };
  for (const d of defs) visit(d.id, []);
  return problems;
}

/** Small permanent bonuses for understanding each region, and a larger one for the whole Dossier. */
export function dossierEffects(collected: ReadonlySet<string>, defs: readonly ClueDef[] = CLUE_DEFS): TechEffect[] {
  const out: TechEffect[] = [];
  let regionsDone = 0;
  for (const r of REGIONS) {
    const list = defs.filter((d) => d.region === r.id);
    if (list.length > 0 && list.every((d) => collected.has(d.id))) { regionsDone++; out.push({ kind: 'knowledgeGain', value: 0.01 }, { kind: 'researchSpeed', value: 0.01 }); }
  }
  if (regionsDone === REGIONS.length) out.push({ kind: 'knowledgeGain', value: 0.03 }, { kind: 'researchSpeed', value: 0.03 });
  return out;
}

export class ClueBook {
  private readonly placed = new Map<string, CluePlacement>();
  private collected = new Map<string, number>();
  private noticed = new Set<string>();

  constructor(private readonly defs: readonly ClueDef[] = CLUE_DEFS) {}

  /** Deterministic placement near each region's anchor, on land. Does not touch progress. */
  place(seed: number, isLand: (x: number, z: number) => boolean): void {
    this.placed.clear();
    const rng = new Rng((seed ^ 0xc1ec1e5) >>> 0);
    for (const d of this.defs) {
      const anchor = REGIONS.find((r) => r.id === d.region)?.anchor ?? { x: 0, z: 0 };
      let pos = { x: anchor.x, z: anchor.z };
      for (let attempt = 0; attempt < 60; attempt++) {
        const a = rng.range(0, Math.PI * 2), r = rng.range(20, 150 + attempt * 4);
        const x = Math.max(-980, Math.min(980, anchor.x + Math.cos(a) * r)), z = Math.max(-980, Math.min(980, anchor.z + Math.sin(a) * r));
        if (isLand(x, z)) { pos = { x, z }; break; }
      }
      this.placed.set(d.id, { x: pos.x, z: pos.z, region: d.region });
    }
  }

  all(): readonly ClueDef[] { return this.defs; }
  placement(id: string): CluePlacement | undefined { return this.placed.get(id); }
  isCollected(id: string): boolean { return this.collected.has(id); }
  collectedIds(): ReadonlySet<string> { return new Set(this.collected.keys()); }
  collectedDay(id: string): number | undefined { return this.collected.get(id); }
  collectedCount(): number { return this.collected.size; }
  isNoticed(id: string): boolean { return this.noticed.has(id) || this.collected.has(id); }
  regionProgress(region: string): { done: number; total: number } {
    const list = this.defs.filter((d) => d.region === region);
    return { done: list.filter((d) => this.collected.has(d.id)).length, total: list.length };
  }

  status(id: string, ctx: ClueContext): ClueStatus {
    const d = CLUE_BY_ID.get(id);
    if (!d) return 'locked_clue';
    if (this.collected.has(id)) return 'collected';
    if (d.requires.some((r) => !this.collected.has(r))) return 'locked_clue';
    if (d.needsTech && !ctx.isResearched(d.needsTech)) return 'locked_tech';
    return 'available';
  }

  /** Marks clues within notice range as seen; returns the newly noticed ones. */
  scan(pos: { x: number; z: number }): ClueDef[] {
    const found: ClueDef[] = [];
    for (const d of this.defs) {
      if (this.noticed.has(d.id) || this.collected.has(d.id)) continue;
      const p = this.placed.get(d.id);
      if (p && Math.hypot(p.x - pos.x, p.z - pos.z) <= NOTICE_RADIUS) { this.noticed.add(d.id); found.push(d); }
    }
    return found;
  }

  examine(id: string, pos: { x: number; z: number }, ctx: ClueContext, day: number): ExamineResult {
    const d = CLUE_BY_ID.get(id);
    if (!d || !this.defs.includes(d)) return { ok: false, reason: 'unknown_clue' };
    if (this.collected.has(id)) return { ok: false, reason: 'already_collected' };
    const p = this.placed.get(id);
    if (!p) return { ok: false, reason: 'not_placed' };
    if (Math.hypot(p.x - pos.x, p.z - pos.z) > EXAMINE_RADIUS) return { ok: false, reason: 'too_far' };
    const missing = d.requires.find((r) => !this.collected.has(r));
    if (missing) return { ok: false, reason: 'needs_clue', detail: CLUE_BY_ID.get(missing)?.title };
    if (d.needsTech && !ctx.isResearched(d.needsTech)) return { ok: false, reason: 'needs_tech', detail: d.needsTech };
    this.collected.set(id, Math.max(0, Math.floor(day)));
    this.noticed.add(id);
    return { ok: true, clue: d, firstTime: true };
  }

  nearest(pos: { x: number; z: number }, ctx: ClueContext, only: 'available' | 'uncollected' = 'uncollected'): { clue: ClueDef; distance: number; dx: number; dz: number } | null {
    let best: { clue: ClueDef; distance: number; dx: number; dz: number } | null = null;
    for (const d of this.defs) {
      if (this.collected.has(d.id)) continue;
      if (only === 'available' && this.status(d.id, ctx) !== 'available') continue;
      const p = this.placed.get(d.id); if (!p) continue;
      const dx = p.x - pos.x, dz = p.z - pos.z, distance = Math.hypot(dx, dz);
      if (!best || distance < best.distance) best = { clue: d, distance, dx, dz };
    }
    return best;
  }

  reset(): void { this.collected.clear(); this.noticed.clear(); }

  serialize(): { collected: Array<[string, number]>; noticed: string[] } {
    return { collected: [...this.collected.entries()], noticed: [...this.noticed].filter((id) => !this.collected.has(id)) };
  }

  /** Tolerant: unknown clues are ignored, malformed entries skipped, duplicates collapse. Never throws. */
  restore(data: unknown): void {
    this.reset();
    if (!data || typeof data !== 'object') return;
    const d = data as { collected?: unknown; noticed?: unknown };
    for (const e of Array.isArray(d.collected) ? d.collected : []) {
      const [id, day] = Array.isArray(e) ? e : [e, 0];
      if (typeof id === 'string' && CLUE_BY_ID.has(id) && !this.collected.has(id)) this.collected.set(id, typeof day === 'number' && Number.isFinite(day) && day >= 0 ? Math.floor(day) : 0);
    }
    for (const id of Array.isArray(d.noticed) ? d.noticed : []) if (typeof id === 'string' && CLUE_BY_ID.has(id)) this.noticed.add(id);
  }
}

export function bearingText(dx: number, dz: number): string {
  const a = (Math.atan2(dx, -dz) * 180) / Math.PI; // 0 = north (−z), 90 = east
  const names = ['north', 'north-east', 'east', 'south-east', 'south', 'south-west', 'west', 'north-west'];
  return names[(Math.round(((a + 360) % 360) / 45)) % 8] ?? 'north';
}

/** Plain-language explanation for a failed examine, shared by the world prompt and the journal. */
export function describeClueFailure(reason: string): string {
  const [code, detail] = [reason.split(':')[0], reason.includes(':') ? reason.slice(reason.indexOf(':') + 1) : ''];
  switch (code) {
    case 'too_far': return 'Move closer to examine it.';
    case 'already_collected': return 'You have already understood this evidence.';
    case 'needs_clue': return detail ? `You cannot make sense of this yet. Find and understand "${detail}" first.` : 'You cannot make sense of this yet. Other evidence comes first.';
    case 'needs_tech': {
      const name = detail ? detail.replace(/_/g, ' ') : 'more research';
      return `The marks are beyond you for now. Research ${name} to decipher them.`;
    }
    case 'request_sent_to_host': return 'Request sent to the host.';
    case 'host_unreachable': return 'The host is unreachable.';
    case 'unknown_clue': case 'not_placed': return 'There is nothing to examine here.';
    default: return 'You cannot examine that right now.';
  }
}
