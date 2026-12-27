# EMBERWAKE status (single source of truth; older report files are pending consolidation)

Branch `fix/s1`, software-rendered sandbox: tsc + eslint clean; Vitest 136 files / 1328 tests; server tests 24/24; build OK; browser tests g3 28/28, g4 16/16, g8 32/32. g1, g2, g5, g6, g7 and the staged revival tests were NOT rerun on this branch.

## S1 fixes
- [x] Flaky g8-cart: story cutscenes swallowed the test's key presses; the test now clicks through them (6 consecutive passes).
- [x] Clay distance over 20 seeds, straight line: min 222 m, median 332 m, max 362 m. Pathfinder routes: seed 42 230 m, seed 2024 353 m; seed 1337 300 m, ending 3.5 m short (= gathering range). Not walked by a player. Full map now marks clay.
- [x] "Villagers:" HUD at 844x390 is visible; minimap made tappable and moved clear of MATCH and the action buttons.
- [x] Distant villagers: far level drew 29 shadowed meshes, now 3 without shadows. Appearance not judged by eye.
- [x] Time to first revival (ESTIMATE from game data, not measured): about 25-45 minutes for a player who knows the steps. Chain: 6 technologies, 34 knowledge, 380 s research; the rest is gathering, walking (4.6 m/s) and building. Longer if knowledge sources are missed (passive income is about 1 per 20-minute day with no settlement).

## Known issues
- Mission cutscenes take over input with no warning, including the first one about 10 s into play and later ones whenever a mission starts or completes. The world is not paused (from code; not tested under attack).
- Top-left mobile HUD panels appear to overlap at 844x390 (seen with the debug overlay on).

## Not done
- [ ] S2 science/building, S3 regions/story, S4 saves, S5 multiplayer/mobile, S6 release and report consolidation.
- [ ] Co-op t6 (four players): owner to run on a PC.

## Characters and graphics (earlier steps)
- Characters are stylised. The procedural body is the default; the CC0 KayKit GLB body is opt-in (`?body=glb`).
- Ambient occlusion and the cel/realistic toggle: logic verified only; owner to check on a real GPU.
- Meshopt models and runtime (not precached) model caching: browser-verified. No FPS figures are claimed.

## Transport (step 4a) - Done, with limitations
- Skiff: boarding needs the **Woodworking** research (new techs would break the 102-tech/15-age invariants, so the existing tech is used); E boards/leaves, WASD steers, it can only move on water (24/24 samples in the e2e test), no boarding with a hitched cart, `aboard` is now saved. Tests: unit (gate) + g7-skiff (14 checks, real keys).
- Handcart: item + recipe unlocked by **Wheel and Axle** (needs workbench, planks, 2 cart wheels, rope). Hitch/unload/unhitch key: `\` (rebindable; touch button CART; listed in Settings > controls; on-screen hint shows key + action). Hitched = a 16-slot overflow container (capacity cap, no duplication, unit-tested), 15% slower, no sprint, cannot be pulled into deep water (player put back at last dry spot), cannot be unhitched while it holds items. Saved/loaded. Tests: unit + g8-cart (32 checks).
- Real bug found and fixed: `wasPressed()` stays true for the whole frame while `fixedUpdate` can run several ticks, so the skiff's E toggle and grapple could fire repeatedly on slow devices; Phase 6 and the cart now read key edges once per frame in `update()`.
- Known limitations: transport is NOT synchronised in co-op (other players see you move but not your skiff/cart; cart contents are local). Setup shortcuts in the tests: Woodworking / Wheel and Axle marked researched through the API (the research UI itself is tested in the science step); the handcart item is given directly (building needs a workbench, covered by the building test); deep-water test teleports into deep water rather than walking.

## Revival (step 4b) - Done on the real flow, with labelled shortcuts
Files: `scripts/gameplay-e2e/staged/` (g9-revival.mjs + g9-final.mjs, g10-skiff-real-research.mjs; NOT run by the normal runner because they take ~20 min). Run: `node staged/g9-revival.mjs fresh 230`, then `resume 230` repeatedly until the log prints `ALL INGREDIENTS READY`, then `revive`, then `verify`, then `g10-skiff-real-research.mjs` (persistent browser profile in /tmp/ew-g9-profile; state in /tmp/ew-g9-state.json).
- REAL (real key presses / clicks): discovering the sleeper by walking with W; starting all 10 techs from the Research panel (fire control ... revival fluid, incl. Woodworking) with the research timers running; placing the campfire, research table and revival basin through the Structures panel and building them with E; gathering wood/stone/fibre/herbs/clay with E; crafting rope, charcoal (at a campfire lit with E "Refuel") and the fluid (at the basin) through the Crafting panel; E on the statue opening the sleepers panel and the Revive click; the ceremony and its cutscene click-through.
- SHORTCUTS (logged as SHORTCUT): 70 knowledge granted once (hours of play); research speed x4 (the software-rendered sandbox runs ~0.3x real time); teleports next to nodes/sites and near the sleeper; camera aiming for the discovery walk.
- Result: requirements all true -> Revive -> registry revived, fluid consumed, population 0 -> 1 ("Ashlin Voss", job hunter/farmer), moves ~18-38 m per minute, body = group with 195 meshes total (123 drawn up close) in the scene within 1 m of the NPC position; after reload (verify, 10/10) the same NPC, body, job and population are present and it keeps moving.
- Not verified in that run: the HUD "Villagers:" counter (read null at 480x270; checked at 844x390 in S1); the NPC body check inside the same session as the revival (the first lookup was wrong; the body is verified after reload); the first revived NPC's job changed between samples (farmer -> hunter), i.e. job assignment is dynamic, not a fixed assignment.
- Bugs found by the test: none in the game for revival itself. Test-side: panels close with their Close button (Escape opens the pause menu), campfire must be lit, E-focus can be taken by a neighbouring node.
