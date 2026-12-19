import * as THREE from 'three';
import { CHUNK_SIZE } from '@/config/constants';
import { DecorationRenderer } from './DecorationRenderer';
import { generateChunkDecorations } from './Decorations';
import { FeatureRenderer } from './FeatureRenderer';
import { buildChunkGeometry, chunkMeshCounts, MAX_TERRAIN_LOD } from './TerrainMesher';
import type { WorldService } from './WorldService';

/** Tunables for distance-based detail, expressed in chunks. Updated live by the quality tier. */
export interface ChunkDetailConfig {
  /** Chunk-centre distance at which terrain switches from LOD 0 to LOD 1. */
  readonly lod1At: number;
  /** Chunk-centre distance at which terrain switches from LOD 1 to LOD 2. */
  readonly lod2At: number;
  /** Instanced features (trees, rocks) are hidden beyond this distance. */
  readonly featureRadius: number;
  /** Decorations exist only within this distance (0 disables them). */
  readonly decorationRadius: number;
  /** 0..1 deterministic thinning of decorations. */
  readonly decorationDensity: number;
}

export const DEFAULT_CHUNK_DETAIL: ChunkDetailConfig = { lod1At: 2.6, lod2At: 4.6, featureRadius: 5.5, decorationRadius: 1.6, decorationDensity: 1 };

/** Detail presets per quality tier (chunk radius is chosen by the graphics profile, not here). */
export function chunkDetailFor(tier: string): ChunkDetailConfig {
  switch (tier) {
    case 'low': return { lod1At: 1.6, lod2At: 2.6, featureRadius: 2.8, decorationRadius: 0.9, decorationDensity: 0.4 };
    case 'medium': return { lod1At: 2.4, lod2At: 4.0, featureRadius: 4.4, decorationRadius: 1.4, decorationDensity: 0.7 };
    default: return { lod1At: 3.0, lod2At: 5.0, featureRadius: 6.5, decorationRadius: 2.0, decorationDensity: 1 };
  }
}

export interface ChunkRenderStats {
  readonly builtChunks: number;
  readonly pendingChunks: number;
  readonly failedChunks: number;
  readonly lodCounts: readonly [number, number, number];
  readonly terrainTriangles: number;
  readonly featureInstances: number;
  readonly decorationInstances: number;
  /** Estimated GPU memory held by chunk geometry and instance buffers (bytes). */
  readonly estimatedGpuBytes: number;
  readonly lodRebuilds: number;
  readonly retries: number;
}

interface Built {
  terrain: THREE.Mesh;
  lod: number;
  features: THREE.Group | null;
  featureCount: number;
  deco: THREE.Group | null;
  decoCount: number;
}

interface QueueItem { cx: number; cz: number; notBefore: number }

const key = (cx: number, cz: number): string => `${cx},${cz}`;
const MAX_ATTEMPTS = 3;
/** Rough GPU bytes per terrain vertex (position + normal + colour, float32) and per instance (matrix + colour). */
const BYTES_PER_VERTEX = 36;
const BYTES_PER_INDEX = 4;
const BYTES_PER_INSTANCE = 64 + 12;

/** Turns logical chunks into meshes, within a per-frame time budget. */
export class ChunkRenderer {
  readonly root = new THREE.Group();
  /** Called when a chunk could not be built after every retry (the world stays walkable: collision is data-driven). */
  onChunkFailed: ((cx: number, cz: number, error: unknown) => void) | null = null;
  private readonly built = new Map<string, Built>();
  private queue: QueueItem[] = [];
  private readonly attempts = new Map<string, number>();
  private readonly failed = new Set<string>();
  private readonly terrainMaterial = new THREE.MeshLambertMaterial({ vertexColors: true });
  private readonly features: FeatureRenderer;
  private readonly decorations = new DecorationRenderer();
  private detail: ChunkDetailConfig = DEFAULT_CHUNK_DETAIL;
  private shadows: boolean;
  private tick = 0;
  private lastFocusKey = '';
  private lodRebuilds = 0;
  private retries = 0;

  constructor(private readonly world: WorldService, shadows: boolean) {
    this.features = new FeatureRenderer(shadows);
    this.root.name = 'chunks';
    this.shadows = shadows;
  }

  /** Live shadow toggle: updates future chunks and every already-built terrain/feature mesh. */
  setShadows(on: boolean): void {
    this.shadows = on;
    this.features.setShadows(on);
    this.root.traverse((o) => {
      if (!(o instanceof THREE.Mesh)) return;
      if (o.userData['terrain'] === true) o.receiveShadow = on;
      if (o.userData['shadowCaster'] === true) o.castShadow = on;
    });
  }

  /** Applies new detail distances; the next `process` call re-evaluates every built chunk. */
  setDetail(config: ChunkDetailConfig): void {
    this.detail = config;
    this.lastFocusKey = '';
  }
  get detailConfig(): ChunkDetailConfig {
    return this.detail;
  }

