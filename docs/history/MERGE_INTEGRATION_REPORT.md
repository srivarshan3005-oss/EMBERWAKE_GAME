# EMBERWAKE merge and Frontier Edition integration report

## Source archives

| Track | Uploaded archive | SHA-256 |
|---|---|---|
| Claude 1 | `EMBERWAKE-claude1-foundation(1).zip` | `c1f6732cd18ab81ffc7c29a2aa9aa14c5e6baea0af26b61bdfdf2f74b710b401` |
| Claude 2 | `emberwake-claude2-phase4-6(1).zip` | `01088beb506ebabebf226e0150f341bef2dbcd3d810cfcff1857ea509007446f` |
| Claude 3 | `emberwake-claude3-phase9-final(2).zip` | `23e973043304cabb5895940783d6a87270b56b5c4da22cde1b84938eb449a337` |

Claude 1 remains the canonical app shell, renderer, world/player services, event bus, save manager, module manager, Vite/TypeScript configuration and lockfile. Claude 2 gameplay source/tests and Claude 3 civilization source/tests were merged into that shell. Claude 3's standalone `harness/` configuration was not copied over the main project setup.

## Integration adapters

- `FoundationGameplayModule` adapts Foundation services to Claude 2's gameplay ports and registers the gameplay save contributor through the shared save manager.
- `FoundationCivilizationModule` adapts Foundation and gameplay services to Claude 3's `WorldSystem`, registers its save contributor, forwards science/construction signals and routes wildlife damage into player vitals.
- `InteractionModule` exposes completed construction sites/structures through the existing E-to-interact system for supported build/farm/fuel actions.
- The frontier modules are registered in `src/modules.ts` and depend on the existing gameplay/civilization services rather than operating as a separate app.

## Frontier Edition implementation (Phase 10)

This upgrade adds **100 source-backed content records**: 20 new items, 20 recipes, 20 research technologies, 20 buildable structures and 20 authored quests. It also adds 20 seeded frontier events, five more settlement tiers (Borough, City, Industrial City, Metropolis and Auren Commonwealth), voxel block placement/removal with inventory costs and save persistence, procedural low-poly structure and nearby villager/wildlife visuals, sprint stamina drain, crouching, and player control panels for inventory/crafting/research/construction/journal/expeditions/villagers/events/civilization. Touch controls receive an on-screen MENU entry point.

See `FEATURE_REGISTRY_PHASE10.md` for the complete 100-record registry, event list and controls.

## Checks performed in this build environment

| Check | Result |
|---|---|
| Source/test TypeScript syntax parse | **156 TypeScript files parsed; 0 syntax parse errors (global TypeScript 5.8.3 transpile parser)** (global TypeScript 5.8.3 parser) |
| New content catalogues | **20/20** items, recipes, blueprints, technologies and quests found |
| New events / settlement progression | **20 events** and **10 sequential settlement levels** found |
| Cross-reference validation | **0 missing references** for recipe inputs/outputs, recipe technology gates, blueprint costs/technology gates, technology prerequisites/unlocks, quest item rewards and event reward items |
| New technology unlock reciprocity | Passed for all new tech entries |
| Full TypeScript / ESLint / Vitest / Vite build | **Not run to completion** — dependencies unavailable |

A targeted `tsc` pass could not resolve the absent `three` and `vitest` packages/types. `npm ci` could not download packages because registry requests failed with network/DNS errors in this build environment. Therefore no full merged build, lint run, unit-test run, browser smoke test or zero-error guarantee is claimed. The pinned dependencies and scripts are included so the full `npm run verify:all` checks can run on Windows or in GitHub Actions once dependency downloads succeed.

## Known limitations requiring playtesting or further development

