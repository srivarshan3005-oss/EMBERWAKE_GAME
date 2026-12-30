import type { EventBus } from '@/core/EventBus';
import { CHUNK_SIZE, DEFAULT_SEED, WATER_LEVEL, WORLD_HALF, WORLD_SIZE } from '@/config/constants';
import { generateChunkFeatures } from './FeatureGenerator';
import { TerrainSampler } from './TerrainSampler';
import { WorldClock } from './WorldClock';
import { CaveService, generateCaveSites, installCaves } from './CaveSites';
import { NavigationService } from './Navigation';
import { getBattleWorld } from '@/battleworld/layout';
import type { BattleLayout } from '@/battleworld/types';
import type { IslandTerrainPatch } from './IslandTerrainMath';
import type { GameEvents } from '@/shared/events';
import type { IWorldService, WorldFeature } from '@/shared/contracts/world';
import type { Saveable } from '@/shared/contracts/save';
import type { CaveSite } from '@/shared/contracts/caves';
import type { BiomeId, RegionId, Vec3 } from '@/shared/types';

interface LogicChunk {
  readonly cx: number;
  readonly cz: number;
  features: WorldFeature[];
}

const CHUNKS_PER_AXIS = WORLD_SIZE / CHUNK_SIZE;
const MIN_C = -CHUNKS_PER_AXIS / 2;
const MAX_C = CHUNKS_PER_AXIS / 2 - 1;
const keyOf = (cx: number, cz: number): string => `${cx},${cz}`;

/** World logic with no rendering dependency: terrain queries, chunk/feature lifecycle, clock, save state. */
export class WorldService implements IWorldService, Saveable {
  readonly saveId = 'world';
  readonly saveVersion = 1;
  readonly size = WORLD_SIZE;
  readonly halfSize = WORLD_HALF;
  readonly waterLevel = WATER_LEVEL;
  readonly clock: WorldClock;
  seed = DEFAULT_SEED;
  spawnPoint: Vec3 = { x: 0, y: 0, z: 0 };
  isReady = false;

  private sampler: TerrainSampler;
  private readonly chunks = new Map<string, LogicChunk>();
  private readonly featureIndex = new Map<string, WorldFeature>();
  private removed = new Set<string>();
  private discovered = new Set<RegionId>();
  private islandPatches: readonly IslandTerrainPatch[] = [];
  /** Deterministic settlements, roads and structures for the current seed. */
  layout: BattleLayout;
  /** Deterministic caves (walls/pads live in the structure layer; never saved). */
  readonly caves = new CaveService();
  /** Walkability, A* pathfinding, line of sight and terrain raycasts. */
  readonly navigation = new NavigationService(this);
  private allCaves: CaveSite[] = [];

  constructor(private readonly events?: EventBus<GameEvents>, seed = DEFAULT_SEED) {
    this.clock = new WorldClock(
      undefined,
      (hour, day) => this.events?.emit('world:hourChanged', { hour, day }),
      (day) => this.events?.emit('world:dayChanged', { day }),
    );
    this.seed = seed;
    this.sampler = new TerrainSampler(seed);
    const bw = getBattleWorld(seed);
    this.layout = bw.layout;
    this.sampler.setLayer(bw.layer);
    this.initCaves();
    this.spawnPoint = this.findSpawn();
  }

  /** Generates caves for the current sampler and installs their pads/walls before any chunk is meshed. */
  private initCaves(): void {
    this.allCaves = generateCaveSites(this.sampler);
    const layer = this.sampler.structureLayer;
    if (layer) installCaves(layer, this.allCaves);
    this.refreshActiveCaves();
  }

  /** Caves whose footprint island terrain overrides are dropped (structures are ignored there). */
  private refreshActiveCaves(): void {
    const t = this.sampler;
    const active = this.allCaves.filter((c) => {
      const { x0, z0, x1, z1 } = c.bounds;
      return ![[c.x, c.z], [x0, z0], [x1, z0], [x0, z1], [x1, z1], [c.entrance.x, c.entrance.z]].some(([x, z]) => t.touchesIslandOverlay(x as number, z as number));
    });
    this.caves.setSites(active);
    this.events?.emit('world:cavesChanged', { count: active.length });
  }

  get terrain(): TerrainSampler {
    return this.sampler;
  }

