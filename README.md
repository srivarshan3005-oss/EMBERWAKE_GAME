# EMBERWAKE — Rise of Civilization · v0.7.0 Frontier Operations Interface


> **v0.6.1 status:** This release adds an experimental two-player WebRTC Duo session using manual offer/answer exchange, host-validated shared E-key interactions, remote avatar snapshots and shared-state transfer. It remains **IMPLEMENTED, NOT TESTED** as an end-to-end multiplayer feature: no browser two-tab or separate-device/network session was verified. The offline-first single-player mode remains the baseline. See `docs/EMBERWAKE-v0.6.1-REPAIR-REPORT.md` and `docs/TEST_REPORT.md` for exact scope and evidence.

A free-first, offline-first 3D browser survival and civilization sandbox. This release combines all nine original phases from the three supplied development tracks, the Phase 10 Frontier Edition, and a cinematic character/world presentation upgrade:

- Claude 1: Foundation, Phases 1–3 (Three.js + Vite + TypeScript)
- Claude 2: Gameplay/survival, Phases 4–6
- Claude 3: Villagers/civilization/wildlife/story, Phases 7–9
- Cinematic presentation: an original layered survivor avatar, a skippable 18-second opening camera sequence, an atmospheric gradient sky/cloud bank, overgrown human-made landmarks, wind-swayed grass and floating environmental motes

The original setting is **Auren**. You play as Kairo and build relationships with Mira, Doran, Sena and Taven while discovering the history of the Vael and the Quenching. The world design defines seven regions (Verdant Expanse, Ironback Highlands, Silverflow Basin, Endless Coast, Sunken Plains, Mistveil Wetlands and Forgotten Reach), six hearth-peoples and eight technology eras from Survival to Industrial. Region anchors and content definitions exist in source; their final terrain placement and balance still need in-game playtesting.

## v0.7.0 Frontier Operations interface

The title screen and touch HUD now use an original premium tactical/frontier visual direction: responsive command-lobby layout, cyan/steel console styling, map-inspired decorative panel, redesigned action buttons and improved mobile spacing. Existing survival/civilization gameplay, saves, profile/outfit selection and experimental Duo Co-op entry points are preserved. See [`docs/FRONTIER_LOBBY_REDESIGN.md`](docs/FRONTIER_LOBBY_REDESIGN.md) for exact scope.

This is a visual/interface upgrade, not a battle-royale conversion. The current project does not include a global matchmaking backend, friends/accounts, a live battle-royale minimap/zone, firearm combat/loot systems or voice chat. Duo Co-op remains experimental two-peer WebRTC and has not been independently verified end-to-end. No paid assets, paid APIs or new hosted services were added.

## Human revival, characters and civilization restoration

A new feature layer (`src/revival/`, documented in [`docs/HUMAN_REVIVAL_AND_RESTORATION.md`](docs/HUMAN_REVIVAL_AND_RESTORATION.md)): 24 original petrified survivors across the seven regions, a science-gated revival process (research Petrification Studies and Restoration Fluid, build a Revival Basin, brew fluid from herbs, charcoal and clay, then wake a sleeper in an 8-second ceremony), persistent revived villagers with 13 skills that have real gameplay effects, NPC routines and relationships, eight new settlement buildings, ten settlement metrics with eight tiers, and an original Stilling/Cradle Protocol story with 40+ missions and lore. Press **U** for the Humanity Registry; a tracker at the top left always shows the next step.

Verified with unit/integration tests and a headless-Chromium run of the real game (revival, save/reload, registry layout). Not verified on real GPUs, Android/iOS devices, or in long play sessions. See the document above for exact scope.

## Run on Windows 11

Requirements: Node.js 20.19+ (Node 22 LTS or later recommended), npm 10+, and a modern browser with WebGL support.

1. Extract this ZIP.
2. Open PowerShell in the extracted `EMBERWAKE` folder.
3. Run:

```powershell
Set-ExecutionPolicy -Scope Process -ExecutionPolicy Bypass
.\scripts\run.ps1
```

4. Open the exact `Local` URL printed by Vite (the default base path is `/EMBERWAKE_GAME/`; set the `EMBERWAKE_BASE` environment variable to change it). Use `npm ci` once if `run.ps1` is not used, and `npm run verify` to run every check.

