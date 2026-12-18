# EMBERWAKE — Final Verification Report

## Current results (18 December 2026, Linux, Node 22, headless Chromium)
- Integrity, typecheck, lint, production build: passed
- Unit tests 777/777; server tests 21/21
- Gameplay E2E: 96/96 (g3/g4 run after the button change, g1/g2 rerun at the end)
- Co-op E2E t1-t5 and t7-t11: passed. t3 failed once (host avatar position) and passed on rerun
- Co-op t6: did not finish within the 290 s command limit; 27 checks passed. The fifth-player refusal was verified by a separate temporary script (smaller viewport)
- Manual WebRTC (t11): offer, answer, connect, shared state, chat and kick passed between two browser contexts on one machine

## Changes
- src/arena/arenaStyles.ts: lobby chip buttons 32px -> 44px
- scripts/gameplay-e2e/g3-mobile-pwa.mjs: offline check now boots the game and taps through (old check looked for text the lobby no longer shows)
- scripts/coop-e2e/t1-single.mjs: ignores only the refused localhost:8787 probe

## Remaining verification (after GitHub publication, 18 December 2026)
- Windows 11 and real Android/iOS devices: not independently tested in this report.
- Two separate networks, real microphones/speakers and TURN-required NATs: not verified.
- Offline reload after stopping the web server: not verified.
- GitHub push and Actions: verified for commit `5f2eedb43db77a4d542deb86877dfdf70718bc22`; CI and Pages build/deploy runs completed successfully.
- Deployed Pages: entry page and lobby UI, manifest, service worker, precache manifest and both production JavaScript bundles were fetched successfully. This is a delivery check, not a hands-on WebGL gameplay or device acceptance test.

---

## Earlier reports (historical)

# EMBERWAKE v0.8.0 — Integration and Devil's-Advocate Verification Report

## Release status

**Status: integrated source candidate — not fully release-certified.** The source merge and package structure are complete, but the environment could not install the locked frontend dependencies, so the TypeScript build, lint, Vitest suites, production bundle and real-browser gameplay checks remain unverified. Do not interpret this report as a claim that the game has passed a complete end-to-end release test.

## Sources and exact coverage

The merge was rebuilt from the two uploaded source archives, using the unified gameplay project as the base:

| Source | SHA-256 | Entries with files |
|---|---|---:|
| `EMBERWAKE-ULTIMATE-UNIFIED-GAMEPLAY-VERIFIED-FINAL.zip` | `54f39ac47e86cdf46e992e883b0450aea7ca966da4185753e9365bfb78cdfdb6` | 463 |
| `EMBERWAKE-ARENA-v0.8.0-SCIENCE-FIXED.zip` | `f02aec2e3dfe96d2bd444d40e098170ab66e4ffdd85c1b7dedb8955d0b13a5d4` | 452 |

Relative-path comparison:

- 401 paths overlap between the archives.
- 356 overlapping files were byte-identical.
- 45 overlapping files differed and required a source selection or a hand merge.
- 62 paths were unique to the unified project; 51 were unique to Arena.
- Every one of the 463 unified paths and all 452 Arena paths is present in the final source tree. **Missing source paths: 0.**
- The working project contains 515 files: the 514-path union of the source archives plus this added `SECURITY.md` policy. Build output, `node_modules`, caches and the local install attempt are not part of the deliverable.

Of the 45 conflicting paths, the current project retains the unified version for 29, the Arena version for 7, and hand-merges 9. The unified selections preserve the single module composition root, game start/flow, service worker, save APIs, multiplayer contracts, server integration and input/gameplay adapters. Arena selections preserve the fixed science age catalogue/hub, Arena styling, revival mission additions, mobile smoke improvements and science tests. The nine hand-merged files are `README.md`, `package.json`, `package-lock.json`, `vite.config.ts`, `src/arena/ArenaLobbyScreen.ts`, `src/arena/ArenaModule.ts`, `src/game/flow/FlowUi.ts`, `tests/integration/engine-wiring.test.ts` and `tests/science/reliability.test.ts`.

