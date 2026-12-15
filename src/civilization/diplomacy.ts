import type { TribeEconomy } from './economy';
import { cleanBundle, type Bundle } from './goods';
import type { EventPort, StockpilePort } from './ports';
import { PLAYER_ID, type RelationshipBook } from './relationships';
import type { Rng } from './rng';
import { TRIBE_IDS, LORE_BONDS, tribeNode, type Temperament, type TribeId } from './tribes';

export type DiplomaticStatus = 'unmet' | 'hostile' | 'wary' | 'neutral' | 'friendly' | 'allied';
export interface DiplomacyResult { ok: boolean; reason?: string; needed?: number; bundle?: Bundle }
export interface AidRequest { id: string; tribeId: TribeId; good: string; qty: number; expiresDay: number }

export interface DiplomacySave {
  met: string[]; pacts: string[]; alliances: string[]; rivalries: string[]; embargo: string[];
  status: Record<string, DiplomaticStatus>; aid: AidRequest[]; nextAid: number;
  allyAidDay: Record<string, number>; giftsToday: Record<string, number>; day: number;
}

export interface DiplomacyDeps {
  book: RelationshipBook;
  economy: TribeEconomy;
  events: EventPort;
  rng: Rng;
  stockpile: StockpilePort;
  /** Mean villager trust in the player, 0..100 (Phase 7 community trust). */
  reputation: () => number;
}

const INITIAL_AFFINITY: Record<Temperament, number> = { welcoming: 10, mercantile: 5, proud: -5, wary: -10, martial: -15 };
const PACT_THRESHOLD: Record<Temperament, number> = { welcoming: 0, mercantile: 5, proud: 20, wary: 25, martial: 30 };
export const HOSTILE_AT = -30;
const pair = (a: string, b: string) => (a < b ? `${a}|${b}` : `${b}|${a}`);

export function temperamentDrift(a: Temperament, b: Temperament): number {
  if (a === 'martial' && b === 'martial') return -0.15;
  if ((a === 'martial' && b === 'proud') || (a === 'proud' && b === 'martial')) return -0.12;
  if (a === 'proud' && b === 'proud') return -0.1;
  if (a === 'mercantile' && b === 'mercantile') return 0.1;
  if (a === 'welcoming' || b === 'welcoming') return 0.06;
  if (a === 'wary' || b === 'wary') return -0.03;
  if (a === 'mercantile' || b === 'mercantile') return 0.03;
  return 0;
}

export class DiplomacySystem {
  private met = new Set<TribeId>();
  private pacts = new Set<TribeId>();
  private alliances = new Set<string>();
  private rivalries = new Set<string>();
  private embargo = new Set<TribeId>();
  private status = new Map<TribeId, DiplomaticStatus>();
  private aid = new Map<string, AidRequest>();
  private nextAid = 1;
  private allyAidDay = new Map<TribeId, number>();
  private giftsToday = new Map<TribeId, number>();
  private day = 0;

  constructor(private readonly d: DiplomacyDeps, seedLore = true) {
    if (seedLore) for (const [a, b, v] of LORE_BONDS) d.book.adjust(tribeNode(a), tribeNode(b), v, 0);
  }

  // ---- queries -------------------------------------------------------
  isMet(id: TribeId): boolean { return this.met.has(id); }
  hasPact(id: TribeId): boolean { return this.pacts.has(id); }
  isEmbargoed(id: TribeId): boolean { return this.embargo.has(id); }
  isAlliedWithPlayer(id: TribeId): boolean { return this.alliances.has(pair(PLAYER_ID, id)); }
  areAllied(a: TribeId, b: TribeId): boolean { return this.alliances.has(pair(a, b)); }
  areRivals(a: TribeId, b: TribeId): boolean { return this.rivalries.has(pair(a, b)); }
  bond(id: TribeId) { return this.d.book.get(PLAYER_ID, tribeNode(id)); }
  pactCount(): number { return this.pacts.size; }
  allianceCount(): number { return [...this.alliances].filter((k) => k.includes(PLAYER_ID)).length; }
  metTribes(): TribeId[] { return TRIBE_IDS.filter((t) => this.met.has(t)); }
  aidRequests(): AidRequest[] { return [...this.aid.values()]; }
  tribeAllies(id: TribeId): TribeId[] { return TRIBE_IDS.filter((t) => t !== id && this.areAllied(id, t)); }

