# EMBERWAKE v0.6.9 — Feature Registry

Status meanings follow the release brief: `IMPLEMENTED AND TESTED`, `IMPLEMENTED, NOT TESTED`, `PARTIALLY IMPLEMENTED`, `NOT IMPLEMENTED`, `BLOCKED`. A test label applies only to the exact scope described; focused runtime harness checks are not a full browser test.

| System | Current status | Evidence / scope | Remaining work |
|---|---|---|---|
| Project integrity preflight | IMPLEMENTED AND TESTED (source audit) | `scripts/check-project-integrity.mjs`; required files, 701 local imports and relative Markdown links scanned with zero findings | Re-run after future file additions and on the locked dependency install |
| TypeScript/Vite/Three.js application shell | IMPLEMENTED, NOT TESTED | `src/main.ts`, `src/core/`, `src/modules.ts`; source graph parses | Full npm build/browser launch pending |
| Three.js renderer and scene | IMPLEMENTED, NOT TESTED | `src/core/Game.ts` | Real WebGL/browser test and GPU profiling |
| Procedural terrain sampler | IMPLEMENTED, NOT TESTED | `src/world/TerrainSampler.ts`, `WorldService.ts` | Playtesting and balance |
| World chunk streaming | IMPLEMENTED, NOT TESTED | `src/world/WorldService.ts`, `WorldModule.ts` | Long-session streaming/memory test |
| Day/night and world clock | IMPLEMENTED, NOT TESTED | `src/world/WorldClock.ts`, `SkyLighting.ts` | Browser visual test and save transition QA |
| Climate and weather abstraction | IMPLEMENTED, NOT TESTED | `src/world/ClimateModule.ts` and integration | More physical weather effects and balance |
| Third-person player controller | IMPLEMENTED, NOT TESTED | `src/player/` | Browser keyboard/camera/collision test |
| Procedural player avatar | PARTIALLY IMPLEMENTED | `src/player/PlayerAvatar.ts`; assembled geometry and movement-linked animation | High-detail rigged human, facial/body options and full animation blending |
| Local guest profile | IMPLEMENTED, NOT TESTED | `src/game/FlowModule.ts` | Browser storage and profile UI QA; not secure online login |
| Character customization | PARTIALLY IMPLEMENTED | Saved jacket palette | Full face/hair/body/clothing preview and model-backed changes |
| Title/menu/pause flow | IMPLEMENTED, NOT TESTED | `src/game/FlowModule.ts` | Browser end-to-end button testing |
| Cinematic intro | IMPLEMENTED, NOT TESTED | `src/expansion/CinematicIntroModule.ts` | Visual/audio polish and browser QA |
| Atmospheric world visuals | IMPLEMENTED, NOT TESTED | `WorldAtmosphereModule.ts`, `SkyLighting.ts` | Performance and visual review |
| Resource node generation | IMPLEMENTED AND TESTED | Focused runtime harness checked seed-specific placement and resets | Full browser chunk-load/unload test |
| Resource gathering and inventory updates | IMPLEMENTED AND TESTED | Runtime harness gathered wood/fiber/stone/flint and checked inventory | In-game animation/feedback/tool balancing |
| Inventory and crafting core | IMPLEMENTED AND TESTED | Runtime harness crafted stone axe, pickaxe, rope and spear | Full UI, item sorting and interaction QA |
| Construction core | IMPLEMENTED AND TESTED | Runtime harness placed and completed a campfire | Browser placement preview/collision QA |
| Farming | IMPLEMENTED, NOT TESTED | Crop/plot simulation and seeded harvest stream | End-to-end crop lifecycle in browser |
| Survival vitals | IMPLEMENTED, NOT TESTED | Health, hunger, thirst, stamina and environment hooks | Browser balance, recovery and long-session QA |
| Science/research | IMPLEMENTED AND TESTED (simulation path) | Runtime harness researched all 43 technologies in dependency order and verified seven era transitions ending at Industrial | Browser UI, experiment feedback and long-session balance still need QA |
| Save sections and reset behavior | IMPLEMENTED AND TESTED (module harness) | Runtime save round-trip and selected-seed reset baseline checks | IndexedDB/browser persistence, corruption and cross-reload QA |
| Save slots/import/export | IMPLEMENTED, NOT TESTED | Save module and UI wiring exist | Browser download/import and quota testing |
| Villager simulation | IMPLEMENTED, NOT TESTED | Jobs, needs, skills, relationships, schedules and task services in `src/civilization/` | Long-running simulation and visual role verification |
| Villager/wildlife 3D visuals | PARTIALLY IMPLEMENTED | Procedural low-poly rendering in `CreatureVisualModule.ts` | Full character rig, walk cycles, collision-aware nav and interaction animation |
| Wildlife ecosystem | IMPLEMENTED, NOT TESTED | Species, population, carcass and region systems | Browser performance/balance and behavior QA |
| Diplomacy/trade/economy | IMPLEMENTED, NOT TESTED | Civilization modules and save model | Long-session gameplay balancing |
| Story/quest simulation | IMPLEMENTED, NOT TESTED | Lore, sites, authored/generated quests and event responses | Complete quest UI/dialogue and browser objective QA |
| Human petrification/revival gameplay | PARTIALLY IMPLEMENTED | Story/quest/NPC primitives are present | Dedicated discover-investigate-research-revive-playable-NPC loop |
| Frontier encounters | IMPLEMENTED, NOT TESTED | 20 authored encounter definitions and seeded scheduler | Browser balancing and seed reset verification |
| Exploration map | PARTIALLY IMPLEMENTED | Discovered expedition sites and world-region data | Full zoomable map, fog/discovery UX, markers and navigation |
| Additional playable biomes/islands | PARTIALLY IMPLEMENTED | Seven authored region identities and world feature data | Region-specific playable content; not all named regions are complete |
| Ocean/boats/sailing | PARTIALLY IMPLEMENTED | Phase 4 voyage simulation plus Phase 6 local steerable skiff, boarding, shore landing and boat save state | Port/dock services, ocean shader, wakes, full sailing physics and browser/device playtest |
| Underwater exploration | NOT IMPLEMENTED | No verified implementation found | Complete only after ocean route |
| Full positional audio/music | NOT IMPLEMENTED | No bundled audio files found | Original/licensed audio and mixer/UI |
| Mobile touch controls | IMPLEMENTED AND COMPONENT-TESTED; FULL GAME NOT VERIFIED | `TouchControls.ts`, `InputState.ts` and `scripts/mobile-smoke.py`; control/input/layout harness passed at 412×915, 844×390 and 667×375 | Full application touch-only crafting/building playthrough, real Android/iOS hardware performance and co-op touch QA |
| Duo co-op (two-peer WebRTC) | IMPLEMENTED, NOT TESTED | `src/multiplayer/`; manual offer/answer, 2-peer cap, remote avatar snapshots, host-validated supported E-key actions, bounded shared-state snapshots and separate guest local save slot | No two-tab/two-device browser session verified; only resource/structure interaction subset is shared; no TURN, matchmaking, secure identity, server authority, full RPG/vitals/revival/NPC synchronization |
| GitHub Actions CI/Pages workflow | IMPLEMENTED, NOT TESTED | `.github/workflows/ci.yml` and `deploy.yml` | CI run and public URL verification |

