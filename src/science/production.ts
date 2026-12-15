import type { Vec3 } from '@/gameplay/contracts/types';
import type { BlueprintDef } from '@/gameplay/data/blueprints';
import type { RecipeDef } from '@/gameplay/data/recipes';
import type { Structure } from '@/gameplay/construction/construction';

export interface StockpileLike {
  count(item: string): number;
  add(item: string, qty: number): void;
  remove(item: string, qty: number): boolean;
}

export interface ProductionPorts {
  structures(): readonly Structure[];
  structure(id: string): Structure | undefined;
  blueprint(id: string): BlueprintDef | undefined;
  /** Fuel + power + completion gate. */
  isOperating(id: string): boolean;
  isFuelled(id: string): boolean;
  /** Power satisfaction 0..1 for powered machines. */
  powerSatisfaction(id: string): number;
  recipeUnlocked(recipeId: string): boolean;
  automationUnlocked(): boolean;
  /** Multiplier from technology, refinements and villager operators. */
  speedMultiplier(): number;
  nearFreshWater(pos: Vec3): boolean;
  emit?(type: 'production:completed' | 'passive:produced', payload: { structureId: string; recipeId?: string; itemId?: string; outputs: { itemId: string; count: number }[] }): void;
}

export type JobStatus = 'idle' | 'running' | 'locked' | 'no_station' | 'no_input' | 'unpowered' | 'no_fuel' | 'offline';

export interface MachineJob { structureId: string; recipeId: string; /** -1 = repeat forever */ cycles: number; progress: number; running: boolean }

export type SetJobResult = { ok: true } | { ok: false; reason: 'unknown_structure' | 'not_machine' | 'locked' | 'unknown_recipe' | 'recipe_locked' | 'wrong_station' | 'invalid_cycles' };

export const MAX_CYCLES = 999;

export class ProductionSystem {
  private jobs = new Map<string, MachineJob>();
  private passiveTimers = new Map<string, number>();
  private readonly recipes = new Map<string, RecipeDef>();
  /** Structures whose last cycle was blocked by what: for the UI. */
  private status = new Map<string, JobStatus>();

  constructor(recipes: readonly RecipeDef[], private readonly ports: ProductionPorts, private readonly stock: StockpileLike) {
    for (const r of recipes) this.recipes.set(r.id, r);
  }

  isMachine(structureId: string): boolean {
    const s = this.ports.structure(structureId);
    const bp = s && this.ports.blueprint(s.blueprintId);
    return !!s && s.complete && !!bp?.provides.machine && (bp.provides.stations?.length ?? 0) > 0;
  }

  /** Recipes a machine could run (station matches and the recipe is unlocked). */
  eligibleRecipes(structureId: string): RecipeDef[] {
    const s = this.ports.structure(structureId);
    const bp = s && this.ports.blueprint(s.blueprintId);
    if (!s || !bp?.provides.machine) return [];
    const stations = new Set(bp.provides.stations ?? []);
    return [...this.recipes.values()].filter((r) => stations.has(r.station) && this.ports.recipeUnlocked(r.id));
  }

  setJob(structureId: string, recipeId: string, cycles: number): SetJobResult {
    if (!this.ports.structure(structureId)) return { ok: false, reason: 'unknown_structure' };
    if (!this.isMachine(structureId)) return { ok: false, reason: 'not_machine' };
    if (!this.ports.automationUnlocked()) return { ok: false, reason: 'locked' };
    const r = this.recipes.get(recipeId);
    if (!r) return { ok: false, reason: 'unknown_recipe' };
    if (!this.ports.recipeUnlocked(recipeId)) return { ok: false, reason: 'recipe_locked' };
    const s = this.ports.structure(structureId) as Structure;
    const bp = this.ports.blueprint(s.blueprintId) as BlueprintDef;
    if (!(bp.provides.stations ?? []).includes(r.station)) return { ok: false, reason: 'wrong_station' };
    if (!Number.isInteger(cycles) || (cycles !== -1 && (cycles < 1 || cycles > MAX_CYCLES))) return { ok: false, reason: 'invalid_cycles' };
    this.clearJob(structureId);
    this.jobs.set(structureId, { structureId, recipeId, cycles, progress: 0, running: false });
    return { ok: true };
  }

  /** Stops a job and hands reserved inputs of an unfinished cycle back to the stockpile. */
  clearJob(structureId: string): boolean {
    const j = this.jobs.get(structureId);
    if (!j) return false;
    if (j.running) { const r = this.recipes.get(j.recipeId); if (r) for (const i of r.inputs) this.stock.add(i.itemId, i.count); }
    this.jobs.delete(structureId);
    this.status.delete(structureId);
    return true;
  }

  getJob(structureId: string): Readonly<MachineJob> | undefined { return this.jobs.get(structureId); }
  getJobs(): readonly MachineJob[] { return [...this.jobs.values()]; }
  getStatus(structureId: string): JobStatus { return this.jobs.has(structureId) ? (this.status.get(structureId) ?? 'idle') : 'idle'; }
  /** Seconds a cycle takes under current conditions. */
  cycleSeconds(structureId: string, recipeId: string): number | null {
    const r = this.recipes.get(recipeId);
    const s = this.ports.structure(structureId);
    const bp = s && this.ports.blueprint(s.blueprintId);
    if (!r || !bp?.provides.machine) return null;
    return r.craftSeconds / Math.max(0.05, bp.provides.machine.speed * this.ports.speedMultiplier());
  }

