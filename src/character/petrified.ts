/** Petrified humans: deterministic placement, discovery, examination and revival rules. Pure logic. */
import { Rng } from '@/core/Rng';
import { findSpot, stableHash } from './placement';
import type { PlaceWorld, Spot } from './placement';
import { regionLabel } from './exploration';
import type { SiteDef } from './exploration';

export type StoneGrade = 1 | 2 | 3;
export type SurvivorRole = 'forager' | 'builder' | 'healer' | 'smith' | 'scholar' | 'hunter' | 'farmer' | 'navigator';
export type PetrifiedStatus = 'hidden' | 'discovered' | 'examined' | 'revived';

export interface RoleInfo { label: string; job: string; skill: string; line: string; trait: string }
export const ROLES: Readonly<Record<SurvivorRole, RoleInfo>> = {
  forager: { label: 'Forager', job: 'gatherer', skill: 'gathering', trait: 'hardy', line: 'The berries on the south slope are safe. I marked them with red thread.' },
  builder: { label: 'Builder', job: 'builder', skill: 'building', trait: 'diligent', line: 'Give me timber and a straight edge and I will have a roof up before dusk.' },
  healer: { label: 'Healer', job: 'healer', skill: 'medicine', trait: 'sociable', line: 'Keep your wounds clean. Most people die of the second week, not the first blow.' },
  smith: { label: 'Smith', job: 'craftsman', skill: 'crafting', trait: 'gruff', line: 'Good metal is patience. Find me ore and a hot, steady fire.' },
  scholar: { label: 'Scholar', job: 'craftsman', skill: 'crafting', trait: 'curious', line: 'Write everything down. Whatever we learn, the next survivor should not have to relearn.' },
  hunter: { label: 'Hunter', job: 'hunter', skill: 'hunting', trait: 'hardy', line: 'Wildlife has come back stronger than we remember. Respect it and you will eat well.' },
  farmer: { label: 'Farmer', job: 'farmer', skill: 'farming', trait: 'diligent', line: 'Soil forgives a lot. Water it, rest it, and it will feed a village.' },
  navigator: { label: 'Navigator', job: 'merchant', skill: 'trading', trait: 'curious', line: 'Every coast has a story. Find a boat and I will show you where the stars point.' },
};
const ROLE_LIST = Object.keys(ROLES) as SurvivorRole[];

export interface RevivalRequirement { item: string; itemLabel: string; tech: string; techLabel: string }
export const REVIVAL_REQUIREMENTS: Readonly<Record<StoneGrade, RevivalRequirement>> = {
  1: { item: 'thaw_tonic', itemLabel: 'Thaw Tonic', tech: 'revival_science', techLabel: 'Revival Science' },
  2: { item: 'thaw_serum', itemLabel: 'Thaw Serum', tech: 'thaw_refinement', techLabel: 'Thaw Refinement' },
  3: { item: 'thaw_elixir', itemLabel: 'Thaw Elixir', tech: 'deep_revival', techLabel: 'Deep Revival' },
};
export const GRADE_DESCRIPTION: Readonly<Record<StoneGrade, string>> = {
  1: 'Shallow petrification: a thin mineral crust over living tissue.',
  2: 'Deep petrification: the crust has reached the muscle.',
  3: 'Total petrification: stone to the core. Only laboratory-grade preparations will reach it.',
};

const FIRST = ['Ilsa', 'Bram', 'Teodra', 'Marek', 'Ondine', 'Hale', 'Vesper', 'Corin', 'Lysa', 'Dunmore', 'Perrin', 'Aveline', 'Joss', 'Mirren', 'Tobias', 'Sorrel', 'Nadir', 'Elowen', 'Rook', 'Calla', 'Brannoch', 'Isolde', 'Fenwick', 'Odalys', 'Garrick', 'Thessaly', 'Wren', 'Anselm', 'Rhosyn', 'Ulric'];
const LAST = ['Verrow', 'Oakhollow', 'Finch', 'Salt', 'Kestrel', 'Brightwater', 'Marlowe', 'Thornquill', 'Ashdown', 'Reedmoor', 'Harrow', 'Pennywhistle', 'Greywell', 'Lowmere', 'Quillon', 'Stonebridge', 'Dunmarsh', 'Wickham', 'Alderkin', 'Tarn'];

export interface PetrifiedDef {
  id: string;
  name: string;
  role: SurvivorRole;
  grade: StoneGrade;
  x: number;
  z: number;
  /** Facing (radians). */
  yaw: number;
  /** Frozen pose variant 0..5. */
  pose: number;
  location: string;
  siteId?: string;
  story: string;
  region: string;
  appearanceSeed: number;
}

export interface PetrifiedPorts {
  isResearched(techId: string): boolean;
  count(itemId: string): number;
  remove(itemId: string, count: number): boolean;
  /** Creates the living villager and returns its id. */
  spawnVillager(def: PetrifiedDef, x: number, z: number): string;
  addKnowledge(amount: number, id: string): void;
  emit(type: string, payload: Record<string, unknown>): void;
}

