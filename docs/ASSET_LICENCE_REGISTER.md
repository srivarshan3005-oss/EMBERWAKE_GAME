# EMBERWAKE Asset Licence Register — v0.4.0

## Scope checked

This register records the asset-file inventory in the supplied v0.3.2 checkpoint and the changes made for v0.4.0. It is not a legal opinion or a complete audit of every transitive npm dependency.

## Bundled runtime artwork and audio

| Asset category | Inventory result | Licence status |
|---|---|---|
| 3D model files (`.glb`, `.gltf`, `.fbx`, `.obj`) | None found in the supplied source archive | No third-party model redistribution identified |
| Texture/image files (`.png`, `.jpg`, `.jpeg`, `.webp`, `.ktx2`) | None found in the supplied source archive | No third-party texture redistribution identified |
| Audio files (`.mp3`, `.wav`, `.ogg`, `.flac`) | None found in the supplied source archive | No third-party audio redistribution identified |
| Procedural game visuals | Implemented in TypeScript/Three.js source (avatar, terrain, atmosphere, visualized resource nodes and creatures) | Original project code; review source ownership before external distribution |
| Favicon | Inline emoji-based SVG data URI in `index.html` | No external image file bundled |

The `public/` directory contains only `.nojekyll` in the supplied checkpoint. No external assets were added in v0.4.0.

## External asset sources researched, not bundled

These were identified as potential sources during the design research. No asset from these sites was downloaded or added to this release, so no individual asset is being represented as included or licence-cleared here.

| Source | General licence note from the research | Release status |
|---|---|---|
| [Kenney](https://kenney.nl/assets) | Asset packs commonly use CC0; verify the exact pack page | Research reference only; not bundled |
| [Poly Haven](https://polyhaven.com/) | CC0 assets | Research reference only; not bundled |
| [ambientCG](https://ambientcg.com/) | CC0 assets | Research reference only; not bundled |
| [Quaternius](https://quaternius.com/) | Quaternius Asset License (QAL); check the exact asset pack and redistribution terms | Research reference only; not bundled |

## Dependency licensing

The application directly depends on Three.js (`three`) and uses Vite, TypeScript, ESLint and Vitest as development dependencies. The lockfile pins dependency versions, but a full package-by-package licence export was not performed in this environment because `npm ci` did not complete. Generate and review a dependency licence report after a successful clean install before distributing a third-party notices bundle.