  /** Called when a structure disappears. */
  onStructureRemoved(structureId: string): void {
    this.clearJob(structureId);
    this.passiveTimers.delete(structureId);
  }

  update(dt: number): void {
    if (dt <= 0) return;
    for (const j of [...this.jobs.values()]) this.runJob(j, dt);
    this.runPassive(dt);
  }

  private runJob(j: MachineJob, dt: number): void {
    const s = this.ports.structure(j.structureId);
    const bp = s && this.ports.blueprint(s.blueprintId);
    const r = this.recipes.get(j.recipeId);
    if (!s || !bp || !r || !s.complete) { this.jobs.delete(j.structureId); this.status.delete(j.structureId); return; }
    if (!this.ports.automationUnlocked()) { this.status.set(j.structureId, 'locked'); return; }
    if (!this.ports.recipeUnlocked(j.recipeId)) { this.status.set(j.structureId, 'locked'); return; }
    if (!this.ports.isFuelled(j.structureId)) { this.status.set(j.structureId, 'no_fuel'); return; }
    const powered = (bp.provides.power?.use ?? 0) > 0;
    if (powered && !this.ports.isOperating(j.structureId)) { this.status.set(j.structureId, 'unpowered'); return; }
    if (!powered && !this.ports.isOperating(j.structureId)) { this.status.set(j.structureId, 'offline'); return; }
    if (!j.running) {
      if (r.inputs.some((i) => this.stock.count(i.itemId) < i.count)) { this.status.set(j.structureId, 'no_input'); return; }
      for (const i of r.inputs) this.stock.remove(i.itemId, i.count);
      j.running = true; j.progress = 0;
    }
    const power = powered ? Math.min(1, this.ports.powerSatisfaction(j.structureId)) : 1;
    j.progress += dt * (bp.provides.machine?.speed ?? 1) * this.ports.speedMultiplier() * power;
    this.status.set(j.structureId, 'running');
    if (j.progress < r.craftSeconds) return;
    for (const o of r.outputs) this.stock.add(o.itemId, o.count);
    this.ports.emit?.('production:completed', { structureId: j.structureId, recipeId: r.id, outputs: r.outputs.map((o) => ({ ...o })) });
    j.running = false; j.progress = 0;
    if (j.cycles > 0) j.cycles--;
    if (j.cycles === 0) { this.jobs.delete(j.structureId); this.status.delete(j.structureId); }
  }

  private runPassive(dt: number): void {
    for (const s of this.ports.structures()) {
      const bp = this.ports.blueprint(s.blueprintId);
      const p = bp?.provides.passive;
      if (!p || !s.complete) continue;
      const ok = p.needs === 'water' ? this.ports.nearFreshWater(s.position) : true;
      if (!ok) continue;
      const t = (this.passiveTimers.get(s.id) ?? 0) + dt;
      if (t < p.every) { this.passiveTimers.set(s.id, t); continue; }
      const cycles = Math.min(10, Math.floor(t / p.every));
      this.passiveTimers.set(s.id, t - cycles * p.every);
      this.stock.add(p.itemId, p.amount * cycles);
      this.ports.emit?.('passive:produced', { structureId: s.id, itemId: p.itemId, outputs: [{ itemId: p.itemId, count: p.amount * cycles }] });
    }
  }

  serialize(): { jobs: MachineJob[]; passive: [string, number][] } {
    return { jobs: [...this.jobs.values()].map((j) => ({ ...j })), passive: [...this.passiveTimers.entries()] };
  }

  restore(data: unknown): void {
    this.jobs.clear(); this.passiveTimers.clear(); this.status.clear();
    if (!data || typeof data !== 'object') return;
    const d = data as { jobs?: unknown; passive?: unknown };
    for (const e of Array.isArray(d.jobs) ? d.jobs : []) {
      if (!e || typeof e !== 'object') continue;
      const j = e as Partial<MachineJob>;
      if (typeof j.structureId !== 'string' || typeof j.recipeId !== 'string' || !this.recipes.has(j.recipeId)) continue;
      const cycles = typeof j.cycles === 'number' && Number.isInteger(j.cycles) ? j.cycles : 1;
      // A cycle in progress already consumed its inputs, so progress and the running flag are kept.
      const running = j.running === true;
      const progress = running && typeof j.progress === 'number' && Number.isFinite(j.progress) ? Math.max(0, j.progress) : 0;
      this.jobs.set(j.structureId, { structureId: j.structureId, recipeId: j.recipeId, cycles, progress, running });
    }
    for (const e of Array.isArray(d.passive) ? d.passive : []) if (Array.isArray(e) && typeof e[0] === 'string' && typeof e[1] === 'number' && Number.isFinite(e[1])) this.passiveTimers.set(e[0], Math.max(0, e[1]));
  }
}
