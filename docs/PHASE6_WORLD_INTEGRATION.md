# EMBERWAKE v0.6.7 — Phase 6 World Integration

## Checkpoint and preservation

Built incrementally on `EMBERWAKE-v0.6.6-PHASE5-EXPEDITION-CREATURE-FRONTIER.zip`. Phase 1–5 modules, the Phase 4 `exploration` save section (version 1), and the Phase 5 `phase5-adventure` save section (version 1) are retained. Phase 6 adds a separate `phase6-world` save section (version 1); it stores the skiff position and heading only. An in-progress grapple is intentionally cancelled on reload.

## Delivered

### World-space island terrain

- The 18 deterministic Phase 4 island records are projected into the existing world coordinates. Patch radii adapt to nearest-island spacing to prevent overlap. New-world seeds regenerate the island map, while Continue rebuilds from the restored Phase 4 save section.
- Each island receives a seeded height patch with a raised centre and a sloped shoreline, with shallow water moats and a deterministic network of sea lanes. The lanes connect the generated islands even where the original terrain sampler would otherwise place land, while preserving most surrounding continent terrain.
- `TerrainSampler.heightAt`, `sample` and `slopeAt` use the same island and sea-lane overlay, so streamed chunk meshes, player collision, camera terrain avoidance and boat water checks share one surface.
- Low-poly island meshes and four glowing grapple anchors per island are created only while the player is within the configured streaming radius, then disposed when the island leaves the render range.
- Island terrain geometry samples the same height query used by collision.

### Physical skiff

- Adds an original low-poly sail skiff, positioned near the starting shore.
- Press **E** near the skiff to board; use the existing movement controls to steer and **Shift** for a short speed boost; press **E** again near land to disembark.
- Water/land checks stop the boat from travelling onto terrain. Shore landing searches for a nearby walkable point.
- Installed expedition sail and rudder components improve top speed and turning response. Boat position and heading persist in the separate Phase 6 save section.

### Vertical grapple traversal

- F targets the nearest glowing island anchor within range.
- The player follows a bounded, eased aerial traversal arc; a visible rope connects the player to the anchor while travelling.
- The Phase 5 horizontal creature tether remains available on **Q**; Phase 6 owns **F**. Mobile touch controls now expose **HOOK** and **HIT** buttons.

## Verification status

The source includes focused Vitest tests for island terrain/collision overlays, chunk feature regeneration, non-overlapping archipelago layout, skiff steering and grapple traversal. A source-level integrity scan and full npm checks are recorded separately in the `docs/PHASE6_IMPLEMENTATION_REPORT.md`. No real browser, GPU, or Android touch-device playtest is claimed unless explicitly listed as passed there.

## Known limitations

- Island terrain is a deterministic overlay on the existing terrain sampler, not a full independent biome terrain generator with foliage, cliffs, caves or underwater seabeds.
- Island visual streaming is per-island distance lifecycle rather than a new independent island chunk grid.
- The skiff is a local single-player vehicle; it does not replace or rewrite the Phase 4 voyage simulation. Its sail/rudder upgrades read the existing expedition ship-part state.
- Boat controls reuse the existing movement joystick/keys. Dedicated mobile helm buttons, wake effects, sail animation, docking ports and ship damage visuals are not included.
- Grapple travel is an eased traversal arc with a rendered tether, not a full rope/constraint simulation, swing physics or arbitrary grapple-point placement.
- Full siege waves, enemy pathfinding and structure damage remain future work.
- Full project build, browser and device verification are not claimed unless the verification report says they passed.
