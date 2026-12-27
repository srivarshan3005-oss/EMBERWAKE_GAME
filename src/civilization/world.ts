import { evalCond, type WorldQuery } from './conditions';
import type { CivDeps } from './context';
import { CivilizationSystem, type CivilizationConfig, type CivilizationSave, type CivilizationSnapshot } from './civilization';
import { generateQuests, type GenEnv } from './questgen';
import { QUEST_DEFS } from './questdata';
import { QuestSystem, type Effect, type JournalEntry, type QuestInstance, type QuestSave } from './quests';
import type { CivilizationEvents, EventPort, SaveContributor } from './ports';
import { PLAYER_ID } from './relationships';
import { RegionLayout, type RegionPort } from './regions';
import { Rng } from './rng';
import { SeasonClock, type Season } from './seasons';
import { addXp } from './skills';
import { StorySystem, type EndingDef, type LoreEntry, type HistoryEntry, type StorySave } from './story';
import { SPECIES_BY_ID } from './species';
import { TRIBE_DEFS, TRIBE_IDS, type RegionId, type TribeId } from './tribes';
import type { Vec3 } from './types';
import type { VillagerSave } from './villagers';
import { WildlifeSystem, type EcosystemReport, type LoadReport, type WildlifeConfig, type WildlifeSave } from './wildlife';
import { WorldEventSystem, type Environment, type WorldEventsSave } from './worldevents';

export const WORLD_SAVE_KEY = 'emberwake.world';
export const WORLD_SAVE_VERSION = 1;

export interface WorldConfig extends CivilizationConfig {
  yearLengthDays?: number;
  /** Region the player's settlement sits in (disasters there hit the stockpile). Default sunken_plains. */
  settlementRegion?: RegionId;
  /** Claude 1's region/biome adapter. Default: Voronoi RegionLayout. */
  regions?: RegionPort;
  /** Region lookup for animals when it differs from `regions` (the game passes the walkable world's). */
  wildlifeRegions?: RegionPort;
  wildlife?: Pick<WildlifeConfig, 'stepSeconds' | 'maxAnimals' | 'penCapacity' | 'species' | 'populate'>;
  /** Disable the random world-event scheduler (scripted scenarios). Reactive events still fire. */
  randomEvents?: boolean;
}

export interface WorldSave {
  version: number; lastDay: number; throttle?: number; civilization: CivilizationSave; wildlife: WildlifeSave; events: WorldEventsSave; story: StorySave; quests: QuestSave;
}
export type AnySave = WorldSave | CivilizationSave | VillagerSave;
export type SaveKind = 'world' | 'civilization' | 'villagers' | 'unknown';

export function detectSaveKind(d: unknown): SaveKind {
  if (!d || typeof d !== 'object') return 'unknown';
  const o = d as Record<string, unknown>;
  if (o.civilization && o.wildlife && o.quests && o.story) return 'world';
  if (o.economy && o.diplomacy && o.trade && o.villagers) return 'civilization';
  if (Array.isArray(o.villagers) && Array.isArray(o.bonds)) return 'villagers';
  return 'unknown';
}

/** Forwards every event downstream immediately and to internal listeners breadth-first (no re-entrancy). */
class TeeEventPort implements EventPort {
  readonly listeners: Array<(type: string, payload: Record<string, unknown>) => void> = [];
  private queue: Array<[string, Record<string, unknown>]> = [];
  private pumping = false;
  constructor(private readonly down: EventPort) {}
  emit<K extends keyof CivilizationEvents>(type: K, payload: CivilizationEvents[K]): void {
    this.down.emit(type, payload);
    this.queue.push([type, payload as unknown as Record<string, unknown>]);
    if (this.pumping) return;
    this.pumping = true;
    try { for (let item = this.queue.shift(); item; item = this.queue.shift()) for (const l of this.listeners) l(item[0], item[1]); }
    finally { this.pumping = false; }
  }
}

export interface WorldSnapshot extends CivilizationSnapshot {
  season: Season; year: number; ecosystem: EcosystemReport; environment: Environment; questsActive: number; questsCompleted: number; lore: number; sites: number; ending: string | null;
}