First run installs pinned npm dependencies (`npm ci`), which requires internet access. After installation, the game runs locally without a paid service, API key, hosted backend, or subscription. Browser graphics performance depends on the PC and GPU.

## Play on a phone (installable app)

Host the built game over HTTPS (GitHub Pages is free), open it in Chrome on Android and tap **Install**, or use Safari's Share, then **Add to Home Screen**, on iPhone. It then runs fullscreen and offline. Full steps: `docs/MOBILE_PWA_INSTALL.md`. Mobile touch test: `python scripts/mobile-smoke.py` (needs Playwright and a running `npm run preview`).

## Verify

```powershell
.\scripts\verify.ps1
```

The verification script also runs `npm run check:integrity`, which checks required files, local TypeScript imports, Markdown links, lockfile version consistency and accidental local environment files.

This runs typecheck, lint, all Vitest suites, and the Vite production build.

## Integration notes and honest status

The Foundation composition root now registers a shared deterministic climate service before gameplay and civilization. Climate now drives farming rain, player temperature exposure and soil moisture loss; severe storms can activate the existing civilization storm event. Civilization goods use a separate persisted settlement stockpile instead of the player backpack. Villager harvesting/farming routes through worker inventories and the stockpile. World saves can be imported/exported as validated JSON, and the game requests persistent browser storage when a player starts or continues a world. The original Phase 10 gameplay and Auren content remain integrated.

The original Claude 3 `harness/` was intentionally not copied over the Foundation project configuration. Claude 2 and Claude 3 source, tests and documentation are preserved in `src/`, `tests/` and `docs/`.

