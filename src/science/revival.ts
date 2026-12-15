import { Rng } from '@/gameplay/util/rng';
import type { Vec3 } from '@/gameplay/contracts/types';

/**
 * Human revival (the Emberwake "sleepers"). The Ember, Stabilised and Concord rites, their draughts and the
 * emberbloom flower are entirely fictional game content: they are not real medicine and give no real guidance.
 */
export type Specialty = 'physician' | 'engineer' | 'scholar' | 'farmer' | 'artisan' | 'scout';
export const SPECIALTIES: readonly Specialty[] = ['physician', 'engineer', 'scholar', 'farmer', 'artisan', 'scout'];
export type SleeperState = 'dormant' | 'located' | 'recovered' | 'revived';

export interface SleeperSite {
  id: string;
  name: string;
  x: number;
  z: number;
  region: string;
  specialty: Specialty;
  state: SleeperState;
  attempts: number;
  villagerId?: string;
}

export interface RevivalMethod {
  id: string;
  name: string;
  tech: string;
  draught: string;
  baseChance: number;
  seconds: number;
  /** Equipment that must be held (not consumed). */
  equipment?: string;
  /** Sleepers that one bay can wake at once. */
  batch: number;
  /** Minimum clinic quality of the bay. */
  minQuality: number;
  summary: string;
}

export const REVIVAL_METHODS: readonly RevivalMethod[] = [
  { id: 'ember_rite', name: 'Ember Rite', tech: 'restoration_studies', draught: 'ember_draught', baseChance: 0.55, seconds: 120, batch: 1, minQuality: 1, summary: 'The first rite: slow, uncertain, one sleeper at a time.' },
  { id: 'stabilized_rite', name: 'Stabilised Rite', tech: 'restoration_stabilization', draught: 'stabilized_draught', baseChance: 0.75, seconds: 90, equipment: 'restoration_monitor', batch: 1, minQuality: 1, summary: 'Instruments steady the waking body and raise the odds.' },
  { id: 'concord_rite', name: 'Concord Rite', tech: 'restoration_mastery', draught: 'concord_draught', baseChance: 0.88, seconds: 60, equipment: 'restoration_monitor', batch: 3, minQuality: 3, summary: 'A tuned, instrument-controlled rite that can wake three sleepers together in a Revival Hall.' },
];

export const SPECIALTY_INFO: Readonly<Record<Specialty, { title: string; skill: 'medicine' | 'building' | 'crafting' | 'farming' | 'hunting'; job: string; effect: string }>> = {
  physician: { title: 'Physician', skill: 'medicine', job: 'healer', effect: '+2% revival success, +3% healing' },
  engineer: { title: 'Engineer', skill: 'building', job: 'builder', effect: '+3% machine output' },
  scholar: { title: 'Scholar', skill: 'crafting', job: 'craftsman', effect: '+3% research speed, +2% knowledge' },
  farmer: { title: 'Farmer', skill: 'farming', job: 'farmer', effect: 'Works the fields' },
  artisan: { title: 'Artisan', skill: 'crafting', job: 'craftsman', effect: '+3% crafting speed' },
  scout: { title: 'Scout', skill: 'hunting', job: 'hunter', effect: '+1% travel speed' },
};

const NAMES = [
  'Ilvane', 'Corrin', 'Tamsa', 'Odrel', 'Neve', 'Hadrik', 'Sorrel', 'Quillan', 'Marest', 'Teodor', 'Linnet', 'Brask', 'Yseult', 'Dunmar', 'Perrin', 'Kesra', 'Valen',
  'Rosamund', 'Tobran', 'Ameth', 'Fenwick', 'Iselle', 'Gorran', 'Wynne', 'Calder', 'Mirelle', 'Osric', 'Thessaly', 'Rook', 'Ansel', 'Petra', 'Lucan', 'Sibyl', 'Harlan', 'Edda', 'Joren',
];
const SURNAMES = ['Ashdown', 'Marlowe', 'Vance', 'Thorne', 'Greaves', 'Alder', 'Fenn', 'Holloway', 'Quarry', 'Lark', 'Sable', 'Wren'];

