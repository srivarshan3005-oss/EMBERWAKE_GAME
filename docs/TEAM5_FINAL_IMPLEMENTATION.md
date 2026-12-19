# Claude Team 5 — Final Implementation (narrative, NPCs, co-op story sync)

Builds on `EMBERWAKE-CLAUDE-5-NARRATIVE.zip` (commit `4d3ed64`). Baseline for all teams: `88418d2` (v0.8.0). Nothing from the earlier Team 5 work was removed.

## Status of the ten requested items
Legend: **Tested** = automated tests in this repo pass. **Not browser-verified** = code compiles and unit/in-process tests pass, but it was never run in a real browser.

| # | Item | Status |
|---|---|---|
| 1 | Kairo's branching tree tied to `arc_kairo_cairn` | Implemented. Logic **Tested**. Panel and Reflect button not browser-verified. |
| 2 | Co-op sync of dialogue, relationships, companions, quests | Implemented, host-authoritative. Logic and wire flow **Tested** in-process with the real packet validators. No real two-client or WebRTC run. |
| 3 | Host validation and no duplicate rewards | Implemented and **Tested**. |
| 4 | Companion following, navigation, obstacles, idle, survival reactions | Implemented and **Tested** as logic. Combat is **not** implemented (see limitations). |
| 5 | Expanded routines, work AI preserved | Implemented and **Tested** as logic. Balance over long play untested. |
| 6 | HUD, tracker, map, comms integration | Implemented. Not browser-verified (no screenshots, no touch test). |
| 7 | Exploration feedback and site rewards | Implemented and **Tested** (reward ledger). Feedback display not browser-verified. |
| 8 | Save/load and corrupted-save recovery | Implemented and **Tested** (v1 to v2 migration, garbage input, repair). |
| 9 | Regression tests | 72 tests in `tests/narrative` (41 new in `final.test.ts`). |
| 10 | Interfaces with Teams 2, 3, 4, 6 | Checked against this repo only; their branches were not available. See the handoff doc. |

## Design
**Per-actor dialogue sessions.** `DialogueEngine` keeps one session per actor (`local` or a guest's peer id, max 8 open). `once` choices and first-visit node effects are world-wide and saved, so two players cannot both claim a reward. Each session has a revision number; remote steps must quote it (`"<rev>:<choiceId>"`), so replayed or stale packets are rejected without effect.

**Host-authoritative co-op.** New `SharedAction { type:'narrative', op, id, arg }` with ops `begin | choose | end | quest-accept | quest-choose | companion-off`. The guest only renders; the host (`NarrativeSystem.handleRemote`) re-validates everything: op whitelist, actor proximity from the *replicated* position (existing snapshot check), session ownership, revision, choice availability, quest status, companion ownership. The host answers with a new `dialogue-view` packet (validated: text ≤1200 chars, ≤12 choices). `NarrativeSystem` on a guest ignores every mutation (`authoritative()` false), including `setCompanion` (a test caught that this was initially unguarded). The `narrative` save section is added to the shared snapshot so guests receive dialogue decisions, rewards ledger and companion owners.

**Guest exploration.** The host runs site proximity discovery for each guest's replicated position, so guests find story sites for the whole session.

**Rewards.** `rewards.ts` gives each of the 7 narrative sites a one-time reward (items or settlement trust); other sites give small trust. A `siteRewards` ledger is saved, so loading a save never repays. Quest rewards were already single-pay; new tests prove a second `chooseQuest` is refused and nothing is granted twice, including across the wire.

**Companions.** Owner is recorded (host or a guest). They follow the owner's replicated position with idle sway, catch up (warp to nearest walkable ground) when >45 m away or stuck 5 s, adopt a guard stance toward carnivores within 28 m, warn once per 90 s, and the host's own companions give first aid (healer spends a real herb; others give less) or share real food when the player is starving. Limits: 2 companions, bond thresholds, cooldowns (240/300/90/140 s). Unprompted chatter is rate limited.

**Routines.** Added midday meal, morning rounds, Sena's horizon watch and Taven's morning check; everyone else gathers at the hearth 19:00–20:30 (about 80%, with one rest day a week). Between blocks the existing work AI runs unchanged; hunger/exhaustion still override.

**UI.** Dialogue panel works for solo, host and guest (guests see "Waiting for the host…", 6 s timeout, one request at a time). New tracker panel: tracked mission and goal (story arcs preferred), companions, Reflect (Kairo) button, "Send X home" buttons, and a discovery flash. Map shows discovered sites (cyan), companions (white) and the tracker title/goal. Journal accept/choose buttons go through the narrative service so guests send host requests instead of mutating local state.

**Save recovery.** `NarrativeSystem.restore()` never throws: it validates types, caps list sizes, drops unknown ids, accepts v1, writes v2, repairs companion flags (missing villager, more than two), and on structurally invalid data resets only the narrative section and reports why. World/quest saves are untouched by a bad narrative section.

## Files
See `docs/TEAM5_TEAM7_INTEGRATION_HANDOFF.md` (exact changed-file list, interfaces, merge notes) and `docs/TEAM5_FINAL_TEST_REPORT.md` (commands and results).
