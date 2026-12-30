# Claude Team 2 — final character system report

Baseline: the supplied `EMBERWAKE_GITHUB_FULL.zip` (commit `88418d2`, v0.8.0), then `EMBERWAKE_GITHUB_FULL_TEAM2.zip` (previous Team 2 delivery), then this stage. Nothing was pushed or deployed.

**The characters are stylised procedural geometry. Nothing in this report claims photorealism.**

## 1. What was implemented in this stage

| # | Request | Implementation | Key files |
|---|---|---|---|
| 1 | Connect character quality to graphics presets with safe fallbacks | The engine publishes the graphics tier and render scale (`IGraphicsService`, `engine:qualityChanged`). `bindCharacterQuality` reads the tier at start-up and follows every change. Character quality understands `low, medium, high, ultra, cinematic` (case-insensitive); the render scale steps it down one tier below 0.8 and two below 0.6. `auto`, `custom`, unknown, missing or malformed values fall back to a device-derived tier (phones, small RAM or few cores start at `low`). A throwing graphics service cannot break the game. **The engine in this repository only defines `low`/`medium`/`high`; there is no Ultra or Cinematic preset to connect to yet.** Those two names are mapped and tested so they work as soon as the graphics settings expose them. | `lod.ts`, `qualityBridge.ts`, `CharacterModule.ts` |
| 2 | Villagers with the character system | `CreatureVisualModule` now builds each villager as a `PlayerAvatar` (named survivors get their preset; revived story characters keep their authored colours, build and hair; everyone else gets a stable look derived from their id). LOD by camera distance, culling beyond the cull distance, walk animation from measured movement speed, need-driven expressions (tired, pain, sad, asleep, focused, happy) and a smile when a gift is received. Safeguards: the old box figure is kept as an automatic fallback if the avatar cannot be built, and above 40 character-system villagers in range the rest use the cheap figure. Simulation, AI, dialogue, missions and interaction code were not touched (only the visual module and a read-only subscription to `villager:gifted`). | `villagerLook.ts`, `CreatureVisualModule.ts` |
| 3 | Remote players: LOD and animation | Remote avatars select LOD from the camera each frame; beyond the cull distance the body is hidden and animation stops. Animation is driven by the replicated speed, grounded and crouch state at the reduced rate for the current LOD. | `RemotePlayerAvatar.ts`, `MultiplayerModule.ts` |
| 4 | Expression sync | Optional integer field `ex` (index 1-8 of the expression list) added to `snapshot` and `psnap`. It is only sent when the local character is showing a non-neutral expression (neutral costs zero bytes). Receivers hold it for 1.2 s and every snapshot refreshes it, so going neutral needs no extra message. Validated as an integer 0-8 on both packet types and in `isRemoteSnapshot`; out-of-range values reject the packet like every other bad field. Older peers ignore the field; older senders simply omit it. Intensity, blink and gaze are never sent. | `DuoProtocol.ts`, `face.ts`, `MultiplayerModule.ts`, `RemotePlayerAvatar.ts` |
| 5 | Material and texture performance | Three material tiers, switchable at runtime on live avatars: `lite` (no sheen, no bump: plain diffuse skin and cloth), `standard` (sheen only), `full` (sheen plus micro-bump). `low` -> lite, `medium` -> standard, `high/ultra/cinematic` -> full. Bump textures are shared, reference-counted and released when no avatar needs them. Combined with the three LODs this cuts a character from 157 meshes / about 17k triangles at LOD 0 to 53 meshes / about 1.6k at LOD 2 and zero when culled. **These savings are counted from the geometry; no GPU timing was measured.** | `lod.ts`, `PlayerAvatar.ts`, `materials.ts` |
| 6 | Cache lifecycle | Added `PlayerAvatar.liveCount` and a live-avatar registry so quality changes reach existing characters and disposed ones are never touched. A 400-operation randomised test (spawn, despawn, LOD, quality, preset, petrify) checks counts after every step and that every cache is empty at the end. | `PlayerAvatar.ts`, `tests/player/avatar-lifecycle.test.ts` |
| 7 | Old saves and customised looks | No stored key or field was renamed or removed. `face` and `brows` default when absent; hostile values are replaced by defaults; seeded survivors keep exactly their old look (verified against output captured from the unmodified code). New tests load a version-1 appearance from storage, round-trip customised characters through save data and storage, and survive corrupt storage. | `appearance.ts`, `tests/character/appearance-ui.test.ts`, `tests/character/presets.test.ts` |
| 8 | Presets through the real UI | The "Look preset" row in the Appearance panel was exercised by clicking its real buttons in a booted `CharacterModule`: each of the five presets updates the player's appearance, the avatar and the stored data, keeps the player's own name, highlights the matching button and un-highlights after a manual edit. Every hair, headwear, face and brow button was also clicked. | `CharacterPanel.ts`, `presets.ts` (`matchPreset`), `tests/character/appearance-ui.test.ts` |
| 9 | Regression tests | 49 new tests this stage in 5 files (126 new tests in 12 files over both stages), listed in section 3. | `tests/` |
| 10 | Nothing removed, no paid assets | No existing feature, file or API was removed. No external asset was added (`ASSET_LICENSES.md` records this). | |

