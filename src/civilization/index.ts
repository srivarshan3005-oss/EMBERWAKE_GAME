import type { GameModule } from '@/shared/contracts/module';
import { FoundationCivilizationModule } from './FoundationCivilizationModule';
export { CivilizationWorldToken, SettlementStockpileToken, WorkshopAutomationToken } from './FoundationCivilizationModule';
export { SettlementStockpile, type StockpileEntry, type StockpileSave } from './stockpile';

export * from './types';
export * from './ports';
export type { CivDeps } from './context';
export { VillagerManager, SAVE_KEY, SAVE_VERSION, type VillagerSave } from './villagers';
export { RelationshipBook, PLAYER_ID, compatibility, type Bond, type BondLabel, type InteractionKind } from './relationships';
export { levelFromXp, efficiency, skillLevel, addXp, MAX_SKILL_LEVEL } from './skills';
export { computeDemand, autoAssign } from './jobboard';
export { STOCK_GOALS, CARRY_CAPACITY } from './jobs';
export { Rng } from './rng';
export { WorkshopAutomation, type WorkshopOrder, type WorkshopSave, type WorkshopStation, type WorkshopStationPort } from './workshops';

// ---- Phase 8 ----
export { CivilizationSystem, CIVILIZATION_SAVE_KEY, CIVILIZATION_SAVE_VERSION, type CivilizationConfig, type CivilizationSave, type CivilizationSnapshot, type TribeSummary } from './civilization';
export { DiplomacySystem, temperamentDrift, type DiplomaticStatus, type DiplomacyResult, type AidRequest } from './diplomacy';
export { TradeSystem, type TradeOrder, type Quote, type OrderResult, type VisitorOffer, type CaravanView, type OrderStatus } from './trade';
export { TribeEconomy, type MarketLine, type EconomyEvent } from './economy';
export { SettlementGrowth, DEFAULT_HOUSING, type SettlementTier } from './growth';
export { GoodsCatalog, DEFAULT_GOODS, cleanBundle, type Bundle, type GoodDef } from './goods';
export { TRIBE_IDS, TRIBE_DEFS, tribeNode, type TribeId, type TribeDef, type TribeState, type Temperament, type RegionId } from './tribes';
export { createEventPort, createStockpilePort, createClockPort } from './adapters';

// ---- Phase 9: world, wildlife ----
export { RegionLayout, REGION_DEFS, REGION_IDS, type RegionDef, type RegionPort, type Biome } from './regions';
export { SeasonClock, SEASONS, type Season } from './seasons';
export { SPECIES, SPECIES_BY_ID, totalBaseline, type SpeciesDef, type Diet } from './species';
export { WildlifeSystem, type Animal, type AnimalView, type AnimalState, type Carcass, type EcosystemReport, type WildlifeConfig, type WildlifeDeps, type WildlifeSave, type WildlifeStatus, type WildlifeTribeLink, type LoadReport } from './wildlife';

// ---- Phase 9: events, story, quests, world facade ----
export { WorldEventSystem, type WorldEvent, type WorldEventKind, type Environment, type Discovery, type WorldEventsSave } from './worldevents';
export { StorySystem, LORE, LORE_BY_ID, SITES, ENDINGS, type LoreEntry, type SiteDef, type EndingDef, type HistoryEntry, type StorySave } from './story';
export { evalCond, TIER_ORDER, STATUS_ORDER, type Cond, type WorldQuery } from './conditions';
export { QuestSystem, type QuestDef, type QuestInstance, type QuestStatus, type Effect, type Stage, type Objective, type Choice, type JournalEntry, type QuestSave } from './quests';
export { QUEST_DEFS } from './questdata';
export { generateQuests, type GenEnv } from './questgen';
export { WorldSystem, detectSaveKind, WORLD_SAVE_KEY, WORLD_SAVE_VERSION, type WorldConfig, type WorldSave, type WorldSnapshot, type AnySave, type SaveKind } from './world';

export const civilizationModules: readonly GameModule[] = [new FoundationCivilizationModule()];
