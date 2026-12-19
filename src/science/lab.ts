import type { StackSpec } from '@/gameplay/contracts/types';
import type { ItemDef } from '@/gameplay/inventory/items';

// ---------------------------------------------------------------------------------------------
// Material study
// ---------------------------------------------------------------------------------------------
const CATEGORY_KNOWLEDGE: Readonly<Record<ItemDef['category'], number>> = { resource: 0.8, fuel: 0.8, material: 1.5, food: 0.6, medicine: 1.5, seed: 0.6, tool: 1.2, clothing: 1 };

const MATERIAL_NOTES: Readonly<Record<string, string>> = {
  stone: 'Hard and heavy; some pieces fracture into sharp flakes.',
  flint: 'Fractures with a curved surface and a razor edge: the first cutting tool.',
  clay: 'Plastic when wet, rigid when dry, permanently hard after firing.',
  sand: 'Tiny hard grains; when melted with ash it becomes glass.',
  copper_ore: 'Green-streaked rock; heat and charcoal free a soft red metal.',
  tin_ore: 'Dark, very heavy grains; alone it is dull, but alloyed with copper it hardens the metal.',
  iron_ore: 'Rust-red and heavy; needs far more heat than copper.',
  coal: 'Black, brittle and dense with burnable carbon; burns hotter than wood.',
  limestone: 'Pale rock that fizzes in sour juices and turns to quicklime in a hot kiln.',
  salt: 'Dissolves in water and draws moisture out of meat and fish.',
  emberbloom: 'A rare Forgotten Reach flower that glows faintly after dark (fictional Emberwake plant).',
  willow_bark: 'Bitter bark that eases aches when steeped (game remedy).',
  charcoal: 'Wood baked without air: lighter, hotter and cleaner than wood.',
  glass: 'Clear, hard and brittle; it bends light that passes through it.',
  copper_wire: 'Drawn copper: carries current with little loss.',
  steel_ingot: 'Iron with a little carbon: harder and tougher than either iron or bronze.',
  silicon_wafer: 'A thin slice of purified silicon; the base of every circuit.',
};

export function studyKnowledge(item: ItemDef): number { return CATEGORY_KNOWLEDGE[item.category]; }
export function materialNote(item: ItemDef): string {
  return MATERIAL_NOTES[item.id] ?? `${item.name}: studied by sight, weight and behaviour under heat and water; no surprises recorded yet.`;
}

// ---------------------------------------------------------------------------------------------
// Compound trials (combining ingredients)
// ---------------------------------------------------------------------------------------------
export interface CompoundDef {
  id: string;
  inputs: readonly string[];
  title: string;
  note: string;
  knowledge: number;
  rewards?: readonly StackSpec[];
}

const cmp = (id: string, inputs: string[], title: string, note: string, knowledge: number, rewards?: StackSpec[]): CompoundDef => ({ id, inputs: [...inputs].sort(), title, note, knowledge, ...(rewards ? { rewards } : {}) });

