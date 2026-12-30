import { REGION_DEFS } from './regions';
import type { DiplomacySystem } from './diplomacy';
import type { TribeEconomy } from './economy';
import type { Bundle } from './goods';
import { adjustNeed } from './needs';
import type { EventPort, StockpilePort } from './ports';
import { REGION_IDS, type RegionPort } from './regions';
import { Rng } from './rng';
import type { Season } from './seasons';
import type { StorySystem } from './story';
import type { TradeSystem } from './trade';
import { TRIBE_DEFS, TRIBE_IDS, type RegionId, type TribeId } from './tribes';
import type { VillagerManager } from './villagers';
import type { WildlifeSystem } from './wildlife';

export type WorldEventKind = 'drought' | 'flood' | 'wildfire' | 'storm' | 'disease' | 'migration' | 'discovery' | 'tribal_emergency' | 'famine' | 'recovery' | 'phenomenon' | 'festival';
export interface WorldEvent {
  id: string; kind: WorldEventKind; name: string; region: RegionId | null; tribeId: TribeId | null;
  severity: number; startDay: number; endDay: number; data: Record<string, number | string | boolean>;
}
export interface Discovery { id: string; kind: string; region: RegionId; position: { x: number; z: number }; goods: Bundle; expiresDay: number }
export interface Environment {
  season: Season; year: number; weather: 'clear' | 'storm' | 'smoke' | 'flood' | 'drought'; farmYield: number; gatherYield: number; travelDanger: number;
  activeEvents: Array<{ id: string; kind: WorldEventKind; name: string; region: RegionId | null; tribeId: TribeId | null; severity: number; endDay: number }>;
}
export interface WorldEventsSave {
  /** Region layout the discovery positions belong to; absent in older saves. */
  layout?: number;
  nextId: number; active: WorldEvent[]; cooldowns: Record<string, number>; discoveries: Discovery[]; milestones: string[];
  lastTrades: number; rngState: number; phenomena: Record<string, number>;
}

export interface EventsEnv {
  economy: TribeEconomy; wildlife: WildlifeSystem; trade: TradeSystem; diplomacy: DiplomacySystem; villagers: VillagerManager;
  stockpile: StockpilePort; story: StorySystem; events: EventPort; regions: RegionPort;
  settlementRegion: RegionId; year: (day: number) => number;
}
export interface StartOptions { region?: RegionId; tribeId?: TribeId; severity?: number; durationDays?: number }

const DEFAULT_DURATION: Record<WorldEventKind, (s: number) => number> = {
  drought: (s) => 8 + 4 * s, flood: (s) => 2 + s, wildfire: (s) => 2 + s, storm: (s) => (s >= 3 ? 2 : 1), disease: (s) => 6 + 3 * s,
  migration: () => 5, discovery: () => 15, tribal_emergency: () => 6, famine: () => 12, recovery: () => 6, phenomenon: () => 2, festival: () => 3,
};
const BASE: Record<string, { p: number; cd: number; season: Record<Season, number> }> = {
  drought: { p: 0.015, cd: 25, season: { spring: 0.5, summer: 2, autumn: 1, winter: 0.2 } },
  flood: { p: 0.012, cd: 20, season: { spring: 2.5, summer: 0.5, autumn: 1.2, winter: 0.5 } },
  wildfire: { p: 0.01, cd: 20, season: { spring: 0.1, summer: 2.5, autumn: 1.5, winter: 0.05 } },
  storm: { p: 0.03, cd: 8, season: { spring: 1, summer: 0.7, autumn: 2, winter: 2 } },
  disease: { p: 0.012, cd: 25, season: { spring: 1, summer: 1, autumn: 1.3, winter: 1.5 } },
  migration: { p: 0.04, cd: 15, season: { spring: 2, summer: 0.3, autumn: 2, winter: 0.2 } },
  discovery: { p: 0.03, cd: 12, season: { spring: 1, summer: 1, autumn: 1, winter: 0.5 } },
  tribal_emergency: { p: 0.02, cd: 20, season: { spring: 1, summer: 1, autumn: 1, winter: 1.5 } },
  phenomenon: { p: 0.012, cd: 30, season: { spring: 0.3, summer: 1.5, autumn: 1.5, winter: 0.3 } },
};
const REGION_WEIGHTS: Partial<Record<WorldEventKind, Partial<Record<RegionId, number>>>> = {
  drought: { verdant_expanse: 1, ironback_highlands: 1, silverflow_basin: 1, sunken_plains: 2, mistveil_wetlands: 0.5, forgotten_reach: 1 },
  flood: { silverflow_basin: 3, endless_coast: 2, mistveil_wetlands: 2, sunken_plains: 1 },
  wildfire: { verdant_expanse: 2, sunken_plains: 2, forgotten_reach: 1, ironback_highlands: 1 },
  migration: { sunken_plains: 3, silverflow_basin: 1, verdant_expanse: 1 },
};
const FESTIVALS: Record<Season, string> = { spring: 'Greenwake Festival', summer: 'Highsun Fair', autumn: 'Harvestfire', winter: 'Longnight Vigil' };
const MIGRANTS: Array<[string, RegionId[]]> = [['aurochs', ['sunken_plains', 'silverflow_basin']], ['dusk_deer', ['sunken_plains', 'verdant_expanse', 'silverflow_basin']], ['wild_sheep', ['sunken_plains', 'silverflow_basin']]];
const tribesIn = (r: RegionId | null): TribeId[] => (r ? TRIBE_DEFS.filter((t) => t.region === r).map((t) => t.id) : []);