The original archives' `docs/verification/` screenshots, logs and reports are retained as source evidence. They are not claimed as tests of this newly merged release.

## Integration decisions and flow

- `src/modules.ts` remains the single authoritative composition root. The unified engine, Survival/gameplay, civilization, world, exploration, progression, character/revival, save, UI, communications, co-op audio and multiplayer modules are registered there alongside the Arena module. Duplicate module identifiers are rejected by `ModuleManager`.
- Arena owns the first-launch lobby. From there, `SURVIVAL MODE` enters the original Survival menu, `START MATCH` enters Arena, and `CO-OP SESSION` opens the existing shared Co-op panel. The Survival menu retains its Co-op entry as a second navigation path.
- Arena retains the unified BattleWorld rival/NPC bridge, Arena match HUD, hero perks, reward integration and protected stone/thaw state. `GIVE UP` is only actionable while still petrified and is disabled during thawing; the event handler repeats the phase guard rather than relying only on the disabled button.
- Arena `DUO`/`SQUAD` values are saved presets only. Arena matches currently run locally against AI rivals; there is no connected human Arena squad or Arena matchmaking. The lobby now says this explicitly rather than showing empty slots as connected peers.
- Survival Co-op is a separate system for up to four players through direct WebRTC links or an optional self-hosted signaling server. It is not Arena matchmaking, and it is not a globally hosted matchmaking service. Existing limitations around host authority, partial synchronization and TURN/NAT support remain.
- The unified service worker and manifest remain authoritative. Source inspection finds one service-worker registration in `src/pwa/mobileShell.ts`; the Vite build plugin stamps the production worker with a build ID and the generated asset precache. The built worker lifecycle is not runtime-verified here.
- Package scripts, lockfile and Vite configuration were merged rather than blindly replaced. The package version is `0.8.0`; `npm ls --package-lock-only --depth=0` validates the lock graph against the manifest. The package engine range is `^22.22.2 || >=24.15.0` (Node 22.22.2+ or 24.15.0+), with npm `10+`.
- README Windows PowerShell commands and optional browser-E2E setup were updated. GitHub CI and Pages workflows are retained. No remote repository was published or modified.

## Devil's-advocate findings fixed in this pass