export const SITE_COUNT = 18;
export const DETECT_RADIUS = 40;
export const RECOVER_RANGE = 6;

export interface SiteGenPorts { isLand(x: number, z: number): boolean; regionAt(x: number, z: number): string }

/** Deterministic per-seed placement of dormant sleepers across the world. */
export function generateSleeperSites(seed: number, ports: SiteGenPorts, count = SITE_COUNT): SleeperSite[] {
  const rng = new Rng((seed ^ 0x51ee9a7d) >>> 0);
  const sites: SleeperSite[] = [];
  const specs: Specialty[] = [];
  for (let i = 0; i < count; i++) specs.push(SPECIALTIES[i % SPECIALTIES.length] as Specialty);
  for (let i = specs.length - 1; i > 0; i--) { const j = rng.int(0, i); [specs[i], specs[j]] = [specs[j] as Specialty, specs[i] as Specialty]; }
  const names = [...NAMES];
  for (let i = names.length - 1; i > 0; i--) { const j = rng.int(0, i); [names[i], names[j]] = [names[j] as string, names[i] as string]; }
  for (let i = 0; i < count; i++) {
    let placed = false;
    for (let attempt = 0; attempt < 80 && !placed; attempt++) {
      const near = i === 0;
      const ang = rng.next() * Math.PI * 2;
      const dist = near ? 90 + rng.next() * 110 : 160 + rng.next() * 760;
      const x = Math.round(Math.cos(ang) * dist), z = Math.round(Math.sin(ang) * dist);
      if (!ports.isLand(x, z)) continue;
      if (sites.some((s) => Math.hypot(s.x - x, s.z - z) < (attempt > 60 ? 60 : 140))) continue;
      sites.push({
        id: `sleeper_${i + 1}`, name: `${names[i % names.length]} ${SURNAMES[rng.int(0, SURNAMES.length - 1)]}`, x, z,
        region: ports.regionAt(x, z), specialty: specs[i] as Specialty, state: 'dormant', attempts: 0,
      });
      placed = true;
    }
  }
  return sites;
}

export interface ChanceInputs {
  method: RevivalMethod;
  /** Sum of tech/refinement/specialist revival bonuses (0.04 = +4 points). */
  bonus: number;
  clinicQuality: number;
  healerSkill: number;
  attempts: number;
}

/** Success chance of one revival attempt, clamped so neither certainty nor hopelessness exist. */
export function revivalChance(i: ChanceInputs): number {
  const quality = 0.03 * Math.max(0, i.clinicQuality - 1);
  const healer = Math.min(0.08, Math.max(0, i.healerSkill) * 0.01);
  const pity = Math.min(0.24, i.attempts * 0.08);
  return Math.min(0.97, Math.max(0.05, i.method.baseChance + i.bonus + quality + healer + pity));
}

export interface Procedure { bayId: string; methodId: string; siteIds: string[]; remaining: number; chance: number }

export interface BayInfo { id: string; position: Vec3; quality: number; operating: boolean }

export interface RevivalPorts {
  isMethodUnlocked(methodId: string): boolean;
  bays(): BayInfo[];
  itemCount(itemId: string): number;
  consumeItem(itemId: string, n: number): boolean;
  /** Free housing places right now. */
  freeHousing(): number;
  /** Total revival bonus from research, refinements and specialists. */
  bonus(): number;
  healerSkill(): number;
  commStations(): { x: number; z: number; radius: number }[];
  spawn(site: SleeperSite, at: Vec3): string | null;
  /** Whether a revived person is still part of the settlement (their bonuses stop if they are gone). */
  isPresent?(site: SleeperSite): boolean;
  emit?(type: 'revival:located' | 'revival:recovered' | 'revival:succeeded' | 'revival:failed', payload: { siteId: string; name: string; methodId?: string; chance?: number }): void;
}

