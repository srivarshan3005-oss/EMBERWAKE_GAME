import type { CivDeps } from '../../src/civilization/context';
import type { CivilizationEvents, ConstructionSiteRef, FarmPlotRef, ResourceNodeRef } from '../../src/civilization/ports';
import type { Vec3 } from '../../src/civilization/types';

export class FakeWorld {
  nodes = new Map<string, ResourceNodeRef & { left: number }>();
  blocked: (p: Vec3) => boolean = () => false;
  isWalkable = (p: Vec3) => !this.blocked(p);
  groundHeightAt = () => 0;
  findNearestResource = (kind: string, from: Vec3) => {
    let best: ResourceNodeRef | null = null, bd = Infinity;
    for (const n of this.nodes.values()) {
      if (n.kind !== kind || n.left <= 0) continue;
      const d = Math.hypot(n.position.x - from.x, n.position.z - from.z);
      if (d < bd) { bd = d; best = n; }
    }
    return best;
  };
  harvestNode = (id: string, amount: number) => {
    const n = this.nodes.get(id);
    if (!n) return 0;
    const got = Math.min(n.left, amount);
    n.left -= got;
    return got;
  };
  addNode(id: string, kind: ResourceNodeRef['kind'], x: number, z: number, left = 100) {
    this.nodes.set(id, { id, kind, position: { x, y: 0, z }, left });
  }
}

export class FakeStock {
  items = new Map<string, number>();
  count = (i: string) => this.items.get(i) ?? 0;
  add = (i: string, q: number) => { this.items.set(i, this.count(i) + q); };
  remove = (i: string, q: number) => { if (this.count(i) < q) return false; this.items.set(i, this.count(i) - q); return true; };
}

export class FakeSettlement {
  plots: FarmPlotRef[] = [];
  sites: Array<ConstructionSiteRef> = [];
  storageLocation = () => ({ x: 0, y: 0, z: 0 });
  bedLocation = (): Vec3 | null => null;
  gatheringPlace = () => ({ x: 0, y: 0, z: 0 });
  farmPlots = () => this.plots;
  tendPlot = (id: string) => {
    const p = this.plots.find((q) => q.id === id);
    if (!p) return null;
    p.needsWork = false;
    return { item: 'food', qty: 2 };
  };
  constructionSites = () => this.sites;
  contributeLabor = (id: string, effort: number) => {
    const s = this.sites.find((q) => q.id === id);
    if (!s) return 0;
    s.remainingWork = Math.max(0, s.remainingWork - effort);
    return s.remainingWork;
  };
}

export function makeDeps() {
  const world = new FakeWorld();
  const stockpile = new FakeStock();
  const settlement = new FakeSettlement();
  const clock = { hour: 10, hourOfDay() { return this.hour; } };
  const log: Array<[string, unknown]> = [];
  const events = { emit<K extends keyof CivilizationEvents>(t: K, p: CivilizationEvents[K]) { log.push([t, p]); } };
  const deps: CivDeps = { world, stockpile, settlement, clock, events };
  return { deps, world, stockpile, settlement, clock, log };
}

export function run(update: (dt: number) => void, seconds: number, dt = 0.25) {
  for (let t = 0; t < seconds; t += dt) update(dt);
}
