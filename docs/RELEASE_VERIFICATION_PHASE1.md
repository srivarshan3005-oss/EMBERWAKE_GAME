# EMBERWAKE Ultimate World Game — v0.3.2 Phase 1 Verification Report

## Package

- Package version: `0.3.2`
- Source baseline: `EMBERWAKE-GREAT-PETRIFICATION-CINEMATIC-UPGRADE-v0.3.1.zip`
- Release intent: incremental playable-systems milestone; not the final game release.
- Source files from the v0.3.1 archive: 191 preserved, 0 missing.
- Additional source/docs files: `src/expansion/ResourceNodeVisualModule.ts`, `docs/ULTIMATE_TRANSFORMATION_AUDIT.md`, `docs/ULTIMATE_WORLD_GAME_PHASE1.md`, `docs/RELEASE_VERIFICATION_PHASE1.md`.

## Changes in v0.3.2

- Connected gameplay resource targets to the E-key interaction provider.
- Added instanced visuals driven by the same resource-node manager as the gather action.
- Added local guest display name with a strict local-only label.
- Added three survivor jacket colour palettes that update the actual player avatar materials.
- Added four local save choices: the legacy `autosave` slot and three journey slots.
- Added active-slot persistence, slot listing, save timestamps in the lobby, and active-slot autosave.
- Added regression-test source for interaction mapping and independent save-slot round-trips.
- Preserved the existing controller, camera, collision, world, gameplay/civilization modules, cinematic, and save section format.

## Verification results

| Check | Result | Evidence / limitation |
|---|---|---|
| Original v0.3.1 archive paths | Passed | 191 original files; no missing paths in working tree |
| Package version metadata | Passed | `package.json` and both lockfile package version fields match `0.3.2` |
| TypeScript syntax parse | Passed | 158 `src/` and `tests/` TypeScript files; 0 parse diagnostics using globally installed TypeScript 5.8.3 |
| Local source imports | Passed | Static relative and `@/` import scan found 0 unresolved local imports |
| `npm ci` | Blocked | Timed out while attempting dependency retrieval; incomplete `node_modules` excluded from archive |
| `npm run typecheck` | Blocked | Missing `node` and `vite/client` type definitions in incomplete dependency installation |
| `npm test` | Blocked | `vitest` executable unavailable in incomplete dependency installation |
| `npm run lint` | Blocked | `eslint` executable unavailable in incomplete dependency installation |
| Production build | Not verified | Build requires the unavailable type packages and Vite dependency graph |
| Browser/GPU gameplay | Not run | No browser automation or Windows 11 GPU runtime was available |
| GitHub Pages | Not deployed | No confirmed repository and no deployment action performed |

A syntax parse is not a typecheck. Static import validation is not a production build. Test source added is not evidence that tests passed. No FPS or photorealism claim is made.

## Known remaining work

- Execute `npm ci`, `npm run verify`, and browser gameplay tests on Windows 11 with a complete network-enabled npm install.
- Verify E-key gathering, inventory deltas, depleted-node visuals, respawn and save/load in the actual browser.
- Verify local profile and outfit selection through reloads and restricted-storage fallback.
- Implement and verify end-to-end petrified-human investigation/revival and functional revived NPCs.
- Implement visible NPC pathfinding, schedules, work output and settlement changes.
- Implement authored region/biome progression and ocean/island/boat exploration.
- Improve character rigging, animation quality, audio and authored environmental assets.
- Add comprehensive settings/accessibility and performance profiling.
- Multiplayer remains out of scope until a sustainable, genuinely functioning backend exists.
- No weapon crafting or weapon-use mechanics are included in this teen-safe implementation milestone.

## Windows 11 verification commands

From the extracted project folder in PowerShell:

```powershell
Set-ExecutionPolicy -Scope Process -ExecutionPolicy Bypass
npm ci
npm run verify
npm run dev
```

Then verify: choose a save slot → set local guest name/outfit → begin a new journey → skip the intro → move/jump/sprint → approach a visible resource → press E → confirm inventory change → save → reload → continue the same slot.
