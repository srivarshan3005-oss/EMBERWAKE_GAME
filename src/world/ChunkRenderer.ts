import * as THREE from 'three';
import { CHUNK_SIZE } from '@/config/constants';
import { FeatureRenderer } from './FeatureRenderer';
import { buildChunkGeometry } from './TerrainMesher';
import type { WorldService } from './WorldService';

interface Built {
  terrain: THREE.Mesh;
  features: THREE.Group | null;
}
const key = (cx: number, cz: number): string => `${cx},${cz}`;

/** Turns logical chunks into meshes, within a per-frame time budget. */
export class ChunkRenderer {
  readonly root = new THREE.Group();
  private readonly built = new Map<string, Built>();
  private queue: Array<{ cx: number; cz: number }> = [];
  private readonly terrainMaterial = new THREE.MeshLambertMaterial({ vertexColors: true });
  private readonly features: FeatureRenderer;

  constructor(private readonly world: WorldService, shadows: boolean) {
    this.features = new FeatureRenderer(shadows);
    this.root.name = 'chunks';
    this.shadows = shadows;
  }
  private shadows: boolean;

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

  get builtCount(): number {
    return this.built.size;
  }
  get pendingCount(): number {
    return this.queue.length;
  }

  enqueue(cx: number, cz: number): void {
    this.queue.push({ cx, cz });
  }

  remove(cx: number, cz: number): void {
    this.queue = this.queue.filter((q) => q.cx !== cx || q.cz !== cz);
    const b = this.built.get(key(cx, cz));
    if (!b) return;
    b.terrain.geometry.dispose();
    b.terrain.removeFromParent();
    if (b.features) this.features.disposeGroup(b.features);
    this.built.delete(key(cx, cz));
  }

  /** Rebuild only the feature instances of a chunk (after a feature was removed). */
  refreshFeatures(cx: number, cz: number): void {
    const b = this.built.get(key(cx, cz));
    if (!b) return;
    if (b.features) this.features.disposeGroup(b.features);
    b.features = this.buildFeatures(cx, cz);
  }

  /** Build queued chunks until the budget (ms) is spent. At least one chunk per call. Pass Infinity to flush. */
  process(budgetMs: number, focusX: number, focusZ: number): number {
    if (this.queue.length === 0) return 0;
    const fx = focusX / CHUNK_SIZE;
    const fz = focusZ / CHUNK_SIZE;
    this.queue.sort((a, b) => (a.cx + 0.5 - fx) ** 2 + (a.cz + 0.5 - fz) ** 2 - ((b.cx + 0.5 - fx) ** 2 + (b.cz + 0.5 - fz) ** 2));
    const start = performance.now();
    let n = 0;
    while (this.queue.length > 0 && (n === 0 || performance.now() - start < budgetMs)) {
      const { cx, cz } = this.queue.shift() as { cx: number; cz: number };
      if (!this.world.isChunkLoaded(cx, cz) || this.built.has(key(cx, cz))) continue;
      const mesh = new THREE.Mesh(buildChunkGeometry(this.world.terrain, cx, cz), this.terrainMaterial);
      mesh.position.set(cx * CHUNK_SIZE, 0, cz * CHUNK_SIZE);
      mesh.receiveShadow = this.shadows;
      mesh.userData['terrain'] = true;
      this.root.add(mesh);
      this.built.set(key(cx, cz), { terrain: mesh, features: this.buildFeatures(cx, cz) });
      n++;
    }
    return n;
  }

  private buildFeatures(cx: number, cz: number): THREE.Group | null {
    const list = this.world.getChunkFeatures(cx, cz);
    if (!list || list.length === 0) return null;
    const g = this.features.build(list);
    this.root.add(g);
    return g;
  }

  clear(): void {
    for (const k of [...this.built.keys()]) {
      const [cx, cz] = k.split(',').map(Number) as [number, number];
      this.remove(cx, cz);
    }
    this.queue = [];
  }

  dispose(): void {
    this.clear();
    this.terrainMaterial.dispose();
    this.features.dispose();
  }
}
