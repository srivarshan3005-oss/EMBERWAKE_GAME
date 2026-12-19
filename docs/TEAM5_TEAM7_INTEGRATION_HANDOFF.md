# Claude Team 5 — Integration Handoff for Team 7

Branch `team5/narrative`. Baseline `88418d2` (v0.8.0). Earlier Team 5 delivery `4d3ed64`. Do **not** overwrite other teams' files with this ZIP; apply the diff (`git diff 88418d2 team5/narrative`) or cherry-pick.

## Exact changed files
### Since the baseline (all Team 5 work)
```
A  docs/TEAM5_FINAL_IMPLEMENTATION.md
A  docs/TEAM5_FINAL_TEST_REPORT.md
A  docs/TEAM5_NARRATIVE.md
A  src/civilization/narrativequests.ts
M  src/civilization/ports.ts
M  src/civilization/questdata.ts
M  src/civilization/quests.ts
M  src/civilization/story.ts
M  src/civilization/villagers.ts
M  src/civilization/world.ts
M  src/comms/CommsModule.ts
M  src/expansion/FrontierGamePanelsModule.ts
M  src/modules.ts
M  src/multiplayer/DuoProtocol.ts
M  src/multiplayer/MultiplayerModule.ts
A  src/narrative/DialogueEngine.ts
A  src/narrative/NarrativeModule.ts
A  src/narrative/NarrativeSystem.ts
A  src/narrative/encounters.ts
A  src/narrative/index.ts
A  src/narrative/profiles.ts
A  src/narrative/rewards.ts
A  src/narrative/token.ts
A  src/narrative/trees.ts
A  src/narrative/types.ts
M  src/ui/MapHudModule.ts
M  tests/civilization/world.test.ts
A  tests/narrative/final.test.ts
A  tests/narrative/narrative.test.ts
```
### Since the previous Team 5 ZIP (this delivery)
```
A  docs/TEAM5_FINAL_IMPLEMENTATION.md
A  docs/TEAM5_FINAL_TEST_REPORT.md
M  src/civilization/world.ts
M  src/comms/CommsModule.ts
M  src/expansion/FrontierGamePanelsModule.ts
M  src/multiplayer/DuoProtocol.ts
M  src/multiplayer/MultiplayerModule.ts
M  src/narrative/DialogueEngine.ts
M  src/narrative/NarrativeModule.ts
M  src/narrative/NarrativeSystem.ts
M  src/narrative/profiles.ts
A  src/narrative/rewards.ts
M  src/narrative/token.ts
M  src/narrative/trees.ts
M  src/narrative/types.ts
M  src/ui/MapHudModule.ts
A  tests/narrative/final.test.ts
M  tests/narrative/narrative.test.ts
```

## Shared files touched (review these first; changes are additive)
| File | Change | Likely conflict with |
|---|---|---|
| `src/multiplayer/DuoProtocol.ts` | new `narrative` SharedAction (validated), new `dialogue-view` packet + `isDialogueViewWire`; imports `REMOTE_OPS` from `@/narrative/types` | Team 7 (owner) |
| `src/multiplayer/MultiplayerModule.ts` | `'narrative'` added to `SHARED_SECTION_IDS`; `runAction` case `narrative`; sends `dialogue-view` after an action; handles `dialogue-view` on guests | Team 7 |
| `src/comms/CommsModule.ts` | `talk()` opens the dialogue panel when authored dialogue exists (host credits the talk) | Team 6 |
| `src/ui/MapHudModule.ts` | discovered sites, companion markers, tracker title/goal/companions | Team 6 |
| `src/expansion/FrontierGamePanelsModule.ts` | journal Accept/Choose go through `NarrativeToken` (host request on guests) | Team 3 / Team 6 |
| `src/civilization/world.ts` | `view`, `applyEffect`, `place`, `walkableNear`, `bond` effect | Team 3 |
| `src/civilization/villagers.ts` | `setDirective` hook (companions, routines; survival needs always override) | Team 3 / Team 5 |
| `src/civilization/quests.ts`, `story.ts`, `questdata.ts`, `ports.ts` | new Effect variant, 7 sites + 10 lore, quests appended, 4 event types | Team 4 (lore/sites) |
| `src/modules.ts` | `new NarrativeModule()` after `CommsModule` | Team 7 |
| `tests/civilization/world.test.ts` | "<10 visible sites" assertion made data-driven | — |

