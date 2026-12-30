import type { WildlifeHooks } from './context';
import type { EventPort, StockpilePort } from './ports';
import { REGION_IDS, type RegionPort } from './regions';
import { Rng } from './rng';
import type { Season } from './seasons';
import { skillLevel } from './skills';
import { SPECIES, totalBaseline, type SpeciesDef } from './species';
import type { RegionId, TribeId } from './tribes';
import type { Vec3, Villager } from './types';

export type AnimalState = 'idle' | 'wander' | 'graze' | 'drink' | 'hunt' | 'flee' | 'rest' | 'migrate' | 'penned';
export type WildlifeStatus = 'stable' | 'threatened' | 'endangered' | 'extinct';

export interface Animal {
  id: string; species: string; position: Vec3; heading: number;
  health: number; hunger: number; thirst: number; stamina: number; ageDays: number; sex: 'f' | 'm';
  pregnantDue: number | null; lastBirthDay: number; region: RegionId; herdId: string | null;
  state: AnimalState; target: Vec3 | null; targetId: string | null; migrateTo: RegionId | null;
  tameLevel: number; domesticated: boolean; productProgress: number; productReady: boolean;
  attackCooldown: number; thinkTimer: number; home: Vec3;
}
export interface Carcass { id: string; species: string; position: Vec3; drops: Record<string, number>; expiresDay: number }
interface RegionState { vegetation: number; growthMod: number; thirstMod: number; aquaticFood: number; regrowBonus: number; load: number }

export interface AnimalView { id: string; species: string; position: Vec3; heading: number; state: AnimalState; stage: 'juvenile' | 'adult' | 'elder'; healthFraction: number; domesticated: boolean; scale: number }
export interface EcosystemReport {
  species: Array<{ id: string; population: number; baseline: number; status: WildlifeStatus }>;
  vegetation: Record<string, number>; biodiversity: number; totalAnimals: number; domesticated: number;
}

/** Link to tribes, supplied by the facade (keeps wildlife independent of the tribe module). */
export interface WildlifeTribeLink {
  tribesIn(region: RegionId): TribeId[];
  addStock(tribe: TribeId, item: string, qty: number): void;
  punish(tribe: TribeId, affinity: number, trust: number): void;
}

export interface WildlifeDeps {
  world: { isWalkable(p: Vec3): boolean; groundHeightAt(x: number, z: number): number };
  regions: RegionPort;
  stockpile: StockpilePort;
  events: EventPort;
  penCenter: () => Vec3;
  playerPosition: () => Vec3 | null;
  /** Ground where no animal attacks the player (the start camp). */
  sanctuary?: () => { x: number; z: number; radius: number };
  tribes?: WildlifeTribeLink;
}
export interface WildlifeConfig {
  seed?: number; dayLengthSeconds?: number; stepSeconds?: number; maxAnimals?: number; penCapacity?: number;
  species?: readonly SpeciesDef[]; populate?: boolean;
}
export interface WildlifeSave {
  version: number; day: number; nextId: number; sexToggle?: number; acc: number; rngState: number; animals: Animal[]; carcasses: Carcass[];
  /** Region layout the positions belong to; absent in older saves. */
  layout?: number;
  regions: Record<string, RegionState>; status: Record<string, WildlifeStatus>; stats: { births: number; deaths: number; kills: number; predations: number };
}
export interface LoadReport { loaded: number; dropped: number }

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
// Plain square root: Math.hypot is several times slower and this runs for every animal pair on every step.
const d2 = (a: Vec3, b: Vec3) => Math.sqrt((a.x - b.x) * (a.x - b.x) + (a.z - b.z) * (a.z - b.z));
const CELL = 30;
const cellKey = (x: number, z: number) => (Math.floor(x / CELL) + 5000) * 10007 + (Math.floor(z / CELL) + 5000);
const finite = (...n: number[]) => n.every((x) => Number.isFinite(x));

export class WildlifeSystem implements WildlifeHooks {
  /** Multiplier on how far animals notice the player: crouching lowers it, sprinting raises it. */
  stealth = 1;
  private animals = new Map<string, Animal>();
  private carcasses = new Map<string, Carcass>();
  private regionState = new Map<RegionId, RegionState>();
  private status = new Map<string, WildlifeStatus>();
  private readonly species: Map<string, SpeciesDef>;
  private readonly predatorsOf = new Map<string, Set<string>>();
  private readonly rng: Rng;
  private nextId = 1; private day = 0; private acc = 0; private sexToggle = 0;
  private grid = new Map<number, Animal[]>();
  private herds = new Map<string, { x: number; z: number; n: number }>();
  readonly stats = { births: 0, deaths: 0, kills: 0, predations: 0 };
  readonly dayLength: number; readonly step: number; readonly maxAnimals: number; readonly penCapacity: number;
  private readonly populateOnReset: boolean;

  constructor(private readonly d: WildlifeDeps, cfg: WildlifeConfig = {}) {
    this.species = new Map((cfg.species ?? SPECIES).map((s) => [s.id, s]));
    this.dayLength = cfg.dayLengthSeconds ?? 600; this.step = cfg.stepSeconds ?? 1;
    this.maxAnimals = cfg.maxAnimals ?? 400; this.penCapacity = cfg.penCapacity ?? 12;
    this.rng = new Rng(((cfg.seed ?? 1) ^ 0x5bd1e995) >>> 0);
    for (const s of this.species.values()) for (const p of s.prey) {
      const set = this.predatorsOf.get(p) ?? new Set<string>(); set.add(s.id); this.predatorsOf.set(p, set);
    }
    for (const r of REGION_IDS) this.regionState.set(r, { vegetation: 0.7, growthMod: 1, thirstMod: 1, aquaticFood: 1, regrowBonus: 0, load: 0 });
    this.populateOnReset = cfg.populate !== false;
    if (this.populateOnReset) this.populate();
    for (const s of this.species.values()) this.status.set(s.id, 'stable');
  }