export class WorldEventSystem {
  private active = new Map<string, WorldEvent>();
  private cooldowns = new Map<string, number>();
  private discoveries = new Map<string, Discovery>();
  private milestones = new Set<string>();
  private phenomena = new Map<string, number>();
  private nextId = 1; private lastTrades = 0; private day = 0;
  private readonly rng: Rng;
  /** Turn off the random scheduler (tests / scripted scenarios). Reactive events and manual `start()` still work. */
  randomEvents = true;

  constructor(private readonly e: EventsEnv, seed = 1) { this.rng = new Rng((seed ^ 0x27d4eb2f) >>> 0); }

  /** Reseeds future random events for a newly created world. */
  reseed(seed: number): void { this.rng.state = ((seed >>> 0) ^ 0x27d4eb2f) >>> 0; }

  activeEvents(): WorldEvent[] { return [...this.active.values()].map((x) => ({ ...x, data: { ...x.data } })); }
  isActive(kind: WorldEventKind, pred?: (e: WorldEvent) => boolean): boolean { return [...this.active.values()].some((x) => x.kind === kind && (!pred || pred(x))); }
  discoveryList(): Discovery[] { return [...this.discoveries.values()].map((d) => ({ ...d, goods: { ...d.goods } })); }
  milestoneList(): string[] { return [...this.milestones].sort(); }
  get rngState(): number { return this.rng.state; }

  // ---- starting & ending ---------------------------------------------
  start(kind: WorldEventKind, opts: StartOptions = {}): WorldEvent | null {
    const { economy, diplomacy, story, events } = this.e;
    const severity = opts.severity ?? this.rollSeverity();
    let region = opts.region ?? this.pickRegion(kind);
    let tribeId = opts.tribeId ?? null;
    if (kind === 'tribal_emergency') { tribeId ??= this.pickTribe(true); if (!tribeId) return null; }
    if (kind === 'disease' && !opts.region && !tribeId) tribeId = this.pickTribe(false);
    if (kind === 'famine' && !tribeId) return null;
    if (tribeId && (kind === 'tribal_emergency' || kind === 'famine')) region = economy.def(tribeId).region;
    const season = this.seasonOf();
    const name = this.nameOf(kind, season, region);
    const e: WorldEvent = { id: `ev_${this.nextId++}`, kind, name, region: kind === 'disease' && tribeId ? economy.def(tribeId).region : region, tribeId, severity,
      startDay: this.day, endDay: this.day + Math.max(1, opts.durationDays ?? DEFAULT_DURATION[kind](severity)), data: {} };
    if (kind === 'disease' && !tribeId) { e.region = this.e.settlementRegion; e.data.settlement = true; }
    if (['storm', 'festival', 'phenomenon'].includes(kind) && !(kind === 'phenomenon' && e.data.coast)) e.region = kind === 'storm' || kind === 'festival' ? null : region;
    this.active.set(e.id, e);
    this.oneShot(e);
    this.rebuild();
    this.cooldowns.set(kind, this.day);
    events.emit('world:eventStarted', { id: e.id, kind, region: e.region ?? '', tribeId: e.tribeId ?? '', severity });
    if (['drought', 'flood', 'wildfire', 'storm', 'disease'].includes(kind)) events.emit('world:disaster', { id: e.id, kind, region: e.region ?? '' });
    story.record('event', `${e.name} begins${e.region ? ` in ${e.region.replace(/_/g, ' ')}` : ''}.`, this.day);
    void diplomacy;
    return e;
  }