  statusOf(id: TribeId): DiplomaticStatus {
    if (!this.met.has(id)) return 'unmet';
    if (this.isAlliedWithPlayer(id)) return 'allied';
    const a = this.bond(id).affinity;
    return a <= HOSTILE_AT ? 'hostile' : a < 0 ? 'wary' : a < 25 ? 'neutral' : 'friendly';
  }

  // ---- actions -------------------------------------------------------
  /** First contact. Idempotent. */
  contact(id: TribeId): boolean {
    if (this.met.has(id)) return false;
    this.met.add(id);
    this.d.book.adjust(PLAYER_ID, tribeNode(id), INITIAL_AFFINITY[this.d.economy.def(id).temperament], 5);
    this.status.set(id, this.statusOf(id));
    this.d.events.emit('diplomacy:contact', { tribeId: id });
    return true;
  }

  /** Adjust the player↔tribe bond and apply the consequences (hostility, broken alliances). */
  adjust(id: TribeId, dAffinity: number, dTrust: number): void {
    this.d.book.adjust(PLAYER_ID, tribeNode(id), dAffinity, dTrust);
    this.refresh(id);
  }

  gift(id: TribeId, bundle: Bundle): DiplomacyResult {
    if (!this.met.has(id)) return { ok: false, reason: 'unmet' };
    const items = cleanBundle(bundle);
    if (Object.keys(items).length === 0) return { ok: false, reason: 'emptyOffer' };
    for (const [g, q] of Object.entries(items)) if (this.d.stockpile.count(g) < q) return { ok: false, reason: 'insufficientGoods' };
    const needs = new Map(this.d.economy.needs(id));
    let value = 0;
    for (const [g, q] of Object.entries(items)) value += q * this.d.economy.catalog.value(g) * (needs.has(g) ? 1.5 : 1);
    for (const [g, q] of Object.entries(items)) { this.d.stockpile.remove(g, q); this.d.economy.add(id, g, q); }
    const n = this.giftsToday.get(id) ?? 0;
    this.giftsToday.set(id, n + 1);
    const gain = Math.min(12, value * 0.3) * 0.5 ** n;
    this.adjust(id, gain, gain * 0.4);
    return { ok: true, bundle: items };
  }

  proposeTradePact(id: TribeId): DiplomacyResult {
    if (!this.met.has(id)) return { ok: false, reason: 'unmet' };
    if (this.pacts.has(id)) return { ok: false, reason: 'alreadyAgreed' };
    if (this.embargo.has(id)) return { ok: false, reason: 'embargo' };
    const b = this.bond(id);
    const need = PACT_THRESHOLD[this.d.economy.def(id).temperament];
    const score = b.affinity + b.trust * 0.3 + Math.min(10, this.d.reputation() * 0.1);
    if (score < need) return { ok: false, reason: 'tooLowStanding', needed: Math.ceil(need - score) };
    this.pacts.add(id);
    this.adjust(id, 3, 3);
    this.d.events.emit('diplomacy:pactSigned', { tribeId: id });
    return { ok: true };
  }

  cancelTradePact(id: TribeId): boolean {
    if (!this.pacts.delete(id)) return false;
    this.d.events.emit('diplomacy:pactCancelled', { tribeId: id });
    this.adjust(id, -10, -10);
    return true;
  }

  proposeAlliance(id: TribeId): DiplomacyResult {
    if (!this.met.has(id)) return { ok: false, reason: 'unmet' };
    if (this.isAlliedWithPlayer(id)) return { ok: false, reason: 'alreadyAgreed' };
    if (!this.pacts.has(id)) return { ok: false, reason: 'needsTradePact' };
    for (const t of TRIBE_IDS) if (this.isAlliedWithPlayer(t) && this.areRivals(t, id)) return { ok: false, reason: 'conflictsWithAlly' };
    const b = this.bond(id);
    if (b.affinity < 50) return { ok: false, reason: 'tooLowStanding', needed: Math.ceil(50 - b.affinity) };
    if (b.trust < 40) return { ok: false, reason: 'tooLowTrust', needed: Math.ceil(40 - b.trust) };
    this.alliances.add(pair(PLAYER_ID, id));
    this.d.events.emit('diplomacy:allianceFormed', { a: PLAYER_ID, b: id });
    this.refresh(id);
    return { ok: true };
  }

  breakAlliance(id: TribeId): boolean {
    if (!this.dropPlayerAlliance(id)) return false;
    this.adjust(id, -15, -15);
    return true;
  }

