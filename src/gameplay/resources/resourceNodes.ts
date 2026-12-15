import type { EventSink, WorldQueryPort } from '../contracts/ports';
import { distance2D, type Bounds2, type StackSpec, type Vec3 } from '../contracts/types';
import type { ResourceNodeDef } from '../data/nodes';
import type { Inventory } from '../inventory/inventory';
import type { ItemRegistry } from '../inventory/items';
import { asArray, asNumber, asRecord, asString } from '../util/errors';
import { Rng, hash2 } from '../util/rng';

export const CELL_SIZE = 8;
export const GATHER_RANGE = 3.5;

export interface ResourceNode {
  id: string;
  defId: string;
  position: Vec3;
  hitsRemaining: number;
  /** Game-time (seconds) at which a depleted node regrows; null when not depleted. */
  respawnAt: number | null;
}

export type GatherResult =
  | { ok: true; depleted: boolean; yielded: StackSpec[]; toolBroke: boolean }
  | { ok: false; reason: 'unknown_node' | 'out_of_range' | 'depleted' | 'wrong_tool' | 'inventory_full' };

interface NodeOverride {
  hits: number;
  respawnAt: number | null;
}

export class ResourceNodeManager {
  private readonly defs = new Map<string, ResourceNodeDef>();
  private readonly nodes = new Map<string, ResourceNode>();
  private readonly cells = new Map<string, Set<string>>();
  private readonly depleted = new Set<string>();
  /** Persisted deviations from the freshly-generated state, keyed by node id (survive chunk unloads). */
  private readonly overrides = new Map<string, NodeOverride>();
  private gameTime = 0;
  private readonly rng: Rng;

  constructor(
    defs: readonly ResourceNodeDef[],
    private readonly items: ItemRegistry,
    private readonly world: WorldQueryPort,
    private readonly events: EventSink,
    private worldSeed: number,
  ) {
    for (const d of defs) this.defs.set(d.id, d);
    this.rng = new Rng(worldSeed ^ 0x5bd1e995);
  }

  /**
   * Switches the resource field to a new world's seed. Call after the world/save
   * reset and before loading the new world's chunks. Chunk population is then
   * deterministic for the selected seed and cannot reuse stale node positions.
   */
  reseed(seed: number): void {
    this.worldSeed = seed >>> 0;
    this.rng.setState(new Rng(this.worldSeed ^ 0x5bd1e995).getState());
    this.gameTime = 0;
    this.nodes.clear();
    this.cells.clear();
    this.depleted.clear();
    this.overrides.clear();
  }

  getDef(id: string): ResourceNodeDef {
    const d = this.defs.get(id);
    if (!d) throw new Error(`Unknown resource node def: ${id}`);
    return d;
  }

  /**
   * Deterministically generates nodes for every 8 m cell overlapping `bounds`.
   * Idempotent: cells already populated are skipped. Call when the world engine loads a chunk.
   */
  populateArea(bounds: Bounds2): number {
    let created = 0;
    const defList = [...this.defs.values()];
    const [cx0, cx1, cz0, cz1] = cellRange(bounds);
    for (let cx = cx0; cx <= cx1; cx++) {
      for (let cz = cz0; cz <= cz1; cz++) {
        defList.forEach((def, i) => {
          const id = `${def.id}@${cx},${cz}`;
          if (this.nodes.has(id)) return;
          const salt = this.worldSeed + i * 7919;
          const x = (cx + hash2(salt ^ 0x9e3779b9, cx, cz) / 4294967296) * CELL_SIZE;
          const z = (cz + hash2(salt ^ 0x7f4a7c15, cx, cz) / 4294967296) * CELL_SIZE;
          const density = def.density[this.world.getBiomeAt(x, z)] ?? 0;
          if (density <= 0 || hash2(salt, cx, cz) / 4294967296 >= density) return;
          const water = this.world.getWaterKindAt(x, z) !== 'none';
          if ((def.placement === 'water') !== water) return;
          const node: ResourceNode = {
            id, defId: def.id, position: { x, y: this.world.getHeightAt(x, z), z }, hitsRemaining: def.hits, respawnAt: null,
          };
          const ov = this.overrides.get(id);
          if (ov) {
            if (ov.respawnAt !== null && ov.respawnAt <= this.gameTime) this.overrides.delete(id);
            else {
              node.hitsRemaining = ov.hits;
              node.respawnAt = ov.respawnAt;
            }
          }
          this.addNode(node);
          created++;
        });
      }
    }
    return created;
  }

