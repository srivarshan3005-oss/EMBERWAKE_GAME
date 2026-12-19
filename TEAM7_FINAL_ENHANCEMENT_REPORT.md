# EMBERWAKE — Team 7 Final Enhancement Report

**Checkpoint:** `EMBERWAKE_TEAM7_INTEGRATED_v0.8.0.zip`  
**Project version:** `0.8.0` (version deliberately unchanged; this is not a published release)  
**Repository snapshot:** `main` at `88418d2da1000a74eee2ad361c4763a8204c2d2f` (2026-12-18)  
**Deployment URL:** https://srivarshan3005-oss.github.io/EMBERWAKE_GAME/  
**Release status:** source-enhanced archive; not pushed or deployed

## Executive summary

This pass made focused, source-level reliability and security improvements to the existing Team 7 checkpoint. It did not replace the game, alter gameplay/save schemas, or remove any existing modules. The improvements target the optional self-hosted co-op server:

1. Persisted profile records are validated before loading. Malformed IDs, credential hashes, friend codes, duplicate IDs and duplicate friend codes are ignored rather than being admitted into the live profile store.
2. Credential comparison validates the stored hash shape and uses equal-length hexadecimal buffers with `timingSafeEqual`, so malformed persisted/in-memory credential data returns `bad_credentials` instead of throwing during authentication.
3. Browser WebSocket origins now fail closed against a default allow-list containing the project's GitHub Pages origin and local Vite/preview origins. Non-browser clients that omit `Origin` remain supported. Custom deployments must configure exact origins; wildcard `*` is an explicit opt-in.
4. Server startup logs the effective origin policy, and the self-hosting/security documentation describes the new defaults and custom-origin setup.
5. Regression tests cover malformed persisted hashes, invalid in-memory hashes, allowed production/local origins, rejected untrusted origins, and no-Origin clients.

The server test suite passes **24/24**. The full frontend build and browser suites could not be rerun in this environment because dependency installation timed out and the runtime Node version is below the project's declared minimum. Therefore this archive is an improved source checkpoint, not a fully gameplay-certified release.

## Implemented and tested

- Persisted profile record validation in `server/lib/profiles.mjs`.
- Safe credential-hash comparison in `server/lib/profiles.mjs`.
- Fail-closed default browser-origin allow-list in `server/lib/server.mjs`.
- Startup origin-policy visibility in `server/index.mjs`.
- Regression coverage in `server/test/server.test.mjs`.
- Updated `server/README.md` and `SECURITY.md` to document deployment behavior.
- Optional server tests: **24 passed, 0 failed**.
- JavaScript module syntax checks: all `.mjs` files passed `node --check`.
- Python smoke-test script syntax checks: six scripts passed `py_compile`.
- Project integrity: **351 TypeScript source/test files**, **65 Markdown files**, **1,589 local imports**, **7 Markdown links**, **0 parser diagnostics**, **0 failures**. The parser used the globally available TypeScript 5.8.3 because the locked project toolchain could not be installed; this is not a substitute for the TypeScript 6 typecheck.
- `git diff --check`: passed.

## Implemented but not fully tested

- Origin-policy changes were exercised with real local WebSocket connections through the server test suite, but not against a deployed public server.
- The updated server configuration and documentation were statically checked; a full frontend-to-server co-op session was not run.
- Existing multiplayer/gameplay client code was preserved unchanged in this pass. No claim is made that every shared gameplay action, voice path, or reconnect scenario has been newly verified.

## Existing features preserved

- Existing TypeScript/Three.js/Vite game source, modules, interfaces, package manifest and lockfile.
- Existing save adapters, IndexedDB save format, gameplay data, world/region content, character system, Arena mode, PWA/service worker, audio, input and UI source.
- Existing WebRTC/room signaling, relay fallback, four-slot room model, host-authoritative co-op client architecture, optional voice/chat/missions, and no-dependency Node server.
- Existing asset notices, third-party notices, documentation and tests.
- Project version and save schemas were not changed.

## Verification results