  /**
   * Resets the ecosystem to its authored regional population using a new world seed.
   * Intended for New Journey after the shared save manager has restored baseline state.
   */
  reseed(seed: number): void {
    this.rng.state = ((seed >>> 0) ^ 0x5bd1e995) >>> 0;
    this.animals.clear();
    this.carcasses.clear();
    this.grid.clear();
    this.herds.clear();
    this.nextId = 1;
    this.day = 0;
    this.acc = 0;
    this.sexToggle = 0;
    this.stats.births = 0;
    this.stats.deaths = 0;
    this.stats.kills = 0;
    this.stats.predations = 0;
    this.regionState.clear();
    this.status.clear();
    for (const r of REGION_IDS) this.regionState.set(r, { vegetation: 0.7, growthMod: 1, thirstMod: 1, aquaticFood: 1, regrowBonus: 0, load: 0 });
    for (const s of this.species.values()) this.status.set(s.id, 'stable');
    if (this.populateOnReset) this.populate();
  }

  // ---- basics ---------------------------------------------------------
  sp(id: string): SpeciesDef { const s = this.species.get(id); if (!s) throw new Error(`Unknown species ${id}`); return s; }
  speciesList(): SpeciesDef[] { return [...this.species.values()]; }
  private rs(r: RegionId): RegionState { return this.regionState.get(r) as RegionState; }
  regionStateOf(r: RegionId): Readonly<RegionState> { return { ...this.rs(r) }; }
  setRegionModifier(r: RegionId, mod: Partial<Pick<RegionState, 'growthMod' | 'thirstMod' | 'aquaticFood' | 'regrowBonus'>>): void { Object.assign(this.rs(r), mod); }
  setVegetation(r: RegionId, v: number): void { this.rs(r).vegetation = clamp(v, 0, 1); }
  get(id: string): Animal | undefined { const a = this.animals.get(id); return a ? { ...a, position: { ...a.position } } : undefined; }
  list(): Animal[] { return [...this.animals.values()]; }
  carcassList(): Carcass[] { return [...this.carcasses.values()]; }

  count(species?: string, region?: RegionId): number {
    let n = 0;
    for (const a of this.animals.values()) if ((!species || a.species === species) && (!region || a.region === region)) n++;
    return n;
  }
  domesticatedCount(): number { let n = 0; for (const a of this.animals.values()) if (a.domesticated) n++; return n; }
  baseline(species: string): number { return totalBaseline(this.sp(species)); }
  statusOf(species: string): WildlifeStatus { return this.status.get(species) ?? 'stable'; }

  // ---- spawning -------------------------------------------------------
  private randomPoint(region: RegionId, aquatic: boolean): Vec3 {
    const c = this.d.regions.center(region);
    const water = this.d.regions.waterPoints(region);
    for (let i = 0; i < 16; i++) {
      let x: number, z: number;
      if (aquatic && water.length) { const w = this.rng.pick(water); x = w.x + this.rng.range(-14, 14); z = w.z + this.rng.range(-14, 14); }
      else { const ang = this.rng.range(0, Math.PI * 2), r = Math.sqrt(this.rng.next()) * 150; x = c.x + Math.cos(ang) * r; z = c.z + Math.sin(ang) * r; }
      const p = { x, y: this.d.world.groundHeightAt(x, z), z };
      if (aquatic || (this.d.world.isWalkable(p) && this.d.regions.regionAt(x, z) === region)) return p;
    }
    return { x: c.x, y: this.d.world.groundHeightAt(c.x, c.z), z: c.z };
  }

  spawn(speciesId: string, region: RegionId, count: number, opts: { adult?: boolean; source?: string; at?: Vec3 } = {}): Animal[] {
    const def = this.sp(speciesId);
    const out: Animal[] = [];
    const herdId = def.herd > 1 ? `herd_${this.nextId}` : null;
    const anchor = opts.at ?? this.randomPoint(region, def.diet === 'aquatic');
    for (let i = 0; i < count && this.animals.size < this.maxAnimals; i++) {
      const p = opts.at || herdId ? { x: anchor.x + this.rng.range(-8, 8), y: anchor.y, z: anchor.z + this.rng.range(-8, 8) } : this.randomPoint(region, def.diet === 'aquatic');
      const a: Animal = {
        id: `animal_${this.nextId++}`, species: speciesId, position: p, heading: this.rng.range(0, Math.PI * 2),
        health: def.health, hunger: this.rng.range(60, 100), thirst: this.rng.range(60, 100), stamina: def.stamina,
        ageDays: opts.adult === false ? 0 : def.maturityDays + this.rng.range(0, def.lifespanDays * 0.25), sex: this.sexToggle++ % 2 === 0 ? 'f' : 'm',
        pregnantDue: null, lastBirthDay: -999, region, herdId, state: 'idle', target: null, targetId: null, migrateTo: null,
        tameLevel: 0, domesticated: false, productProgress: 0, productReady: false, attackCooldown: 0, thinkTimer: this.rng.range(0, 6), home: { ...p },
      };
      this.animals.set(a.id, a); out.push(a);
      if (opts.source) { this.stats.births++; this.d.events.emit('wildlife:born', { id: a.id, species: speciesId, source: opts.source }); }
    }
    return out;
  }

