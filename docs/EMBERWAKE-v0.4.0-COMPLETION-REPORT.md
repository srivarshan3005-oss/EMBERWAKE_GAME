# EMBERWAKE v0.4.0 — Completion and Verification Report

**Release designation:** Integration-repair milestone / vertical-slice maintenance build
**Checkpoint:** `EMBERWAKE-ULTIMATE-WORLD-GAME-PHASE1-v0.3.2.zip`
**Report date:** 12 December 2026
**Package version:** `0.4.0`
**Status:** Source changes applied; focused runtime smoke checks passed; full dependency-backed verification and browser deployment remain blocked/unverified.

> This is not a claim that the entire long-term EMBERWAKE master brief is complete. It is a contained repair release built on the supplied game checkpoint.

## 1. Baseline audit

### Supplied archive inventory

- 195 files in the extracted project.
- 159 TypeScript files across application source, tests and configuration.
- 122 files under `src/`.
- 38 files under `tests/`.
- 14 files under `docs/` before this report and licence register were added.
- Two GitHub Actions workflows were present (CI and Pages deployment).
- The public asset folder contained `.nojekyll`; no external 3D model, texture or audio files were found in the archive.
- Baseline archive SHA-256: `9e15936b3af450e9275ee6f44a8dd89cc7f02a6bd576bd75c72226dc78133c0a`.

### Architecture observed

The checkpoint uses TypeScript, Three.js, Vite, WebGL and a modular application composition root. Core services include a game loop/event bus/service registry, streamed procedural world, player and camera controller, IndexedDB save service, UI, cinematic and atmosphere modules, interaction, gameplay systems and the civilization simulation. The existing Vite base path is `/EMBERWAKE/`; CI and Pages workflows are already present.

### Feature inventory

| Area | Source-level status | Verification status / notes |
|---|---|---|
| Third-person player, camera, movement, jump, sprint and crouch | Implemented in the source architecture | Existing headless player tests are present; full browser playtest not performed in this run |
| Procedural terrain and chunk streaming | Implemented | Source and tests present; no performance measurement in this run |
| Cinematic intro and procedural atmosphere | Implemented as presentation modules | Browser/GPU visual quality not verified in this run |
| Local guest profile, outfit palette, save slots and import/export | Implemented in source | Local-browser persistence not re-tested in an actual browser here |
| Resource nodes and resource visuals | Implemented and connected through gameplay APIs | Focused state reset check performed; complete player-driven browser flow not re-tested |
| Inventory, crafting, construction, farming and survival vitals | Implemented as gameplay systems | Existing tests present; full Vitest suite could not run in this environment |
| Science, research and technology progression | Implemented as gameplay systems | Existing tests present; full suite could not run in this environment |
| Villagers, diplomacy, trade, wildlife, events, story and quests | Implemented as simulation systems | Source and tests present; README documents missing 3D NPC/quest presentation, dialogue, audio and full pathfinding |
| Complete character creator / animated equipment inspection | Partial | Current profile customization is a jacket palette, not a full creator |
| Multiple fully playable biomes, islands, ships and ocean exploration | Partial / not demonstrated as complete | Region definitions exist; further terrain placement, activity content and hands-on testing remain |
| NPC visual animation and full navigation | Partial | Simulation/job logic exists; full 3D presentation and pathfinding are not complete |
| Online accounts, cloud saves and online multiplayer | Not implemented | Static GitHub Pages has no game backend; local profiles are browser-local only |
| End-to-end polished release | Not verified | Browser and Windows 11 verification are still required |

## 2. Defect repaired

The New Journey flow calls the central `SaveManager.resetAll()`. The original v0.3.2 gameplay and civilization save adapters did not expose complete reset handlers for their full persisted domains. As a result, a fresh journey could inherit prior gameplay inventory/progression or civilization state instead of consistently returning all modules to their initial state.

A second edge case was addressed: loading a saved civilization world must not replace the original fresh-world baseline. Otherwise the next reset could simply restore the previously loaded save rather than a clean world.

## 3. Files modified

1. `src/gameplay/contracts/ports.ts` — added optional `SaveContributor.reset()` contract.
2. `src/gameplay/GameplayModule.ts` — captures a post-initialization fresh baseline and restores it through the module's validated deserialize path.
3. `src/gameplay/FoundationGameplayModule.ts` — forwards the gameplay reset hook through the Foundation save adapter.
4. `src/civilization/world.ts` — captures the initial world-simulation baseline and restores it without redefining it during ordinary save loading.
5. `src/civilization/FoundationCivilizationModule.ts` — exposes the civilization world's reset hook to the shared save manager.
6. `tests/gameplay/integration.test.ts` — adds a gameplay new-journey reset regression test.
7. `tests/civilization/world.test.ts` — adds fresh-reset and load-then-reset regression coverage.
8. `package.json` and `package-lock.json` — aligned package version to `0.4.0`; dependency versions were not changed.
9. `README.md` and `index.html` — updated release naming/status information.
10. `docs/ASSET_LICENCE_REGISTER.md` — records what was and was not found/bundled.

## 4. Features implemented in this milestone