| Check | Result | Evidence / limitation |
|---|---|---|
| `npm ci --ignore-scripts --no-audit --no-fund` | **Blocked** | Command timed out after 300 seconds while fetching dependencies. No complete install was produced. |
| Runtime compatibility | **Blocked** | Available Node is `v22.16.0`; root package requires `^22.22.2 || >=24.15.0`. |
| `npm run check:integrity` | **PASS** | 351 TS source/test files, 65 Markdown files, 1,589 imports, 7 links, 0 parser diagnostics/failures. Uses global TypeScript 5.8.3, not locked TypeScript 6.0.3. |
| `npm run test:server` | **PASS** | 24 tests passed, 0 failed. Native Node test runner; no third-party runtime dependency. |
| `node --check` on all `.mjs` files | **PASS** | All checked modules parsed. |
| `py_compile` on smoke scripts | **PASS** | `smoke.py`, `pwa-save-smoke.py`, `mobile-smoke.py`, `desktop-smoke.py`, `science-smoke.py`, `arena-mobile-smoke.py`. Syntax only; browser scenarios were not executed. |
| `git diff --check` | **PASS** | No whitespace errors. |
| `npm run typecheck` | **BLOCKED** | Required `@types/node` and `vite/client` unavailable because dependency installation did not complete. |
| `npm run lint` | **BLOCKED** | ESLint executable unavailable after incomplete install. |
| `npm test` | **BLOCKED** | Vitest executable unavailable after incomplete install. |
| `npm run build` | **BLOCKED** | Typecheck prerequisites unavailable; no production `dist/` was generated. |
| `npm run test:gameplay` | **BLOCKED** | Script could not build the actual production site; no `dist/` and missing toolchain. |
| `npm run test:coop-e2e` | **BLOCKED** | Script could not build the actual production site; no `dist/` and missing toolchain. |
| Public Pages browser check | **BLOCKED** | Chromium navigation returned `net::ERR_BLOCKED_BY_ADMINISTRATOR`; no live-page behavior is claimed. |
| Physical desktop/tablet/Android/iOS checks | **NOT RUN** | No physical-device access in this environment. |

No test is marked failed merely because its required dependency or runtime was unavailable. No browser, gameplay, mobile, voice, or Internet multiplayer PASS is claimed.

## GitHub and deployment provenance

- The included Git checkout is branch `main` at `88418d2da1000a74eee2ad361c4763a8204c2d2f`.
- GitHub Actions for that checkpoint reported CI run **50315462894** completed successfully and Pages deployment run **50315462692** completed successfully.
- Those runs refer to the unchanged checkpoint commit, not this archive's new unpushed changes.
- The Pages base in `vite.config.ts` remains `/EMBERWAKE_GAME/`.
- No commit, push, workflow dispatch, Pages deployment, or release publication was performed.
- The expected public URL is retained in this report, but the current environment could not load it in Chromium.

## Known limitations and risks

- The optional signaling server is not a simulation authority. The host browser controls the shared world; this is not anti-cheat protection. A malicious host can manipulate shared state.
- WebRTC uses STUN defaults. Restrictive NATs/firewalls may require a correctly configured TURN service; TURN is not included or guaranteed by this zero-cost source archive.
- Room relay is a fallback for game data, not voice. Proximity voice requires a direct peer connection and browser microphone permission on HTTPS/localhost.
- A local two-browser test would not establish cross-network Internet multiplayer. No independent separate-network/four-physical-player test was run here.
- Arena mode remains local against simulated AI rivals; the Arena DUO/SQUAD selector is not online matchmaking.
- Existing project documentation notes that regional terrain placement/content balance still needs in-game playtesting, and some larger exploration/expedition mechanics remain limited. This pass did not represent those systems as complete.
- The new default browser-origin allow-list permits the project's GitHub Pages origin and local Vite/preview origins. Self-hosters and custom domains must set `EMBERWAKE_ALLOWED_ORIGINS` to their exact frontend origin(s). `*` deliberately disables this browser-origin restriction and is not recommended for public deployment.
- Browser local storage/IndexedDB remain user-controlled local data; users should export important saves before clearing browser data or switching devices.

## Exact changed-file list

1. `SECURITY.md`
2. `server/README.md`
3. `server/index.mjs`
4. `server/lib/profiles.mjs`
5. `server/lib/server.mjs`
6. `server/test/server.test.mjs`
7. `TEAM7_FINAL_ENHANCEMENT_REPORT.md` (this report)
8. `TEAM7_CHANGED_FILES.txt`

All other source files are preserved from the starting integrated ZIP. `TEAM7_FINAL_INTEGRATION_REPORT.md` from the checkpoint is retained as historical context and was not rewritten.

## Acceptance statement

The archive contains real code changes and passing server regression tests. It is **not** certified as fully complete, bug-free, fully playable across all seven regions, fully Android-compatible, four-player Internet-ready, or freshly deployed. Frontend typecheck/lint/unit/build/browser E2E and physical-device acceptance remain outstanding because the environment could not install the required toolchain or access the public deployment.

## Archive integrity and comparison

- Starting integrated archive: 667 ZIP entries.
- Final enhanced archive: 669 ZIP entries (two new documentation/manifest files; six existing tracked files modified).
- Final archive excludes `node_modules`, `dist`, coverage output, Vite caches, Python bytecode and `__pycache__`; the existing Git metadata and complete source tree are retained.
- ZIP CRC/integrity verification: passed with no compressed-data errors.
- The starting checkpoint ZIP is preserved separately and was not overwritten.