  private populate(): void {
    for (const def of this.species.values()) for (const [region, n] of Object.entries(def.habitat) as Array<[RegionId, number]>) {
      const groups = def.herd > 1 ? Math.ceil(n / def.herd) : n;
      let left = n;
      for (let g = 0; g < groups && left > 0; g++) { const k = def.herd > 1 ? Math.min(def.herd, left) : 1; this.spawn(def.id, region, k); left -= k; }
    }
  }

  // ---- simulation -----------------------------------------------------
  update(dt: number): void {
    if (dt <= 0) return;
    this.acc += dt;
    let guard = 0;
    while (this.acc >= this.step && guard++ < 40) { this.acc -= this.step; this.stepAll(this.step); }
    if (guard >= 40) this.acc = 0;
  }

  /** Advance exactly one fixed step (also used by tests). */
  stepAll(dt: number): void {
    this.grid.clear(); this.herds.clear();
    for (const a of this.animals.values()) {
      const k = cellKey(a.position.x, a.position.z);
      const cell = this.grid.get(k); if (cell) cell.push(a); else this.grid.set(k, [a]);
      if (a.herdId && !a.domesticated) { const h = this.herds.get(a.herdId) ?? { x: 0, z: 0, n: 0 }; h.x += a.position.x; h.z += a.position.z; h.n++; this.herds.set(a.herdId, h); }
    }
    const player = this.d.playerPosition();
    for (const a of [...this.animals.values()]) if (this.animals.has(a.id)) this.stepAnimal(a, dt, player);
    for (const [r, rs] of this.regionState) { void r; rs.vegetation = clamp(rs.vegetation - rs.load, 0, 1); rs.load = 0; }
  }

  private nearby(p: Vec3, r: number, pred: (a: Animal) => boolean): Animal | null {
    let best: Animal | null = null, bd = r * r;
    const c0 = Math.floor((p.x - r) / CELL), c1 = Math.floor((p.x + r) / CELL), z0 = Math.floor((p.z - r) / CELL), z1 = Math.floor((p.z + r) / CELL);
    for (let cx = c0; cx <= c1; cx++) for (let cz = z0; cz <= z1; cz++) {
      const cell = this.grid.get((cx + 5000) * 10007 + (cz + 5000));
      if (!cell) continue;
      for (const o of cell) {
        // Cheapest rejections first; squared distances order the same way.
        const dx = p.x - o.position.x, dz = p.z - o.position.z, dd = dx * dx + dz * dz;
        if (dd < bd && pred(o) && o.health > 0 && this.animals.has(o.id)) { bd = dd; best = o; }
      }
    }
    return best;
  }

  private move(a: Animal, t: Vec3, speed: number, dt: number): void {
    const dx = t.x - a.position.x, dz = t.z - a.position.z, dist = Math.hypot(dx, dz);
    if (dist < 0.05) return;
    const s = Math.min(speed * dt, dist), nx = a.position.x + (dx / dist) * s, nz = a.position.z + (dz / dist) * s;
    a.heading = Math.atan2(dx, dz);
    const aquatic = this.sp(a.species).diet === 'aquatic';
    const p = { x: nx, y: this.d.world.groundHeightAt(nx, nz), z: nz };
    if (aquatic || this.d.world.isWalkable(p)) a.position = p;
    else a.thinkTimer = 0;
  }

  private stepAnimal(a: Animal, dt: number, player: Vec3 | null): void {
    const def = this.sp(a.species), dtDays = dt / this.dayLength, rs = this.rs(a.region);
    const aquatic = def.diet === 'aquatic';
    a.ageDays += dtDays; a.attackCooldown = Math.max(0, a.attackCooldown - dt);
    a.hunger = Math.max(0, a.hunger - def.hungerPerDay * dtDays);
    if (!aquatic) a.thirst = Math.max(0, a.thirst - def.thirstPerDay * dtDays * rs.thirstMod);
    a.stamina = Math.min(def.stamina, a.stamina + 8 * dt);
    if (a.hunger <= 0) a.health -= def.health * 0.25 * dtDays;
    if (!aquatic && a.thirst <= 0) a.health -= def.health * 0.5 * dtDays;
    else if (a.hunger > 60 && (aquatic || a.thirst > 40) && a.health < def.health) a.health = Math.min(def.health, a.health + def.health * 0.1 * dtDays);
    if (a.health <= 0) { this.die(a, !aquatic && a.thirst <= 0 ? 'thirst' : 'starvation'); return; }
    if (a.ageDays >= def.lifespanDays) { this.die(a, 'age'); return; }
    if (!aquatic) a.region = this.d.regions.regionAt(a.position.x, a.position.z);

    if (a.domesticated) { this.stepDomestic(a, def, dt); return; }
    if (aquatic) { this.stepAquatic(a, def, dt, dtDays, this.rs(a.region)); return; }
    const adult = a.ageDays >= def.maturityDays;

    const threat = this.findThreat(a, def, player);
    // Desperate animals only run from threats that are practically on top of them.
    const desperate = a.thirst < 15 || a.hunger < 10;
    if (threat && (!desperate || d2(a.position, threat) < 12)) { a.state = 'flee'; this.flee(a, def, threat, dt); return; }
    if (adult && def.aggression > 0 && player && !this.sheltered(player) && d2(a.position, player) < def.aggression * this.stealth && (a.hunger < 85 || def.territory > 0)) { this.attackPlayer(a, def, dt, player); return; }
    if (def.prey.length > 0 && a.hunger < (def.diet === 'omnivore' ? 35 : 60) && this.hunt(a, def, dt, adult ? 1 : 0.5)) return;
    if (a.thirst < 45 || (a.state === 'drink' && a.thirst < 85)) { if (this.drink(a, def, dt, dtDays)) return; }
    if (def.diet !== 'carnivore' && a.hunger < 30 && this.graze(a, def, dt, dtDays, this.rs(a.region))) return;
    if (a.migrateTo) { this.migrate(a, def, dt); return; }
    if (def.diet !== 'carnivore' && (a.hunger < 55 || (a.state === 'graze' && a.hunger < 90)) && this.graze(a, def, dt, dtDays, this.rs(a.region))) return;
    if (a.stamina < 25) { a.state = 'rest'; return; }
    this.wander(a, def, dt);
  }