  /** Publicly denounce a tribe: hurts that tribe and annoys its allies. */
  denounce(id: TribeId): boolean {
    if (!this.met.has(id)) return false;
    this.adjust(id, -25, -15);
    for (const ally of this.tribeAllies(id)) if (this.met.has(ally)) this.adjust(ally, -5, 0);
    return true;
  }

  /** Ask an allied tribe for surplus goods (10-day cooldown, ~25 value). */
  requestAllyAid(id: TribeId): DiplomacyResult {
    if (!this.isAlliedWithPlayer(id)) return { ok: false, reason: 'notAllied' };
    if (this.day - (this.allyAidDay.get(id) ?? -99) < 10) return { ok: false, reason: 'cooldown' };
    const bundle: Bundle = {};
    let value = 0;
    const lines = this.d.economy.surplus(id).sort((x, y) => this.d.economy.catalog.value(y[0]) - this.d.economy.catalog.value(x[0]));
    for (const [g, q] of lines) {
      const unit = this.d.economy.catalog.value(g);
      const take = Math.min(q, Math.ceil((25 - value) / unit));
      if (take <= 0) break;
      if (this.d.economy.take(id, g, take)) { bundle[g] = take; value += take * unit; }
    }
    if (Object.keys(bundle).length === 0) return { ok: false, reason: 'nothingToSpare' };
    for (const [g, q] of Object.entries(bundle)) this.d.stockpile.add(g, q);
    this.allyAidDay.set(id, this.day);
    this.adjust(id, -3, 0);
    return { ok: true, bundle };
  }

  /** Create an aid request (used by world events and quests). Returns undefined if the tribe is unmet or already has one. */
  createAidRequest(id: TribeId, good: string, qty: number, days: number): AidRequest | undefined {
    if (!this.met.has(id) || [...this.aid.values()].some((r) => r.tribeId === id)) return undefined;
    const req: AidRequest = { id: `aid_${this.nextAid++}`, tribeId: id, good, qty: Math.max(1, Math.floor(qty)), expiresDay: this.day + Math.max(1, days) };
    this.aid.set(req.id, req);
    this.d.events.emit('diplomacy:aidRequested', { id: req.id, tribeId: id, good, qty: req.qty });
    return req;
  }

  fulfillAid(requestId: string): DiplomacyResult {
    const req = this.aid.get(requestId);
    if (!req) return { ok: false, reason: 'unknownRequest' };
    if (!this.d.stockpile.remove(req.good, req.qty)) return { ok: false, reason: 'insufficientGoods' };
    this.d.economy.add(req.tribeId, req.good, req.qty);
    this.aid.delete(requestId);
    this.adjust(req.tribeId, 12, 10);
    this.d.events.emit('diplomacy:aidFulfilled', { id: requestId, tribeId: req.tribeId });
    return { ok: true };
  }

  /** Called by trade whenever goods change hands. */
  recordTrade(id: TribeId, value: number): void {
    this.adjust(id, Math.min(2, 0.5 + value * 0.02), Math.min(2, 0.5 + value * 0.01));
  }

  // ---- internals -----------------------------------------------------
  private dropPlayerAlliance(id: TribeId): boolean {
    if (!this.alliances.delete(pair(PLAYER_ID, id))) return false;
    this.d.events.emit('diplomacy:allianceBroken', { a: PLAYER_ID, b: id });
    return true;
  }

  private refresh(id: TribeId): void {
    if (!this.met.has(id)) return;
    const a = this.bond(id).affinity;
    if (a <= HOSTILE_AT) {
      if (this.pacts.delete(id)) this.d.events.emit('diplomacy:pactCancelled', { tribeId: id });
      this.dropPlayerAlliance(id);
      this.embargo.add(id);
    } else if (a >= -10) this.embargo.delete(id);
    if (this.isAlliedWithPlayer(id) && a < 25) this.dropPlayerAlliance(id);
    const now = this.statusOf(id), before = this.status.get(id) ?? 'unmet';
    if (now !== before) {
      this.status.set(id, now);
      this.d.events.emit('diplomacy:statusChanged', { tribeId: id, from: before, to: now });
    }
  }

