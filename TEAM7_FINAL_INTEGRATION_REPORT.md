# EMBERWAKE v0.8.0 — Team 7 Integration & Release Verification

**Verification date:** 19 December 2026  
**Assignment:** Claude Team 7 — integration, cooperative networking, QA, security and release  
**Source baseline:** uploaded `EMBERWAKE_GITHUB_FULL.zip`  
**Repository:** https://github.com/srivarshan3005-oss/EMBERWAKE_GAME  
**Public game:** https://srivarshan3005-oss.github.io/EMBERWAKE_GAME/

## Executive result

The supplied project is already an integrated v0.8.0 release candidate with a static GitHub Pages build, a host-authoritative cooperative client, an optional self-hosted signaling/profile server, and existing gameplay/co-op test suites. No reproducible source-code defect was identified in the Team 7 review that justified an unreviewed rewrite or replacement of existing systems. The integration source was preserved; this report records additional verification and the boundaries of the evidence.

**Release status: deployed, CI-verified, with multiplayer/device acceptance limitations.** This is not a claim that every gameplay feature or network configuration is fully verified.

## Baseline inventory

- Archive: `EMBERWAKE_GITHUB_FULL.zip` (683 entries; 27,752,595 bytes).
- Project version: `0.8.0`; package and lockfile metadata agree according to the project integrity check.
- Technology: TypeScript, Three.js, Vite, WebGL, IndexedDB/PWA.
- Team 7 networking source: `src/multiplayer/`, `src/comms/`, `server/`.
- Cooperative client includes room/direct-link connection paths, up to four player slots, host-authoritative shared state/actions, reconnect handling, shared missions/markers/chat, and WebRTC voice controls.
- Optional server is dependency-free at runtime and implements profiles, rooms, WebSocket signaling/data relay, friend requests/invitations, origin controls, rate/size limits and reconnect grace periods.
- Existing QA assets include Vitest suites, cooperative E2E scripts, gameplay E2E scripts, server tests, mobile/desktop smoke scripts, CI and Pages deployment workflows.

## Checks executed during this review

| Check | Result | Evidence / limitation |
|---|---|---|
| ZIP integrity | PASS | Archive opened and extracted successfully; no extraction error. |
| Project integrity | PASS | `npm run check:integrity` using the environment's global TypeScript 5.8.3 parser: 351 TypeScript source/test files, 64 Markdown files, 1,589 local imports and 7 Markdown links checked; 0 parser diagnostics; 0 failures. This is not a substitute for project TypeScript 6 typechecking. |
| JavaScript module syntax | PASS | Every `.mjs` file outside `node_modules` passed `node --check`. |
| Python smoke-script syntax | PASS | Six project smoke scripts passed `python3 -m py_compile`; browser execution is not implied. |
| Cooperative server tests | PASS | `npm run test:server`: 21 passed, 0 failed, 0 skipped. Includes health endpoint, WebSocket handshake/framing, profile authentication, room lifecycle, signaling/relay authorization, reconnect, friend flows, abuse limits and security/reliability cases. |
| Local frontend dependency install | BLOCKED | `npm ci` did not complete before timeout; registry access was unavailable. The available Node runtime was v22.16.0, below the package's supported Node 22 minimum of v22.22.2. |
| Local typecheck, lint, Vitest and Vite build | NOT RUN LOCALLY | Required project dependencies were not installed. Do not interpret this as a source-code failure. The current GitHub CI run below completed these steps successfully. |
| Local browser E2E | NOT RUN IN THIS ENVIRONMENT | Playwright/browser dependencies and a locally built `dist/` were unavailable. Existing release evidence is recorded separately below. |

## GitHub Actions and deployment verification

The GitHub repository was inspected directly. It is public, its default branch is `main`, and the current `main` commit at review time is:

`88418d2da1000a74eee2ad361c4763a8204c2d2f`

For that commit:

- CI run `50315462894` (run 29) completed with **success**. Its completed steps include locked dependency installation, project integrity, TypeScript typecheck, ESLint, unit tests, cooperative server tests and production build.
- Pages workflow run `50315462692` (run 15) completed with **success**. Its completed steps include the same quality/build checks, Pages configuration, artifact upload and the final Pages deployment job.