  private findThreat(a: Animal, def: SpeciesDef, player: Vec3 | null): Vec3 | null {
    // An animal that is about to attack the player must not treat them as a threat, or it flees at the range it should strike from.
    const hunts = a.ageDays >= def.maturityDays && def.aggression > 0 && !!player && !this.sheltered(player) && (a.hunger < 85 || def.territory > 0);
    if (!hunts && def.skittish > 0 && player && d2(a.position, player) < def.skittish * this.stealth) return player;
    const preds = this.predatorsOf.get(def.id);
    if (!preds) return null;
    const p = this.nearby(a.position, def.sense, (o) => preds.has(o.species) && o.hunger < 75 && !o.domesticated);
    return p ? p.position : null;
  }

  private flee(a: Animal, def: SpeciesDef, from: Vec3, dt: number): void {
    const dx = a.position.x - from.x, dz = a.position.z - from.z, dist = Math.max(0.1, Math.hypot(dx, dz));
    const t = { x: a.position.x + (dx / dist) * 40, y: a.position.y, z: a.position.z + (dz / dist) * 40 };
    const sprint = a.stamina > 0;
    if (sprint) a.stamina -= 14 * dt;
    this.move(a, t, def.speed * (sprint ? 1.25 : 0.5), dt);
  }

  private attackPlayer(a: Animal, def: SpeciesDef, dt: number, player: Vec3): void {
    a.state = 'hunt';
    // A sprinting survivor moves at 7.8 m/s. Predators remain faster than walking,
    // but must not outrun a healthy player who commits to sprinting away.
    if (d2(a.position, player) > 2) { this.move(a, player, def.speed * 0.85, dt); return; }
    if (a.attackCooldown <= 0) { a.attackCooldown = 2; this.d.events.emit('wildlife:playerAttack', { id: a.id, species: a.species, damage: def.damage }); }
  }

  private hunt(a: Animal, def: SpeciesDef, dt: number, power: number): boolean {
    let prey = a.targetId ? this.animals.get(a.targetId) : undefined;
    if (prey && (!def.prey.includes(prey.species) || d2(a.position, prey.position) > def.sense * 1.5)) prey = undefined;
    if (!prey) {
      prey = this.nearby(a.position, def.sense, (o) => def.prey.includes(o.species) && !o.domesticated) ?? undefined;
      a.targetId = prey?.id ?? null;
    }
    if (!prey) return false;
    if (a.stamina < 8) { a.state = 'rest'; a.targetId = null; return true; }
    a.state = 'hunt';
    const reach = Math.max(2, def.speed * dt * 0.6);
    if (d2(a.position, prey.position) > reach) { a.stamina -= 9 * dt; this.move(a, prey.position, def.speed * 1.15, dt); return true; }
    if (a.attackCooldown <= 0) {
      a.attackCooldown = 1.5;
      prey.health -= def.damage * power * (0.8 + 0.7 * this.rng.next());
      if (prey.health <= 0) {
        const pd = this.sp(prey.species);
        a.hunger = Math.min(100, a.hunger + pd.meat); a.targetId = null; this.stats.predations++;
        this.d.events.emit('wildlife:predation', { predator: a.id, prey: prey.id, species: prey.species });
        this.die(prey, 'predation');
      } else prey.state = 'flee';
    }
    return true;
  }

  private drink(a: Animal, def: SpeciesDef, dt: number, dtDays: number): boolean {
    const water = this.d.regions.waterPoints(a.region);
    let best: Vec3 | null = null, bd = Infinity;
    for (const w of water) { const dd = d2(a.position, w); if (dd < bd) { bd = dd; best = w; } }
    if (!best) return false;
    a.state = 'drink';
    if (bd > 6) { this.move(a, best, def.speed * 0.8, dt); return true; }
    a.thirst = Math.min(100, a.thirst + 3000 * dtDays);
    return true;
  }