/** Phase 7 + 8 + 9: villagers, tribes, trade, wildlife, world events, quests and story under one roof and one save. */
export class WorldSystem implements SaveContributor<AnySave> {
  readonly key = WORLD_SAVE_KEY;
  readonly version = WORLD_SAVE_VERSION;
  readonly civ: CivilizationSystem;
  readonly regions: RegionPort;
  readonly clock: SeasonClock;
  readonly wildlife: WildlifeSystem;
  readonly story: StorySystem;
  readonly events: WorldEventSystem;
  readonly quests: QuestSystem;
  readonly settlementRegion: RegionId;
  lastLoadReport: { wildlife: LoadReport | null; quests: { loaded: number; dropped: number } | null; migrated: SaveKind | null } = { wildlife: null, quests: null, migrated: null };
  private lastDay = 0;
  private throttle = 0;
  private readonly tee: TeeEventPort;
  private readonly query: WorldQuery;
  private freshBaseline!: WorldSave;

  constructor(private readonly deps: CivDeps, cfg: WorldConfig = {}) {
    const seed = cfg.seed ?? 1;
    this.tee = new TeeEventPort(deps.events);
    this.civ = new CivilizationSystem({ ...deps, events: this.tee }, cfg);
    this.regions = cfg.regions ?? new RegionLayout();
    this.clock = new SeasonClock(cfg.yearLengthDays ?? 40);
    this.settlementRegion = cfg.settlementRegion ?? 'sunken_plains';
    this.query = this.buildQuery();
    this.story = new StorySystem({ regions: this.regions, events: this.tee, day: () => this.civ.day });
    this.wildlife = new WildlifeSystem({
      world: deps.world, regions: cfg.wildlifeRegions ?? this.regions, stockpile: deps.stockpile, events: this.tee,
      penCenter: () => { const g = deps.settlement.gatheringPlace(); return { x: g.x + 14, y: g.y, z: g.z + 14 }; },
      playerPosition: () => deps.player?.position() ?? null,
      tribes: {
        tribesIn: (r) => TRIBE_DEFS.filter((t) => t.region === r).map((t) => t.id),
        addStock: (t, item, qty) => this.civ.economy.add(t, item, qty),
        punish: (t, a, tr) => { if (this.civ.diplomacy.isMet(t)) this.civ.diplomacy.adjust(t, a, tr); },
      },
    }, { seed, dayLengthSeconds: this.civ.dayLength, ...(cfg.wildlife ?? {}) });
    this.civ.villagers.attachWildlife(this.wildlife);
    this.events = new WorldEventSystem({
      economy: this.civ.economy, wildlife: this.wildlife, trade: this.civ.trade, diplomacy: this.civ.diplomacy, villagers: this.civ.villagers,
      stockpile: deps.stockpile, story: this.story, events: this.tee, regions: this.regions, settlementRegion: this.settlementRegion, year: (d) => this.clock.year(d),
    }, seed);
    this.events.randomEvents = cfg.randomEvents ?? true;
    this.quests = new QuestSystem({ query: this.query, apply: (e, i) => this.apply(e, i), events: this.tee, history: (k, t) => this.story.record(k, t) }, QUEST_DEFS, new Rng((seed ^ 0xa5a5a5a5) >>> 0));
    this.tee.listeners.push((t, p) => this.onEvent(t, p));
    this.civ.economy.seasonFactor = (g) => (g === 'food' ? this.clock.harvest(this.clock.seasonOf(this.civ.day)) : 1);
    this.quests.refresh();
    // Keep a pristine baseline so New Journey cannot inherit NPCs, diplomacy, wildlife,
    // events, story flags or quest progress from the previous save slot.
    this.freshBaseline = JSON.parse(JSON.stringify(this.serialize())) as WorldSave;
  }

  // ---- query adapter ---------------------------------------------------
  private buildQuery(): WorldQuery {
    const d = this.deps;
    return {
      day: () => this.civ.day, season: () => this.clock.seasonOf(this.civ.day), population: () => this.civ.villagers.population, tier: () => this.civ.growth.tier,
      pacts: () => this.civ.diplomacy.pactCount(), alliances: () => this.civ.diplomacy.allianceCount(), trust: () => this.civ.villagers.communityTrust(),
      era: () => d.tech?.currentEra() ?? 1, stock: (i) => d.stockpile.count(i),
      standing: (t) => { const b = this.civ.diplomacy.bond(t); return { status: this.civ.diplomacy.statusOf(t), affinity: b.affinity, trust: b.trust }; },
      hasFlag: (f) => this.story.hasFlag(f), questDone: (id) => this.quests.isDone(id), hasLore: (id) => this.story.hasLore(id),
      animals: (sp, r) => this.wildlife.count(sp, r as RegionId | undefined), domesticated: () => this.wildlife.domesticatedCount(), biodiversity: () => this.wildlife.ecosystem().biodiversity,
      sitesFound: () => this.story.sitesFound(), siteFound: (id) => this.story.siteFound(id), regionsVisited: () => this.story.regionsVisited(), fragments: () => this.story.fragments(),
      hostile: () => TRIBE_IDS.filter((t) => this.civ.diplomacy.statusOf(t) === 'hostile').length, routeSafety: (t) => this.civ.trade.effectiveSafety(t),
      bond: (sid) => { const v = this.civ.villagers.list().find((x) => x.storyId === sid); return v ? this.civ.villagers.relationships.get(PLAYER_ID, v.id).trust : 0; },
      playerPosition: () => { const p = d.player?.position(); return p ? { x: p.x, z: p.z } : null; }, sitePosition: (id) => this.story.sitePosition(id),
    };
  }

