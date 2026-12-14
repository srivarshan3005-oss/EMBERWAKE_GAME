# Human revival, characters and civilization restoration

Original EMBERWAKE feature layer ("Claude 5"). It sits on top of the existing survival, research, construction, villager and save systems and does not replace them. Code: `src/revival/`. Tests: `tests/revival/`.

## Premise (original story)
Most of humanity was caught still by the **Stilling** and wrapped in a skin of pale stone. They are alive. Twenty-four named survivors stand, kneel or reach across the seven regions. Waking them takes science, herbs and patience; keeping them alive takes a settlement. This is separate from, and runs alongside, the existing *Ember Road* quest line (Quenching/Vael lore): both appear in the game, in different panels.

## Humanity Registry (press **U**)
| Control | Action |
|---|---|
| `U` | Open / close the registry |
| `1`–`5`, `←` / `→` | Switch tab (Sleepers, People, Settlement, Missions, Lore) |
| `Esc` or **Close ×** | Close (Esc also opens the normal pause menu, because Esc is the global pause key) |
| `E` near a sleeper or revived person | Examine / talk (opens the registry on that person) |
| On touch devices | A **Registry** button sits under the mission tracker |

A small mission tracker (top-left) always shows the *next step*, computed from real game state (research still needed, building missing, ingredients missing, then the active mission objective).

Tabs: **Sleepers** (found sleepers, condition, live requirement checklist with ✔/✘, advisories, Take sample / Mend / Revive, per-region "still unaccounted for" counts for regions you have walked); **People** (profile, skills, needs, mood, activity, trust, friends, equipment, talk topics, job assignment, open disputes); **Settlement** (tier, ten metrics, what the next tier needs, feast, outposts, what each skill does); **Missions**; **Lore**. Layout is full-screen with larger tap targets on narrow/touch screens.

## Sleepers and discovery
* 24 sleepers are placed deterministically from the world seed (`RevivalSystem.generate`). The first three are 42–102 units from the starting camp; the rest are around the anchors of their own region. Positions are searched until they are on land with slope ≤ 1.4.
* A sleeper is **discovered** when you come within 14 units (+3 per level of your best woken Explorer). Outposts discover sleepers within 60 units; woken Explorers also scout one over time. Each discovery gives one-time knowledge.
* Each sleeper has a **condition**: sound, weathered, cracked or fragmentary (shattered).

## Reviving someone
Requirements (all shown live in the registry):
1. Sleeper discovered, and you stand within 14 units.
2. Research **Petrification Studies** (needs Record Keeping + a Research Table) then **Restoration Fluid** (needs Foraging Lore).
3. A completed **Revival Basin** (or Restoration Lab) somewhere in your settlement.
4. Restoration Fluid: sound ×1, weathered ×2, cracked/shattered ×1 **plus** one Refined Restoration Fluid.
5. Cracked: a woken medic of Medicine level ≥ 3. Shattered: Medicine ≥ 4 **and** the statue mended first (Restorative Chemistry, cement ×2, clay ×3).

Fluid is brewed **at the basin** (craft within 8 units of it): healing herb ×3, charcoal ×1, clay ×1. Refined fluid needs a Laboratory (Restorative Chemistry): fluid ×2, glass, herbal tincture. Materials are taken from your inventory first, then the settlement stockpile, and only when the ceremony begins. The 8-second ceremony pauses if you walk more than ~20 units away. Pressing **Revive** closes the registry so you can watch.

On completion a real villager is created (`storyId` = the character id) with their name, look, traits, skills and gear; the shed stone shell stays as rubble. Newly woken people are hungry and weak ("recovering" for one day: skills at half strength). Duplicate revival, duplicate villagers and fluid double-spend are prevented and tested.

## Early-game path
Fire Control → Foraging Lore → Communal Hearth → Record Keeping (no station) → build a Research Table → Petrification Studies (6 knowledge) → Restoration Fluid (10 knowledge) → build a Revival Basin (stone ×10, clay ×6, wood ×4) → brew fluid (herb patches, charcoal from a campfire, clay from river banks). This needs about 35 knowledge from experiments, crafting, building and finding sleepers (each find, sample and waking gives one-time knowledge). The Stone Skin Survey experiment consumes a tissue sample taken from a sleeper **before** you wake them.

## Characters and skills
Each of the 24 characters has name, epithet, age, appearance, traits, temperament, quirk, background, former occupation, 13 skill levels, knowledge, preferred job, likes/dislikes (other characters), equipment, lines of dialogue and and a personal mission. Rendering uses their own colours, height, build and hairstyle.

