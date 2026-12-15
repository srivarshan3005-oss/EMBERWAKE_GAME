import { Rng, hash2 } from '@/core/Rng';
import { ISLAND_BIOMES, SHIP_PARTS, WEATHER_DEFINITIONS } from './definitions';
import type { CrewRole, IslandBiome, SeaWeather, ShipPart } from './definitions';

export interface IslandRecord {
  id: string;
  name: string;
  biome: IslandBiome;
  x: number;
  z: number;
  discovered: boolean;
  explored: boolean;
  resources: string[];
  hazard: number;
  treasure: boolean;
  treasureClaimed: boolean;
  depleted: Record<string, number>;
}
export interface CrewMember { id: string; name: string; role: CrewRole; skill: number; morale: number }
export interface ShipState { parts: Partial<Record<ShipPart, number>>; cargo: Record<string, number>; crew: CrewMember[]; position: { x: number; z: number }; destinationId: string | null; progress: number; atSea: boolean }
export interface ExpeditionSave { version: number; seed: number; islands: IslandRecord[]; ship: ShipState; weather: SeaWeather; voyageCount: number; discoveries: string[]; seaEvents: SeaEvent[] }
export interface SeaEvent { id: string; kind: 'driftwood' | 'squall' | 'seabirds'; message: string; }
export interface VoyageResult { ok: boolean; reason?: string; etaSeconds?: number }

const ROLES: readonly CrewRole[] = ['navigator', 'sailor', 'carpenter', 'cook', 'lookout'];
const cleanCount = (n: number): number => Number.isFinite(n) ? Math.max(0, Math.floor(n)) : 0;
const clone = <T,>(v: T): T => JSON.parse(JSON.stringify(v)) as T;

/** Deterministic, offline island generation and ship/voyage simulation. No network dependencies. */
export class ExpeditionSystem {
  readonly saveId = 'exploration';
  readonly saveVersion = 1;
  private seed: number;
  private rng: Rng;
  private islands: IslandRecord[] = [];
  private weather: SeaWeather = 'breeze';
  private voyageCount = 0;
  private discoveries: string[] = [];
  private seaEvents: SeaEvent[] = [];
  private ship: ShipState = { parts: {}, cargo: {}, crew: [], position: { x: 0, z: 0 }, destinationId: null, progress: 0, atSea: false };

  constructor(seed: number) { this.seed = seed >>> 0; this.rng = new Rng(this.seed); this.generateIslands(18); }

  private generateIslands(count: number): void {
    this.islands = [];
    const names = ['Thornwake', 'Blue Ember', 'Gullrest', 'Ashen Key', 'Fernlight', 'Dawnreach', 'Quiet Fang', 'Saltmere', 'Raincall', 'Driftwood'];
    for (let i = 0; i < count; i++) {
      const islandRng = new Rng(hash2(this.seed, i, 0x1a51));
      const total = ISLAND_BIOMES.reduce((s, b) => s + b.discoveryWeight, 0);
      let roll = islandRng.range(0, total);
      let biome = ISLAND_BIOMES[0]!;
      for (const candidate of ISLAND_BIOMES) { roll -= candidate.discoveryWeight; if (roll <= 0) { biome = candidate; break; } }
      const suffix = islandRng.int(1, 1000).toString().padStart(3, '0');
      this.islands.push({
        id: `isle-${i.toString().padStart(3, '0')}`, name: `${names[i % names.length]} ${suffix}`, biome: biome.id,
        x: i === 0 ? 0 : Math.round(Math.cos(i * 2.399) * (180 + islandRng.range(0, 620))),
        z: i === 0 ? 0 : Math.round(Math.sin(i * 2.399) * (180 + islandRng.range(0, 620))), discovered: i === 0, explored: false,
        resources: [...biome.resources], hazard: biome.hazard, treasure: islandRng.chance(0.22), treasureClaimed: false, depleted: {},
      });
    }
  }

