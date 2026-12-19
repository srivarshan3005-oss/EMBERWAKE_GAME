# Team 1 — Foundation, Core Engine and Open World: interfaces and integration

Baseline: `EMBERWAKE_GITHUB_FULL.zip`, git `88418d2da1000a74eee2ad361c4763a8204c2d2f`, package version 0.8.0
(baseline: integrity, typecheck, lint, 80 test files / 781 tests, build all passing).

Everything below is **additive**. No public API, event, token, save section or constant was removed or renamed.
World generation (`TerrainSampler` heights/regions/biomes, `FeatureGenerator`, feature ids, `WORLD_SIZE`, seeds) is
unchanged, so **existing saves load exactly as before** (the `world` save section is untouched).

## New and changed shared APIs

### `Tokens.Navigation` — `INavigationService` (`src/shared/contracts/navigation.ts`)
For NPCs, companions, wildlife, AI. Do not write your own terrain probing.
```ts
const nav = ctx.services.get(Tokens.Navigation);
nav.isWalkable(x, z);
nav.nearestWalkable(x, z, radius = 12);                 // Vec3 | null
const r = nav.findPath(from, to, { maxNodes: 3000 });   // { found, partial, path: Vec3[], length, expanded }
nav.lineOfSight(a, b);                                   // straight walk possible?
nav.raycastTerrain(origin, direction, maxDistance);      // { hit, point, distance }
```
* Rules: water deeper than `wadeDepth` (0.8) blocks; slope/step limits match the player motor; solid features
  (trees, rocks, ore, pillars, cacti) of **loaded chunks** block; building/cave walls block because their height jump
  exceeds the climb rule. Paths are ground-snapped and smoothed.
* **Cost:** about 0.15 ms per expanded cell; a 150-unit path measured ~180 ms in Node. Plan at most a few paths per
  second per system, pass `maxNodes`, and follow the returned path rather than re-planning every frame.
* `partial: true` means the node budget ran out or the goal is unreachable; `path` leads to the closest reachable cell.
* Features far from the player are not loaded, so long paths ignore trees there; re-plan as the player's area streams in.

### `Tokens.Caves` — `ICaveService` (`src/shared/contracts/caves.ts`)
8 deterministic caves per seed (Ironback 3; one each in the other six regions). Never saved. Each is a rock chamber
with one doorway and an inner chamber, built on the existing `StructureLayer` (shell + flattening pad), so collision,
navigation and vegetation clearing need no special cases.
```ts
caves.sites; caves.siteAt(x, z); caves.nearest(x, z, 400); caves.darknessAt(x, z) // 0 outside .. 1 deep inside
```
Events: `world:caveEntered {id,name,region}`, `world:caveExited {id}`, `world:cavesChanged {count}` (island terrain can
remove a cave; renderers rebuild from `ICaveService.sites`).
Suggested use: Team 3/4 resource nodes inside caves (use `site.entrance`, `site.bounds`, `site.floorY`); Team 5
mission triggers on `world:caveEntered`; Team 6 ambience/music on `world:caveEntered/Exited`.

### Streaming statistics — `WorldStreamingToken.getStats()` (`src/world/WorldModule.ts`)
`{ builtChunks, pendingChunks, failedChunks, lodCounts[3], terrainTriangles, featureInstances, decorationInstances,
estimatedGpuBytes, lodRebuilds, retries, loadedChunks, viewRadiusChunks, caveCount, atmosphere }`.
Safe to poll about once per second for the diagnostics panel (Team 6). `estimatedGpuBytes` is an estimate of chunk
geometry + instance buffers, not a driver measurement.

### New events (`src/shared/events.ts`)
`world:chunkFailed {cx,cz,error}`, `world:caveEntered`, `world:caveExited`, `world:cavesChanged`.

### Graphics-tier hook for Team 6
`WorldModule` reads `Tokens.Graphics.tier` every frame; unknown/new tier names fall back to the high preset.
`chunkDetailFor(tier)` (`src/world/ChunkRenderer.ts`) maps a tier to `{lod1At, lod2At, featureRadius,
decorationRadius, decorationDensity}`. Team 6 may extend the mapping for Ultra/Cinematic/Custom by editing only
`chunkDetailFor` (additive). View distance remains `IGraphicsService.profile.viewDistanceChunks`.