1. **Stored profile-name HTML injection:** the editable local profile name had been interpolated into Arena `innerHTML`. The top profile identity and player slot now use text nodes / `textContent`; a regression test supplies an `<img>` payload and asserts it remains text.
2. **Misleading Arena squad claims:** unconnected slots had been labelled as Duo Link peers. The lobby now identifies those slots as unavailable, labels the selection a team preset and warns that Arena squads are not connected.
3. **Co-op hard to reach from the first screen:** the lobby had no direct Co-op navigation. A `CO-OP SESSION` control now emits the existing `multiplayer:open` event. A regression test checks that the shared Co-op modal opens and closes.
4. **Stale E2E startup assumptions:** several old browser scenarios still expected the Survival title menu to be the first screen and expected the old `MAIN MENU` / `BATTLE LOBBY` labels. The gameplay and Co-op E2E helpers were updated for the Arena-first v0.8.0 flow and now navigate into Survival intentionally. These scenarios are corrected in source but could not be executed in this environment.
5. **Vacuous progression assertions:** two science/revival test expectations used `|| true`, allowing them to pass without checking anything. Those tautologies were removed; real prerequisite and progression assertions remain. The tests have not been run here because Vitest could not be installed.
6. **GIVE UP regression coverage:** the Arena integration test now checks that the button is disabled during thawing and that even a programmatically dispatched click cannot leave the player in the active match's thaw state. This new Vitest assertion is not yet executed.
7. **Documentation mismatch:** stale “two-player only”/“voice not available” statements in the current README/menu copy were corrected where superseded by the current four-player Co-op implementation. The older Duo document is explicitly historical.
8. **Security/release disclosures:** `SECURITY.md` now records the project threat model and deployment cautions. A project-wide `LICENSE` was not invented because neither source archive provided one; choose and add a project license before public open-source redistribution. Dependency/asset notices remain in `THIRD_PARTY_NOTICES.md` and `ASSET_LICENSES.md`.
9. **PWA smoke/build contract mismatch:** the offline smoke script and Arena upgrade documentation expect a generated `precache.json`, but the Vite post-build hook previously only stamped the worker. The hook now emits `dist/precache.json` with the build ID and the same precache path list embedded in `dist/sw.js`, excluding the worker itself and avoiding a self-reference. It now fails the production build if the worker is missing or either required placeholder is absent, rather than only logging a warning. An isolated smoke harness executed the actual transformed Vite plugin hook against a sample output tree and verified the JSON/worker build IDs and path list; the full production build and browser cache assertion remain unexecuted.
10. **Weak “idle technology” check:** the science content test treated “has an age assignment” as equivalent to “is a legitimate progression milestone,” which could let a technology with no gameplay reward pass. It now requires every technology without a recipe, structure, crop or passive effect to be explicitly marked `milestone: true`. The 102-item catalogue was checked statically; this strengthened Vitest assertion is awaiting execution.
11. **PowerShell run-script URL drift:** `scripts/run.ps1` described the old `/EMBERWAKE/` dev URL while Vite is configured with `/EMBERWAKE_GAME/`. The PowerShell help text now matches the actual Vite base path and the Node version guidance is exact. PowerShell execution remains untested because PowerShell is unavailable in this sandbox.
12. **Legacy smoke/setup instructions:** the optional `scripts/smoke.py` still expected the pre-Arena `Begin New Journey` and `Continue Journey` UI labels and the old Pages base. It now follows the lobby-first → Survival menu → Deploy → save → reload → Resume flow and uses `/EMBERWAKE_GAME/`. `docs/WINDOWS_11_SETUP.md` now reflects v0.8.0, the locked Node version range, and current base path. These browser steps remain unexecuted until the build and Playwright dependencies are available. README quick-start comments and the extracted-folder path were also aligned with the actual ZIP root and Vite base. The Arena upgrade guide was corrected to distinguish offline AI Arena presets from separate Survival Co-op and to remove an obsolete “10 missing age assignments” failure note from the earlier Arena-only checkpoint. **GitHub Pages path drift:** one Windows setup paragraph still pointed to the older `/EMBERWAKE/` repository despite the actual checked-in workflow, repository helper and Vite base targeting `/EMBERWAKE_GAME/`; it now consistently documents the `EMBERWAKE_GAME` path and warns that the remote-push helper requires explicit authorization. Package engine metadata and PowerShell guards were also tightened to supported Node 22/24 ranges.

## Checks actually executed

Environment: Linux sandbox, Node.js `v22.16.0`, npm `10.9.2`, global TypeScript `5.8.3`. The package engine range is `^22.22.2 || >=24.15.0`. The available Node 22.16.0 is below the supported 22.x minimum; Node 24.15.0+ is not installed.