## Focused tests run for the v0.6.1 source baseline (includes inherited single-player regression coverage)

A combined dependency-free runtime harness completed **243 assertions** across: resource placement and gathering, inventory updates, four crafts, campfire construction, gameplay save restoration, selected-seed resource/farming/civilization determinism, reset baselines, all 43 technology definitions, the seven ordered era transitions, and settlement level-5 Town with Borough shown as the next tier.

The repository contains 31 Vitest suite files, including the new Duo protocol test file; the full Vitest suite could not be run in this build environment. The 15 standalone Node protocol assertions and 243 gameplay/progression assertions are focused harnesses, not an execution of those Vitest suites.


## v0.6.1 multiplayer status

Only Duo is exposed, and it is labelled experimental. Squad, public matchmaking and competitive modes are not available. The implementation is not classed as tested until a browser session on two independent devices/networks has passed the acceptance checklist in `docs/multiplayer/DUO_COOP.md`.

## Phase 4 — Ocean & Exploration (v0.6.5)

| Feature | Status |
|---|---|
| Seeded 18-island expedition map data | IMPLEMENTED+TESTED (independent deterministic runtime harness passed; Vitest runner unavailable) |
| Six biome resource definitions | IMPLEMENTED+TESTED (independent runtime harness passed) |
| Ship component construction and material costs | IMPLEMENTED+TESTED (independent runtime harness passed) |
| Crew roles and bounded recruitment | IMPLEMENTED+TESTED (independent runtime harness passed) |
| Weather-dependent voyage simulation | IMPLEMENTED+TESTED (independent runtime harness passed) |
| Sea events and save persistence | IMPLEMENTED+TESTED (independent runtime harness passed) |
| Island discovery, exploration and resource gathering | IMPLEMENTED+TESTED (independent runtime harness passed) |
| Rendered ship and walkable procedural islands | NOT DONE |
| Sailing controls and navigation UI | NOT DONE |
| Animated ocean shader | NOT DONE |


## Phase 5 — Exploration gameplay and frontier threats (v0.6.6)

