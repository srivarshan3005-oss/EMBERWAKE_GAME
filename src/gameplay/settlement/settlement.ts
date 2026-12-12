import type { EventSink } from '../contracts/ports';
import { distance2D, type StationId, type Vec3 } from '../contracts/types';
import type { StationQuery } from '../crafting/crafting';
import type { ConstructionSystem, Structure } from '../construction/construction';
import type { IrrigationQuery } from '../farming/farming';
import type { ShelterQuery } from '../survival/vitals';
import type { BlueprintDef } from '../data/blueprints';

export const STATION_RADIUS = 8;
export const IRRIGATED_DRAIN_MULTIPLIER = 0.4;

export interface SettlementStats {
  housing: number;
  storageSlots: number;
  comfort: number;
  defense: number;
  stations: ReadonlySet<StationId>;
  counts: Readonly<Record<string, number>>;
  structureCount: number;
}

export interface SettlementLevelDef {
  level: number;
  name: string;
  requirements: { label: string; met: (s: SettlementStats) => boolean }[];
}

const count = (s: SettlementStats, id: string): number => s.counts[id] ?? 0;

export const SETTLEMENT_LEVELS: readonly SettlementLevelDef[] = [
  { level: 1, name: 'Camp', requirements: [{ label: 'A campfire', met: (s) => count(s, 'campfire') >= 1 }] },
  { level: 2, name: 'Homestead', requirements: [
    { label: 'Housing for 2', met: (s) => s.housing >= 2 },
    { label: '20 storage slots', met: (s) => s.storageSlots >= 20 },
    { label: 'A farm plot', met: (s) => count(s, 'farm_plot') >= 1 },
  ] },
  { level: 3, name: 'Hamlet', requirements: [
    { label: 'Housing for 6', met: (s) => s.housing >= 6 },
    { label: 'A workbench', met: (s) => s.stations.has('workbench') },
    { label: 'A research table', met: (s) => s.stations.has('research_table') },
  ] },
  { level: 4, name: 'Village', requirements: [
    { label: 'Housing for 12', met: (s) => s.housing >= 12 },
    { label: '68 storage slots', met: (s) => s.storageSlots >= 68 },
    { label: 'A kiln or furnace', met: (s) => s.stations.has('kiln') || s.stations.has('furnace') },
    { label: '3 farm plots', met: (s) => count(s, 'farm_plot') >= 3 },
  ] },
  { level: 5, name: 'Town', requirements: [
    { label: 'Housing for 20', met: (s) => s.housing >= 20 },
    { label: 'A forge', met: (s) => s.stations.has('forge') },
    { label: 'A well', met: (s) => count(s, 'well') >= 1 },
    { label: 'A watchtower', met: (s) => count(s, 'watchtower') >= 1 },
    { label: 'A laboratory', met: (s) => s.stations.has('laboratory') },
  ] },
  { level: 6, name: 'Borough', requirements: [
    { label: 'Housing for 30', met: (s) => s.housing >= 30 },
    { label: 'A granary', met: (s) => count(s, 'granary') >= 1 },
    { label: 'A market hall', met: (s) => count(s, 'market_hall') >= 1 },
    { label: 'A greenhouse', met: (s) => count(s, 'greenhouse') >= 1 },
  ] },
  { level: 7, name: 'City', requirements: [
    { label: 'Housing for 45', met: (s) => s.housing >= 45 },
    { label: 'A field hospital', met: (s) => count(s, 'field_hospital') >= 1 },
    { label: 'A bridge crossing', met: (s) => count(s, 'bridge_crossing') >= 1 },
    { label: 'Three stone ramparts', met: (s) => count(s, 'stone_wall') >= 3 },
  ] },
  { level: 8, name: 'Industrial City', requirements: [
    { label: 'Housing for 60', met: (s) => s.housing >= 60 },
    { label: 'A generator shed', met: (s) => count(s, 'generator_shed') >= 1 },
    { label: 'Two power pylons', met: (s) => count(s, 'power_pylon') >= 2 },
    { label: 'A machine workshop', met: (s) => count(s, 'machine_workshop') >= 1 },
  ] },
  { level: 9, name: 'Metropolis', requirements: [
    { label: 'Housing for 80', met: (s) => s.housing >= 80 },
    { label: 'An observatory', met: (s) => count(s, 'observatory') >= 1 },
    { label: 'A watermill', met: (s) => count(s, 'watermill') >= 1 },
    { label: 'A solar array', met: (s) => count(s, 'solar_array') >= 1 },
    { label: '180 storage slots', met: (s) => s.storageSlots >= 180 },
  ] },
  { level: 10, name: 'Auren Commonwealth', requirements: [
    { label: 'Housing for 100', met: (s) => s.housing >= 100 },
    { label: 'A railway depot', met: (s) => count(s, 'rail_depot') >= 1 },
    { label: 'A civic monument', met: (s) => count(s, 'civic_monument') >= 1 },
    { label: 'An archive library', met: (s) => count(s, 'archive_library') >= 1 },
    { label: '35 completed structures', met: (s) => s.structureCount >= 35 },
  ] },
];

export class SettlementSystem implements ShelterQuery, StationQuery, IrrigationQuery {
  private level = 0;
  private stats: SettlementStats = emptyStats();

  constructor(
    private readonly construction: ConstructionSystem,
    private readonly events: EventSink,
  ) {}

  getLevel(): number {
    return this.level;
  }

