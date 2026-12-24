# EMBERWAKE status (single source of truth; older report files are pending consolidation)

Baseline (software-rendered sandbox): tsc + eslint clean; Vitest 131 files / 1300 tests; build OK; server tests 24/24 (earlier run); gameplay E2E g1 19/19, g5 8/8, g6 3/3 (g2-g4 96 total earlier).

- [x] R1 voice: remote mic state persisted + heartbeat + analyser retry (unit-tested). t7 27/27 five runs in a row (136-173 s each) after fixing two test races (host mic wait; movement check waits for movement).
- [x] R1 tool-gated prompt: "Chop Broadleaf Tree (needs axe)" (unit-tested)
- [~] R1 co-op t6 (four players): cannot finish in sandbox; owner to run on a PC
- [~] R2 characters: GLB pipeline + `GlbCharacterBody` + CC0 KayKit mannequin/clips work (opt-in `?body=glb`, fallback tested). The free body is a stylised chibi toy with no face, NOT realistic; procedural body remains default. Owner decision needed (see docs/screenshots).
- [x] R2 (direction a): procedural body improved: fingers+thumb, smoother limbs, deltoids, calves, braid + mohawk hair; GLB stays opt-in (?body=glb). Remaining flaws: bulky pack/shoulder pads, chunky boots, braid hidden by pack from behind.
- [~] R3 graphics: AO (GTAO) on High tier only, opt-in in Settings; half-res AO on a 4K buffer unless Ultra/Cinematic; style toggle Auto/Cel/Realistic. LOGIC VERIFIED via live pipeline state (realistic: AO on, cel off; cel+AO: all passes on; Medium+AO requested: no AO pass; Low default: no post pipeline). VISUALS UNVERIFIED (menu is opaque, High-tier gameplay too slow in software GL): owner to confirm on a real GPU.
- [x] R3 Meshopt (KTX2 removed: the GLB body replaces model materials, so the texture was never shown): character models 2,677,772 B -> 1,563,616 B (-42%); no decoder files needed beyond the inline Meshopt decoder; mannequin 420,044 -> 80,232 B. Before this change (Meshopt+KTX2+transcoder) the total was 2,187,694 B. Originals kept as fallback. Browser: 54 skinned meshes, 21 bones animating, no transcoder requests, no errors.
- [x] R3 precache: models/ is NOT precached (tools/precachePolicy.ts, unit-tested); runtime-cached on first ?body=glb use. Browser-verified: default install 0 model requests / 15 cache entries; ?body=glb online 54 skinned meshes, 8 files runtime-cached; offline reload still 54. Note: the GLB body replaces model materials with flat tints, so the KTX2 texture is decoded but not displayed.
- [x] R3 4K diagnostic at 3840x2160 viewport (menu scene): 'render 3840x2160 (4K buffer)', canvas 3840x2160; no FPS claimed (software GL).
- [ ] R4 revival/transport/regions/story/saves/NPC-life tests
- [ ] R5 multiplayer two-session, mobile
- [ ] R6 GitHub-main branch + PowerShell push, report consolidation, bundle grouping

## Transport (step 4a) - Done, with limitations
- Skiff: boarding needs the **Woodworking** research (new techs would break the 102-tech/15-age invariants, so the existing tech is used); E boards/leaves, WASD steers, it can only move on water (24/24 samples in the e2e test), no boarding with a hitched cart, `aboard` is now saved. Tests: unit (gate) + g7-skiff (14 checks, real keys).
- Handcart: item + recipe unlocked by **Wheel and Axle** (needs workbench, planks, 2 cart wheels, rope). Hitch/unload/unhitch key: `\` (rebindable; touch button CART; listed in Settings > controls; on-screen hint shows key + action). Hitched = a 16-slot overflow container (capacity cap, no duplication, unit-tested), 15% slower, no sprint, cannot be pulled into deep water (player put back at last dry spot), cannot be unhitched while it holds items. Saved/loaded. Tests: unit + g8-cart (28 checks).
- Real bug found and fixed: `wasPressed()` stays true for the whole frame while `fixedUpdate` can run several ticks, so the skiff's E toggle and grapple could fire repeatedly on slow devices; Phase 6 and the cart now read key edges once per frame in `update()`.
- Known limitations: transport is NOT synchronised in co-op (other players see you move but not your skiff/cart; cart contents are local). Setup shortcuts in the tests: Woodworking / Wheel and Axle marked researched through the API (the research UI itself is tested in the science step); the handcart item is given directly (building needs a workbench, covered by the building test); deep-water test teleports into deep water rather than walking.
