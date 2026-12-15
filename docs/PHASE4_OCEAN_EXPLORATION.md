# EMBERWAKE v0.6.5 — Phase 4: Ocean & Exploration

## Scope delivered

Phase 4 adds an offline, deterministic exploration domain system integrated as a first-class `GameModule` and registered save section (`exploration`). It generates 18 seeded island records across six original biome definitions, each with its own resource list and hazard rating. The system provides ship-component construction, bounded crew recruitment and role skill modifiers, weather-dependent voyage timing, deterministic sea-event outcomes, island discovery/exploration, capped resource gathering, and save/load/reset support.

## Implemented systems

- `src/exploration/definitions.ts`: six island biome definitions, five weather profiles, four ship components and their material costs.
- `src/exploration/ExpeditionSystem.ts`: seeded island generation, ship/cargo, crew, voyage progression, weather effects, sea events, island exploration, harvesting and versioned serialization.
- `src/exploration/ExplorationModule.ts`: service registration and save registration.
- `src/exploration/index.ts`: public module and type exports.
- `src/modules.ts`: additive module composition after civilization.
- `tests/exploration/ExpeditionSystem.test.ts`: deterministic generation, biome integrity, ship construction, crew limits, voyage completion, exploration, harvest caps, treasure claims, sea events and save validation.

## Honest limitations

- The existing world already has a large water plane; Phase 4 does not yet replace it with a dedicated animated ocean shader.
- Island records are generated in the expedition map domain. They are not yet streamed into the Three.js terrain as walkable island landmasses.
- Ships currently exist as simulation state, not a rendered controllable vessel.
- No sailing input controller, navigation UI, minimap, port/dock interaction, treasure-map quest UI or crew recruitment UI is included yet.
- Weather affects voyage speed, hull/component durability and sea-event probability, but is not yet synchronized with the existing local climate renderer.
- Rare trade-off items and advanced island hazards are reserved for later content expansion.

## Verification

Focused strict TypeScript checks passed for the exploration domain, module integration and authored test file using global TypeScript 5.8.3 with temporary ambient declarations for unavailable third-party types. An independent Node runtime harness passed 10/10 scenarios covering deterministic generation, construction, crew limits, voyages, gathering, sea events, treasure, save/load, invalid saves and reset. Project integrity inspection found zero parser diagnostics and zero unresolved local imports (734 local imports checked). `npm ci --ignore-scripts --no-audit --no-fund --prefer-offline` timed out. Project dependencies (including Vite types, ESLint and Vitest) are not installed. Therefore the full-project typecheck, ESLint, Vitest runner, production build and Playwright browser smoke are **not verified**. Do not publish this archive as a fully release-verified build until the full verification script succeeds on a machine with dependencies installed.

## Next phase

Phase 5 should connect exploration to rendered landmasses and ship controls, then introduce original giant-creature encounters, weak-point combat, settlement walls, towers, traps and siege events. Keep this source archive as the Phase 4 checkpoint.
