# Team 3 — Final implementation (survival, crafting, civilization)

Baseline: EMBERWAKE v0.8.0 (git `88418d2`). Round 1 added structure repair + upgrade (`docs/TEAM3_REPAIR_UPGRADE.md`). Round 2 (this document) builds on it.

## New features
1. **Clothing & equipment** (`src/gameplay/equipment/equipment.ts`, `data/ext/clothingExt.ts`)
   - Slots head / body / feet. Items: Hide Wrap (+5 C), Hide Boots (+3 C), Woven Fibre Hood (+2 C, rain-proof), Linen Tunic (+4 C, needs *Weaving*).
   - Worn items leave the backpack (cannot be duplicated) and return on removal; swapping returns the old piece; removal fails if the pack is full.
   - Clothing only counts while it is cold: warmth is capped at the gap to 18 C, so it never causes overheating. It stacks with fires/shelters. A rain-proof piece removes rain chill.
   - Hide recipes are craftable from the start (hide comes from hunting); the tunic needs the Weaving tech (tech data updated).
   - Per-player: excluded from co-op shared state and preserved across host snapshots.
2. **Inventory management** (`Inventory.moveSlot / splitStack / takeSlot / discard`; `GameplayApi.transferToStorage / takeFromStorage`)
   - Merge, swap and split are item-conserving; storage transfers are atomic, range-checked, capacity-checked, and keep tool/clothing wear.
3. **Survival feedback and resting** (`VitalsSystem.getStatusEffects`, `GameplayApi.getSurvivalStatus`)
   - Plain-language effects (starving, thirsty, cold, hypothermia, sick, exhausted, injured, resting), most urgent first, each with what to do.
   - Standing still (<0.15 m/s measured from real movement) doubles health regen, speeds stamina regen x1.5 and sickness recovery x2.
4. **Inventory panel UI** (`FrontierGamePanelsModule`): shows survival status, worn gear with Take off, Wear on clothing, Split half on stacks.
5. **Structure hardening**: hard cap `MAX_STRUCTURES = 400` (placement fails with `structure_limit`); loading a save clamps HP, work and fuel to the blueprint's legal range.

## Defects found and fixed
- A tampered or corrupt save could give structures HP/fuel/work beyond their blueprint limits (they were only lower-bounded). Now clamped on restore.
- Structure count was unbounded (per-frame scans and save size grow with it). Now capped.
- Round-1 follow-up: upgrade now ignores the cap correctly for in-place changes, and its failure type was tightened.
- A new recipe/tech cross-reference (`linen_tunic` / `weaving`) was caught by the existing data-integrity test and fixed.

## Changed interfaces
| Interface | Change |
|---|---|
| `GameplayApi` | + `equipment`, `getSurvivalStatus()`, `transferToStorage()`, `takeFromStorage()` |
| `Inventory` | + `moveSlot`, `splitStack`, `takeSlot`, `discard` |
| `ItemDef` / `ItemCategory` | + optional `wear`; + `'clothing'` category (science lab knowledge table updated) |
| `VitalsContext` | + optional `resting` |
| `PlaceFailure` | + `'structure_limit'` |
| Exports (`src/gameplay/index.ts`) | + `EquipmentSystem`, `StatusEffect`, `WearSlot` |

## Save compatibility
`GAMEPLAY_SAVE_VERSION` unchanged. The save gains an **optional** `equipment` section; older saves without it load with nothing worn (tested). Unknown or wrongly slotted ids in `equipment` are dropped with a warning. Structure restore is stricter only by clamping out-of-range numbers.

## Integration notes for Claude Team 7
- Files touched this round: `GameplayModule.ts`, `construction.ts`, `vitals.ts`, `inventory.ts`, `items.ts` (inventory), `data/items.ts`, `data/recipes.ts`, `data/tech.ts` (weaving line), `science/lab.ts`, `gameplay/index.ts`, `expansion/FrontierGamePanelsModule.ts` (inventory tab only). New: `equipment/equipment.ts`, `data/ext/clothingExt.ts`, tests.
- Likely conflicts: Team 2 (character visuals) may want to render worn items: read `api.equipment.getEquipped()`; Team 6 will likely restyle the inventory panel (same `card(...)` calls; only the inventory case changed); Team 4 may add recipes/techs touching `tech.ts` weaving line.
- Co-op: equipment and vitals are per-player; storage transfers are host-local APIs and are NOT yet exposed as co-op `SharedAction`s (guests cannot transfer to storage). Repair/upgrade remain bare, validated requests.
