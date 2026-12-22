# EMBERWAKE — Asset and Dependency Licence Register v0.5.0

## Runtime asset inventory

Bundled third-party files (all under `public/models/characters/`, opt-in via `?body=glb`, not used by default):

| File(s) | Name | Author | Licence | Source checked | Date |
|---|---|---|---|---|---|
| `mannequin_medium.glb` | KayKit Mannequin_Medium (rigged, skinned neutral humanoid) | Kay Lousberg (www.kaylousberg.com) | CC0 1.0 | Licence text of "KayKit : Character Animations (1.1)" is kept in `LICENSE-KayKit-CC0.txt` (copied from the pack). Files were obtained from the GitHub mirror `NoLimitNexus/game-models` (`tools/reference/` and `library/animations/`), because only GitHub and npm are reachable from the build sandbox. | 2026-12-21 |
| `anim_general.glb`, `anim_movement_basic.glb`, `anim_movement_advanced.glb`, `anim_tools.glb`, `anim_simulation.glb` | KayKit Character Animations, Rig_Medium clips | Kay Lousberg | CC0 1.0 | same as above | 2026-12-21 |

| `public/basis/basis_transcoder.{js,wasm}` | Basis Universal transcoder (decodes KTX2 textures), copied from three.js `examples/jsm/libs/basis` | Binomial LLC | Apache-2.0 | three.js repository (MIT) ships it; licence text at github.com/BinomialLLC/basis_universal | 2026-12-21 |
| Build-time only, not shipped: KTX-Software `ktx` 4.4 (Khronos, Apache-2.0), glTF-Transform CLI (MIT), meshoptimizer (MIT) | used to produce the compressed model files | | | | 2026-12-21 |

Original uncompressed models stay in `public/models/characters/original/` as a load fallback (not precached).

**Owner action:** the author's own page (kaylousberg.itch.io, "KayKit - Character Animations") could not be opened from the sandbox. Confirm the CC0 statement there once. The mirror's other files (its own body kit under `library/ours`, no licence file) were deliberately NOT used.

Credit (optional under CC0): "Kay Lousberg, www.kaylousberg.com".

Everything else is procedural (authored in TypeScript): no other model, texture, image or audio file is bundled.

## External asset sources researched only

These providers were considered as possible future sources; no provider asset is bundled by this release. Verify the exact asset/pack licence before downloading and redistribution.

