import { expect } from 'vitest';
import { VillagerManager } from '../../src/civilization/villagers';
import { RevivalSystem, type RevivalPorts, type StructureView } from '../../src/revival/RevivalSystem';
import { makeDeps } from '../civilization/fakes';

export class Bag { m = new Map<string, number>(); count = (i: string) => this.m.get(i) ?? 0; add = (i: string, q: number) => { this.m.set(i, this.count(i) + q); return q; }; remove = (i: string, q: number) => { if (this.count(i) < q) return false; this.m.set(i, this.count(i) - q); return true; }; }

export function setup() {
  const { deps } = makeDeps();
  const vm = new VillagerManager(deps, 7);
  const inv = new Bag(), stock = new Bag();
  const techs = new Set<string>(); const structures: StructureView[] = [];
  const state = { attendees: null as Array<{ x: number; y: number; z: number }> | null, day: 1, hour: 10, pos: { x: 0, y: 0, z: 0 }, knowledge: 0, active: false, healed: 0, accelerated: 0, awarded: new Set<string>(), work: 0, toasts: [] as string[], emitted: [] as string[] };
  const ports: RevivalPorts = {
    seed: () => 42, spawn: () => ({ x: 0, y: 0, z: 0 }), isLand: () => true, heightAt: () => 0, regionAt: (x, z) => (x > 500 ? 'silverflow_basin' : z > 500 ? 'endless_coast' : 'verdant_expanse'),
    day: () => state.day, hour: () => state.hour, playerPosition: () => ({ ...state.pos }), attendees: () => state.attendees ?? [{ ...state.pos }], villagers: vm, inventory: inv, stockpile: stock,
    research: { isResearched: (id) => techs.has(id), completed: () => [...techs], totalTechs: () => 70, grantKnowledge: (n) => { state.knowledge += n; }, active: () => state.active, accelerate: (dt) => { state.accelerated += dt; }, hasStation: () => true, award: (id, _k, n) => { if (!state.awarded.has(id)) { state.awarded.add(id); state.knowledge += n; } } },
    structures: { list: () => structures, addWork: (_id, a) => { state.work += a; }, repair: (id, a) => { const s = structures.find((x) => x.id === id); if (s) s.hp = Math.min(s.maxHp, s.hp + a); }, housing: () => 10, gatheringPlace: () => ({ x: 0, y: 0, z: 0 }), storage: () => ({ x: 0, y: 0, z: 0 }) },
    healPlayer: (a) => { state.healed += a; }, emit: (t) => { state.emitted.push(t); }, toast: (m) => { state.toasts.push(m); },
  };
  const sys = new RevivalSystem(ports); sys.generate();
  const build = (blueprintId: string, x = 0, z = 0): void => { structures.push({ id: `s${structures.length}`, blueprintId, complete: true, position: { x, y: 0, z }, hp: 10, maxHp: 100 }); };
  const ready = (): void => { techs.add('revival_fluid'); build('revival_basin'); inv.add('revival_fluid', 5); };
  return { sys, vm, inv, stock, techs, structures, state, build, ready };
}


export function wake(t: ReturnType<typeof setup>, id: string): void {
  const s = t.sys.statueFor(id)!; s.discovered = true; s.mended = true; s.condition = 'sound'; t.state.pos = { ...s.position };
  t.inv.add('revival_fluid', 2); expect(t.sys.beginRevival(s.id).ok).toBe(true); for (let i = 0; i < 12; i++) t.sys.update(1);
}