  // ---------- queries ----------
  getHeightAt(x: number, z: number): number {
    return this.sampler.heightAt(x, z);
  }
  getSlopeAt(x: number, z: number): number {
    return this.sampler.slopeAt(x, z);
  }

  /** Installs deterministic island patches into the sampler used by collision and chunk meshing. */
  setIslandPatches(patches: readonly IslandTerrainPatch[]): void {
    this.islandPatches = patches.map((patch) => ({ ...patch }));
    this.sampler.setIslandPatches(this.islandPatches);
    this.refreshActiveCaves();
    // Regenerate loaded feature lists against the new land/water surface as well as terrain.
    const loaded = [...this.chunks.values()].map(({ cx, cz }) => ({ cx, cz }));
    for (const chunk of loaded) this.unloadChunk(this.chunks.get(keyOf(chunk.cx, chunk.cz))!);
    for (const chunk of loaded) this.loadChunk(chunk.cx, chunk.cz);
  }
  getRegionAt(x: number, z: number): RegionId {
    return this.sampler.regionAt(x, z);
  }
  getBiomeAt(x: number, z: number): BiomeId {
    return this.sampler.biomeAt(x, z);
  }
  isWater(x: number, z: number): boolean {
    return this.sampler.heightAt(x, z) < WATER_LEVEL;
  }

  queryFeatures(x: number, z: number, radius: number, out: WorldFeature[] = []): WorldFeature[] {
    const c0x = Math.floor((x - radius) / CHUNK_SIZE);
    const c1x = Math.floor((x + radius) / CHUNK_SIZE);
    const c0z = Math.floor((z - radius) / CHUNK_SIZE);
    const c1z = Math.floor((z + radius) / CHUNK_SIZE);
    const r2 = radius * radius;
    for (let cx = c0x; cx <= c1x; cx++) {
      for (let cz = c0z; cz <= c1z; cz++) {
        const chunk = this.chunks.get(keyOf(cx, cz));
        if (!chunk) continue;
        for (const f of chunk.features) {
          const dx = f.x - x;
          const dz = f.z - z;
          if (dx * dx + dz * dz <= r2) out.push(f);
        }
      }
    }
    return out;
  }
  getFeature(id: string): WorldFeature | undefined {
    return this.featureIndex.get(id);
  }
  isFeatureRemoved(id: string): boolean {
    return this.removed.has(id);
  }
  removeFeature(id: string): boolean {
    const f = this.featureIndex.get(id);
    if (!f) return false;
    this.removed.add(id);
    this.featureIndex.delete(id);
    const chunk = this.chunks.get(keyOf(Math.floor(f.x / CHUNK_SIZE), Math.floor(f.z / CHUNK_SIZE)));
    if (chunk) chunk.features = chunk.features.filter((x) => x.id !== id);
    this.events?.emit('world:featureRemoved', { id });
    return true;
  }

  // ---------- exploration ----------
  /** Marks a region discovered. Returns true the first time. */
  discoverRegion(region: RegionId): boolean {
    if (this.discovered.has(region)) return false;
    this.discovered.add(region);
    return true;
  }
  get discoveredRegions(): readonly RegionId[] {
    return [...this.discovered];
  }

  // ---------- chunk lifecycle ----------
  get loadedChunkCount(): number {
    return this.chunks.size;
  }
  isChunkLoaded(cx: number, cz: number): boolean {
    return this.chunks.has(keyOf(cx, cz));
  }

  /**
   * Keep chunks within `radiusChunks` of (x, z) loaded. Loads at most `maxNew` per call
   * (nearest first) so streaming never spikes a frame. Returns number loaded.
   */
  loadAround(x: number, z: number, radiusChunks: number, maxNew = Infinity): number {
    const ccx = Math.floor(x / CHUNK_SIZE);
    const ccz = Math.floor(z / CHUNK_SIZE);
    const need: Array<{ cx: number; cz: number; d: number }> = [];
    const r2 = radiusChunks * radiusChunks;
    for (let cx = ccx - radiusChunks; cx <= ccx + radiusChunks; cx++) {
      for (let cz = ccz - radiusChunks; cz <= ccz + radiusChunks; cz++) {
        if (cx < MIN_C || cx > MAX_C || cz < MIN_C || cz > MAX_C) continue;
        const d = (cx - ccx) ** 2 + (cz - ccz) ** 2;
        if (d <= r2 && !this.chunks.has(keyOf(cx, cz))) need.push({ cx, cz, d });
      }
    }
    need.sort((a, b) => a.d - b.d);
    let loaded = 0;
    for (const n of need) {
      if (loaded >= maxNew) break;
      this.loadChunk(n.cx, n.cz);
      loaded++;
    }
    const keepR2 = (radiusChunks + 1.5) ** 2;
    for (const c of [...this.chunks.values()]) {
      if ((c.cx - ccx) ** 2 + (c.cz - ccz) ** 2 > keepR2) this.unloadChunk(c);
    }
    if (!this.isReady && this.chunks.has(keyOf(ccx, ccz))) {
      this.isReady = true;
      this.events?.emit('world:ready', { seed: this.seed });
    }
    return loaded;
  }

