import { BLUEPRINT_DEFS } from '../../src/gameplay/data/blueprints';
import { CROP_DEFS } from '../../src/gameplay/data/crops';
import { EXPERIMENT_DEFS } from '../../src/gameplay/data/experiments';
import { ITEM_DEFS } from '../../src/gameplay/data/items';
import { RECIPE_DEFS } from '../../src/gameplay/data/recipes';
import { TECH_DEFS } from '../../src/gameplay/data/tech';
import { Inventory } from '../../src/gameplay/inventory/inventory';
import { ItemRegistry } from '../../src/gameplay/inventory/items';
import { ScienceSystem } from '../../src/gameplay/science/science';
import { TestBus } from '../helpers/testPorts';

/** A real ScienceSystem with every station available, for save/restore tests. */
export function make() {
  const inv = new Inventory('p', 40, new ItemRegistry(ITEM_DEFS));
  const bus = new TestBus();
  const sci = new ScienceSystem(TECH_DEFS, EXPERIMENT_DEFS, RECIPE_DEFS, BLUEPRINT_DEFS, CROP_DEFS, inv, () => true, bus);
  return { inv, bus, sci };
}
