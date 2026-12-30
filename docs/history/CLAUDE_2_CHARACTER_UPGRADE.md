# Claude Team 2 — procedural character upgrade

Scope: the existing procedural human characters, their materials, level of detail, face, animation transitions and the five named looks. Nothing here adds GLB/GLTF support; the characters are still stylised procedural geometry, **not** photorealistic and **not** scanned or authored human meshes.

## What changed

| Area | Change | Files |
|---|---|---|
| Shared resources | Every primitive geometry, the static materials (leather, boots, metal, wood, eye white, pupil, etc.) and the two bump textures are created once and reference-counted. N characters now hold roughly one set of geometries instead of N. Disposed exactly once when the last holder releases them. | `sharedCache.ts`, `geometrySpec.ts`, `materials.ts`, `PlayerAvatar.ts` |
| Skin and cloth materials | Skin and fabric use `MeshPhysicalMaterial` with sheen and a tiny procedural micro-bump (pores / weave). Skipped when the character quality tier is `low`. Per-character colour materials (skin, hair, outfit, iris, lips) stay per avatar. | `PlayerAvatar.ts`, `proceduralTextures.ts` |
| Proportions | Head group scaled to 0.84 (head about 1/5.5 of body height instead of about 1/4.4), pelvis mass joining torso and legs, jacket hem, elbow and knee folds, thumbs and fingers, ears, nose bridge and nostril wings, cheeks, eye sockets, lips. | `PlayerAvatar.ts` |
| Eyes and face | Eye white, iris, pupil and a catchlight; upper eyelids; brows; lips, mouth cavity and mouth corners; cheeks that rise with a smile. | `PlayerAvatar.ts` |
| Expression, blink, gaze, speech | Nine expressions with intensity and hold time, automatic expression from the current action (gather = focused, reaction = pain, death = eyes closed, celebrate = happy), natural blinking (seeded, double blinks, none while asleep or submerged), idle gaze and `lookAt`, and amplitude-based lip-sync from text. All smoothed. | `face.ts`, `PlayerAvatar.ts` |
| Three-level LOD | LOD 0 full; LOD 1 drops fine parts and re-tessellates; LOD 2 body masses only, small parts stop casting shadows, animation sampled at 15 Hz (30 Hz at LOD 1), face update skipped. Selection by distance with hysteresis and a cull flag. | `lod.ts`, `PlayerAvatar.ts` |
| LOD wiring | Remote multiplayer avatars and petrified statues now select LOD from camera / player distance. The local player stays at LOD 0. | `RemotePlayerAvatar.ts`, `MultiplayerModule.ts`, `CharacterVisuals.ts` |
| Animation transitions | Landing squash is eased in instead of jumping; cadence uses a smoothed speed; gait cadence is partly stride-matched to ground speed (capped); gait phase settles when standing so every start leads with the same foot; optional `turnRate` adds a banking lean. On a scripted scenario the worst single-frame pose jump fell from 0.73 rad to 0.35 rad and the landing hip drop from 0.147 to 0.046 units. | `animation.ts`, `PlayerModule.ts` |
| Breathing, hair follow-through | Subtle chest breathing; long hair, ponytail and bun lag behind movement. | `PlayerAvatar.ts` |
| New appearance options | Hair: `bun`, `spiky`, `curly`. Headwear: `hood`. New fields `face` (classic, round, angular, broad, narrow) and `brows` (straight, arched, heavy, soft). All shown in the Appearance panel together with a "Look preset" row (presets never change the player's name). | `appearance.ts`, `CharacterPanel.ts` |
| Named characters | Original, mutually distinct looks and face personalities for Kairo, Mira, Doran, Sena, Taven. Petrified people named after them use their authored look. | `presets.ts`, `CharacterVisuals.ts` |

## Save compatibility (version 1)

* `CharacterAppearance` only gained two fields, `face` and `brows`. Version-1 data without them loads with `classic` / `straight`; unknown values are replaced by defaults. No key was renamed or removed, and the storage keys are unchanged.
* Existing seeded survivors keep exactly the look they had: seeded generation still draws only from the original hair and headwear lists, and the new fields are drawn last. This is tested against outputs captured from the unmodified code.

## Interfaces other teams can use

```ts
// PlayerAvatar (src/player/PlayerAvatar.ts)
new PlayerAvatar({ privateMaterials?: boolean })  // true for any avatar whose material colours are tinted at runtime
avatar.setLod(0|1|2); avatar.updateLod(distance) -> { lod, culled }; avatar.lod; avatar.isCulled
avatar.triangleEstimate; avatar.meshCount          // diagnostics for graphics panels
avatar.setExpression(name, intensity?, holdSeconds?)  // 'neutral'|'happy'|'sad'|'angry'|'surprised'|'focused'|'tired'|'pain'|'asleep'
avatar.face.speak(text) / stopSpeaking() / lookAt(x, y, seconds) / triggerBlink()
avatar.applyPreset('kairo'|'mira'|'doran'|'sena'|'taven')
// AnimInput gained optional turnRate (rad/s, positive = turning right)
// src/character/lod.ts: setCharacterQuality('low'|'medium'|'high'), getCharacterQuality()
```

* **Team 6 (graphics settings):** character quality now follows the engine graphics tier automatically (see `CLAUDE_2_FINAL_REPORT.md`).
* **Team 5 (NPCs / dialogue):** villagers are now drawn with the character system (see `CLAUDE_2_FINAL_REPORT.md`); use `avatar.face.speak(line)` while a dialogue line is shown.
* **Team 7 (multiplayer):** see `TEAM7_CHARACTER_HANDOFF.md`.
* **Team 1 (world / render):** the local player avatar owns private materials, because the arena stone effect mutates them. Do not mutate shared character materials.

## Testing status

See the final report in the chat for exact commands and results. Summary of the limits:

* `npm ci` was impossible (no network), so **the repository's own `vitest`, `eslint`, `tsc -p tsconfig.json` and `vite build` were NOT run.**
* New and existing character/animation/appearance/avatar tests were executed with a small offline harness (Node 22 type stripping, a minimal vitest-compatible runner and a **stub of three.js**, kept outside the project). They validate logic, resource accounting and scene-graph behaviour, not rendering.
* A separate `tsc` 6.0.3 run type-checked the pure modules and the avatar code against a hand-written minimal `three` typing. This does not verify use of the real three.js API.
* No browser, GPU, mobile or visual verification was performed.

## Known limitations

* Stylised procedural geometry; no skinned meshes, no scanned or photographic skin, no hair strands, no cloth simulation.
* Face is eyelids, brows, lips, eyes and cheeks only; no tongue, teeth, lower lids or wrinkles. Lip-sync is amplitude-driven from text, not phoneme-accurate.
* Foot sliding is reduced, not eliminated: the game's movement speeds are high for the leg length, so cadence is capped to avoid flailing.
* The new `MeshPhysicalMaterial` skin and cloth cost more per pixel than the old standard material. Not measured on real devices; `low` quality skips the bump textures but keeps the physical material.
* `CharacterPanel`, `CharacterVisuals`, `RemotePlayerAvatar`, `MultiplayerModule` and `PlayerModule` edits are small and were not compiled or run in this environment.

## What is still required for genuinely realistic, rigged GLB humanoids (summary; full list in `CHARACTER_GLB_MIGRATION.md`)

1. **Assets.** Choose rigged humanoid GLBs whose licence allows redistribution (verify per pack, for example CC0 packs from Kenney or Quaternius' licence terms; avoid anything with unclear terms) and record each in `ASSET_LICENCE_REGISTER.md`. Needed: base body (male, female, plus build variants), swappable hair, clothing and headwear meshes or tint masks, face morph targets (blink, brows, jaw open, smile) and ideally authored locomotion clips. Realism is mostly decided by the asset and its textures.
2. **Loader plumbing.** Add `GLTFLoader` with Meshopt/Draco and KTX2 decoders served from `public/` and precached by the service worker so offline solo play still works. Load lazily and cache by asset URL; clone skinned instances with `SkeletonUtils.clone` and share geometry and textures.
3. **Rig mapping.** Write a bone table from the `Pose` channels (pivot/hips, spine, head, shoulders, elbows, hips, knees) to the asset's bone names. This lets the existing `AnimationController` keep driving locomotion, actions and transitions; or play authored clips with an `AnimationMixer` and keep the controller only for state and weights.
4. **Face.** Map `FacePose` keys to the asset's morph targets (`lidL/lidR` to blink, `browRaise/browAngle` to brow shapes, `smile`, `mouthOpen`, `cheek`, `lookX/lookY` to eye bones or morphs). `FaceController` needs no change.
5. **Same seam.** Implement a `GlbCharacterBody` exposing the same members the rest of the game already uses on `PlayerAvatar` (`group`, `applyPose`, `applyFace`, `setAppearance`, `setLod`, `updateLod`, `setHeld`, `setCarrying`, `petrify`, `setStoneOpacity`, `dispose`) and switch the constructor sites (`PlayerModule`, `RemotePlayerAvatar`, `CharacterVisuals`, `CharacterPreview`) to a factory with the procedural avatar as the automatic fallback when an asset fails to load.
6. **Appearance mapping.** Keep palette indices as the saved format (so saves stay valid) and map them to skin tint, hair/eye colour and mesh variants; map `face`/`brows` to morph presets and the five named looks to specific asset combinations.
7. **LOD and budgets.** Author or generate three meshes per body (for example about 15k / 5k / 1.5k triangles), merge materials per character (one skin, one cloth, one hair), cap simultaneously animated skinned characters, and stagger NPC animation updates by distance as `PlayerAvatar` already does.
8. **Verification.** Real-browser visual checks on a gaming laptop and a physical Android phone, GPU frame-time and memory measurements, and the repository's own `vitest`, `eslint`, `tsc` and `vite build`.
