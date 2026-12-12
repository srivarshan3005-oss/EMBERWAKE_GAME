# EMBERWAKE v0.3.0 — Upgrade Implementation Report

## Scope delivered in source

| Area | Implemented change | Integration point |
|---|---|---|
| Climate | Deterministic regional weather and forecast service | `ClimateModule`, `ClimateSystem`, `ClimateServiceToken` |
| Environment | Temperature, rain and evapotranspiration delivered to survival/farming | `FoundationGameplayModule`, `EnvironmentPort`, `GameplayModule` |
| Visual weather | Rain/storm animation, fog and cloud overlay | `ClimateModule` UI-root overlay |
| Civilization | Severe storm starts the existing civilization storm event | `FoundationCivilizationModule` → `WorldEventSystem` |
| Storage | Independent persistent settlement goods ledger | `SettlementStockpile`, `settlement-stockpile` save section |
| NPC work | Gatherers and farmers use temporary worker inventories | `FoundationCivilizationModule` adapters |
| Player UI | Climate and settlement-stockpile panels; H and K shortcuts | `FrontierGamePanelsModule`, `InputState`, `HudModule` |
| Saves | Validated JSON world import/export and persistent-storage request | `SaveManager`, `ISaveService`, `FlowModule` |

## New test coverage added

- `tests/world/climate.test.ts`: deterministic climate, forecast bounds, water-adjacent moisture retention, rain/humidity bounds.
- `tests/civilization/stockpile.test.ts`: concrete/aggregate goods, atomic removal, validation and save round-trip.
- `tests/save/save.test.ts`: export/import round-trip and invalid envelope rejection.

These tests were added but **were not executed in this environment** because npm could not download the locked packages.

## Validation actually performed for this upgrade

| Check | Result |
|---|---|
| v0.2.0 source archive extraction | Passed; source project extracted for modification |
| npm dependency install | **Blocked** — npm registry requests returned `EAI_AGAIN`; `npm ci` timed out and left an incomplete `node_modules` tree |
| Full TypeScript typecheck | **Not verified** — required `@types/node`, `vite/client`, TypeScript 6 and Three.js dependencies were not fully installed |
| ESLint | **Not run** — project dependencies incomplete |
| Vitest suite | **Not run** — Vitest binary/dependencies incomplete |
| Vite production build | **Not run** — Vite/Three.js dependencies incomplete |
| Browser gameplay smoke test | **Not run** — no completed browser build was available |
| Windows PowerShell run / GitHub Pages deployment | **Not run** — this workspace is not the user's Windows host, and no GitHub push/deployment was performed |

The source changes are implemented, but they are not certified as a successful production build or as error-free gameplay. In addition to syntax parsing of all 156 TypeScript files (0 syntax diagnostics), a temporary Node smoke harness passed targeted climate determinism/forecast/water-moisture and stockpile aggregation/removal/save-round-trip checks. These narrow checks do not exercise the full module graph or replace Vitest/typechecking. Run `npm ci` followed by `npm run verify:all` on the Windows machine or in GitHub Actions once registry access is available.

## Known remaining limitations

- The standalone Deep Research report was not available in this workspace; implementation used the findings pasted by the user plus source inspection and linked open technical documentation.
- Climate is a deterministic six-hour, region/biome-based game model, not a high-resolution atmospheric simulation, live forecast or scientific weather solver.
- Rain/fog/cloud effects use a lightweight screen overlay; there is no volumetric cloud, physically based water-weather system or spatial rain audio yet.
- Severe storm triggers the existing civilization storm event, which affects villagers and trade using existing rules. Other weather types do not yet have dedicated animal migration, villager clothing, lightning/fire or flood simulation.
- Stockpile stores aggregate counts and concrete item IDs. It is not a physically rendered warehouse, and tool durability is not modelled in the stockpile; therefore the UI excludes tools from deposit/withdraw transfers.
- Villagers gather using temporary worker tool inventories. Individual villager-owned tool condition, tool provisioning and worksite path visualization remain future work.
- The existing region coordinate layout, Phase 9 NPC navigation, animation/dialogue/audio and broad gameplay balance still require hands-on validation.
- No measured FPS, memory, RTX 3050 or mobile performance claims are made.
- The game remains offline-first and single-player; saves remain local to the browser unless the player exports and manually transfers a JSON save.

## Release status

**Source upgrade implemented; verification pending.** This report intentionally does not mark the application 100% complete or the release production-verified.