  get builtCount(): number {
    return this.built.size;
  }
  get pendingCount(): number {
    return this.queue.length;
  }
  get failedCount(): number {
    return this.failed.size;
  }
  isBuilt(cx: number, cz: number): boolean {
    return this.built.has(key(cx, cz));
  }
  lodOf(cx: number, cz: number): number | null {
    return this.built.get(key(cx, cz))?.lod ?? null;
  }

  enqueue(cx: number, cz: number): void {
    const k = key(cx, cz);
    this.failed.delete(k);
    this.attempts.delete(k);
    if (this.queue.some((q) => q.cx === cx && q.cz === cz)) return;
    this.queue.push({ cx, cz, notBefore: 0 });
  }

  remove(cx: number, cz: number): void {
    this.queue = this.queue.filter((q) => q.cx !== cx || q.cz !== cz);
    const k = key(cx, cz);
    this.attempts.delete(k);
    this.failed.delete(k);
    const b = this.built.get(k);
    if (!b) return;
    b.terrain.geometry.dispose();
    b.terrain.removeFromParent();
    if (b.features) this.features.disposeGroup(b.features);
    if (b.deco) this.decorations.disposeGroup(b.deco);
    this.built.delete(k);
  }

  /** Rebuild only the feature instances of a chunk (after a feature was removed). */
  refreshFeatures(cx: number, cz: number): void {
    const b = this.built.get(key(cx, cz));
    if (!b) return;
    if (b.features) this.features.disposeGroup(b.features);
    const built = this.buildFeatures(cx, cz);
    b.features = built.group;
    b.featureCount = built.count;
    this.lastFocusKey = ''; // re-apply distance culling to the new group
  }

  /** The LOD a chunk should have for a focus point, with hysteresis around the thresholds. */
  desiredLod(cx: number, cz: number, focusX: number, focusZ: number, current: number | null = null): number {
    const d = Math.hypot(cx + 0.5 - focusX / CHUNK_SIZE, cz + 0.5 - focusZ / CHUNK_SIZE);
    const h = current === null ? 0 : 0.35;
    const { lod1At, lod2At } = this.detail;
    // Moving to a coarser level needs `h` more distance than moving back to a finer one.
    if (current === 2) return d > lod2At - h ? 2 : d > lod1At - h ? 1 : 0;
    if (current === 1) return d > lod2At + h ? 2 : d > lod1At - h ? 1 : 0;
    if (current === 0) return d > lod2At + h ? 2 : d > lod1At + h ? 1 : 0;
    return d > lod2At ? 2 : d > lod1At ? 1 : 0;
  }

  /**
   * Build queued chunks until the budget (ms) is spent. At least one chunk per call. Pass Infinity to flush.
   * Also re-evaluates LOD, decorations and feature culling when the focus moved.
   */
  process(budgetMs: number, focusX: number, focusZ: number): number {
    this.tick++;
    const start = performance.now();
    this.refreshDetail(focusX, focusZ);
    if (this.queue.length === 0) return 0;
    const fx = focusX / CHUNK_SIZE;
    const fz = focusZ / CHUNK_SIZE;
    this.queue.sort((a, b) => (a.cx + 0.5 - fx) ** 2 + (a.cz + 0.5 - fz) ** 2 - ((b.cx + 0.5 - fx) ** 2 + (b.cz + 0.5 - fz) ** 2));
    let n = 0;
    let deferred = 0;
    while (this.queue.length > deferred && (n === 0 || performance.now() - start < budgetMs)) {
      const item = this.queue[deferred] as QueueItem;
      if (item.notBefore > this.tick && budgetMs !== Infinity) {
        deferred++;
        continue;
      }
      this.queue.splice(deferred, 1);
      const { cx, cz } = item;
      const k = key(cx, cz);
      if (!this.world.isChunkLoaded(cx, cz) || this.built.has(k)) continue;
      try {
        this.buildChunk(cx, cz, this.desiredLod(cx, cz, focusX, focusZ));
        this.attempts.delete(k);
        this.lastFocusKey = ''; // new chunk: apply distance culling / decorations on the next pass
        n++;
      } catch (error) {
        this.handleFailure(cx, cz, error, budgetMs === Infinity);
      }
    }
    return n;
  }

  private handleFailure(cx: number, cz: number, error: unknown, flushing: boolean): void {
    const k = key(cx, cz);
    const attempt = (this.attempts.get(k) ?? 0) + 1;
    this.attempts.set(k, attempt);
    if (attempt >= MAX_ATTEMPTS) {
      this.failed.add(k);
      this.onChunkFailed?.(cx, cz, error);
      return;
    }
    this.retries++;
    // Back off a few frames so one bad chunk cannot eat every frame's budget.
    this.queue.push({ cx, cz, notBefore: flushing ? 0 : this.tick + 8 * attempt });
  }

