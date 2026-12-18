# EMBERWAKE Arena upgrade

The game now opens in the **Arena lobby** (Free-Fire-style layout, original art). **◀ SURVIVAL MODE** opens the original main menu (New Journey / Resume / etc.); survival gameplay is unchanged.

## What is connected to the running game
- `src/arena/ArenaModule.ts` is registered in `src/modules.ts`; on boot it opens the lobby (`flow.openLobby()`).
- Lobby: profile bar, gold/gems, Heroes, Maps, Bundles, HUD panels, team-preset slots, mode selector and START (launches a local Arena match against AI rivals). The Duo/Squad selector is a saved preset only; connected human Arena squads and Arena matchmaking are not implemented.
- Heroes: 9 original heroes. Locked heroes are cracked grey statues; spending gold plays a stone-to-human thaw. Perks are applied at match start (speed, healing, extra stone time, start items).
- Maps: 4 curated world seeds with colour grades (same generator).
- Bundles: 6 jacket-colour bundles bought with in-game gold/gems (no real money).
- HUD editor: 3 presets, fire button / icon opacity and size, saved in localStorage; applied via CSS variables to the touch controls.
- Match HUD: compass, safe-zone banner, alive / kills / map-grid cell, kill feed, HP and EP bars.
- Touch controls: big fire ring + jump / crouch / run / use / view / hook / tether icons; other panels behind the "..." button.
- Stone to human: in a match a lethal hit turns the player to stone for 45 s (+ hero perk). **REVIVE ME** (or key 5) uses a Thaw Tonic (everyone starts with one) and thaws back to a human with the configured revive health. **GIVE UP** is available only while still petrified and is disabled during thawing; the event handler independently checks the stone phase. If the timer ends, the player is eliminated. Implemented through `VitalsSystem.setDeathGuard` in `src/gameplay/survival/vitals.ts`.
- The lobby's **CO-OP SESSION** button opens the existing four-player Survival Co-op panel. That is separate from Arena team presets and does not turn Arena into online squad matchmaking.

## Also in 0.8.0
- Installable / offline-capable PWA (`public/sw.js`, `public/manifest.webmanifest`, build-time `precache.json`).
- Original menu title no longer clipped at the top; `three.js` split into its own chunk.
- Browser scripts: `scripts/mobile-smoke.py`, `scripts/desktop-smoke.py`, `scripts/pwa-save-smoke.py` (run against `npm run preview -- --port 4173`).
- Full results: `FINAL-VERIFICATION-REPORT.md`.

## Tests
`tests/arena/arena.test.ts` (logic) and `tests/integration/arena-stone.test.ts` (lobby -> hero revival -> HUD slider -> bundle -> START -> stone -> revive -> timeout elimination). `tests/integration/engine-wiring.test.ts` boot test now expects the lobby first.
The merged science catalogue includes 102 technologies assigned across 15 ages. A source-level static consistency check found 102 unique assignments and no missing/unknown IDs; the dependency-backed science Vitest suite remains unexecuted in the current release environment. See `FINAL-VERIFICATION-REPORT.md` for the exact verification boundary.

## Known limits
No guns/ammo (the game is melee-only). Offline teammates are not simulated. Maps differ by seed and colour grade, not hand-built terrain. Screenshots in `docs/screenshots` (from the latest smoke runs) were taken in headless Chrome with software rendering; some show the debug overlay (`?debug=1`). 

## Windows 11 PowerShell
```powershell
cd path\to\EMBERWAKE-ULTIMATE-ONE-MAIN-COMPLETE-FINAL
npm ci
npm run dev      # http://localhost:5173/EMBERWAKE_GAME/
npm run build
npm test
```
