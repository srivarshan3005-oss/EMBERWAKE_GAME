# Team 6 — Final Test Report

Run on the final working tree, after the last source change. Environment: Node v22.23.5, Vitest 5.1.2, Playwright (Python) 1.63.0, Chrome for Testing 159.0.8154.59, headless, **software WebGL (SwiftShader)**. Full command output and exit codes are in `test-logs/`.

## Status legend
Passed / Failed / Blocked / Not run. "Emulation" = Chromium device emulation (not a physical device). "Software GL" = SwiftShader (not real-GPU performance).

## Static and unit (real commands)

| Command | Result | Exit |
|---|---|---|
| `npm run check:integrity` | Passed (0 failures, 0 parser diagnostics) | 0 |
| `npm run typecheck` | Passed | 0 |
| `npm run lint` | Passed | 0 |
| `npm test` | **Passed: 86 files, 839 tests** | 0 |
| `npm run build` | Passed (only the existing chunk-size warning) | 0 |

Team 6 unit/integration tests (96 tests, 12 files, all passed): gameplay-audio 14, key-mapping 7, graphics-presets-diagnostics 13, live-render-prefs 13, map-view 5, vitals-view 6, plus updated existing tests input 12, audio-graphics-settings 5, and integration (arena-stone 4, engine-wiring 7, foundation 6, master-integration 4).

Existing tests that were deliberately changed (they asserted behaviour this work intentionally replaced):
- `tests/input/input.test.ts` and `tests/integration/master-integration.test.ts`: Y no longer fires `map`/`worldMap`; backquote fires `worldMap`/`fullMap`.
- `tests/game/audio-graphics-settings.test.ts`: "cinematic" is now a valid preset, so the invalid-preset example became `bogus-preset`.

## Real-browser tests (Chromium, software GL)

| Stage / script | Result | Exit |
|---|---|---|
| `python3 scripts/smoke.py` (desktop: lobby -> new game -> move -> save -> continue) | PASS, 0 browser errors | 0 |
| `mobile-smoke.py` 412x915 (emulation) | 31/31 | 0 |
| `mobile-smoke.py` 844x390 (emulation) | 31/31 | 0 |
| `mobile-smoke.py` 667x375 (emulation) | 31/31 | 0 |
| `team6-e2e.py` `render` | 6/6 | 0 |
| `team6-e2e.py` `live` | 15/15 | 0 |
| `team6-e2e.py` `keys` | 10/10 | 0 |
| `team6-e2e.py` `vitals` | 6/6 | 0 |
| `team6-e2e.py` `lobby` | 12/12 (desktop + 667x375 emulation) | 0 |
| `team6-e2e.py` `a11y` | 13/13 | 0 |

Browser-stage coverage:
- **render:** the canvas drawing buffer measured **3840x2160** from the UI selection (read from the canvas, not the label); readout says "target met"; preferences persisted; a fresh page re-applied the 4K target. Done in software GL, which proves allocation only.
- **live:** Low tier ignores a 4K request; audio unlocks only after a gesture; six real game events (valid payloads) reach the live mixer; simultaneous revival events yield exactly one chime; AudioContext running; mute reaches mixer; minimap visible; backquote opens/closes the survival map; zoom buttons >= 44 px; zoom and reset work; HUD shows real clock/temperature; **all page errors counted for the whole stage = 0**.
- **keys:** no panel open at start; M -> Expeditions only; Y -> match panel only; backquote -> survival map only (not arena map) and closes; V -> camera only; survival mode shows survival minimap and hides arena minimap; match mode reverses that; in a match backquote opens the arena world map only.
- **vitals:** four live meters; water meter follows mutated real vitals state and turns critical; warning announced (`role=alert`); temperature text reflects state; recovery message appears.
- **lobby:** 3D preview renders; rotate/zoom buttons >= 44 px; no control overlap; choice persists after reload; switching off restores the illustration and disposes the canvas; no page errors.
- **a11y:** real Tab key reaches every lobby/menu/settings control with a visible focus ring (settings: 12 of 12); every visible control has an accessible name (lobby, menu, settings, gameplay); vitals panel and warning text contrast >= 4.5:1 worst case; meters expose role/value/text; critical pulse stops under the reduced-motion setting.

Defects found by these runs and fixed: unnamed seed/name inputs; missing focus rings on settings controls; vitals panel contrast 4.43:1; required `GraphicsModule` crashing when the renderer lacks `getSize` (regression test added); 667x375 lobby control overlap.

## Not verified (explicit)
- **Physical Android device:** Not run. Mobile = emulation only.
- **Real-GPU performance / real 4K frame rate:** Not measured. No FPS figure from these runs should be read as GPU performance.
- **Audible audio quality:** headless; cues were verified at the mixer (`play` calls, context state), not by listening.
- **Gamepad navigation, screen-reader (NVDA/TalkBack) pass:** Not run.
- **Two-client multiplayer:** out of Team 6 scope (Team 7).
- **GitHub Pages public URL:** Not run (no deployment by Team 6).
- Team 3 repair/upgrade prompts and cues: Not testable — no live module emits `structure:repaired`/`structure:upgraded` and no such HUD prompt exists (see limitations #8).

## Pre-existing issues (not caused by this work)
- Match panel cannot be closed by a second Y press.
- Handlers for `resource:gathered` etc. throw on payloads lacking required fields (found while testing with empty payloads); real payloads do not.
