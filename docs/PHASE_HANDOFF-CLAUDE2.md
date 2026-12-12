# PHASE_HANDOFF — Claude 2: Gameplay & Survival Systems (Phases 4, 5, 6)

> **Historical handoff:** This file describes the original isolated Phase 4–6 delivery. It predates the current foundation adapter. The merged implementation is in `src/gameplay/FoundationGameplayModule.ts`; see `docs/GAMEPLAY_INTEGRATION.md` for the current wiring.


Status: **implemented and verified in isolation against proposed ports. NOT integrated with Claude 1's foundation or Claude 3's systems.**
End-to-end behaviour inside the real EMBERWAKE app has not been tested because that app was not available.

## 1. Implemented functionality

**Phase 4 — Survival, resources, gathering, inventory**
- Slot inventory with stack limits, atomic multi-item removal, slot-aware capacity checks, tool durability, refillable containers, validated save/restore.
- Vitals: health, hunger, thirst, stamina, body temperature (ambient + fires/shelter + rain), sickness from raw food, death/respawn, critical-level events.
- 16 resource node types distributed by biome density (deterministic per seed, idempotent per 8 m cell, spatial-hash queries), tool-tier gating, multi-strike gathering, respawn timers, state that persists across chunk unloads.
- 48 items (resources, foods, medicine, materials, 4 tool tiers…), consumables, fuel values.

**Phase 5 — Crafting, construction, farming, settlement**
- 27 recipes over 8 stations; timed crafting queue; ingredients consumed on enqueue; stations must be nearby and lit; pending tray when inventory is full.
- 17 blueprints with footprint-based placement validation (buildable, slope, overlap, live resources), material cost, work-based construction (player or villager work units), storage chests with real inventories, fuel-burning fires/kilns/furnaces/forges, demolition refunds, damage.
- 4 crops with growth stages, moisture (rain/skin/irrigation), fertility (compost, fallow regrowth), biome growth multipliers, withering, harvest with seed return.
- Settlement stats (housing, storage, comfort, defense, stations), 5 settlement levels with a requirement checklist, warmth/shelter/irrigation/water-source queries, stockpile queries, **work orders** for villagers.

**Phase 6 — Science, experiments, technology**
- 23 technologies across 6 eras (survival → scientific) with prerequisites, knowledge cost, material cost, research time, station requirements and 6 era-milestone techs. Completing the last milestone moves the player into the `electrical` era.
- 9 experiments (first run full knowledge, repeats 30%), first-time discoveries (items, recipes, structures, crops) award knowledge automatically.
- Technology gates recipes, blueprints and crops; bidirectional consistency is enforced by a data-integrity test.

**Not implemented:** electrical and industrial era content (no techs/items/blueprints exist for them), any rendering/UI/audio/meshes, wildlife and hunting drops, trade, NPC behaviour (Claude 3), world/terrain/player controller (Claude 1).

## 2. File tree

See the tree at the end of this file. Source ≈ 2,860 lines in `src/gameplay`, tests ≈ 1,580 lines.

## 3. Public interfaces and exports

Import **only** from `src/gameplay/index.ts`: `createGameplay`, `GameplayApi`, `GameplayPorts` (+ the five port interfaces), `GameplayEventMap`, `SaveContributor`, data tables (`TECH_DEFS`, `RECIPE_DEFS`, `BLUEPRINT_DEFS`, `ITEM_DEFS`, `CROP_DEFS`, `EXPERIMENT_DEFS`, `RESOURCE_NODE_DEFS`), shared types. Full usage in `docs/GAMEPLAY_INTEGRATION.md`.

## 4. Dependencies on other phases (all unresolved)

| Needs | From | Status |
|---|---|---|
| `WorldQueryPort`, `EnvironmentPort`, `PlayerPort`, `EventBusPort`, `SaveRegistryPort` | Claude 1 | **Proposed by me**; Claude 1's contract was unavailable. Adapters needed. |
| Chunk load/unload hooks calling `populateArea`/`unloadArea` | Claude 1 | Not wired. |
| Player interaction raycast → `getInteractables`/`perform` | Claude 1 (Phase 2) | Not wired. |
| Wildlife producing `raw_meat`, `hide` | Claude 3 (Phase 9) | Items exist; no producer. |
| Villagers consuming `getWorkOrders()` | Claude 3 (Phase 7) | API exists; never exercised with real villagers. |

## 5. Files that must not be overwritten

Everything under `src/gameplay/` and `tests/gameplay/` is Claude 2's. `tests/helpers/testPorts.ts` and `tests/helpers/gameHelpers.ts` are **test doubles/cheats** and must never ship in the game.