## 2. Exact changed-file list

### Against the original baseline (cumulative, both Team 2 stages)
Modified (13): `ASSET_LICENSES.md`, `src/character/CharacterModule.ts`, `src/character/CharacterPanel.ts`, `src/character/CharacterVisuals.ts`, `src/character/animation.ts`, `src/character/appearance.ts`, `src/expansion/CreatureVisualModule.ts`, `src/multiplayer/DuoProtocol.ts`, `src/multiplayer/MultiplayerModule.ts`, `src/multiplayer/RemotePlayerAvatar.ts`, `src/player/PlayerAvatar.ts` (rewritten), `src/player/PlayerModule.ts`, `tests/character/fakeDom.ts`.

Added: `src/character/` `face.ts`, `geometrySpec.ts`, `lod.ts`, `materials.ts`, `presets.ts`, `proceduralTextures.ts`, `qualityBridge.ts`, `sharedCache.ts`, `villagerLook.ts`; `tests/character/` `animation-smoothing`, `appearance-ui`, `face`, `lod`, `presets`, `procedural-textures`, `quality-bridge`, `shared-cache`, `villager-look` (`.test.ts`) and `bootCharacter.ts`; `tests/multiplayer/expression-sync.test.ts`; `tests/player/avatar-character.test.ts`, `tests/player/avatar-lifecycle.test.ts`; `docs/CLAUDE_2_CHARACTER_UPGRADE.md`, `docs/CLAUDE_2_FINAL_REPORT.md`, `docs/TEAM7_CHARACTER_HANDOFF.md`, `docs/CHARACTER_GLB_MIGRATION.md`.

### This stage only (against `EMBERWAKE_GITHUB_FULL_TEAM2.zip`)
Modified (11): `src/character/CharacterModule.ts`, `src/character/CharacterPanel.ts`, `src/character/face.ts`, `src/character/lod.ts`, `src/character/presets.ts`, `src/expansion/CreatureVisualModule.ts`, `src/multiplayer/DuoProtocol.ts`, `src/multiplayer/MultiplayerModule.ts`, `src/multiplayer/RemotePlayerAvatar.ts`, `src/player/PlayerAvatar.ts`, `tests/character/fakeDom.ts`.
Added (10 plus docs): `src/character/qualityBridge.ts`, `src/character/villagerLook.ts`, `tests/character/appearance-ui.test.ts`, `tests/character/bootCharacter.ts`, `tests/character/quality-bridge.test.ts`, `tests/character/villager-look.test.ts`, `tests/multiplayer/expression-sync.test.ts`, `tests/player/avatar-lifecycle.test.ts`, `docs/CLAUDE_2_FINAL_REPORT.md`, `docs/TEAM7_CHARACTER_HANDOFF.md`, `docs/CHARACTER_GLB_MIGRATION.md`.