- The Claude 1/2/3 adapters were integration work, but Claude 3's original reported 174 tests used stand-in versions of other tracks. End-to-end compatibility with all real modules still needs the combined suite and browser playtesting.
- The v0.3.0 climate service now drives farming rain, soil moisture loss, player temperature exposure, HUD and severe-storm civilization events. The settlement stockpile is now a separate persisted ledger; these integrations have source-level and syntax checks but still require full combined runtime tests.
- Default tribe/region coordinates from Phase 7–9 need final tuning against generated terrain.
- Villagers and animals now have procedural low-poly world visuals, but they do not yet have full skeletal animation, advanced pathfinding, rich dialogue, audio, or cinematic behaviour.
- Structure visuals and voxel blocks are an initial building layer, not a complete Minecraft-equivalent voxel terrain editor. Blocks are grid-snapped, inventory-costed and saved, but terrain editing, fluid simulation, redstone-style circuits, multiplayer and complex physics are not implemented.
- Frontier events are seeded inventory/knowledge/vitals/chronicle encounters. Some event outcomes are abstracted; they are not unique hand-scripted cinematic missions.
- The ecosystem, economy and later industrial progression have not received human play-balance testing. Browser/mobile GPU performance has not been measured.
- This is a client-side static game. Saves are browser-local (IndexedDB), not synchronized across players/devices. No online multiplayer server is included.

## Cost and release model

Local play requires Node.js/npm for first-time dependency installation and a modern browser/WebGL GPU; after the dependencies are installed, the local game runs without a hosted backend, paid API or subscription. Public sharing is configured for GitHub Pages and a repository named `EMBERWAKE` under `srivarshan3005-oss`. The repository must be created as public and Pages must be set to **GitHub Actions**. The included workflow runs typecheck, lint, tests and build before deploying `dist/`.

GitHub Pages is free for public repositories on GitHub Free, within GitHub's limits and policies. Hosting is not a contractual guarantee of permanence forever. The public URL must not be described as live until the first Pages workflow has succeeded.

## v0.3.0 integration upgrade

The v0.3.0 source adds a deterministic regional climate service (`ClimateSystem` / `ClimateModule`) to the core module graph. Farming now receives rain and a soil-moisture-loss multiplier; survival exposure and the HUD read the same temperature/weather snapshot; the Climate panel (`H`) shows the local conditions and a four-period forecast; severe storm windows route into the existing civilization storm event.

Civilization storage now uses `SettlementStockpile`, an independent persisted ledger rather than the player's backpack. Villager gathering and farming use temporary worker inventories and route production through the existing carry/delivery path. Aggregate aliases cover food, fibre, herbs/medicine, meat and fish while concrete item entries remain visible for transfers. The Stockpile panel (`K`) supports deposits and withdrawals of non-tool items.

Save support now validates imported save envelopes and provides manual JSON export/import. New Game/Continue requests persistent browser storage where supported; this remains best-effort and does not replace external backups. `docs/RESEARCH_AND_UPGRADE_NOTES.md` records the technical rationale and sources. The full standalone Deep Research report was not available as a file in this session; only the user's pasted findings summary and source inspection were available.

### Additional v0.3.0 validation

- Global TypeScript 5.8.3 `transpileModule` syntax parsing: 156 TypeScript files, 0 syntax diagnostics. This checks syntax only, not project type correctness.
- `npm ci --offline` confirmed the required packages are not cached (`ENOTCACHED`); the earlier online install timed out with npm registry DNS `EAI_AGAIN`.
- Full `tsc --noEmit`, ESLint, Vitest, Vite build and browser smoke remain unverified.

### Remaining integration risks

- Gameplay and civilization PRNG instances are created at module initialization. The custom seed entered in New Game is not yet propagated into every Phase 4–9 subsystem; terrain and the new climate model do use the active world seed.
- Climate is a seeded game-scale abstraction, not a scientific weather solver. Eight nearby-water terrain probes are used per moisture multiplier query; performance has not been profiled with large farm counts.
- The separate stockpile does not preserve tool durability. Villager workers currently use temporary tool inventories, so per-villager tool ownership/wear remains unimplemented.
- UI rendering, saves and the source changes have not been exercised in a real browser session.
