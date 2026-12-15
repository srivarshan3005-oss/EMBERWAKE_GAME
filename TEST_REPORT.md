# Test report (final mobile release)

Run in a Linux sandbox with Node 22, headless Chromium (software WebGL) and Playwright mobile emulation.

## Passed
- `tsc --noEmit`: no errors.
- `eslint .`: no errors.
- `vitest run`: 73 files, 745 of 745 tests pass.
- `npm run check:integrity`: no failures.
- `vite build`: succeeds; service worker stamped with build id and 9 precached files.
- Mobile touch smoke (`scripts/mobile-smoke.py`) at 412x915, 844x390 and 667x375: controls present, joystick and actions reach the input layer, panels open by tap, crafting and block building by tap. No browser errors.
- PWA in Chromium: manifest loads, service worker activates, cache filled, reload with the network off starts the game with no console errors.
- Battle Lobby and in-match HUD render on 844x390 with all touch buttons inside the screen.

## Fixed in this release
- Minimap sat above panels and blocked taps on tabs and buttons.
- 10 revival-era technologies had no age (age validation test failed); assigned to ages. Sleeper revival knowledge raised from 10 to 12 so one-time sources still cover the whole tree; progression test now uses the real tech count (102).
- Lobby overlaps on short landscape screens (left menu over profile card, mode card over hero name).
- Story cutscene hint now says "tap" on touch devices.
- `scripts/mobile-smoke.py` updated to the current menu and icon-only buttons.

## Not run / not possible here
- Real phone testing (install banner, fullscreen, orientation lock, wake lock, haptics, real GPU performance).
- iPhone/Safari of any kind.
- Android APK: Android SDK and Gradle are not available; no APK was built.
- Backend/server tests: the project has no server; the experimental Duo co-op is peer-to-peer and was covered only by existing unit tests.
- Full playthrough of every game system by touch; only the smoke paths above were exercised.