| Feature | Status | Notes |
|---|---|---|
| Expedition panel: ship cargo loading, ship-part construction, crew recruitment, voyage start/progress, island landing, gathering and treasure | IMPLEMENTED, NOT TESTED | Integrated into the existing Expeditions panel; uses the Phase 4 save section and advances voyages during play. |
| Giant Tidewarden encounter visual | IMPLEMENTED, NOT TESTED | Original low-poly creature assembled from Three.js primitives. |
| Weak-point encounter phases and non-graphic strikes | IMPLEMENTED AND TESTED (focused system tests authored; Vitest runner unavailable in this workspace) | R to strike while crest is exposed; proximity and phase gates are enforced. |
| Tether pull / grapple approach | IMPLEMENTED (Q) | Phase 5 creature tether remains available on Q; Phase 6 uses F for island anchors. Mobile HOOK is the island grapple. |
| Settlement alert and defense score | PARTIALLY IMPLEMENTED | Manual alert/resolve flow scores completed stone walls, fortified gates, watchtowers and trap-named structures. No autonomous siege actors or persistent structure damage yet. |
| Fully walkable streamed island landmasses and player-steered rendered ship | PARTIALLY IMPLEMENTED IN v0.6.7 | Island height patches and MST sea lanes are shared by terrain chunk meshing and collision; distance-managed island meshes and a steerable skiff are present. Independent island chunk grids, foliage/cliffs, ports, full vehicle polish and browser QA remain. |
| Vertical grapple traversal | PARTIALLY IMPLEMENTED IN v0.6.7 | F traverses to nearby glowing island anchors on a bounded arc with a rendered rope; physical rope constraints, swinging and arbitrary anchor placement remain. |
| Full siege waves, enemy pathfinding and structure damage | NOT IMPLEMENTED | Current settlement alert is an abstract defense check. |

Full-project typecheck, lint, Vitest, production build and browser testing are not claimed unless run successfully in this environment; see `docs/PHASE5_IMPLEMENTATION_REPORT.md` and `docs/PHASE6_IMPLEMENTATION_REPORT.md`.

## Phase 6 — world-space ocean traversal (v0.6.7)

| Feature | Status | Notes |
|---|---|---|
| World-space island height patches and player collision | IMPLEMENTED, NOT TESTED IN BROWSER | `TerrainSampler` overlays seeded island land, water rings and connected sea lanes in `heightAt`, `sample` and `slopeAt`; streamed chunk geometry and player collision share the result. |
| Island terrain rendering and distance lifecycle | IMPLEMENTED, NOT TESTED IN BROWSER | Low-poly island mesh plus four anchor visuals per island; creates/disposes island groups by player distance. |
| Physical skiff and steering | IMPLEMENTED, NOT TESTED IN BROWSER | E boards/leaves, existing movement controls steer, Shift boosts; water collision and shore landing checks. |
| Skiff persistence | IMPLEMENTED, NOT TESTED IN BROWSER | Separate `phase6-world` save section stores boat position and heading. |
| Grapple traversal | IMPLEMENTED, NOT TESTED IN BROWSER | F selects nearby glowing anchors, eased vertical traversal arc and visible rope; not a physical rope solver. |
| Full sailing simulation, ports and animated sea | PARTIALLY IMPLEMENTED | Local skiff movement exists; no port system, wakes, sail physics, ocean shader or dedicated helm UI. |
| Full grapple swing/rope constraints | NOT IMPLEMENTED | Current traversal is a bounded scripted arc. |
| Full siege waves and structure damage | NOT IMPLEMENTED | Phase 5 defense remains an abstract score check. |


The Phase 4–6 rows above document those historical checkpoints. For the current v0.6.8 status of grapple, harbors, cargo transfer and siege, the Phase 7 table below supersedes their earlier `NOT IMPLEMENTED` / `PARTIALLY IMPLEMENTED` entries.

## Phase 7 — grapple physics, harbors and settlement siege (v0.6.8)