  private buildChunk(cx: number, cz: number, lod: number): void {
    const mesh = new THREE.Mesh(buildChunkGeometry(this.world.terrain, cx, cz, lod), this.terrainMaterial);
    mesh.position.set(cx * CHUNK_SIZE, 0, cz * CHUNK_SIZE);
    mesh.receiveShadow = this.shadows;
    mesh.userData['terrain'] = true;
    let features: { group: THREE.Group | null; count: number };
    try {
      features = this.buildFeatures(cx, cz);
    } catch (error) {
      mesh.geometry.dispose();
      throw error;
    }
    this.root.add(mesh);
    this.built.set(key(cx, cz), { terrain: mesh, lod, features: features.group, featureCount: features.count, deco: null, decoCount: 0 });
  }

  private buildFeatures(cx: number, cz: number): { group: THREE.Group | null; count: number } {
    const list = this.world.getChunkFeatures(cx, cz);
    if (!list || list.length === 0) return { group: null, count: 0 };
    const g = this.features.build(list);
    this.root.add(g);
    return { group: g, count: list.length };
  }

  /** LOD / decoration / feature-distance pass. Cheap: runs only when the focus crosses a quarter-chunk boundary. */
  private refreshDetail(focusX: number, focusZ: number): void {
    const fk = `${Math.floor((focusX / CHUNK_SIZE) * 4)},${Math.floor((focusZ / CHUNK_SIZE) * 4)}`;
    if (fk === this.lastFocusKey) return;
    this.lastFocusKey = fk;
    const { featureRadius, decorationRadius, decorationDensity } = this.detail;
    for (const [k, b] of this.built) {
      const [cx, cz] = k.split(',').map(Number) as [number, number];
      const d = Math.hypot(cx + 0.5 - focusX / CHUNK_SIZE, cz + 0.5 - focusZ / CHUNK_SIZE);
      if (b.features) b.features.visible = d <= featureRadius;
      const wantDeco = decorationRadius > 0 && d <= (b.deco ? decorationRadius + 0.6 : decorationRadius);
      if (wantDeco && !b.deco && this.world.isChunkLoaded(cx, cz)) {
        const items = generateChunkDecorations(this.world.terrain, cx, cz, decorationDensity);
        if (items.length > 0) {
          b.deco = this.decorations.build(items);
          b.decoCount = items.length;
          b.deco.position.set(0, 0, 0);
          this.root.add(b.deco);
        }
      } else if (!wantDeco && b.deco) {
        this.decorations.disposeGroup(b.deco);
        b.deco = null;
        b.decoCount = 0;
      }
      const want = this.desiredLod(cx, cz, focusX, focusZ, b.lod);
      if (want !== b.lod) this.rebuildTerrain(cx, cz, b, want);
    }
  }

  private rebuildTerrain(cx: number, cz: number, b: Built, lod: number): void {
    try {
      const next = buildChunkGeometry(this.world.terrain, cx, cz, lod);
      const old = b.terrain.geometry;
      b.terrain.geometry = next;
      old.dispose();
      b.lod = lod;
      this.lodRebuilds++;
    } catch {
      // Keep the existing (valid) mesh and try again the next time the focus moves.
    }
  }

  get stats(): ChunkRenderStats {
    const lodCounts: [number, number, number] = [0, 0, 0];
    let tris = 0;
    let bytes = 0;
    let features = 0;
    let decos = 0;
    for (const b of this.built.values()) {
      lodCounts[Math.min(MAX_TERRAIN_LOD, b.lod)]!++;
      const c = chunkMeshCounts(b.lod);
      tris += c.triangles;
      bytes += c.vertices * BYTES_PER_VERTEX + c.indices * BYTES_PER_INDEX;
      features += b.featureCount;
      decos += b.decoCount;
    }
    bytes += (features + decos) * BYTES_PER_INSTANCE;
    return {
      builtChunks: this.built.size, pendingChunks: this.queue.length, failedChunks: this.failed.size,
      lodCounts, terrainTriangles: tris, featureInstances: features, decorationInstances: decos,
      estimatedGpuBytes: bytes, lodRebuilds: this.lodRebuilds, retries: this.retries,
    };
  }

  clear(): void {
    for (const k of [...this.built.keys()]) {
      const [cx, cz] = k.split(',').map(Number) as [number, number];
      this.remove(cx, cz);
    }
    this.queue = [];
    this.attempts.clear();
    this.failed.clear();
    this.lastFocusKey = '';
  }

  dispose(): void {
    this.clear();
    this.terrainMaterial.dispose();
    this.features.dispose();
    this.decorations.dispose();
    this.root.removeFromParent();
  }
}
