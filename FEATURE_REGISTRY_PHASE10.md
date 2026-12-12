# EMBERWAKE — Phase 10 Frontier Edition feature registry

This registry counts **100 new, source-backed content records** across five tables. These are implemented content definitions connected to the inventory, crafting, research, construction, settlement and quest systems. This count does not claim 100 entirely new independent engine subsystems.

## 1. New materials and supplies (20)

1. `copper_wire` — drawn copper conductor used by electrical recipes and structures.
2. `battery_cell` — stored-energy component for portable experiments and solar fabrication.
3. `steel_ingot` — advanced metal used for industrial structures and machine parts.
4. `cement` — binder used by fortified settlement construction.
5. `paper` — handmade recording material.
6. `ink` — survey and archival writing supply.
7. `glass_lens` — optical component for surveying and solar work.
8. `ceramic_tile` — durable fired building finish.
9. `machine_parts` — precision components for industrial production.
10. `insulated_cable` — protected electrical distribution material.
11. `gearbox` — compact mechanical transmission assembly.
12. `solar_cell` — component for solar energy infrastructure.
13. `survey_chart` — prepared cartographic record.
14. `water_filter` — charcoal-based sanitation item.
15. `steam_valve` — pressure-control component.
16. `rail_component` — forged component for the railway project.
17. `medicine_kit` — consumable field medical kit.
18. `preserved_ration` — durable expedition food.
19. `biofertilizer` — prepared soil-improvement product.
20. `signal_flare` — emergency signal fuel item.

## 2. New craft recipes (20)

1. `copper_wire` — draw wire at the workbench.
2. `battery_cell` — assemble a stored-energy cell at the laboratory.
3. `steel_ingot` — refine steel in the furnace.
4. `cement` — mix lime cement at the kiln.
5. `paper` — press handmade paper at the workbench.
6. `ink` — prepare survey ink in the laboratory.
7. `glass_lens` — grind optical glass in the laboratory.
8. `ceramic_tile` — fire ceramic tiles at the kiln.
9. `machine_parts` — forge precision machine parts.
10. `insulated_cable` — insulate cable at the workbench.
11. `gearbox` — assemble a gearbox at the forge.
12. `solar_cell` — fabricate a solar cell in the laboratory.
13. `survey_chart` — draw a chart at the research table.
14. `water_filter` — build a filter at the workbench.
15. `steam_valve` — machine a steam valve at the forge.
16. `rail_component` — forge rail components.
17. `medicine_kit` — pack a field medicine kit in the laboratory.
18. `preserved_ration` — prepare trail rations at the campfire.
19. `biofertilizer` — culture biofertilizer in the laboratory.
20. `signal_flare` — assemble signal flares at the workbench.

All recipes declare registered ingredients, outputs, stations, craft durations and research gates.

## 3. New research technologies (20)

1. `fortification` — unlocks cement and defensive ramparts/gates.
2. `bridge_engineering` — unlocks the river crossing blueprint.
3. `food_logistics` — unlocks the community granary.
4. `commerce` — unlocks the market hall.
5. `horticulture` — unlocks biofertilizer and greenhouse construction.
6. `food_science` — unlocks trail rations and the smokehouse.
7. `papermaking` — unlocks paper, ink and archive library construction.
8. `optics` — unlocks optical glass lens production.
9. `cartography` — unlocks survey charts and the observatory.
10. `water_sanitation` — unlocks water filter production.
11. `public_health` — unlocks medicine kits and the field hospital.
12. `advanced_metallurgy` — unlocks steel and ceramic production.
13. `electrical_grid` — electrical-era milestone technology that opens the Industrial transition and unlocks the generator shed.
14. `power_storage` — unlocks battery cells.
15. `electric_distribution` — unlocks insulated cables and power pylons.
16. `electric_lighting` — unlocks signal flares and street lamps.
17. `hydropower` — unlocks the watermill.
18. `mechanical_drive` — unlocks gearboxes, steam valves, windmills and clocktowers.
19. `solar_energy` — unlocks solar cells and the solar array.
20. `industrial_age` — milestone technology opening industrial production and major civic structures.

Each technology has a research cost/duration and prerequisites; the existing tech-tree integrity test validates unlock targets and prerequisite references.

## 4. New buildable structures (20)

