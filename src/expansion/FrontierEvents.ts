import { createToken } from '@/core/ServiceRegistry';
import type { GameContext, GameModule, FrameInfo } from '@/shared/contracts/module';
import type { Saveable } from '@/shared/contracts/save';
import { Tokens } from '@/shared/tokens';
import { GameplayApiToken } from '@/gameplay/FoundationGameplayModule';
import { CivilizationWorldToken } from '@/civilization/FoundationCivilizationModule';
import type { WorldService } from '@/world/WorldService';

export interface FrontierEventDef {
  id: string;
  title: string;
  description: string;
  minDay: number;
  rewards?: readonly { item: string; count: number }[];
  knowledge?: number;
  damage?: number;
  healing?: number;
  needs?: { hunger?: number; thirst?: number };
}

const event = (id: string, title: string, description: string, minDay: number, rewards: FrontierEventDef['rewards'], knowledge = 0, extra: Pick<FrontierEventDef, 'damage' | 'healing' | 'needs'> = {}): FrontierEventDef => ({ id, title, description, minDay, rewards, knowledge, ...extra });

/** Twenty concrete, state-changing encounters. All rewards use registered gameplay items. */
export const FRONTIER_EVENTS: readonly FrontierEventDef[] = [
  event('lost_supply_crate', 'The Lost Supply Crate', 'A weather-beaten crate lies beside an old trail marker. You salvage useful camp materials.', 1, [{ item: 'wood', count: 8 }, { item: 'rope', count: 2 }], 2),
  event('forager_signal', 'A Forager’s Signal', 'A distant whistle leads you to a basket of edible plants and healing herbs.', 1, [{ item: 'berries', count: 5 }, { item: 'healing_herb', count: 3 }], 3),
  event('river_salvage', 'River Salvage', 'The river has exposed a mineral seam and a bundle of reeds after the water receded.', 2, [{ item: 'copper_ore', count: 3 }, { item: 'reed', count: 5 }], 4),
  event('migratory_herd', 'The Migratory Herd', 'A herd has crossed the plains. You gather dropped fibres and track fresh food.', 3, [{ item: 'plant_fiber', count: 8 }, { item: 'raw_meat', count: 2 }], 2),
  event('herbal_bloom', 'The Medicinal Bloom', 'A rare bloom appears after a warm rain. The plants restore your strength.', 4, [{ item: 'healing_herb', count: 6 }, { item: 'berries', count: 3 }], 5, { healing: 8 }),
  event('cave_in', 'The Shaken Cavern', 'A small cave-in blocks the old path. You escape with useful stone, but take a few scrapes.', 5, [{ item: 'stone', count: 12 }, { item: 'flint', count: 3 }], 3, { damage: 5 }),
  event('storm_debris', 'Stormfall Debris', 'A storm has dropped branches and reeds along the ridge. The settlement can use them.', 6, [{ item: 'wood', count: 10 }, { item: 'reed', count: 6 }], 4),
  event('wandering_smith', 'The Wandering Smith', 'A travelling craftsperson trades notes for ore and leaves a small metal bundle.', 7, [{ item: 'iron_ore', count: 3 }, { item: 'nails', count: 8 }], 7),
  event('seedbank', 'The Hidden Seedbank', 'A sealed clay pot contains hardy seeds preserved by an earlier community.', 8, [{ item: 'millet_seed', count: 8 }, { item: 'tuber_cutting', count: 4 }], 6),
  event('old_signal_tower', 'The Old Signal Tower', 'The tower’s mechanism still moves. Its markings reveal a forgotten engineering principle.', 10, [{ item: 'copper_ingot', count: 2 }, { item: 'gear', count: 1 }], 10),
  event('meteor_fragment', 'The Meteor Fragment', 'A blackened stone rests in a fresh crater. Its unusual grain is worth studying.', 12, [{ item: 'iron_ore', count: 5 }, { item: 'glass', count: 2 }], 12),
  event('wildfire_edge', 'At the Wildfire’s Edge', 'You move through a smoky clearing to recover scattered supplies before the wind shifts.', 14, [{ item: 'charcoal', count: 4 }, { item: 'wood', count: 4 }], 6, { damage: 6 }),
  event('trade_caravan', 'The Far-Road Caravan', 'A small caravan has stopped to rest. A fair exchange brings cloth and preserved food.', 16, [{ item: 'linen_cloth', count: 3 }, { item: 'flatbread', count: 4 }], 8, { needs: { hunger: 8, thirst: 4 } }),
  event('ruin_archive', 'The Ruin Archive', 'A dry chamber contains legible fragments of a surveyor’s notebook.', 18, [{ item: 'paper', count: 5 }, { item: 'ink', count: 2 }], 14),
  event('aurora_radiance', 'The Quiet Aurora', 'Unusual lights reveal the outline of a highland route and sharpen your understanding of optics.', 20, [{ item: 'glass_lens', count: 1 }, { item: 'survey_chart', count: 1 }], 18),
  event('deep_cave_echo', 'Echoes Below', 'A newly opened cavern yields rich ore, but unstable ground makes the return difficult.', 22, [{ item: 'iron_ore', count: 6 }, { item: 'copper_ore', count: 4 }], 12, { damage: 4 }),
  event('harvest_festival', 'The Shared Harvest', 'Neighbours gather to share surplus and trade practical farming knowledge.', 24, [{ item: 'preserved_ration', count: 5 }, { item: 'biofertilizer', count: 2 }], 14, { healing: 6 }),
  event('storm_beacon', 'The Storm Beacon', 'An old beacon can be repaired. You recover signal materials and learn how it was built.', 26, [{ item: 'signal_flare', count: 3 }, { item: 'copper_wire', count: 2 }], 18),
  event('precision_cache', 'The Precision Cache', 'A protected workshop cache contains machine parts packed for a journey that never happened.', 28, [{ item: 'machine_parts', count: 2 }, { item: 'steel_ingot', count: 2 }], 22),
  event('skybridge_blueprint', 'The Skybridge Blueprint', 'An engineer’s weatherproof plan describes a high crossing and a safe way to anchor it.', 30, [{ item: 'rail_component', count: 4 }, { item: 'steam_valve', count: 1 }], 24),
];

