# Team 7 integration handoff for Team 2 (characters)

Read together with [TEAM7_CHARACTER_HANDOFF.md](TEAM7_CHARACTER_HANDOFF.md) (the original character APIs) and
[TEAM2_FINAL_COMPLETION_REPORT.md](TEAM2_FINAL_COMPLETION_REPORT.md).

## What changed that touches shared code
| File | Change |
|---|---|
| `src/multiplayer/DuoProtocol.ts` | optional `look?: LookWire` on `hello` and on roster entries, validated by `isLookWire` |
| `src/multiplayer/net/CoopNetwork.ts` | `NetPeer.look`, identity may carry `look`, new `refreshIdentity()` (resends `hello`) |
| `src/multiplayer/MultiplayerModule.ts` | sends the local look, stores each remote's look, relays it through the host roster, re-announces it when the player customises (checked at most every 400 ms) |
| `src/multiplayer/RemotePlayerAvatar.ts` | `setLook(look, name, outfitColor)` |
| `src/comms/CommsModule.ts` | new event `npc:spoke` `{ id, text, topic, bond }`, emitted when each villager dialogue line appears |
| `src/expansion/CreatureVisualModule.ts` | listens to `npc:spoke` for lip-sync and expression |
| `src/character/lod.ts`, `CharacterModule.ts` | adaptive threshold tied to the engine floor, `graphics` dependency |
| new: `src/character/appearanceWire.ts`, `dialogueFace.ts` | pure helpers (no Three.js, no DOM) |

## Rules for the integrator
1. **Protocol compatibility.** Keep `look` optional. Never reorder the 13 slots; to add one, append it and keep accepting
   shorter arrays. Do not send new packet *types* to peers of unknown version: `parseDuoPacket` returns null for unknown
   types and a peer that sees more than 50 invalid packets drops the sender. Additive fields on existing packets are safe.
2. **Identity source.** The local look comes from `CharacterApiToken` (`appearance`), resolved lazily, so the multiplayer
   module works when the character module is absent (then no look is sent and the old outfit-colour behaviour applies).
3. **Remote avatars own their skin, hair, iris and outfit materials**, so `setLook` can recolour one avatar without
   affecting another. Dispose through `RemotePlayerAvatar.dispose()`; tests assert the shared geometry/material/texture
   caches are empty afterwards.
4. **Dialogue.** Anything that wants a villager to speak with a moving mouth emits `npc:spoke` (the id must be a villager
   id drawn by `CreatureVisualModule`). Culled or distant villagers are intentionally skipped. The simulation never reads
   the face state.
5. **Quality.** Do not add tiers: the engine publishes `low`, `medium`, `high`; character `ultra`/`cinematic` exist only
   on the character side and are reached by explicit setting. If the engine floor `MIN_RESOLUTION_SCALE` changes, the
   character threshold follows it automatically.
6. **Network service.** Team 7 multiplayer work that replaces `CoopNetwork` must keep calling `getIdentity()` for the
   look and must expose a way to resend `hello` (the equivalent of `refreshIdentity()`).

## Verify after merging
```
npm ci && npm run check:integrity && npm run typecheck && npm run lint && npm test && npm run build
npx vite preview --port 4173          # in another terminal; needs `npm i --no-save playwright` + a Chromium
E2E_URL=http://localhost:4173 node scripts/coop-e2e/t12-look-sync.mjs        # two clients
T12_LIGHT=1 T12_CLIENTS=3 E2E_URL=http://localhost:4173 node scripts/coop-e2e/t12-look-sync.mjs   # three clients
```
On a software-rendered or single-core machine add
`E2E_EXTRA_ARGS="--use-gl=angle --use-angle=swiftshader --enable-unsafe-swiftshader --ignore-gpu-blocklist --enable-webgl"`.
Expected: all `t12` checks PASS and no console errors.