  // ---- quest effects ---------------------------------------------------
  private apply(e: Effect, inst: QuestInstance): void {
    const { deps, civ } = this;
    switch (e.t) {
      case 'item': deps.stockpile.add(e.item, e.qty); this.tee.emit('quest:reward', { id: inst.id, item: e.item, qty: e.qty }); break;
      case 'consume': deps.stockpile.remove(e.item, e.qty); break;
      case 'standing': civ.diplomacy.contact(e.tribe); civ.diplomacy.adjust(e.tribe, e.affinity, e.trust); break;
      case 'trust': for (const v of civ.villagers.list()) civ.villagers.relationships.adjust(PLAYER_ID, v.id, 0, e.amount); break;
      case 'flag': this.story.setFlag(e.flag, e.value ?? true); break;
      case 'unlock': this.story.setFlag(`unlocked_${e.quest}`); break;
      case 'lore': this.story.unlockLore(e.id); break;
      case 'site': this.story.discoverSite(e.id); break;
      case 'spawn':
        if (!civ.villagers.list().some((v) => v.storyId === e.storyId)) civ.villagers.spawnVillager({ name: e.name, storyId: e.storyId, position: { ...deps.settlement.gatheringPlace() }, ...(e.traits ? { traits: e.traits } : {}), ...(e.job ? { job: e.job } : {}) });
        break;
      case 'event': this.events.start(e.kind, { ...(e.region ? { region: e.region as RegionId } : {}), ...(e.tribe ? { tribeId: e.tribe } : {}), ...(e.severity ? { severity: e.severity } : {}) }); break;
      case 'routeSafety': civ.trade.setRouteSafety(e.tribe, civ.trade.route(e.tribe).safety + e.delta); break;
      case 'fulfillAid': civ.diplomacy.fulfillAid(e.request); break;
      case 'history': this.story.record('quest', e.text); break;
      case 'ending': this.story.resolveEnding(this.query); break;
      case 'feedVillager': civ.villagers.giftVillager(e.villager, 'food', e.qty); break;
      case 'reconcile': { const b = civ.villagers.relationships.adjust(e.a, e.b, 30, 10); this.tee.emit('relationship:changed', { a: e.a, b: e.b, affinity: b.affinity, trust: b.trust }); break; }
      case 'skillxp': {
        const v = civ.villagers.list().find((x) => x.storyId === e.storyId);
        const live = v ? civ.villagers.get(v.id) : undefined;
        if (live) { const lvl = addXp(live, e.skill, e.xp); if (lvl !== null) this.tee.emit('villager:skillLevelUp', { id: live.id, skill: e.skill, level: lvl }); }
        break;
      }
      case 'reintroduce': if (SPECIES_BY_ID.has(e.species)) this.wildlife.spawn(e.species, e.region as RegionId, e.count, { source: 'reintroduction' }); break;
      case 'bond': {
        const v = civ.villagers.list().find((x) => x.storyId === e.story);
        if (v) { const b = civ.villagers.relationships.adjust(PLAYER_ID, v.id, e.affinity, e.trust); this.tee.emit('relationship:changed', { a: PLAYER_ID, b: v.id, affinity: b.affinity, trust: b.trust }); }
        break;
      }
      case 'treatOutbreak': {
        const target = this.events.activeEvents().filter((x) => x.kind === 'disease').sort((a, b) => Number(b.data.settlement === true) - Number(a.data.settlement === true))[0];
        if (target) this.events.treatOutbreak(target.id, e.doses);
        break;
      }
    }
  }

