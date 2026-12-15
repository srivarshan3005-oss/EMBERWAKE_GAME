/** Deterministic exploration content: ruins, abandoned cities, research sites, hidden caches, clues, rich resource patches. */
import { Rng } from '@/core/Rng';
import { findSpot, stableHash } from './placement';
import type { PlaceWorld, Spot } from './placement';

export type SiteKind = 'ruin' | 'city' | 'research' | 'cache' | 'clue' | 'resource';
export interface ItemStack { itemId: string; count: number }
export interface SitePiece { dx: number; dz: number; w: number; d: number; h: number; rot: number }
export interface SiteDef {
  id: string;
  kind: SiteKind;
  name: string;
  region: string;
  x: number;
  z: number;
  /** Distance at which the site reveals itself (caches and research need a deliberate search). */
  radius: number;
  knowledge: number;
  items: ItemStack[];
  hint: string;
  /** Clue sites point at another site or a petrified human. */
  pointsTo?: string;
  /** Ruined structure footprint for rendering (ruins, cities, research sites). */
  pieces: SitePiece[];
}
export interface CrateDef { id: string; siteId: string; x: number; z: number; contents: ItemStack[] }
export type CrateState = 'ground' | 'carried' | 'delivered';

const NAME_A = ['Hollow', 'Ashen', 'Silent', 'Mossy', 'Broken', 'Forgotten', 'Stillwater', 'Gilded', 'Weathered', 'Lantern', 'Cinder', 'Pale'];
const NAME_RUIN = ['Colonnade', 'Archway', 'Terrace', 'Gatehouse', 'Cloister', 'Watchstone'];
const NAME_CITY = ['Crossing', 'Hamlet', 'Quarter', 'Market', 'Wharf', 'Commons'];
const NAME_LAB = ['Field Laboratory', 'Observatory', 'Survey Station', 'Apothecary', 'Archive'];
const REGION_LABEL: Record<string, string> = {
  verdant_expanse: 'Verdant Expanse', ironback_highlands: 'Ironback Highlands', silverflow_basin: 'Silverflow Basin', endless_coast: 'Endless Coast',
  sunken_plains: 'Sunken Plains', mistveil_wetlands: 'Mistveil Wetlands', forgotten_reach: 'Forgotten Reach',
};
export const regionLabel = (id: string): string => REGION_LABEL[id] ?? id;

const CACHE_LOOT: ReadonlyArray<ReadonlyArray<ItemStack>> = [
  [{ itemId: 'flint', count: 3 }, { itemId: 'rope', count: 1 }],
  [{ itemId: 'healing_herb', count: 4 }, { itemId: 'plant_fiber', count: 3 }],
  [{ itemId: 'charcoal', count: 4 }, { itemId: 'stone', count: 4 }],
  [{ itemId: 'copper_ore', count: 3 }],
  [{ itemId: 'glass', count: 1 }, { itemId: 'rope', count: 2 }],
  [{ itemId: 'iron_ore', count: 3 }, { itemId: 'charcoal', count: 2 }],
];
const RESOURCE_LOOT: ReadonlyArray<ItemStack> = [
  { itemId: 'copper_ore', count: 5 }, { itemId: 'iron_ore', count: 4 }, { itemId: 'clay', count: 6 }, { itemId: 'healing_herb', count: 6 }, { itemId: 'flint', count: 5 },
];

function pieces(rng: Rng, count: number, spread: number, tall: boolean): SitePiece[] {
  const out: SitePiece[] = [];
  for (let i = 0; i < count; i++) {
    out.push({
      dx: rng.range(-spread, spread), dz: rng.range(-spread, spread),
      w: rng.range(2.2, 5.2), d: rng.range(2, 4.6), h: tall ? rng.range(1.8, 4.2) : rng.range(0.8, 2.2), rot: rng.range(0, Math.PI),
    });
  }
  return out;
}

export interface GeneratedExploration { sites: SiteDef[]; crates: CrateDef[] }

