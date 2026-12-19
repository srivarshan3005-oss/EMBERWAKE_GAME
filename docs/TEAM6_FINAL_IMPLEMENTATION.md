# Team 6 — Final Implementation (UI, graphics, mobile, audio, accessibility)

Scope: player-facing presentation of EMBERWAKE v0.8.0. Work was done in the existing tree; nothing was restarted, no other team's ZIP was merged, nothing was pushed or deployed. Release integration belongs to Team 7.

## What is connected to live modules (verified in a real browser)

| Feature | Live wiring | Files |
|---|---|---|
| Premium graphics: Ultra, Cinematic presets and 1080p / 1440p / 4K render target | Settings screen (`FlowUi`) -> `renderPrefs` -> `runtimeSettings` -> live `engine/GraphicsController` | `src/game/renderTarget.ts`, `src/game/renderPrefs.ts`, `src/engine/GraphicsController.ts`, `src/engine/GraphicsModule.ts`, `src/game/flow/FlowUi.ts`, `src/config/runtimeSettings.ts` |
| Render diagnostics (display and actual render resolution, scale, FPS, frame time, draw calls, triangles, framebuffer estimate, heap when exposed) | `HudModule` debug overlay (`?debug=1`) | `src/ui/renderDiagnostics.ts`, `src/ui/HudModule.ts` |
| Gameplay audio: gather/mine/craft/build/repair/research/discovery/revival/quest/danger cues, footsteps, weather/water/bird ambience, generative score | `GameplayAudioModule` on the live `Tokens.Audio` mixer (master/music/effects/mute sliders apply) | `src/audio/cueDirector.ts`, `src/audio/GameplayAudioModule.ts`, `src/modules.ts` |
| Survival vitals HUD: health, food, water, stamina, body temperature, critical warnings, recovery feedback | `VitalsHudModule` reading `GameplayApi.vitals.state`, `vitals:critical` event | `src/ui/vitalsView.ts`, `src/ui/VitalsHudModule.ts`, `src/modules.ts` |
| Survival map: zoom, recentre, 44 px buttons, wheel and +/- keys | `MapHudModule` | `src/ui/mapView.ts`, `src/ui/MapHudModule.ts` |
| Lobby interactive 3D view (rotate, zoom, same avatar as gameplay) | `ArenaLobbyScreen` opt-in toggle using `createCharacterPreview` | `src/arena/ArenaLobbyScreen.ts`, `src/game/CharacterPreview.ts` |
| Mode-aware map keys | `InputState` defaults, `BattleMapModule`, `MapHudModule` | `src/input/InputState.ts`, `src/battleworld/BattleMapModule.ts` |
| Accessibility: visible focus rings, accessible names | global styles, `FlowUi` | `src/ui/UiModule.ts`, `src/game/flow/FlowUi.ts` |
| Mobile lobby fix at 667x375 | arena styles | `src/arena/arenaStyles.ts` |

## Keyboard mapping (final)

| Key | Action | Notes |
|---|---|---|
| M | `map` -> Frontier Control "Expeditions" | only this |
| Y | `matchPanel` -> arena match panel | no longer opens Expeditions or any map |
| Backquote (`) | `fullMap` (survival map) **or** `worldMap` (arena world map) | mode-gated: outside a match only the survival map handles it; during a match only the arena map does |
| V | `toggleView` (camera) | never opens a map |
| U | revival registry | unchanged |
| Touch "Map" button | `map` only | previously also fired `worldMap` |

Tab was **not** used for the map: it is the browser's focus key and reserving it would break keyboard navigation (WCAG 2.1.1).
Minimap ownership: outside a match the survival minimap (`.ew-map`) is shown and the arena minimap/controls are hidden; during a match it is reversed.

## Graphics behaviour

- Presets: Low, Medium, High (existing tiers), plus Premium Preset Standard / Ultra (+1 chunk view distance) / Cinematic (+2).
- Target resolution: Device native, 1080p, 1440p, 4K (3840x2160). Applies on the **High tier, desktop (fine pointer) only**; ignored on Low/Medium, on touch devices, and when adaptive scaling lowers the resolution.
- The readout reports the **actual** renderer buffer and says "target met" or "target NOT reached" (GPU edge limit, tier or adaptive scaling). A smaller buffer is never labelled 4K.
- Preferences persist under `emberwake.render.v1`; corrupt or missing data falls back to defaults. Existing saves and the shared engine settings contract are untouched.

## Audio behaviour

- All cues are synthesized in code (no asset files, nothing to license). They are routed through the existing mixer, so volume sliders and mute apply.
- Nothing plays until a user gesture unlocks the AudioContext (existing `AudioModule`).
- Every one-shot has a per-cue minimum interval: simultaneous `petrified:revived` + `revival:completed` + `revival:recruited` produce one chime.
- `player:died` / respawn sounds are left to `FlowController` (not duplicated).
- `dispose()` removes all listeners; re-initialisation never subscribes twice.
- Ambience uses the effects bus because the mixer has no ambience bus.

## Known limitations

1. **No physical Android testing.** Mobile results are Chromium emulation (touch + viewport) only.
2. **Software rendering.** All browser runs used SwiftShader. They prove buffer allocation and logic, not real-GPU frame rate. Frame times in software GL (~250 ms) are not representative.
3. Premium presets only change view distance and render target; shadow/post-processing quality is not additionally scaled.
4. `src/game/SettingsManager.ts`, `SettingsScreen.ts`, `settingsModel.ts`, `src/game/GraphicsController.ts` and `src/audio/AudioModule.ts` (older Team 6 code) are **not wired into the live game**. They remain in place and tested but unused. The live settings screen is `FlowUi`.
5. The survival map HUD text has no background, so its contrast depends on the scene (not machine-verified). The vitals panel and warning text were verified at >= 4.5:1 in the worst case.
6. Pre-existing: in the match panel a second Y press cannot close it (gameplay input is disabled while it is open); use Cancel.
7. `?debug=1` overlay overlaps the mission tracker (developer-only).
8. **Team 3 repair/upgrade HUD prompts: not integrated.** Searched the source: no module emits `structure:repaired` or `structure:upgraded`, and the live HUD has no repair/upgrade prompt (only siege text mentions repair). `GameplayAudioModule` already subscribes to both events, so their cues will work once Team 3 emits them; until then those two cues are inert.
9. Controller (gamepad) navigation and a full screen-reader pass were not tested.
10. Mission tracker, settlement/villager text and resource toasts are existing modules; they were observed on screen but not rewritten.
