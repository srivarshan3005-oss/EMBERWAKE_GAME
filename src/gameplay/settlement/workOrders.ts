import type { Vec3 } from '../contracts/types';
import type { ConstructionSystem } from '../construction/construction';
import type { FarmingSystem } from '../farming/farming';

/**
 * A unit of work the settlement needs done. This is the hand-off point to Claude 3's villager job
 * system: villagers read orders, walk to `position`, then call the matching gameplay API.
 */
export interface WorkOrder {
  kind: 'build' | 'water' | 'harvest' | 'refuel' | 'clear';
  targetId: string;
  position: Vec3;
  /** Higher = more urgent. */
  priority: number;
}

export function collectWorkOrders(construction: ConstructionSystem, farming: FarmingSystem): WorkOrder[] {
  const orders: WorkOrder[] = [];
  for (const s of construction.getAll()) {
    if (!s.complete) {
      orders.push({ kind: 'build', targetId: s.id, position: s.position, priority: 5 });
      continue;
    }
    const bp = construction.getBlueprint(s.blueprintId);
    if (bp?.provides.fuelCapacity && s.fuelSeconds < bp.provides.fuelCapacity * 0.2 && bp.id === 'campfire') {
      orders.push({ kind: 'refuel', targetId: s.id, position: s.position, priority: 4 });
    }
    if (s.blueprintId !== 'farm_plot') continue;
    const stage = farming.getStage(s.id);
    const plot = farming.getPlotState(s.id);
    if (stage === 'ripe') orders.push({ kind: 'harvest', targetId: s.id, position: s.position, priority: 6 });
    else if (stage === 'withered') orders.push({ kind: 'clear', targetId: s.id, position: s.position, priority: 2 });
    else if (plot && plot.cropId && plot.moisture < 0.3) orders.push({ kind: 'water', targetId: s.id, position: s.position, priority: 7 });
  }
  return orders.sort((a, b) => b.priority - a.priority);
}