### Rendering internals other teams may rely on
* `buildChunkGeometry(sampler, cx, cz, lod = 0)` — LOD 0 is byte-identical to before; LOD 1/2 add edge skirts.
* `SkyLighting.setAtmosphere(state)`, `.setIndoor(0..1)`, `.moonLight` — region air and cave darkness.
* `featureCollisionRadius(kind, scale)` (`src/world/FeatureCollision.ts`) — pure; `FeatureRenderer.collisionRadius` delegates to it.
* `TerrainSampler.touchesIslandOverlay(x, z)` — true where island patches/sea lanes override terrain and structures.

## What changed in the world (player-visible)
* **Terrain LOD** (3 levels, hysteresis, skirts) — ~56% fewer terrain triangles on High in the spawn view (measured in
  Chromium: 102,592 vs 231,424 at full detail for the same 113 chunks); 4–16x fewer sampler calls per distant chunk.
* **Region decorations** — ferns, flowers, mushrooms, lilies, shells, driftwood, scree, crystals, rubble, bone arches,
  distinct per region; instanced, wind-swayed where soft, never saved, no collision, density scaled by tier.
* **Region atmosphere** — each region has its own fog distance, air tint and sun strength, blended by the terrain's
  region weights and smoothed over time (Mistveil is thick and grey-green, the Coast is clear and blue, etc.).
* **Lighting** — shadow-map texel snapping (no shadow crawl), cool moonlight at night, seeded stars/clouds, no
  per-frame allocations in the sky update.
* **Shoreline** — foam band and wet sand colouring on beaches, shallows and riverbanks.
* **Caves** — see above; dark interior with a warm glow that follows the player.
* **Error recovery** — a chunk that fails to build is retried 3 times with back-off, then reported via
  `world:chunkFailed`; the world stays walkable (collision is data-driven).
* **Bug fixes** — water bump texture was created twice (leaked one) and scrolled at double speed;
  `ChunkRenderer.root` was never removed from the scene on dispose; sky update allocated colours every frame.

## Files Team 1 owns — other teams must not overwrite
`src/world/**` (all files incl. the new ones listed below), `src/shared/contracts/navigation.ts`,
`src/shared/contracts/caves.ts`, `src/shared/tokens.ts` and `src/shared/events.ts` (additive edits only),
`tests/world/**`, `docs/TEAM1_FOUNDATION_INTERFACES.md`.
New: `CaveRenderer.ts CaveSites.ts DecorationRenderer.ts Decorations.ts FeatureCollision.ts Navigation.ts RegionAtmosphere.ts`.
Modified: `ChunkRenderer.ts FeatureRenderer.ts SkyLighting.ts TerrainMesher.ts TerrainSampler.ts WorldModule.ts WorldService.ts`.

## Integration instructions
1. Apply the Team 1 change set onto the common baseline as a reviewed git branch (`git apply TEAM1.patch` or copy the
   files listed above); do not overwrite `src/shared/tokens.ts` / `events.ts` wholesale — merge the added lines
   (`Navigation`, `Caves` tokens; four events).
2. `npm ci && npm run verify` (integrity, typecheck, lint, tests, build).
3. If another team also edited `WorldModule.ts`/`SkyLighting.ts`/`ChunkRenderer.ts`, merge by hand: the additions are
   `chunkDetailFor` wiring, `updateAtmosphere`, `updateCaves`, `streamStats`, cave renderer, nav/cave token registration.
4. `BattleEnvironmentModule` (rain, lightning, fog scaling, wind) was intentionally **not** changed; it composes with
   the region fog scale because it multiplies `fog.near/far` after `SkyLighting.update` each frame.

## Known limitations (honest status)
* Terrain meshing still runs on the main thread (time-budgeted, 2–4 ms per frame). A worker would help phones
  further; not implemented.
* No hardware occlusion culling; frustum culling (automatic per mesh/instance bounds) + distance culling only.
* Caves are rock-walled chambers on a flattened pad, not carved tunnels: the terrain is a heightfield, so true
  overhangs are impossible without changing world generation (which would break saves). The roof is visual-only.
* Cave camera behaviour in third person is not specially handled (the roof can be seen from below); not tuned.
* Region fog tint is verified in unit tests and in Chromium for errors, but visual tuning (colours) is by eye only.
* Water remains one large animated plane; no depth-based refraction/foam on rivers beyond the vertex shoreline colouring.
* Performance numbers come from software WebGL (SwiftShader) in CI-like conditions (4–8 fps) and are **not**
  representative of a real GPU; triangle/chunk/GPU-byte statistics are exact, frame rates are not. No physical
  Android device or gaming-laptop GPU was available to Team 1.
* Wildlife, NPCs and other teams' modules were not modified; they are not yet using `Tokens.Navigation`.
