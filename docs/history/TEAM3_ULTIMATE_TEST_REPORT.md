# Team 3 ultimate — test report

Environment: Linux sandbox, Node v22, no GPU, **no browser binary**.

## Commands executed
| Command | Result |
|---|---|
| `npm run check:integrity` | OK, 0 failures |
| `npm run typecheck` | OK |
| `npm run lint` | OK |
| `npm test` | **85 files, 841 tests, all passed** (previous round: 83 / 814) |
| `npm run build` | OK (pre-existing chunk-size warning) |
| `npm run test:server` | 21 / 21 passed |

During this round a full run failed 3 existing tests in `coop-progress.test.ts` (new proxies assumed `api.equipment` exists). Fixed in code (proxies tolerate partial APIs); the existing tests were not edited.

## New automated tests
`tests/gameplay/team3-ultimate.test.ts` (15) and `tests/multiplayer/team3-coop-inventory.test.ts` (12): sort, discard validation, nearby storage, consume-without-pack-change, well-fed (bonus, expiry, cap, persistence, old save, clamp, wrong type), sleeping (effects, cooldown, refusals, non-beds), structure cap and restore (over-cap legacy save, corrupt ceiling leaves live game intact, upgrade at cap), guest clothing ledger (no double-wear, release, save folding, no shared-state leak), crafting cancel refund, protocol validation (valid and many malformed actions, forged private packets), host-side action handling for multiple guests, guest proxies.

## These are automated unit/integration tests, NOT gameplay verification
## Blocked / not run
- **Playwright gameplay and co-op E2E (`test:gameplay`, `test:coop-e2e`): blocked.** `npx playwright install chromium` fails (Chrome-for-Testing download refused by the sandbox network), and no system Chromium is installable via apt. Nothing was clicked in a browser: the Use / Discard-confirm / Deposit / Withdraw / Sort / filter / search / Cancel buttons are type-checked and built only.
- **Two real clients:** not run. `MultiplayerModule` packet routing (`equipment`, `consumed`, ledger release on leave) is untested end to end.
- No performance measurements, GPU, Android, or physical-device tests. The warmth-query change is a code-level saving, not a measured one.
