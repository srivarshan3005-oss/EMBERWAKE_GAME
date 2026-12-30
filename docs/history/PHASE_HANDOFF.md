# PHASE_HANDOFF — Claude 1: Foundation and Core Engine (Phases 1–3)

Status: Phases 1, 2 and 3 implemented and verified as described below. Not deployed to GitHub Pages (no push was performed; the URL https://srivarshan3005-oss.github.io/EMBERWAKE/ is still only a target).

## Implemented
**Phase 1 — Architecture/foundation**
- Vite + TypeScript (strict) + Three.js app, ESLint, Vitest, GitHub Actions CI (`ci.yml`) and Pages deploy (`deploy.yml`, base path `/EMBERWAKE/`).
- Module system with dependency ordering, cycle/missing-dependency detection, per-module error quarantine; typed EventBus; typed service registry; fixed-timestep loop with render interpolation.
- Shared contracts (`src/shared/**`): types, regions, lore (eras/communities/characters), events (extensible by declaration merging), service tokens, player/world/input/interaction/save/game/UI contracts, reserved interfaces for Claude 2 and 3.
- Save system: one `SaveManager`, IndexedDB storage (+ memory fallback), versioned sections, ordered restore, late-registration restore, corrupt-section isolation, autosave (60 s / pause / menu).
- Game flow: main menu (New Game with optional seed, Continue), pause menu (Resume / Save / Main Menu), HUD (interaction prompt, region banner, day/clock, F3 debug), toasts, WebGL-failure message.
- Docs: ARCHITECTURE.md, INTERFACE_CONTRACT.md, README.md.

**Phase 2 — Player/camera/controls/interactions**
- Pure character physics (`PlayerMotor`): camera-relative walk/sprint, jump, gravity, step/slope limits with wall sliding, wading/swimming with buoyancy, world-border clamp, speed modifiers, sprint blocking, control locks.
- Collision against solid features (trees, rocks, ore outcrops, pillars).
- Third/first-person camera (V), zoom, pitch clamp, terrain avoidance, interpolated rendering; placeholder low-poly traveller avatar with walk animation.
- Input: keyboard, mouse (pointer lock), wheel, on-screen touch joystick/look/buttons, rebindable additive actions, gameplay lock.
- Interaction system: priority/distance/facing targeting, static interactables, dynamic providers; every world feature is interactable and emits `world:featureInteracted`.

**Phase 3 — World engine**
- Deterministic 2048×2048 world with all 7 regions (blended, domain-warped), rivers, beaches, oceans/islands, terraced ruins plateau, ocean border; 11 biomes; verified spawn in Verdant Expanse for every tested seed.
- Chunk streaming (64 units), seamless normals across chunk borders, time-budgeted mesh building, per-chunk GPU cleanup.
- Procedural features per biome with stable ids, persisted removal, instanced low-poly rendering; mineral outcrops in highlands, ruin pillars in Forgotten Reach.
- Day/night cycle, sky colour, fog, sun/moon/stars, optional shadows (high quality), water plane.
- Region discovery (persisted) and region banner.

## Public interfaces and exports
See INTERFACE_CONTRACT.md. Entry points for other teams: `src/gameplay/index.ts` (`gameplayModules`), `src/civilization/index.ts` (`civilizationModules`); both ship empty and are already spread into `src/modules.ts`.

## Dependencies on other phases
None to run. Reserved tokens `Inventory`, `Research`, `Npcs`, `Quests` have interfaces but **no implementations yet** (Claude 2/3). Gathering is not implemented; the hook is `world:featureInteracted` + `world.removeFeature`.

## Files that must not be overwritten
`src/core/**`, `src/shared/**`, `src/config/**`, `src/save/**`, `src/input/**`, `src/player/**`, `src/world/**`, `src/interaction/**`, `src/ui/**`, `src/game/**`, `src/main.ts`, `src/modules.ts`, `index.html`, `vite.config.ts`, `tsconfig.json`, `eslint.config.js`, `.github/**`.

## Commands
```
npm ci
npm run typecheck && npm run lint && npm test && npm run build   # or: npm run verify
npm run dev
# optional real-browser smoke (needs playwright): npm run build && npx vite preview --port 4173 & python3 scripts/smoke.py
```

## Actual results (executed in this session, Node 22, TypeScript 6, Vite 8, Vitest 5)
- `tsc --noEmit`: 0 errors. `eslint .`: 0 errors, 0 warnings.
- `vitest run`: **7 files, 71 tests, all passed** (core 14, save 7 incl. IndexedDB via fake-indexeddb, input 6, interaction 5, player 14, world 19, integration 6).
- `vite build`: success, `dist/assets/index-*.js` 605 kB (156 kB gzip) + 1.2 kB html.
- Real-browser smoke (headless Chromium, software WebGL/SwiftShader, `?quality=low`): menu rendered over orbiting backdrop → New Game → walked/ran → pause → Save → Resume → page reload → Continue restored the saved seed and position. 0 console errors or page errors.
- Measured generation cost (Node): terrain mesh ≈ 7.3 ms/chunk, features ≈ 1.5 ms/chunk, `heightAt` ≈ 2.2 µs.

## Known limitations / unresolved
1. Rendering was only checked in headless software-GL Chromium (5–37 fps there), **not on a real GPU or an Android device**; real frame rates are unmeasured. Touch controls were never exercised on a real touch device.
2. Chunk meshing runs on the main thread (≈ one 7 ms chunk per frame while streaming; likely 15–25 ms on low-end phones). Moving generation to a Web Worker is the obvious next optimisation; generation functions are pure so this is straightforward.
3. `getHeightAt` is the exact height function while the mesh is a 2-unit grid, so feet can sit up to a few tenths of a unit off the visible triangle on steep ground.
4. DOM modules (HUD, menu, touch controls, DOM input) are covered only by the browser smoke test, not by unit tests.
5. Pointer-lock + Escape handling differs between browsers; Esc may need one extra click to re-capture the mouse after resuming.
6. Placeholder art: primitive avatar and low-poly props, flat un-animated water, no audio. No WebGPU path. No NPCs/wildlife (Claude 3), no survival/crafting/research (Claude 2).
7. Changing generation constants or algorithms changes worlds for existing saves; bump `world` saveVersion if you do.

## Integration instructions
1. Claude 2 drops `src/gameplay/**` (+ tests) and exports modules from `src/gameplay/index.ts`; Claude 3 does the same for `src/civilization/**`.
2. Add new npm dependencies sparingly (append to `package.json`; run `npm install`; commit the lockfile).
3. Register Saveables with reserved ids; extend `GameEvents` by declaration merging; register services under the existing tokens.
4. Run `npm run verify` after merging. Then push to `main` of `srivarshan3005-oss/EMBERWAKE` and enable Pages (Settings → Pages → Source: GitHub Actions).

## File tree
  .github/workflows/ci.yml
  .github/workflows/deploy.yml
  scripts/smoke.py
  src/civilization/index.ts
  src/config/constants.ts
  src/config/gameConfig.ts
  src/core/EventBus.ts
  src/core/Game.ts
  src/core/GameLoop.ts
  src/core/Logger.ts
  src/core/ModuleManager.ts
  src/core/Noise.ts
  src/core/Rng.ts
  src/core/ServiceRegistry.ts
  src/core/math.ts
  src/game/FlowModule.ts
  src/game/GameStateModule.ts
  src/gameplay/index.ts
  src/input/DomInput.ts
  src/input/InputModule.ts
  src/input/InputState.ts
  src/input/TouchControls.ts
  src/interaction/InteractionModule.ts
  src/interaction/InteractionSystem.ts
  src/main.ts
  src/modules.ts
  src/player/CameraRig.ts
  src/player/PlayerAvatar.ts
  src/player/PlayerModule.ts
  src/player/PlayerMotor.ts
  src/player/collision.ts
  src/save/IndexedDbSaveStorage.ts
  src/save/MemorySaveStorage.ts
  src/save/SaveManager.ts
  src/save/SaveModule.ts
  src/shared/contracts/extension.ts
  src/shared/contracts/game.ts
  src/shared/contracts/input.ts
  src/shared/contracts/interaction.ts
  src/shared/contracts/module.ts
  src/shared/contracts/player.ts
  src/shared/contracts/save.ts
  src/shared/contracts/world.ts
  src/shared/events.ts
  src/shared/lore.ts
  src/shared/regions.ts
  src/shared/tokens.ts
  src/shared/types.ts
  src/ui/HudModule.ts
  src/ui/UiModule.ts
  src/world/ChunkRenderer.ts
  src/world/FeatureGenerator.ts
  src/world/FeatureRenderer.ts
  src/world/SkyLighting.ts
  src/world/TerrainMesher.ts
  src/world/TerrainSampler.ts
  src/world/WorldClock.ts
  src/world/WorldModule.ts
  src/world/WorldService.ts
  tests/civilization/.gitkeep
  tests/core/core.test.ts
  tests/gameplay/.gitkeep
  tests/input/input.test.ts
  tests/integration/foundation.test.ts
  tests/interaction/interaction.test.ts
  tests/player/player.test.ts
  tests/save/save.test.ts
  tests/world/world.test.ts
  package.json, package-lock.json, tsconfig.json, vite.config.ts, eslint.config.js, index.html, public/.nojekyll, .gitignore
  README.md, ARCHITECTURE.md, INTERFACE_CONTRACT.md, PHASE_HANDOFF.md
