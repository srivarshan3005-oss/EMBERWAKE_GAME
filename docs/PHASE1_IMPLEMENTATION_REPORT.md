# EMBERWAKE Phase 1 — Professional Shell Foundation

Package version: `0.6.2`. Base: uploaded `EMBERWAKE-v0.6.1` source archive. This is an incremental patch; existing module contracts, game systems, saves and world generation are retained.

## Implemented in this patch

- Added a versioned local settings store (`emberwake.settings.v1`) with safe defaults and malformed/unavailable-storage handling.
- Added an in-game settings panel with Auto/Low/Medium/High graphics selection, interface scale and reduced-motion controls.
- Graphics selection applies renderer pixel ratio, shadow-map enablement and camera draw distance immediately.
- Added a loading overlay with a gameplay tip for New Journey and Continue.
- Added How to Play and Credits panels.
- Added a clearly labelled save-and-return action to the pause screen. It returns to the local main menu; it is not an online-account logout.
- Added unit-test source for settings persistence and validation.
- Added a regression assertion for the existing early science/crafting chain: charcoal, fired brick, copper ingot and glass.

## Preserved existing implementation

- The existing skippable cinematic intro remains connected to `game:started` for new journeys.
- Existing local guest name, outfit selection, save slots, IndexedDB saves, import/export, pause/autosave and Duo experimental entry point remain in place.
- Existing technology/research and crafting definitions remain data-driven. This phase does not claim the entire real-world science progression is complete.

## Verification status for this patch

| Check | Status | Evidence / limitation |
|---|---|---|
| Archive extraction and source inspection | IMPLEMENTED+TESTED | Uploaded archive opened and 264 entries inspected. |
| Settings store | IMPLEMENTED-UNTESTED | New Vitest tests authored; test runner unavailable in this environment. |
| Settings UI and graphics application | IMPLEMENTED-UNTESTED | Source implementation added; browser interaction not verified. |
| Loading / help / credits shell | IMPLEMENTED-UNTESTED | Source implementation added; browser interaction not verified. |
| Existing cinematic and local profile flow | IMPLEMENTED-UNTESTED | Present in source; no browser runtime verification. |
| Early science chain regression assertion | IMPLEMENTED-UNTESTED | New Vitest assertion authored; suite not executed. |
| TypeScript typecheck | NOT DONE | `npm ci` timed out; local TypeScript/Vite dependencies were incomplete. A syntax-only parse is not a typecheck. |
| ESLint | NOT DONE | ESLint dependency unavailable after incomplete install. |
| Full Vitest suite | NOT DONE | Vitest dependency unavailable after incomplete install. |
| Production build | NOT DONE | Vite dependency unavailable after incomplete install. |
| Headless browser smoke test | NOT DONE | No production build/server could be started. |
| GitHub Pages deployment | NOT DONE | No deployment attempted. |

## Known limitations

- This phase has not introduced multiple independently named local profiles or profile-specific save namespaces.
- The main menu remains the existing local start/hub surface; a full multi-section hub, shop, missions, achievements and progression track are future work.
- The cinematic is visual and skippable; original adaptive WebAudio music is not yet implemented.
- Audio mixer, key remapping, controller support, colorblind modes and full accessibility/localization remain future work.
- No 60 FPS claim is made. Presets are controls, not measured performance guarantees.
- The starter science chain is inherited from the base project and has regression assertions; the broader scientific process chain still requires deeper simulation validation and gameplay tuning.

## Next roadmap

1. Phase 1 — Professional shell, settings/performance foundation and existing starter science slice.
2. Phase 2 — Complete the early real-process science loop, station interactions, experiment feedback and recipe validation.
3. Phase 3 — Villager job automation, workshop production, settlement logistics and long-session balance.
4. Phase 4 — Exploration map, island biomes, ship construction and a complete offline sailing expedition.
5. Phase 5 — Original giant-creature encounters, settlement defense and traversal/mobility systems.
6. Phase 6 — Offline AI match mode, safe-zone pacing, squads, loot/progression and results UX; assess WebRTC limits separately.
7. Phase 7 — Character/NPC animation, procedural audio, accessibility, mobile controls and measured graphics optimization.
8. Phase 8 — Full release QA, Windows 11 PowerShell validation, GitHub Actions and public GitHub Pages verification.

Each phase must preserve existing saves and module contracts, add tests, pass the complete verification suite and ship a complete source ZIP before the next phase begins.