| Check / exact command | Result | Counts / note |
|---|---|---|
| ZIP CRC: `ZipFile.testzip()` on both uploaded archives | PASS | Both archives returned `None`; no corrupt member found. |
| Source path/hash inventory: compare both ZIP members to the release tree | PASS | 463/463 unified paths, 452/452 Arena paths present; 0 missing paths. Conflict categories: 29 unified, 7 Arena, 9 hand-merged. |
| Final archive CRC, fresh extraction and per-file hash comparison | PASS | 515 archive entries; all 515 extracted files match the packaged source tree byte-for-byte by SHA-256; all 463 unified and 452 Arena source paths are present. |
| Dependency metadata: `npm ls --package-lock-only --depth=0` | PASS | Root package and locked direct dependency graph resolve consistently. This does not install dependencies or test their runtime. |
| PWA manifest/icons and registration source inspection | PASS (static) | Manifest JSON parsed; all 3 declared icon paths exist; exactly 1 service-worker registration exists in `src`; build-hook source emits `precache.json`. This is not an installed/offline browser test. |
| Vite PWA post-build hook smoke: isolated TypeScript-transformed `offlineServiceWorker().closeBundle()` harness | PASS (isolated) | Actual hook executed against a temporary sample build tree and re-run against the freshly extracted final archive; generated `precache.json`, matching build ID, included asset paths and removed both worker placeholders. Full Vite build remains blocked. |
| Source integrity: `node scripts/check-project-integrity.mjs` | PASS with parser shim | Executed with a temporary symlink to global TypeScript 5.8.3 because project `node_modules` could not be installed. 349 TS source/test files, 64 Markdown files, 1,587 relative imports, 7 Markdown links, 0 parser diagnostics and 0 integrity failures. |
| Script syntax: `find . -path './node_modules' -prune -o -type f -name '*.mjs' -print0 \| xargs -0 -r -n1 node --check` | PASS | 26 `.mjs` files parsed by Node. |
| Python smoke-script syntax: `python3 -m py_compile scripts/smoke.py scripts/pwa-save-smoke.py scripts/mobile-smoke.py scripts/desktop-smoke.py scripts/science-smoke.py` | PASS | 5 browser-smoke Python scripts compile; browser execution was not performed. |
| Science definitions and progression functions: isolated TypeScript-transformed source harness (`validateAges`, `validateTechTree`, `validateScienceContent`, `analyseReachability`) | PASS (data-level execution) | 102 unique technologies; 15 ages; 102 technologies assigned exactly once; zero age/tree/content errors, missing prerequisites, cycles, missing recipe/blueprint/crop unlock targets or unreachable technologies/recipes/blueprints. Also validated 117 recipes, 80 blueprints, 6 crops, 36 experiments, 140 items, 24 resource nodes, 14 compounds and 40 objectives. This executes the project’s pure validation/reachability functions against source data but is not full gameplay runtime execution. |
| Science knowledge-margin calculations from the reliability test formulas | PASS (data-level calculation) | Total technology cost 2,915; one-time sources 3,466 (18.9% margin, greater than 5% threshold). Early three-age tech cost 40; early survival sources 48 (120%, above 50% threshold); no early tech requires a listed late-game material. The Vitest scenario itself remains unexecuted. |
| Vacuous/skip scan: `grep -RInE '\|\| true|expect\(true\)|it\.skip|describe\.skip|test\.skip|\.todo\(' tests` | PASS (no matches) | No matching no-op assertion or explicitly skipped test was found by this scan. |
| `npm run test:server` | PASS | 21 passed, 0 failed, 0 skipped, 4 suites. Includes HTTP health, WebSocket protocol/framing, authentication, rooms, reconnect, rate limits and host/room security. |
| `npm ci --no-audit --no-fund` | BLOCKED | Registry request failed with `EAI_AGAIN` / network DNS resolution; install did not complete. npm also warned that current Node 22.16.0 is below locked package engine requirements. |
| `npm ci --offline --no-audit --no-fund` | BLOCKED | Failed `ENOTCACHED`; required package tarball absent from local npm cache. |
| `npm run typecheck` | BLOCKED | Exit 2: installed type declarations for `node` and `vite/client` are absent because install did not complete. |
| `npm run lint` | BLOCKED | Exit 127: `eslint` executable is not installed. |
| `npm test -- --reporter=dot` | BLOCKED | Exit 127: `vitest` executable is not installed. Arena, science, unit and integration tests did not run. |
| `npm run build` | BLOCKED | Exit 2 at TypeScript prerequisite due missing `node` and `vite/client` type definitions; no production `dist/` was generated. |
| `npm run test:coop-e2e` | BLOCKED | Runner attempted the production build; it stopped at the missing TypeScript declarations. No E2E scenario ran. |
| `npm run test:gameplay` | BLOCKED | Runner attempted the production build; it stopped at the missing TypeScript declarations. No E2E scenario ran. |
| Mobile / desktop / PWA / offline / save-load browser smoke | NOT RUN | These scripts require a served production preview. No `dist/` could be built. No browser gameplay claims are made. |
| Windows PowerShell scripts | NOT RUN | PowerShell is not installed in this Linux sandbox; Windows commands were inspected but not executed. |
| `npm audit` | NOT RUN | Complete dependency installation and a successful registry connection were unavailable. |

