# EMBERWAKE — Research and Upgrade Notes (v0.3.0)

**Research context:** December 11, 2026. The separate Deep Research report itself was not available as a file in this workspace. This document therefore distinguishes the user's pasted report findings from direct code inspection and external technical references.

## Source-derived priorities

The findings supplied by the user identify incomplete live integration between survival/gameplay and civilization: weather was not reaching farming, the settlement stockpile adapter reused the player's inventory, and several systems needed more complete UI/save/event connections. Direct inspection of the v0.2.0 source confirmed two of those concrete integration defects:

- `FoundationGameplayModule` returned `false` from `EnvironmentPort.isRainingAt`, although `FarmingSystem` already contains a rain-driven moisture update and `VitalsSystem` reads ambient temperature/rain exposure.
- `FoundationCivilizationModule` implemented `StockpilePort` by reading and writing the player's `GameplayApi.inventory`, so village production and player-carried goods were not distinct stores.

The existing project already has a shared `WorldClock`, region/biome queries, `WorldEventSystem`, a persistent save manager, and gameplay/civilization module adapters. The upgrade connects to those systems rather than replacing them. The standalone Deep Research report itself was not available as a file in this workspace; the priority list comes from the findings summary pasted into the conversation.

## External technical references and design decisions

1. **Browser persistence and portability.** IndexedDB is the browser API already used by EMBERWAKE for structured local saves. Browser storage is generally best-effort unless persistent storage is granted, so the game now requests `navigator.storage.persist()` after an explicit New Game/Continue action and offers manual JSON world export/import. Persistence can still be denied by the browser; external backups remain important. References: [MDN IndexedDB API](https://developer.mozilla.org/en-US/docs/Web/API/IndexedDB_API), [MDN `StorageManager.persist()`](https://developer.mozilla.org/en-US/docs/Web/API/StorageManager/persist).
2. **Water and climate coupling.** The water cycle connects atmospheric water, oceans, lakes, land and vegetation. The in-game model is intentionally a deterministic gameplay abstraction, not a scientific weather forecast; it makes rainfall, humidity, local water proximity and evapotranspiration influence farming. Reference: [NOAA — The Water Cycle](https://www.noaa.gov/education/resource-collections/freshwater/water-cycle).
3. **Browser rendering.** EMBERWAKE currently uses Three.js `WebGLRenderer`. The Three.js documentation describes its WebGL 2 rendering path and exposes renderer capabilities/statistics; future quality tiers should continue to be adaptive rather than assuming every device has the same GPU. References: [Three.js WebGLRenderer](https://threejs.org/docs/#api/en/renderers/WebGLRenderer), [Three.js WebGL capabilities](https://threejs.org/docs/#api/en/renderers/WebGLRenderer).
4. **Large repeated scenery.** Three.js `InstancedMesh` is designed to render many objects sharing geometry/material with fewer draw calls. It is a relevant future optimization for forests, rocks and repeated settlement props, but was not introduced in this upgrade because it requires a separate renderer conversion and measured profiling. Reference: [Three.js InstancedMesh](https://threejs.org/docs/#api/en/objects/InstancedMesh).
5. **Target hardware.** NVIDIA RTX 3050 Laptop GPU configurations vary; a product name alone is not enough to guarantee a fixed frame rate or graphics memory configuration. This release therefore makes no FPS promise and keeps quality/performance claims subject to actual device profiling. Reference: [NVIDIA GeForce RTX 30 Series Laptop GPUs](https://www.nvidia.com/en-us/geforce/laptops/30-series/).

## Implemented architecture changes

### Deterministic climate simulation

- Added `ClimateSystem` with seeded, region- and biome-dependent weather windows (six simulated hours per window).
- Added five weather states: clear, cloudy, rain, storm and fog; daily/seasonal temperature, humidity, cloud cover, wind, rainfall and forecast snapshots are calculated deterministically from world seed, day and regional location.
- Added a four-period local forecast and soil-moisture-loss multiplier using temperature, wind, humidity, rainfall and nearby surface water.
- Added `ClimateModule` and `ClimateServiceToken` to the module composition. Gameplay now obtains temperature and rain from the same climate service, and combines climate moisture loss with the existing irrigation multiplier.
- Added low-cost screen weather overlays for rain, storm, fog and cloud cover.
- Severe storms are forwarded into the existing civilization `WorldEventSystem`, reusing its villager work/rest and trade-hazard effects, event history and quest event path.
- Added the Climate control panel (`H`) and a climate/temperature/weather line to the HUD.

### Independent settlement stockpile

- Added `SettlementStockpile`, a saveable, sorted, data-driven ledger separate from the player's 30-slot inventory.
- Added aggregate good aliases for food, fibre, herbs, meat and fish while retaining concrete item entries for display and transfer.
- Villager resource gathering now uses a temporary worker inventory and deposits bonus drops into settlement stock rather than silently changing the player's inventory.
- Villager farming harvests use a temporary worker inventory; crop output is routed through the villager carry/delivery flow and secondary yields go to settlement storage.
- Added `settlement-stockpile` save section and the Stockpile panel (`K`) for transferring non-tool items between the player backpack and community store. Tools are not deposited because the current storage ledger does not preserve per-tool durability.

### Save protection and portability

- Hardened save-envelope validation against malformed sections, invalid versions, unsafe timestamps and unreasonable section counts.
- Added `ISaveService.exportSave()` and `importSave()` with JSON validation and a 50 MB import limit.
- Added pause-menu world export and main-menu world import. Imported saves are stored in the default slot and are loaded through Continue, not applied silently to an active world.
- The game requests persistent browser storage after a user starts or continues a world. A denied request does not break saves; it displays a reminder to export backups.

## Scale without inflated counts

This upgrade does not claim 100,000 manually-authored categories or 100,000,000 implemented features. It adds composable deterministic climate rules, a shared service contract, aggregate stockpile aliases, and save/import/export paths. Future content can grow through validated data registries and procedural rule combinations, but a theoretical combination count is not reported as a count of finished playable features.