/** Builds the full exploration layout for a seed. Pure and deterministic. */
export function generateExploration(world: PlaceWorld): GeneratedExploration {
  const rng = new Rng(stableHash(`explore:${world.seed}`));
  const sites: SiteDef[] = [];
  const crates: CrateDef[] = [];
  const taken: Spot[] = [{ x: world.spawn.x, z: world.spawn.z }];
  const near: [number, number] = [45, 150];
  const mid: [number, number] = [150, 430];
  const far: [number, number] = [430, 900];

  const add = (kind: SiteKind, band: [number, number], opts: { slope?: number; spacing?: number } = {}): SiteDef | null => {
    const spot = findSpot(rng, world, band[0], band[1], taken, { maxSlope: opts.slope ?? 0.5, spacing: opts.spacing ?? 40 });
    if (!spot) return null;
    taken.push(spot);
    const region = world.getRegionAt(spot.x, spot.z);
    const n = sites.filter((s) => s.kind === kind).length + 1;
    const id = `${kind}_${n}`;
    const label = regionLabel(region);
    let name: string; let radius: number; let knowledge: number; let items: ItemStack[] = []; let hint: string; let p: SitePiece[] = [];
    switch (kind) {
      case 'ruin':
        name = `${rng.pick(NAME_A)} ${rng.pick(NAME_RUIN)}`; radius = 26; knowledge = 3 + Math.floor(band[0] / 120);
        hint = `Weathered stone from before the Stillfall stands in the ${label}.`; p = pieces(rng, rng.int(5, 9), 11, true); break;
      case 'city':
        name = `${rng.pick(NAME_A)} ${rng.pick(NAME_CITY)}`; radius = 48; knowledge = 8 + Math.floor(band[0] / 90);
        items = [{ itemId: rng.pick(['plant_fiber', 'flint', 'charcoal']), count: rng.int(3, 7) }];
        hint = `An abandoned settlement in the ${label}: doors open, tools still on the benches, people frozen where they stood.`; p = pieces(rng, rng.int(9, 14), 24, false); break;
      case 'research':
        name = `${rng.pick(NAME_A)} ${rng.pick(NAME_LAB)}`; radius = 14; knowledge = 10 + Math.floor(band[0] / 60);
        items = [{ itemId: rng.pick(['glass', 'gear', 'herbal_tincture']), count: 1 }];
        hint = `Notes, glassware and half-finished experiments from the old researchers, in the ${label}.`; p = pieces(rng, rng.int(3, 5), 6, false); break;
      case 'cache':
        name = `${rng.pick(NAME_A)} Cache`; radius = 3.2; knowledge = 1; items = rng.pick(CACHE_LOOT).map((s) => ({ ...s }));
        hint = 'Something is half-buried here. Search to uncover it.'; break;
      case 'clue':
        name = `${rng.pick(NAME_A)} Marker`; radius = 8; knowledge = 1; hint = 'Scratched symbols and a trail of boot-prints lead somewhere.'; break;
      default: {
        const loot = rng.pick(RESOURCE_LOOT);
        name = `Rich ${loot.itemId.replace(/_/g, ' ')} patch`; radius = 5; knowledge = 2; items = [{ ...loot }];
        hint = 'An unusually rich natural deposit.';
      }
    }
    const def: SiteDef = { id, kind, name, region, x: spot.x, z: spot.z, radius, knowledge, items, hint, pieces: p };
    sites.push(def);
    if (kind === 'city') {
      const crateCount = rng.int(2, 4);
      for (let i = 0; i < crateCount; i++) {
        const a = rng.range(0, Math.PI * 2); const r = rng.range(5, 16);
        crates.push({
          id: `${id}_crate_${i + 1}`, siteId: id, x: spot.x + Math.cos(a) * r, z: spot.z + Math.sin(a) * r,
          contents: [{ itemId: rng.pick(['plant_fiber', 'flint', 'charcoal', 'stone', 'rope']), count: rng.int(4, 9) }, { itemId: rng.pick(['wood', 'clay', 'healing_herb']), count: rng.int(3, 7) }],
        });
      }
    }
    return def;
  };

  add('research', near, { slope: 0.35 });
  add('clue', near);
  add('ruin', near); add('cache', near); add('cache', near); add('resource', near);
  add('ruin', mid); add('ruin', mid); add('city', mid, { slope: 0.3, spacing: 90 });
  add('research', mid, { slope: 0.35 }); add('research', mid, { slope: 0.35 });
  for (let i = 0; i < 3; i++) add('cache', mid);
  add('resource', mid); add('resource', mid); add('clue', mid); add('clue', mid);
  add('city', far, { slope: 0.3, spacing: 120 }); add('city', far, { slope: 0.3, spacing: 120 });
  add('ruin', far); add('ruin', far); add('research', far, { slope: 0.35 });
  for (let i = 0; i < 3; i++) add('cache', far);
  add('resource', far); add('clue', far); add('clue', far);
  return { sites, crates };
}

