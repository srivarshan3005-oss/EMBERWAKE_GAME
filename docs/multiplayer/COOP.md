# EMBERWAKE cooperative play, communication and voice (v0.8.0)

Up to **four players** explore, build, research and revive humanity together. Everything is optional: **offline single-player always works**
with no network, no server and no microphone. This document replaces the "two peers only" limits in `DUO_COOP.md` (kept for history).

## Ways to play together

| Mode | Needs | Notes |
| --- | --- | --- |
| **Online room** | The optional self-hosted server in `server/` | 6-character room code, up to 4 players, friends, invitations, online status, public room list, automatic reconnect, data-relay fallback. |
| **Direct link** | Nothing (no server) | Copy/paste connection text (as in v0.6.x). Repeat to invite up to 3 guests. |
| **Local testing** | `npm run dev:coop` | Server + Vite together; open two tabs. |

GitHub Pages serves only the static frontend. The server is separate, free, dependency-free Node code (`server/README.md`), so a
Pages deployment can still offer rooms/friends by pointing players at a server you host (`?server=wss://…`, the Co-op panel, or the
`EMBERWAKE_SERVER_URL` repository variable). With no server configured the Pages build offers offline play and Direct Link co-op.

## Architecture

```
src/multiplayer/
  DuoProtocol.ts          versioned, strictly validated packets (v1 packets unchanged; co-op packets are additive)
  net/ServerConfig.ts     server URL resolution, stored profile credentials, ICE server handling
  net/SignalingClient.ts  authenticated WebSocket to the server, auto-reconnect, typed events
  net/PeerLink.ts         one RTCPeerConnection + data channel; manual or trickle signaling; ICE restart
  net/CoopNetwork.ts      multi-peer star topology (guests ↔ host), hello/heartbeat/rate-limits, room reconcile,
                          WebRTC → room-relay fallback, reconnection, status aggregation
  net/VoiceChat.ts        real WebRTC voice, one audio connection per pair, signaled over the game link
  coop/CoopMissions.ts    host-authoritative cooperative missions (pure, unit-tested)
  coop/MarkerStore.ts, Markers.ts   shared pings / resource markers (pure store + three.js renderer)
  coop/GuestProxies.ts    routes a guest's crafting/research/placement/block-building UI to the host
  coop/CoopUi.ts          lobby/session panel (. Period), HUD, chat, voice and audio settings, friends
  MultiplayerModule.ts    glue to the game: sync, host-run actions, missions, markers, chat, voice, offline fallback
src/comms/                humanity communication: event→message rules, NPC dialogue, feed + log (U)
src/audio/                procedural environment/event/NPC audio engine (no asset files)
server/                   optional cooperative backend (rooms, signaling, relay, profiles, friends)
```

**Authority.** The host's browser owns the shared world (gameplay state, villagers/civilization, quests, stockpile, voxel blocks).
Guests send *requests*; the host validates range and position against the guest's replicated avatar, executes them against the real
gameplay systems and replicates the result (bounded chunked snapshots). This is cooperative integrity, **not anti-cheat**: a guest
controls its own movement snapshots. Inventory and stockpile are **shared** by design in co-op.

**Topology.** Star: every guest has one data link to the host; the host relays other players' movement (`psnap`), chat, markers, roster,
and voice signaling. Voice is a full mesh (a dedicated audio connection per pair of players) negotiated through those links.

**Transport fallback.** WebRTC is tried first. If a direct link is not open after 10 s (or fails), the room's data relay on the server
carries game data automatically; the UI labels the link `room relay`. Voice needs a direct link and is reported as unavailable otherwise.

**Reconnection.** The signaling client reconnects with backoff and the server holds a dropped member's slot for 60 s. Broken peer
connections attempt ICE restart through the server; failing that the relay takes over; a returning guest receives world-start,
shared state, missions, markers and roster again. If the host is gone the guest keeps playing offline with the last synced world
and the game says so.

## What is shared

