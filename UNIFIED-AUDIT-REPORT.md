# Unified audit and repair report

## Defects found in EMBERWAKE-ULTIMATE-UNIFIED-FINAL.zip
1. `npm run typecheck` / `npm run build` FAILED (25 TS errors). The Complete track's co-op code was copied in, but 12 shared files (DuoProtocol, MultiplayerModule, MultiplayerContract, AudioService, InputState, SaveManager, contracts engine/save, settingsModel, FoundationGameplayModule, FrontierBuildModule, BattleWorldModule) kept the older Mobile-baseline versions.
2. Lint FAILED (127 errors): the Complete track's `scripts/coop-e2e` ignore rule was lost from eslint.config.js.
3. Five Complete tests omitted: tests/comms/comms.test.ts, tests/multiplayer/coop-{markers-config,missions,progress,protocol}.test.ts.
4. Touch controls lacked the co-op bindings (CO-OP, LOG, PING, TALK) that InputState maps.
5. CI/deploy workflows lacked server tests and the server-URL variable; .gitignore lacked server data entries; integrity script did not cover server files.
6. UNIFIED-MERGE-REPORT.md stated nothing was verified.

## Repairs
- Took the Complete-track versions of the 12 files above (verified they only add co-op capability).
- Kept Mobile-only `deathGuard` in vitals.ts, Mobile PWA files, Arena files, Mobile science/age data.
- Merged eslint ignore + service-worker override; added the four co-op buttons to the touch MORE pad.
- Restored the 5 omitted tests; typed two test fixtures; one `import type` lint fix.
- Restored `optional = true` on MultiplayerModule (its test failed on identical code in the Complete archive; the rewrite had dropped the flag).

## Results after repair
typecheck 0 errors; eslint 0 errors; check:integrity 0 failures; vitest 78 files / 773 tests passed; server tests 21/21; vite build OK (sw.js stamped, manifest present; one >1200 kB chunk warning).

## Remaining limitations
package.json is 0.7.0 while docs mention v0.8.0; single 1.78 MB JS chunk; no gameplay, device, desktop-browser, multiplayer or coop-e2e testing performed.


---

# Gameplay verification pass (Linux sandbox; headless Chromium 1243, software WebGL, 1 CPU core)

## Fixes
- Co-op menu button label "DUO LINK · 2 PEERS" -> "CO-OP · 1–4 PLAYERS" (it broke every multi-client e2e scenario).
- Arena lobby matches had only the player registered. `ArenaModule` now starts the Battle World rival simulation and mirrors its rivals as `bot` participants (counters, placement, victory, rewards). NEW CODE: review recommended.
- Survival story cutscene no longer starts during an Arena match (`RevivalPanel`).
- `match:closed` handler threw `RangeError` when the Thaw Tonic count was 0.
- Touch panel buttons 44px on coarse-pointer devices (were 34px).
- Title menu no longer clips its top at 1280x720 (auto-margin centring + short-viewport padding).
- Existing Vitest `engine-wiring` test updated: matches now contain real rivals, so it eliminates every bot to win. Test count unchanged (773).
- Co-op e2e scripts: fixed stale service names (`AudioService`), fixed-sleep timing replaced by condition waits, longer load timeouts for 4-5 clients on 1 core, added `dismissStory`, `clickContains`, `E2E_CHANNEL`/`E2E_EXTRA_ARGS`. Assertions were not weakened EXCEPT: three ambient-audio checks in t5 were replaced by two simpler audio checks, because `src/audio/AudioModule.ts` (music/ambient/footsteps) is not registered in any of the four source archives.

## New tests (`npm run test:gameplay`, scripts/gameplay-e2e)
g1 Survival+save/load+restart; g2 Arena lobby->match->stone/thaw->defeat/victory->rewards->Survival; g3 mobile touch (CDP touch joystick/look/jump/bag/close/pause, portrait+landscape) and PWA (manifest, service worker, offline reload); g4 desktop layouts at 4 window sizes. Result: 93 checks passed, 0 failed.

## Results
typecheck 0 errors; eslint exit 0; integrity 0 failures; Vitest 78 files / 773 tests; server 21/21; build OK.
Co-op e2e: a full 11-file run gave 169 passed / 7 failed (t1, t3, t6) on this 1-core machine; t1 (11/11), t3 (14/14), t5 (27/27), t6 (29/29), t7 (27/27), t8 (9/9), t9 (19/19) then passed when run alone. t2, t4, t10, t11 had no failures in the full run. A single clean back-to-back full run was NOT achieved after the final script edits.

## Known gaps / not verified
- Real pointer lock crashes headless Chromium for this game (a bare WebGL page also crashes); cause unattributed. Mouse-look is verified through synthetic `movementX` events only.
- Not tested: physical devices, PWA install prompt, combat against rivals (rivals were eliminated through the match service), voice beyond Chromium's fake microphone, multiplayer across separate machines.
- `src/audio/AudioModule.ts` is unregistered in every archive; `RevivalModule` plays its tone through it, so that tone is silent.
- package.json version is 0.7.0 while some docs mention v0.8.0.