export interface ExplorationPorts {
  addItem(itemId: string, count: number): number;
  grantKnowledge(amount: number): void;
  awardDiscovery(id: string, kind: string, knowledge: number): boolean;
  emit(type: string, payload: Record<string, unknown>): void;
}

export interface ExplorationSave {
  seed: number;
  discovered: string[];
  searched: string[];
  revealed: string[];
  crates: Record<string, { state: CrateState; x: number; z: number }>;
  delivered: number;
}

/** Runtime discovery state for exploration content. */
export class ExplorationSystem {
  private readonly byId = new Map<string, SiteDef>();
  private discovered = new Set<string>();
  private searched = new Set<string>();
  private revealed = new Set<string>();
  private crateState = new Map<string, { state: CrateState; x: number; z: number }>();
  deliveredCount = 0;

  constructor(readonly seed: number, readonly sites: readonly SiteDef[], readonly crates: readonly CrateDef[], private readonly ports: ExplorationPorts) {
    for (const s of sites) this.byId.set(s.id, s);
    this.resetCrates();
  }

  private resetCrates(): void {
    this.crateState.clear();
    for (const c of this.crates) this.crateState.set(c.id, { state: 'ground', x: c.x, z: c.z });
  }

  getSite(id: string): SiteDef | undefined { return this.byId.get(id); }
  isDiscovered(id: string): boolean { return this.discovered.has(id); }
  isSearched(id: string): boolean { return this.searched.has(id); }
  /** Revealed ids are clue targets the player has been pointed to but not necessarily visited. */
  isRevealed(id: string): boolean { return this.revealed.has(id) || this.discovered.has(id); }
  get discoveredCount(): number { return this.discovered.size; }
  countByKind(kind: SiteKind): { found: number; total: number } {
    const all = this.sites.filter((s) => s.kind === kind);
    return { found: all.filter((s) => this.discovered.has(s.id)).length, total: all.length };
  }

  /** Reveal an id (site or petrified human) through a clue. */
  reveal(id: string): void { this.revealed.add(id); }

  /** Auto-discovery by proximity. Caches stay hidden until searched at close range. Returns newly discovered sites. */
  update(px: number, pz: number): SiteDef[] {
    const found: SiteDef[] = [];
    for (const s of this.sites) {
      if (this.discovered.has(s.id) || s.kind === 'cache') continue;
      if (Math.hypot(s.x - px, s.z - pz) <= s.radius) found.push(this.markDiscovered(s));
    }
    return found;
  }

  private markDiscovered(s: SiteDef): SiteDef {
    this.discovered.add(s.id);
    this.ports.awardDiscovery(`site:${s.id}`, s.kind, s.knowledge);
    if (s.pointsTo) this.reveal(s.pointsTo);
    this.ports.emit('exploration:siteDiscovered', { id: s.id, kind: s.kind, name: s.name });
    return s;
  }

  /** Nearest undiscovered cache the player is close enough to search. */
  searchableNear(px: number, pz: number): SiteDef | null {
    let best: SiteDef | null = null; let bd = Infinity;
    for (const s of this.sites) {
      if (s.kind !== 'cache' || this.searched.has(s.id)) continue;
      const d = Math.hypot(s.x - px, s.z - pz);
      if (d <= s.radius + 2.4 && d < bd) { best = s; bd = d; }
    }
    return best;
  }

  /** Whether a loot site (cache, research, resource) can still be looted. */
  canLoot(s: SiteDef): boolean { return (s.kind === 'cache' || s.kind === 'research' || s.kind === 'resource') && !this.searched.has(s.id) && (s.kind === 'cache' || this.discovered.has(s.id)); }

