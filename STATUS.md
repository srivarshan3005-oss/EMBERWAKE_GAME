# EMBERWAKE status — candidate branch `combine/s6`

This file describes the open PR #7 candidate, not the deployed `main` branch. The candidate is not merged or deployed. The earlier candidate commit passed the configured GitHub Actions checks; the latest documentation commit is undergoing a new CI run. CI does not run the browser gameplay or co-op E2E suites.

## Latest verification (combine/s6) - supersedes older sections below
- Static: integrity, tsc, lint, build OK. Vitest 151 files / 1404 tests. Server 24/24.
- Gameplay E2E: 22 files, 279 checks, 0 failed. Region coverage mission, predator (6/6) and water modes pass.
- Co-op: all 14 files pass (t6 needs a small viewport, E2E_VW/E2E_VH, on a software renderer).
- Staged revival: revive 13/13, verify 10/10, skiff 8/8. Mobile audit 844x390 and 390x844: no issues.
- Fixed: the double-tap zoom guard cancelled button clicks made within 300 ms.
- Open, intermittent: one t7 push-to-talk failure (cause unknown); t6 late joiner sometimes exceeds the 120 s load limit.
- Not verified: physical phones, two home networks, real GPU/4K, a human play-through. PR unmerged, so the public site does not include this.

## Candidate changes in PR #7
- Adds join by invite link (`?room=CODE`), the Silverflow region mission, save recovery, remote-avatar placement handling, and panel keyboard/layering fixes.
- The supplied development report records 1401 unit tests, 24 server tests, and selected browser E2E passes. These counts and selected E2E results are report-provided; the GitHub CI job independently confirms its configured checks passed.
- Not completed for this candidate: full gameplay E2E, full co-op E2E, full staged revival, four-player co-op, physical-device mobile testing, and release certification.

## Current summary (read this first; sections below are history and may be older)
| Item | State |
|---|---|
| Gathering, research, building, siege, transport, hazards | Selected tests passed in earlier local runs; not a complete gameplay certification |
| Revival real flow | Partial: passed once (one matcher fix, stage not rerun); g10 not run |
| Revival line save/reload | Partial: passes headless with injected objectives |
| Regions | Partial: Silverflow mission added; full region coverage not verified |
| Intermittent save=false; `=` hitch failure | Open, not reproduced |
| Two-client multiplayer, mobile (R2), release (R3) | Not done this round |
| Hunting, taming, eight-arc story | Missing |

Earlier candidate CI passed integrity, typecheck, lint, unit tests, cooperative server tests, and production build. Latest commit CI status is tracked separately in GitHub Actions. Historical local test counts below refer to earlier snapshots unless explicitly stated.

## R1.1 clay walk - Done (seed 1337)
- `g16-clay-walk.mjs`: teleport 12 m from the nearest Clay Bank (302 m from camp), walk in with W: 6/6 dry bearings reached it (1.1-2.2 m); 2 bearings start in water, skipped. No trap found on the final approach. The full route from camp was not walked.

## R1.2 revival line save/reload - Done headless, with injected objectives
- `tests/revival/line-reload.test.ts`: all 12 main missions complete in order, saved and reloaded into a fresh world before and after each. Discovery, revival, tech, builds and stock use real state; metrics, tier, job, regions, sample, experiment, talk and condition revivals are injected, so their in-game reachability is NOT proven.
- Latest run: tsc and lint clean, Vitest 144 files / 1390 tests passed (browser tests not rerun).

## R1.3 regions - Partial (Silverflow mission added; full coverage still unverified)
- Earlier region test coverage used 5 regions in g17 and verdant in g15. PR #7 adds the Silverflow Basin mission and a dedicated `g18-silverflow.mjs` regression script; its presence does not establish a full unshortened region-coverage pass. Shortcuts in earlier tests included teleports, prerequisites, and preset discoveries.
- Hazards: predator damage in verdant, mistveil, sunken, ironback, reach (adult predator, forced hungry, 3 days skipped); drowning on coast and silverflow.
- Fixed: ash wolves fled at the same range they should attack (`tests/civilization/wolf-attack.test.ts` fails without the fix). Effect: hungry wolves now damage players after the grace days.

