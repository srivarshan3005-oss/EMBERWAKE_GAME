import type { EventSink, WorldQueryPort } from '../contracts/ports';
import type { StackSpec, Vec3 } from '../contracts/types';
import type { BlueprintDef } from '../data/blueprints';
import { Inventory } from '../inventory/inventory';
import type { ItemRegistry } from '../inventory/items';
import { SaveDataError, asArray, asBool, asNumber, asRecord, asString } from '../util/errors';

export interface Structure {
  id: string;
  blueprintId: string;
  position: Vec3;
  rotationY: number;
  complete: boolean;
  workDone: number;
  hp: number;
  /** Remaining burn time for fuelled structures (campfire, kiln, furnace, forge). */
  fuelSeconds: number;
  storage?: Inventory;
}

export type PlaceFailure =
  | 'unknown_blueprint' | 'locked' | 'insufficient_materials' | 'not_buildable'
  | 'too_steep' | 'overlaps_structure' | 'blocked_by_resource';

export type PlaceResult = { ok: true; structure: Structure } | { ok: false; reason: PlaceFailure };
export type WorkResult = { ok: true; completed: boolean } | { ok: false; reason: 'unknown_structure' | 'already_complete' };
export type FuelResult = { ok: true; addedSeconds: number } | { ok: false; reason: 'unknown_structure' | 'not_fuelled' | 'not_complete' | 'no_fuel_item' | 'tank_full' };
export type DemolishResult = { ok: true } | { ok: false; reason: 'unknown_structure' | 'storage_not_empty' | 'inventory_full' };

export const MAX_SLOPE = 1.2;
export const DEMOLISH_REFUND_COMPLETE = 0.6;
export const DEMOLISH_REFUND_INCOMPLETE = 0.9;

export interface Aabb {
  minX: number;
  minZ: number;
  maxX: number;
  maxZ: number;
}

export function footprintAabb(pos: Vec3, rotationY: number, w: number, d: number): Aabb {
  const c = Math.abs(Math.cos(rotationY));
  const s = Math.abs(Math.sin(rotationY));
  const hx = (c * w + s * d) / 2;
  const hz = (s * w + c * d) / 2;
  return { minX: pos.x - hx, maxX: pos.x + hx, minZ: pos.z - hz, maxZ: pos.z + hz };
}

function overlaps(a: Aabb, b: Aabb): boolean {
  return a.minX < b.maxX - 0.05 && a.maxX > b.minX + 0.05 && a.minZ < b.maxZ - 0.05 && a.maxZ > b.minZ + 0.05;
}

export class ConstructionSystem {
  /** Fuel-efficiency research lowers the burn rate of every fuelled structure (1 = baseline). */
  fuelBurnMultiplier = 1;
  /** Optional extra gate, e.g. powered stations that stop working when the grid is dark. */
  private operationalGate: ((structure: Structure, blueprint: BlueprintDef) => boolean) | null = null;
  private readonly blueprints = new Map<string, BlueprintDef>();
  private readonly structures = new Map<string, Structure>();
  private nextId = 1;

  constructor(
    defs: readonly BlueprintDef[],
    private readonly items: ItemRegistry,
    private readonly world: WorldQueryPort,
    private readonly events: EventSink,
    private readonly isUnlocked: (blueprintId: string) => boolean,
    /** True if a live resource node sits inside the box (supplied by the module wiring). */
    private readonly hasResourceIn: (box: Aabb) => boolean,
    private readonly storageOwnerPrefix = 'storage',
    private readonly onInventoryChange?: (owner: string, itemId: string, delta: number, total: number) => void,
  ) {
    for (const d of defs) this.blueprints.set(d.id, d);
  }

  getBlueprint(id: string): BlueprintDef | undefined {
    return this.blueprints.get(id);
  }

  listBlueprints(): BlueprintDef[] {
    return [...this.blueprints.values()];
  }

  listUnlockedBlueprints(): BlueprintDef[] {
    return this.listBlueprints().filter((b) => this.isUnlocked(b.id));
  }

  getStructure(id: string): Structure | undefined {
    return this.structures.get(id);
  }

  getAll(): readonly Structure[] {
    return [...this.structures.values()];
  }

  getStructuresNear(pos: Vec3, radius: number): Structure[] {
    return this.getAll().filter((s) => Math.hypot(s.position.x - pos.x, s.position.z - pos.z) <= radius);
  }

  getStorage(structureId: string): Inventory | null {
    const s = this.structures.get(structureId);
    return s && s.complete && s.storage ? s.storage : null;
  }

