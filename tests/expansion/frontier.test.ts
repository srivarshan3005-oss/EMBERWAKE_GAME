import { describe, expect, it } from 'vitest';
import { QUEST_DEFS } from '../../src/civilization/questdata';
import { FRONTIER_EVENTS } from '../../src/expansion/FrontierEvents';
import { BLUEPRINT_DEFS } from '../../src/gameplay/data/blueprints';
import { ITEM_DEFS } from '../../src/gameplay/data/items';
import { RECIPE_DEFS } from '../../src/gameplay/data/recipes';
import { TECH_DEFS } from '../../src/gameplay/data/tech';
import { SETTLEMENT_LEVELS } from '../../src/gameplay/settlement/settlement';

const frontierIds = {
  items: ['copper_wire', 'battery_cell', 'steel_ingot', 'cement', 'paper', 'ink', 'glass_lens', 'ceramic_tile', 'machine_parts', 'insulated_cable', 'gearbox', 'solar_cell', 'survey_chart', 'water_filter', 'steam_valve', 'rail_component', 'medicine_kit', 'preserved_ration', 'biofertilizer', 'signal_flare'],
  recipes: ['copper_wire', 'battery_cell', 'steel_ingot', 'cement', 'paper', 'ink', 'glass_lens', 'ceramic_tile', 'machine_parts', 'insulated_cable', 'gearbox', 'solar_cell', 'survey_chart', 'water_filter', 'steam_valve', 'rail_component', 'medicine_kit', 'preserved_ration', 'biofertilizer', 'signal_flare'],
  blueprints: ['stone_wall', 'fortified_gate', 'bridge_crossing', 'granary', 'market_hall', 'greenhouse', 'smokehouse', 'field_hospital', 'watermill', 'windmill', 'generator_shed', 'power_pylon', 'street_lamp', 'observatory', 'clocktower', 'rail_depot', 'machine_workshop', 'solar_array', 'civic_monument', 'archive_library'],
  technologies: ['fortification', 'bridge_engineering', 'food_logistics', 'commerce', 'horticulture', 'food_science', 'papermaking', 'optics', 'cartography', 'water_sanitation', 'public_health', 'advanced_metallurgy', 'electrical_grid', 'power_storage', 'electric_distribution', 'electric_lighting', 'hydropower', 'mechanical_drive', 'solar_energy', 'industrial_age'],
  quests: ['frontier_archive', 'frontier_cement', 'frontier_bridge', 'frontier_food', 'frontier_greenhouse', 'frontier_water', 'frontier_medicine', 'frontier_optics', 'frontier_survey', 'frontier_ceramics', 'frontier_steel', 'frontier_wire', 'frontier_battery', 'frontier_cable', 'frontier_solar', 'frontier_machine', 'frontier_gearbox', 'frontier_rail', 'frontier_signal', 'frontier_steam'],
} as const;

describe('Phase 10 science-to-civilization frontier expansion', () => {
  it('implements exactly 100 new registered content records across five categories', () => {
    const tables = [
      ['items', ITEM_DEFS, frontierIds.items],
      ['recipes', RECIPE_DEFS, frontierIds.recipes],
      ['blueprints', BLUEPRINT_DEFS, frontierIds.blueprints],
      ['technologies', TECH_DEFS, frontierIds.technologies],
      ['quests', QUEST_DEFS, frontierIds.quests],
    ] as const;
    for (const [name, table, expected] of tables) {
      const ids = new Set(table.map((entry) => entry.id));
      for (const id of expected) expect(ids.has(id), `${name} is missing ${id}`).toBe(true);
      expect(expected).toHaveLength(20);
    }
    expect(Object.values(frontierIds).reduce((sum, ids) => sum + ids.length, 0)).toBe(100);
  });

  it('has twenty unique, day-gated frontier events with usable rewards', () => {
    expect(FRONTIER_EVENTS).toHaveLength(20);
    expect(new Set(FRONTIER_EVENTS.map((event) => event.id)).size).toBe(20);
    const itemIds = new Set(ITEM_DEFS.map((item) => item.id));
    for (const event of FRONTIER_EVENTS) {
      expect(event.minDay).toBeGreaterThanOrEqual(1);
      expect(event.title.trim().length).toBeGreaterThan(0);
      for (const reward of event.rewards ?? []) {
        expect(itemIds.has(reward.item), `${event.id} rewards unknown item ${reward.item}`).toBe(true);
        expect(reward.count).toBeGreaterThan(0);
      }
    }
  });

  it('extends settlement progression sequentially through ten levels', () => {
    expect(SETTLEMENT_LEVELS).toHaveLength(10);
    expect(SETTLEMENT_LEVELS.map((level) => level.level)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
    for (const level of SETTLEMENT_LEVELS) expect(level.requirements.length).toBeGreaterThan(0);
  });

  it('keeps every new recipe input and output in the item registry', () => {
    const recipeIds = new Set(RECIPE_DEFS.map((recipe) => recipe.id));
    const itemIds = new Set(ITEM_DEFS.map((item) => item.id));
    for (const id of frontierIds.recipes) {
      const recipe = RECIPE_DEFS.find((entry) => entry.id === id);
      expect(recipeIds.has(id)).toBe(true);
      expect(recipe?.inputs.length).toBeGreaterThan(0);
      expect(recipe?.outputs.length).toBeGreaterThan(0);
      for (const stack of [...(recipe?.inputs ?? []), ...(recipe?.outputs ?? [])]) expect(itemIds.has(stack.itemId)).toBe(true);
    }
  });

  it('keeps new structures and technologies attached to existing prerequisite chains', () => {
    const technologyIds = new Set(TECH_DEFS.map((tech) => tech.id));
    for (const id of frontierIds.technologies) {
      const tech = TECH_DEFS.find((entry) => entry.id === id);
      expect(tech?.knowledgeCost).toBeGreaterThan(0);
      expect(tech?.researchSeconds).toBeGreaterThan(0);
      for (const prerequisite of tech?.prereqs ?? []) expect(technologyIds.has(prerequisite)).toBe(true);
    }
    for (const id of frontierIds.blueprints) {
      const blueprint = BLUEPRINT_DEFS.find((entry) => entry.id === id);
      expect(blueprint?.cost.length).toBeGreaterThan(0);
      expect(technologyIds.has(blueprint?.requiredTech ?? '')).toBe(true);
    }
  });
});