1. `stone_wall` — defensive stone rampart.
2. `fortified_gate` — gated settlement entrance.
3. `bridge_crossing` — timber-and-stone river crossing.
4. `granary` — expanded food and material storage.
5. `market_hall` — civic market and storage building.
6. `greenhouse` — glasshouse with irrigation support and housing.
7. `smokehouse` — food preservation and storage building.
8. `field_hospital` — health-focused civic building with housing/storage.
9. `watermill` — hydropower-era river structure.
10. `windmill` — mechanical-era structure.
11. `generator_shed` — electrical-era generator infrastructure.
12. `power_pylon` — power distribution infrastructure.
13. `street_lamp` — civic lighting structure.
14. `observatory` — survey/optics research structure.
15. `clocktower` — precision mechanical civic structure.
16. `rail_depot` — industrial transport facility.
17. `machine_workshop` — precision manufacturing facility.
18. `solar_array` — solar research and energy infrastructure.
19. `civic_monument` — industrial-era public landmark.
20. `archive_library` — paper and ink preservation building.

Each blueprint has a registered cost, footprint, build work, durability, technology gate and settlement contribution. In-world procedural visuals are added for existing and new blueprint IDs; visuals are stylized low-poly primitives, not externally sourced assets.

## 5. New authored quests (20)

1. `frontier_archive` — create paper and ink for durable records.
2. `frontier_cement` — prepare cement for defensive construction.
3. `frontier_bridge` — collect materials for a river crossing.
4. `frontier_food` — prepare durable expedition rations.
5. `frontier_greenhouse` — develop biofertilizer.
6. `frontier_water` — prepare a charcoal water filter.
7. `frontier_medicine` — assemble a field medicine kit.
8. `frontier_optics` — produce precision glass lenses.
9. `frontier_survey` — prepare survey charts.
10. `frontier_ceramics` — produce ceramic tiles.
11. `frontier_steel` — refine steel ingots.
12. `frontier_wire` — prepare copper wire.
13. `frontier_battery` — assemble battery cells.
14. `frontier_cable` — prepare insulated cables.
15. `frontier_solar` — fabricate solar cells.
16. `frontier_machine` — prepare precision machine parts.
17. `frontier_gearbox` — assemble a gearbox.
18. `frontier_rail` — prepare rail components.
19. `frontier_signal` — prepare emergency signal flares.
20. `frontier_steam` — prepare steam valves.

These are real quest definitions with objectives, era gates, completion rewards and chronicle effects. They are available through the existing journal/quest engine when their requirements are met.

## Additional gameplay systems and content

- **20 seeded frontier encounters:** supply salvage, forager signal, river salvage, migrating herd, medicinal bloom, cave-in, storm debris, wandering smith, seedbank, old signal tower, meteor fragment, wildfire edge, trade caravan, ruin archive, aurora radiance, deep cave echo, harvest festival, storm beacon, precision cache and skybridge blueprint. Events consume a daily/seeded schedule, grant registered supplies and/or knowledge, may affect player vitals, and write to the story chronicle. The event journal is saved.
- **Five new settlement tiers:** Borough (6), City (7), Industrial City (8), Metropolis (9), Auren Commonwealth (10). Existing progression is kept; level requirements are structure/population/storage based and do not advance until satisfied.
- **Voxel building:** grid-snapped timber, stone, fired-brick, glass and iron blocks. Placement consumes real inventory items; removal refunds the material; up to 600 blocks are serialized in the save.
- **Procedural world actors:** nearby villagers and animals receive primitive 3D meshes and interpolated locomotion animation. Simulation state remains authoritative. This is intentionally an initial low-poly renderer, not full skeletal animation or advanced navigation.
- **Structure visuals:** constructed blueprints receive procedural in-world models; construction sites appear as unfinished/translucent forms.
- **More deliberate movement:** sprint drains stamina and exhaustion blocks sprint; Ctrl crouch reduces movement speed.
- **Control panels:** inventory, craft queue, research, settlement structures, block build, journal/chronicle, discovered-site travel, villager job assignment, frontier events and civilization/ecosystem overview. The on-screen MENU control opens this panel on touch devices.
- **Integration:** new modules are registered in the central module composition and use the existing inventory, research, crafting, construction, quest, save and player service interfaces.

## Verification scope

`tests/expansion/frontier.test.ts` adds checks for the 100 content records, 20 event definitions and their rewards, ten sequential settlement levels, recipe item references and technology/blueprint prerequisites. Existing gameplay integrity tests also verify all recipes/blueprints/tech unlock references and item sources.

The source-only workspace currently lacks installed `three`, `vitest`, Vite and Node type packages because package-registry requests failed in this execution environment. Syntax parsing and data-link checks can be performed here, but the full `npm run verify` suite must run in GitHub Actions or on the Windows laptop with a successful `npm ci`. Browser/mobile performance and end-to-end playtesting remain outstanding.