  end(id: string): boolean {
    const e = this.active.get(id);
    if (!e) return false;
    this.active.delete(id);
    this.rebuild();
    this.e.events.emit('world:eventEnded', { id, kind: e.kind });
    this.e.story.record('event', `${e.name} ends.`, this.day);
    if (e.kind === 'drought' || e.kind === 'flood' || e.kind === 'wildfire') this.start('recovery', { ...(e.region ? { region: e.region } : {}), severity: e.severity });
    return true;
  }

  private seasonOf(): Season { return this.currentSeason; }
  private currentSeason: Season = 'spring';

  private rollSeverity(): number { const r = this.rng.next(); return r < 0.5 ? 1 : r < 0.85 ? 2 : 3; }
  private pickRegion(kind: WorldEventKind): RegionId {
    const w = REGION_WEIGHTS[kind];
    const entries = REGION_IDS.map((r) => [r, w ? (w[r] ?? 0) : 1] as const).filter(([, x]) => x > 0);
    let t = this.rng.next() * entries.reduce((s, [, x]) => s + x, 0);
    for (const [r, x] of entries) { t -= x; if (t <= 0) return r; }
    return entries[0]?.[0] ?? 'sunken_plains';
  }
  private pickTribe(metOnly: boolean): TribeId | null {
    const pool = TRIBE_IDS.filter((t) => !metOnly || this.e.diplomacy.isMet(t));
    return pool.length ? this.rng.pick(pool) : null;
  }
  private nameOf(kind: WorldEventKind, season: Season, region: RegionId | null): string {
    switch (kind) {
      case 'festival': return FESTIVALS[season];
      case 'phenomenon': return region === 'endless_coast' ? 'Glass Tide' : 'Emberfall';
      case 'storm': return 'Great Storm';
      case 'disease': return 'Fever Outbreak';
      case 'migration': return 'Great Migration';
      case 'tribal_emergency': return 'Tribal Emergency';
      default: return kind.charAt(0).toUpperCase() + kind.slice(1).replace('_', ' ');
    }
  }

  // ---- one-shot effects ----------------------------------------------
  private settlementHit(e: WorldEvent): boolean { return e.region === this.e.settlementRegion || e.region === null; }