- Shared save contributor contract supports optional fresh-state reset.
- Gameplay reset clears the gameplay contributor state through its own serialization/deserialization implementation: inventory, vitals, resources, crafting, construction, farming, research, settlement progression and gameplay statistics.
- Civilization reset restores the original simulation baseline: villagers and their relationships, diplomacy/trade state, wildlife, world events, story and quest state, and day counters represented in the world save.
- Foundation adapters expose those reset hooks to `SaveManager.resetAll()`.
- Loading an existing world no longer mutates the original civilization fresh-state baseline.
- Added focused regression tests for both reset domains.

## 5. Test commands and actual results

| Check | Result | Evidence / limitation |
|---|---|---|
| `npm ci --no-audit --no-fund` | BLOCKED | The attempt timed out after 240 seconds. A complete dependency installation was not available; incomplete `node_modules` contents are excluded from the release ZIP. |
| TypeScript syntax parse | PASS (narrow check) | Parsed 159 `.ts`/`.tsx` files with the globally available TypeScript 5.8.3 parser; zero syntax diagnostics. This is not a full project typecheck. |
| Local import path scan | PASS (narrow check) | Checked relative and `@/` local import targets across those TypeScript files; zero unresolved local source paths found. |
| Gameplay reset runtime smoke | PASS (focused) | Executed `createGameplay` directly with test ports; changed inventory, health, research and construction, then verified reset restored fresh state. |
| Civilization reset runtime smoke | PASS (focused) | Executed `WorldSystem` with test dependencies; mutated villagers, diplomacy, day, wildlife and quest state, serialized/loaded it, then verified reset returned to the original baseline. |
| `npm run typecheck` | NOT RUN | Complete locked dependencies were unavailable; syntax parsing is not a substitute for typechecking. |
| `npm run lint` | NOT RUN | ESLint package binary unavailable after the failed install. |
| `npm test` | NOT RUN | Vitest package binary unavailable after the failed install. The added regression tests have not been run by Vitest in this environment. |
| `npm run build` | NOT RUN | Vite and complete project dependencies unavailable. |
| Browser gameplay / WebGL | NOT RUN | No browser automation session was available for an end-to-end playthrough. |
| Windows 11 execution | NOT RUN | The execution environment for this run was Linux, not the user's Windows laptop. |

The existing historical test counts in the checkpoint's documentation are not presented as new v0.4.0 test results.

## 6. Build status

**Not built in this environment.** The dependency installation timeout prevented an honest production build. The project retains its locked dependency versions and the configured npm scripts; no dependency versions were blindly replaced and the lockfile was not regenerated from a partial installation.

## 7. Browser and performance status

- Actual game browser launch: not verified.
- Startup-to-playable time: not measured.
- FPS/frame time/draw calls/triangle count/memory: not measured.
- Windows 11 laptop/GPU performance: not measured.
- No 60 FPS or smooth-performance guarantee is made.

## 8. Asset licence status

No external model, texture or audio files were found in the supplied checkpoint; no external art assets were added for v0.4.0. The asset sources researched for future use are listed in `docs/ASSET_LICENCE_REGISTER.md`. A full transitive npm dependency licence report was not generated because dependency installation did not complete.

## 9. Deployment status

**Not deployed.** The source contains GitHub Actions workflows and Vite's `/EMBERWAKE/` base path. The target repository URL returned HTTP/API `404 Not Found` through the available GitHub connector, so its public existence/access could not be confirmed. No commit, push, repository creation or Pages deployment was performed. The target Pages URL has not been opened or verified and is not represented as live.

Target supplied in the project brief:

- Repository: `https://github.com/srivarshan3005-oss/EMBERWAKE`
- Pages URL: `https://srivarshan3005-oss.github.io/EMBERWAKE/`

## 10. Remaining work / release blockers

- Run a clean `npm ci`, then `npm run typecheck`, `npm run lint`, `npm test` and `npm run build` in an environment with npm registry access.
- Run browser testing of startup, menu, profile, new/continue journey, third-person movement, interaction, gathering, inventory, crafting, survival, research, NPC/civilization panels and save/load/refresh.
- Test on the target Windows 11 laptop and record actual GPU/FPS/frame-time measurements.
- Propagate the chosen New Game seed into all Phase 4–9 procedural RNG systems; the existing README already documents this limitation.
- Complete NPC 3D presentation, dialogue and full navigation/pathfinding.
- Complete and test further region, ocean, sailing and island gameplay before describing them as released playable content.
- Improve the profile/character creator beyond the current jacket-colour selection if the full creator remains a requirement.
- Perform a complete dependency licence audit and add notices where required.
- Confirm the repository is public and accessible, configure Pages to use GitHub Actions, push the verified source, wait for the workflow to finish, and open the published URL.

## 11. Windows 11 instructions

Requirements recorded by the project: Node.js `20.19+` (Node 22 recommended), npm `10+`, and a current browser with WebGL support.

From PowerShell in the extracted project folder:

```powershell
Set-ExecutionPolicy -Scope Process -ExecutionPolicy Bypass
.\scripts\run.ps1
```

For checks after dependencies are installed:

```powershell
.\scripts\verify.ps1
```

The release retains the original project scripts. A successful run on the user's Windows 11 device has not been verified as part of this report.

## 12. Archive checksum

The SHA-256 checksum for the final downloadable ZIP is supplied in the companion `EMBERWAKE-v0.4.0-CHECKSUM.txt` file and in the completion report delivered alongside the ZIP. It is not embedded as a self-referential checksum inside the same ZIP.