  /** Collects a site's rewards once. Returns what was actually received. */
  loot(id: string): { ok: boolean; items: ItemStack[]; knowledge: number; reason?: string } {
    const s = this.byId.get(id);
    if (!s) return { ok: false, items: [], knowledge: 0, reason: 'unknown_site' };
    if (this.searched.has(id)) return { ok: false, items: [], knowledge: 0, reason: 'already_searched' };
    if (!this.canLoot(s)) return { ok: false, items: [], knowledge: 0, reason: 'nothing_here' };
    this.searched.add(id);
    if (!this.discovered.has(id)) this.markDiscovered(s);
    const got: ItemStack[] = [];
    for (const it of s.items) { const n = this.ports.addItem(it.itemId, it.count); if (n > 0) got.push({ itemId: it.itemId, count: n }); }
    this.ports.grantKnowledge(s.knowledge);
    this.ports.emit('exploration:looted', { id, kind: s.kind });
    return { ok: true, items: got, knowledge: s.knowledge };
  }

  // ---- crates (carryable supplies) ----
  crateStates(): Array<{ def: CrateDef; state: CrateState; x: number; z: number }> {
    return this.crates.map((def) => ({ def, ...(this.crateState.get(def.id) ?? { state: 'ground' as CrateState, x: def.x, z: def.z }) }));
  }
  crateState_(id: string): { state: CrateState; x: number; z: number } | undefined { return this.crateState.get(id); }
  pickUp(id: string): boolean {
    const c = this.crateState.get(id);
    if (!c || c.state !== 'ground' || [...this.crateState.values()].some((x) => x.state === 'carried')) return false;
    c.state = 'carried';
    return true;
  }
  carriedCrate(): CrateDef | null {
    for (const def of this.crates) if (this.crateState.get(def.id)?.state === 'carried') return def;
    return null;
  }
  putDown(x: number, z: number): boolean {
    const def = this.carriedCrate();
    const c = def ? this.crateState.get(def.id) : undefined;
    if (!def || !c) return false;
    c.state = 'ground'; c.x = x; c.z = z;
    return true;
  }
  /** Delivers the carried crate: contents go to storage via `deposit`. Returns the contents. */
  deliver(deposit: (itemId: string, count: number) => void): ItemStack[] | null {
    const def = this.carriedCrate();
    const c = def ? this.crateState.get(def.id) : undefined;
    if (!def || !c) return null;
    c.state = 'delivered';
    this.deliveredCount++;
    for (const it of def.contents) deposit(it.itemId, it.count);
    this.ports.emit('exploration:crateDelivered', { id: def.id });
    return def.contents.map((s) => ({ ...s }));
  }

  serialize(): ExplorationSave {
    const crates: ExplorationSave['crates'] = {};
    for (const [id, c] of this.crateState) crates[id] = { ...c, state: c.state === 'carried' ? 'ground' : c.state };
    return { seed: this.seed, discovered: [...this.discovered], searched: [...this.searched], revealed: [...this.revealed], crates, delivered: this.deliveredCount };
  }

  deserialize(data: unknown): void {
    this.reset();
    const d = (data ?? {}) as Partial<ExplorationSave>;
    if (d.seed !== this.seed) return; // layout differs: ignore stale progress
    const list = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []);
    for (const id of list(d.discovered)) if (this.byId.has(id)) this.discovered.add(id);
    for (const id of list(d.searched)) if (this.byId.has(id)) this.searched.add(id);
    for (const id of list(d.revealed)) this.revealed.add(id);
    if (d.crates && typeof d.crates === 'object') {
      for (const [id, c] of Object.entries(d.crates)) {
        const cur = this.crateState.get(id);
        if (!cur || !c) continue;
        if ((c.state === 'ground' || c.state === 'delivered') && Number.isFinite(c.x) && Number.isFinite(c.z)) { cur.state = c.state; cur.x = c.x; cur.z = c.z; }
      }
    }
    this.deliveredCount = typeof d.delivered === 'number' && d.delivered >= 0 ? Math.floor(d.delivered) : 0;
  }

  reset(): void {
    this.discovered.clear(); this.searched.clear(); this.revealed.clear(); this.deliveredCount = 0; this.resetCrates();
  }
}
