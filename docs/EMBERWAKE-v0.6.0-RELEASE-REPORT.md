# EMBERWAKE v0.6.0 — Experimental Duo Co-op Release Report

## Release identity

- Project: EMBERWAKE — Rise of Civilization
- Version: 0.6.0
- Base: v0.5.0 project derived from the supplied v0.3.2 checkpoint
- Release type: experimental networking and shared-interaction integration milestone
- Distribution: complete source ZIP; no `node_modules`, temporary type-check stubs, local saves or runtime caches

## Main implementation

### 1. Manual two-peer WebRTC connection

Added `src/multiplayer/MultiplayerModule.ts`, `DuoProtocol.ts`, `MultiplayerContract.ts` and `RemotePlayerAvatar.ts`. The host creates an offer, guest applies it and returns an answer, and host applies that answer. The transport uses one `RTCPeerConnection`/data channel, so the exposed limit is two peers. Connection status includes offline, connecting, connected, reconnecting, disconnected and failed. There is no signaling backend, matchmaking or TURN relay. A public STUN server is a best-effort connectivity aid only.

### 2. Remote player representation

The peer sends compact movement snapshots and the other client interpolates a separate avatar using the existing procedural `PlayerAvatar`. This is not a detailed rigged human model or complete animation pipeline.

### 3. Limited host-authoritative shared interaction

The guest can request a defined allowlist of nearby E-key resource and structure actions. The host requires a recent remote movement snapshot, checks the request location against it, then validates and performs the action through the existing `GameplayApi`; successful state changes trigger bounded serialized shared-state transfer. Supported actions include gathering and selected construction/farming interactions. This is not full synchronized RPG state: research/menu flows, consumables, dedicated revival and NPC commands, all player vitals and every progression screen are not fully replicated.

### 4. Solo save isolation

A guest session uses a separate local save slot keyed to the session seed/host identity and restores the prior active solo slot when leaving. This is browser-local persistence, not a cloud save.

### 5. Protocol validation

Incoming messages have a version, size bounds, finite numeric ranges, bounded text, action allowlisting and shared-state chunk dimensions. The host applies rate limits and validates interaction range through the game API. This reduces malformed input risk but does not make P2P host state trustworthy or cheat-proof.

## Feature status

| Feature | Status |
|---|---|
| Existing offline single-player systems | IMPLEMENTED, NOT TESTED as a full browser journey |
| Two-peer WebRTC offer/answer source integration | IMPLEMENTED, NOT TESTED |
| Remote avatar snapshot source integration | IMPLEMENTED, NOT TESTED |
| Supported shared E-key actions and snapshot transfer | IMPLEMENTED, NOT TESTED |
| Dedicated save slot for guest Duo session | IMPLEMENTED, NOT TESTED |
| Shared research menus, consumables, all vitals, revival/NPC commands and all progression screens | PARTIALLY IMPLEMENTED / NOT IMPLEMENTED as synchronized multiplayer |
| Squad/public matchmaking/competitive servers | NOT IMPLEMENTED |
| Full detailed rigged human avatar and complete character creator | NOT IMPLEMENTED |
| Two-device/two-network real multiplayer proof | NOT TESTED |
| Production build and public GitHub Pages release | BLOCKED / NOT DEPLOYED |

## Verification

- 163 TypeScript files and 20,880 lines parsed with zero syntax diagnostics using the available global TypeScript parser.
- Static local-import scan found zero unresolved relative or `@/` imports.
- Focused temporary-stub TypeScript check passed for the newly added multiplayer code and directly modified integration files; this is not the full project typecheck.
- 15 focused, dependency-free protocol assertions passed for manual signaling, packet validation, supported-action allowlisting, transfer bounds and the replicated-position plausibility guard. The added Vitest protocol suite has not been executed.
- 243 dependency-free gameplay/progression runtime assertions passed.
- npm dependency installation remained incomplete/inconsistent. Full typecheck, lint, Vitest suite, production build, in-browser two-tab test, two-device test, Windows 11 test and GPU performance test were not run.
- No public repository push or GitHub Pages deployment was performed or verified.

See `docs/TEST_REPORT.md` for the detailed evidence matrix and `docs/multiplayer/DUO_COOP.md` for setup/acceptance steps. This release is an experimental integration candidate, not a claim of a finished AAA game or proven online multiplayer.