| Skill | Real effect |
|---|---|
| Science | Speeds active research, produces knowledge near a Research Table/Laboratory (more when working beside it) |
| Medicine | Heals nearby people and the player; required for cracked/shattered revivals |
| Agriculture | Bonus yield on every crop harvest |
| Construction | Adds labour to unfinished buildings |
| Engineering | Adds labour and repairs damaged structures |
| Cooking | Cooks raw meat/fish/tubers in the stockpile |
| Crafting, Gathering, Hunting | Converted to the villager skill the job system already uses (efficiency) |
| Exploration | Wider sleeper detection, scouts for sleepers |
| Manufacturing | Runs Manufactory production (stone + wood → tools) |
| Teaching | Trains nearby people (double at a Schoolhouse) |
| Leadership | Morale, conflict settling, recruitment |

Work trains the matching skill; levels persist.

**Jobs:** a revived person starts with their preferred job, but the existing job board keeps rebalancing *unlocked* workers by settlement demand and aptitude (e.g. a farmer becomes a gatherer until farm plots exist). Assigning a job in **People** locks it.

## NPC behaviour
Existing villager needs, sleep, eating and work loops are unchanged. Added: lessons (09–12, at the Schoolhouse), research assistance (scientists beside the research station), midday meal and evening gathering at the Community Hall, shelter/guard behaviour during storms, predator attacks and sieges, conversations (chat, past, learn, work, share meal, request), trust gating (Learn needs trust 10; personal missions need their own trust), relationship effects between woken people from likes/dislikes, daily disputes that you can mediate, side with, or settle by separating duties (leaders may settle them), feasts, wanderers who join a well-led, fed, housed settlement, and up to four outposts.

## Buildings
| Building | Function |
|---|---|
| Revival Basin | Brewing station for fluid; required for revivals |
| Restoration Lab | Laboratory + basin stations; research bonus |
| Schoolhouse | Doubles teaching strength; education |
| Healing Clinic | Heals people within 14 and the player within 9 |
| Paved Road | +15 % player speed on it; infrastructure |
| Community Hall | Social recovery within 20, shelter, feast bonus, cohesion |
| Water Cistern | Water source and irrigation radius |
| Manufactory | Production line with skilled crews |

## Settlement progression
Ten metrics (population, housing, food, water, safety, health, education, technology, production, infrastructure, cohesion) combine into a restoration index and one of eight tiers: Stranded, Waking Camp, Hamlet of the Woken, Village, Town, Township, City of Dawn, Beacon of Humanity. Tier requirements are listed in the Settlement tab. Shortages hurt: no food, overcrowding or open disputes lower the score.

## Story and missions
51 missions: main chain (12) (*The Sleepers in the Grass* → … → *The Long Waking*), side, exploration, science, settlement and 24 character missions (one per survivor). Objectives are evaluated from live state each two seconds, so they cannot be missed. Rewards (items, stockpile goods, knowledge, reputation, trust, lore) are paid once. Nine lore entries unlock through missions and conversations. Short cutscenes play at key beats after the first ten seconds of play.

## Saves
New save section `revival` (version 1) holds sleepers, revived records, character runtimes, missions, lore, relationships' side data, conflicts, outposts and counters. Older saves without the section load normally and generate sleepers from the world seed on first play. A damaged section is reset, and woken villagers that survive in the villager section are re-adopted (duplicates removed) rather than recreated. A save made mid-ceremony resumes without spending fluid again.

## Verification status
* Automated: type check, lint, integrity script, production build and the full Vitest suite (see `docs/TEST_REPORT.md` conventions). Revival tests cover placement, discovery, prerequisites, consumption, duplicates, skills, buildings, tiers, missions, early-game reachability, and real `SaveManager` round trips including old saves.
* Browser (headless Chromium with software WebGL, 4–17 fps): new game, discovery, research, building, crafting, revival through the real registry button, ceremony frames, woken villager appearance, save and reload persistence, registry at desktop and 390×780 sizes, keyboard tab switching were exercised. Six of the eight new buildings were placed and seen (Schoolhouse and Restoration Lab were blocked by terrain/resource rules on the test spots, so their models are not visually verified).
* Not verified: real GPUs, Android/iOS devices, multi-day play to tiers 4–7 in the live game (tier maths is unit-tested with synthetic inputs), long-session performance, storms/sieges in the live game.