## R1.4 reruns - Partial
- g1-g14 on the fixed code: 231 checks passed, 0 failed. g8: 5 consecutive passes; the old `=` hitch failure did not recur and stays unexplained.
- Vitest 145 files / 1392 tests, tsc, lint, build OK.
- Staged revival, first full run: all ingredients crafted, sleeper revived, and NPC verified after reload. One FAIL at the revive stage (HUD counter read null) was a test matcher bug (the counter is one line of a multi-line element); fixed, and the verify stage then read hud=1. The revive stage was not rerun.
- OPEN, intermittent: in a second fresh run, manual save returned false 4 times at the end of stage 1 (6 techs done, campfire site); on resume research was 0. The first run also logged `saved: false` at stage 1 but kept progress. Two more fresh runs with death/suspend logging saved normally (no deaths, not suspended), so not reproduced. Code: save returns false only when suspended (death, battle royale) or a storage write throws. A death is a guess, not shown. Health ended at 60-64 in the logged runs; damage source not logged.
- NOT run: g10 skiff real-research stage. The PR #7 browser E2E scripts are not part of the configured GitHub CI workflow.

## S1 fixes - Done
- [x] Story-cutscene test flake, clay distance (20 seeds, 222-362 m straight line) and full-map marker, mobile minimap, distant-villager stand-in.

## S2 science and building - Done, with shortcuts
- [x] Research from the panel unlocks blueprints; place, build (E), repair (E), upgrade (panel); settlement Wilderness -> Camp.
- [x] Two real revivals plus a built lean-to: civilization tier Stranded -> Waking Camp.
- [x] A real siege damages a building and E repairs it.
- Shortcuts: granted knowledge/materials/revival fluid, teleports, research x20 (locked), civilization day advanced, assault reset before repair; g11 marks the revival research chain complete.
- One ranking decides what E acts on (`src/interaction/priority.ts`), tested over every combination. There are no doors.
- Story scenes wait for a calm moment, show an indicator, and stay saved until watched.

