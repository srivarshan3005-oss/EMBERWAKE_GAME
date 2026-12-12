import { describe, expect, it } from 'vitest';
import type { RecipeDef } from '@/gameplay/data/recipes';
import { WorkshopAutomation } from '../../src/civilization/workshops';
import { VillagerManager } from '../../src/civilization/villagers';
import { makeDeps, run } from './fakes';

const recipe: RecipeDef = {
  id: 'test_planks', name: 'Test Planks', station: 'workbench', craftSeconds: 4,
  inputs: [{ itemId: 'wood', count: 2 }], outputs: [{ itemId: 'planks', count: 3 }],
};
const station = { id: 'bench_1', station: 'workbench' as const, position: { x: 4, y: 0, z: 0 }, operational: true };

function makeWorkshop() {
  const f = makeDeps();
  const found: Array<typeof station | null> = [station];
  const workshop = new WorkshopAutomation([recipe], f.stockpile, { find: () => found[0] }, () => true);
  return { ...f, workshop, found };
}

const at = (x: number, z: number) => ({ x, y: 0, z });

describe('WorkshopAutomation', () => {
  it('reserves ingredients when queued and transfers outputs only after work completes', () => {
    const f = makeWorkshop();
    f.stockpile.add('wood', 4);
    const queued = f.workshop.enqueue('test_planks', 2);
    expect(queued.ok).toBe(true);
    expect(f.stockpile.count('wood')).toBe(0);
    expect(f.stockpile.count('planks')).toBe(0);
    const activity = f.workshop.nextOrder('worker_1');
    expect(activity?.target).toEqual(station.position);
    expect(activity?.duration).toBe(8);
    expect(f.workshop.completeOrder(queued.ok ? queued.orderId : '', 'worker_1')).toBe(true);
    expect(f.stockpile.count('planks')).toBe(6);
    expect(f.workshop.list()[0]?.status).toBe('completed');
  });

  it('does not consume materials when a station or ingredients are missing', () => {
    const f = makeWorkshop();
    expect(f.workshop.enqueue('test_planks')).toEqual({ ok: false, reason: 'missing_materials' });
    f.stockpile.add('wood', 2);
    f.found[0] = null;
    expect(f.workshop.enqueue('test_planks')).toEqual({ ok: false, reason: 'missing_station' });
    expect(f.stockpile.count('wood')).toBe(2);
  });

  it('releases a worker safely and permits another worker to resume the order', () => {
    const f = makeWorkshop();
    f.stockpile.add('wood', 2);
    const queued = f.workshop.enqueue('test_planks');
    expect(queued.ok).toBe(true);
    expect(f.workshop.nextOrder('worker_1')).not.toBeNull();
    f.workshop.releaseWorker('worker_1');
    expect(f.workshop.list()[0]?.status).toBe('queued');
    expect(f.workshop.nextOrder('worker_2')).not.toBeNull();
    expect(f.workshop.completeOrder(queued.ok ? queued.orderId : '', 'worker_1')).toBe(false);
    expect(f.workshop.completeOrder(queued.ok ? queued.orderId : '', 'worker_2')).toBe(true);
  });

  it('refunds reserved inputs and requeues if the station disappears before completion', () => {
    const f = makeWorkshop();
    f.stockpile.add('wood', 2);
    const queued = f.workshop.enqueue('test_planks');
    expect(queued.ok).toBe(true);
    f.workshop.nextOrder('worker_1');
    f.found[0] = null;
    expect(f.workshop.completeOrder(queued.ok ? queued.orderId : '', 'worker_1')).toBe(false);
    expect(f.stockpile.count('wood')).toBe(2);
    expect(f.workshop.list()[0]?.status).toBe('blocked');
    f.found[0] = station;
    expect(f.workshop.pendingCount()).toBe(1);
    expect(f.stockpile.count('wood')).toBe(0);
    expect(f.workshop.list()[0]?.status).toBe('queued');
  });

  it('persists pending orders and restores workers as unassigned', () => {
    const f = makeWorkshop();
    f.stockpile.add('wood', 2);
    f.workshop.enqueue('test_planks');
    f.workshop.nextOrder('worker_1');
    const restored = new WorkshopAutomation([recipe], f.stockpile, { find: () => station }, () => true);
    restored.deserialize(JSON.parse(JSON.stringify(f.workshop.serialize())));
    expect(restored.list()[0]).toMatchObject({ status: 'queued', assignedVillagerId: null });
    expect(restored.nextOrder('worker_2')).not.toBeNull();
  });

  it('automatically assigns a villager to queued workshop production', () => {
    const f = makeWorkshop();
    f.stockpile.add('wood', 2);
    const manager = new VillagerManager(f.deps, 5);
    manager.attachWorkshop({
      nextOrder: (id) => f.workshop.nextOrder(id),
      completeOrder: (orderId, id) => { f.workshop.completeOrder(orderId, id); },
      releaseWorker: (id) => f.workshop.releaseWorker(id),
      pendingCount: () => f.workshop.pendingCount(),
    });
    const villager = manager.spawnVillager({ position: at(0, 0), traits: [] });
    f.workshop.enqueue('test_planks');
    run((dt) => manager.update(dt), 20);
    expect(f.stockpile.count('planks')).toBe(3);
    expect(villager.skills.crafting).toBeGreaterThan(0);
    expect(f.log.some(([type, payload]) => type === 'villager:jobChanged' && (payload as { to?: string }).to === 'craftsman')).toBe(true);
  });
});
