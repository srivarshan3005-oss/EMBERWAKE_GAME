# EMBERWAKE Phase 2 — Real-process science and crafting

Package version: `0.6.3`. Base: `EMBERWAKE-v0.6.2-PHASE1-SHELL-UPGRADE.zip`.

## Scope delivered

- Added explicit, player-facing process metadata to recipes: transformation method, observable stages, approximate temperature range where relevant, and caveats.
- Replaced the one-step clay-to-brick recipe with a staged chain: shape wet clay bricks → air-dry on a drying rack → kiln-fire dried bricks with charcoal.
- Added registered intermediate materials for wet and dried clay bricks.
- Added a copper preparation step: crush and sort ore at a workbench before furnace smelting; added the crushed-ore intermediate.
- Reworked the simplified glass batch to use sand, plant ash as an alkali-bearing flux, and charcoal; added plant-ash preparation as a separate step.
- Added protocol, expected observation and interpretation text to all nine authored experiments. The foraging experiment explicitly teaches safe identification without tasting unknown plants.
- Added experiment cards to the Research panel, including station/material requirements, protocol, expected observation, conclusion, run count and knowledge feedback.
- Added static content validation for unique recipe/experiment IDs, positive craft/knowledge values, valid stations, valid item references, valid technology gates, process temperature ranges and complete experiment feedback.
- Added data-integrity and crafting regression tests for the staged pottery chain and intermediate science materials.
- Preserved the existing `ScienceSystem`, `CraftingSystem`, module graph, save formats and gameplay contracts.

## Content counts (measured from authored tables)

| Table | Count |
|---|---:|
| Items | 72 |
| Recipes | 51 |
| Experiments | 9 |
| Technologies | 43 |
| Blueprints | 37 |
| Crops | 4 |
| Resource node definitions | 16 |

These are actual registered entries, not a procedural 10,000-item claim.

## Verification evidence

| Check | Status | Evidence / limitation |
|---|---|---|
| Archive extraction and source review | IMPLEMENTED+TESTED | Phase 1 ZIP extracted and science/crafting modules and docs inspected. |
| TypeScript syntax parse | IMPLEMENTED+TESTED | Global TypeScript parser checked 165 `.ts` files; 0 parse diagnostics. |
| Focused science/crafting typecheck | IMPLEMENTED+TESTED | Global `tsc` checked the science, recipe, experiment, inventory and contract dependency slice under strict settings; passed. This does not replace the full project typecheck. |
| Repository integrity check | IMPLEMENTED+TESTED | `npm run check:integrity` passed: 165 source/test files, 704 local imports, 38 Markdown files, 0 parser diagnostics and 0 failures. |
| Authored content integrity harness | IMPLEMENTED+TESTED | Independently transpiled data tables and checked unique IDs, item references, tech unlock links and item obtainability; 0 errors. |
| Recipe/experiment validation tests | IMPLEMENTED-UNTESTED | Vitest test cases added; Vitest could not be installed. |
| Pottery end-to-end crafting regression | IMPLEMENTED-UNTESTED | Test authored for shape → dry → fire; test runner unavailable. |
| Experiment UI browser interaction | IMPLEMENTED-UNTESTED | UI source added; no browser session was run. |
| `npm ci` | BLOCKED | Timed out after 120 seconds; partial `node_modules` is excluded from the ZIP. |
| Typecheck | NOT DONE | Required local type packages were unavailable. Global `tsc` stopped on missing `node` and `vite/client` definitions. |
| ESLint | NOT DONE | ESLint executable unavailable. |
| Full Vitest suite | NOT DONE | Vitest executable unavailable. |
| Production build | NOT DONE | Vite executable unavailable. |
| Headless browser smoke | NOT DONE | Production build/browser runtime unavailable. |
| GitHub Pages deployment | NOT DONE | Not deployed. |

## Scientific simplifications and limits

- Crafting time is game time, not a calibrated real-world duration.
- Temperature ranges are educational approximations, not a kiln/furnace thermal simulation.
- The charcoal recipe uses the campfire station as a gameplay stand-in for a covered low-oxygen charcoal clamp; an open fire alone is not sufficient.
- Plant ash composition varies; it is treated as an alkali-bearing flux in the simplified glass batch, not a standardized industrial ingredient.
- Copper ore mineralogy is not modeled. Crushing/sorting is a simplified beneficiation step; roasting, flux chemistry, slag control and furnace atmosphere are not yet simulated.
- Experiments currently present protocols and expected observations and award knowledge on successful execution. Probabilistic failure, retry conditions, recorded measurements and multi-day timed trials are NOT DONE.
- No claim is made that the entire science progression is a complete real-world engineering simulator.

## Next phase

Phase 3: villager job automation, workshop production, settlement logistics and long-session balance. Add worker-owned production queues and storage-aware material flow without bypassing existing save/module contracts.
