import type { EnvironmentPort, EventSink, WorldQueryPort } from '../contracts/ports';
import { clamp, type StackSpec, type Vec3 } from '../contracts/types';
import type { CropDef } from '../data/crops';
import type { Inventory } from '../inventory/inventory';
import { SaveDataError, asArray, asBool, asNumber, asRecord, asString } from '../util/errors';
import { Rng } from '../util/rng';
import type { ConstructionSystem } from '../construction/construction';
import type { UnlockQuery } from '../crafting/crafting';

export interface IrrigationQuery {
  /** 1 = normal moisture loss; <1 near irrigation channels. */
  getMoistureDrainMultiplier(pos: Vec3): number;
}

export interface PlotState {
  cropId: string | null;
  growth: number; // 0..1
  moisture: number; // 0..1
  fertility: number; // 0..1
  drySeconds: number;
  withered: boolean;
}

export type CropStage = 'empty' | 'seed' | 'sprout' | 'growing' | 'ripe' | 'withered';
export type FarmFailure =
  | 'unknown_plot' | 'plot_not_ready' | 'unknown_crop' | 'locked' | 'plot_occupied' | 'no_seed'
  | 'nothing_planted' | 'not_ripe' | 'no_water' | 'no_compost' | 'inventory_full' | 'not_withered';
export type FarmResult<T = object> = ({ ok: true } & T) | { ok: false; reason: FarmFailure };

export const MOISTURE_DRAIN_PER_SEC = 0.0008;
export const RAIN_MOISTURE_PER_SEC = 0.01;
export const WATER_AMOUNT = 0.7;
export const MIN_GROWTH_MOISTURE = 0.15;
export const WITHER_AFTER_DRY_SECONDS = 600;
export const HARVEST_FERTILITY_COST = 0.25;
export const FALLOW_REGEN_PER_SEC = 0.0002;

export class FarmingSystem {
  private readonly crops = new Map<string, CropDef>();
  private readonly plots = new Map<string, PlotState>();
  private readonly rng: Rng;

  constructor(
    defs: readonly CropDef[],
    private readonly construction: ConstructionSystem,
    private readonly world: WorldQueryPort,
    private readonly environment: EnvironmentPort,
    private readonly irrigation: IrrigationQuery,
    private readonly unlocks: UnlockQuery,
    private readonly events: EventSink,
    seed: number,
  ) {
    for (const d of defs) this.crops.set(d.id, d);
    this.rng = new Rng(seed ^ 0x2545f491);
  }

  /** Resets only the seeded harvest stream; plot state is managed by save reset/load. */
  reseed(seed: number): void {
    this.rng.setState(new Rng(seed ^ 0x2545f491).getState());
  }

  getCrop(id: string): CropDef | undefined {
    return this.crops.get(id);
  }

  getPlotState(plotId: string): Readonly<PlotState> | undefined {
    return this.plotFor(plotId, false) ?? undefined;
  }

  getStage(plotId: string): CropStage {
    const p = this.plots.get(plotId);
    if (!p || !p.cropId) return 'empty';
    if (p.withered) return 'withered';
    if (p.growth >= 1) return 'ripe';
    return p.growth < 0.25 ? 'seed' : p.growth < 0.6 ? 'sprout' : 'growing';
  }

  /** Plot ids of completed farm plots (including empty ones). */
  listPlotIds(): string[] {
    return this.construction.getAll().filter((s) => s.blueprintId === 'farm_plot' && s.complete).map((s) => s.id);
  }

  plant(plotId: string, cropId: string, inv: Inventory): FarmResult {
    const plot = this.plotFor(plotId, true);
    if (!plot) return { ok: false, reason: this.construction.getStructure(plotId) ? 'plot_not_ready' : 'unknown_plot' };
    const crop = this.crops.get(cropId);
    if (!crop) return { ok: false, reason: 'unknown_crop' };
    if (!this.unlocks.isCropUnlocked(cropId)) return { ok: false, reason: 'locked' };
    if (plot.cropId) return { ok: false, reason: 'plot_occupied' };
    if (!inv.remove(crop.seedItem, 1)) return { ok: false, reason: 'no_seed' };
    Object.assign(plot, { cropId, growth: 0, drySeconds: 0, withered: false });
    this.events.emit('crop:planted', { plotId, cropId });
    return { ok: true };
  }

  /** Raw watering used by villagers/automation: adds moisture without consuming items. */
  water(plotId: string, amount = WATER_AMOUNT): FarmResult {
    const plot = this.plotFor(plotId, true);
    if (!plot) return { ok: false, reason: this.construction.getStructure(plotId) ? 'plot_not_ready' : 'unknown_plot' };
    plot.moisture = clamp(plot.moisture + amount, 0, 1);
    return { ok: true };
  }

  /** Player watering: spends one charge from a water skin. */
  waterWithSkin(plotId: string, inv: Inventory): FarmResult {
    if (!this.plotFor(plotId, true)) return { ok: false, reason: this.construction.getStructure(plotId) ? 'plot_not_ready' : 'unknown_plot' };
    const skin = inv.findBestTool('container');
    if (!skin || !inv.useCharge(skin.slot)) return { ok: false, reason: 'no_water' };
    return this.water(plotId);
  }

  fertilize(plotId: string, inv: Inventory): FarmResult {
    const plot = this.plotFor(plotId, true);
    if (!plot) return { ok: false, reason: this.construction.getStructure(plotId) ? 'plot_not_ready' : 'unknown_plot' };
    if (!inv.remove('compost', 1)) return { ok: false, reason: 'no_compost' };
    plot.fertility = clamp(plot.fertility + 0.5, 0, 1);
    return { ok: true };
  }

