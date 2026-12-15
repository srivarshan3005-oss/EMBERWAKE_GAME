# Science, Research, Industry and Human Restoration (Claude 4)

All code lives in `src/science/` (logic and UI), with data extensions in `src/gameplay/data/ext/`. The original
survival, gameplay and civilization systems are unchanged apart from small, additive hooks listed at the end.

## Controls

| Key | Panel | Contents |
|---|---|---|
| `Y` | Tech Tree | 15 ages, prerequisites, unlocks, effects, costs, start/cancel research |
| `U` | Lab | objectives and timed challenges, experiments, material study, field archive, compound trials, refinements |
| `X` | Industry | power networks, production jobs, passive trap lines |
| `Z` | Restoration | sleepers, rites, revival bays, awakened specialists |
| (tabs) | Inventions, Notes | invention book with field tests; research history and notes |

All panels live in the existing frontier overlay, so they use its open/close and touch behaviour. Existing keys are unchanged.

## Technology

* 15 ages (Stone Age to Advanced Scientific Research) and 92 technologies (43 original, 49 new). An age completes when its core techs are researched and
  grants knowledge plus a small permanent bonus. The "focus age" is the earliest incomplete one.
* Era gating is the original eight-era milestone system; the new techs sit inside it.
* Techs have real unlocks (recipes, structures, crops) and passive effects (research, crafting, machine and power speed, fuel use, healing, revival odds, travel).
* `analyseReachability` (src/science/progression.ts) and the fresh-save playthrough test prove every tech, recipe and structure is reachable.

## Knowledge balance

One-time sources (item/recipe/structure discoveries, experiments, objectives, compound trials, age rewards, and finding/saving/waking each of 18 sleepers)
exceed the total technology cost by more than 5%. Repeatable sources are daily-capped so they supplement rather than replace play:

* Settlement insight: `1 + 0.4·√population + research stations + 2 per awakened scholar`, at most 12 per day; long idle gaps pay at most 3 days.
* Field archive: file up to 5 samples per material and 25 per day at a research table or laboratory. Value rises with the material's age.
* Experiments still repeat at a reduced rate.

## Industry

* Power: fuel, water, wind and solar generators, batteries, pylons. Networks form from wire reach (`power.link`); a network balances supply, demand and battery charge.
  Powered stations only count as available while their network delivers at least half their demand.
* Production: after Production Management, furnaces, kilns, forges, lathes, assembly halls and the like run repeating jobs from the settlement stockpile.
  Jobs consume inputs when a cycle starts, deliver outputs when it ends, stall (without losing inputs) when unfuelled or unpowered, and persist across saves.
* Passive producers (fish trap, snare line) deliver to the stockpile.

## Human restoration (fictional content)

18 dormant sleepers per world seed. Locate them by walking near, with a survey chart, or within beacon/telegraph/radio range; recover one with a Restoration Litter;
wake them in a Revival Bay with the Ember, Stabilised or Concord rite. Odds rise with medical research, clinic quality, healer skill and previous failed attempts
(never certain, never hopeless). Awakened people become real, persistent villagers (job, specialty skill, story id `revived_<site>`) and give small bonuses. The
rites, draughts and emberbloom are invented for the game and are not medical guidance.

## Missions

Seven missions (`sci_*` in `src/civilization/questdata.ts`) use persistent story flags (`age_done_*`, `revived_N`, `tech_restoration_of_civilization`, `dawn_beacon_lit`),
so they complete even if the milestone was reached before the mission was accepted, and flags are re-synchronised after every load.

## Save data

Own save section `science-progress` (version 1): `migrateScienceSave` accepts missing, malformed, older or newer data; unknown fields are ignored and every list is validated.
Stored: studied materials, compounds, refinements, invention state, completed ages, objectives, log, power charge, production jobs, sleepers (including states, attempts,
villager ids), archive and insight days. Old saves without the section load clean; finished ages are credited silently (no retroactive rewards). Loading never re-awards rewards.

## Hooks added to existing code

`ConstructionSystem.fuelBurnMultiplier` and `setOperationalGate`, `CraftingSystem.speedMultiplier`, `VitalsSystem.healingMultiplier`,
`ScienceSystem.knowledgeMultiplier / researchSpeedMultiplier / spendKnowledge / hasDiscovery` and discovery-gated recipes, extra `StationId`s and the `knife` tool kind,
optional `provides.power/machine/passive/commRadius/clinic` blueprint fields, five input actions (`techtree`, `lab`, `industry`, `revival`), new resource nodes, and
the frontier overlay delegating six new tabs to `src/science/ui`.

## Limitations

* Gathering inside the playthrough test is represented by granting raw resources; gathering itself is covered by the existing resource tests.
* Multiplayer (Duo) shares science only partly. The host's research tree and knowledge balance (and the shared inventory) reach the guest. Lab, age, invention, production, power and revival progress are not sent, and nothing the guest does in science menus reaches the host: the next host snapshot overwrites the shared part.
* Materials refunded by cancelling research that do not fit in the backpack wait in the crafting system's saved holding tray and move back automatically as space opens. The tray has no on-screen list.
* Panels have been type-checked but not exercised in a real browser; see the test report.