export const COMPOUND_DEFS: readonly CompoundDef[] = [
  cmp('combo:clay_sand', ['clay', 'sand'], 'Tempered Clay', 'Coarse grains in the clay body make it shrink and crack less, so fired pieces survive. You can now temper clay at will.', 5, [{ itemId: 'tempered_clay', count: 1 }]),
  cmp('combo:fiber_blend', ['plant_fiber', 'reed'], 'Blended Cordage', 'Long reed fibres laid among short plant fibres make a stronger twist.', 3, [{ itemId: 'plant_fiber', count: 1 }]),
  cmp('combo:flint_stone', ['flint', 'stone'], 'Spark Strike', 'Flint struck on hard stone throws sparks that light dry tinder.', 3),
  cmp('combo:salt_herb', ['healing_herb', 'salt'], 'Salted Herbs', 'Salt draws the juices out of herbs and keeps them from rotting.', 4),
  cmp('combo:lime_sand', ['limestone', 'sand'], 'Lime and Sand', 'Raw limestone and sand do nothing together; lime must be burnt first before it will bind sand.', 4),
  cmp('combo:bronze_hint', ['copper_ore', 'tin_ore'], 'Alloy Hint', 'Ores smelted together give a harder metal than copper alone: the idea of alloys.', 6),
  cmp('combo:coal_iron', ['coal', 'iron_ore'], 'Coal-Fed Smelt', 'Coal burns hotter and more steadily than charcoal and frees more iron.', 6),
  cmp('combo:grain_jar', ['clay_jar', 'millet'], 'Jar-Sealed Grain', 'Grain sealed in a jar stays dry for months, and some jars turn sour and bubbly.', 4),
  cmp('combo:ember_salt', ['emberbloom', 'salt'], 'Ember Salt', 'Salt steadies the bloom\'s slow glow, a clue for stabilising the Ember Rite (fictional Emberwake note).', 8),
  cmp('combo:bark_spirit', ['grain_spirit', 'willow_bark'], 'Bark Tincture', 'Spirit pulls the bitter active part out of bark faster than water does.', 6),
  cmp('combo:sand_coke', ['coke', 'sand'], 'Silica Reduction Hint', 'Strong heat with carbon strips oxygen from sand: the first step towards silicon.', 8),
  cmp('combo:wire_glass', ['copper_wire', 'glass'], 'Glass Insulation', 'Glass does not carry current, so it can hold a wire away from its neighbours.', 6),
  cmp('combo:fired_temper', ['charcoal', 'clay', 'sand'], 'Fired Temper Batch', 'Clay, grit and fuel together show the whole firing story.', 6, [{ itemId: 'charcoal', count: 1 }]),
  cmp('combo:ash_fiber', ['plant_ash', 'plant_fiber'], 'Ash Bleach', 'Ash and water make a mild alkali that cleans and whitens plant fibre.', 4),
];

const normalise = (ids: readonly string[]): string => [...ids].sort().join('+');
const COMPOUND_INDEX = new Map(COMPOUND_DEFS.map((d) => [normalise(d.inputs), d]));
export function findCompound(ids: readonly string[]): CompoundDef | undefined { return COMPOUND_INDEX.get(normalise(ids)); }

// ---------------------------------------------------------------------------------------------
// Research objectives and challenges
// ---------------------------------------------------------------------------------------------
export type ObjectiveKind = 'gather' | 'craft' | 'build' | 'research' | 'experiment' | 'produce' | 'revive' | 'power' | 'study' | 'compound' | 'age';

export interface ObjectiveDef {
  id: string;
  ageIndex: number;
  text: string;
  kind: ObjectiveKind;
  /** item id, blueprint id, tech id; unused for generic counters. */
  ref?: string;
  target: number;
  reward: { knowledge: number; items?: readonly StackSpec[] };
  /** The objective only appears once this tech is researched. */
  requires?: string;
  /** Scientific challenge: must be finished within this many days of becoming visible. */
  withinDays?: number;
}

const ob = (id: string, ageIndex: number, kind: ObjectiveKind, text: string, target: number, knowledge: number, extra: Partial<Pick<ObjectiveDef, 'ref' | 'requires' | 'withinDays'>> & { items?: StackSpec[] } = {}): ObjectiveDef => ({
  id, ageIndex, kind, text, target, reward: { knowledge: Math.round(knowledge * 1.2), ...(extra.items ? { items: extra.items } : {}) },
  ...(extra.ref ? { ref: extra.ref } : {}), ...(extra.requires ? { requires: extra.requires } : {}), ...(extra.withinDays ? { withinDays: extra.withinDays } : {}),
});

