# Team 4 - Science, Petrification Evidence and Humanity Revival: implementation

Baseline: commit `88418d2` (EMBERWAKE 0.8.0). This work builds on the baseline's existing systems (named-sleeper registry in `src/revival`,
the 102-technology science tree in `src/gameplay/science` and the progression hub in `src/science`). It adds to them; it does not replace any.
Nothing here was deployed or merged with other teams' work.

## 1. What was found in the baseline

| Area | State in the baseline |
|---|---|
| Revival | 24 named sleepers, basin, fluid, timed ceremony, living villagers. The live authority is `src/revival`. |
| Science | 102 techs in 15 ages, prerequisites, era gating, experiments, once-only discovery rewards. |
| Journal | Notes/history log, objectives, experiments tab, tech tree. No guidance, no evidence system, no record of blocked experiments. |
| Dead code | `src/science/revival.ts` and `src/civilization/RevivalModule.ts` are not wired into the game (only tests import them). Left in place. |

## 2. Revival hardening (`src/revival/RevivalSystem.ts`)

* **Atomic spending.** Fluid is spent through a receipt (all or nothing). A failed ceremony refunds exactly what was spent, to the inventory
  and/or stockpile it came from.
* **No stuck sleepers.** If the villager cannot be created, the ceremony aborts: fluid refunded, the sleeper is revivable again, the player is told
  ("The restoration did not take..."). Event `revival:aborted`. Previously the fluid was lost and the sleeper could never be revived again.
* **All-or-nothing completion.** The person, their runtime record and the registry record are committed together or rolled back together.
  Side effects after the commit (relationships, toasts, equipment) can no longer undo a successful revival.
* **No duplicates.** `beginRevival` and `completeRevival` both consult the records, not only the statue flag.
* **Cancellation.** `cancelRevival(statueId)` stops a ceremony and refunds in full. UI: a "Cancel ceremony" button in the sleeper card.
* **Damaged saves.** Loading validates every sleeper (canonical id, finite position, valid condition, progress clamped to 0..1). Missing sleepers are
  re-placed from the world seed while the survivors keep their progress. A statue marked revived with nobody behind it is released rather than lost.
  `reconcile()` fixes flag/record mismatches in both directions.

## 3. Multiplayer ceremony rule

* **Starting:** the requesting player must stand within `REVIVE_RANGE` (14) of the sleeper. In co-op the host runs a guest's request through
  `GameplayActorService.run`, and revival proximity now uses that acting position (`RevivalModule` calls the new `current()`), not the host's.
* **Advancing:** a ceremony advances while **any** connected player is within `REVIVE_RANGE + 6`. It does not speed up with more players.
  If nobody is near, it **pauses**; nothing is lost. A disconnected or stalled peer (no movement snapshot for 5 s) stops counting.
* **Discovery and spawn point** use the nearest present player.
* **Authority:** all state stays host-authoritative. Simultaneous requests are serialized by the host; the second sees "already under way".
* **Who can cancel:** any player within `REVIVE_RANGE + 6`.
* **Mechanism:** `PlayerPresenceToken` (`src/revival/presence.ts`) is registered by `MultiplayerModule`; `RevivalPorts.attendees?()` is optional,
  so solo play is unchanged.

## 4. The Stilling Dossier (new petrification evidence system)

`src/science/clues.ts` (pure, testable) + hub integration + world markers.

* 21 original clues, 3 per region, across all seven regions. The text agrees with the baseline lore (a deliberate plan to outlast an ash winter,
  a buried stone lattice, sleepers along lines converging on the Forgotten Reach, warm herbal infusion). It contains nothing from Dr. STONE.
* **Dependencies:** clues require earlier clues (some across regions) and some require research (`needsTech`), so research unlocks discoveries.
* **Rewards:** each clue pays knowledge once (`awardDiscovery("clue:<id>")`); each fully understood region gives +1% knowledge gain and +1% research
  speed; the whole dossier adds +3% of each. These are real effects fed through `computeEffects`.
* **Connection to research:** a clue can "point toward" a technology; the journal prioritises suggestions for techs your evidence points at.
* **World:** placed deterministically from the world seed near each region anchor, on land. A glowing marker appears once noticed (28 units);
  pressing the interact key within 7 units examines it. The journal also has an "Examine evidence beside me" button.
* **Persistence:** additive `clues` field in the existing science-progress section. No version bump. Old saves have no field and load as "nothing found".
* **Co-op:** `science.examineClue(id)` is a whitelisted guest action, judged at the guest's position; collection is idempotent.

## 5. Research journal

The former Notes tab is now labelled **Research Journal** (the existing survival "Journal" tab is unchanged) (`src/science/ui/journalPanel.ts`, rendered at the top of the Notes tab):
progress summary; active research with a progress bar; **Next objectives** (`src/science/guidance.ts`: ranked by startability, current age,
evidence and milestones) with working **Start research** and **Show in tree** buttons; nearest understandable evidence with a compass direction,
or what research an evidence item is waiting on; the dossier by region; experiment records, including attempts that could not be started
(deduplicated per experiment, reason and day). The existing notes and history follow below.

## 6. Technology integrity

* `src/science/audit.ts` `auditTechTree()`: missing prerequisites, self-reference, duplicates, cycles, age assignment. The tree is clean.
* A full simulated playthrough researches all 102 techs with exactly one completion event each.
* `ScienceSystem.restore` changes (backward compatible; wrong types still throw):
  * a tech listed as both completed and in progress no longer completes twice;
  * an **unknown in-progress tech is dropped with a warning** instead of throwing (a throw made the save manager reset the whole research history);
  * absent `knowledge`/`completed`/`discoveries`/`experimentRuns` default to empty;
  * completed techs whose prerequisites are not completed are **kept**, with a warning (never erased).
* Ten dependencies point from an earlier age onto a later age (all optional, none core), e.g. Irrigation (age 4) needs Metal Age (age 7).
  They cannot deadlock age completion. They were not changed, because moving them would reshuffle the tree for existing players. Pinned by test.

## 7. Legacy sleeper protection

When the named-sleeper registry is the revival authority, `ProgressionHub.restore` ignores sleepers saved by the older hub (a second, competing
population of 18 phantom sleepers came back in the probe).

## 8. Save compatibility summary

No save version changed. New data is one additive optional field (`clues`). Fixtures were produced by the unmodified baseline commit and load
correctly. See `TEAM4_FINAL_TEST_REPORT.md`.
