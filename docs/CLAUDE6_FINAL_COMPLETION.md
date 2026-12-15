# EMBERWAKE — Claude 6 remaining-work completion record

**Checkpoint:** `EMBERWAKE-CLAUDE-6-WORKING-CHECKPOINT.zip`  
**Prepared:** 2026-12-14  
**Scope:** Remaining work only; existing systems were retained and extended in place.

## Changes in this pass

### Character customization

- Kept the existing shared `PlayerAvatar` and 3D lobby preview.
- Added three face-shape presets: Classic, Round and Angular.
- Expanded hairstyle choices from three to five: Short, Swept, Tied, Curly and Long.
- Expanded field outfit colour choices from three to six.
- Added selectable wearable items: goggles, headband, scarf, dust respirator, scout helmet, armoured shoulder and field radio (plus None).
- Connected the additional choices to the in-world avatar and lobby preview.
- Added three local appearance-profile slots. Appearance selections are saved in browser storage; existing global appearance keys remain available for compatibility.
- Added an in-game Character panel so appearance can be changed without returning to the title menu.

### Existing game panels

Audited the existing `FrontierGamePanelsModule` rather than replacing it. The existing Science/Research, Civilization, Humanity Registry, Inventory, Crafting and Missions/Journal panels were already connected to their simulation services. Their existing implementations were retained. Added the Character panel as a new panel and kept the existing panel/service contracts.

### Mobile touch interface

- Added dedicated BUILD and CHAR quick actions alongside the existing MENU and Pause controls.
- Routed BUILD to the existing construction panel and CHAR to the new Character panel.
- Kept the existing safe-area CSS offsets, pointer-cancel handling, visibility/focus release and listener/component disposal paths.
- Added input coverage for the new touch action codes.

### Camera

- Wired the accessibility camera-movement-strength value into `CameraRig.applyInput`, scaling camera yaw and pitch rotation.
- Preserved the existing mouse/touch sensitivity and invert-Y processing in `InputState`.
- Added focused CameraRig tests for normal and zero camera-motion strength.

## Verification record

| Check | Result | Evidence / limitation |
|---|---|---|
| Uploaded checkpoint ZIP | PASS | `unzip -t` reported no archive errors before extraction. |
| TypeScript syntax/transpile audit | PASS (syntax only) | Global TypeScript transpiler parsed/transpiled 200 `.ts` files across `src/` and `tests/`; zero syntax diagnostics. This is not semantic typechecking. |
| Project integrity script | PASS | `node scripts/check-project-integrity.mjs`: 200 source/test files, 49 Markdown files, 846 local imports checked, 4 Markdown links checked, zero parser diagnostics and zero failures. |
| `npm ci` | BLOCKED | Installation attempts timed out / npm exited with an internal “Exit handler never called” error. The environment did not provide a complete project dependency tree. |
| `npm run typecheck` | BLOCKED | Attempted; TypeScript reported missing `node` and `vite/client` type definitions. |
| `npm run lint` | BLOCKED | Attempted; shell reported `eslint: not found`. |
| Full Vitest suite (`npm test`) | BLOCKED | Attempted; shell reported `vitest: not found`. The earlier checkpoint's 438/438 result predates this pass and is not represented as final verification. |
| Production build (`npm run build`) | BLOCKED | Attempted; the initial TypeScript step stopped on the same missing type definitions, so Vite did not run. |
| Browser testing | NOT RUN | No browser session was executed for this pass. |
| Android / physical-device testing | NOT RUN | No physical Android device was available; notch/safe-area behaviour, touch feel, thermals and performance remain unverified. |

## Known limitations

- The new hairstyle and wearable options use original procedural Three.js geometry; they are stylized options rather than imported character art or a full skeletal wardrobe system.
- Face presets currently adjust the procedural head proportions. They do not provide separate facial feature sculpting or facial animation.
- Appearance profiles are browser-local and are not synchronized between devices or embedded into exported world saves.
- The in-game Character panel and mobile quick actions were source-audited and syntax-parsed but could not be exercised in a live browser because dependencies could not be installed.
- Full TypeScript semantic checking, ESLint, Vitest, Vite build, browser smoke testing and physical-device testing remain required in an environment where `npm ci` succeeds.

## Reproduction commands

Run from the project root in a network-enabled Node.js 22 / npm 10 environment:

```bash
npm ci
npm run check:integrity
npm run typecheck
npm run lint
npm test
npm run build
```