export const OBJECTIVE_DEFS: readonly ObjectiveDef[] = [
  ob('o_flint', 1, 'gather', 'Gather 6 flint to study how stone breaks.', 6, 3, { ref: 'flint' }),
  ob('o_study3', 1, 'study', 'Study 3 different materials at your pack or research table.', 3, 3),
  ob('o_twine', 2, 'craft', 'Twist 6 twine.', 6, 4, { ref: 'twine', requires: 'cordage_craft' }),
  ob('o_trap', 2, 'build', 'Build a fish trap.', 1, 5, { ref: 'fish_trap', requires: 'fishing_craft', items: [{ itemId: 'twine', count: 4 }] }),
  ob('o_cook', 3, 'craft', 'Roast 3 hearty skewers.', 3, 5, { ref: 'hearty_skewer', requires: 'cooking_methods' }),
  ob('o_firstexp', 3, 'experiment', 'Complete your first experiment.', 1, 3),
  ob('o_mill', 4, 'build', 'Build a grinding quern.', 1, 6, { ref: 'quern', requires: 'grain_milling' }),
  ob('o_flour', 4, 'craft', 'Grind 8 flour.', 8, 6, { ref: 'flour', requires: 'grain_milling', withinDays: 6 }),
  ob('o_clay_trial', 5, 'compound', 'Discover a compound by combining ingredients.', 1, 6),
  ob('o_jar', 5, 'craft', 'Fire 6 clay jars.', 6, 7, { ref: 'clay_jar', requires: 'ceramic_glazing' }),
  ob('o_loom', 5, 'build', 'Build a loom.', 1, 7, { ref: 'loom', requires: 'textile_craft' }),
  ob('o_lime', 6, 'craft', 'Make 6 lime mortar.', 6, 8, { ref: 'lime_mortar', requires: 'lime_burning' }),
  ob('o_masonry', 6, 'build', 'Build a masonry house.', 1, 10, { ref: 'masonry_house', requires: 'lime_burning' }),
  ob('o_bench', 6, 'build', 'Build a chemistry bench.', 1, 8, { ref: 'chemistry_bench', requires: 'natural_chemistry' }),
  ob('o_bronze', 7, 'craft', 'Alloy 8 bronze.', 8, 10, { ref: 'bronze_ingot', requires: 'bronze_casting', withinDays: 8 }),
  ob('o_blast', 7, 'build', 'Build a blast furnace.', 1, 12, { ref: 'blast_furnace', requires: 'bellows_and_blast' }),
  ob('o_steel', 7, 'craft', 'Refine 6 steel.', 6, 14, { ref: 'steel_ingot', requires: 'advanced_metallurgy', withinDays: 10 }),
  ob('o_lathe', 8, 'build', 'Build a treadle lathe.', 1, 12, { ref: 'treadle_lathe', requires: 'lathe_tooling' }),
  ob('o_auto', 8, 'produce', 'Complete 5 automated production cycles.', 5, 12, { requires: 'production_management' }),
  ob('o_wheel', 8, 'build', 'Build a waterwheel.', 1, 14, { ref: 'waterwheel', requires: 'waterwheel_mechanics' }),
  ob('o_power', 9, 'power', 'Reach 20 kW of generating capacity on your grid.', 20, 18, { requires: 'electrical_grid' }),
  ob('o_battery', 9, 'build', 'Build a battery bank.', 1, 18, { ref: 'battery_bank', requires: 'dynamo_generators' }),
  ob('o_print', 10, 'craft', 'Print 4 field manuals.', 4, 16, { ref: 'printed_manual', requires: 'printing_press' }),
  ob('o_beacon', 10, 'build', 'Build a signal beacon.', 1, 12, { ref: 'signal_beacon', requires: 'signal_fires' }),
  ob('o_telegraph', 10, 'build', 'Build a telegraph office.', 1, 22, { ref: 'telegraph_office', requires: 'telegraph_network' }),
  ob('o_cart', 11, 'build', 'Build a cartwright shed.', 1, 14, { ref: 'cartwright_shed', requires: 'wheel_and_axle' }),
  ob('o_road', 11, 'build', 'Build a road waystation.', 1, 16, { ref: 'waystation', requires: 'road_building' }),
  ob('o_apothecary', 12, 'build', 'Build an apothecary shop.', 1, 20, { ref: 'apothecary_shop', requires: 'apothecary_practice' }),
  ob('o_antiseptic', 12, 'craft', 'Prepare 6 antiseptic wash.', 6, 20, { ref: 'antiseptic_wash', requires: 'antiseptics', withinDays: 8 }),
  ob('o_bay', 12, 'build', 'Build a revival bay.', 1, 28, { ref: 'revival_bay', requires: 'restoration_studies' }),
  ob('o_first_revival', 12, 'revive', 'Wake your first sleeper.', 1, 40, { requires: 'restoration_studies', items: [{ itemId: 'ember_draught', count: 1 }] }),
  ob('o_three_revivals', 12, 'revive', 'Wake 3 sleepers.', 3, 60, { requires: 'restoration_studies' }),
  ob('o_steam', 13, 'build', 'Build a steam engine house.', 1, 28, { ref: 'steam_engine_house', requires: 'steam_power' }),
  ob('o_line', 13, 'build', 'Build an assembly hall.', 1, 36, { ref: 'assembly_hall', requires: 'assembly_lines' }),
  ob('o_parts', 13, 'produce', 'Complete 10 automated cycles on powered machines.', 10, 30, { requires: 'assembly_lines', withinDays: 12 }),
  ob('o_circuit', 14, 'craft', 'Assemble 6 circuit boards.', 6, 36, { ref: 'circuit_board', requires: 'electronics' }),
  ob('o_radio', 14, 'build', 'Build a radio tower.', 1, 44, { ref: 'radio_tower', requires: 'radio_communication' }),
  ob('o_logic', 15, 'craft', 'Assemble 2 logic units.', 2, 60, { ref: 'logic_unit', requires: 'research_computing' }),
  ob('o_core', 15, 'craft', 'Build a research core.', 1, 80, { ref: 'research_core', requires: 'high_energy_research' }),
  ob('o_dawn', 15, 'build', 'Light the Dawn Beacon.', 1, 120, { ref: 'dawn_beacon', requires: 'restoration_of_civilization' }),
];