  private graze(a: Animal, def: SpeciesDef, dt: number, dtDays: number, rs: RegionState): boolean {
    if (rs.vegetation < 0.03) {
      let best: RegionId | null = null, bv = 0.2;
      for (const r of REGION_IDS) if (r !== a.region && this.rs(r).vegetation > bv) { bv = this.rs(r).vegetation; best = r; }
      if (best) a.migrateTo = best;
      return false;
    }
    a.state = 'graze';
    const gain = Math.min(100 - a.hunger, 600 * dtDays * clamp(rs.vegetation / 0.3, 0, 1));
    a.hunger += gain; rs.load += def.graze * 0.0012 * (gain / 100);
    if (dt > 0 && a.thinkTimer <= 0) { a.thinkTimer = this.rng.range(4, 9); }
    return true;
  }

  private migrate(a: Animal, def: SpeciesDef, dt: number): void {
    const to = a.migrateTo as RegionId, c = this.d.regions.center(to);
    a.state = 'migrate';
    if (a.region === to && d2(a.position, c) < 140) { a.migrateTo = null; a.target = null; a.home = { ...a.position }; return; }
    this.move(a, c, def.speed * 0.8, dt);
  }

  private wander(a: Animal, def: SpeciesDef, dt: number): void {
    a.thinkTimer -= dt;
    if (a.thinkTimer <= 0 || !a.target) {
      a.thinkTimer = this.rng.range(3, 8);
      const herd = a.herdId ? this.herds.get(a.herdId) : undefined;
      let bx = a.position.x, bz = a.position.z, r = 12;
      if (def.territory > 0) { bx = a.home.x; bz = a.home.z; r = def.territory * 0.8; }
      else if (herd && herd.n > 1 && Math.hypot(herd.x / herd.n - bx, herd.z / herd.n - bz) > 20) { bx = herd.x / herd.n; bz = herd.z / herd.n; r = 8; }
      a.target = { x: bx + this.rng.range(-r, r), y: 0, z: bz + this.rng.range(-r, r) };
      if (this.rng.next() < 0.3) { a.target = null; a.state = 'idle'; return; }
    }
    if (!a.target) { a.state = 'idle'; return; }
    a.state = 'wander';
    this.move(a, a.target, def.speed * 0.35, dt);
    if (d2(a.position, a.target) < 1) a.target = null;
  }

  private stepAquatic(a: Animal, def: SpeciesDef, dt: number, dtDays: number, rs: RegionState): void {
    a.hunger = Math.min(100, a.hunger + 120 * dtDays * rs.aquaticFood);
    a.thinkTimer -= dt;
    if (a.thinkTimer <= 0) { a.thinkTimer = this.rng.range(3, 8); a.target = { x: a.home.x + this.rng.range(-16, 16), y: 0, z: a.home.z + this.rng.range(-16, 16) }; }
    if (a.target) { a.state = 'wander'; this.move(a, a.target, def.speed * 0.4, dt); }
  }

  private stepDomestic(a: Animal, def: SpeciesDef, dt: number): void {
    const pen = this.d.penCenter();
    a.state = 'penned'; a.region = this.d.regions.regionAt(a.position.x, a.position.z);
    if (d2(a.position, pen) > 30) { this.move(a, pen, def.speed * 0.6, dt); return; }
    a.thinkTimer -= dt;
    if (a.thinkTimer <= 0 || !a.target) { a.thinkTimer = this.rng.range(4, 9); a.target = { x: pen.x + this.rng.range(-9, 9), y: 0, z: pen.z + this.rng.range(-9, 9) }; }
    this.move(a, a.target, def.speed * 0.25, dt);
  }

  // ---- death, killing, loot -------------------------------------------
  private die(a: Animal, cause: string): void {
    if (!this.animals.delete(a.id)) return;
    this.stats.deaths++;
    this.d.events.emit('wildlife:died', { id: a.id, species: a.species, cause });
  }

  private rollDrops(def: SpeciesDef): Record<string, number> {
    const out: Record<string, number> = {};
    for (const dr of def.drops) { const n = dr.min + Math.floor(this.rng.next() * (dr.max - dr.min + 1)); if (n > 0) out[dr.item] = (out[dr.item] ?? 0) + n; }
    return out;
  }

  private kill(a: Animal, by: string, makeCarcass: boolean): Carcass | null {
    const def = this.sp(a.species);
    this.animals.delete(a.id);
    this.stats.deaths++; this.stats.kills++;
    this.d.events.emit('wildlife:died', { id: a.id, species: a.species, cause: `killed:${by}` });
    // Tribal hunting is background simulation: it must not trigger the player's hunting quests.
    if (by !== 'tribe') this.d.events.emit('wildlife:killed', { id: a.id, species: a.species, by, diet: def.diet, rare: def.rarity === 'rare' });
    if (def.sacredTo && by !== 'tribe') {
      this.d.tribes?.punish(def.sacredTo, -8, -5);
      this.d.events.emit('wildlife:sacredKilled', { id: a.id, species: a.species, tribeId: def.sacredTo });
    }
    if (!makeCarcass) return null;
    const c: Carcass = { id: `carcass_${this.nextId++}`, species: a.species, position: { ...a.position }, drops: this.rollDrops(def), expiresDay: this.day + 2 };
    this.carcasses.set(c.id, c);
    return c;
  }