  private oneShot(e: WorldEvent): void {
    const { economy, wildlife, stockpile, story, villagers, diplomacy } = this.e;
    const sev = e.severity;
    const lose = (item: string, frac: number) => { const n = Math.floor(stockpile.count(item) * frac); if (n > 0) stockpile.remove(item, n); return n; };
    const shock = () => {
      const fed = stockpile.count('food') >= villagers.population * 2;
      villagers.communityEvent({ social: -6, bonds: { kind: fed ? 'cooperate' : 'argue', pairs: 3 } });
    };
    switch (e.kind) {
      case 'drought': story.revealByEvent('drought'); if (this.settlementHit(e)) { e.data.settlement = true; shock(); } break;
      case 'flood':
        for (const t of tribesIn(e.region)) { const s = economy.state(t); for (const g of ['food', 'clay']) s.stock[g] = (s.stock[g] ?? 0) * (1 - 0.1 * sev); }
        if (e.region === this.e.settlementRegion) { e.data.settlement = true; e.data.lostFood = lose('food', 0.1 * sev); lose('wood', 0.05 * sev); shock(); }
        break;
      case 'wildfire': {
        e.data.animalsLost = e.region ? wildlife.harmRegion(e.region, 0.12 * sev, 'fire') : 0;
        if (e.region) wildlife.setVegetation(e.region, wildlife.regionStateOf(e.region).vegetation * 0.4);
        for (const t of tribesIn(e.region)) { const s = economy.state(t); s.stock.wood = (s.stock.wood ?? 0) * (1 - 0.25 * sev); }
        if (e.region === this.e.settlementRegion) { e.data.settlement = true; lose('wood', 0.2 * sev); shock(); }
        break;
      }
      case 'storm': e.data.settlement = true; shock(); break;
      case 'disease':
        if (e.tribeId) economy.adjustPopulation(e.tribeId, -sev);
        else { e.data.settlement = true; shock(); }
        break;
      case 'migration': {
        const options = MIGRANTS.filter(([sp, rs]) => rs.includes(e.region ?? 'sunken_plains') && wildlife.speciesList().some((s) => s.id === sp));
        const [sp] = options.length ? this.rng.pick(options) : (MIGRANTS[0] as [string, RegionId[]]);
        const n = 8 + 4 * sev;
        wildlife.spawn(sp, e.region ?? 'sunken_plains', n, { source: 'migration' });
        e.data.species = sp; e.data.count = n;
        wildlife.onSeason(this.currentSeason);
        break;
      }
      case 'discovery': {
        const region = e.region ?? 'sunken_plains', c = this.e.regions.center(region);
        const kinds: Array<[string, Bundle]> = [['ore_vein', { ore: 6 + 3 * sev, stone: 8 }], ['clay_bed', { clay: 12 + 4 * sev }], ['salt_flat', { salt: 6 + 2 * sev }], ['ancient_cache', { relic: sev, herbs: 4 }]];
        const [kind, goods] = this.rng.pick(kinds);
        const d: Discovery = { id: `disc_${e.id}`, kind, region, position: this.settle(region, { x: c.x + this.rng.range(-90, 90), z: c.z + this.rng.range(-90, 90) }), goods, expiresDay: e.endDay };
        this.discoveries.set(d.id, d); e.data.discovery = d.id;
        this.e.events.emit('world:discovery', { id: d.id, region });
        break;
      }
      case 'tribal_emergency': {
        const t = e.tribeId as TribeId;
        e.data.cause = 'blight';
        diplomacy.createAidRequest(t, 'food', Math.ceil(economy.state(t).population * 0.45 * 3), 6);
        break;
      }
      case 'famine': { const t = e.tribeId as TribeId; diplomacy.createAidRequest(t, 'food', Math.ceil(economy.state(t).population * 0.45 * 3), 5); break; }
      case 'phenomenon':
        if (e.region === 'endless_coast') {
          story.unlockLore('glass_tide_lore');
          if (wildlife.count('glass_eel') < 2) wildlife.spawn('glass_eel', 'mistveil_wetlands', 2, { source: 'phenomenon' });
          story.unlockLore('glass_eel_lore');
        } else {
          story.unlockLore('emberfall_lore');
          if (wildlife.count('silver_stag') < 2) wildlife.spawn('silver_stag', 'sunken_plains', 2, { source: 'phenomenon' });
          story.unlockLore('silver_stag_lore');
          villagers.communityEvent({ social: 10 });
        }
        break;
      case 'festival': villagers.communityEvent({ social: 35, bonds: { kind: 'talk', pairs: 6 } }); break;
      case 'recovery': break;
    }
  }