**Not yet independently verified in this environment:** dependency installation has not completed, so the merged TypeScript build, lint, and combined test suite for this cinematic upgrade could not be executed here. The three source tracks were originally tested separately (with Claude 2's tests previously not independently reproduced in our earlier review, and Claude 3 tested against stand-in systems). This ZIP is an integrated candidate, not a claim of zero runtime errors. Run `npm ci` followed by `npm run verify` on Windows 11; share the complete first error if anything fails.

## Experimental Duo co-op (two peers only)

The title menu includes **Duo Co-op · 2 Players (Experimental)**. It uses a browser `RTCPeerConnection` data channel and manual text exchange: one player creates a host offer, the guest applies it and returns an answer, and the host applies that answer. Both clients must use the same deployed game version. It needs HTTPS (or localhost) and direct peer connectivity; no TURN relay or signaling server is included.

After connection, the host starts the shared journey. The guest receives a remote character snapshot and can request supported nearby E-key resource/structure interactions. The host validates and executes those requests, then transfers a bounded serialized shared-world snapshot. The guest's pre-existing solo save slot is preserved by assigning the session a separate local slot. A small in-game Duo status chip reopens the session panel.

This is not yet a complete shared-authority RPG multiplayer implementation. Research/menu commands, consumables, dedicated revival/NPC commands, all player vitals and every progression UI action are not fully synchronized. P2P has no trusted server authority or cheat resistance; STUN-only connectivity can fail behind restrictive NAT/firewalls. Never treat this as ranked or lossless persistent online play. The feature is **IMPLEMENTED, NOT TESTED** until two separate devices and networks complete the documented acceptance flow. See [`docs/multiplayer/DUO_COOP.md`](docs/multiplayer/DUO_COOP.md).

## Known remaining gameplay gaps

- The Phase 7–9 default tribe/region layout is still the documented arbitrary layout; it needs final coordinate tuning against the generated terrain.
- Phase 9 still has no dedicated 3D villager/wildlife/quest UI, dialogue, audio, or full pathfinding. This merge connects the simulation systems but does not invent those missing presentation features.
- The new weather model is a deterministic game abstraction; it does not simulate regional fronts, flood hydrology, lightning, animal migration or clothing insulation.
- The v0.5.0 seed-coherent integration now propagates the selected New Game seed through the gameplay and civilization simulation streams. Remaining work includes dedicated NPC presentation/pathfinding, a complete character creator, additional fully playable regions/islands, and hands-on browser performance/balance testing.
- Browser/mobile performance and real play balance still require hands-on testing.

No paid hosting or cloud service is required for local play.

## Cinematic character and world presentation upgrade

The player character has been replaced with an original procedural 3D survivor model using layered field clothing, a utility harness, expedition pack, facial features, boots and separately animated limbs. The opening sequence plays only when starting a new world; it can be skipped with F or the on-screen button. It temporarily locks movement and then returns camera control to the existing third-person camera rig. Existing movement, jumping, sprinting, collision and save systems are preserved.

A presentation-only world module adds three overgrown post-human landmarks, seeded grass placement with wind motion, and drifting pollen/firefly-like motes near the player. The sky uses a procedural vertical colour gradient and instanced soft cloud bank. These are procedural meshes and materials, not photogrammetry or a photoreal character scan. They require hands-on browser/GPU visual review and performance tuning before claiming a final-quality visual release.

See `docs/CINEMATIC_WORLD_UPGRADE.md` for scope and verification status.

## Frontier Edition upgrade (Phase 10)

The Frontier Edition adds a science-to-civilization progression layer on top of the original Phases 1–9. It introduces **100 new registered content records** (20 materials/supplies, 20 recipes, 20 research technologies, 20 construction blueprints and 20 authored frontier quests), **20 additional seeded world encounters**, and five settlement milestones beyond Town.

### Main controls

| Key | Panel / action |
|---|---|
| `I` | Inventory |
| `C` | Crafting queue |
| `T` | Research and technology |
| `B` | Settlement structures and levels |
| `G` | Voxel building controls |
| `J` | Quest journal and chronicle |
| `M` | Discovered expedition sites |
| `L` | Villager job assignments |
| `N` | Frontier events and manual scouting |
| `O` | Civilization and ecosystem overview |
| `H` | Local climate, forecast and soil-moisture conditions |
| `K` | Settlement stockpile and backpack transfers |
| `E` | Interact with nearby resources and construction sites |
| `Shift` | Sprint (uses stamina) |
| `Ctrl` | Crouch (reduced movement speed) |
| `Esc` | Pause, save and export world |

On touch devices, the left-side joystick moves the survivor and dragging the right side looks around. The action pad includes **JUMP**, **USE**, **HIT**, **HOOK**, **TETHER**, **CROUCH**, **RUN** and **VIEW**; hold **CROUCH** or **RUN**, and tap the other actions. **MENU** opens the same Inventory, Crafting, Research, Structures, Block Build, Expeditions, People, Events, Civilization, Climate and Stockpile panels. The panel tabs scroll horizontally and their content scrolls vertically. The main menu can import a JSON world save; the pause menu can export the current world after saving it. See `docs/MOBILE_TOUCH_CONTROLS.md` for control behaviour and test scope.

New construction blueprints require their listed research, ingredients and work. Voxel blocks consume registered inventory materials, use a grid, can be removed for a material refund and are stored in the save. The frontier encounter scheduler is seeded and its history/schedule is saved.

See `FEATURE_REGISTRY_PHASE10.md` for every Phase 10 record, `docs/RESEARCH_AND_UPGRADE_NOTES.md` for the technical rationale and references, and `docs/UPGRADE_IMPLEMENTATION_REPORT.md` for the exact v0.3.0 changes and validation limits.

### GitHub Pages

The Vite base path is set for a repository named `EMBERWAKE`. The workflow in `.github/workflows/deploy.yml` runs CI checks and deploys the generated `dist/` site when pushed to `main`, once GitHub Pages is configured to use **GitHub Actions**. The static game uses no paid game server or paid API. GitHub Pages remains subject to GitHub's service and account terms; it is not an unconditional forever-hosting guarantee.

## Ultimate World Game Phase 1 · v0.3.2

This update adds a local-only guest profile name, a persistent survivor field-jacket palette selection, and four save choices (the previous `autosave` slot plus three independent journey slots). The active slot is used by continue, manual save, import/export and autosave. Existing autosave data remains selectable after upgrading.

The profile is browser-local and is not an online account. Clearing browser site data can remove local profile settings and saves; use world-save export for backups. Outfit customization currently changes the jacket palette only; it is not a full body/face creator.

See `docs/ULTIMATE_WORLD_GAME_PHASE1.md` for implementation scope, acceptance criteria and items that remain unverified.


## v0.4.0 integration repair (carried forward)

The New Journey reset now returns the gameplay contributor (inventory, vitals, resources, crafting, construction, farming, research, settlement progression and statistics) and the civilization world (villagers, diplomacy, wildlife, events, story and quests) to their initial fresh-world baselines. The save adapters expose these reset hooks to the shared save manager. Loading a saved world no longer replaces the original fresh-world baseline. Regression tests were added for both behaviors.

This milestone does **not** claim completion of the full ultimate-world scope. The selected-seed propagation issue was addressed in v0.5.0; the complete NPC presentation/pathfinding layer, a full character creator, additional fully playable regions/islands, end-to-end browser playtesting, and public deployment remain outstanding or unverified.


## v0.5.0 seed-coherent New Journey (historical)

The selected New Game seed is now propagated after the save manager resets the previous journey and before the new world's chunks are prepared. The `world:seedChanged` event reseeds the resource node manager and crop-yield random stream, then reseeds civilization villagers/economy/diplomacy/trade/growth, wildlife, world events and quests. The gameplay and civilization save contributors capture a fresh baseline for that selected seed. This prevents a new world's random simulation from silently continuing the previous session's boot-time seed. Decorative cloud placement still uses visual-only randomness and does not affect simulation state.

Focused dependency-free runtime checks cover deterministic resource placement, resource/farming random streams, same-seed world reproducibility, fresh-baseline reset, gathering, crafting, construction and gameplay save round-tripping. The complete Vitest/typecheck/lint/Vite build and browser playthrough remain unverified in the present build environment because `npm ci` did not finish. Do not interpret the focused checks as a substitute for the full project verification suite.

See `docs/BASELINE_AUDIT.md`, `docs/FEATURE_REGISTRY.md`, `docs/IMPLEMENTATION_ROADMAP.md`, `docs/TEST_REPORT.md`, `docs/WINDOWS_11_SETUP.md`, `docs/RELEASE_HISTORY.md`, `ASSET_CREDITS.md` and `ASSET_LICENSES.md`.


## v0.6.1 repair and integrity update (base)

This patch corrects the profile-name autocomplete assignment, service-adapter closure capture, declaration-merging lint exception, stale era milestone expectation, foundation climate test fixture, long-running test output/timeouts and browser smoke selectors. It adds a reproducible `check:integrity` command, a current gameplay integration guide, safer `.gitignore` rules and a public-repository preflight before Git push. The check script is included in the verify command and GitHub Actions workflows. The full npm suite/build and browser smoke still need to run after a successful clean dependency install. See `docs/EMBERWAKE-v0.6.1-REPAIR-REPORT.md`.

## v0.6.0 experimental Duo co-op (historical feature milestone)

Version 0.6.0 adds a manual-signaling two-peer WebRTC transport and a limited host-authoritative shared interaction path. See `docs/EMBERWAKE-v0.6.0-RELEASE-REPORT.md`, `docs/TEST_REPORT.md`, and `docs/multiplayer/DUO_COOP.md`. No full browser session, two-device test, production build or public deployment is claimed.

## Phase 1 professional shell foundation (incremental)

The current working upgrade adds a local versioned settings store, live graphics presets, interface scaling, reduced-motion preference, a loading overlay, How to Play and Credits panels, and a save-and-return action from pause. The existing cinematic, local guest profile, outfit choice and save/import/export flow are preserved. The starter science chain receives a regression assertion. See `docs/PHASE1_IMPLEMENTATION_REPORT.md` for exact feature statuses and verification limits. This patch is not marked release-verified until the complete npm and headless-browser checks pass.


## v0.6.2 Phase 1 shell upgrade

This incremental upgrade adds a persistent local settings panel, live graphics presets, UI scale, reduced motion, loading/help/credits panels and updated browser smoke selectors. The complete npm build and headless smoke remain unverified because the dependency installation timed out in this workspace. See `docs/PHASE1_IMPLEMENTATION_REPORT.md`.


## v0.6.3 Phase 2 — staged real-process science

The early materials loop now exposes explicit process stages and intermediate materials: wet clay shaping → drying → kiln firing; copper ore crushing/sorting → furnace smelting; and plant-ash preparation → a simplified glass batch. The Research panel now presents experiment protocols, expected observations, interpretations and trial/knowledge feedback. Approximate temperatures and process notes are educational abstractions, not calibrated industrial simulations. Probabilistic experiment failure/retry and timed measurement logs remain future work.

See `docs/PHASE2_IMPLEMENTATION_REPORT.md` for exact table counts, verification evidence and scientific simplifications. The complete npm/typecheck/lint/test/build and headless-browser checks remain blocked in this environment because `npm ci` timed out.


## v0.6.4 Phase 3 — villager-driven workshop production

- Added the `craftsman` role and `crafting` skill with backward-compatible skill-save defaults.
- Added a persistent settlement workshop queue. Inputs are reserved atomically when orders are queued; outputs enter settlement stock when a craftsman completes the work.
- Craftsmen are automatically assigned while production orders are pending and return to the ordinary job pool when the queue is empty. Player-locked assignments remain protected.
- Production requires a completed matching station; fuelled stations must have fuel. If a station disappears before completion, reserved inputs are refunded and the order becomes blocked; it automatically retries when the station and materials are available again.
- Workshop orders are stored in a separate save contributor and are restored without stale worker ownership.
- Automated workshop tests cover material reservation, missing stations/materials, worker release, station-loss recovery, persistence and villager-driven production.
- Full typecheck, lint, Vitest, production build and browser smoke verification remain pending where dependencies cannot be installed.

## Phase 4 — Ocean & Exploration (v0.6.5)

The Phase 4 exploration module adds seeded island-map data, six biome/resource profiles, ship-part construction, crew roles, weather-aware voyages, sea events, island exploration, resource gathering and treasure claims. See [`docs/PHASE4_OCEAN_EXPLORATION.md`](docs/PHASE4_OCEAN_EXPLORATION.md) for scope, tests and known limitations. The exploration simulation is implemented; rendered sailing, ship controls and streamed island landmasses remain future work.


## v0.6.6 Phase 5 — expedition play loop and frontier threats

The Expeditions panel now connects the Phase 4 voyage simulation to backpack cargo, ship construction, crew recruitment, island landing, gathering and treasure. Phase 5 adds an original giant Tidewarden encounter with exposed weak-point windows, a bounded tether approach, and an abstract settlement-defense alert using completed fortifications. The tether is not yet vertical traversal; walkable island geometry, direct sailing controls, autonomous siege waves and full browser verification remain outstanding. See `docs/PHASE5_IMPLEMENTATION_REPORT.md`.

## v0.6.7 Phase 6 — world-space exploration

Phase 6 projects the deterministic expedition islands into the 3D world with matching terrain height/collision queries, distance-managed island visuals, a steerable boardable skiff, shore disembark checks and a glowing-anchor grapple traversal. The skiff state is stored in its own save section; existing Phase 4/5 save sections remain unchanged. See `docs/PHASE6_WORLD_INTEGRATION.md` for exact scope and limitations.


## v0.6.8 Phase 7 — grapple physics, harbors and settlement siege

Phase 7 replaces the Phase 6 eased grapple arc with a constrained rope swing and carried release momentum; adds generated island harbors, low-speed skiff docking, shore boarding and bounded cargo transfer; and replaces the abstract settlement alert as the active defense UI with deterministic three-wave attacker encounters. Completed structures can take persistent construction-system damage, watchtowers fire automatically, and the new spike trap is unlocked through Fortification research. Existing Phase 4/5/6 saves remain compatible; Phase 7 siege state is stored separately. See [`docs/PHASE7_IMPLEMENTATION_REPORT.md`](docs/PHASE7_IMPLEMENTATION_REPORT.md) for controls, exact scope, verification evidence and limitations.

The isolated Phase 7 simulation passed its strict TypeScript check and 27 dependency-independent runtime assertions; cargo removal passed a separate 5-assertion runtime check. Project parser/import integrity also passed across 188 source/test files and 798 local imports. The full npm install, full typecheck/lint/Vitest/build and browser/WebGL testing are not claimed because dependency installation timed out in this workspace.


## v0.6.9 — mobile touch upgrade

Adds a responsive mobile action pad for jump, interact/gather, attack, island grapple, creature tether, hold-to-crouch, hold-to-run and camera view. Touch input is released when the controls are hidden, gameplay is disabled, the page loses focus or the page becomes hidden. Main-menu and frontier-panel scrolling are tuned for portrait and short landscape viewports. See `docs/MOBILE_TOUCH_CONTROLS.md` for test evidence and unverified full-game/device checks.
