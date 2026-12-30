# EMBERWAKE — v0.5.0 Release Report

## Release identity

- Project: EMBERWAKE — Rise of Civilization
- Version: 0.5.0
- Source checkpoint: supplied v0.3.2 project plus the previous v0.4.0 fresh-journey reset repair
- Release type: source integration milestone; not a full completion claim
- Distribution: complete source project ZIP, excluding `node_modules`, transient caches and local save data

## What changed in v0.5.0

### 1. Deterministic new-world seed propagation

The New Journey flow now resets the existing save contributors and then broadcasts the selected world seed before preparing the first world chunks. The gameplay layer reseeds resource placement/harvesting and crop-yield randomness. The civilization layer reseeds villagers, civilization/economy decisions, wildlife, world events and generated quests. The corresponding save contributors capture the pristine new-seed baseline so a later New Journey reset does not return to the previous boot-time seed.

### 2. Corrected technology-era milestones

The existing technology data had a milestone mismatch: the technology labelled Electrical Principles was meant to unlock the industrial transition, while the Industrial Age capstone sat one era ahead and was itself marked as a milestone. The corrected progression keeps Electrical Principles as the milestone that opens Industrial and leaves Industrial Age as the final industrial capstone technology. The integration test now verifies the actual final era and all seven ordered transitions.

### 3. Corrected settlement acceptance test

The project defines ten settlement levels. The earlier test expected progression to stop after Town (level 5), even though Borough (level 6) is defined. The test now verifies level 5 Town and Borough as the next tier instead of calling Town the endgame.

### 4. Documentation and release hygiene

- Bumped project metadata and lockfile root version to 0.5.0 without changing dependency versions.
- Added baseline audit, roadmap, feature registry, test report and Windows 11 setup instructions.
- Added asset credits and a lockfile-based npm dependency licence metadata inventory.
- Preserved prior project documentation and source systems.

## Project scale

- 122 TypeScript files under `src/`.
- 14,371 TypeScript source lines under `src/`.
- 36 TypeScript files under `tests/`, including 30 Vitest test suites.
- 5,128 TypeScript test/helper lines.
- 19,499 TypeScript lines across source and tests (not a feature count).

## Verification summary

**Passed:**

- 158 TypeScript files parsed; zero TypeScript parser diagnostics.
- Static AST scan found no unresolved relative or `@/` imports in the source/test TypeScript tree.
- 243 dependency-free runtime assertions passed across gameplay gathering, crafting, construction, save restoration, deterministic seed propagation/reset, all 43 technologies, seven era transitions and settlement level 5/next-tier reporting.
- ZIP integrity and SHA-256 are checked at packaging time; the final hash is supplied with the ZIP delivery message.

**Not verified:**

- `npm ci` did not finish within the available 240-second attempt; dependencies were not fully installed.
- Strict project typecheck, ESLint, complete Vitest run and Vite production build did not run.
- No browser/Playwright playthrough was completed.
- No Windows 11 laptop or RTX 3050 performance measurements were captured.
- No public GitHub Pages deployment was completed or verified. The target repository lookup returned HTTP 404 through the connected GitHub service.

The 243 runtime assertions are useful focused module checks, but do not substitute for the unrun full project verification commands or an actual browser playthrough.

## Current feature completeness

The project has implemented gameplay systems for third-person movement, procedural world generation, streamed terrain, resources, inventory, crafting, construction, survival, farming, research/technology, settlement progression, villagers, wildlife, economy, diplomacy, quests and story. However, several ambitions in the master brief remain incomplete or unverified, including a production-quality rigged human/animation set, full character creator, complete NPC dialogue/pathfinding, dedicated human-revival gameplay loop, finished ocean/boat/island journey, full positional audio/music, complete touch gameplay and browser/GPU performance validation.

This release must not be described as a finished AAA open-world game or as publicly deployed. It is the most updated project package produced in this development session, with concrete source changes and documented verification boundaries.

## Running on Windows 11

1. Extract the ZIP.
2. Open PowerShell in the `EMBERWAKE` directory.
3. Run `npm ci`.
4. Run `Set-ExecutionPolicy -Scope Process -ExecutionPolicy Bypass`.
5. Run `.\scripts\run.ps1` (the helper prints the actual local Vite URL).
6. Open the URL printed by Vite.

For verification, run `npm run typecheck`, `npm run lint`, `npm test` and `npm run build`, or use `.\scripts\verify.ps1`.

See `docs/WINDOWS_11_SETUP.md` and `docs/TEST_REPORT.md` for details.