const STORIES: Record<SurvivorRole, string[]> = {
  forager: ['Caught reaching for a basket of seed when the Stillfall rolled over the hills.', 'Frozen mid-stride on a gathering trail, one hand still gripping a bundle of reeds.'],
  builder: ['Locked in place with a plumb line in one hand and a half-set stone in the other.', 'Stopped while hauling a beam, shoulders still braced against the weight.'],
  healer: ['Kneeling beside someone who is no longer there, a satchel of herbs open at their side.', 'Reaching out with both hands as if steadying a patient.'],
  smith: ['Arm raised for a blow that never landed, apron scorched at the hem.', 'Holding a pair of tongs toward a forge that went cold generations ago.'],
  scholar: ['Looking up from a notebook, mouth open on a word they will never finish.', 'Bent over a table of measurements, pencil still touching the page.'],
  hunter: ['Crouched with a spear tilted toward something just out of sight.', 'Caught mid-turn, one foot back, scanning the treeline.'],
  farmer: ['Leaning on a hoe in a field that is now wild meadow.', 'Carrying a yoke of water pails, perfectly balanced, perfectly still.'],
  navigator: ['One hand shading their eyes, the other pointing at a horizon only they could see.', 'Clutching a rolled chart against their chest.'],
};

export interface PetrifiedGeneration { defs: PetrifiedDef[] }

/** Places the petrified humans: a few near the start, the rest at ruins, research sites and abandoned cities. */
export function generatePetrified(world: PlaceWorld, sites: readonly SiteDef[]): PetrifiedGeneration {
  const rng = new Rng(stableHash(`petrified:${world.seed}`));
  const defs: PetrifiedDef[] = [];
  const taken: Spot[] = [{ x: world.spawn.x, z: world.spawn.z }];
  const firsts = shuffle(rng, FIRST); const lasts = shuffle(rng, LAST);
  let nameIndex = 0;
  const gradeAt = (x: number, z: number): StoneGrade => {
    const d = Math.hypot(x - world.spawn.x, z - world.spawn.z);
    if (d < 170) return 1;
    if (d < 420) return rng.chance(0.25) ? 1 : 2;
    return rng.chance(0.2) ? 2 : 3;
  };
  const make = (x: number, z: number, location: string, siteId?: string): PetrifiedDef => {
    const role = ROLE_LIST[(defs.length * 3 + rng.int(0, ROLE_LIST.length)) % ROLE_LIST.length] as SurvivorRole;
    const name = `${firsts[nameIndex % firsts.length]} ${lasts[(nameIndex * 7 + 3) % lasts.length]}`;
    nameIndex++;
    const def: PetrifiedDef = {
      id: `stone_${defs.length + 1}`, name, role, grade: gradeAt(x, z), x, z, yaw: rng.range(0, Math.PI * 2), pose: rng.int(0, 6), location,
      ...(siteId ? { siteId } : {}), story: rng.pick(STORIES[role]), region: world.getRegionAt(x, z), appearanceSeed: stableHash(`${world.seed}:${name}`),
    };
    defs.push(def);
    taken.push({ x, z });
    return def;
  };

  // Early-game survivors, close to the landing site, always the shallowest grade.
  for (let i = 0; i < 3; i++) {
    const spot = findSpot(rng, world, 40 + i * 22, 90 + i * 28, taken, { spacing: 24, maxSlope: 0.4 });
    if (spot) { const d = make(spot.x, spot.z, `the ${regionLabel(world.getRegionAt(spot.x, spot.z))}`); (d as { grade: StoneGrade }).grade = 1; }
  }
  for (const site of sites) {
    const count = site.kind === 'city' ? 3 : site.kind === 'research' ? 1 : site.kind === 'ruin' ? 1 : 0;
    for (let i = 0; i < count; i++) {
      const spot = findSpot(rng, world, 4, site.kind === 'city' ? 20 : 11, taken, { centre: { x: site.x, z: site.z }, spacing: 4, maxSlope: 0.6 });
      if (spot) make(spot.x, spot.z, site.name, site.id);
    }
  }
  return { defs };
}

function shuffle<T>(rng: Rng, list: readonly T[]): T[] {
  const a = [...list];
  for (let i = a.length - 1; i > 0; i--) { const j = rng.int(0, i + 1); [a[i], a[j]] = [a[j] as T, a[i] as T]; }
  return a;
}

/** Points each clue site at a petrified human (preferring ones far from the start) so exploring is guided. */
export function linkClues(sites: SiteDef[], defs: readonly PetrifiedDef[], seed: number): void {
  const rng = new Rng(stableHash(`clues:${seed}`));
  const targets = shuffle(rng, defs.filter((d) => d.grade >= 1));
  let i = 0;
  for (const s of sites) {
    if (s.kind !== 'clue') continue;
    const t = targets[i++ % Math.max(1, targets.length)];
    if (t) { s.pointsTo = t.id; }
  }
}

export interface RevivalCheck { ok: boolean; missing: string[] }
export interface PetrifiedSave { seed: number; status: Record<string, PetrifiedStatus>; villagers: Record<string, string> }

/** Gameplay rules for petrified humans. */
export class PetrifiedSystem {
  private readonly byId = new Map<string, PetrifiedDef>();
  private status = new Map<string, PetrifiedStatus>();
  private villagerOf = new Map<string, string>();

