import type { GameModule } from '@/shared/contracts/module';
import { BattleEnvironmentModule } from './BattleEnvironmentModule';
import { BattleMapModule } from './BattleMapModule';
import { BattleWorldModule } from './BattleWorldModule';

export { BattleWorldToken, type BattleWorldService, type Airdrop, type TeamMarker, type MatchPhase, type MatchResult } from './BattleWorldModule';
export { generateBattleLayout, getBattleWorld } from './layout';
export { SafeZone, ZONE_PHASES } from './zone';
export { ContenderSim } from './contenders';
export { rollLoot } from './loot';
export type { BattleLayout, Site, SiteKind, LootPoint, RoadPath, BridgeSpan } from './types';

/** World, settlements, map, match flow and atmosphere. Compose after the Foundation world/player/UI modules. */
export function createBattleWorldModules(): GameModule[] {
  return [new BattleWorldModule(), new BattleMapModule(), new BattleEnvironmentModule()];
}
