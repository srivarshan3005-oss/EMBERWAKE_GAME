# Team 3 — Structure repair and upgrade (v0.8.0 baseline + this change)

## Behaviour
- **Repair** (`GameplayAction { type: 'repair' }`, `ConstructionSystem.repair/repairCost`): finished structures below max HP can be restored to full HP. Cost = blueprint cost x share of HP missing x `REPAIR_COST_RATIO` (0.5), rounded up, minimum 1 of each material. Atomic: nothing is consumed on failure. Costs 2 stamina in single-player.
- **Upgrade** (`GameplayAction { type: 'upgrade' }`, `ConstructionSystem.upgrade/upgradeCost/getUpgradeTarget`): in-place blueprint swap (same id, position, storage). Cost = target cost minus 60% salvage of the old structure. Requires: finished, full HP, target blueprint unlocked, new footprint valid (terrain, slope, overlaps excluding itself, resources). Storage contents migrate to the larger inventory. Costs 4 stamina.
- Upgrade chains (`BlueprintDef.upgradesTo`): `lean_to -> thatch_hut -> wooden_house`, `storage_chest -> storehouse`.

## Shared-interface changes
| Interface | Change |
|---|---|
| `GameplayAction`, `Interactable.actions` | added `'repair'`, `'upgrade'` |
| `GameplayEventMap` | added `structure:repaired {structureId,hp,restoredHp}`, `structure:upgraded {structureId,fromBlueprintId,blueprintId}` |
| `BlueprintDef` | optional `upgradesTo?: string` |
| `ConstructionSystem.validatePlacement` | optional 5th arg `ignoreStructureId` |
| Co-op `SharedAction` + `isSharedAction` | `repair`/`upgrade` accepted as bare requests; host executes via `gameplay.perform`. Both events relayed in shared-state dirtiness list. |
| Interaction prompts | E-key chain falls through to Repair / Upgrade after existing actions |

An upgrade also emits `structure:completed` for the new blueprint so existing listeners (science objectives, story/comms, audio, `stats.structuresBuilt`) treat it as a new building.

## Save compatibility
No save-format change. Structures already persist `blueprintId` and `hp`; an upgraded structure simply saves its new blueprint id and larger storage. `GAMEPLAY_SAVE_VERSION` is unchanged; older saves load unchanged.

## Other teams
- Team 5/revival: engineer villagers still repair via the existing direct-HP path (free labour); unchanged.
- Team 6: no HUD prompt copy/icons for the two new actions yet beyond the generic "Repair X / Upgrade X" prompt.
- Team 7: co-op repair/upgrade is covered by protocol-validation tests only, not a two-client run.

## Verified (commands run in this environment)
`npm run check:integrity`, `npm run typecheck`, `npm run lint`, `npm test` (82 files / 791 tests passed; baseline was 80 / 781), `npx vite build`.
Not run: Playwright browser suites (`test:gameplay`, `test:coop-e2e`), physical-device checks.