  // ---- continuous effects (re-derived from the active set; safe to call any time) ------
  rebuild(): void {
    const { economy, wildlife, trade, villagers } = this.e;
    const reg = new Map<RegionId, { growth: number; thirst: number; aq: number; regrow: number }>();
    for (const r of REGION_IDS) reg.set(r, { growth: 1, thirst: 1, aq: 1, regrow: 0 });
    const hazard = new Map<TribeId, number>();
    let speed = 1, work = 1; const decay: Record<string, number> = {};
    economy.removeModifiersWithPrefix('ev:');
    const prod = (e: WorldEvent, tribes: TribeId[], mult: number, good = 'food') => { for (const t of tribes) economy.addModifier({ id: `ev:${e.id}`, tribeId: t, good, kind: 'production', mult }); };
    const haz = (tribes: TribeId[], v: number) => { for (const t of tribes) hazard.set(t, (hazard.get(t) ?? 0) + v); };
    for (const e of this.active.values()) {
      const r = e.region ? reg.get(e.region) : undefined, sev = e.severity;
      switch (e.kind) {
        case 'drought': if (r) { r.growth *= 0.3; r.thirst *= 1.6; } prod(e, tribesIn(e.region), 1 - 0.2 * sev); break;
        case 'flood': if (r) r.growth *= 1.2; haz(tribesIn(e.region), 0.15 * sev); break;
        case 'wildfire': if (r) r.growth *= 0.6; haz(tribesIn(e.region), 0.1 * sev); break;
        case 'storm': haz([...TRIBE_IDS], 0.1 + 0.1 * sev); speed = Math.min(speed, 0.7 - 0.1 * (sev - 1)); work = Math.min(work, 0.7); decay.rest = Math.max(decay.rest ?? 1, 1.4); decay.hunger = Math.max(decay.hunger ?? 1, 1.1); break;
        case 'disease': if (e.tribeId) prod(e, [e.tribeId], 1 - 0.12 * sev); else { work = Math.min(work, 0.85); } break;
        case 'tribal_emergency': if (e.tribeId) prod(e, [e.tribeId], 0.5); break;
        case 'recovery': if (r) r.regrow += 0.03; prod(e, e.tribeId ? [e.tribeId] : tribesIn(e.region), 1.25); break;
        case 'phenomenon': if (e.region === 'endless_coast') { const c = reg.get('endless_coast'); if (c) c.aq *= 1.5; prod(e, tribesIn('endless_coast'), 1.3); } break;
        default: break;
      }
    }
    for (const [id, v] of reg) wildlife.setRegionModifier(id, { growthMod: v.growth, thirstMod: v.thirst, aquaticFood: v.aq, regrowBonus: v.regrow });
    trade.clearHazards(); for (const [t, v] of hazard) trade.setHazard(t, v);
    trade.speedFactor = speed;
    villagers.setEnvironment({ workSpeed: work, needDecay: decay });
  }

  // ---- daily scheduler -----------------------------------------------
  /** Returns events started today (scheduled, reactive, festival). */
  dailyTick(day: number, season: Season, seasonStart: boolean): WorldEvent[] {
    this.day = day; this.currentSeason = season;
    const started: WorldEvent[] = [];
    const add = (e: WorldEvent | null) => { if (e) started.push(e); };
    for (const e of [...this.active.values()].sort((a, b) => (a.id < b.id ? -1 : 1))) if (e.endDay <= day) this.end(e.id);
    for (const [id, d] of this.discoveries) if (d.expiresDay <= day) this.discoveries.delete(id);
    this.dailyEffects();
    this.reactive(add);
    if (seasonStart) add(this.start('festival', { severity: 1 }));
    if (this.randomEvents) this.roll(season, add);
    return started;
  }