  getLevelName(): string {
    return this.level === 0 ? 'Wilderness' : (SETTLEMENT_LEVELS[this.level - 1] as SettlementLevelDef).name;
  }

  /** Checklist for the NEXT level (empty when at the maximum). */
  getNextLevelProgress(): { level: number; name: string; requirements: { label: string; met: boolean }[] } | null {
    const next = SETTLEMENT_LEVELS[this.level];
    if (!next) return null;
    return { level: next.level, name: next.name, requirements: next.requirements.map((r) => ({ label: r.label, met: r.met(this.stats) })) };
  }

  getStats(): SettlementStats {
    return this.stats;
  }

  /** Population cap for Claude 3's villager system. */
  getHousingCapacity(): number {
    return this.stats.housing;
  }

  /** Recomputes stats and levels. Call after structures complete/are removed. Levels never go down. */
  refresh(): void {
    this.stats = this.computeStats();
    while (this.level < SETTLEMENT_LEVELS.length) {
      const next = SETTLEMENT_LEVELS[this.level] as SettlementLevelDef;
      if (!next.requirements.every((r) => r.met(this.stats))) break;
      this.level = next.level;
      this.events.emit('settlement:leveled', { level: next.level, name: next.name });
    }
  }

  hasStation(station: StationId): boolean {
    if (station === 'hand') return true;
    return this.construction.getAll().some((s) => this.provides(s, (bp) => bp.provides.stations?.includes(station) === true) && this.construction.isLit(s.id));
  }

  getAvailableStations(pos: Vec3): ReadonlySet<StationId> {
    const out = new Set<StationId>(['hand']);
    for (const s of this.construction.getAll()) {
      if (!s.complete || !this.construction.isLit(s.id) || distance2D(s.position, pos) > STATION_RADIUS) continue;
      for (const st of this.bp(s).provides.stations ?? []) out.add(st);
    }
    return out;
  }

  getWarmthBonusC(pos: Vec3): number {
    let best = 0;
    for (const s of this.construction.getAll()) {
      const w = this.bp(s).provides.warmth;
      if (!w || !s.complete || !this.construction.isLit(s.id)) continue;
      const d = distance2D(s.position, pos);
      if (d > w.radius) continue;
      best = Math.max(best, w.bonusC * (1 - 0.5 * (d / w.radius)));
    }
    return best;
  }

  isSheltered(pos: Vec3): boolean {
    return this.construction.getAll().some((s) => {
      const r = this.bp(s).provides.shelterRadius;
      return s.complete && r !== undefined && distance2D(s.position, pos) <= r;
    });
  }

  getMoistureDrainMultiplier(pos: Vec3): number {
    const irrigated = this.construction.getAll().some((s) => {
      const r = this.bp(s).provides.irrigationRadius;
      return s.complete && r !== undefined && distance2D(s.position, pos) <= r;
    });
    return irrigated ? IRRIGATED_DRAIN_MULTIPLIER : 1;
  }

  isNearWaterSource(pos: Vec3): boolean {
    return this.construction.getAll().some((s) => {
      const r = this.bp(s).provides.waterSourceRadius;
      return s.complete && r !== undefined && distance2D(s.position, pos) <= r;
    });
  }

  /** Item totals across every storage structure (for UI and for villager logistics). */
  getStockpile(): Map<string, number> {
    const totals = new Map<string, number>();
    for (const s of this.construction.getAll()) {
      if (!s.storage) continue;
      for (const slot of s.storage.getSlots()) if (slot) totals.set(slot.itemId, (totals.get(slot.itemId) ?? 0) + slot.count);
    }
    return totals;
  }

  /** First storage structure holding `itemId`, if any. */
  findStorageWith(itemId: string): Structure | null {
    return this.construction.getAll().find((s) => s.storage?.has(itemId)) ?? null;
  }

  private computeStats(): SettlementStats {
    const counts: Record<string, number> = {};
    const stations = new Set<StationId>();
    let housing = 0, storageSlots = 0, comfort = 0, defense = 0, structureCount = 0;
    for (const s of this.construction.getAll()) {
      if (!s.complete) continue;
      const p = this.bp(s).provides;
      structureCount++;
      counts[s.blueprintId] = (counts[s.blueprintId] ?? 0) + 1;
      housing += p.housing ?? 0;
      storageSlots += p.storageSlots ?? 0;
      comfort += p.comfort ?? 0;
      defense += p.defense ?? 0;
      for (const st of p.stations ?? []) stations.add(st);
    }
    return { housing, storageSlots, comfort, defense, stations, counts, structureCount };
  }

  private bp(s: Structure): BlueprintDef {
    return this.construction.getBlueprint(s.blueprintId) as BlueprintDef;
  }

  private provides(s: Structure, pred: (bp: BlueprintDef) => boolean): boolean {
    return s.complete && pred(this.bp(s));
  }

  serialize(): { level: number } {
    return { level: this.level };
  }

  /** Level is a high-water mark; stats are recomputed from restored structures. */
  restore(data: unknown): void {
    const level = (data as { level?: unknown } | null)?.level;
    if (typeof level !== 'number' || !Number.isInteger(level) || level < 0 || level > SETTLEMENT_LEVELS.length) {
      throw new Error('Invalid gameplay save data: settlement.level');
    }
    this.level = level;
    this.stats = this.computeStats();
  }
}

function emptyStats(): SettlementStats {
  return { housing: 0, storageSlots: 0, comfort: 0, defense: 0, stations: new Set(), counts: {}, structureCount: 0 };
}
