# EMBERWAKE unified build: integration status (honest record)

This archive is the Claude 6 working checkpoint (main project) with the Claude 7 co-op/comms/server work merged in by hand.
It is NOT acceptance-ready and was NOT built or fully tested.

## Verified (actually executed)
- `npm --prefix server test` (node --test, no dependencies): 21 passed, 0 failed.
- `node scripts/check-project-integrity.mjs`: no failures (run with a temporary link to a global TypeScript 6.0.3).
- Static `tsc` with `three` typed via a generated stub: no new errors vs the main baseline except 2 caused by the stubs.
- 33 pure-logic co-op/comms tests (incl. 7 new ones in tests/multiplayer/coop-progress.test.ts) executed under a tiny
  stand-in for describe/it/expect. That stand-in is NOT Vitest and is not shipped.

## Not run (sandbox had no npm registry access)
`npm ci`, ESLint, the real Vitest suite, the production build, `npm run test:coop-e2e` (browser tests).
Run these first on a networked machine: `npm ci && npx tsc --noEmit && npm run lint && npm test && npm run test:server && npm run build && npm run test:coop-e2e`.

## What was merged
- Claude 7: src/comms, src/multiplayer/{coop,net}, server/, scripts/coop-e2e, scripts/dev-coop.mjs, workflows, docs/multiplayer.
- src/multiplayer/{MultiplayerModule,DuoProtocol,MultiplayerContract}.ts taken from Claude 7 as a superset of main's Duo module,
  plus remotePeer/remotePeers (team markers for up to 4 players).
- Main's Game/ModuleManager/SaveManager/main.ts/input/civilization etc. were kept; Claude 7's older copies were NOT applied.
- New: src/multiplayer/coop/CoopAudio.ts (co-op cues, ducking, NPC speech on main's engine audio; no second mixer).
- Patched: FoundationGameplayModule (GameplayActorToken), FrontierBuildModule (placeAs/removeNearestTo/serializeBlocks/restoreBlocks),
  SaveManager/ISaveService (readSection/applySection), AudioService (context getter), IAudioService (optional unlock).
- Host shares `science-progress` and `revival` save sections with guests; whitelisted `progress` actions let guests drive
  the science hub and revival system through the host.
- Key changes to avoid conflicts with main: co-op panel `.`, comms log `,`, ping `/`, push-to-talk `'`, chat Enter
  (Claude 7 used Y/U/Z/X, which main uses for map/revival/survivor panel/gather). Touch buttons CO-OP, LOG, PING, TALK, MENU added.

## Known incomplete / unresolved
- Claude 6 tabbed SettingsScreen/SettingsManager, second GraphicsController and src/audio/AudioModule are not wired into the running
  game (FlowUi + engine/* are); key remapping UI is therefore not reachable. Needs a runnable browser to rewire safely.
- Unregistered duplicates kept because tests import them: src/civilization/RevivalModule.ts, src/audio/AudioModule.ts.
- Guest `talk` on revival NPCs is not routed to the host; the character section (petrified humans) is not shared.
- scripts/coop-e2e keys were updated but the scripts were never executed; they still press F to dismiss the intro (grapple in main).
- Save compatibility, character customization, camera-motion setting and Humanity Registry/crafting/mission screen audits: not done.