  /** Removes nodes in the area from memory (chunk unload). Their state stays in the override map. */
  unloadArea(bounds: Bounds2): number {
    let removed = 0;
    const [cx0, cx1, cz0, cz1] = cellRange(bounds);
    for (let cx = cx0; cx <= cx1; cx++) {
      for (let cz = cz0; cz <= cz1; cz++) {
        const key = `${cx},${cz}`;
        const ids = this.cells.get(key);
        if (!ids) continue;
        for (const id of [...ids]) {
          this.nodes.delete(id);
          this.depleted.delete(id);
          removed++;
        }
        this.cells.delete(key);
      }
    }
    return removed;
  }

  update(dt: number): void {
    this.gameTime += dt;
    for (const id of [...this.depleted]) {
      const n = this.nodes.get(id);
      if (!n || n.respawnAt === null || n.respawnAt > this.gameTime) continue;
      n.hitsRemaining = this.getDef(n.defId).hits;
      n.respawnAt = null;
      this.depleted.delete(id);
      this.overrides.delete(id);
    }
  }

  getNode(id: string): Readonly<ResourceNode> | undefined {
    return this.nodes.get(id);
  }

  getNodeCount(): number {
    return this.nodes.size;
  }

  getNodesNear(pos: Vec3, radius: number, includeDepleted = false): ResourceNode[] {
    const out: ResourceNode[] = [];
    const [cx0, cx1, cz0, cz1] = queryRange(pos.x - radius, pos.z - radius, pos.x + radius, pos.z + radius);
    for (let cx = cx0; cx <= cx1; cx++) {
      for (let cz = cz0; cz <= cz1; cz++) {
        for (const id of this.cells.get(`${cx},${cz}`) ?? []) {
          const n = this.nodes.get(id);
          if (!n || (!includeDepleted && n.respawnAt !== null)) continue;
          if (distance2D(n.position, pos) <= radius) out.push(n);
        }
      }
    }
    return out;
  }

  /** True if any non-depleted node lies inside the box (used to stop building on top of trees). */
  hasActiveNodeIn(minX: number, minZ: number, maxX: number, maxZ: number): boolean {
    const [cx0, cx1, cz0, cz1] = queryRange(minX, minZ, maxX, maxZ);
    for (let cx = cx0; cx <= cx1; cx++) {
      for (let cz = cz0; cz <= cz1; cz++) {
        for (const id of this.cells.get(`${cx},${cz}`) ?? []) {
          const n = this.nodes.get(id);
          if (!n || n.respawnAt !== null) continue;
          const { x, z } = n.position;
          if (x >= minX && x <= maxX && z >= minZ && z <= maxZ) return true;
        }
      }
    }
    return false;
  }

