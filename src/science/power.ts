import type { Vec3 } from '@/gameplay/contracts/types';
import type { BlueprintDef } from '@/gameplay/data/blueprints';
import type { Structure } from '@/gameplay/construction/construction';

export const DEFAULT_LINK = 14;
/** Below this satisfaction a powered station stops working entirely. */
export const MIN_OPERATING_POWER = 0.5;

export interface PowerEnv {
  /** 0..1 daylight strength at the hour of day. */
  daylight(): number;
  /** Wind speed in m/s near a position. */
  windMps(pos: Vec3): number;
  /** Whether fresh water flows close to a position. */
  hasFlowingWater(pos: Vec3): boolean;
  raining(pos: Vec3): boolean;
}

export interface GridNode { id: string; position: Vec3; blueprint: BlueprintDef; structure: Structure }

export interface GridReport {
  id: number;
  members: string[];
  supply: number;
  demand: number;
  /** Fraction of demand that can be met this instant (0..1). */
  satisfaction: number;
  storedCharge: number;
  capacity: number;
}

export interface PowerStructures {
  all(): readonly Structure[];
  blueprint(id: string): BlueprintDef | undefined;
  isLit(id: string): boolean;
}

/**
 * Settlement power grid. Structures with a `power` spec join a network when their wire reach
 * (pylons reach farthest) covers the gap to another element. Each network balances supply, demand
 * and battery charge independently. Pure logic: no rendering, fully unit-tested.
 */
export class PowerGrid {
  private reports: GridReport[] = [];
  private gridOf = new Map<string, number>();
  private charge = new Map<string, number>(); // structureId -> kW·s
  /** Set by technology: multiplies generator output. */
  outputMultiplier = 1;
  /** Set by hosts: fuel generators refund this share of idle burn. */
  readonly idleFuelRefund = 0.8;
  private dirty = true;

  constructor(private readonly structures: PowerStructures, private readonly env: PowerEnv) {}

  markDirty(): void { this.dirty = true; }

  nodes(): GridNode[] {
    const out: GridNode[] = [];
    for (const s of this.structures.all()) {
      if (!s.complete) continue;
      const bp = this.structures.blueprint(s.blueprintId);
      if (bp?.provides.power) out.push({ id: s.id, position: s.position, blueprint: bp, structure: s });
    }
    return out;
  }

  /** Instantaneous generation of one node in kW. */
  generation(n: GridNode): number {
    const out = n.blueprint.provides.power?.output;
    if (!out) return 0;
    const base = out.kw * this.outputMultiplier;
    switch (out.source) {
      case 'fuel': return n.structure.fuelSeconds > 0 ? base : 0;
      case 'water': return this.env.hasFlowingWater(n.position) ? base * (this.env.raining(n.position) ? 1.2 : 1) : 0;
      case 'wind': { const w = this.env.windMps(n.position); return base * Math.min(1, Math.max(0, (w - 1.5) / 8)); }
      case 'solar': return base * this.env.daylight() * (this.env.raining(n.position) ? 0.35 : 1);
    }
  }

  private link(n: GridNode): number { return n.blueprint.provides.power?.link ?? DEFAULT_LINK; }

  /** Rebuilds networks (union-find over link reach) and balances them for `dt` seconds. */
  update(dt: number): void {
    if (dt <= 0) return;
    const nodes = this.nodes();
    this.rebuild(nodes);
    for (const rep of this.reports) {
      const members = nodes.filter((n) => rep.members.includes(n.id));
      const gens = members.filter((m) => m.blueprint.provides.power?.output);
      const supply = gens.reduce((a, g) => a + this.generation(g), 0);
      const consumers = members.filter((m) => (m.blueprint.provides.power?.use ?? 0) > 0 && this.consumerWanted(m));
      const demand = consumers.reduce((a, c) => a + (c.blueprint.provides.power?.use ?? 0), 0);
      const batteries = members.filter((m) => (m.blueprint.provides.power?.storage ?? 0) > 0);
      const capacity = batteries.reduce((a, b) => a + (b.blueprint.provides.power?.storage ?? 0), 0);
      let stored = batteries.reduce((a, b) => a + (this.charge.get(b.id) ?? 0), 0);
      let satisfaction = demand <= 0 ? 1 : Math.min(1, supply / demand);
      if (demand > supply && stored > 0) {
        const need = (demand - supply) * dt;
        const take = Math.min(stored, need);
        stored -= take;
        satisfaction = Math.min(1, (supply + take / dt) / demand);
      } else if (supply > demand && capacity > 0) {
        stored = Math.min(capacity, stored + (supply - demand) * dt);
      }
      this.spreadCharge(batteries, stored, capacity);
      // Fuel generators burn less fuel when the network is lightly loaded.
      if (supply > 0) {
        const load = Math.min(1, demand / supply);
        for (const g of gens) {
          if (g.blueprint.provides.power?.output?.source === 'fuel' && g.structure.fuelSeconds > 0) {
            const cap = g.blueprint.provides.fuelCapacity ?? g.structure.fuelSeconds;
            g.structure.fuelSeconds = Math.min(cap, g.structure.fuelSeconds + dt * (1 - load) * this.idleFuelRefund);
          }
        }
      }
      rep.supply = supply; rep.demand = demand; rep.satisfaction = satisfaction; rep.storedCharge = stored; rep.capacity = capacity;
    }
  }

