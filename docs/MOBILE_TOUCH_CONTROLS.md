# EMBERWAKE v0.6.9 — Mobile Touch Controls

## On-screen controls

| Control | Behaviour | Existing game action |
|---|---|---|
| Left thumb zone | Virtual joystick; drag direction and distance set movement axes | Move |
| Right thumb zone | Drag to rotate the camera | Look |
| JUMP | Hold while pressed | Jump |
| USE | Tap | Interact with the focused resource/site; gather when supported |
| HIT | Tap | Player attack |
| HOOK | Tap | Phase 6/7 island grapple |
| TETHER | Tap | Creature tether |
| CROUCH | Hold while grounded | Crouched movement |
| RUN | Hold | Sprint while moving |
| VIEW | Tap | Change camera view |
| II | Tap | Pause |
| MENU | Tap | Open the game panels |

The action pad uses a responsive 3-column grid with safe-area offsets. The left joystick is positioned where the first touch begins, allowing a comfortable thumb reach in either orientation. The right-side look zone fills the remaining play area; the action pad sits above it and receives button events first. The panel tabs scroll sideways, while the selected panel scrolls vertically. Main-menu, settings and information screens can also scroll vertically on short screens.

Hold-to-crouch and hold-to-run are not toggles. Their input is released on pointer up/cancel, when controls are hidden, when the page loses focus, and when gameplay input is disabled. This prevents a stuck movement modifier after pause or focus changes.

## Automated full-app acceptance check

With dependencies installed and a production preview running:

```bash
npm ci
npm run build
npm run preview -- --host 127.0.0.1 --port 4173
python scripts/mobile-smoke.py
```

The script runs portrait and landscape touchscreen contexts. It starts a new journey, checks the action controls, probes crouch/action/joystick input, then uses taps to open Crafting, queue a hand recipe and place/stack voxel blocks. Materials are added by the test harness so the test can focus on touch UI wiring rather than resource-farming balance. It also checks the action-button rectangles for out-of-screen placement and overlap.

## Verification performed for v0.6.9 in this workspace

- Strict TypeScript compile of `InputState.ts` and `TouchControls.ts`: passed with global TypeScript 5.8.3.
- Chromium component harness used the actual `TouchControls.ts`, `InputState.ts` and UI CSS from the project at 412×915 portrait, 844×390 landscape and 667×375 landscape.
- At each size: CROUCH hold/release passed; HIT, HOOK, TETHER and USE reached their InputState actions; the virtual joystick generated a forward movement axis; all 10 on-screen buttons remained inside the viewport and none overlapped; zero page errors were observed.
- Python syntax check for `scripts/mobile-smoke.py`: passed.

## Not verified

- The complete Vite application was not built or run in this workspace. `npm ci --ignore-scripts --no-audit --no-fund --prefer-offline` timed out, leaving no installed project dependencies. Therefore full project typecheck, ESLint, Vitest, production build, and `scripts/mobile-smoke.py` against the real game preview are not claimed as passed.
- No physical Android or iOS device was available for touch latency, thermals, battery use, real safe-area/notch behaviour, GPU performance or extended playtesting.
- The full touch-only crafting/building automation is included for execution after a normal dependency install; it was not run against the complete game in this workspace.

## Claude 6 remaining-work update (2026-12-14)

The system pad now includes **BUILD** and **CHAR** quick actions in addition to Pause and MENU. BUILD opens the existing Structures panel; CHAR opens the new in-game Character panel. The existing joystick/look zones, safe-area offsets, pointer cancellation, focus/visibility release and disposal cleanup were preserved. Input tests now include the BUILD, CHAR and MENU action codes.

This update received a TypeScript syntax/transpile audit and project integrity check only. The full Vitest suite, production browser preview, mobile smoke script and physical Android testing were not run because `npm ci` did not complete in the execution environment. See `docs/CLAUDE6_FINAL_COMPLETION.md` for exact verification results.