Then run the browser/mobile smoke scripts against the production preview and test on a physical Android device.

## Re-audit and final verification attempt (2026-12-14)

### Source audit

The final archive was extracted and its README and this report were read before editing. The following were confirmed in source (not inferred from the earlier report):

- Character preview and in-game Character panel: `src/game/FlowModule.ts`, `src/game/CharacterPreview.ts`, `src/player/PlayerAvatar.ts`, `src/expansion/FrontierGamePanelsModule.ts`.
- Face presets, five hair silhouettes, six outfit colours and eight wearable selections are connected to the avatar. Three browser-local appearance slots are stored by `FlowModule`.
- Science/Research, Civilization, Humanity Registry, Inventory, Crafting and Missions are existing tabs in `FrontierGamePanelsModule`; they were not duplicated or rewritten.
- BUILD and CHAR quick actions, `pointercancel` / `lostpointercapture`, blur/visibility release, listener cleanup and disposal are in `src/input/TouchControls.ts`. Safe-area insets are applied in `src/ui/UiModule.ts` and `src/ui/MapHudModule.ts`.
- Camera look yaw/pitch multiply input by `runtimeSettings.cameraMotion` in `src/player/CameraRig.ts`; existing sensitivity and invert-Y handling remains in `src/input/InputState.ts` and `src/game/SettingsManager.ts`.
- Settings schema v2 migration and validation are implemented in `src/game/settingsModel.ts`; audio persistence/sanitization is in `src/audio/audioSettings.ts`.

No production feature rewrite was justified by this audit. Added `tests/game/audio-graphics-settings.test.ts` to cover audio round-trip/mute/clamping, graphics validation/preset selection, and legacy settings migration. Existing focused tests already cover avatar appearance, camera movement strength, input action routing/cancellation state, and the legacy SettingsStore.

### Exact commands run in this final attempt

Environment: Node `v22.16.0`, npm `10.9.0`.

| Command / check | Actual result |
|---|---|
| `npm ci --no-audit --no-fund` | Timed out (120 seconds); dependencies were not installed. |
| `npm ci --no-audit --no-fund --fetch-retries=0 --fetch-timeout=20000` | Timed out (45 seconds). |
| HTTPS request to `https://registry.npmjs.org/typescript` | Failed with `Temporary failure in name resolution`; confirms registry DNS/network unavailable in this environment. |
| `npm run typecheck` | BLOCKED, exit 2: missing `node` and `vite/client` type definitions. |
| `npm run lint` | BLOCKED, exit 127: `eslint: not found`. |
| `npm test` | BLOCKED, exit 127: `vitest: not found`. This includes the newly added tests, which remain unexecuted. |
| `npm run build` | BLOCKED, exit 2: TypeScript stopped on missing `node` and `vite/client` type definitions before Vite build. |
| `npm run check:integrity` | PASS after temporarily linking the globally installed TypeScript package (v5.8.3) into the partial `node_modules`: 201 source/test files (including the added focused test), 50 Markdown files, 848 local imports, 6 Markdown links, zero parser diagnostics and zero failures. |
| Browser / Android / iOS | NOT RUN; no browser automation session or physical device was available. |
| Multiplayer end-to-end | NOT RUN; remains experimental and explicitly unverified as described in `docs/multiplayer/DUO_COOP.md`. |

The integrity result is a source/import/link check only. The global TypeScript package was used solely to let the integrity script load its parser; it is not the lockfile-pinned compiler and does not establish a successful project typecheck. The project typecheck, lint, Vitest suite and Vite production build are therefore **not verified**. The prior checkpoint's 438/438 test result predates these changes and is not a final result.

### Final archive hygiene

The deliverable archive is built from project source/configuration/documentation/tests and excludes `node_modules`, `dist`, coverage, caches and temporary artifacts. ZIP listing and `unzip -t` are used to verify archive readability. A successful archive integrity check does not imply a successful application build.

### Remaining release blockers

1. Re-run `npm ci` in a network-enabled Node 22 / npm 10 environment, then run `npm run check:integrity`, `npm run typecheck`, `npm run lint`, `npm test` and `npm run build`.
2. Resolve any failures from the complete test/typecheck/lint/build run, including the added audio/graphics settings tests.
3. Perform browser smoke tests and physical Android/iOS safe-area, pointer and performance checks. None are claimed here.
4. The appearance profiles remain browser-local and are not cloud-synced or embedded into world-save export. Character equipment is procedural/stylized, not a skeletal modular wardrobe system.