## Interfaces and what was verified
- **Team 3 (survival/settlement):** reads/writes the stockpile only through existing `item`/`consume` effects and `view.stock`. Companion first aid consumes real `herbs`/`food`. Needs item ids `herbs, food, tools, wood, stone, relic, survey_chart, signal_flare, herbal_tincture` to be valid stockpile keys (the fake stockpile accepts any id; **not checked against Team 3's real item table**). Companion vitals use `GameplayApiToken.vitals.state` and `applyConsumable`.
- **Team 4 (science/revival):** reads flags `found_hearthstone`, `revived_1`, `revived_3`, `mira_joined` only. Revived roster people keep Team 4's dialogue. No revival code changed.
- **Team 2 (characters):** no character/animation code touched. NPC movement is driven through `Villager.activity` (`data.directive === 1` marks narrative-driven movement); companions teleport to catch up (no animation).
- **Team 6 (UI):** new DOM: dialogue panel (`.ew-dlg`), tracker (`.ew-trk`, top-left below the safe area, offset 54px). **Overlap with existing HUD elements has not been checked visually.** Uses existing `.ew-panel`/`.ew-btn` classes; 44px touch targets.
- **Team 7 (you):** protocol additions are backward-incompatible only for peers on older builds (unknown packet types are dropped by `parseDuoPacket`, unknown action types fail `isSharedAction`). Both peers must run the same build (existing rule).
These checks are against this repo and its 853-test suite. Other teams' branches were not available, so merge conflicts and cross-branch behaviour are **unverified**.

## Services and tokens
- `NarrativeToken` (`@/narrative/token`): `openConversation`, `openReflection`, `acceptQuest`, `chooseQuest`, `showRemoteView`, `tracker`, `router`, `system`. The guest router is built inside `NarrativeModule` from `MultiplayerToken`; `MultiplayerModule` has no dependency on module order.
- Events emitted (typed in `CivilizationEvents`): `narrative:talked|encounter|milestone|companionChanged`.
- Saves: section `narrative` v2 (v1 loads). Companion flags `companion_<id>` live in the story save.

## Merge notes for Team 7
1. Apply to a branch from the common baseline; run `npm run verify`.
2. If the snapshot size matters, the `narrative` section is small (a few KB at most; lists are capped at 2000 entries).
3. If Team 3 changes `VillagerManager.updateVillager`, keep the `directive` block immediately after `socialCooldown` handling; it must stay *before* job selection and *after* `tickNeeds`.
4. If Team 6 restructures the HUD, keep `NarrativeToken.tracker()` as the data source for tracker/map text.

## Remaining defects and limitations
1. **No real-browser or two-client test was run.** Playwright's Chromium download is blocked in this sandbox. The e2e runners (`test:coop-e2e`, `test:gameplay`) were not run. Please run them.
2. Dialogue panel, tracker, map markers, and the discovery flash have no automated or visual verification; tracker may overlap existing HUD elements; no touch/mobile check.
3. **No villager combat.** Companions warn about predators and take a guard stance; they do not fight (the codebase has no villager combat system). Taven's "scout" role is warning + positioning only.
4. Companion obstacle handling is "existing sidestep + teleport to nearest walkable ground after 5 s stuck or 45 m away"; there is no pathfinding. Teleport has no animation or fade.
5. Guest-owned companions follow and are saved, but first aid/food only applies to the host's own character (guest vitals are not visible to the host).
6. In co-op, a guest who disconnects mid-conversation has their session cleared via `coop:peerLeft`; if that event does not fire on an abrupt drop, the session lingers until the 8-session cap. Not tested against the real transport.
7. Only Mira, Doran, Sena, Taven and Kairo have authored trees. The 24 revived roster people use the existing revival dialogue.
8. Evening gathering applies to all villagers (about 80%); effect on production over long play is untested.
9. Site rewards use item ids that look valid but were not checked against the real item table (see Team 3 note).
10. `ctx.events.on('story:siteDiscovered' as never ...)` uses a cast because civilization events are not part of the typed `GameEvents`; works in tests of the system but the module wiring itself is untested.
11. Per-guest rate limiting relies on the existing multiplayer action limiter; narrative adds only the 8-session cap.
12. Chunked-snapshot size with the new section and long-running dialogue history was not stress tested.
