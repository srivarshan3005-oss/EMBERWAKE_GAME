import type { EraId, StationId, Vec3 } from './types';

/** Events EMITTED by the gameplay module. Other teams subscribe; payloads are plain JSON-safe data. */
export interface GameplayEventMap {
  'inventory:changed': { owner: string; itemId: string; delta: number; total: number };
  'item:consumed': { itemId: string };
  'resource:gathered': { nodeId: string; nodeDefId: string; itemId: string; amount: number; position: Vec3 };
  'resource:depleted': { nodeId: string; nodeDefId: string };
  'craft:completed': { recipeId: string; outputs: { itemId: string; count: number }[] };
  'structure:placed': { structureId: string; blueprintId: string; position: Vec3 };
  'structure:workProgress': { structureId: string; workDone: number; requiredWork: number };
  'structure:completed': { structureId: string; blueprintId: string; position: Vec3 };
  'structure:demolished': { structureId: string; blueprintId: string };
  'structure:damaged': { structureId: string; hp: number };
  'structure:repaired': { structureId: string; hp: number; restoredHp: number };
  'structure:upgraded': { structureId: string; fromBlueprintId: string; blueprintId: string };
  'crop:planted': { plotId: string; cropId: string };
  'crop:harvested': { plotId: string; cropId: string; yields: { itemId: string; count: number }[] };
  'crop:withered': { plotId: string; cropId: string };
  'vitals:critical': { stat: 'health' | 'hunger' | 'thirst' | 'temperature' };
  'player:died': { cause: string };
  'player:slept': { structureId: string };
  'item:discarded': { itemId: string; count: number };
  'research:started': { techId: string };
  'research:completed': { techId: string; era: EraId };
  'discovery:made': { discoveryId: string; kind: string; knowledge: number };
  'experiment:completed': { experimentId: string; knowledge: number };
  'era:advanced': { era: EraId };
  'settlement:leveled': { level: number; name: string };
  'station:lit': { structureId: string; station: StationId };
}