export type StartResult = { ok: true; chance: number } | { ok: false; reason:
  'unknown_method' | 'method_locked' | 'no_sleepers' | 'sleeper_not_ready' | 'too_many' | 'no_bay' | 'bay_busy' | 'bay_quality' | 'bay_offline' | 'missing_draught' | 'missing_equipment' | 'no_housing' | 'cooldown' };

export class RevivalSystem {
  private sites: SleeperSite[] = [];
  private procedures: Procedure[] = [];
  private cooldowns = new Map<string, number>();
  private seed = 0;
  private resolveCount = 0;

  constructor(private readonly ports: RevivalPorts) {}

  setSites(sites: SleeperSite[], seed: number): void { this.sites = sites; this.seed = seed >>> 0; this.procedures = []; this.cooldowns.clear(); this.resolveCount = 0; }
  getSites(): readonly SleeperSite[] { return this.sites; }
  getSite(id: string): SleeperSite | undefined { return this.sites.find((s) => s.id === id); }
  getProcedures(): readonly Procedure[] { return this.procedures; }
  revivedSites(): SleeperSite[] { return this.sites.filter((s) => s.state === 'revived'); }
  count(state: SleeperState): number { return this.sites.filter((s) => s.state === state).length; }
  unlockedMethods(): RevivalMethod[] { return REVIVAL_METHODS.filter((m) => this.ports.isMethodUnlocked(m.id)); }

  /** Marks dormant sleepers near the player or inside an active communication radius as located. */
  scan(player: Vec3): SleeperSite[] {
    const found: SleeperSite[] = [];
    const comms = this.ports.commStations();
    for (const s of this.sites) {
      if (s.state !== 'dormant') continue;
      const near = Math.hypot(s.x - player.x, s.z - player.z) <= DETECT_RADIUS;
      const viaComm = comms.some((c) => Math.hypot(s.x - c.x, s.z - c.z) <= c.radius);
      if (!near && !viaComm) continue;
      s.state = 'located';
      found.push(s);
      this.ports.emit?.('revival:located', { siteId: s.id, name: s.name });
    }
    return found;
  }

  /** Reveals the nearest still-hidden sleeper within `maxDistance` (used by survey charts). */
  locateNearest(from: Vec3, maxDistance = 700): SleeperSite | null {
    let best: SleeperSite | null = null; let bd = Infinity;
    for (const s of this.sites) {
      if (s.state !== 'dormant') continue;
      const d = Math.hypot(s.x - from.x, s.z - from.z);
      if (d < bd && d <= maxDistance) { bd = d; best = s; }
    }
    if (best) { best.state = 'located'; this.ports.emit?.('revival:located', { siteId: best.id, name: best.name }); }
    return best;
  }

  /** Brings a located sleeper to safety on a restoration litter (the litter is consumed). */
  recover(siteId: string, player: Vec3): { ok: true } | { ok: false; reason: 'unknown_site' | 'not_located' | 'too_far' | 'missing_litter' } {
    const s = this.getSite(siteId);
    if (!s) return { ok: false, reason: 'unknown_site' };
    if (s.state !== 'located') return { ok: false, reason: 'not_located' };
    if (Math.hypot(s.x - player.x, s.z - player.z) > RECOVER_RANGE) return { ok: false, reason: 'too_far' };
    if (!this.ports.consumeItem('restoration_litter', 1)) return { ok: false, reason: 'missing_litter' };
    s.state = 'recovered';
    this.ports.emit?.('revival:recovered', { siteId: s.id, name: s.name });
    return { ok: true };
  }

