# Team 7 handoff: character system (Team 2)

Read `CLAUDE_2_FINAL_REPORT.md` first. This file is the integration checklist. **Nothing here was verified with the project's own toolchain** (`npm ci` failed: no network). Run the commands in section 1 before merging.

## 1. Run first, in this order
```
npm ci
npm run check:integrity
npm run typecheck
npm run lint
npm test
npm run build
```
Likely first findings if any: type errors against the real three.js typings (`MeshPhysicalMaterial` sheen and bump properties, `CapsuleGeometry` arguments), ESLint `consistent-type-imports` on the new files, and vitest environment differences (the new tests use the existing `fakeDom` and a `document.createElement` stub in `expression-sync.test.ts`).

Browser checks still to do: lobby preview and the Appearance panel (preset row, face, brows), a settlement with villagers in view at each graphics tier, two real clients (expression and LOD of the remote player), and a phone.

## 2. Files other teams own that were touched
| File | Owner | Change | Risk |
|---|---|---|---|
| `src/player/PlayerModule.ts` | player | local avatar created with `privateMaterials: true`; passes `turnRate` to the animation | low |
| `src/multiplayer/MultiplayerModule.ts` | multiplayer | adds optional `ex` to the outgoing snapshot, relays it in `psnap`, passes the camera position to remote avatars; imports `PlayerAvatarToken` | low |
| `src/multiplayer/DuoProtocol.ts` | multiplayer | optional `ex` on `snapshot` and `psnap` (integer 0-8), `MAX_EXPRESSION_CODE`, `isRemoteSnapshot` check | low, additive |
| `src/multiplayer/RemotePlayerAvatar.ts` | multiplayer | LOD, cull, expression | low |
| `src/expansion/CreatureVisualModule.ts` | civilization visuals | villagers drawn with `PlayerAvatar`, fallback kept | medium (visual only) |
| `tests/character/fakeDom.ts` | tests | listeners are now recorded (`click()`, `find()`); existing behaviour unchanged | low |

## 3. Contracts
- **Graphics:** `engine:qualityChanged { tier, resolutionScale }` and `IGraphicsService.tier/resolutionScale` are the only inputs. If Team 6 adds `ultra` or `cinematic` tiers, nothing else is needed: they are already mapped. To pick a character quality directly use `setCharacterQuality(q)` from `src/character/lod.ts`.
- **Protocol:** `ex` is optional on `snapshot` and `psnap`. Keep `MAX_EXPRESSION_CODE` equal to `EXPRESSIONS.length - 1` (a test enforces it). Adding an expression means appending to `EXPRESSIONS`, never reordering.
- **Saves:** `CharacterAppearance` gained `face` and `brows`; storage key `emberwake.appearance.v1` and the `character` save section (version 1) are unchanged and tolerate their absence.
- **Villagers:** the visual module only reads villager state and subscribes to `villager:gifted`. To speak a dialogue line on a villager call `visual.avatar.face.speak(text)` (not wired to any dialogue module yet).
- **Resource ownership:** any avatar must be disposed with `avatar.dispose()`, never by traversing and disposing its geometry (geometry and most materials are shared). Avatars whose material colours are mutated at runtime must be created with `{ privateMaterials: true }` (the local player already is).

## 4. Things to watch during integration
- Merge conflicts are most likely in `MultiplayerModule.ts` (three one-line changes), `CharacterPanel.ts` (new rows) and `CreatureVisualModule.ts`.
- Do not replace `PlayerAvatar` wholesale with another team's version: it is rewritten, and `RemotePlayerAvatar`, `CreatureVisualModule`, `CharacterVisuals` and `PlayerModule` depend on its new members (`setLod`, `updateLod`, `activeExpression`, `setMaterialDetail`, `liveCount`).
- If frame time on a phone is poor, first lower the graphics tier (character quality follows) and then reduce `MAX_AVATAR_VILLAGERS` in `CreatureVisualModule.ts`.
- Leak check at runtime: after a long session `PlayerAvatar.liveCount` should equal the number of visible characters (player, remotes, villagers, statues times two).

## 5. Verified vs not verified
Verified only in an offline harness with a three.js stub: logic, resource counts, scene-graph behaviour, protocol validation, panel clicks, save round-trips. Not verified anywhere: real rendering, GPU cost, browser console, mobile, two real clients, production build, GitHub Pages.