  // ---- event listener: quests, milestones, history ---------------------------
  private onEvent(type: string, p: Record<string, unknown>): void {
    this.quests.onEvent(type, p);
    const m = (id: string, text: string) => this.events.milestone(id, text);
    switch (type) {
      case 'diplomacy:pactSigned': m('first_pact', 'The first trade pact is signed.'); break;
      case 'diplomacy:allianceFormed': if (p.a === PLAYER_ID) m('first_alliance', 'The first alliance is sworn.'); else this.story.record('diplomacy', `${String(p.a)} and ${String(p.b)} form an alliance.`); break;
      case 'diplomacy:rivalryFormed': this.story.record('diplomacy', `${String(p.a)} and ${String(p.b)} become rivals.`); break;
      case 'settlement:tierChanged': m(`tier_${String(p.to)}`, `The settlement becomes a ${String(p.to)}.`); break;
      case 'wildlife:domesticated': m('first_domestication', 'The first animal is domesticated.'); break;
      case 'tribe:eraAdvanced': this.story.record('tribe', `${String(p.tribeId)} enters era ${String(p.era)}.`); break;
      case 'wildlife:statusChanged': if (p.to === 'endangered' || p.to === 'extinct') this.story.record('wildlife', `The ${String(p.species).replace(/_/g, ' ')} is now ${String(p.to)}.`); break;
      case 'wildlife:sacredKilled': this.story.record('wildlife', `A sacred ${String(p.species).replace(/_/g, ' ')} was killed.`); break;
      default: break;
    }
  }

  // ---- simulation ----------------------------------------------------------
  update(dt: number): void {
    if (dt <= 0) return;
    const before = this.civ.day;
    this.civ.update(dt);
    this.wildlife.update(dt);
    for (let d = before + 1; d <= this.civ.day; d++) this.onDay(d);
    this.throttle += dt;
    if (this.throttle >= 1) { this.throttle = 0; this.explore(); this.quests.evaluate(); }
  }

  advanceDay(): void { this.civ.advanceDay(); this.onDay(this.civ.day); }

  private onDay(day: number): void {
    this.lastDay = day;
    const season = this.clock.seasonOf(day), start = this.clock.isSeasonStart(day);
    if (start) { this.tee.emit('world:seasonStarted', { season, year: this.clock.year(day) }); this.wildlife.onSeason(season); }
    this.wildlife.dailyTick(day, season, this.clock.vegetation(season));
    this.events.dailyTick(day, season, start);
    for (const n of [12, 24, 48]) if (this.civ.villagers.population >= n) this.events.milestone(`population_${n}`, `The settlement reaches ${n} people.`);
    const gen = generateQuests(this.genEnv(), this.quests.rng);
    for (const def of gen) if (this.quests.addGenerated(def)) break;
    this.quests.dailyUpdate();
  }

  /** Player movement: region visits and automatic site discovery. */
  private explore(): void {
    const p = this.deps.player?.position();
    if (!p) return;
    this.story.visitRegion(this.regions.regionAt(p.x, p.z));
    const s = this.story.siteNear(p.x, p.z);
    if (s) this.story.discoverSite(s);
  }

  private genEnv(): GenEnv {
    const { civ } = this;
    return {
      day: civ.day,
      hungryVillager: () => { const v = civ.villagers.list().filter((x) => x.needs.hunger < 25).sort((a, b) => (a.id < b.id ? -1 : 1))[0]; return v ? { id: v.id, name: v.name } : null; },
      feud: () => {
        const names = new Map(civ.villagers.list().map((v) => [v.id, v.name]));
        const worst = civ.villagers.relationships.serialize().filter((b) => b.affinity <= -20 && names.has(b.a) && names.has(b.b)).sort((x, y) => x.affinity - y.affinity)[0];
        return worst ? { a: { id: worst.a, name: names.get(worst.a) as string }, b: { id: worst.b, name: names.get(worst.b) as string } } : null;
      },
      aidRequests: () => civ.diplomacy.aidRequests(),
      endangered: () => this.wildlife.speciesList().filter((s) => this.wildlife.statusOf(s.id) === 'endangered').map((s) => ({ species: s.id, name: s.name, baseline: this.wildlife.baseline(s.id), ...(s.sacredTo ? { sacredTo: s.sacredTo } : {}) })),
      predatorNear: () => {
        const pen = this.deps.settlement.gatheringPlace();
        let best: { species: string; name: string; d: number } | null = null;
        for (const a of this.wildlife.list()) {
          const def = this.wildlife.sp(a.species);
          if (a.domesticated || def.aggression <= 0 || def.prey.length === 0) continue;
          const d = Math.hypot(a.position.x - pen.x, a.position.z - pen.z);
          if (d < 90 && (!best || d < best.d)) best = { species: a.species, name: def.name, d };
        }
        return best ? { species: best.species, name: best.name } : null;
      },
      dangerousRoute: () => TRIBE_IDS.find((t) => civ.diplomacy.hasPact(t) && civ.trade.effectiveSafety(t) < 0.75) ?? null,
      activeEvents: () => this.events.activeEvents(),
      tribeName: (t) => civ.economy.def(t).name,
    };
  }