## 3. Test report

### The requested repository commands
| Command | Result |
|---|---|
| `npm ci` | **BLOCKED.** `getaddrinfo ENOTFOUND registry.npmjs.org` (the sandbox has no network access). Failure confirmed from the npm debug log. |
| `npm run check:integrity` | **BLOCKED as run.** The script needs the pinned `typescript` package, which cannot be installed. *Informational only:* with the TypeScript 6.0.3 compiler that exists in the sandbox substituted for the pinned one, the script reports 1,699 local imports resolved, 0 parser diagnostics and 0 failures. This is not the project's own dependency set. |
| `npm run typecheck` | **BLOCKED.** No `node_modules` (no `three`, `vite/client`, `@types/node`). |
| `npm run lint` | **BLOCKED.** ESLint and plugins cannot be installed. |
| `npm test` | **BLOCKED.** Vitest cannot be installed. |
| `npm run build` | **BLOCKED.** Vite cannot be installed. |

### Substitute evidence (not a replacement for the commands above)
These used an offline harness kept outside the project (`team2-offline-test-harness.zip`): Node 22 type stripping, a small vitest-compatible runner, and a **stub of three.js** that models the scene graph, colours and resource disposal but renders nothing.

| Evidence | Result |
|---|---|
| 126 new tests in 12 files | 126 pass in the harness |
| Existing suite, every file, baseline commit vs modified tree, same harness | Identical per-test results: 700 pass and 39 fail in both trees. The 39 failures are identical on the untouched baseline and come from stub or missing-dependency limits (for example `fake-indexeddb`, `three` render paths), so no regression was introduced, but those 39 are not verified either way. |
| `tests/core/architecture.test.ts` (no circular runtime imports, module order, required vs optional) using the substituted TypeScript and a patched `__dirname` | 3 of 3 pass |
| Whole-project `tsc` (strict, `noUnusedLocals`, `noUnusedParameters`) with `three` and `vitest` replaced by untyped shims, error sets diffed baseline vs modified | 0 new errors other than ones caused by the untyped-three shim. This does not check use of the real three.js API. |
| `consistent-type-imports` equivalent (`verbatimModuleSyntax`, error 1484) | 0 findings; `any` / `eslint-disable` scan of changed files: no new ones |
| Browser, GPU, frame-time, memory, mobile device, real two-client multiplayer, production build, GitHub Pages | **NOT DONE** |

### New test files
`shared-cache` 3, `lod` 8, `face` 18, `presets` 12, `animation-smoothing` 9, `procedural-textures` 4, `avatar-character` 23, `quality-bridge` 12 (new), `villager-look` 12 (new), `expression-sync` 10 (new), `appearance-ui` 8 (new), `avatar-lifecycle` 7 (new).

## 4. Known limitations
- Ultra and Cinematic exist only as character-quality tiers; the engine does not define those presets here.
- Character quality is not user-adjustable on its own; it follows the engine tier and render scale.
- Material-tier savings and the 40-villager cap are reasoned from counts, not measured on a GPU or phone. The physical (sheen) material is still used at `standard` and above.
- Expression sync sends the expression, not blink or gaze. The local player's own looks (hair, face, preset) are still not replicated to peers: remote players show the default look in their outfit colour.
- Dialogue lines do not yet drive lip-sync: `avatar.face.speak(text)` exists but no dialogue module calls it.
- A villager is a full character, so a settlement of many villagers in view costs more than before; LOD and culling bound it, the numbers are untested on devices.
- The edits to `CharacterPanel`, `CharacterVisuals`, `RemotePlayerAvatar`, `MultiplayerModule`, `PlayerModule`, `CreatureVisualModule` and `DuoProtocol` have not been compiled with the project's own toolchain.