  constructor(readonly seed: number, readonly defs: readonly PetrifiedDef[], private readonly ports: PetrifiedPorts) {
    for (const d of defs) { this.byId.set(d.id, d); this.status.set(d.id, 'hidden'); }
  }

  get(id: string): PetrifiedDef | undefined { return this.byId.get(id); }
  statusOf(id: string): PetrifiedStatus { return this.status.get(id) ?? 'hidden'; }
  villagerFor(id: string): string | undefined { return this.villagerOf.get(id); }
  count(status: PetrifiedStatus): number { let n = 0; for (const s of this.status.values()) if (s === status) n++; return n; }
  /** Statues still standing (not yet revived). */
  standing(): PetrifiedDef[] { return this.defs.filter((d) => this.statusOf(d.id) !== 'revived'); }

  discover(id: string): boolean {
    if (this.statusOf(id) !== 'hidden') return false;
    this.status.set(id, 'discovered');
    const d = this.byId.get(id);
    if (d) this.ports.emit('petrified:discovered', { id, name: d.name });
    return true;
  }

  /** Marks hidden statues within view range as discovered. */
  scan(px: number, pz: number, range = 34): PetrifiedDef[] {
    const out: PetrifiedDef[] = [];
    for (const d of this.defs) if (this.statusOf(d.id) === 'hidden' && Math.hypot(d.x - px, d.z - pz) <= range && this.discover(d.id)) out.push(d);
    return out;
  }

  examine(id: string): { ok: boolean; firstTime: boolean } {
    const st = this.statusOf(id);
    const d = this.byId.get(id);
    if (!d || st === 'revived') return { ok: false, firstTime: false };
    if (st === 'examined') return { ok: true, firstTime: false };
    this.status.set(id, 'examined');
    this.ports.addKnowledge(1.5 + d.grade, `petrified:${id}`);
    this.ports.emit('petrified:examined', { id, grade: d.grade });
    return { ok: true, firstTime: true };
  }

  check(id: string): RevivalCheck {
    const d = this.byId.get(id);
    if (!d) return { ok: false, missing: ['unknown survivor'] };
    const req = REVIVAL_REQUIREMENTS[d.grade];
    const missing: string[] = [];
    if (this.statusOf(id) === 'revived') missing.push('already revived');
    if (!this.ports.isResearched(req.tech)) missing.push(`Research: ${req.techLabel}`);
    if (this.ports.count(req.item) < 1) missing.push(`${req.itemLabel} ×1`);
    return { ok: missing.length === 0, missing };
  }

  /** Performs the revival: consumes the thaw agent and creates the living villager. */
  revive(id: string, atX?: number, atZ?: number): { ok: boolean; villagerId?: string; reason?: string } {
    const d = this.byId.get(id);
    if (!d) return { ok: false, reason: 'unknown_survivor' };
    if (this.statusOf(id) !== 'examined') return { ok: false, reason: 'not_examined' };
    const c = this.check(id);
    if (!c.ok) return { ok: false, reason: c.missing.join('; ') };
    const req = REVIVAL_REQUIREMENTS[d.grade];
    if (!this.ports.remove(req.item, 1)) return { ok: false, reason: 'missing_item' };
    const villagerId = this.ports.spawnVillager(d, atX ?? d.x, atZ ?? d.z);
    this.status.set(id, 'revived');
    this.villagerOf.set(id, villagerId);
    if (d.role === 'scholar') this.ports.addKnowledge(8, `scholar:${id}`);
    this.ports.emit('petrified:revived', { id, name: d.name, villagerId, role: d.role });
    return { ok: true, villagerId };
  }

  nearest(px: number, pz: number, range: number): PetrifiedDef | null {
    let best: PetrifiedDef | null = null; let bd = range;
    for (const d of this.defs) {
      if (this.statusOf(d.id) === 'revived') continue;
      const dist = Math.hypot(d.x - px, d.z - pz);
      if (dist <= bd) { best = d; bd = dist; }
    }
    return best;
  }

  serialize(): PetrifiedSave {
    const status: Record<string, PetrifiedStatus> = {};
    for (const [id, s] of this.status) if (s !== 'hidden') status[id] = s;
    return { seed: this.seed, status, villagers: Object.fromEntries(this.villagerOf) };
  }

  deserialize(data: unknown): void {
    this.reset();
    const d = (data ?? {}) as Partial<PetrifiedSave>;
    if (d.seed !== this.seed || !d.status || typeof d.status !== 'object') return;
    for (const [id, s] of Object.entries(d.status)) {
      if (this.byId.has(id) && (s === 'discovered' || s === 'examined' || s === 'revived')) this.status.set(id, s);
    }
    if (d.villagers && typeof d.villagers === 'object') {
      for (const [id, v] of Object.entries(d.villagers)) if (this.byId.has(id) && typeof v === 'string') this.villagerOf.set(id, v);
    }
  }

  reset(): void {
    for (const id of this.byId.keys()) this.status.set(id, 'hidden');
    this.villagerOf.clear();
  }
}
