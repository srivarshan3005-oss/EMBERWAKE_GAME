import type { BlueprintDef } from './data/blueprints';
import type { GameplayAction } from './GameplayModule';

/** What a placed structure offers, before E picks one of them. */
export function structureActions(
  bp: BlueprintDef,
  s: { complete: boolean; hp: number },
  cropStage: string | null,
  canAffordRepair: boolean,
): GameplayAction['type'][] {
  const actions: GameplayAction['type'][] = ['demolish'];
  if (!s.complete) { actions.unshift('build'); return actions; }
  const damaged = s.hp < bp.maxHp;
  if (bp.provides.housing) actions.push('rest');
  if (damaged) actions.unshift('repair');
  else if (bp.upgradesTo) actions.unshift('upgrade');
  // A damaged fire is repaired first when you can pay for it; otherwise it can still be fed.
  if (bp.provides.fuelCapacity && !(damaged && canAffordRepair)) actions.unshift('refuel');
  if (bp.id === 'farm_plot') {
    if (cropStage === 'empty') actions.unshift('plant', 'fertilize');
    else if (cropStage === 'ripe') actions.unshift('harvest');
    else if (cropStage === 'withered') actions.unshift('clear');
    else actions.unshift('water', 'fertilize');
  }
  return actions;
}
