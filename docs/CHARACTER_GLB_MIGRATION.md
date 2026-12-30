# Migrating to realistic, rigged GLB humanoids (requirements)

Nothing in this repository loads GLB/GLTF files. This lists what a later stage needs. Realism is decided mostly by the assets, not by code.

## 1. Assets (legal and content)
- Rigged humanoid base meshes (at least adult male and female, plus build variants), swappable hair, clothing and headwear, and eyes, with PBR textures. Licence must allow commercial use and redistribution; verify per pack and per file (a site-wide licence cannot be assumed). Record each asset in `ASSET_LICENSES.md`: name, source, licence, attribution, modifications, restrictions.
- Face morph targets (blink, brow raise/lower, brow inner up/down, mouth open, smile/frown, cheek raise, eye look) or eye bones.
- Optionally authored locomotion clips (idle, walk, run, sprint, jump, land, crouch, swim, climb) and action clips. The current `AnimationController` can keep driving bones procedurally, so clips are optional.
- No ripped or commercial game characters; no paid or unclear-licence assets.

## 2. Loader and delivery
- `GLTFLoader` with Meshopt (and Draco if used) and KTX2 decoders served from `public/`, included in the service-worker precache so offline solo play still works.
- Lazy loading, a cache keyed by asset URL, `SkeletonUtils.clone` for instances sharing geometry and textures, a hard timeout and automatic fallback to the procedural avatar when a download or decode fails.
- Budgets to agree before authoring: texture sizes (for example 1k body and 512 hair/clothing on mobile), triangles per LOD (for example about 15k / 5k / 1.5k), at most one skin material, one cloth material and one hair material per character, and a cap on simultaneously animated skinned characters.

## 3. Code seam (already prepared)
Implement `GlbCharacterBody` exposing the members the game already uses on `PlayerAvatar`: `group`, `anim`, `face`, `applyPose`, `applyFace`, `step`, `animate`, `setAppearance` (both overloads), `applyPreset`, `setHairStyle`, `setAccessory`, `setFacePreset`, `setOutfitColor`, `setHeld`, `setCarrying`, `petrify`, `setStoneOpacity`, `setLod`, `updateLod`, `isCulled`, `lod`, `setMaterialDetail`, `activeExpression`, `setExpression`, `setFaceProfile`, `dispose`. Add one factory used by `PlayerModule`, `RemotePlayerAvatar`, `CharacterVisuals`, `CreatureVisualModule` and `CharacterPreview`, with the procedural `PlayerAvatar` as automatic fallback.

## 4. Mapping work
- **Rig:** a bone table from the `Pose` channels (pivot, spine, head, shoulders, elbows, hips, knees) to the asset's bones, including rest-pose offsets and left/right conventions. Foot IK or authored clips are needed to remove the remaining foot sliding.
- **Face:** `FacePose` keys (`lidL/R`, `browRaiseL/R`, `browAngleL/R`, `smile`, `mouthOpen`, `cheek`, `lookX/Y`) to morph targets or eye bones. `FaceController`, expressions, blinking and the network field need no change.
- **Appearance:** keep the saved palette indices and flags as the format (so saves stay valid) and map them to skin tint, hair and eye colour, mesh variants and morph presets; map the five named presets to specific asset combinations; map `face` and `brows` to morph presets.
- **Petrification:** replace the stone material override with a shader or material swap that works for skinned meshes and textures.
- **Held items:** attach to a hand bone socket instead of the current group offset.
- **LOD:** three authored or simplified meshes per body; `selectCharacterLod` thresholds and the quality tiers can be reused as they are.
- **Materials:** the `lite`, `standard` and `full` tiers become texture-resolution and shader-feature switches (normal map, sheen) rather than procedural bump.

## 5. Verification required
Visual review in a real browser on a gaming laptop and a physical Android phone (lobby preview, first and third person, villagers, multiplayer), GPU frame time and memory per tier, load time and offline behaviour, and the repository's own `npm test`, `npm run lint`, `npm run typecheck`, `npm run build` plus a loader-failure test that proves the fallback works.
