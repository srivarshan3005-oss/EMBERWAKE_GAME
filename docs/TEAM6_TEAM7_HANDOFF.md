# Team 6 -> Team 7 integration handoff

## Shared interfaces / behaviour changed
- `src/input/InputState.ts` defaults: `map` = M + Touch:map (Y removed); `worldMap` = Backquote only (Touch:map removed); **new action** `fullMap` = Backquote. `matchPanel` (Y) unchanged.
- `src/config/runtimeSettings.ts`: new fields `renderTargetHeight`, `viewDistanceBonus`, `renderReadout` (written by the engine GraphicsController, read by the settings UI).
- `src/engine/GraphicsController.ts`: `GraphicsDeps` gained optional `viewport()` and `isTouch()`; new public `refresh()`. Existing callers unaffected.
- `src/game/CharacterPreview.ts`: `CharacterPreview` gained `rotate()`, `zoom()`, `ready`.
- `src/modules.ts`: registered `GameplayAudioModule` (id `gameplayAudio`) and `VitalsHudModule` (id `vitals-hud`); both optional.
- New storage keys: `emberwake.render.v1`, `emberwake.lobby3d.v1`. No save-format change.

## Files owned by other teams that Team 6 edited (review for conflicts)
- `src/battleworld/BattleMapModule.ts` (arena): world-map key Y -> Backquote; map works only while `matchActive`; minimap/caption/-/+/MAP controls hidden outside a match; close keys Backquote/M.
- `src/arena/ArenaLobbyScreen.ts`, `src/arena/arenaStyles.ts` (arena): 3D toggle; 667x375 layout fix.
- `src/game/flow/FlowUi.ts`: new settings controls, aria-labels.
- `src/ui/HudModule.ts`, `src/ui/MapHudModule.ts`, `src/ui/UiModule.ts`: diagnostics, map zoom/mode logic, focus rings.

## Likely conflicts
- Teams adding `worldMap`/`map`/Y/backquote bindings or Expeditions shortcut docs.
- Any module showing a second minimap in the top-right corner.
- Teams 1/3/5 emitting `resource:gathered`, `craft:completed`, `structure:*`, `quest:*`, `petrified:revived`, `revival:*`: the audio module subscribes by name (payload shapes in `tests/audio/gameplay-audio.test.ts`).
- Team 3: nothing emits `structure:repaired` / `structure:upgraded` today and there is no repair/upgrade HUD prompt. Emit those events to activate their audio cues; HUD prompts are still to be built.
- Team 4: revival events are de-duplicated by a 1.5 s per-cue gap.
- Team 2: lobby 3D view uses `createCharacterPreview(outfit)` + `setAppearance(skin, hair)`; keep those signatures.
- Team 7: after merging, re-run `scripts/team6-e2e.py` stages one at a time (`T6_STAGES=render|live|keys|vitals|lobby|a11y`), each against `npm run build && npx vite preview --port 4173`.

## Not wired (do not assume live)
Older `SettingsManager` / `SettingsScreen` / `settingsModel` / `game/GraphicsController` / `src/audio/AudioModule.ts` are present but unused by the live game.