  private dailyEffects(): void {
    const { economy, wildlife, villagers, diplomacy, trade } = this.e;
    for (const e of this.active.values()) {
      const sev = e.severity;
      if (e.kind === 'drought' && e.region) wildlife.setVegetation(e.region, wildlife.regionStateOf(e.region).vegetation - 0.02 * sev);
      if (e.kind === 'disease') {
        if (e.tribeId) { if (this.rng.next() < 0.5 * sev) economy.adjustPopulation(e.tribeId, -1); }
        else for (const v of villagers.list()) if (this.rng.next() < 0.4) adjustNeed(v, 'health', -4 * sev);
      }
      if (e.kind === 'festival') {
        for (const t of diplomacy.metTribes()) { const s = diplomacy.statusOf(t); if (s === 'friendly' || s === 'allied') diplomacy.adjust(t, 0.5, 0.2); }
        trade.dailyOffers(this.day);
      }
    }
  }

  private reactive(add: (e: WorldEvent | null) => void): void {
    const { economy, diplomacy, trade } = this.e;
    for (const t of TRIBE_IDS) {
      const s = economy.state(t);
      const famine = [...this.active.values()].find((x) => x.kind === 'famine' && x.tribeId === t);
      if (s.famineDays >= 3 && !famine) add(this.start('famine', { tribeId: t, region: economy.def(t).region }));
      else if (famine && s.famineDays === 0) { this.end(famine.id); add(this.start('recovery', { tribeId: t, region: economy.def(t).region, severity: 1 })); }
      const dis = [...this.active.values()].find((x) => x.kind === 'disease' && x.tribeId === t);
      if (dis && diplomacy.hasPact(t) && trade.completed > this.lastTrades && !this.isActive('disease', (x) => x.data.settlement === true) && this.rng.next() < 0.3 * dis.severity) {
        add(this.start('disease', { region: this.e.settlementRegion, severity: Math.max(1, dis.severity - 1) }));
      }
    }
    this.lastTrades = trade.completed;
  }

  private roll(season: Season, add: (e: WorldEvent | null) => void): void {
    const anyFamine = this.isActive('famine');
    for (const [kind, cfg] of Object.entries(BASE)) {
      const busy = [...this.active.values()].filter((x) => !['festival', 'recovery', 'discovery', 'migration', 'phenomenon'].includes(x.kind)).length;
      if (busy >= 3 && !['discovery', 'migration', 'phenomenon'].includes(kind)) continue;
      if (this.day - (this.cooldowns.get(kind) ?? -999) < cfg.cd) continue;
      let p = cfg.p * cfg.season[season];
      if (kind === 'disease' && anyFamine) p *= 1.5;
      if (kind === 'wildfire' && this.isActive('drought')) p *= 2.5;
      if (this.rng.next() >= p) continue;
      if (kind === 'phenomenon') {
        const key = `${this.e.year(this.day)}`;
        if ((this.phenomena.get(key) ?? 0) >= 2) continue;
        this.phenomena.set(key, (this.phenomena.get(key) ?? 0) + 1);
        add(this.start('phenomenon', { region: season === 'summer' && this.rng.next() < 0.5 ? 'endless_coast' : 'forgotten_reach', severity: 1 }));
      } else add(this.start(kind as WorldEventKind));
    }
  }

  // ---- player-facing actions -------------------------------------------
  claimDiscovery(id: string, sink: (item: string, qty: number) => void): Bundle | null {
    const d = this.discoveries.get(id);
    if (!d) return null;
    for (const [item, qty] of Object.entries(d.goods)) sink(item, qty);
    this.discoveries.delete(id);
    this.e.story.record('discovery', `Claimed a ${d.kind.replace('_', ' ')}.`, this.day);
    return { ...d.goods };
  }

  /** Spend medicine (or herbs, 2 each) on an outbreak: shortens it and, for tribes, steadies standing. */
  treatOutbreak(id: string, doses: number): { ok: boolean; reason?: string; used?: number } {
    const e = this.active.get(id);
    if (!e || e.kind !== 'disease') return { ok: false, reason: 'unknownOutbreak' };
    let used = 0;
    for (let i = 0; i < doses; i++) {
      if (this.e.stockpile.remove('medicine', 1)) used++;
      else if (this.e.stockpile.count('herbs') >= 2 && this.e.stockpile.remove('herbs', 2)) used++;
      else break;
    }
    if (used === 0) return { ok: false, reason: 'insufficientGoods' };
    e.endDay = Math.max(this.day + 1, e.endDay - 2 * used);
    if (e.tribeId) this.e.diplomacy.adjust(e.tribeId, 2 * used, used);
    return { ok: true, used };
  }