export interface FrontierEventRecord {
  day: number;
  id: string;
  title: string;
  description: string;
  rewards: Array<{ item: string; count: number }>;
  knowledge: number;
}

export interface FrontierEventService {
  readonly definitions: readonly FrontierEventDef[];
  log(): readonly FrontierEventRecord[];
  scout(): { ok: boolean; reason?: string; event?: FrontierEventRecord };
}

export const FrontierEventToken = createToken<FrontierEventService>('frontier-events');

/** Saved, seeded event scheduler; new encounters are triggered by world days and by scouting. */
export class FrontierEventModule implements GameModule, Saveable {
  readonly id = 'frontier-events';
  readonly dependsOn = ['gameplay', 'civilization', 'world', 'player', 'save', 'game'] as const;
  readonly saveId = 'frontier-events';
  readonly saveVersion = 1;
  private ctx!: GameContext;
  private entries: FrontierEventRecord[] = [];
  private rngState = 0x6d2b79f5;
  private nextDay = 1;
  private lastManualDay = -1;
  private lastSeenDay = -1;
  private seenIds = new Set<string>();

  init(ctx: GameContext): void {
    this.ctx = ctx;
    const world = ctx.services.get(Tokens.World) as WorldService;
    this.rngState = (world.seed ^ 0x9e3779b9) >>> 0 || 1;
    this.nextDay = Math.max(1, Math.floor(world.clock.day) + 1);
    ctx.services.register(FrontierEventToken, {
      definitions: FRONTIER_EVENTS,
      log: () => this.entries.map((e) => ({ ...e, rewards: e.rewards.map((r) => ({ ...r })) })),
      scout: () => this.scout(),
    });
    ctx.services.get(Tokens.Save).register(this);
  }

  update(_frame: FrameInfo): void {
    if (this.ctx.services.get(Tokens.Game).phase !== 'playing') return;
    const day = Math.floor((this.ctx.services.get(Tokens.World) as WorldService).clock.day);
    if (this.lastSeenDay < 0) this.lastSeenDay = day;
    if (day > this.lastSeenDay) {
      this.lastSeenDay = day;
      if (day >= this.nextDay) {
        this.triggerRandom(day);
        this.nextDay = day + 1 + Math.floor(this.random() * 2);
      }
    }
  }

  private random(): number {
    let x = this.rngState >>> 0;
    x ^= x << 13; x ^= x >>> 17; x ^= x << 5;
    this.rngState = x >>> 0;
    return this.rngState / 0x100000000;
  }

  private triggerRandom(day: number): FrontierEventRecord | undefined {
    let eligible = FRONTIER_EVENTS.filter((e) => e.minDay <= day && !this.seenIds.has(e.id));
    if (!eligible.length) { this.seenIds.clear(); eligible = FRONTIER_EVENTS.filter((e) => e.minDay <= day); }
    if (!eligible.length) return undefined;
    const def = eligible[Math.floor(this.random() * eligible.length)] as FrontierEventDef;
    this.seenIds.add(def.id);
    return this.applyEvent(def, day);
  }