## S3 regions and story - Partial
- [x] Civilization layer (wildlife, story visits and sites, world-event discoveries, tribe homes and map markers) uses the walkable world's region centres. Old saves: animals and discoveries move once; earned visit credit is kept; no version change.
- [x] New-settler grace: no animal attacks anywhere for the first `CAMP_GRACE_DAYS` = 3 civilization days (about 60 minutes of play). This delays all animal danger, including for existing saves younger than day 3; afterwards behaviour is unchanged.
- [x] Clay trip: headless test on seeds 1337/42/2024 shows no attack during grace even with a stripe cat alongside, and attacks after it. Walked browser test dropped: the "stuck" player was my script (a story scene releases held keys and a repeated keydown is ignored; releasing and pressing W again moved 25.9 m). Route lengths rest on the pathfinder measurement in S1.
- [x] Start camp guard: no animal attacks the player within `CAMP_SANCTUARY_M` = 110 m of spawn. Added after stripe cats killed the player repeatedly at the camp (37 attacks, 6 deaths in one test run). Measured on seeds 1337/42/2024: basic resources 4-19 m, three nearest sleepers 36-92 m, clay 227-345 m (NOT covered).
- E ranking: unfinished build site > sleeper within 3 m > gathering/people > farther sleeper and finished buildings. Examining a sleeper discovers it.
- Missing: hunting and taming (nothing calls `attackAnimal`/`tameAnimal`); the player cannot fight back.
- Known: in co-op each client computes animal attacks on its own player (not host-decided).
- Not checked: hazards, region missions, walking between distant regions, eight-arc story with save/load.
- Staged revival test not rerun (longer than the sandbox's 300 s command limit).

## Corrections to earlier claims
- "research x4" (staged revival run) and "x100" (early g9 runs): the game overwrote `researchSpeedMultiplier` after the first completed research, so only the first one was faster. Tests now lock the property (a 60 s research took 3.7 s at x20).
- Unshortened research for the revival chain, measured: 383.8 s (listed 380 s).
- First revival: about 25-45 minutes is an ESTIMATE; only the research part is measured.

## Known issues
- Sieges unlock after the first full civilization day (20 minutes); the button says so.
- An upgrade needs ground the larger building fits on; a lean-to on uneven ground cannot become a hut without rebuilding.
- Story scenes take over input once the moment is calm; the world is not paused.
- One g8 run failed to hitch with `=`; cause unknown, did not recur in 5 runs (state is now logged).
- Top-left mobile HUD panels appear to overlap at 844x390.

## Not done
- [ ] Full S4 save certification, full S5 multiplayer/mobile certification, S6 release certification and report consolidation.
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
- SHORTCUTS (logged as SHORTCUT): 70 knowledge granted once (hours of play); research speed set to x4, which CORRECTION: only applied to the first research (the game rewrote the property when it completed), so the other nine ran at normal speed; teleports next to nodes/sites and near the sleeper; camera aiming for the discovery walk.
- Result: requirements all true -> Revive -> registry revived, fluid consumed, population 0 -> 1 ("Ashlin Voss", job hunter/farmer), moves ~18-38 m per minute, body = group with 195 meshes total (123 drawn up close) in the scene within 1 m of the NPC position; after reload (verify, 10/10) the same NPC, body, job and population are present and it keeps moving.
- Not verified in that run: the HUD "Villagers:" counter (read null at 480x270; checked at 844x390 in S1); the NPC body check inside the same session as the revival (the first lookup was wrong; the body is verified after reload); the first revived NPC's job changed between samples (farmer -> hunter), i.e. job assignment is dynamic, not a fixed assignment.
- Bugs found by the test: none in the game for revival itself. Test-side: panels close with their Close button (Escape opens the pause menu), campfire must be lit, E-focus can be taken by a neighbouring node.

## Verification notes (S3)
- Wildlife speed-up: identical generation and identical state after 2,000 steps on seeds 1337/42/2024.
- Water: swimming is free; diving (Ctrl) drains 24 s of air, then drowning at 9 health/s; verified with real input (g15). An earlier report saying there was no water hazard was wrong.
- Clay trip: browser walk on seed 1337 ended about 10 m short at flat, dry, empty ground (cause not established; player alive, not attacked). Animal safety for the whole trip is shown headlessly only.
- Predator: a stripe cat hits after the grace days and running away ends the attack (g15).
- Story: the Ember Road (6 stages, endings rekindle/concord/seal/claim) passes a HEADLESS playthrough with save and reload at every stage; objectives are set programmatically, not played. The 12-mission revival line was not run this way. No "eight-arc" structure was found in the code.

## Latest test run
- Vitest 1392/1392; g1-g14 231/231 checks.
- server tests: # pass 24 # fail 0

## R2.1 multiplayer - Partial
- Real browser sessions against a local server, same machine: t2 7/7, t4 18/18, t12 9/9, t13 3/3 (animal sync) on this code.
- FIXED: the "host-to-guest drop" was never sent. The chat input took focus in a later task, so fast typing went to the game and the box stayed open, which also blocked the ping. openChat now shows the box and focuses at once (`tests/multiplayer/chat-focus.test.ts`). t3: chat/ping passed 10 of 10; last 5 full runs 14/14. One earlier run failed "guest sees host avatar at host position" (avatar at 0,0); intermittent, cause not investigated.
- Not synced: skiff/handcart transport, cart contents; animal attacks are computed per client. Two home networks and voice: untested.

## R2.3 mobile - Partial (emulated only; physical phone not tested)
- mobile-smoke.py 62/62 (844x390, 412x915). mobile-audit.mjs (debug off) at 844x390 and 390x844: no visible button under 44 px, no overlapping buttons, none off-screen (buttons only; other HUD text not measured). Manifest and service worker present; menu loads offline.
- Fixed: Survival HUD buttons 38-42 px, MATCH 36 px, menu title under the Field Map card at 844x390, story chip overlap; minimap moved down.
- No URL "join by link" exists on this branch, in its history, or in GitHub main at 88418d2; joining uses a room code or pasted invitation text.
- Needs a phone: real safe areas/notch, install prompt, joystick feel, performance.

## Save durability - fixed two loss paths; original failure still unexplained
- save() returns false when suspended (death, match; now logged with the reason) or when a storage write throws (already logged).
- Fixed: a write counted as saved before its transaction committed; a failed database open was cached, so every later save failed until reload. `tests/save-durability.test.ts` fails on the old code.
- The staged-run "saved: false" with research back at 0 was not reproduced, so neither fix is shown to be its cause. Progress made while dead or in a match is not saved, by design.

## t3 host avatar position - not reproduced
- 10 runs: the avatar matched the host position in all of them. 3 of the first 5 failed "host ping appears for guest too" while my position log added 3 s before that check (likely marker expiry, not verified); runs 6-10 without it were 14/14. The one earlier avatar failure (0,0) stays unexplained. Test unchanged.

## g10 and Silverflow
- g10 (skiff real research): NOT RUN. Its prerequisite staged run stalled: two resumes ended with the same inventory (wood 4, stone 3), 6 techs and an unbuilt campfire. Cause unknown (test strategy or game).
- Seen once during that run: RESUME OPERATION stayed disabled for about 60 s although an autosave existed; a retry worked and a later probe showed it enabled. Open, not explained.
- Silverflow region mission: MISSING (not added).

## R3 release preparation
- `release/v0.8.0` = GitHub main 88418d2 (identical to this work's first commit) plus the work replayed on top; no conflicts, fast-forward. Old reports moved to docs/history/.
- On this branch: integrity, tsc, lint, build OK; Vitest 1395; server 24; g1-g14 231 checks (g11 rerun after a time cut-off); t2/t3/t4/t12/t13 51; mobile smoke 62/62.
- Not run: g10 skiff stage, full staged revival, t6 four-player, physical devices, two networks. CI on GitHub and the live URL are unverified until pushed and merged.
