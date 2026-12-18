> **Superseded in v0.8.0:** sessions now support up to four players, an optional self-hosted server, voice, chat, friends and cooperative missions. See [`COOP.md`](COOP.md). The text below documents the original v0.6.x two-peer design and remains accurate for the *Direct Link* method.

# EMBERWAKE Duo Co-op (experimental)

## Current scope

Duo is a best-effort, two-peer browser session layered over the existing offline-first single-player world. It uses a WebRTC `RTCDataChannel` and manual offer/answer exchange; it does not use an application server, matchmaking, user accounts, or a paid backend. The host has authority over the supported shared E-key gameplay actions. A guest action request must be close to the latest movement snapshot received by the host (and that snapshot must be recent); the host uses the replicated position for the real gameplay proximity check rather than trusting the request coordinate alone. This is a basic cooperative integrity check, not anti-cheat: a peer still controls its own movement snapshots. The guest's own survival vitals remain local. Host snapshots replicate the world seed/time/discoveries, gameplay inventory/resources/construction/crafting/farming/science/settlement state, civilization simulation, and settlement stockpile.

The currently supported peer actions are gathering resource nodes and interacting with supported gameplay structures (building work, refueling, crop planting/watering/fertilizing/harvesting/clearing, and demolition). Other UI systems, consumables, research menus, revival systems, NPC commands, and all progression screens are not yet a complete shared-authority multiplayer implementation. Treat those as local or incomplete until a future version explicitly synchronizes them.

## Host setup

1. Open the game through HTTPS or `http://localhost`.
2. From the title menu, choose **Duo Co-op · 2 Players (Experimental)**.
3. Set a player display name and optional world seed.
4. Select **Create host invitation** and wait for ICE gathering to finish.
5. Copy the full Host invitation text and send it privately to exactly one guest.
6. Wait for the guest to return an Answer. Paste it into **HOST · PASTE GUEST ANSWER** and select **Apply guest answer (host)**.
7. When the panel shows **CONNECTED**, select **Start shared journey (host)**.

## Guest setup

1. Open the same game version through HTTPS or `http://localhost`.
2. From the title menu, open **Duo Co-op · 2 Players (Experimental)**.
3. Paste the host invitation into **GUEST · PASTE HOST INVITATION**.
4. Select **Join using host invitation**.
5. Copy the generated Guest answer and return it to the host.
6. Wait for the host to apply the answer and start the shared journey.

The invitation and answer contain WebRTC connection metadata, including ICE candidates. Only share them with the person you intend to connect to. The game does not authenticate peer identities. The browser's WebRTC data channel uses DTLS encryption, but peer-to-peer does not provide server-authoritative anti-cheat protection.

## Connectivity and privacy limitations

- WebRTC requires a secure context (HTTPS) or localhost.
- The current build uses a public STUN server as a best-effort ICE discovery aid. There is no TURN relay. Some NAT, firewall, campus, mobile carrier, or enterprise networks will not permit a direct peer connection.
- Manual signaling requires exchanging large text blocks out-of-band. There is no matchmaking, public room list, or invitation service.
- A peer-to-peer host can tamper with its local state. Do not use this as a competitive or ranked multiplayer architecture.
- This prototype is designed for two players only. No Squad, public world, or more-than-two-player mode is enabled.
- Shared state is replicated in snapshots; this is not a transactional database. Do not treat it as suitable for competitive or lossless persistent online progression.

## Local saves

The host continues to use the selected local save slot. The guest uses a separate `duo-<seed>-<host-id>` local slot when joining so that a pre-existing offline save is not overwritten. When the guest leaves and returns to the title menu, the previous local save slot selection is restored. Browser storage can still be cleared by the browser or user; this is not cloud saving.

## Verification

The repository includes five Vitest protocol cases for signaling, packet bounds, action allowlisting and movement-position plausibility. The project still requires dependency installation, complete TypeScript/Vitest/lint/build checks, in-browser two-tab testing, and a two-device/two-network test before this feature can be labelled **IMPLEMENTED AND TESTED**. Until those tests have been executed, Duo remains **IMPLEMENTED, NOT TESTED** at integration level.


## Acceptance checklist before calling Duo tested

Run with two genuinely separate client devices and, separately, two different networks. Record browser/OS versions, whether the host offer/guest answer exchange completed, ICE and data-channel connection states, measured RTT as reported by the app, player movement visibility, gathering/building synchronization, guest save-slot isolation, disconnect/leave behavior and any browser console errors. A second tab on the same device is only a preliminary smoke check. If the peer connection fails, record the network context; the current client intentionally has no TURN relay, so some NAT/firewall combinations cannot connect directly.