**Harness files — do NOT merge over Claude 1's shared config:** `package.json`, `tsconfig.json`, `tsconfig.build.json`, `vitest.config.ts`, `eslint.config.js`, `.gitignore`. They exist only so this module could be verified alone. Claude 1's config must provide: TypeScript ≥5.6 with `strict`, `verbatimModuleSyntax`, `noUnusedLocals`; Vitest; ESLint 9 + `typescript-eslint`. No runtime dependencies are required by this module.

## 6. Commands

```
npm install
npm run typecheck   # tsc --noEmit
npm run lint        # eslint src tests
npm run test        # vitest run
npm run build       # tsc -p tsconfig.build.json (declaration build of src/ only)
npm run verify      # all four, in order
```

## 7. Actual results (final `npm run verify`, exit code 0)

- typecheck: 0 errors
- lint: 0 errors, 0 warnings
- test: **10 files, 101 tests, 101 passed**
- build: `tsc` emitted `dist/` (declarations + JS)

Mutation spot-check: deliberately breaking (a) tech prerequisite checks, (b) the inventory-space check when gathering, (c) overlap rejection, (d) fuel burning each made at least one test fail; code was restored and all 101 pass again.

**What the "build" is not:** a Vite production bundle or a GitHub Pages deploy. This module has no app shell; those belong to Claude 1. Not tested: real browsers, Android, IndexedDB, Web Workers, WebGL, GitHub Actions.

## 8. Known problems and limitations

1. Ports are proposals; the real foundation may need adapter code (small, listed in the integration guide).
2. **Balance is untuned.** Costs, drain rates, growth times and knowledge rewards were chosen to be coherent and testable (early game yields ≈13 knowledge organically in the test), not playtested. Deep-tree experiments are the only repeatable knowledge source and may be grindy; total tech cost is ≈370 knowledge.
3. Electrical and industrial eras are not implemented. `getCurrentEra()` returns `electrical` after the last implemented milestone, with nothing to research there yet.
4. Crafting draws only from the player's inventory (not nearby chests).
5. `drink()` uses the water kind at the player's own position; a "look at water" raycast belongs to Claude 1.
6. No offline catch-up: a single `update(dt)` is clamped to 5 s, so closing the tab pauses growth/respawns.
7. Save version 1 only; there are no migrations yet. Unknown content ids are dropped with warnings.
8. Fertility affects growth speed, not yield amounts.
9. A defensive `inventory_full` branch in `runExperiment` is unreachable with current data (rewards never exceed inputs) and is untested.
10. The performance check (512×512 m populate under 2 s with ~1,500+ nodes) is a coarse regression guard, not a benchmark; nothing was profiled on mobile hardware.
11. Everything is single-threaded; no Web Worker is used (not needed at current scale).
12. The "full tech tree / level-5 settlement" tests grant materials and knowledge directly to prove reachability; they do not prove the *economy* delivers those materials at a reasonable pace.

## 9. Integration instructions

1. Copy `src/gameplay/` into the canonical `src/` and `tests/gameplay/` + the two helper files into `tests/`.
2. Implement the five ports as adapters (checklist in `docs/GAMEPLAY_INTEGRATION.md` §6).
3. Call `createGameplay(ports, { seed })` once the world seed is known; call `update(dt)` each frame; hook chunk load/unload to `resources.populateArea/unloadArea`.
4. Route interaction to `getInteractables`/`perform`; build UI on `inventory`, `crafting`, `construction`, `science`.
5. Run `npm run verify` after merge; then add an integration test with the real world adapter.

## File tree
```
docs/GAMEPLAY_INTEGRATION.md
src/gameplay/GameplayModule.ts
src/gameplay/construction/construction.ts
src/gameplay/contracts/events.ts
src/gameplay/contracts/ports.ts
src/gameplay/contracts/types.ts
src/gameplay/crafting/crafting.ts
src/gameplay/data/blueprints.ts
src/gameplay/data/crops.ts
src/gameplay/data/experiments.ts
src/gameplay/data/items.ts
src/gameplay/data/nodes.ts
src/gameplay/data/recipes.ts
src/gameplay/data/tech.ts
src/gameplay/farming/farming.ts
src/gameplay/index.ts
src/gameplay/inventory/inventory.ts
src/gameplay/inventory/items.ts
src/gameplay/resources/resourceNodes.ts
src/gameplay/science/science.ts
src/gameplay/settlement/settlement.ts
src/gameplay/settlement/workOrders.ts
src/gameplay/survival/vitals.ts
src/gameplay/util/errors.ts
src/gameplay/util/rng.ts
tests/gameplay/construction.test.ts
tests/gameplay/crafting.test.ts
tests/gameplay/dataIntegrity.test.ts
tests/gameplay/farming.test.ts
tests/gameplay/integration.test.ts
tests/gameplay/inventory.test.ts
tests/gameplay/resources.test.ts
tests/gameplay/science.test.ts
tests/gameplay/settlement.test.ts
tests/gameplay/vitals.test.ts
tests/helpers/gameHelpers.ts
tests/helpers/testPorts.ts
```
