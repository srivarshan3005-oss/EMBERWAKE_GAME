# Team 4 -> Team 7 integration handoff

Apply as reviewed source-control changes, not by overwriting files. `EMBERWAKE_TEAM4.patch` (repo root of the ZIP) is a `git diff` against baseline
commit `88418d2` including the new files; it was checked with `git apply --check` against a pristine checkout of that commit.

## 1. Shared files modified (potential conflicts with other teams)

| File | Usual owner | Change | Risk |
|---|---|---|---|
| `src/gameplay/FoundationGameplayModule.ts` | Team 3 / 1 | `GameplayActorService` gains `current(): Vec3 \| null` (additive); implemented next to `run`. No other implementers exist. | low |
| `src/gameplay/science/science.ts` | Team 3 | `restore()`: absent fields default to empty; unknown/duplicate in-progress tech dropped with a warning instead of throwing; prerequisite-gap warnings. New file `prereqAudit.ts`. | **medium: behaviour change** (one existing test assertion updated) |
| `src/multiplayer/DuoProtocol.ts` | Team 7 | `PROGRESS_METHODS`: `science.examineClue: ['s']`, `revival.cancelRevival: ['s']`. | low |
| `src/multiplayer/coop/GuestProxies.ts` | Team 7 | One reply entry: `cancelRevival` (same shape as `beginRevival`). | low |
| `src/multiplayer/MultiplayerModule.ts` | Team 7 | Registers `PlayerPresenceToken` (positions of remote players with a movement snapshot newer than 5 s). Import added. | low |
| `src/expansion/FrontierGamePanelsModule.ts` | Team 6 | Tab `notes` label "Notes" -> "Research Journal". | low |
| `src/science/ui/labPanel.ts` | Team 6 | `renderNotes` calls `renderJournal(env)` first; a blocked experiment run calls `hub.noteBlockedExperiment`. | low |
| `src/revival/RevivalPanel.ts` | Team 6 | "Cancel ceremony" button and a "paused: nobody near" label in the ceremony card. | low |
| `src/revival/RevivalModule.ts` | Team 4 | `playerPosition` uses `GameplayActorToken.current()`; new `attendees` port. | - |
| `src/science/ScienceProgressModule.ts` | Team 4 | Actor-aware hub player port; evidence markers (group `science-evidence`) and an interaction provider (`science-evidence`). Adds `three` and `Interactable` imports. | - |

Not touched: `src/revival/missions.ts`, `lore.ts`, story data, character/animation code, rendering, UI shell, input, audio.

## 2. API changes

* `RevivalSystem`: `cancelRevival(statueId)`, `ceremonySupported(statueId)`; port `RevivalPorts.attendees?(): ReadonlyArray<Vec3>` (optional).
* `ProgressionHub`: `clues: ClueBook`, `examineClue(id)`, `noteBlockedExperiment(id, name, why)`. Effects now include dossier bonuses.
* `GameplayActorService.current()` (above).
* New modules: `src/science/clues.ts`, `guidance.ts`, `audit.ts`, `ui/journalPanel.ts`, `src/revival/presence.ts`, `src/gameplay/science/prereqAudit.ts`.
* `describeClueFailure(reason)` maps hub reason codes (including `request_sent_to_host`, `host_unreachable`) to player text.

## 3. New events, flags and signals

* Events: `revival:aborted {id, characterId, reason}`, `clue:found {id, region}`, `clue:regionCompleted {region}`.
* Story flags (usable as mission triggers by Team 5): `clue_<clueId>`, `clue_region_<regionId>`, `clue_dossier_complete`.
* Signal: `science:discovered` with id `clue:<clueId>`.
* The new event names are not declared in the typed `GameEvents` map (the hub emits through its untyped port, like the existing hub events).

## 4. Co-op protocol

* Guest -> host `progress` actions added: `science.examineClue(id)`, `revival.cancelRevival(id)`. Validated by the existing whitelist (one string argument, <= 64 chars).
* Ceremony rule: start = requester within 14 of the sleeper (at the requester's position); advance = any present player within 20; pause (never fail) when nobody is.
* Host remains authoritative. The evidence section travels in the existing shared `science-progress` section. No new message types.
* **Unverified:** real two-client behaviour (see test report). Please run `npm run test:coop-e2e` and add a ceremony-with-a-guest scenario.

## 5. Save compatibility and migration

* No save version changed. One additive optional field `clues` (`{collected: [id, day][], noticed: id[]}`) in the science-progress section.
* Old saves (no `clues`) load as "nothing found". A newer save loaded by an older build is not expected to break (unknown field ignored); not tested.
* Science restore is more tolerant (see above). Genuinely wrong types still throw and still make the save manager reset that section.
* Older saves containing hub-owned sleepers: ignored when the named registry is present (those people were never in the registry).
* Completed techs with missing prerequisites are kept, with warnings, never removed.

## 6. UI integration points

* Tab `notes` (key unassigned) = Research Journal; `renderJournal(env)` can be mounted elsewhere (HUD mission tracker could call `suggestResearch`).
* World prompt: "Examine: ..." from provider `science-evidence`; marker meshes are plain emissive octahedra (placeholder art, Team 2/6 may replace).
* Mobile/touch: evidence uses the standard interaction prompt. Journal buttons were not checked for 44 px touch size.

## 7. Content notes for Team 5

* The 21 clue texts (`CLUE_DEFS`) are original and were aligned to `src/revival/lore.ts` (ash winter, buried lattice, meridian lines, warm infusion,
  "feed first"). Team 5 may edit wording freely; ids, dependencies and `needsTech`/`points` are validated by `validateClues` in tests.
* The dossier does not unlock the existing lore entries or missions. Obvious next step: unlock `meridian_pattern`, `stilling_mechanism`,
  `cradle_protocol` from `clue_region_*` flags.

## 8. Known issues and limitations

* No browser or visual verification; no two-client verification.
* Ten legacy cross-age dependencies remain (optional techs only); pinned by `techAudit.test.ts`.
* Blocked-experiment records only come from the local Lab panel; a guest's blocked run on the host is not recorded.
* `src/science/revival.ts` and `src/civilization/RevivalModule.ts` are dead code, kept because tests import them.
* `FrontierGamePanelsModule` is a very large file; expect textual conflicts near the tab table if Team 6 edits it.