  milestone(id: string, text: string): boolean {
    if (this.milestones.has(id)) return false;
    this.milestones.add(id);
    this.e.story.record('milestone', text, this.day);
    this.e.events.emit('world:milestone', { id, text });
    return true;
  }

  // ---- read model for Claude 1 (visuals) and Claude 2 (yields) ----------
  environment(season: Season, year: number, harvest = 1): Environment {
    const act = [...this.active.values()];
    const hit = (e: WorldEvent) => e.region === null || e.region === this.e.settlementRegion;
    let farm = harvest, gather = 1, danger = 0;
    for (const e of act) {
      if (!hit(e) && e.kind !== 'storm') continue;
      if (e.kind === 'drought') { farm *= 1 - 0.2 * e.severity; gather *= 0.9; }
      else if (e.kind === 'flood') farm *= 0.75;
      else if (e.kind === 'wildfire') { farm *= 0.85; gather *= 0.85; }
      else if (e.kind === 'storm') { farm *= 0.9; gather *= 0.8; }
      else if (e.kind === 'recovery') farm *= 1.15;
      else if (e.kind === 'disease' && e.data.settlement) gather *= 0.85;
    }
    for (const t of TRIBE_IDS) danger = Math.max(danger, 1 - this.e.trade.effectiveSafety(t) - 0.02);
    const kinds = new Set(act.map((x) => x.kind));
    const weather = kinds.has('storm') ? 'storm' : kinds.has('wildfire') ? 'smoke' : kinds.has('flood') ? 'flood' : kinds.has('drought') ? 'drought' : 'clear';
    return { season, year, weather, farmYield: +farm.toFixed(3), gatherYield: +gather.toFixed(3), travelDanger: +Math.max(0, danger).toFixed(3),
      activeEvents: act.map((x) => ({ id: x.id, kind: x.kind, name: x.name, region: x.region, tribeId: x.tribeId, severity: x.severity, endDay: x.endDay })) };
  }

  private settle(region: RegionId, p: { x: number; z: number }): { x: number; z: number } {
    return this.e.regions.settle?.(region, p) ?? p;
  }

  /** A discovery saved under the older region layout keeps its bearing from the region centre. */
  private relocated(d: Discovery): { x: number; z: number } {
    const from = REGION_DEFS.find((r) => r.id === d.region)!.center, to = this.e.regions.center(d.region);
    return this.settle(d.region, { x: to.x + d.position.x - from.x, z: to.z + d.position.z - from.z });
  }

  serialize(): WorldEventsSave {
    return {
      layout: this.e.regions.layout,
      nextId: this.nextId, active: this.activeEvents(), cooldowns: Object.fromEntries(this.cooldowns), discoveries: this.discoveryList(),
      milestones: this.milestoneList(), lastTrades: this.lastTrades, rngState: this.rng.state, phenomena: Object.fromEntries(this.phenomena),
    };
  }
  deserialize(s: WorldEventsSave, day: number, season: Season): void {
    this.day = day; this.currentSeason = season;
    this.nextId = s.nextId; this.lastTrades = s.lastTrades; this.rng.state = s.rngState;
    this.active = new Map(s.active.filter((e) => Number.isFinite(e.endDay) && e.kind in DEFAULT_DURATION).map((e) => [e.id, { ...e, data: { ...e.data } }]));
    this.cooldowns = new Map(Object.entries(s.cooldowns));
    const move = this.e.regions.layout !== undefined && s.layout !== this.e.regions.layout;
    this.discoveries = new Map(s.discoveries.map((d) => [d.id, { ...d, position: move ? this.relocated(d) : { ...d.position }, goods: { ...d.goods } }]));
    this.milestones = new Set(s.milestones); this.phenomena = new Map(Object.entries(s.phenomena));
    this.rebuild();
  }
}