| Area | How |
| --- | --- |
| Players | Identity (name, outfit colour, stable server profile id), roster with link type/ping/mic, avatars with movement interpolation. |
| Exploration | New regions found by any player are added to the shared map; announcements credit the discoverer. |
| Resource discovery | Ping (/ Slash) at what you look at; a resource node becomes a labelled marker visible to everyone. |
| Gathering, harvesting, refuelling, clearing, demolishing | Existing E-key actions, host-validated (v0.6.x), now attributed to the acting player. |
| Crafting, research, experiments, structure placement | Guest UI calls are validated locally then executed by the host at the guest's position against the shared inventory. |
| Building | Blueprint structures (`place`) and voxel blocks (`block-place` / `block-remove`; block state is part of the shared snapshot). |
| Missions | Host-generated cooperative objectives (gather, craft, build, harvest, research, discover, explore, welcome new villagers); per-player contribution; reward items into the shared inventory. |
| Settlement / world events | Host announcements to everyone: research, eras, settlement growth, new villagers, quests, diplomacy, disasters. |
| NPC talk | Talking to a villager (E) is routed to the host so friendship effects land in the shared world. |
| Human revival | `humanity:revived` event (for revival mechanics) and new-villager events produce revival announcements and count toward "Welcome the Awakened". The base game has no separate revival mechanic yet. |

## Humanity communication (works offline)

* **Event feed + log (U):** real simulation events become messages from the people of the world (research, discoveries, settlement growth,
  new villagers, quests, diplomacy, trade, weather events, famine reports). Kinds: NPC, settlement, research, mission, revival,
  discovery, community, trade, diplomacy, event, system, chat.
* **NPC dialogue:** every villager near you is talkable (E). Lines are composed from that villager's real needs, job, traits, bond with
  you, the hour, weather, open missions, recent research and settlement size — not from a fixed script. Conversations are cooldown-limited
  and build friendship.
* **Co-op chat (Enter)** with rate limits and sanitising; **pings (/ Slash)**; host announcements are delivered as `comm` packets.

## Voice