  /** Dry-run of placement validation; place() uses exactly this. */
  validatePlacement(blueprintId: string, x: number, z: number, rotationY = 0): PlaceFailure | null {
    const bp = this.blueprints.get(blueprintId);
    if (!bp) return 'unknown_blueprint';
    if (!this.isUnlocked(blueprintId)) return 'locked';
    const y = this.world.getHeightAt(x, z);
    const box = footprintAabb({ x, y, z }, rotationY, bp.footprint.w, bp.footprint.d);
    const samples: [number, number][] = [
      [x, z], [box.minX, box.minZ], [box.minX, box.maxZ], [box.maxX, box.minZ], [box.maxX, box.maxZ],
    ];
    let lo = Infinity;
    let hi = -Infinity;
    for (const [sx, sz] of samples) {
      if (!this.world.isBuildable(sx, sz)) return 'not_buildable';
      const h = this.world.getHeightAt(sx, sz);
      lo = Math.min(lo, h);
      hi = Math.max(hi, h);
    }
    if (hi - lo > MAX_SLOPE) return 'too_steep';
    for (const other of this.structures.values()) {
      const ob = this.blueprints.get(other.blueprintId);
      if (ob && overlaps(box, footprintAabb(other.position, other.rotationY, ob.footprint.w, ob.footprint.d))) return 'overlaps_structure';
    }
    if (this.hasResourceIn(box)) return 'blocked_by_resource';
    return null;
  }

  /** Validates, consumes the full material cost immediately, and creates a construction site. */
  place(blueprintId: string, x: number, z: number, rotationY: number, inv: Inventory): PlaceResult {
    const failure = this.validatePlacement(blueprintId, x, z, rotationY);
    if (failure) return { ok: false, reason: failure };
    const bp = this.blueprints.get(blueprintId) as BlueprintDef;
    if (!inv.hasAll(bp.cost)) return { ok: false, reason: 'insufficient_materials' };
    inv.removeAll(bp.cost);
    const structure: Structure = {
      id: `s${this.nextId++}`, blueprintId, position: { x, y: this.world.getHeightAt(x, z), z }, rotationY,
      complete: false, workDone: 0, hp: 1, fuelSeconds: 0,
    };
    this.structures.set(structure.id, structure);
    this.events.emit('structure:placed', { structureId: structure.id, blueprintId, position: { ...structure.position } });
    return { ok: true, structure };
  }

  /** Adds build work from any worker (player action, villager job). Completes the structure when full. */
  addWork(structureId: string, amount: number): WorkResult {
    const s = this.structures.get(structureId);
    if (!s) return { ok: false, reason: 'unknown_structure' };
    if (s.complete) return { ok: false, reason: 'already_complete' };
    const bp = this.blueprints.get(s.blueprintId) as BlueprintDef;
    s.workDone = Math.min(bp.buildWork, s.workDone + Math.max(0, amount));
    s.hp = Math.max(1, Math.round((s.workDone / bp.buildWork) * bp.maxHp));
    this.events.emit('structure:workProgress', { structureId, workDone: s.workDone, requiredWork: bp.buildWork });
    if (s.workDone < bp.buildWork) return { ok: true, completed: false };
    s.complete = true;
    s.hp = bp.maxHp;
    if (bp.provides.storageSlots) s.storage = this.makeStorage(s.id, bp.provides.storageSlots);
    this.events.emit('structure:completed', { structureId: s.id, blueprintId: s.blueprintId, position: { ...s.position } });
    return { ok: true, completed: true };
  }

  /** Burns one fuel item from the inventory into a fuelled structure. */
  addFuel(structureId: string, inv: Inventory): FuelResult {
    const s = this.structures.get(structureId);
    if (!s) return { ok: false, reason: 'unknown_structure' };
    const bp = this.blueprints.get(s.blueprintId) as BlueprintDef;
    const cap = bp.provides.fuelCapacity;
    if (!cap) return { ok: false, reason: 'not_fuelled' };
    if (!s.complete) return { ok: false, reason: 'not_complete' };
    // Prefer the weakest fuel the player holds so charcoal is not wasted on a campfire.
    const fuels = this.items.all().filter((i) => i.fuelSeconds && inv.has(i.id)).sort((a, b) => (a.fuelSeconds ?? 0) - (b.fuelSeconds ?? 0));
    const fuel = fuels[0];
    if (!fuel) return { ok: false, reason: 'no_fuel_item' };
    const secs = fuel.fuelSeconds as number;
    if (s.fuelSeconds + secs > cap + secs * 0.5) return { ok: false, reason: 'tank_full' };
    inv.remove(fuel.id, 1);
    const before = s.fuelSeconds;
    s.fuelSeconds = Math.min(cap, s.fuelSeconds + secs);
    if (before <= 0) {
      for (const station of bp.provides.stations ?? []) this.events.emit('station:lit', { structureId: s.id, station });
    }
    return { ok: true, addedSeconds: s.fuelSeconds - before };
  }

