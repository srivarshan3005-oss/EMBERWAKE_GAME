# Claude Team 5 — Story, Missions, NPCs, Dialogue (handoff for Team 7)

Baseline: commit `88418d2` (v0.8.0), 781 tests green. After this work: 812 tests green, typecheck, lint, integrity and production build pass.

## What was added
- `src/narrative/` — new layer on top of `WorldSystem` (no duplicate quest/inventory/save systems):
  - `DialogueEngine.ts` branching dialogue: conditions (world state, bond, flags, hour, companion), once-only choices, first-visit node effects, build-time validation (`validateTree`).
  - `trees.ts` authored trees for Mira, Doran, Sena, Taven (greeting depends on story flags, bond and the final ending path; choices change flags, bonds, stockpile, quests, companion state).
  - `NarrativeSystem.ts` conversations, relationship milestones (`bond_<id>_<level>` flags), companions (max 2, need trust, follow the player), daily routines, one-time story encounters.
  - `NarrativeModule.ts` save section `narrative`, dialogue panel (44px+ touch targets), daily tick, Comms announcements. Registered in `src/modules.ts` after `CommsModule`.
- Quests (`src/civilization/narrativequests.ts`): `arc_kairo_cairn`, `arc_taven_watch`, `arc_sena_star_road`, `mystery_seven_silences`, `side_fireside_stories`, `side_empty_chair`, `side_herbwife_journal`. Every arc ends in a choice with different flags/standing that dialogue reads back.
- World: 7 new sites + 10 lore entries (`story.ts`), one hidden (Drowned Archive, needs the Humming Stone).

## Shared-file changes (owners please review)
| File | Change |
|---|---|
| `civilization/quests.ts` | new `Effect` variant `{t:'bond', story, affinity, trust}` |
| `civilization/world.ts` | `view`, `applyEffect()`, `place()` public; `bond` effect case |
| `civilization/villagers.ts` | `setDirective()` hook (companion follow / schedules; hunger/rest critical always wins) |
| `civilization/ports.ts` | events `narrative:talked|encounter|milestone|companionChanged` |
| `civilization/story.ts`, `questdata.ts` | new sites, lore, quest list appended |
| `comms/CommsModule.ts` | `talk()` opens the dialogue panel when authored dialogue exists, else old composed lines |
| `modules.ts` | `new NarrativeModule()` |
| `tests/civilization/world.test.ts` | hard-coded "<10 visible sites" now asserts "hidden sites are excluded" |

## Interfaces for other teams
- Team 6: `NarrativeToken` → `openConversation(villagerId)`, `currentView()`; quests via existing `WorldSystem.journal()`.
- Team 2: companions/NPCs need follow/idle animation only; position is driven by the villager `activity` (`data.directive === 1` marks narrative movement).
- Team 3/4: `{t:'item'|'consume'}` effects use the settlement stockpile; revival sets flags `revived_1`, `revived_3` which new quests/encounters read.

## Save compatibility
- New section `narrative` v1. Missing in old saves → reset to empty (tested). Unknown version → ignored and reset, never crashes.
- Old world saves load; new quests appear as available/active on the next refresh (tested). Companion flags live in the story save.

## Tests (`tests/narrative/narrative.test.ts`, 31 tests)
Tree validation, dangling/trapped choices rejected, content cross-references, branching consequences, story-state entry points, gated and costly choices, no double rewards (incl. after save/load), companions (trust gate, follow, limit, persistence), routines and hunger override, milestones, encounters once-only, all three character arcs and Seven Silences end to end, hidden site, save/old-save/missing-NPC cases.

## Known limitations (not done / not verified)
- Dialogue panel and Comms hook are verified only by typecheck/lint/build, **not** in a real browser; no screenshot or touch playtest.
- Only Mira, Doran, Sena, Taven have authored trees. Kairo has a quest arc but no talk tree. The 24 revived roster people keep the existing revival dialogue.
- Dialogue/companion state is not replicated in co-op (host world only; guests do not see companions move).
- New sites have no custom 3D models; they use existing site/marker rendering (not visually verified).
- Schedules cover evening/morning gatherings and Taven's night watch only; work hours still use job AI.
- Mission-UI polish (journal layout, markers) belongs to Team 6; none was changed.