Real WebRTC audio, not an icon. Microphone permission is requested only when you enable it. Features: mute/unmute (' Apostrophe), push-to-talk
(hold ' Apostrophe), whole-party or nearby-only (distance-attenuated) speaking, input/output device selection (output selection only where the
browser supports `setSinkId`), per-player link state, speaking indicators, game-audio ducking while someone talks, and explicit error
messages for denied permission, missing/occupied microphone, unsupported browser, insecure context and failed links. Requires HTTPS or
localhost. Behind strict NATs add a TURN server (Session → Advanced network options, or `EMBERWAKE_ICE_SERVERS` on the server).

## Audio

`src/audio/AudioEngine.ts` synthesizes everything with Web Audio (no files, nothing to license): wind, water (near shores), rain,
foliage, birds by day, crickets at night, gathering/craft/build effects (gathering near you is panned in stereo), research,
discovery, mission, revival and alert stingers, join/leave/chat/ping cues, and per-NPC pitched speech blips (optional browser speech
synthesis). Volumes (master, environment, effects, people), mute and the NPC-speech option persist in `localStorage`.

## Controls

| Key | Action |
| --- | --- |
| `Y` | Co-op panel (session, players, missions & pings, voice & audio, friends) |
| `Enter` | Chat |
| `X` | Mic mute/unmute, or hold for push-to-talk |
| `Z` | Ping / shared marker (kind selectable in the panel) |
| `U` | Communications log |
| `E` | Interact / talk to nearby villagers |

Touch devices use the on-screen HUD buttons (mic, chat, ping, co-op).

## Security model (what is and is not protected)

* **Host-authoritative, not anti-cheat.** The host's browser owns the shared world. Guests can only *request* actions; the host checks the request
  shape, rate (8/s), that the position matches the guest's latest replicated avatar, and then runs the game's own range/tool/cost rules. A guest
  still controls its own movement snapshots and a malicious *host* controls everything. Do not use this for competitive play.
* Guests cannot execute host-only packets: forged `world-start`, `missions`, `comm`, `roster`, `markers-sync`, `kick`, `action-result` and
  `shared-state-chunk` packets sent to a host are ignored (covered by `t10-authority-explore`). Sender identity (chat name, marker owner, relayed
  movement, voice signaling origin) always comes from the authenticated link, never from packet fields.
* **Server:** every message is parsed defensively, size-limited (64 KB frames, 16 KB relay, 3 MB/s, 300 msgs/s), room codes/ids are validated, only the
  host may change or kick, kicked profiles are banned from the room, rooms are scoped (signaling/relay only reach members of the same room), stale
  rooms/slots expire, profile creation is throttled per address and capped, secrets are stored only as SHA-256 hashes. The server does **not**
  validate gameplay and offers no TLS by itself unless you provide a certificate (use a reverse proxy for `wss://`).

## Verification status (honest)

Dependency installation was **not possible** in the build sandbox: `npm ci` failed with `ENOTFOUND registry.npmjs.org` and `--offline` failed with
`ENOTCACHED` (no network, empty npm cache; `three`, `vite`, `vitest`, `eslint` are not installed anywhere on the machine). Therefore these project commands
were **not run**: `npm ci`, `npm run typecheck`, `npm run lint`, `npm test` (real Vitest), `npm run build`, `npm run verify`.

What *was* run:

| Check | How | Result |
| --- | --- | --- |
| Server tests | `npm run test:server` (Node built-in runner) | 21 passed, 0 failed |
| Project integrity | `node scripts/check-project-integrity.mjs` (with a resolvable `typescript`) | 0 failures, 0 parser diagnostics |
| Type check | `tsc` with the project's flags, but with `three`/`vitest` stubbed as `any` | no errors in comms/audio/multiplayer/input/gameplay/builder files (not the real `npm run typecheck`) |
| Unit tests | the project's Vitest files executed through a small ad-hoc runner (not Vitest) | existing suites unchanged vs. the original archive; new co-op/comms/audio suites pass |
| Real-browser game scenarios | the **real game sources** bundled with esbuild and a **minimal no-render stand-in for three.js** (`scripts/coop-e2e/shim`), driven in headless Chromium through the real UI | 11 scenario files, 188 checks (187 on the full run + 1 assertion re-run after fixing a test timing race), see below |

The stand-in renderer means WebGL rendering, real three.js behaviour, the Vite production build and GitHub Pages hosting itself were **not** exercised.
Game logic, DOM UI, input, WebRTC, WebSocket, Web Audio (running context), fake microphone and the cooperative server were all real.

Browser scenarios (`scripts/coop-e2e/`): single-player boot/move/panels (11) · host+guest via the UI (7) · positions, chat, pings (14) · gather/craft/research/
structure/block sync, flood and stamina refund (18) · missions, announcements, NPC dialogue via focus+E, ambient audio (28) · four players: roster, avatars,
chat, pings, shared state, 6-pair voice mesh, graceful leave, rejoin, silent-client loss, full-room refusal (29) · voice keys, push-to-talk, denied mic,
signaling drop, broken peer link, relay-only play, host loss with offline fallback (27) · listener/DOM/audio-context leaks and dispose (9) · every panel tab,
friends, invitations, presence (19) · forged host packets, identity spoofing, out-of-range actions, shared exploration (14) · direct-link flow without any
server and host kick/ban (12).

Run them yourself against the real build (needs network once for dependencies):

```bash
npm ci
npm i -D playwright && npx playwright install chromium     # not added to package.json on purpose
npm run test:coop-e2e                                      # builds, serves `vite preview`, runs every scenario
# or against an already served build:  E2E_URL=http://localhost:4173 node scripts/coop-e2e/run.mjs t6
# fallback with the stand-in renderer:  node scripts/coop-e2e/build-shim-site.mjs 4180 &  E2E_URL=http://localhost:4180 node scripts/coop-e2e/run.mjs
```

**Still unverified:** the real `npm ci`/typecheck/lint/Vitest/build pipeline; real GPU rendering and avatar/marker visuals; real microphones and speakers
(a fake audio device was used; audible output was not heard); TURN-requiring networks and two devices on different networks; touch controls; browsers other
than Chromium; long sessions and four players on a world far from spawn; GitHub Pages deployment itself (the workflow change is a two-line env addition).

## Acceptance checklist for a human

1. `npm ci && npm run verify && npm run test:server && npm run test:coop-e2e`.
2. `npm run dev:coop`; two real tabs; play a few minutes: gather, craft, build, ping, chat, mission.
3. Two devices over HTTPS with the server behind `wss://`; add a TURN server for strict NATs; confirm voice both ways with real headsets.
4. Stop the server mid-session: direct links keep working; stop the host: guests continue offline.

## Known limits

* Host-authoritative, not anti-cheat; the host leaving ends the room (no host migration).
* Four players maximum. Shared snapshots are bounded (~740 KB); very large worlds may stop syncing and the panel says so.
* The inventory/stockpile are one shared pool in co-op; per-player inventories are not implemented. Mission credit for crafting/research goes to whoever queued it last.
* Voice needs a direct WebRTC path; there is no media relay. A TURN server (coturn) is the standard fix and is configurable.
* Connecting to a server that is unreachable stops after 3 attempts (press *Save & connect* to retry).
* The server stores only profiles and the friend graph; friends are by friend code (no email/OAuth accounts).