These remote checks are stronger evidence for the current repository source than the incomplete local install in this sandbox. The successful CI run verifies the automated pipeline; it does not by itself prove every in-game flow or every network path.

The existing release record states that the deployed entry page, lobby UI, manifest, service worker, precache manifest and production JavaScript bundles were fetched successfully on 18 December 2026. A fresh fetch from this sandbox was blocked by DNS resolution, so that earlier deployment evidence is not represented as a new live-browser test in this review.

## Existing gameplay and multiplayer evidence

`FINAL-VERIFICATION-REPORT.md` in the supplied archive records the following previous release checks (these were not re-executed in this sandbox):

- Unit tests: 777/777 passed.
- Gameplay E2E: 96/96 checks passed across survival/save-load, Arena, mobile/PWA and layout scenarios.
- Co-op E2E: t1–t5 and t7–t11 passed; t3 passed on rerun after one transient failure.
- Co-op t6 did not complete within its 290-second command limit; 27 checks passed, and the fifth-player refusal was separately checked.
- Manual WebRTC test connected two browser contexts on one machine and verified offer/answer, connection, shared state, chat and kick.

Interpretation: the two-context WebRTC check is not proof of internet-wide connectivity, separate-network NAT traversal, or real-world voice quality. The t6 timeout remains an incomplete four-player E2E run, not a pass.

## Team 7 architecture and security assessment

- The Pages game is static; it does not secretly provide a globally hosted multiplayer backend.
- Room/profile matchmaking requires an optional signaling server that the project owner self-hosts. Direct/manual WebRTC linking remains a separate connection path.
- Default public ICE configuration is STUN-only. Restrictive NAT/firewall combinations may require a separately operated TURN relay; no paid TURN dependency is introduced or promised.
- The server's tests cover host-only room controls, room membership boundaries, authentication, malformed/oversized messages, rate limits, profile impersonation protection, reconnect grace and cleanup.
- The cooperative client documents host-authoritative shared progression and keeps local single-player independent of an online session.
- Multiplayer across separate physical networks, real microphones/speakers, TURN-required networks and device sleep/reconnect behavior remain unverified.

## Not verified / remaining limitations

1. No separate physical machines or separate internet connections were available for a live multiplayer acceptance test.
2. Real microphone/speaker behavior and mobile browser microphone permission UX were not tested.
3. STUN-only connectivity is not universal; a TURN relay may be needed for some NAT/firewall combinations.
4. The complete four-player co-op E2E suite did not achieve a clean full run in the existing recorded evidence (t6 timed out).
5. Windows 11, physical Android/iOS devices, Safari, real GPU performance, PWA installation prompts and real-device offline reload were not independently tested in this review.
6. The uploaded archive's local frontend dependency installation could not complete in this environment; local typecheck/lint/Vitest/build were therefore not repeated. The current GitHub CI and deploy workflows did complete those checks successfully for current `main`.
7. A successful static deployment does not establish that every world region, mission, NPC, science chain or save migration has been exhaustively playtested.

## Reproduction commands

Use Node.js `22.22.2+` within major version 22 (or `24.15.0+`) and npm 10+:

```powershell
npm ci
npm run check:integrity
npm run typecheck
npm run lint
npm test
npm run test:server
npm run build
```

Optional browser acceptance (requires Playwright and Chromium installed separately):

```powershell
npm run test:gameplay
npm run test:coop-e2e
```

Optional signaling service:

```powershell
npm run server
```

Configure a publicly reachable secure WebSocket URL through `VITE_EMBERWAKE_SERVER` at build time or the in-game server setting. A self-hosted service must be secured and maintained by its operator. Do not put private credentials in the public client bundle.

## Final Team 7 disposition

The uploaded source already contains the Team 7 integration, optional cooperative server, security tests, QA scripts and GitHub Pages release workflows. The additional local server test and source-integrity checks passed. The current public repository's CI and deployment runs also passed. No unverified source rewrite was applied. Remaining acceptance gaps are explicitly listed above; the game should be described as **deployed and CI-verified, with multiplayer and physical-device limitations**, not “100% complete” or “bug-free.”
