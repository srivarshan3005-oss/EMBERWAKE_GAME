# Wildlife integration contract (Claude 1 rendering, Claude 2 gameplay)

**Verified against fakes only.** Source: `species.ts`, `wildlife.ts`, `regions.ts`, `seasons.ts`.

## Model
14 species: herbivores (dusk deer, aurochs, ridge goat, marsh hare, mist sheep, jungle fowl, silver stag), carnivores (ash wolf, stripe cat), omnivores (tuskboar, ember bear), aquatic (river carp, sea tunny, glass eel).
Rare: silver stag (sacred to Sylvan), ember bear (Ashenfolk), glass eel (Greenhollow). Each animal has health, hunger, thirst, stamina, age, sex, pregnancy, herd, territory, home, state.
Behaviour priority: flee (predators / player) → attack player (aggressive species) → hunt → drink → graze (vegetation-limited) → migrate → rest → wander. Desperate animals ignore distant threats.
Daily: vegetation regrowth (season × event modifiers), breeding (season, mate, cap 1.4× baseline), husbandry, carcass decay, recovery by immigration for non-rare species, tribal hunting (sustainable, ≥70% of baseline), status (`stable|threatened|endangered|extinct`).
Fixed time step `stepSeconds` (default 1 s, max 40 steps per `update`). Needs/age/breeding scale with `dayLengthSeconds`.

## For Claude 1 (rendering)
`wildlife.views()` / `viewsNear(center, radius)` → `{ id, species, position, heading, state, stage: juvenile|adult|elder, healthFraction, domesticated, scale }`.
Use `state` for animation (`graze, drink, hunt, flee, rest, migrate, wander, idle, penned`). Corpses: `wildlife.carcassList()`. Water points / regions come from your `RegionPort`.
Terrain: animals call `WorldPort.isWalkable` and `groundHeightAt`. Aquatic species ignore walkability and stay within ~16 m of a water point.
Listen for `wildlife:playerAttack` to damage the player, and `wildlife:born|died|killed` for effects.

## For Claude 2 (gameplay)
- **Hunting:** `world.attackAnimal(id, damage)` → `{ ok, killed, carcassId? }`; `world.lootCarcass(id, sink?)` hands drops to any `(item, qty)` sink (default: settlement stockpile).
- **Drops** (item ids): meat, hide, bone, feathers, fish, wool (see `species.ts`).
- **Domestication / husbandry:** `world.tameAnimal(id)` (consumes 1 feed item per attempt, pen capacity 12), `wildlife.releaseAnimal`, `world.slaughterAnimal`, `world.collectProduct(id, sink?)`. Penned animals eat ¼ `food`/day from the stockpile; unfed animals stop producing and lose condition. Products: wool (sheep), eggs (fowl).
- **Villager jobs** (Phase 7 integration, automatic): `hunter` (hunts only sustainable, non-rare, non-predator game), `herder` (collects products). Job board hires hunters when `food + meat < 5 × population`. Villagers eat `food`, then `meat`.
- **Quests/diplomacy hooks:** killing a sacred species costs standing with its tribe; `wildlife:killed` drives hunting quests (tribal hunting never emits it).

## Known limitations
No pathfinding (straight-line + walkability check); no flying/swimming 3D movement; animals do not interact with player-built structures; predators ignore domesticated animals only inside the pen; pen capacity is a config constant, not tied to Claude 2 buildings; balance verified by 240-day simulations on 5 seeds (boom/bust cycles are normal, `ridge_goat` runs lowest).