## Science and progression details

The isolated data-level harness transpiled the source definitions and executed the project's `validateAges`, `validateTechTree`, `validateScienceContent` and `analyseReachability` functions. It found 102 unique technologies, 15 ages and exactly one age assignment for every technology; no duplicate/unknown/missing age entries, missing prerequisites, cycles, missing recipe/blueprint/crop unlock targets or unreachable technologies/recipes/blueprints. The catalogue includes 117 recipes, 80 blueprints, 6 crops, 36 experiments, 140 items, 24 resource nodes, 14 compounds, 40 objectives and 51 missions.

The source data-level knowledge-economy calculation found total technology costs of 2,915 knowledge and 3,466 one-time sources (18.9% above total costs, clearing the 5% reliability threshold). The first three ages cost 40 knowledge, while first-age-to-third-age survival experiments/objectives provide 48 (120% of cost); no tech in those ages requires a listed late-game material. These checks execute pure source validation/reachability and arithmetic in an isolated harness, not the full progression runtime, save/reload or mission reward gameplay. The corresponding Vitest reliability and gameplay scenarios still need to run in a supported dependency environment.

## Windows 11 PowerShell commands

Use Node.js `22.22.2+` within major 22, or Node.js `24.15.0+`, and npm `10+`. In PowerShell, from the directory containing the downloaded ZIP:

```powershell
Expand-Archive .\EMBERWAKE-ULTIMATE-ONE-MAIN-COMPLETE-FINAL.zip -DestinationPath .
Set-Location .\EMBERWAKE-ULTIMATE-ONE-MAIN-COMPLETE-FINAL
node --version
npm --version
npm ci
npm run dev
```

Open the local URL printed by Vite. For the normal repository deployment path, the configured base is `/EMBERWAKE_GAME/`.

Production and automated checks:

```powershell
npm run build
npm run verify
npm run test:server
```

Optional real-browser checks (install only when needed):

```powershell
npm install --no-save playwright
npx playwright install chromium
npm run test:gameplay
npm run test:coop-e2e
```

The optional signaling server can be started separately with `npm run server`; `npm run dev:coop` starts the local development server plus Vite. The scripts `scripts/run.ps1` and `scripts/verify.ps1` enforce the required Node version and install locked dependencies when necessary.

## Known limitations — not represented as “100% complete”

- The combined TypeScript compilation, lint, Vitest suite and Vite production build did not pass or fail on code semantics: they could not run because frontend dependencies were absent. They must be run on Node `22.22.2+` (major 22) or `24.15.0+`, with registry access.
- The new Arena security/navigation/GIVE UP regression tests and the updated gameplay/Co-op E2E scripts remain unexecuted.
- No in-browser confirmation exists for Survival/Arena transitions, mobile touch, desktop keyboard/pointer lock, PWA installation/update/offline startup, or save/load/reload.
- The Co-op server unit suite passed, but real two-/four-client WebRTC sessions, voice, TURN/NAT behavior and separate-device connectivity were not tested in this pass. Co-op remains host-authoritative and is not a fully synchronized anti-cheat RPG simulation.
- Arena DUO/SQUAD are presets only; Arena currently remains solo against simulated AI rivals.
- No physical Windows 11, Android, iOS, Safari, GPU, or public deployment test was performed. GitHub workflows were not run and nothing was pushed.
- Region terrain placement, NPC pathfinding and other gameplay limitations documented in the original project docs remain outside the scope of a source merge and require normal playtesting.
- Neither source archive supplied a root project license. Do not assume the project is open-source or redistribute it under an invented license.

**Conclusion:** all source paths from both uploads are present in one integrated project, and several cross-project flow/security/documentation defects were corrected. Source integrity, science catalogue consistency, lockfile metadata and server tests passed. The game cannot honestly be called “100% fully verified” until a supported environment completes the dependency-backed build, test and browser acceptance suite documented above.
