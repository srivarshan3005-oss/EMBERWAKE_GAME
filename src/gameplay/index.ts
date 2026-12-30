import type { GameModule } from '@/shared/contracts/module';
import { FoundationGameplayModule } from './FoundationGameplayModule';

/**
 * Public surface of the gameplay module (Claude 2: Phases 4-6).
 * Other teams should import ONLY from this file.
 */
export { createGameplay, GAMEPLAY_SAVE_ID, GAMEPLAY_SAVE_VERSION, INTERACT_RANGE, PLAYER_INVENTORY_SLOTS } from './GameplayModule';
export type { ActionResult, GameplayAction, GameplayApi, GameplayOptions, GameplayStats, Interactable } from './GameplayModule';
export type {
  EnvironmentPort, EventBusPort, EventSink, GameplayPorts, PlayerPort, SaveContributor, SaveRegistryPort, Unsubscribe, WorldQueryPort,
} from './contracts/ports';
export type { GameplayEventMap } from './contracts/events';
export { ALL_BIOMES, ERA_ORDER } from './contracts/types';
export type { BiomeId, Bounds2, EraId, ItemStack, StackSpec, StationId, ToolKind, Vec3, WaterKind } from './contracts/types';
export type { WorkOrder } from './settlement/workOrders';
export { EquipmentSystem } from './equipment/equipment';
export type { StatusEffect } from './survival/vitals';
export type { WearSlot } from './inventory/items';
export type { Structure } from './construction/construction';
export type { ResourceNode } from './resources/resourceNodes';
export type { TechDef } from './data/tech';
export type { ExperimentDef } from './data/experiments';
export type { RecipeDef, RecipeProcess } from './data/recipes';
export type { BlueprintDef } from './data/blueprints';
export type { CropDef } from './data/crops';
export type { ItemDef } from './inventory/items';
export { SaveDataError } from './util/errors';
export { validateScienceContent } from './science/science';
export { TECH_DEFS } from './data/tech';
export { RECIPE_DEFS } from './data/recipes';
export { BLUEPRINT_DEFS } from './data/blueprints';
export { ITEM_DEFS } from './data/items';
export { CROP_DEFS } from './data/crops';
export { EXPERIMENT_DEFS } from './data/experiments';
export { RESOURCE_NODE_DEFS } from './data/nodes';

export const gameplayModules: readonly GameModule[] = [new FoundationGameplayModule()];