  /** `ambassadors`: mean player-trust (0..100) of resident villagers who came from each tribe. */
  dailyTick(day: number, ambassadors: ReadonlyMap<string, number> = new Map()): void {
    this.day = day;
    this.giftsToday.clear();
    const { book, economy, rng, events } = this.d;

    for (const id of this.metTribes()) {
      let dA = 0, dT = 0;
      const a = this.bond(id).affinity;
      if (this.isAlliedWithPlayer(id)) { dA += 0.2; dT += 0.1; }
      else if (this.pacts.has(id)) dT += 0.05;
      const amb = ambassadors.get(id);
      if (amb !== undefined) { dA += (amb / 100) * 0.3; dT += (amb / 100) * 0.1; }
      if (a < 0) dA += 0.05; else if (a > 20 && !this.isAlliedWithPlayer(id)) dA -= 0.03;
      if (a > -25) for (const t of TRIBE_IDS) if (this.isAlliedWithPlayer(t) && this.areRivals(t, id)) dA -= 0.5;
      if (dA !== 0 || dT !== 0) this.adjust(id, dA, dT);
      else this.refresh(id);
    }

    for (let i = 0; i < TRIBE_IDS.length; i++) {
      for (let j = i + 1; j < TRIBE_IDS.length; j++) {
        const x = TRIBE_IDS[i] as TribeId, y = TRIBE_IDS[j] as TribeId;
        const drift = temperamentDrift(economy.def(x).temperament, economy.def(y).temperament);
        const cur = book.get(tribeNode(x), tribeNode(y));
        book.adjust(tribeNode(x), tribeNode(y), drift - cur.affinity * 0.01, 0);
        const b = book.get(tribeNode(x), tribeNode(y));
        const k = pair(x, y);
        if (!this.rivalries.has(k) && b.affinity <= -35) { this.rivalries.add(k); events.emit('diplomacy:rivalryFormed', { a: x, b: y }); }
        else if (this.rivalries.has(k) && b.affinity >= -5) { this.rivalries.delete(k); events.emit('diplomacy:rivalryEnded', { a: x, b: y }); }
        if (!this.alliances.has(k) && !this.rivalries.has(k) && b.affinity >= 50 && b.trust >= 10 && rng.next() < 0.15) {
          this.alliances.add(k); events.emit('diplomacy:allianceFormed', { a: x, b: y });
        } else if (this.alliances.has(k) && b.affinity < 25) {
          this.alliances.delete(k); events.emit('diplomacy:allianceBroken', { a: x, b: y });
        }
      }
    }

    for (const req of [...this.aid.values()]) {
      if (req.expiresDay <= day) { this.aid.delete(req.id); this.adjust(req.tribeId, -1, -2); }
    }
    for (const id of this.metTribes()) {
      const s = economy.state(id);
      const has = [...this.aid.values()].some((r) => r.tribeId === id);
      if (has || this.statusOf(id) === 'hostile' || (s.famineDays === 0 && economy.available(id, 'food') > s.population)) continue;
      const req: AidRequest = { id: `aid_${this.nextAid++}`, tribeId: id, good: 'food', qty: Math.max(5, Math.ceil(s.population * 0.45 * 3)), expiresDay: day + 5 };
      this.aid.set(req.id, req);
      events.emit('diplomacy:aidRequested', { id: req.id, tribeId: id, good: req.good, qty: req.qty });
    }
  }

  serialize(): DiplomacySave {
    return {
      met: [...this.met].sort(), pacts: [...this.pacts].sort(), alliances: [...this.alliances].sort(), rivalries: [...this.rivalries].sort(),
      embargo: [...this.embargo].sort(), status: Object.fromEntries(this.status), aid: [...this.aid.values()], nextAid: this.nextAid,
      allyAidDay: Object.fromEntries(this.allyAidDay), giftsToday: Object.fromEntries(this.giftsToday), day: this.day,
    };
  }

  deserialize(s: DiplomacySave): void {
    const ids = (a: string[]) => a.filter((x): x is TribeId => (TRIBE_IDS as readonly string[]).includes(x));
    this.met = new Set(ids(s.met)); this.pacts = new Set(ids(s.pacts)); this.embargo = new Set(ids(s.embargo));
    this.alliances = new Set(s.alliances); this.rivalries = new Set(s.rivalries);
    this.status = new Map(Object.entries(s.status) as Array<[TribeId, DiplomaticStatus]>);
    this.aid = new Map(s.aid.map((r) => [r.id, { ...r }]));
    this.nextAid = s.nextAid; this.day = s.day;
    this.allyAidDay = new Map(Object.entries(s.allyAidDay) as Array<[TribeId, number]>);
    this.giftsToday = new Map(Object.entries(s.giftsToday) as Array<[TribeId, number]>);
  }
}