  listIslands(): IslandRecord[] { return this.islands.map(clone); }
  getIsland(id: string): IslandRecord | null { const island = this.islands.find((x) => x.id === id); return island ? clone(island) : null; }
  getShip(): ShipState { return clone(this.ship); }
  getWeather(): SeaWeather { return this.weather; }
  getDiscoveries(): string[] { return [...this.discoveries]; }
  getSeaEvents(): SeaEvent[] { return clone(this.seaEvents); }

  addMaterials(item: string, amount: number): void { const qty = cleanCount(amount); if (!item || qty === 0) return; this.ship.cargo[item] = (this.ship.cargo[item] ?? 0) + qty; }
  /** Remove up to the requested amount from ship cargo; returns the amount actually removed. */
  removeMaterials(item: string, amount: number): number {
    const qty = Math.min(this.cargoCount(item), cleanCount(amount));
    if (qty <= 0) return 0;
    const remaining = this.cargoCount(item) - qty;
    if (remaining > 0) this.ship.cargo[item] = remaining; else delete this.ship.cargo[item];
    return qty;
  }
  cargoCount(item: string): number { return this.ship.cargo[item] ?? 0; }

  buildPart(part: ShipPart): VoyageResult {
    if (this.ship.atSea) return { ok: false, reason: 'Cannot modify a ship while underway.' };
    const def = SHIP_PARTS[part];
    if (this.ship.parts[part] !== undefined) return { ok: false, reason: `${def.label} is already installed.` };
    for (const [item, qty] of Object.entries(def.materials)) if (this.cargoCount(item) < qty) return { ok: false, reason: `Requires ${qty} ${item}.` };
    for (const [item, qty] of Object.entries(def.materials)) this.ship.cargo[item] = this.cargoCount(item) - qty;
    this.ship.parts[part] = def.maxDurability;
    return { ok: true };
  }

  recruit(name: string, role: CrewRole, skill = 1): VoyageResult {
    if (this.ship.crew.some((c) => c.name.toLocaleLowerCase() === name.trim().toLocaleLowerCase())) return { ok: false, reason: 'A crew member with that name already exists.' };
    if (this.ship.crew.length >= 5) return { ok: false, reason: 'The ship is at its crew capacity.' };
    if (!name.trim()) return { ok: false, reason: 'Crew member needs a name.' };
    this.ship.crew.push({ id: `crew-${this.ship.crew.length + 1}-${this.seed}`, name: name.trim().slice(0, 32), role, skill: Math.max(1, Math.min(5, cleanCount(skill))), morale: 100 });
    return { ok: true };
  }

  setWeather(weather: SeaWeather): void { this.weather = weather; }
  rollWeather(): SeaWeather {
    const options: readonly SeaWeather[] = ['calm', 'breeze', 'rain', 'storm', 'fog'];
    this.weather = this.rng.pick(options); return this.weather;
  }

  beginVoyage(islandId: string): VoyageResult {
    if (this.ship.atSea) return { ok: false, reason: 'A voyage is already active.' };
    const target = this.islands.find((x) => x.id === islandId);
    if (!target) return { ok: false, reason: 'Unknown island.' };
    for (const part of Object.keys(SHIP_PARTS) as ShipPart[]) if ((this.ship.parts[part] ?? 0) <= 0) return { ok: false, reason: `Ship requires a working ${SHIP_PARTS[part].label.toLowerCase()}.` };
    const distance = Math.hypot(target.x - this.ship.position.x, target.z - this.ship.position.z);
    const sailingSkill = this.ship.crew.filter((c) => c.role === 'sailor').reduce((s, c) => s + c.skill, 0);
    const navSkill = this.ship.crew.filter((c) => c.role === 'navigator').reduce((s, c) => s + c.skill, 0);
    const weather = WEATHER_DEFINITIONS[this.weather];
    const speed = Math.max(0.35, (8 + sailingSkill * 1.2 + navSkill * 0.6) * weather.speed);
    const etaSeconds = Math.max(30, Math.ceil(distance / speed));
    this.ship.destinationId = islandId; this.ship.progress = 0; this.ship.atSea = true;
    return { ok: true, etaSeconds };
  }