export interface ObjectiveProgress { progress: number; done: boolean; startedDay: number | null; fails: number }

/** Tracks research objectives from gameplay events. Rewards are handed back through `onComplete`. */
export class ObjectiveBoard {
  private state = new Map<string, ObjectiveProgress>();
  private readonly defs = new Map<string, ObjectiveDef>();
  constructor(
    defs: readonly ObjectiveDef[],
    private readonly researched: (techId: string) => boolean,
    private readonly today: () => number,
    private readonly onComplete: (def: ObjectiveDef) => void,
    private readonly onExpire: (def: ObjectiveDef) => void = () => undefined,
  ) { for (const d of defs) this.defs.set(d.id, d); }

  get(id: string): ObjectiveProgress { let s = this.state.get(id); if (!s) { s = { progress: 0, done: false, startedDay: null, fails: 0 }; this.state.set(id, s); } return s; }
  list(): { def: ObjectiveDef; state: ObjectiveProgress; visible: boolean }[] {
    return [...this.defs.values()].map((def) => ({ def, state: this.get(def.id), visible: !def.requires || this.researched(def.requires) }));
  }
  isVisible(def: ObjectiveDef): boolean { return !def.requires || this.researched(def.requires); }
  completedCount(): number { return [...this.state.values()].filter((s) => s.done).length; }

  /** Adds progress to every visible objective of a kind whose reference matches. */
  record(kind: ObjectiveKind, ref: string | null, amount = 1): void {
    for (const def of this.defs.values()) {
      if (def.kind !== kind || !this.isVisible(def)) continue;
      if (def.ref && def.ref !== ref) continue;
      const s = this.get(def.id);
      if (s.done) continue;
      if (s.startedDay === null) s.startedDay = this.today();
      s.progress = Math.min(def.target, s.progress + amount);
      if (s.progress >= def.target) this.finish(def, s);
    }
  }

  /** For level-triggered objectives such as "reach 20 kW". */
  setLevel(kind: ObjectiveKind, value: number): void {
    for (const def of this.defs.values()) {
      if (def.kind !== kind || !this.isVisible(def)) continue;
      const s = this.get(def.id);
      if (s.done) continue;
      s.progress = Math.min(def.target, Math.max(s.progress, value));
      if (s.progress >= def.target) this.finish(def, s);
    }
  }

  /** Challenges that run out of days reset; they stay available to try again. */
  tick(): void {
    const day = this.today();
    for (const def of this.defs.values()) {
      if (!def.withinDays || !this.isVisible(def)) continue;
      const s = this.get(def.id);
      if (s.done) continue;
      if (s.startedDay === null) { s.startedDay = day; continue; }
      if (day - s.startedDay > def.withinDays) { s.fails++; s.progress = 0; s.startedDay = day; this.onExpire(def); }
    }
  }

  private finish(def: ObjectiveDef, s: ObjectiveProgress): void { s.done = true; this.onComplete(def); }

  serialize(): [string, ObjectiveProgress][] { return [...this.state.entries()].map(([k, v]) => [k, { ...v }]); }
  restore(data: unknown): void {
    this.state.clear();
    for (const e of Array.isArray(data) ? data : []) {
      if (!Array.isArray(e) || typeof e[0] !== 'string' || !this.defs.has(e[0])) continue;
      const v = e[1] as Partial<ObjectiveProgress>;
      this.state.set(e[0], { progress: typeof v.progress === 'number' ? v.progress : 0, done: v.done === true, startedDay: typeof v.startedDay === 'number' ? v.startedDay : null, fails: typeof v.fails === 'number' ? v.fails : 0 });
    }
  }
}