  /** Harvests a ripe crop into `target` (player inventory or a storage chest). */
  harvest(plotId: string, target: Inventory): FarmResult<{ yields: StackSpec[] }> {
    const plot = this.plotFor(plotId, true);
    if (!plot) return { ok: false, reason: this.construction.getStructure(plotId) ? 'plot_not_ready' : 'unknown_plot' };
    if (!plot.cropId) return { ok: false, reason: 'nothing_planted' };
    if (plot.withered || plot.growth < 1) return { ok: false, reason: 'not_ripe' };
    const crop = this.crops.get(plot.cropId) as CropDef;
    const maxYields: StackSpec[] = [
      ...crop.produce.map((y) => ({ itemId: y.itemId, count: y.max })),
      { itemId: crop.seedItem, count: crop.seedReturn.max },
    ];
    if (!target.canAddAll(maxYields)) return { ok: false, reason: 'inventory_full' };
    const yields: StackSpec[] = [];
    for (const y of crop.produce) {
      const n = this.rng.int(y.min, y.max);
      if (n > 0) yields.push({ itemId: y.itemId, count: n });
    }
    yields.push({ itemId: crop.seedItem, count: this.rng.int(crop.seedReturn.min, crop.seedReturn.max) });
    for (const y of yields) target.add(y.itemId, y.count);
    // Poorly fertilized soil gives less: scale already applied via growth rate; the harvest drains fertility.
    plot.fertility = clamp(plot.fertility - HARVEST_FERTILITY_COST, 0, 1);
    Object.assign(plot, { cropId: null, growth: 0, drySeconds: 0, withered: false });
    this.events.emit('crop:harvested', { plotId, cropId: crop.id, yields: yields.map((y) => ({ ...y })) });
    return { ok: true, yields };
  }

  clearWithered(plotId: string): FarmResult {
    const plot = this.plotFor(plotId, true);
    if (!plot) return { ok: false, reason: this.construction.getStructure(plotId) ? 'plot_not_ready' : 'unknown_plot' };
    if (!plot.withered) return { ok: false, reason: 'not_withered' };
    Object.assign(plot, { cropId: null, growth: 0, drySeconds: 0, withered: false });
    return { ok: true };
  }

  /** Called when a structure is demolished/destroyed. */
  onStructureRemoved(structureId: string): void {
    this.plots.delete(structureId);
  }

  update(dt: number): void {
    if (dt <= 0) return;
    for (const id of this.listPlotIds()) {
      const plot = this.plots.get(id);
      if (!plot) continue;
      const pos = (this.construction.getStructure(id) as { position: Vec3 }).position;
      const drain = MOISTURE_DRAIN_PER_SEC * this.irrigation.getMoistureDrainMultiplier(pos);
      if (this.environment.isRainingAt(pos)) plot.moisture = clamp(plot.moisture + RAIN_MOISTURE_PER_SEC * dt, 0, 1);
      else plot.moisture = clamp(plot.moisture - drain * dt, 0, 1);

      if (!plot.cropId) {
        plot.fertility = clamp(plot.fertility + FALLOW_REGEN_PER_SEC * dt, 0, 1);
        continue;
      }
      if (plot.withered || plot.growth >= 1) continue;
      const crop = this.crops.get(plot.cropId) as CropDef;
      if (plot.moisture <= 0) {
        plot.drySeconds += dt;
        if (plot.drySeconds >= WITHER_AFTER_DRY_SECONDS) {
          plot.withered = true;
          this.events.emit('crop:withered', { plotId: id, cropId: crop.id });
          continue;
        }
      } else plot.drySeconds = 0;
      if (plot.moisture >= MIN_GROWTH_MOISTURE) {
        const biomeMult = crop.biomeGrowth[this.world.getBiomeAt(pos.x, pos.z)] ?? 1;
        plot.growth = Math.min(1, plot.growth + (dt / crop.growSeconds) * biomeMult * (0.5 + 0.5 * plot.fertility));
      }
    }
  }

  serialize(): { rng: number; plots: [string, PlotState][] } {
    return { rng: this.rng.getState(), plots: [...this.plots.entries()].map(([id, p]) => [id, { ...p }]) };
  }

  restore(data: unknown): void {
    const r = asRecord(data, 'farming');
    const rng = asNumber(r.rng, 'rng', 0);
    const next = new Map<string, PlotState>();
    for (const [i, e] of asArray(r.plots, 'plots').entries()) {
      const t = asArray(e, `plots[${i}]`);
      const p = asRecord(t[1], 'plot');
      const cropId = p.cropId === null ? null : asString(p.cropId, 'cropId');
      if (cropId !== null && !this.crops.has(cropId)) throw new SaveDataError(`unknown crop ${cropId}`);
      next.set(asString(t[0], 'plotId'), {
        cropId, growth: asNumber(p.growth, 'growth', 0, 1), moisture: asNumber(p.moisture, 'moisture', 0, 1),
        fertility: asNumber(p.fertility, 'fertility', 0, 1), drySeconds: asNumber(p.drySeconds, 'drySeconds', 0),
        withered: asBool(p.withered, 'withered'),
      });
    }
    this.rng.setState(rng);
    this.plots.clear();
    for (const [k, v] of next) this.plots.set(k, v);
  }

  /** Returns the plot state if the structure is a completed farm plot (creating default state if asked). */
  private plotFor(plotId: string, create: boolean): PlotState | null {
    const s = this.construction.getStructure(plotId);
    if (!s || s.blueprintId !== 'farm_plot' || !s.complete) return null;
    let p = this.plots.get(plotId);
    if (!p && create) {
      p = { cropId: null, growth: 0, moisture: 0, fertility: 0.8, drySeconds: 0, withered: false };
      this.plots.set(plotId, p);
    }
    return p ?? null;
  }
}