  /** Inbound signals from other teams: `science:discovered`, `construction:completed`, … */
  signal<K extends keyof CivilizationEvents>(type: K, payload: CivilizationEvents[K]): void { this.tee.emit(type, payload); }

  // ---- player-facing actions --------------------------------------------------
  private sinkToStock = (item: string, qty: number) => this.deps.stockpile.add(item, qty);
  attackAnimal(id: string, damage: number) { return this.wildlife.attack(id, damage, 'player'); }
  lootCarcass(id: string, sink: (item: string, qty: number) => void = this.sinkToStock) { return this.wildlife.lootCarcass(id, sink); }
  tameAnimal(id: string) { return this.wildlife.tame(id); }
  slaughterAnimal(id: string, sink: (item: string, qty: number) => void = this.sinkToStock) { return this.wildlife.slaughter(id, sink); }
  collectProduct(id: string, sink: (item: string, qty: number) => void = this.sinkToStock): boolean {
    const out = this.wildlife.collectProduct(id, null);
    if (out) sink(out.item, out.qty);
    return out !== null;
  }
  excavate(siteId: string, effort: number, sink: (item: string, qty: number) => void = this.sinkToStock) { return this.story.excavate(siteId, effort, sink); }
  claimDiscovery(id: string, sink: (item: string, qty: number) => void = this.sinkToStock) { return this.events.claimDiscovery(id, sink); }
  treatOutbreak(id: string, doses: number) { return this.events.treatOutbreak(id, doses); }
  giftVillager(id: string, item: string, qty = 1): boolean { return this.civ.villagers.giftVillager(id, item, qty); }
  /** Settlement landmarks used by NPC schedules. `watch` sits on the settlement edge for night-watch posts. */
  place(kind: 'hearth' | 'storage' | 'watch'): Vec3 {
    const h = this.deps.settlement.gatheringPlace();
    if (kind === 'storage') return { ...this.deps.settlement.storageLocation() };
    if (kind === 'watch') return { x: h.x + 16, y: h.y, z: h.z - 12 };
    return { ...h };
  }
  /** Nearest walkable ground to `p` (tries a ring of offsets). Used to place companions that fall behind. */
  walkableNear(p: Vec3): Vec3 {
    const w = this.deps.world;
    for (const [dx, dz] of [[0, 0], [2, 2], [-2, 2], [2, -2], [-2, -2], [4, 0], [-4, 0], [0, 4], [0, -4]] as const) {
      const c = { x: p.x + dx, y: w.groundHeightAt(p.x + dx, p.z + dz), z: p.z + dz };
      if (w.isWalkable(c)) return c;
    }
    return { x: p.x, y: w.groundHeightAt(p.x, p.z), z: p.z };
  }
  /** Read-only world view used by narrative systems (dialogue conditions, encounters). */
  get view(): WorldQuery { return this.query; }
  /** Applies a quest-style effect outside a quest (dialogue choices, encounters). `source` tags reward events. */
  applyEffect(e: Effect, source: string): void {
    this.apply(e, { id: source, defId: source, status: 'active', stageId: null, progress: {}, startedDay: null, stageStartDay: null, awaitingChoice: false, choices: [], outcome: null, endedDay: null, availableDay: this.civ.day });
    this.quests.refresh();
    this.quests.evaluate();
  }
  acceptQuest(id: string): boolean { return this.quests.accept(id); }
  abandonQuest(id: string): boolean { return this.quests.abandon(id); }
  chooseQuest(id: string, choice: string) { return this.quests.choose(id, choice); }
  journal(): JournalEntry[] { return this.quests.journal(); }