  /** One strike against a node. The full yield is granted on the strike that depletes it. */
  gather(nodeId: string, actorPos: Vec3, inv: Inventory): GatherResult {
    const node = this.nodes.get(nodeId);
    if (!node) return { ok: false, reason: 'unknown_node' };
    if (node.respawnAt !== null) return { ok: false, reason: 'depleted' };
    if (distance2D(node.position, actorPos) > GATHER_RANGE) return { ok: false, reason: 'out_of_range' };
    const def = this.getDef(node.defId);

    let power = 1;
    let toolSlot = -1;
    if (def.tool) {
      const best = inv.findBestTool(def.tool.kind);
      if (!best || best.tier < def.tool.minTier) return { ok: false, reason: 'wrong_tool' };
      power += best.tier;
      toolSlot = best.slot;
    }

    const willDeplete = node.hitsRemaining - power <= 0;
    if (willDeplete && !inv.canAddAll(def.yields.map((y) => ({ itemId: y.itemId, count: y.max })))) {
      return { ok: false, reason: 'inventory_full' };
    }

    node.hitsRemaining -= power;
    const toolBroke = toolSlot >= 0 ? inv.damageTool(toolSlot, 1) : false;
    const yielded: StackSpec[] = [];
    if (willDeplete) {
      for (const y of def.yields) {
        if (y.chance !== undefined && this.rng.next() >= y.chance) continue;
        const count = this.rng.int(y.min, y.max);
        if (count < 1) continue;
        inv.add(y.itemId, count);
        yielded.push({ itemId: y.itemId, count });
        this.events.emit('resource:gathered', { nodeId, nodeDefId: def.id, itemId: y.itemId, amount: count, position: { ...node.position } });
      }
      node.hitsRemaining = 0;
      node.respawnAt = this.gameTime + def.respawnSeconds;
      this.depleted.add(nodeId);
      this.events.emit('resource:depleted', { nodeId, nodeDefId: def.id });
    }
    this.overrides.set(nodeId, { hits: node.hitsRemaining, respawnAt: node.respawnAt });
    return { ok: true, depleted: willDeplete, yielded, toolBroke };
  }

  serialize(): { gameTime: number; rng: number; overrides: [string, number, number | null][] } {
    return {
      gameTime: this.gameTime,
      rng: this.rng.getState(),
      overrides: [...this.overrides.entries()].map(([id, o]) => [id, o.hits, o.respawnAt]),
    };
  }

  restore(data: unknown): void {
    const r = asRecord(data, 'resources');
    const gameTime = asNumber(r.gameTime, 'gameTime', 0);
    const rng = asNumber(r.rng, 'rng', 0);
    const next = new Map<string, NodeOverride>();
    for (const [i, e] of asArray(r.overrides, 'overrides').entries()) {
      const t = asArray(e, `overrides[${i}]`);
      next.set(asString(t[0], 'id'), {
        hits: asNumber(t[1], 'hits', 0),
        respawnAt: t[2] === null ? null : asNumber(t[2], 'respawnAt', 0),
      });
    }
    this.gameTime = gameTime;
    this.rng.setState(rng);
    this.overrides.clear();
    for (const [k, v] of next) this.overrides.set(k, v);
    // Reconcile nodes that are already loaded.
    this.depleted.clear();
    for (const n of this.nodes.values()) {
      const def = this.getDef(n.defId);
      const ov = this.overrides.get(n.id);
      n.hitsRemaining = ov ? ov.hits : def.hits;
      n.respawnAt = ov ? ov.respawnAt : null;
      if (n.respawnAt !== null) this.depleted.add(n.id);
    }
  }

  /** Registers every item referenced by node yields exists; used by data-integrity tests. */
  validateAgainst(): string[] {
    const errors: string[] = [];
    for (const d of this.defs.values()) for (const y of d.yields) if (!this.items.has(y.itemId)) errors.push(`${d.id}: unknown item ${y.itemId}`);
    return errors;
  }

  private addNode(node: ResourceNode): void {
    this.nodes.set(node.id, node);
    const key = `${Math.floor(node.position.x / CELL_SIZE)},${Math.floor(node.position.z / CELL_SIZE)}`;
    let set = this.cells.get(key);
    if (!set) this.cells.set(key, (set = new Set()));
    set.add(node.id);
    if (node.respawnAt !== null) this.depleted.add(node.id);
  }
}

function cellRange(b: Bounds2): [number, number, number, number] {
  return [Math.floor(b.minX / CELL_SIZE), Math.ceil(b.maxX / CELL_SIZE) - 1, Math.floor(b.minZ / CELL_SIZE), Math.ceil(b.maxZ / CELL_SIZE) - 1];
}

/** Inclusive cell range for point/box queries (a zero-size box still covers its own cell). */
function queryRange(minX: number, minZ: number, maxX: number, maxZ: number): [number, number, number, number] {
  return [Math.floor(minX / CELL_SIZE), Math.floor(maxX / CELL_SIZE), Math.floor(minZ / CELL_SIZE), Math.floor(maxZ / CELL_SIZE)];
}