  /** Installs a predicate that must also hold for a structure to count as operating. */
  setOperationalGate(gate: ((structure: Structure, blueprint: BlueprintDef) => boolean) | null): void {
    this.operationalGate = gate;
  }

  isLit(structureId: string): boolean {
    const s = this.structures.get(structureId);
    if (!s || !s.complete) return false;
    const bp = this.blueprints.get(s.blueprintId) as BlueprintDef;
    if (bp.provides.fuelCapacity && s.fuelSeconds <= 0) return false;
    return this.operationalGate ? this.operationalGate(s, bp) : true;
  }

  damage(structureId: string, amount: number): void {
    const s = this.structures.get(structureId);
    if (!s || amount <= 0) return;
    s.hp -= amount;
    if (s.hp <= 0) {
      // Destroyed structures lose their contents; callers that care should empty storage first.
      this.structures.delete(structureId);
      this.events.emit('structure:demolished', { structureId, blueprintId: s.blueprintId });
    } else this.events.emit('structure:damaged', { structureId, hp: s.hp });
  }

  demolish(structureId: string, inv: Inventory): DemolishResult {
    const s = this.structures.get(structureId);
    if (!s) return { ok: false, reason: 'unknown_structure' };
    if (s.storage && !s.storage.isEmpty()) return { ok: false, reason: 'storage_not_empty' };
    const bp = this.blueprints.get(s.blueprintId) as BlueprintDef;
    const ratio = s.complete ? DEMOLISH_REFUND_COMPLETE : DEMOLISH_REFUND_INCOMPLETE;
    const refund: StackSpec[] = bp.cost
      .map((c) => ({ itemId: c.itemId, count: Math.floor(c.count * ratio) }))
      .filter((c) => c.count > 0);
    if (!inv.canAddAll(refund)) return { ok: false, reason: 'inventory_full' };
    for (const r of refund) inv.add(r.itemId, r.count);
    this.structures.delete(structureId);
    this.events.emit('structure:demolished', { structureId, blueprintId: s.blueprintId });
    return { ok: true };
  }

  update(dt: number): void {
    if (dt <= 0) return;
    for (const s of this.structures.values()) {
      if (s.complete && s.fuelSeconds > 0) s.fuelSeconds = Math.max(0, s.fuelSeconds - dt * this.fuelBurnMultiplier);
    }
  }

  serialize(): unknown {
    return {
      nextId: this.nextId,
      structures: this.getAll().map((s) => ({
        id: s.id, blueprintId: s.blueprintId, position: s.position, rotationY: s.rotationY, complete: s.complete,
        workDone: s.workDone, hp: s.hp, fuelSeconds: s.fuelSeconds, storage: s.storage ? s.storage.serialize() : null,
      })),
    };
  }

  restore(data: unknown, warnings?: string[]): void {
    const r = asRecord(data, 'construction');
    const nextId = asNumber(r.nextId, 'nextId', 1);
    const next = new Map<string, Structure>();
    for (const [i, e] of asArray(r.structures, 'structures').entries()) {
      const o = asRecord(e, `structures[${i}]`);
      const blueprintId = asString(o.blueprintId, 'blueprintId');
      const bp = this.blueprints.get(blueprintId);
      if (!bp) {
        warnings?.push(`dropped structure of unknown blueprint "${blueprintId}"`);
        continue;
      }
      const pos = asRecord(o.position, 'position');
      const s: Structure = {
        id: asString(o.id, 'id'), blueprintId,
        position: { x: asNumber(pos.x, 'x'), y: asNumber(pos.y, 'y'), z: asNumber(pos.z, 'z') },
        rotationY: asNumber(o.rotationY, 'rotationY'), complete: asBool(o.complete, 'complete'),
        workDone: asNumber(o.workDone, 'workDone', 0), hp: asNumber(o.hp, 'hp', 0), fuelSeconds: asNumber(o.fuelSeconds, 'fuelSeconds', 0),
      };
      if (next.has(s.id)) throw new SaveDataError(`duplicate structure id ${s.id}`);
      if (s.complete && bp.provides.storageSlots) {
        s.storage = this.makeStorage(s.id, bp.provides.storageSlots);
        if (o.storage !== null && o.storage !== undefined) s.storage.restore(o.storage, warnings);
      }
      next.set(s.id, s);
    }
    this.nextId = nextId;
    this.structures.clear();
    for (const [k, v] of next) this.structures.set(k, v);
  }

  private makeStorage(structureId: string, slots: number): Inventory {
    const owner = `${this.storageOwnerPrefix}:${structureId}`;
    return new Inventory(owner, slots, this.items, (itemId, delta, total) => this.onInventoryChange?.(owner, itemId, delta, total));
  }
}