  /** Damage from the player (or anyone). Killing creates a carcass to loot. Retaliation/flight follows non-lethal hits. */
  attack(id: string, damage: number, by = 'player'): { ok: boolean; killed: boolean; carcassId?: string } {
    const a = this.animals.get(id);
    if (!a || damage <= 0) return { ok: false, killed: false };
    a.health -= damage;
    if (a.health <= 0) { const c = this.kill(a, by, true); return { ok: true, killed: true, ...(c ? { carcassId: c.id } : {}) }; }
    a.state = 'flee'; a.stamina = Math.max(a.stamina, 30);
    return { ok: true, killed: false };
  }

  /** Move a carcass's drops into any sink (player inventory adapter, settlement stockpile…). */
  lootCarcass(carcassId: string, sink: (item: string, qty: number) => void): Record<string, number> | null {
    const c = this.carcasses.get(carcassId);
    if (!c) return null;
    for (const [item, qty] of Object.entries(c.drops)) sink(item, qty);
    this.carcasses.delete(carcassId);
    return { ...c.drops };
  }

  // ---- domestication & husbandry --------------------------------------
  tame(id: string): { ok: boolean; reason?: string; progress?: number; domesticated?: boolean } {
    const a = this.animals.get(id);
    if (!a) return { ok: false, reason: 'unknownAnimal' };
    const def = this.sp(a.species);
    if (!def.domesticable) return { ok: false, reason: 'notDomesticable' };
    if (a.domesticated) return { ok: false, reason: 'alreadyDomesticated' };
    if (this.domesticatedCount() >= this.penCapacity) return { ok: false, reason: 'penFull' };
    if (!this.d.stockpile.remove(def.domesticable.feed, 1)) return { ok: false, reason: 'noFeed' };
    a.tameLevel = Math.min(100, a.tameLevel + def.domesticable.tameRate * (0.8 + 0.4 * this.rng.next()));
    if (a.tameLevel >= 100) { this.domesticate(a); return { ok: true, progress: 100, domesticated: true }; }
    return { ok: true, progress: a.tameLevel, domesticated: false };
  }

  private domesticate(a: Animal): void {
    a.domesticated = true; a.herdId = null; a.migrateTo = null; a.targetId = null; a.state = 'penned'; a.tameLevel = 100; a.pregnantDue = null;
    this.d.events.emit('wildlife:domesticated', { id: a.id, species: a.species });
  }

  releaseAnimal(id: string): boolean {
    const a = this.animals.get(id);
    if (!a || !a.domesticated) return false;
    a.domesticated = false; a.tameLevel = 0; a.productReady = false; a.state = 'idle';
    return true;
  }

  slaughter(id: string, sink: (item: string, qty: number) => void): Record<string, number> | null {
    const a = this.animals.get(id);
    if (!a || !a.domesticated) return null;
    const c = this.kill(a, 'settlement', true);
    return c ? this.lootCarcass(c.id, sink) : null;
  }

  // ---- WildlifeHooks (hunter / herder jobs) ---------------------------
  private huntable(a: Animal): boolean {
    const def = this.sp(a.species);
    return def.huntable && def.rarity !== 'rare' && !a.domesticated && def.diet !== 'carnivore' && def.diet !== 'aquatic' && a.ageDays >= def.maturityDays
      && this.count(a.species) >= this.baseline(a.species) * 0.5;
  }
  findHuntTarget(from: Vec3, maxDistance: number): { id: string; position: Vec3 } | null {
    let best: Animal | null = null, bd = maxDistance;
    for (const a of this.animals.values()) { const dd = d2(from, a.position); if (dd < bd && this.huntable(a)) { bd = dd; best = a; } }
    return best ? { id: best.id, position: { ...best.position } } : null;
  }
  attemptHunt(id: string, hunter: Villager): { killed: boolean; drops: Record<string, number> } {
    const a = this.animals.get(id);
    if (!a || d2(a.position, hunter.position) > 15 || !this.huntable(a)) return { killed: false, drops: {} };
    const def = this.sp(a.species);
    const chance = clamp(0.4 + 0.05 * (skillLevel(hunter, 'hunting') - 1) - def.speed * 0.02, 0.1, 0.9);
    if (this.rng.next() >= chance) { a.state = 'flee'; return { killed: false, drops: {} }; }
    this.kill(a, 'villager', false);
    return { killed: true, drops: this.rollDrops(def) };
  }
  huntDemand(): number { for (const a of this.animals.values()) if (this.huntable(a)) return 2; return 0; }
  herdDemand(): number { let n = 0; for (const a of this.animals.values()) if (a.domesticated && a.productReady) n++; return n > 0 ? 1 : 0; }
  nextProduct(): { id: string; position: Vec3 } | null {
    for (const a of this.animals.values()) if (a.domesticated && a.productReady) return { id: a.id, position: { ...a.position } };
    return null;
  }
  collectProduct(id: string, herder: Villager | null): { item: string; qty: number } | null {
    const a = this.animals.get(id);
    const prod = a ? this.sp(a.species).domesticable?.product : undefined;
    if (!a || !a.productReady || !prod) return null;
    a.productReady = false;
    return { item: prod.item, qty: Math.max(1, Math.floor(prod.qty * (1 + 0.05 * ((herder ? skillLevel(herder, 'husbandry') : 1) - 1)))) };
  }

  // ---- daily simulation -------------------------------------------------
  dailyTick(day: number, season: Season, vegetationFactor: number): void {
    this.day = day;
    for (const rs of this.regionState.values()) {
      rs.vegetation = clamp(rs.vegetation + 0.12 * (1 - rs.vegetation) * vegetationFactor * rs.growthMod + rs.regrowBonus, 0, 1);
    }
    this.breed(day, season);
    this.husbandry();
    for (const [id, c] of this.carcasses) if (c.expiresDay <= day) this.carcasses.delete(id);
    this.recover();
    this.tribalHunting();
    this.updateStatus();
  }

