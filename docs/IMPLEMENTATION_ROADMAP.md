# EMBERWAKE — Implementation Roadmap

The roadmap preserves the current Three.js / Vite / TypeScript architecture. Priorities are ordered by dependency and player value, not by the number of menu entries.

## Gate 0 — Reproducible build and platform validation

- Complete a clean `npm ci` using the committed lockfile.
- Run the project's actual typecheck, lint, Vitest and production-build scripts.
- Correct all failures before feature expansion.
- Run the local app in Chromium and verify startup, menu, WebGL, console and asset paths.
- Run the Playwright smoke script if its browser runtime is installed.
- Measure frame time, draw calls and memory in low/medium/high quality.

**Exit criteria:** clean install and all repository verification commands pass; browser opens without fatal console errors.

## Gate 1 — Finish a coherent first playable region

- Verify player movement, camera collision, jump, sprint, crouch and interaction in the actual browser.
- Verify resource node lifecycle across chunk load/unload and save/load.
- Verify gathering yields, tool requirements/durability, inventory capacity and resource depletion.
- Verify recipe requirements, material consumption, craft output and station requirements.
- Verify construction preview/validation, costs, completion, interaction and persistence.
- Tune a small starter region with safe routes, water, food, landmarks, ruins and discoverable resources.

**Exit criteria:** a fresh player can collect materials, craft a basic tool, build a shelter/campfire, survive and save/continue without console errors or softlocks.

## Gate 2 — Character and NPC presentation

- Replace/upgrade procedural avatar with a legally licensed rigged human model and animation set, or commission/create an original rig.
- Implement animation state blending for idle, walk, run, jump, landing, crouch, gather and tool use.
- Add character preview and genuinely model-backed appearance options.
- Improve NPC visual variety and animation; connect visual transforms to the authoritative simulation.
- Implement interaction prompts, concise dialogue and role/task feedback.
- Add collision-aware local navigation; keep distant NPC simulation throttled.

**Exit criteria:** player and nearby NPCs are visibly animated and their visual state matches gameplay state.

## Gate 3 — Science and civilization progression

- Audit the technology definitions against their requirements and outputs.
- Connect experiments, research stations, tools, recipes and civilization unlocks.
- Make human discovery/revival a fully stateful multi-step loop with a revived, assignable NPC.
- Connect villager jobs to resource production, farming, construction and storage.
- Validate population needs, stockpile economy and settlement progression over extended simulation.

**Exit criteria:** each unlock changes actual gameplay and each recruited NPC has a usable role.

## Gate 4 — Map, story and region progression

- Add a readable map with player position, discoveries, landmarks and region boundaries.
- Validate quest prerequisites, objectives, rewards, failure/recovery and journal state.
- Finish one additional region only after the starter region is tested.
- Ensure each released location includes resources, landmarks, encounters and progression reasons.

**Exit criteria:** each released region has measurable, tested gameplay rather than only an authored label.

## Gate 5 — Ocean and island expedition

- Implement one stable boat, boarding/disembarking and basic sailing.
- Add shoreline, water handling, navigation and an original island.
- Add an island objective, discovery, resource loop and return route.
- Expand islands only after the first expedition passes acceptance tests.

**Exit criteria:** an end-to-end boat journey can be completed and persisted.

## Gate 6 — Audio, accessibility and optimization

- Add original or licensed sound effects and music with a complete attribution register.
- Add subtitle, volume, UI scale, reduced-motion and control settings.
- Test keyboard/mouse, controller where supported and touch layout separately.
- Add graphics presets and scalable shadows, resolution and draw distance.
- Profile the actual Windows 11 / RTX 3050 target, recording median and 1% low frame times.

**Exit criteria:** no critical accessibility/performance blockers on the supported hardware matrix.

## Gate 7 — Release and Pages deployment

- Confirm public repository permissions and default branch.
- Run CI on the release commit.
- Deploy with the pinned GitHub Actions workflow and correct `/EMBERWAKE/` base.
- Verify refresh, direct loading, critical assets and local saves at the public URL.
- Publish release notes and checksum.

**Exit criteria:** actual public URL returns the game and a clean browser smoke pass succeeds.

## Rules

- Do not claim a gate passed from source inspection alone.
- Do not implement inactive menu items.
- Do not duplicate existing gameplay, world, player or save managers.
- Do not trade deterministic saves for an untracked random feature.
- Do not add paid runtime dependencies or copyrighted franchise assets.
