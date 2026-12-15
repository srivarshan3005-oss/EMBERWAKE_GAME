# EMBERWAKE v0.5.0 — Baseline Audit

## Checkpoint and scope

- Authoritative starting checkpoint: `EMBERWAKE-ULTIMATE-WORLD-GAME-PHASE1-v0.3.2.zip`.
- Prior carried-forward repair: v0.4.0 fresh-journey reset handling for gameplay and civilization saves.
- Current version: v0.5.0.
- Project type: single-player, browser-based TypeScript / Three.js / Vite game; offline-first after dependencies are installed.
- Hosting target: static GitHub Pages under `/EMBERWAKE/`; no backend or online account is included.

## Source inventory

Inventory of the current release source tree (excluding `node_modules`):

| Measure | Count |
|---|---:|
| Files in working tree before this report set | 197 |
| TypeScript source files under `src/` | 122 |
| Lines in `src/**/*.ts` | 14,371 |
| TypeScript files under `tests/` (suites and helpers) | 36 |
| Test suites (`*.test.ts`) | 30 |
| Lines in `tests/**/*.ts` | 5,128 |
| Total TypeScript files in `src/` and `tests/` | 158 |
| Total TypeScript lines in `src/` and `tests/` | 19,499 |

The requested 10,000+ code-volume threshold is exceeded by the existing authored TypeScript source alone (14,371 lines). This is a code-size measurement, not a claim of 10,000 finished features or completed requirements.

## Existing architecture observed

| Area | Existing implementation observed |
|---|---|
| Application shell | Vite entry point, module composition root, service registry, typed event bus and game loop |
| Rendering | Three.js WebGL renderer, scene/camera, quality configuration and procedural visuals |
| World | Deterministic terrain sampler, chunk streaming, world feature generation, world clock and climate |
| Player | Third-person controller, camera, movement, jump/sprint/crouch and collision integration |
| Gameplay | Resource nodes, inventory/items, crafting, construction, farming, survival vitals, science and settlement progression |
| Civilization | Villagers, skills/needs/relationships, job simulation, economy, diplomacy, trade, settlement growth and stockpile |
| Wildlife and world | Species/ecosystem simulation, world events, story, generated/authored quests and exploration sites |
| Expansion | Frontier events, voxel construction, survival movement, resource visuals, creature visuals and atmosphere/cinematic modules |
| Saves | Save manager, local browser persistence, save sections, slot selection, import/export and reset hooks |
| Tests | 30 Vitest suites across gameplay, civilization, expansion, world, save, input, player, interaction and core |
| Deployment | Vite project base path, GitHub Actions CI and GitHub Pages workflow |

## v0.5.0 changes made

1. Added a typed `world:seedChanged` event.
2. Made `ResourceNodeManager` switch its seed, clear loaded/depleted/override state and regenerate future resource placement deterministically.
3. Added crop-yield PRNG reseeding.
4. Added gameplay API `reseedWorld(seed)` and recaptured its fresh-save baseline after reseeding.
5. Added reseeding for villagers, civilization random decisions, wildlife, world events and generated quests.
6. Added `WorldSystem.reseed(seed)` to reinitialize the corresponding simulation streams and recapture the fresh-world baseline.
7. Updated New Journey flow to emit the seed-change event after all save contributors reset and before preparing the new world's streamed chunks.
8. Added regression coverage for selected-seed resource generation, PRNG changes and the reset baseline.
9. Corrected the technology milestone alignment so Electrical Principles opens Industrial, while Industrial Age remains the industrial capstone technology.
10. Corrected stale progression test expectations: the complete tech path ends in Industrial, and Town correctly reports Borough as the next settlement tier.
11. Updated version metadata and release documentation.

## Confirmed limitations and release blockers

- The player avatar is procedurally assembled from Three.js geometry; it is not a high-detail scanned human or a production skeletal character rig. Existing movement/limb animation should not be described as AAA motion capture.
- Character creation is limited; the existing guest profile/outfit selection is not a complete face/body/hair/customization editor.
- Villager simulation is present, and a low-poly procedural visual layer exists, but it is not a full dialogue, navigation/pathfinding and high-quality animation system.
- The authored region and encounter definitions do not prove that every listed region/island is a complete, separately playable open-world biome.
- A full boat/sailing route, underwater exploration and large island expedition are not verified as implemented.
- A fully voiced/original soundtrack and complete positional audio experience are not included as verified content.
- Game balance, performance on the user's RTX 3050 laptop, accessibility, touch controls and long-session memory behaviour require in-browser testing.
- No public repository or live Pages release was confirmed. The requested GitHub repository lookup previously returned HTTP 404 through the connected GitHub service.
- Full dependency installation, typecheck, lint, Vitest suite and Vite production build could not be completed in this environment.

## Additional progression findings

The source contained stale acceptance expectations in `tests/gameplay/integration.test.ts`: all 43 technology definitions now support eight eras, but the test expected the final era to be Electrical even though the Industrial milestone was implemented. The test expectation is now Industrial and verifies the seven era transitions. The same test incorrectly expected no next settlement tier after Town; the current ten-tier settlement data defines Borough as level 6, so the assertion now checks that next tier. A direct runtime harness successfully researched all 43 technologies and reached the level-5 Town milestone with Borough correctly shown as next.

## Audit conclusion

This is a substantial existing game codebase with many integrated systems, not a blank prototype. v0.5.0 improves a meaningful cross-system correctness issue. It is not honestly describable as a fully complete AAA open-world game until the remaining gaps are implemented and the full verification matrix is passed.