  private breed(day: number, season: Season): void {
    // Grown males present today, gathered once (newborns added below are never mature, so this stays exact).
    const mateKey = (m: Animal): string => `${m.species}|${m.region}|${m.domesticated}`;
    const mates = new Set<string>();
    for (const m of this.animals.values()) if (m.sex === 'm' && m.ageDays >= this.sp(m.species).maturityDays) mates.add(mateKey(m));
    for (const a of [...this.animals.values()]) {
      const def = this.sp(a.species);
      if (a.pregnantDue !== null && a.pregnantDue <= day) {
        a.pregnantDue = null; a.lastBirthDay = day;
        const cap = Math.ceil(totalBaseline(def) * 1.4);
        if (this.count(a.species) >= cap || (a.domesticated && this.domesticatedCount() >= this.penCapacity)) continue;
        const n = def.litter[0] + Math.floor(this.rng.next() * (def.litter[1] - def.litter[0] + 1));
        for (const k of this.spawn(a.species, a.region, n, { adult: false, source: 'birth', at: a.position })) {
          k.herdId = a.herdId; k.home = { ...a.home };
          if (a.domesticated) { k.domesticated = true; k.tameLevel = 100; k.state = 'penned'; }
        }
      } else if (a.sex === 'f' && a.pregnantDue === null && a.ageDays >= def.maturityDays && day - a.lastBirthDay >= def.birthCooldownDays
        && def.breedSeasons.includes(season) && a.hunger > 50 && (def.diet === 'aquatic' || a.thirst > 30)) {
        const mate = mates.has(mateKey(a));
        if (mate && this.rng.next() < 0.35) a.pregnantDue = day + def.gestationDays;
      }
    }
  }

  private husbandry(): void {
    const pets = [...this.animals.values()].filter((a) => a.domesticated).sort((x, y) => (x.id < y.id ? -1 : 1));
    if (pets.length === 0) return;
    const feed = this.sp(pets[0]?.species ?? '').domesticable?.feed ?? 'food';
    let budget = 0;
    const need = Math.ceil(pets.length * 0.25);
    for (let i = 0; i < need; i++) if (this.d.stockpile.remove(feed, 1)) budget++;
    const fed = Math.min(pets.length, budget * 4);
    pets.forEach((a, i) => {
      const prod = this.sp(a.species).domesticable?.product;
      if (i < fed) {
        a.hunger = 100; a.thirst = 100;
        if (prod && !a.productReady && a.ageDays >= this.sp(a.species).maturityDays && ++a.productProgress >= prod.everyDays) {
          a.productProgress = 0; a.productReady = true; this.d.events.emit('wildlife:productReady', { id: a.id, item: prod.item });
        }
      } else a.hunger = Math.max(0, a.hunger - 40);
    });
  }

  /** Non-rare species far below baseline slowly repopulate through immigration; rare ones must breed back. */
  private recover(): void {
    for (const def of this.species.values()) {
      if (def.rarity === 'rare') continue;
      for (const [region, base] of Object.entries(def.habitat) as Array<[RegionId, number]>) {
        if (this.count(def.id, region) < base * 0.25 && this.rs(region).vegetation > 0.4 && this.rng.next() < 0.1) {
          this.spawn(def.id, region, def.herd > 1 ? 2 : 1, { source: 'immigration' });
        }
      }
    }
  }

  private tribalHunting(): void {
    const link = this.d.tribes;
    if (!link) return;
    for (const region of REGION_IDS) for (const tribe of link.tribesIn(region)) {
      const options = this.list().filter((a) => a.region === region && !a.domesticated && this.huntable(a) && this.count(a.species, region) > (this.sp(a.species).habitat[region] ?? 99) * 0.7);
      const pick = options.length ? this.rng.pick(options) : null;
      if (!pick) continue;
      const def = this.sp(pick.species);
      const a = this.animals.get(pick.id);
      if (!a) continue;
      this.kill(a, 'tribe', false);
      for (const [item, qty] of Object.entries(this.rollDrops(def))) link.addStock(tribe, item, qty);
    }
  }

  private updateStatus(): void {
    for (const def of this.species.values()) {
      const pop = this.count(def.id), base = totalBaseline(def);
      const now: WildlifeStatus = pop === 0 ? 'extinct' : pop < base * 0.3 ? 'endangered' : pop < base * 0.6 ? 'threatened' : 'stable';
      const was = this.status.get(def.id) ?? 'stable';
      if (now !== was) { this.status.set(def.id, now); this.d.events.emit('wildlife:statusChanged', { species: def.id, from: was, to: now }); }
    }
  }

  /** Called on season change: migratory species head for their seasonal region. */
  onSeason(season: Season): void {
    for (const def of this.species.values()) {
      const to = def.migration?.[season];
      if (!to) continue;
      let moved = false;
      for (const a of this.animals.values()) if (a.species === def.id && !a.domesticated && a.region !== to && this.rng.next() < 0.8) { a.migrateTo = to; moved = true; }
      if (moved) this.d.events.emit('wildlife:migrationStarted', { species: def.id, to });
    }
  }

