# Claude Team 5 — Final Test Report

Run in the Team 5 sandbox on branch `team5/narrative`. Node 22. All numbers below are from real command output.

| Command | Result |
|---|---|
| `npm run check:integrity` | `parserDiagnostics: 0`, `failures: []` |
| `npm run typecheck` | no errors |
| `npm run lint` | no errors, no warnings |
| `npm run test` | **82 files, 853 tests passed, 0 failed** (baseline 781; +72 in `tests/narrative`) |
| `npm run build` | succeeded (tsc + vite). Only the existing chunk-size warning |
| `npm run verify` | passed end to end (integrity, typecheck, lint, test, build) |

## Not run
| Item | Why |
|---|---|
| `npm run test:coop-e2e` (11 scenarios) | Needs Playwright and Chromium. `npm i --no-save playwright` worked, but `npx playwright install chromium` failed: download blocked by the sandbox network allow-list. Runner result: **0 checks run**. These are *not* passes. |
| `npm run test:gameplay` (4 scenarios) | Same reason, same result. |
| Real two-client / WebRTC co-op | Not possible without a browser. |
| Mobile / touch / visual review | No browser, no device. |
| Physical Android | None available. |

`package.json` and `package-lock.json` were restored after the Playwright attempt (`git status` clean for them).

## What the new tests cover (`tests/narrative/final.test.ts`, 41 tests; earlier `narrative.test.ts` has 31)
- **Kairo tree:** well-formed; entry follows real quest stage; choices resolve the quest with the same consequences as the journal; cannot decide twice; options disable if the quest was resolved elsewhere.
- **Protocol:** `isSharedAction` accepts/rejects (bad op, empty or oversize id, bad characters, extra keys, wrong types); `dialogue-view` packet limits (text size, choice count, negative rev, wrong type).
- **Host validation:** proximity, unknown op, malformed choice, stale/replayed revision, gated/unavailable choices, walking away, independent sessions, once-only reward claimed by one actor only, guest system cannot mutate, quest accept/choose checked against real state and not repeatable, companion ownership, session cap.
- **Rewards:** authored reward per site, paid once, ledger survives save/load, generic reward, guest-found sites discovered by the host.
- **Companions:** follow a guest, catch up when far or stuck, healer uses a real herb with cooldown, no herbs means no invented medicine, food sharing, predator guard stance and warning, chatter rate limit.
- **Routines:** evening gathering with a weekly rest day, no directive at work hours, named characters have several blocks and none at work hours.
- **Saves:** v1 migration to v2, full round trip, 9 kinds of garbage input never throw, mixed-validity data keeps valid parts, companion repair, world save + narrative save round trip with no repaid rewards.
- **Wire flow (in-process):** real JSON packets through `parseDuoPacket` for a host and a guest: full conversation, consequences reach the guest by snapshot, guest never mutates locally, tampered packets dropped, replay rejected, mission decisions executed once, guest can open Kairo's reflection.

## Defects found and fixed during testing
1. `setCompanion` was callable on a guest (found by the "guest never mutates" test). Now guarded.
2. The tracker, which holds the Reflect button, could hide after Kairo's arc ended. Now stays visible once the Humming Stone is found. (Found by review; **no automated test**, DOM not covered.)
3. One test I wrote originally ended in `|| true` and could not fail; replaced with real assertions.

## Caveat on test strength
The co-op tests exercise our validators and the host logic. They do not exercise `MultiplayerModule`'s transport, rate limiter or chunked snapshots. The `narrative` section was added to the shared snapshot but the snapshot-size limit was not stress-tested.