  start(methodId: string, bayId: string, siteIds: string[]): StartResult {
    const m = REVIVAL_METHODS.find((x) => x.id === methodId);
    if (!m) return { ok: false, reason: 'unknown_method' };
    if (!this.ports.isMethodUnlocked(m.id)) return { ok: false, reason: 'method_locked' };
    if (!siteIds.length) return { ok: false, reason: 'no_sleepers' };
    if (siteIds.length > m.batch) return { ok: false, reason: 'too_many' };
    const group = siteIds.map((id) => this.getSite(id));
    if (group.some((s) => !s || s.state !== 'recovered') || new Set(siteIds).size !== siteIds.length) return { ok: false, reason: 'sleeper_not_ready' };
    if (this.procedures.some((p) => p.siteIds.some((id) => siteIds.includes(id)))) return { ok: false, reason: 'sleeper_not_ready' };
    const bay = this.ports.bays().find((b) => b.id === bayId);
    if (!bay) return { ok: false, reason: 'no_bay' };
    if (this.procedures.some((p) => p.bayId === bayId)) return { ok: false, reason: 'bay_busy' };
    if ((this.cooldowns.get(bayId) ?? 0) > 0) return { ok: false, reason: 'cooldown' };
    if (!bay.operating) return { ok: false, reason: 'bay_offline' };
    if (bay.quality < m.minQuality) return { ok: false, reason: 'bay_quality' };
    if (m.equipment && this.ports.itemCount(m.equipment) < 1) return { ok: false, reason: 'missing_equipment' };
    if (this.ports.itemCount(m.draught) < siteIds.length) return { ok: false, reason: 'missing_draught' };
    const pending = this.procedures.reduce((a, p) => a + p.siteIds.length, 0);
    if (this.ports.freeHousing() < pending + siteIds.length) return { ok: false, reason: 'no_housing' };
    this.ports.consumeItem(m.draught, siteIds.length);
    const attempts = Math.max(...group.map((s) => (s as SleeperSite).attempts));
    const chance = revivalChance({ method: m, bonus: this.ports.bonus(), clinicQuality: bay.quality, healerSkill: this.ports.healerSkill(), attempts });
    this.procedures.push({ bayId, methodId, siteIds: [...siteIds], remaining: m.seconds, chance });
    return { ok: true, chance };
  }

  /** Cancels a running procedure; the draughts are lost, the sleepers stay recovered. */
  abort(bayId: string): boolean {
    const i = this.procedures.findIndex((p) => p.bayId === bayId);
    if (i < 0) return false;
    this.procedures.splice(i, 1);
    return true;
  }

  update(dt: number): void {
    if (dt <= 0) return;
    for (const [k, v] of [...this.cooldowns]) { if (v - dt <= 0) this.cooldowns.delete(k); else this.cooldowns.set(k, v - dt); }
    const bays = new Map(this.ports.bays().map((b) => [b.id, b]));
    for (const p of [...this.procedures]) {
      const bay = bays.get(p.bayId);
      if (!bay) { this.procedures.splice(this.procedures.indexOf(p), 1); continue; } // bay destroyed: sleepers remain recovered
      if (!bay.operating) continue; // paused while unpowered or unlit
      p.remaining -= dt;
      if (p.remaining > 0) continue;
      this.procedures.splice(this.procedures.indexOf(p), 1);
      this.resolve(p, bay);
    }
  }

  private resolve(p: Procedure, bay: BayInfo): void {
    const rng = new Rng((this.seed ^ Math.imul(++this.resolveCount + p.siteIds.join('').length, 0x9e3779b1) ^ hashStr(p.siteIds.join(','))) >>> 0);
    for (const id of p.siteIds) {
      const s = this.getSite(id);
      if (!s) continue;
      if (rng.next() < p.chance) {
        const v = this.ports.spawn(s, bay.position);
        s.state = 'revived';
        if (v) s.villagerId = v;
        this.ports.emit?.('revival:succeeded', { siteId: s.id, name: s.name, methodId: p.methodId, chance: p.chance });
      } else {
        s.attempts++;
        this.cooldowns.set(p.bayId, 20);
        this.ports.emit?.('revival:failed', { siteId: s.id, name: s.name, methodId: p.methodId, chance: p.chance });
      }
    }
  }