  // ---- read model --------------------------------------------------------------
  environment(): Environment { const s = this.clock.seasonOf(this.civ.day); return this.events.environment(s, this.clock.year(this.civ.day), this.clock.harvest(s)); }
  ecosystem(): EcosystemReport { return this.wildlife.ecosystem(); }
  chronicle(): HistoryEntry[] { return this.story.history.map((h) => ({ ...h })); }
  codex(): Array<LoreEntry & { day: number }> { return this.story.codex(); }
  ending(): EndingDef | null { return this.story.ending ? this.story.resolveEnding(this.query) : null; }
  siteViews(): Array<{ id: string; name: string; kind: string; region: RegionId; position: Vec3; discovered: boolean }> {
    return this.story.visibleSites().map((s) => { const p = this.story.sitePosition(s.id) as { x: number; z: number }; return { id: s.id, name: s.name, kind: s.kind, region: s.region, position: { x: p.x, y: 0, z: p.z }, discovered: this.story.siteFound(s.id) }; });
  }
  snapshot(): WorldSnapshot {
    const s = this.clock.seasonOf(this.civ.day);
    return {
      ...this.civ.snapshot(), season: s, year: this.clock.year(this.civ.day), ecosystem: this.ecosystem(), environment: this.environment(),
      questsActive: this.quests.list('active').length, questsCompleted: this.quests.completedCount(), lore: this.story.loreCount(), sites: this.story.sitesFound(), ending: this.story.ending?.id ?? null,
    };
  }
  tribeIds(): readonly TribeId[] { return TRIBE_IDS; }

  /**
   * Reseeds every civilization/world random stream after New Journey restores the
   * pristine baseline. Wildlife is regenerated so its initial population belongs
   * to the new world's deterministic seed. A new reset baseline is then captured.
   */
  reseed(seed: number): void {
    this.civ.reseed(seed);
    this.wildlife.reseed(seed);
    this.events.reseed(seed);
    this.quests.reseed(seed);
    this.lastDay = 0;
    this.throttle = 0;
    this.freshBaseline = JSON.parse(JSON.stringify(this.serialize())) as WorldSave;
  }

  // ---- persistence -------------------------------------------------------------
  serialize(): WorldSave {
    return {
      version: WORLD_SAVE_VERSION, lastDay: this.lastDay, throttle: this.throttle, civilization: this.civ.serialize(), wildlife: this.wildlife.serialize(),
      events: this.events.serialize(), story: this.story.serialize(), quests: this.quests.serialize(),
    };
  }

  /** Restores the pristine world-simulation state captured after module initialization. */
  reset(): void {
    const baseline = JSON.parse(JSON.stringify(this.freshBaseline)) as WorldSave;
    this.deserialize(baseline);
  }

  /**
   * Loads a Phase 9 world save, or migrates a Phase 8 civilization save / Phase 7 villager save.
   * Migrated saves keep all villagers, tribes, trade and relationships; new Phase 9 state starts fresh.
   */
  deserialize(data: AnySave): void {
    const kind = detectSaveKind(data);
    this.lastLoadReport = { wildlife: null, quests: null, migrated: null };
    if (kind === 'world') {
      const w = data as WorldSave;
      if (w.version !== WORLD_SAVE_VERSION) throw new Error(`Unsupported world save version ${w.version}`);
      this.civ.deserialize(w.civilization);
      this.lastLoadReport.wildlife = this.wildlife.deserialize(w.wildlife);
      this.story.deserialize(w.story);
      this.events.deserialize(w.events, this.civ.day, this.clock.seasonOf(this.civ.day));
      this.lastLoadReport.quests = this.quests.deserialize(w.quests);
      this.lastDay = w.lastDay; this.throttle = w.throttle ?? 0;
    } else if (kind === 'civilization') {
      this.civ.deserialize(data as CivilizationSave);
      this.lastDay = this.civ.day; this.lastLoadReport.migrated = 'civilization';
      this.story.record('system', 'Save upgraded from the civilization (Phase 8) format.');
    } else if (kind === 'villagers') {
      this.civ.villagers.deserialize(data as VillagerSave);
      this.lastLoadReport.migrated = 'villagers';
      this.story.record('system', 'Save upgraded from the villager (Phase 7) format.');
    } else throw new Error('Unrecognised save data: expected a world, civilization or villager save');
    this.civ.economy.seasonFactor = (g) => (g === 'food' ? this.clock.harvest(this.clock.seasonOf(this.civ.day)) : 1);
    this.quests.refresh();
  }
}

export { evalCond };
