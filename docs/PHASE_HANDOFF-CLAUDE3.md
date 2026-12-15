# PHASE_HANDOFF — Claude 3: Phases 7 + 8 + 9 (FINAL)

**Claude 3's assignment is complete as far as it can be without the other teams' code.**
Phase 7 (villagers/AI/needs/skills/relationships/jobs), Phase 8 (tribes/diplomacy/trade/economy/growth) and Phase 9 (wildlife, world events, quests, story) are implemented and tested **against in-repo fakes**.
**Integration with Claude 1 and Claude 2 is NOT verified**: neither team's source was available. Their interfaces are proposals (see contract).

Documents: `docs/INTERFACE_CONTRACT_CIVILIZATION.md` (ports, events, API, integration steps), `docs/WILDLIFE_INTEGRATION.md`, `docs/QUESTS_AND_STORY.md`, `docs/IMPLEMENTATION_REPORT.md`, `docs/TEST_AND_BUILD_REPORT.md`.

## Implemented
- **Phase 7:** needs, skills, utility-AI villagers, jobs (gatherer, farmer, builder, healer), job board with player locks, relationships, deterministic RNG.
- **Phase 8:** 6 tribes, supply/demand economy, diplomacy (pacts, alliances, rivalries, aid, embargo), trade orders and caravans, merchant job, visitor merchants, tribe↔tribe bartering, settlement growth and tiers.
- **Phase 9:**
  - **Wildlife:** 14 species (herbivore/carnivore/omnivore/aquatic, 3 rare/sacred); needs, stamina, predation, flight, territory, herds, migration, breeding and lifecycle, vegetation limits, recovery, status (endangered/extinct), tribal hunting, domestication, husbandry products, carcasses and drops; `hunter` and `herder` villager jobs; render/UI read model.
  - **World events:** drought, flood, wildfire, storm, disease (tribal + settlement, spreads via trade), migration, discoveries, tribal emergencies, famine/recovery, Emberfall & Glass Tide, seasonal festivals, milestones; seasons; environment read model; NPC morale/relationship reactions.
  - **Quests:** engine + 23 authored quests (main, 6 tribe chains, companions, survival, exploration, civilization, science, wildlife) + 8 generators; branching, consequences, history, journal.
  - **Story:** original Vael/Quenching lore (23 entries), 10 discoverable sites (2 hidden, 2 excavatable), flags, chronicle, 5 endings driven by choices and world state.
  - `WorldSystem` facade with one save (`emberwake.world` v1) that also loads Phase 8 and Phase 7 saves.
- Phase 7/8 files modified additively (jobs `hunter`/`herder`, skills `hunting`/`husbandry`, `meat` as food, economy modifiers, transient trade hazards, `giftVillager`, `communityEvent`, aid-request API). Villager save is v3 and loads v1/v2.

## File tree
```
src/civilization/   (30 files, ~4,500 lines)
  Phase 7: index types ports context rng needs skills relationships jobs jobboard villagers
  Phase 8: goods tribes economy diplomacy trade growth civilization adapters
  Phase 9: regions seasons species wildlife conditions story worldevents quests questdata questgen world
tests/civilization/ (14 files, ~2,300 lines)  *.test.ts + fakes.ts civ-fakes.ts wild-fakes.ts world-fakes.ts
docs/               INTERFACE_CONTRACT_CIVILIZATION, WILDLIFE_INTEGRATION, QUESTS_AND_STORY, IMPLEMENTATION_REPORT, TEST_AND_BUILD_REPORT
harness/            package.json tsconfig.json tsconfig.build.json eslint.config.js   (HARNESS ONLY — DO NOT MERGE)
```

## Files that must not be overwritten
`src/civilization/**`, `tests/civilization/**`, `docs/**`. Never merge `harness/*` over the real project configuration.

## Commands
```
cp harness/* . && npm install
npx tsc --noEmit && npx eslint src tests && npx vitest run && npm run build
```

## ACTUAL results (executed in this session; details in docs/TEST_AND_BUILD_REPORT.md)
- `tsc --noEmit` pass · `eslint src tests` pass (0 warnings) · `npm run build` pass (declaration output, 60 files).
- `vitest run`: **174 / 174 passed**, 10 files (basics 7, villagers 16, economy 9, diplomacy 18, trade 16, civilization 15, wildlife 29, events 16, quests 36, world 12).
- Regression: all 81 Phase 7/8 tests still pass unchanged.
- Mutation spot-checks (4 faults injected into Phase 9 logic) were each caught; code restored and re-run green.
- Long simulations: 300 days with random events and random player actions (invariants hold, 2.5 s); 240-day ecosystem on seeds 1/3/5; deterministic replay and save/load replay.
- ZIP was extracted into a clean directory and typecheck, lint, tests and build were re-run there (results in the report).

## Known limitations / unverified
1. **No integration test against Claude 1 or Claude 2 source.** All ports are proposals; fakes only.
2. No UI, rendering, audio, dialogue or cutscenes; quest text is functional.
3. No pathfinding (straight-line + walkability). Animals/villagers ignore player-built structures.
4. Player combat/health live elsewhere: `wildlife:playerAttack` must be handled by Claude 1/2.
5. Science quests need `world.signal('science:discovered')`; without `TechPort` era stays 1.
6. Default region/tribe coordinates are arbitrary; set `regions`/`tribeSites`.
7. Balance is tuned by simulation only (no playtesting). Ecosystem is boom/bust; `ridge_goat` runs lowest; rare species cannot self-recover once extinct (only via Emberfall, reintroduction effects, or quests).
8. Barter only; no currency; no warfare (hostility = embargo).
9. Births and immigrants appear as adults; merchants/hunters are abstracted (carry/cart simplifications documented in code).
10. Performance measured only in Node (300 simulated days ≈ 2.5 s incl. 160 animals); no browser/mobile profiling; wildlife update cost is O(animals) per fixed step.
11. Chronicle is capped at 400 entries; the oldest are dropped.
12. Registering `CivilizationSystem` or `VillagerManager` in addition to `WorldSystem` would duplicate saved data.