  /** Consumers that currently have work to do count towards demand; the host can refine this. */
  consumerActive: (structureId: string) => boolean = () => true;
  private consumerWanted(n: GridNode): boolean { return this.consumerActive(n.id); }

  private spreadCharge(batteries: GridNode[], stored: number, capacity: number): void {
    for (const b of batteries) {
      const share = capacity > 0 ? (b.blueprint.provides.power?.storage ?? 0) / capacity : 0;
      this.charge.set(b.id, stored * share);
    }
  }

  private rebuild(nodes: GridNode[]): void {
    const parent = nodes.map((_, i) => i);
    const find = (i: number): number => { while (parent[i] !== i) { parent[i] = parent[parent[i] as number] as number; i = parent[i] as number; } return i; };
    for (let i = 0; i < nodes.length; i++) {
      for (let j = i + 1; j < nodes.length; j++) {
        const a = nodes[i] as GridNode, b = nodes[j] as GridNode;
        const reach = Math.max(this.link(a), this.link(b));
        if (Math.hypot(a.position.x - b.position.x, a.position.z - b.position.z) <= reach) parent[find(i)] = find(j);
      }
    }
    const groups = new Map<number, string[]>();
    nodes.forEach((n, i) => { const r = find(i); const g = groups.get(r) ?? []; g.push(n.id); groups.set(r, g); });
    const old = new Map(this.reports.map((r) => [r.members.join('|'), r]));
    this.reports = []; this.gridOf.clear();
    let id = 1;
    for (const members of groups.values()) {
      const prior = old.get(members.join('|'));
      const rep: GridReport = prior ?? { id, members, supply: 0, demand: 0, satisfaction: 1, storedCharge: 0, capacity: 0 };
      rep.id = id++;
      this.reports.push(rep);
      for (const m of members) this.gridOf.set(m, rep.id);
    }
    this.dirty = false;
    // Drop charge of removed batteries.
    for (const k of [...this.charge.keys()]) if (!this.gridOf.has(k)) this.charge.delete(k);
  }

  getGrids(): readonly GridReport[] { return this.reports; }
  /** Fraction of demand met for the network a structure belongs to; 1 when it has no power need. */
  satisfactionFor(structureId: string): number {
    const g = this.gridOf.get(structureId);
    if (g === undefined) return 0;
    return this.reports.find((r) => r.id === g)?.satisfaction ?? 0;
  }
  isConnected(structureId: string): boolean {
    const g = this.gridOf.get(structureId);
    if (g === undefined) return false;
    const rep = this.reports.find((r) => r.id === g);
    return !!rep && rep.members.length > 1;
  }
  /** Gate used by ConstructionSystem: powered structures only operate when their network is live. */
  isOperational(structure: Structure, bp: BlueprintDef): boolean {
    const use = bp.provides.power?.use ?? 0;
    if (use <= 0) return true;
    if (this.dirty) this.rebuild(this.nodes());
    return this.satisfactionFor(structure.id) >= MIN_OPERATING_POWER && (this.reports.find((r) => r.members.includes(structure.id))?.supply ?? 0) + (this.reports.find((r) => r.members.includes(structure.id))?.storedCharge ?? 0) > 0;
  }

  totals(): { supply: number; demand: number; stored: number; capacity: number } {
    return this.reports.reduce((a, r) => ({ supply: a.supply + r.supply, demand: a.demand + r.demand, stored: a.stored + r.storedCharge, capacity: a.capacity + r.capacity }), { supply: 0, demand: 0, stored: 0, capacity: 0 });
  }

  serialize(): { charge: [string, number][] } { return { charge: [...this.charge.entries()] }; }
  restore(data: unknown): void {
    this.charge.clear();
    const list = (data as { charge?: unknown })?.charge;
    if (!Array.isArray(list)) return;
    for (const e of list) if (Array.isArray(e) && typeof e[0] === 'string' && typeof e[1] === 'number' && Number.isFinite(e[1]) && e[1] >= 0) this.charge.set(e[0], e[1]);
  }
}
