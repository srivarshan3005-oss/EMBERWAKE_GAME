# Quests, world events and story

## Story: *The Ember Road*
**Lore (original).** The Vael once drew warmth from the deep world through a lattice of glass and stone anchored by hearthstones. Overdrawing it caused the Quenching: nine hundred winters of ash. Survivors scattered into six hearth-peoples, each keeping one fragment: Sylvan (Rootsong), Rivermark (Tally Ledgers), Stoneveil (Keystone Creed), Greenhollow (Remedy Book), Ashenfolk (Cinder Key), Windward (Starwake Charts). The stones are stirring again — the "Emberwake".
**Content:** 23 codex entries, 10 sites (one hidden until a **drought** lays a river bare, one until the first hearthstone is found), archaeology on 2 sites, `story.codex()`, `story.history` (world chronicle, 400 entries).
**Main quest `main_ember_road`:** camp (Mira joins) → find the Humming Stone → earn ≥3 tribal fragments → find and study the Sealed Vault (excavate it *or* reach era 3) → choice → ending.
**Endings** (resolved from the chosen path *and* the state of the world):
| Ending | Choice | Requires |
|---|---|---|
| The Rekindling | rekindle | era ≥ 4 or town |
| The Concord of Six | concord | ≥4 fragments, ≥3 trade pacts, community trust ≥ 40 |
| The Quiet Hearth | seal | biodiversity ≥ 0.8 |
| Ashes Remembered | claim — or ≥2 hostile tribes on any non-concord path | — |
| Embers Fade | any path whose conditions are not met | — |
The game continues after the ending (`story.ending` is stored; sandbox play stays possible).

## Quests (`questdata.ts`, 23 authored + generators)
Categories: main, diplomacy (6 tribe chains with branching and real trade-offs, plus first-pact and first-alliance missions), npc (Mira, Doran companion arcs gated on their trust in you), wildlife, exploration, survival (winter, with fail condition and time limit), civilization (tiers, caravans), science (signal-driven).
Engine (`quests.ts`): availability by conditions (`conditions.ts`, 29 kinds, composable with all/any/not), multi-stage objectives (state or event-count), choices with requirements and effects, time limits, `failIf`, expiry, abandon (not for main), repeatable quests, history, journal read-model, versioned save with validation.
Effects (19 kinds): items, consume, standing, villager trust, flags, lore, sites, spawn named companions, trigger events, route safety, fulfil aid, feed/reconcile villagers, skill XP, reintroduce species, treat outbreaks, resolve ending.
**NPC / world-generated quests** (`questgen.ts`, ≤1 per day, ≤4 open, de-duplicated, def embedded in the save): tribal aid requests, hungry villagers, feuding villagers (resolved by gifts), predators near camp, unsafe trade roads, endangered species conservation, settlement outbreaks, seasonal feasts.
Reputation matters: tribe quests need standing, companions need trust, pacts/trust gate endings and options.

## World events (`worldevents.ts`)
Drought, flood, wildfire, storm, disease (tribal and settlement; spreads through trade), migration, resource discovery, tribal emergency, famine (reactive) and recovery, rare phenomena (Emberfall, Glass Tide), seasonal festivals (4), milestones. All have real effects (see `INTERFACE_CONTRACT_CIVILIZATION.md` §4); continuous effects are rebuilt from the active event list on load. Random scheduler is seasonal, seeded, cooldown-limited and capped at 3 concurrent disasters.
NPC reactions: disasters shock villager morale and cause cooperation (if fed) or arguments (if hungry); festivals raise morale and tribal goodwill.

## Not done
No voiced/rich dialogue or cutscenes (text only); no UI. Quest text is functional rather than literary. Companion Kairo is the implicit player; Mira, Doran, Sena and Taven appear as villagers with `storyId`.

## Second story line: the Stilling (Humanity Registry)
Separate from *The Ember Road*, the Humanity Registry (**U**) tracks an original story about petrified humanity: *The Sleepers in the Grass* → *A Question of Stone* → *The First Waking* → … → *The Cradle Protocol* → *The Long Waking*, plus side, exploration, science, settlement and character missions. Details in `docs/HUMAN_REVIVAL_AND_RESTORATION.md`.