| Provider | General licence direction | Included here? |
|---|---|---|
| [Kenney](https://kenney.nl/assets) | Many packs use CC0; confirm the individual pack | No |
| [Poly Haven](https://polyhaven.com/) | CC0 library | No |
| [ambientCG](https://ambientcg.com/) | CC0 library | No |
| [Quaternius](https://quaternius.com/) | QAL licence; inspect each asset/pack and redistribution terms | No |
| KayKit | Inspect pack-specific licence before use | No |

## Locked npm dependency metadata

The package-lock lists **167 packages**. All 167 entries have a licence identifier in the lockfile metadata. Counts by identifier:

| Licence identifier | Package count |
|---|---:|
| Apache-2.0 | 17 |
| BSD-2-Clause | 6 |
| BSD-3-Clause | 2 |
| BlueOak-1.0.0 | 2 |
| ISC | 6 |
| MIT | 122 |
| MPL-2.0 | 12 |

The following is a metadata inventory from `package-lock.json`; it is not a legal opinion and does not replace inspecting each package's full `LICENSE`/`NOTICE` files after a clean install.

| Package | Locked version | Lockfile licence metadata |
|---|---:|---|
| `node_modules/@cacheable/memory` | `2.2.0` | MIT |
| `node_modules/@cacheable/utils` | `2.5.0` | MIT |
| `node_modules/@dimforge/rapier3d-compat` | `0.12.0` | Apache-2.0 |
| `node_modules/@eslint-community/eslint-utils` | `4.10.1` | MIT |
| `node_modules/@eslint-community/eslint-utils/node_modules/eslint-visitor-keys` | `3.4.3` | Apache-2.0 |
| `node_modules/@eslint-community/regexpp` | `4.12.4` | MIT |
| `node_modules/@eslint/config-array` | `0.23.7` | Apache-2.0 |
| `node_modules/@eslint/config-helpers` | `0.7.0` | Apache-2.0 |
| `node_modules/@eslint/core` | `1.2.1` | Apache-2.0 |
| `node_modules/@eslint/js` | `10.0.1` | MIT |
| `node_modules/@eslint/object-schema` | `3.0.5` | Apache-2.0 |
| `node_modules/@eslint/plugin-kit` | `0.7.3` | Apache-2.0 |
| `node_modules/@humanfs/core` | `0.19.2` | Apache-2.0 |
| `node_modules/@humanfs/node` | `0.16.8` | Apache-2.0 |
| `node_modules/@humanfs/types` | `0.15.0` | Apache-2.0 |
| `node_modules/@humanwhocodes/module-importer` | `1.0.1` | Apache-2.0 |
| `node_modules/@humanwhocodes/retry` | `0.4.3` | Apache-2.0 |
| `node_modules/@isaacs/nonrecursive-glob-match` | `1.1.0` | BlueOak-1.0.0 |
| `node_modules/@jridgewell/resolve-uri` | `3.1.3` | MIT |
| `node_modules/@jridgewell/sourcemap-codec` | `1.6.0` | MIT |
| `node_modules/@jridgewell/trace-mapping` | `0.3.31` | MIT |
| `node_modules/@keyv/bigmap` | `1.3.1` | MIT |
| `node_modules/@keyv/serialize` | `1.1.1` | MIT |
| `node_modules/@oxc-project/types` | `0.161.0` | MIT |
| `node_modules/@rolldown/binding-android-arm-eabi` | `1.4.0` | MIT |
| `node_modules/@rolldown/binding-android-arm64` | `1.4.0` | MIT |
| `node_modules/@rolldown/binding-darwin-arm64` | `1.4.0` | MIT |
| `node_modules/@rolldown/binding-darwin-x64` | `1.4.0` | MIT |
| `node_modules/@rolldown/binding-freebsd-x64` | `1.4.0` | MIT |
| `node_modules/@rolldown/binding-linux-arm-gnueabihf` | `1.4.0` | MIT |
| `node_modules/@rolldown/binding-linux-arm64-gnu` | `1.4.0` | MIT |
| `node_modules/@rolldown/binding-linux-arm64-musl` | `1.4.0` | MIT |
| `node_modules/@rolldown/binding-linux-ppc64-gnu` | `1.4.0` | MIT |
| `node_modules/@rolldown/binding-linux-s390x-gnu` | `1.4.0` | MIT |
| `node_modules/@rolldown/binding-linux-x64-gnu` | `1.4.0` | MIT |
| `node_modules/@rolldown/binding-linux-x64-musl` | `1.4.0` | MIT |
| `node_modules/@rolldown/binding-openharmony-arm64` | `1.4.0` | MIT |
| `node_modules/@rolldown/binding-wasm32-wasi` | `1.4.0` | MIT |
| `node_modules/@rolldown/binding-win32-arm64-msvc` | `1.4.0` | MIT |
| `node_modules/@rolldown/binding-win32-x64-msvc` | `1.4.0` | MIT |
| `node_modules/@rolldown/pluginutils` | `1.1.2` | MIT |
| `node_modules/@tweenjs/tween.js` | `23.1.3` | MIT |
| `node_modules/@types/chai` | `5.2.3` | MIT |
| `node_modules/@types/deep-eql` | `4.0.2` | MIT |
| `node_modules/@types/esrecurse` | `4.3.1` | MIT |
| `node_modules/@types/estree` | `1.0.11` | MIT |
| `node_modules/@types/json-schema` | `7.0.15` | MIT |
| `node_modules/@types/node` | `26.6.11` | MIT |
| `node_modules/@types/stats.js` | `0.17.4` | MIT |
| `node_modules/@types/three` | `0.187.0` | MIT |
| `node_modules/@types/webxr` | `0.5.24` | MIT |
| `node_modules/@typescript-eslint/eslint-plugin` | `8.75.0` | MIT |
| `node_modules/@typescript-eslint/eslint-plugin/node_modules/ignore` | `7.0.17` | MIT |
| `node_modules/@typescript-eslint/parser` | `8.75.0` | MIT |
| `node_modules/@typescript-eslint/project-service` | `8.75.0` | MIT |
| `node_modules/@typescript-eslint/scope-manager` | `8.75.0` | MIT |
| `node_modules/@typescript-eslint/tsconfig-utils` | `8.75.0` | MIT |
| `node_modules/@typescript-eslint/type-utils` | `8.75.0` | MIT |
| `node_modules/@typescript-eslint/types` | `8.75.0` | MIT |
| `node_modules/@typescript-eslint/typescript-estree` | `8.75.0` | MIT |
| `node_modules/@typescript-eslint/utils` | `8.75.0` | MIT |
| `node_modules/@typescript-eslint/visitor-keys` | `8.75.0` | MIT |
| `node_modules/@vitest/mocker` | `5.1.2` | MIT |
| `node_modules/@vitest/spy` | `5.1.2` | MIT |
| `node_modules/acorn` | `8.19.0` | MIT |
| `node_modules/acorn-jsx` | `5.3.2` | MIT |
| `node_modules/ajv` | `6.15.0` | MIT |
| `node_modules/assertion-error` | `2.0.1` | MIT |
| `node_modules/balanced-match` | `4.0.4` | MIT |
| `node_modules/brace-expansion` | `5.1.4` | MIT |
| `node_modules/cacheable` | `2.5.0` | MIT |
| `node_modules/chai` | `6.3.0` | MIT |
| `node_modules/cross-spawn` | `7.1.2` | MIT |
| `node_modules/debug` | `4.4.3` | MIT |
| `node_modules/deep-is` | `0.1.4` | MIT |
| `node_modules/detect-libc` | `2.1.2` | Apache-2.0 |
| `node_modules/es-module-lexer` | `2.3.2` | MIT |
| `node_modules/escape-string-regexp` | `4.0.0` | MIT |
| `node_modules/eslint` | `10.16.0` | MIT |
| `node_modules/eslint-scope` | `9.1.2` | BSD-2-Clause |
| `node_modules/eslint-visitor-keys` | `5.0.1` | Apache-2.0 |
| `node_modules/espree` | `11.2.0` | BSD-2-Clause |
| `node_modules/esquery` | `1.7.0` | BSD-3-Clause |
| `node_modules/esrecurse` | `4.3.0` | BSD-2-Clause |
| `node_modules/estraverse` | `5.3.0` | BSD-2-Clause |
| `node_modules/estree-walker` | `3.0.3` | MIT |
| `node_modules/esutils` | `2.0.3` | BSD-2-Clause |
| `node_modules/expect-type` | `1.4.0` | Apache-2.0 |
| `node_modules/fake-indexeddb` | `6.2.9` | Apache-2.0 |
| `node_modules/fast-deep-equal` | `3.1.3` | MIT |
| `node_modules/fast-json-stable-stringify` | `2.1.0` | MIT |
| `node_modules/fast-levenshtein` | `2.0.6` | MIT |
| `node_modules/fdir` | `6.5.0` | MIT |
| `node_modules/fflate` | `0.8.4` | MIT |
| `node_modules/file-entry-cache` | `11.1.5` | MIT |
| `node_modules/find-up` | `5.0.0` | MIT |
| `node_modules/flat-cache` | `6.1.23` | MIT |
| `node_modules/flatted` | `3.6.1` | ISC |
| `node_modules/fsevents` | `2.3.3` | MIT |
| `node_modules/glob-parent` | `6.0.2` | ISC |
| `node_modules/globals` | `17.15.0` | MIT |
| `node_modules/hashery` | `1.5.1` | MIT |
| `node_modules/hookified` | `1.15.1` | MIT |
| `node_modules/ignore` | `5.3.2` | MIT |
| `node_modules/imurmurhash` | `0.1.4` | MIT |
| `node_modules/is-extglob` | `2.1.1` | MIT |
| `node_modules/is-glob` | `4.0.3` | MIT |
| `node_modules/isexe` | `2.0.0` | ISC |
| `node_modules/json-schema-traverse` | `0.4.1` | MIT |
| `node_modules/json-stable-stringify-without-jsonify` | `1.0.1` | MIT |
| `node_modules/keyv` | `5.6.0` | MIT |
| `node_modules/levn` | `0.4.1` | MIT |
| `node_modules/lightningcss` | `1.33.0` | MPL-2.0 |
| `node_modules/lightningcss-android-arm64` | `1.33.0` | MPL-2.0 |
| `node_modules/lightningcss-darwin-arm64` | `1.33.0` | MPL-2.0 |
| `node_modules/lightningcss-darwin-x64` | `1.33.0` | MPL-2.0 |
| `node_modules/lightningcss-freebsd-x64` | `1.33.0` | MPL-2.0 |
| `node_modules/lightningcss-linux-arm-gnueabihf` | `1.33.0` | MPL-2.0 |
| `node_modules/lightningcss-linux-arm64-gnu` | `1.33.0` | MPL-2.0 |
| `node_modules/lightningcss-linux-arm64-musl` | `1.33.0` | MPL-2.0 |
| `node_modules/lightningcss-linux-x64-gnu` | `1.33.0` | MPL-2.0 |
| `node_modules/lightningcss-linux-x64-musl` | `1.33.0` | MPL-2.0 |
| `node_modules/lightningcss-win32-arm64-msvc` | `1.33.0` | MPL-2.0 |
| `node_modules/lightningcss-win32-x64-msvc` | `1.33.0` | MPL-2.0 |
| `node_modules/locate-path` | `6.0.0` | MIT |
| `node_modules/magic-string` | `1.4.5` | MIT |
| `node_modules/meshoptimizer` | `1.1.1` | MIT |
| `node_modules/minimatch` | `11.0.12` | BlueOak-1.0.0 |
| `node_modules/ms` | `2.1.3` | MIT |
| `node_modules/nanoid` | `3.3.20` | MIT |
| `node_modules/napi-windows-process-start-time` | `0.1.0` | MIT |
| `node_modules/natural-compare` | `1.4.0` | MIT |
| `node_modules/obug` | `3.0.0` | MIT |
| `node_modules/optionator` | `0.9.4` | MIT |
| `node_modules/p-limit` | `3.1.0` | MIT |
| `node_modules/p-locate` | `5.0.0` | MIT |
| `node_modules/path-exists` | `4.0.0` | MIT |
| `node_modules/path-key` | `3.1.1` | MIT |
| `node_modules/picocolors` | `1.1.1` | ISC |
| `node_modules/picomatch` | `4.0.7` | MIT |
| `node_modules/postcss` | `8.5.34` | MIT |
| `node_modules/prelude-ls` | `1.2.1` | MIT |
| `node_modules/punycode` | `2.3.1` | MIT |
| `node_modules/qified` | `0.10.1` | MIT |
| `node_modules/qified/node_modules/hookified` | `2.2.0` | MIT |
| `node_modules/rolldown` | `1.4.0` | MIT |
| `node_modules/semver` | `7.8.6` | ISC |
| `node_modules/shebang-command` | `2.0.0` | MIT |
| `node_modules/shebang-regex` | `3.0.0` | MIT |
| `node_modules/source-map-js` | `1.3.0` | BSD-3-Clause |
| `node_modules/std-env` | `4.3.0` | MIT |
| `node_modules/three` | `0.187.0` | MIT |
| `node_modules/tinybench` | `6.2.5` | MIT |
| `node_modules/tinyexec` | `1.5.1` | MIT |
| `node_modules/tinyglobby` | `0.2.17` | MIT |
| `node_modules/ts-api-utils` | `2.5.0` | MIT |
| `node_modules/type-check` | `0.4.0` | MIT |
| `node_modules/typescript` | `6.0.3` | Apache-2.0 |
| `node_modules/typescript-eslint` | `8.75.0` | MIT |
| `node_modules/undici-types` | `8.9.0` | MIT |
| `node_modules/uri-js` | `4.4.1` | BSD-2-Clause |
| `node_modules/vite` | `8.4.2` | MIT |
| `node_modules/vitest` | `5.1.2` | MIT |
| `node_modules/which` | `2.0.2` | ISC |
| `node_modules/why-is-node-running` | `3.2.1` | MIT |
| `node_modules/word-wrap` | `1.2.5` | MIT |
| `node_modules/yocto-queue` | `0.1.0` | MIT |

## Distribution notes

- The committed lockfile was retained; package versions were not blindly upgraded.
- `node_modules/` is excluded from the release ZIP.
- A clean install (`npm ci`) and full notice review are still required before final third-party redistribution.

## Claude Team 2 character work

- No external asset files were added. All character geometry is generated in code from primitive shapes.
- The skin and fabric bump maps are generated at runtime from deterministic noise in `src/character/proceduralTextures.ts` (64 x 64, in memory, never written to disk). They are original to this project.
- The named-character looks (Kairo, Mira, Doran, Sena, Taven) are original palette/proportion combinations in `src/character/presets.ts`.