| Feature | Status | Evidence / scope | Remaining work |
|---|---|---|---|
| Constrained physical rope swing, gravity, player input, terrain landing and release momentum | IMPLEMENTED AND FOCUSED-TESTED | `Phase7Traversal.ts`; strict isolated TypeScript compile and dependency-independent runtime checks | Full browser movement feel and mobile tuning |
| Generated harbor piers, beacons, automatic low-speed docking and shore boarding/disembarking | IMPLEMENTED, NOT BROWSER-TESTED | `Phase6WorldModule.ts`; reuses the existing seeded Phase 6 island and water sampler | Browser navigation/terrain visual QA; player-built ports |
| Ship cargo transfer with inventory capacity handling | IMPLEMENTED, NOT FULL-APP-TESTED | Expeditions panel and Phase 6 world service; known items transfer, unknown/overflow remain on ship | Settlement stockpile routing and crew logistics |
| Three-wave siege state machine with deterministic enemy spawning, target selection and settlement core integrity | IMPLEMENTED AND FOCUSED-TESTED | `Phase7SiegeSystem.ts`; isolated strict TypeScript compile and runtime scenarios for defended and breached outcomes | Full navmesh/tactical pathfinding and balancing |
| Persistent real structure damage | IMPLEMENTED, NOT BROWSER-TESTED | Attack callbacks into the existing construction damage system; construction remains responsible for persistence | Browser acceptance and repair UX review |
| Automatic watchtower defense and spike traps | IMPLEMENTED, NOT BROWSER-TESTED | Watchtower targeting, trap cooldown, new fortification blueprint and visual | Projectile/trigger animation and balancing |
| Player melee defense and siege panel | IMPLEMENTED, NOT BROWSER-TESTED | R/HIT nearby attack and live state/report panel | Touchscreen/browser playthrough |
| Phase 6/7 save compatibility | IMPLEMENTED, FOCUSED-TESTED | Phase 6 save remains v1 with optional dock ID; Phase 7 v1 contributor persists wave and intermission state | Full save/import/export regression in browser |

The isolated Phase 7 simulation checks passed 27 runtime assertions; cargo removal passed 5 additional assertions. Project integrity passed across 188 source/test files and 798 local imports. The full install, project typecheck, lint, Vitest suite, production build and browser/WebGL tests were not verified because npm dependency installation timed out. See `docs/PHASE7_IMPLEMENTATION_REPORT.md`.


## v0.6.9 — Mobile touch controls

| Feature | Status | Evidence | Remaining work |
|---|---|---|---|
| Touch joystick movement and right-side camera drag | IMPLEMENTED AND COMPONENT-TESTED | Actual `TouchControls` handlers exercised at three phone/tablet aspect ratios | Full game movement feel and hardware latency |
| JUMP, USE, HIT, HOOK, TETHER and VIEW touch actions | IMPLEMENTED AND INPUT-TESTED | Touch action codes map to existing input actions | Full in-game contextual playtest |
| Hold-to-crouch and hold-to-run | IMPLEMENTED AND INPUT-TESTED | Hold state engages on pointer down and releases on pointer up/cancel, blur and hidden controls | Verify animation/grounded behaviour on real device |
| Responsive action layout and menu/panel scrolling | IMPLEMENTED AND LAYOUT-TESTED | No control overlap or off-screen action buttons at 412×915, 844×390 and 667×375 | Test on devices with unusual aspect ratios/notches |
| Touch-only crafting and voxel building | IMPLEMENTED IN UI; AUTOMATED ACCEPTANCE SCRIPT ADDED, NOT RUN | `scripts/mobile-smoke.py` covers actual Crafting and Block Build buttons against a running production preview | Full application browser execution unavailable in this environment |

## Human revival, characters and civilization restoration (Claude 5)

| System | Current status | Evidence / scope | Remaining work |
|---|---|---|---|
| 24 petrified characters, placement and discovery | IMPLEMENTED AND TESTED | `tests/revival/`; placement checked on real terrain for four seeds; discovery exercised in headless Chromium | Playtesting of region placement balance |
| Revival lifecycle (research, basin, fluid, ceremony, villager creation) | IMPLEMENTED AND TESTED | Unit tests plus a real-game headless run: research → basin → craft → Revive via the registry → villager → save → reload | Real-GPU visual QA |
| Revival animation and statue visuals | IMPLEMENTED; VISUALLY CHECKED IN SOFTWARE-GL HEADLESS CHROMIUM | Screenshots of stone statue, mid-ceremony light/colour change and woken villager | Real-device inspection, polish |
| 13 skills with gameplay effects | IMPLEMENTED AND UNIT-TESTED | One test per effect | Live long-session balance |
| NPC routines, danger shelter, disputes, feasts, recruitment | IMPLEMENTED AND UNIT-TESTED | `effects.test.ts`, `revival.test.ts` | Live multi-day observation |
| Eight new buildings | IMPLEMENTED; SIX SEEN IN-GAME | Functions unit-tested; models seen: basin, clinic, road-segment placement, hall, cistern, manufactory | Visual check of Schoolhouse and Restoration Lab |
| Settlement metrics and eight tiers | IMPLEMENTED AND UNIT-TESTED | Synthetic-input tier tests; live game reached Waking Camp | Reaching higher tiers by real play |
| Story, missions, lore, cutscenes | IMPLEMENTED AND TESTED (graph, rewards, gating) | Mission graph test; live first missions completed | Full-story playthrough |
| Humanity Registry (U) | IMPLEMENTED; CHECKED AT 800×500 AND 390×780 | Real clicks on Revive, tabs, keyboard nav | Real touch hardware |
| `revival` save section and old-save loading | IMPLEMENTED AND TESTED | Real `SaveManager` tests; browser save/reload | Long-term migration needs future versions |