  advance(seconds: number): void {
    if (!this.ship.atSea || !this.ship.destinationId || !Number.isFinite(seconds) || seconds <= 0) return;
    const target = this.islands.find((x) => x.id === this.ship.destinationId);
    if (!target) { this.cancelVoyage(); return; }
    const distance = Math.hypot(target.x - this.ship.position.x, target.z - this.ship.position.z);
    const sailing = this.ship.crew.filter((c) => c.role === 'sailor').reduce((s, c) => s + c.skill, 0);
    const navigator = this.ship.crew.filter((c) => c.role === 'navigator').reduce((s, c) => s + c.skill, 0);
    const weather = WEATHER_DEFINITIONS[this.weather];
    const speed = Math.max(0.35, (8 + sailing * 1.2 + navigator * 0.6) * weather.speed);
    const stormDamage = weather.damage * (seconds / 60) * (1 + target.hazard * 0.25);
    if (stormDamage > 0 && !this.ship.crew.some((c) => c.role === 'carpenter')) this.damageShip(stormDamage);
    else if (stormDamage > 0) this.damageShip(stormDamage * 0.55);
    const lookoutSkill = this.ship.crew.filter((c) => c.role === 'lookout').reduce((sum, c) => sum + c.skill, 0);
    if (this.rng.chance(Math.min(0.3, weather.risk * seconds / 15 / (1 + lookoutSkill * 0.12)))) this.resolveSeaEvent();
    this.ship.progress += speed * seconds;
    if (this.ship.progress >= distance) {
      this.ship.position = { x: target.x, z: target.z }; this.ship.atSea = false; this.ship.destinationId = null; this.ship.progress = 0;
      target.discovered = true; this.voyageCount++;
      if (!this.discoveries.includes(target.id)) this.discoveries.push(target.id);
      const cookBonus = this.ship.crew.some((c) => c.role === 'cook') ? 2 : 0;
      for (const member of this.ship.crew) member.morale = Math.max(0, Math.min(100, member.morale + (weather.risk > 0.15 ? -3 + cookBonus : 2 + cookBonus)));
    }
  }

  private damageShip(amount: number): void {
    for (const part of Object.keys(this.ship.parts) as ShipPart[]) {
      const durability = this.ship.parts[part];
      if (durability !== undefined) this.ship.parts[part] = Math.max(0, durability - amount * (part === 'hull' ? 1 : 0.35));
    }
  }
  private resolveSeaEvent(): void {
    const kind = this.rng.pick(['driftwood', 'squall', 'seabirds'] as const);
    const event: SeaEvent = kind === 'driftwood'
      ? { id: `sea-${this.voyageCount}-${this.seaEvents.length}`, kind, message: 'A bundle of driftwood is recovered from the current.' }
      : kind === 'squall'
        ? { id: `sea-${this.voyageCount}-${this.seaEvents.length}`, kind, message: 'A sudden squall batters the ship.' }
        : { id: `sea-${this.voyageCount}-${this.seaEvents.length}`, kind, message: 'Seabirds circle overhead; the crew regains confidence.' };
    if (kind === 'driftwood') this.addMaterials('hardwood', 2);
    if (kind === 'squall') this.damageShip(3);
    if (kind === 'seabirds') for (const member of this.ship.crew) member.morale = Math.min(100, member.morale + 4);
    this.seaEvents.push(event); if (this.seaEvents.length > 50) this.seaEvents.shift();
  }
  cancelVoyage(): void { this.ship.atSea = false; this.ship.destinationId = null; this.ship.progress = 0; }

  landAndExplore(islandId: string): VoyageResult {
    const island = this.islands.find((x) => x.id === islandId);
    if (!island || !island.discovered) return { ok: false, reason: 'Island has not been discovered.' };
    if (this.ship.atSea || Math.hypot(island.x - this.ship.position.x, island.z - this.ship.position.z) > 1) return { ok: false, reason: 'The ship must be anchored at this island.' };
    island.explored = true;
    if (island.treasure && !this.discoveries.includes(`treasure:${island.id}`)) this.discoveries.push(`treasure:${island.id}`);
    return { ok: true };
  }

