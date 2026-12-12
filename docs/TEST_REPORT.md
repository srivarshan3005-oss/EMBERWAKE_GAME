# EMBERWAKE v0.6.1 — Test and Verification Report

## Environment

- Date: 2026-12-12 (Asia/Kolkata).
- Runtime: Node.js v22.16.0, npm 10.9.2.
- Global TypeScript parser/transpiler: TypeScript 5.8.3.
- Project lockfile expects TypeScript 6.x, Vite 8.x, Vitest 5.x and the listed lockfile dependency versions.
- The local `node_modules` tree is partial/inconsistent; `npm ls --depth=0` reports invalid and extraneous packages.

## Results

| Check | Result | Details |
|---|---|---|
| TypeScript parser/syntax audit | PASS | 163 `.ts` files across `src/` and `tests/` (126 source files, 37 test/helper files), 20,880 lines; zero parser diagnostics. |
| Local import path audit | PASS | Zero unresolved relative or `@/` source/test imports in the static AST path scan. |
| Focused multiplayer integration type-check | PASS (limited) | `tsc` with temporary minimal ambient stubs checked the new multiplayer module and directly modified gameplay/interaction integration files. This is not the full project typecheck; stubs are not shipped. |
| Duo protocol runtime checks | PASS (focused) | 15 dependency-free Node assertions exercised manual signal validation, packet validation, action allowlisting, remote-position plausibility and packet/chunk bounds. This is not the Vitest suite or a WebRTC connection test. |
| Gameplay/progression runtime harness | PASS | 243 dependency-free assertions: resource gathering/inventory, crafting, construction, save restoration, seed propagation/reset, 43 technologies, seven era transitions and settlement Town/Borough progression. |
| New construction work-progress event | IMPLEMENTED, NOT TESTED in Vitest | `structure:workProgress` event emitted by construction work; a corresponding Vitest assertion was added, but the full test suite could not run. |
| `npm ci` | BLOCKED | Installation did not produce a valid dependency tree. The partial `node_modules` reports invalid and extraneous packages. |
| `npm run typecheck` | BLOCKED | The full project command cannot resolve required `node` and `vite/client` type declarations from the incomplete installation. |
| `npm run lint` | NOT RUN | Required dependency tree incomplete. |
| `npm test` | NOT RUN | The committed Vitest suite, including the new protocol tests, was not executed as a suite. |
| `npm run build` | NOT RUN | No full Vite production build is claimed. |
| Browser/Playwright test | NOT RUN | No live browser session was executed. |
| WebRTC host/guest browser test | NOT RUN | No two-tab or two-device offer/answer session was established in a browser. |
| Two-device/two-network multiplayer test | NOT RUN | Required before Duo can be marked IMPLEMENTED AND TESTED. |
| Windows 11 laptop test | NOT RUN | Not executed on the target laptop. |
| RTX 3050 performance measurement | NOT RUN | No FPS/frame time/draw calls/memory measurements recorded. |
| GitHub Pages deployment | NOT DEPLOYED | No push was made and the target public URL was not verified. |

## Multiplayer-specific evidence and limitations

The source now contains a versioned manual signaling format, validation for incoming messages and supported actions, two-peer WebRTC setup, remote avatar snapshots, heartbeat/ping state, host execution of supported E-key resource/structure actions and bounded shared-state chunk transfer. The guest receives a separate local save slot so its offline slot is not intentionally used as the Duo session slot.

The committed Vitest file `tests/multiplayer/duo-protocol.test.ts` contains five protocol test cases. Those tests were **not run** because Vitest could not be installed correctly. The focused protocol assertions performed using the globally available TypeScript transpiler are separate checks. No live RTCPeerConnection exchange was performed.

The shared gameplay subset is not the whole RPG: every inventory/menu/research/consumable/revival/NPC command, every survival vital and all progression screens are not fully synchronized. Host authority exists only for the supported allowlisted interactions. Peer-to-peer authority is not cheat-proof. No TURN relay exists; STUN cannot guarantee a route through restrictive NAT/firewalls. Manual SDP/ICE signaling must be shared out of band.

## Reproduction commands on Windows 11

From the project root after installing Node.js 22 LTS and npm 10+:

```powershell
npm ci
npm run typecheck
npm run lint
npm test
npm run build
```

For Duo, follow `docs/multiplayer/DUO_COOP.md` on two separate devices and networks, then record whether the direct peer connection succeeds and whether host-authoritative actions/snapshots are reflected on both clients.

No full-suite, production-build, browser, two-device, Windows 11, performance or public-deployment success is claimed in this report.


## v0.6.1 repair-pass status (2026-12-12, Asia/Kolkata)

The supplied message described a separately generated file named `EMBERWAKE-v0_6_0-FIXED-COMPLETE.zip`; that file was not attached in this workspace, so its claimed 374-test and browser results could not be independently inspected. This report instead describes the source checkpoint actually available and modified for v0.6.1.

Applied source repairs: the profile-name autocomplete attribute now uses `setAttribute`; service adapters no longer rely on captured `thisModule` aliases; the `GameEvents` declaration merge has a narrowly scoped lint suppression with explanation; the data-integrity test expects the seven real milestone source eras (Industrial is the result of the Industrial Age technology, not a separate milestone); the foundation dependency fixture includes Climate; and a noisy timing/console statement was removed from the long-running civilization test. Vitest defaults use 15-second test/hook timeouts while tests with explicit longer timeouts retain their overrides. The browser smoke script now targets the current menu labels and intro skip affordance.

The current pass also adds a dependency-backed `check:integrity` command that checks required project files, local TypeScript imports, relative Markdown links, package/lockfile version consistency, and accidental `.env` files. It is included in `npm run verify` and CI. It can only be fully executed after `npm ci` succeeds.

The complete package-manager install did not complete successfully in this environment; the existing `node_modules` directory is partial and cannot be used to claim project typecheck, ESLint, Vitest, or Vite production build success. No fresh browser smoke run, Windows 11 laptop run, two-device WebRTC test, or public Pages deployment was completed here. See `docs/EMBERWAKE-v0.6.1-REPAIR-REPORT.md`.


### v0.6.1 integrity script execution

`npm run check:integrity` — **PASS** using the globally available TypeScript 5.8.3 parser (temporarily linked for this isolated source audit): 163 TypeScript source/test files under `src/` and `tests/` parsed; 0 syntax diagnostics; 701 relative/`@/` local import references resolved; 36 Markdown files examined; 1 local Markdown link checked; 0 missing required files, broken links, unresolved imports, package/lock version mismatches or accidental `.env` files. The current project tree has 164 TypeScript-family files and 20,744 lines when the root `vite.config.ts` is included (126 source files / 15,541 lines; 37 test/helper files / 5,183 lines). `node --check scripts/check-project-integrity.mjs` and Python bytecode compilation of `scripts/smoke.py` also pass. These checks are not substitutes for the package-locked TypeScript 6 typecheck, ESLint, Vitest suite, Vite build or browser smoke. The prior dependency-free 243 gameplay/progression assertions and 15 protocol assertions were re-run successfully from the retained focused harnesses; they do not execute the Vitest suite or a live WebRTC session.