  private loadChunk(cx: number, cz: number): void {
    const features = generateChunkFeatures(this.sampler, cx, cz).filter((f) => !this.removed.has(f.id));
    const chunk: LogicChunk = { cx, cz, features };
    this.chunks.set(keyOf(cx, cz), chunk);
    for (const f of features) this.featureIndex.set(f.id, f);
    this.events?.emit('world:chunkLoaded', { cx, cz, features });
  }

  private unloadChunk(chunk: LogicChunk): void {
    for (const f of chunk.features) this.featureIndex.delete(f.id);
    this.chunks.delete(keyOf(chunk.cx, chunk.cz));
    this.events?.emit('world:chunkUnloaded', { cx: chunk.cx, cz: chunk.cz });
  }

  /** Current features of a loaded chunk (reflects removals). */
  getChunkFeatures(cx: number, cz: number): readonly WorldFeature[] | undefined {
    return this.chunks.get(keyOf(cx, cz))?.features;
  }

  // ---------- seed / spawn ----------
  /** Start a different world. Clears chunks, removals and discoveries. */
  reseed(seed: number): void {
    for (const c of [...this.chunks.values()]) this.unloadChunk(c);
    this.seed = seed >>> 0;
    this.sampler = new TerrainSampler(this.seed);
    const bw = getBattleWorld(this.seed);
    this.layout = bw.layout;
    this.sampler.setLayer(bw.layer);
    this.sampler.setIslandPatches(this.islandPatches);
    this.initCaves();
    this.removed = new Set();
    this.discovered = new Set();
    this.isReady = false;
    this.spawnPoint = this.findSpawn();
  }

  private findSpawn(): Vec3 {
    const a = { x: 0, z: 0 };
    for (let ring = 0; ring < 60; ring++) {
      const radius = ring * 6;
      const steps = Math.max(1, ring * 6);
      for (let i = 0; i < steps; i++) {
        const ang = (i / steps) * Math.PI * 2;
        const x = a.x + Math.cos(ang) * radius;
        const z = a.z + Math.sin(ang) * radius;
        const h = this.sampler.heightAt(x, z);
        if (h >= 2.5 && h <= 18 && this.sampler.regionAt(x, z) === 'verdant_expanse' && this.sampler.slopeAt(x, z) < 0.3 && !this.sampler.structureLayer?.coversFootprint(x, z, 4) && (this.sampler.structureLayer?.roadAt(x, z).distance ?? 99) > 3) {
          return { x, y: h, z };
        }
      }
    }
    return { x: 0, y: Math.max(this.sampler.heightAt(0, 0), 1), z: 0 };
  }

  // ---------- save ----------
  serialize(): unknown {
    return {
      seed: this.seed,
      hour: this.clock.hour,
      day: this.clock.day,
      removed: [...this.removed],
      discovered: [...this.discovered],
    };
  }
  deserialize(data: unknown): void {
    const d = (data ?? {}) as { seed?: number; hour?: number; day?: number; removed?: string[]; discovered?: RegionId[] };
    this.reseed(typeof d.seed === 'number' ? d.seed : DEFAULT_SEED);
    this.clock.setHour(typeof d.hour === 'number' ? d.hour : this.clock.hour);
    this.clock.day = typeof d.day === 'number' && d.day >= 1 ? Math.floor(d.day) : 1;
    this.removed = new Set(Array.isArray(d.removed) ? d.removed.filter((s) => typeof s === 'string') : []);
    this.discovered = new Set(Array.isArray(d.discovered) ? d.discovered : []);
  }
  reset(): void {
    this.removed = new Set();
    this.discovered = new Set();
    this.clock.reset();
  }
}