  /** Passive bonuses from the people already woken. */
  specialistBonuses(): { kind: 'revivalSuccess' | 'healing' | 'productionSpeed' | 'researchSpeed' | 'knowledgeGain' | 'craftSpeed' | 'travelSpeed'; value: number }[] {
    const out: { kind: 'revivalSuccess' | 'healing' | 'productionSpeed' | 'researchSpeed' | 'knowledgeGain' | 'craftSpeed' | 'travelSpeed'; value: number }[] = [];
    for (const s of this.revivedSites()) {
      if (this.ports.isPresent && !this.ports.isPresent(s)) continue;
      switch (s.specialty) {
        case 'physician': out.push({ kind: 'revivalSuccess', value: 0.02 }, { kind: 'healing', value: 0.03 }); break;
        case 'engineer': out.push({ kind: 'productionSpeed', value: 0.03 }); break;
        case 'scholar': out.push({ kind: 'researchSpeed', value: 0.03 }, { kind: 'knowledgeGain', value: 0.02 }); break;
        case 'artisan': out.push({ kind: 'craftSpeed', value: 0.03 }); break;
        case 'scout': out.push({ kind: 'travelSpeed', value: 0.01 }); break;
        case 'farmer': break;
      }
    }
    return out;
  }

  serialize(): unknown {
    return { seed: this.seed, resolveCount: this.resolveCount, sites: this.sites.map((s) => ({ ...s })), procedures: this.procedures.map((p) => ({ ...p, siteIds: [...p.siteIds] })), cooldowns: [...this.cooldowns.entries()] };
  }

  restore(data: unknown): void {
    if (!data || typeof data !== 'object') return;
    const d = data as Record<string, unknown>;
    const states: SleeperState[] = ['dormant', 'located', 'recovered', 'revived'];
    const sites: SleeperSite[] = [];
    for (const e of Array.isArray(d.sites) ? d.sites : []) {
      if (!e || typeof e !== 'object') continue;
      const s = e as Partial<SleeperSite>;
      if (typeof s.id !== 'string' || typeof s.name !== 'string' || typeof s.x !== 'number' || typeof s.z !== 'number' || !states.includes(s.state as SleeperState) || !SPECIALTIES.includes(s.specialty as Specialty)) continue;
      sites.push({ id: s.id, name: s.name, x: s.x, z: s.z, region: typeof s.region === 'string' ? s.region : 'unknown', specialty: s.specialty as Specialty, state: s.state as SleeperState, attempts: Number.isInteger(s.attempts) ? (s.attempts as number) : 0, ...(typeof s.villagerId === 'string' ? { villagerId: s.villagerId } : {}) });
    }
    this.sites = sites;
    this.seed = typeof d.seed === 'number' ? d.seed >>> 0 : 0;
    this.resolveCount = typeof d.resolveCount === 'number' ? d.resolveCount : 0;
    this.procedures = [];
    for (const e of Array.isArray(d.procedures) ? d.procedures : []) {
      if (!e || typeof e !== 'object') continue;
      const p = e as Partial<Procedure>;
      if (typeof p.bayId !== 'string' || typeof p.methodId !== 'string' || !Array.isArray(p.siteIds) || typeof p.remaining !== 'number' || typeof p.chance !== 'number') continue;
      const ids = p.siteIds.filter((id): id is string => typeof id === 'string' && sites.some((s) => s.id === id && s.state === 'recovered'));
      if (ids.length && REVIVAL_METHODS.some((m) => m.id === p.methodId)) this.procedures.push({ bayId: p.bayId, methodId: p.methodId, siteIds: ids, remaining: p.remaining, chance: p.chance });
    }
    this.cooldowns.clear();
    for (const e of Array.isArray(d.cooldowns) ? d.cooldowns : []) if (Array.isArray(e) && typeof e[0] === 'string' && typeof e[1] === 'number') this.cooldowns.set(e[0], e[1]);
  }
}

function hashStr(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}