  /** Wildfire / disaster damage: kills a fraction of animals in a region and scatters survivors. */
  harmRegion(region: RegionId, fraction: number, cause: string): number {
    let n = 0;
    for (const a of [...this.animals.values()]) {
      if (a.region !== region || a.domesticated || this.sp(a.species).diet === 'aquatic') continue;
      if (this.rng.next() < fraction) { this.die(a, cause); n++; }
    }
    return n;
  }

  // ---- read model for rendering & UI ---------------------------------
  views(): AnimalView[] { return this.list().sort((x, y) => (x.id < y.id ? -1 : 1)).map((a) => this.view(a)); }
  viewsNear(center: Vec3, radius: number): AnimalView[] { return this.views().filter((v) => d2(v.position, center) <= radius); }
  private view(a: Animal): AnimalView {
    const def = this.sp(a.species);
    const stage = a.ageDays < def.maturityDays ? 'juvenile' : a.ageDays > def.lifespanDays * 0.8 ? 'elder' : 'adult';
    return { id: a.id, species: a.species, position: { ...a.position }, heading: a.heading, state: a.state, stage, healthFraction: a.health / def.health, domesticated: a.domesticated, scale: stage === 'juvenile' ? 0.5 + 0.5 * (a.ageDays / def.maturityDays) : 1 };
  }

  ecosystem(): EcosystemReport {
    const species = [...this.species.values()].map((s) => ({ id: s.id, population: this.count(s.id), baseline: totalBaseline(s), status: this.statusOf(s.id) }));
    const alive = species.filter((s) => s.population > 0).length;
    return {
      species, vegetation: Object.fromEntries([...this.regionState].map(([r, s]) => [r, +s.vegetation.toFixed(3)])),
      biodiversity: species.length ? alive / species.length : 0, totalAnimals: this.animals.size, domesticated: this.domesticatedCount(),
    };
  }

  private sheltered(p: { x: number; z: number }): boolean {
    const s = this.d.sanctuary?.();
    return !!s && Math.hypot(p.x - s.x, p.z - s.z) < s.radius;
  }

  private layout(): number | undefined { return (this.d.regions as { layout?: number }).layout; }

  /** Move wild animals to their region's place in this layout, keeping herds together. Penned stock stays put. */
  private relocate(): void {
    const anchors = new Map<string, Vec3>();
    for (const a of this.animals.values()) {
      if (a.domesticated || a.state === 'penned') continue;
      const def = this.sp(a.species);
      // The species' own habitat wins over wherever the old map said the animal had wandered to.
      if (!(a.region in def.habitat)) a.region = Object.keys(def.habitat)[0] as RegionId;
      const aquatic = def.diet === 'aquatic';
      let at: Vec3;
      if (a.herdId) {
        let herd = anchors.get(a.herdId);
        if (!herd) { herd = this.randomPoint(a.region, aquatic); anchors.set(a.herdId, herd); }
        at = { x: herd.x + this.rng.range(-8, 8), y: herd.y, z: herd.z + this.rng.range(-8, 8) };
      } else at = this.randomPoint(a.region, aquatic);
      a.position = { ...at }; a.home = { ...at }; a.target = null; a.targetId = null; a.state = 'idle';
    }
    this.herds.clear(); this.grid.clear();
  }

  // ---- persistence ----------------------------------------------------
  serialize(): WildlifeSave {
    return {
      version: 1, layout: this.layout(), day: this.day, nextId: this.nextId, sexToggle: this.sexToggle, acc: this.acc, rngState: this.rng.state,
      animals: JSON.parse(JSON.stringify([...this.animals.values()])) as Animal[], carcasses: JSON.parse(JSON.stringify([...this.carcasses.values()])) as Carcass[],
      regions: Object.fromEntries(this.regionState), status: Object.fromEntries(this.status) as Record<string, WildlifeStatus>, stats: { ...this.stats },
    };
  }

  deserialize(s: WildlifeSave): LoadReport {
    if (s.version !== 1) throw new Error(`Unsupported wildlife save version ${s.version}`);
    if (!Array.isArray(s.animals)) throw new Error('Wildlife save is malformed: animals missing');
    this.animals.clear(); this.carcasses.clear();
    let dropped = 0;
    for (const a of s.animals) {
      const ok = a && this.species.has(a.species) && a.position && finite(a.position.x, a.position.z, a.health, a.hunger, a.thirst, a.ageDays) && REGION_IDS.includes(a.region);
      if (!ok) { dropped++; continue; }
      this.animals.set(a.id, { ...a, position: { ...a.position }, home: { ...a.home } });
    }
    for (const c of s.carcasses ?? []) if (this.species.has(c.species)) this.carcasses.set(c.id, { ...c, drops: { ...c.drops }, position: { ...c.position } });
    for (const r of REGION_IDS) { const saved = s.regions?.[r]; if (saved && finite(saved.vegetation)) this.regionState.set(r, { ...saved }); }
    for (const [k, v] of Object.entries(s.status ?? {})) if (this.species.has(k)) this.status.set(k, v);
    this.day = s.day; this.nextId = s.nextId; this.sexToggle = s.sexToggle ?? 0; this.acc = s.acc; this.rng.state = s.rngState; Object.assign(this.stats, s.stats);
    // Positions saved under another region layout are moved into the current one (after the RNG state is restored).
    if (this.layout() !== undefined && s.layout !== this.layout()) this.relocate();
    return { loaded: this.animals.size, dropped };
  }
}