  private applyEvent(def: FrontierEventDef, day: number): FrontierEventRecord {
    const api = this.ctx.services.get(GameplayApiToken);
    const world = this.ctx.services.get(CivilizationWorldToken);
    const rewards: Array<{ item: string; count: number }> = [];
    for (const r of def.rewards ?? []) {
      const leftover = api.inventory.add(r.item, r.count);
      const received = r.count - leftover;
      if (received > 0) rewards.push({ item: r.item, count: received });
      if (leftover > 0) this.ctx.events.emit('ui:toast', { message: `Inventory full: ${leftover} ${r.item} could not be carried.`, kind: 'warning' });
    }
    if (def.knowledge) api.science.grantKnowledge(def.knowledge);
    if (def.damage) api.vitals.damage(def.damage, `frontier:${def.id}`);
    if (def.healing) api.vitals.heal(def.healing);
    if (def.needs) api.vitals.applyConsumable(def.needs);
    const record: FrontierEventRecord = { day, id: def.id, title: def.title, description: def.description, rewards, knowledge: def.knowledge ?? 0 };
    this.entries.unshift(record);
    this.entries = this.entries.slice(0, 24);
    world.story.record('frontier', `Day ${day}: ${def.title}. ${def.description}`);
    world.quests.onEvent('frontier:event', { eventId: def.id, day });
    this.ctx.events.emit('ui:toast', { message: `Frontier event: ${def.title}`, kind: 'success' });
    return record;
  }

  private scout(): { ok: boolean; reason?: string; event?: FrontierEventRecord } {
    if (this.ctx.services.get(Tokens.Game).phase !== 'playing') return { ok: false, reason: 'Start or resume a world before scouting.' };
    const api = this.ctx.services.get(GameplayApiToken);
    const day = Math.floor((this.ctx.services.get(Tokens.World) as WorldService).clock.day);
    if (this.lastManualDay === day) return { ok: false, reason: 'You can lead one scouting expedition per world day.' };
    if (!FRONTIER_EVENTS.some((event) => event.minDay <= day)) return { ok: false, reason: 'The frontier has not revealed a lead yet. Let the first world day pass before scouting.' };
    if (!api.vitals.spendStamina(12)) return { ok: false, reason: 'You need at least 12 stamina to scout.' };
    this.lastManualDay = day;
    const record = this.triggerRandom(day);
    if (record) this.nextDay = Math.max(this.nextDay, day + 1);
    return record ? { ok: true, event: record } : { ok: false, reason: 'No event can be found yet.' };
  }

  log(): readonly FrontierEventRecord[] { return this.entries; }
  serialize(): unknown { return { entries: this.entries, rngState: this.rngState, nextDay: this.nextDay, lastManualDay: this.lastManualDay, lastSeenDay: this.lastSeenDay, seenIds: [...this.seenIds] }; }
  deserialize(data: unknown): void {
    const d = (data ?? {}) as Record<string, unknown>;
    this.entries = Array.isArray(d.entries) ? d.entries.slice(0, 24) as FrontierEventRecord[] : [];
    this.rngState = typeof d.rngState === 'number' ? d.rngState >>> 0 : this.rngState;
    this.nextDay = typeof d.nextDay === 'number' ? Math.max(1, Math.floor(d.nextDay)) : 1;
    this.lastManualDay = typeof d.lastManualDay === 'number' ? Math.floor(d.lastManualDay) : -1;
    this.lastSeenDay = typeof d.lastSeenDay === 'number' ? Math.floor(d.lastSeenDay) : -1;
    this.seenIds = new Set(Array.isArray(d.seenIds) ? d.seenIds.filter((x): x is string => typeof x === 'string' && FRONTIER_EVENTS.some((e) => e.id === x)) : []);
  }
  dispose(): void { this.ctx.services.unregister(FrontierEventToken); }
  reset(): void {
    this.entries = [];
    const world = this.ctx.services.get(Tokens.World) as WorldService;
    this.rngState = (world.seed ^ 0x9e3779b9) >>> 0 || 1;
    this.nextDay = Math.max(1, Math.floor(world.clock.day) + 1);
    this.lastManualDay = -1;
    this.lastSeenDay = Math.floor(world.clock.day);
    this.seenIds.clear();
  }
}