  claimTreasure(islandId: string): VoyageResult {
    const island = this.islands.find((x) => x.id === islandId);
    if (!island || !island.explored) return { ok: false, reason: 'Explore the island before searching for treasure.' };
    if (!island.treasure || island.treasureClaimed) return { ok: false, reason: 'No unclaimed treasure is recorded here.' };
    island.treasureClaimed = true; this.addMaterials('ancient_coin', 1);
    this.discoveries.push(`treasure-claimed:${island.id}`);
    return { ok: true };
  }

  gather(islandId: string, resource: string, amount: number): VoyageResult {
    const island = this.islands.find((x) => x.id === islandId);
    const qty = cleanCount(amount);
    if (!island || !island.explored) return { ok: false, reason: 'Explore the island before gathering.' };
    if (!island.resources.includes(resource)) return { ok: false, reason: 'This island does not contain that resource.' };
    const remaining = Math.max(0, 30 - (island.depleted[resource] ?? 0));
    if (qty === 0 || remaining === 0) return { ok: false, reason: 'No harvestable quantity remains.' };
    const gathered = Math.min(qty, remaining);
    island.depleted[resource] = (island.depleted[resource] ?? 0) + gathered;
    this.addMaterials(resource, gathered);
    return { ok: true, etaSeconds: gathered };
  }

  serialize(): ExpeditionSave {
    return { version: this.saveVersion, seed: this.seed, islands: clone(this.islands), ship: clone(this.ship), weather: this.weather, voyageCount: this.voyageCount, discoveries: [...this.discoveries], seaEvents: clone(this.seaEvents) };
  }
  deserialize(raw: unknown, storedVersion = 1): void {
    if (!raw || typeof raw !== 'object') throw new Error('Invalid exploration save.');
    const data = raw as Partial<ExpeditionSave>;
    if (storedVersion !== 1 || data.version !== 1 || !Array.isArray(data.islands) || !data.ship || typeof data.ship !== 'object') throw new Error('Unsupported exploration save version.');
    if (!Number.isFinite(data.seed) || !Array.isArray(data.ship.crew) || !data.ship.parts || !data.ship.cargo) throw new Error('Malformed exploration save.');
    const validWeather: SeaWeather[] = ['calm', 'breeze', 'rain', 'storm', 'fog'];
    if (!validWeather.includes(data.weather as SeaWeather)) throw new Error('Invalid exploration weather.');
    this.seed = data.seed! >>> 0; this.rng = new Rng(this.seed);
    this.islands = clone(data.islands).filter((i) => i && typeof i.id === 'string' && typeof i.name === 'string' && Number.isFinite(i.x) && Number.isFinite(i.z));
    this.ship = clone(data.ship);
    this.ship.crew = this.ship.crew.filter((c) => c && typeof c.id === 'string' && typeof c.name === 'string' && ROLES.includes(c.role));
    this.ship.atSea = Boolean(this.ship.atSea && this.ship.destinationId && this.islands.some((i) => i.id === this.ship.destinationId));
    this.weather = data.weather as SeaWeather; this.voyageCount = cleanCount(data.voyageCount ?? 0); this.discoveries = Array.isArray(data.discoveries) ? data.discoveries.filter((x): x is string => typeof x === 'string') : []; this.seaEvents = Array.isArray(data.seaEvents) ? data.seaEvents.filter((x): x is SeaEvent => Boolean(x && typeof x.id === 'string' && ['driftwood', 'squall', 'seabirds'].includes(x.kind))) : [];
  }
  reseed(seed: number): void {
    this.seed = seed >>> 0;
    this.rng = new Rng(this.seed);
    this.ship = { parts: {}, cargo: {}, crew: [], position: { x: 0, z: 0 }, destinationId: null, progress: 0, atSea: false };
    this.weather = 'breeze'; this.voyageCount = 0; this.discoveries = []; this.seaEvents = [];
    this.generateIslands(18);
  }
  reset(): void { this.reseed(this.seed); }
}
