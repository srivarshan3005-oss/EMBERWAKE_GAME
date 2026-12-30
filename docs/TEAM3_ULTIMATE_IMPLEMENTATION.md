# Team 3 — Ultimate enhancement (round 3)

Starting point: `EMBERWAKE_TEAM3_SURVIVAL_FINAL.zip` (round 1 repair/upgrade + round 2 clothing, inventory ops, status effects, structure cap). Nothing from earlier rounds was removed.

## New features (implemented and covered by automated tests)
1. **Co-op-safe clothing.** Found and fixed a real hazard in my round-2 design: a guest's pack is a replicated copy of the host's, so a guest wearing clothing locally would be reset by the next host snapshot, letting two players wear one item. Now the host keeps a per-guest **PeerEquipmentLedger** (`equipment.ts`): equipping removes the item from the shared pack, each guest receives only their own worn items through a private `equipment` packet (never broadcast, accepted only from the host), items return to the pack when a guest unequips or leaves, and are folded back into the pack when the host saves (never lost, never leaked into shared state).
2. **Safe multiplayer inventory actions.** New validated `SharedAction`s: `equip`, `unequip`, `deposit`, `withdraw`, `discard`, `consume` (`DuoProtocol.ts`, host logic in `coop/InventoryActions.ts`). Counts must be integers 1–9999, slots are whitelisted, extra fields are rejected, storage range uses the guest's replicated position, and transfers are atomic. `consume` is host-removes / guest-applies via a private `consumed` packet so a meal can never be eaten twice.
3. **Guest proxies** for the above (`GuestProxies.ts`): local validation first, one request to the host, no local mutation. Guest crafting-queue cancel is refused (the queue is host-owned). Proxies tolerate partial APIs.
4. **Storage UI.** The inventory tab lists finished storage in reach with per-item *Deposit all* / *Withdraw all*.
5. **Discard with confirmation.** Two-step button (arm, then *Confirm discard ×N* within 4 s) for every stack; validated, event-emitting `discardItem`.
6. **Use (eat/drink/heal) control.** The audit found no player-facing way to consume items at all. Inventory cards now have *Use* with an effects summary and a raw-food sickness warning.
7. **Inventory sort and filter.** `Inventory.sort()` merges partial stacks, orders by category/name, keeps tool wear, is idempotent. Category filter chips in the UI. Cards show durability %, insulation, rain-proofing.
8. **Crafting UI.** Search box, category filter, and queue entries with *Cancel & refund* (existing refund rule: ingredients return in full).
9. **Well fed.** Hearty, safe meals (hunger ≥ 30, no sickness) give 120 s (cap 300 s) of slower hunger drain (×0.8) and faster healing (×1.5). Raw food does not. Persisted as an optional vitals field.
10. **Sleeping.** Housing structures offer *Rest*: stamina to full, +25 health, −60 s sickness, costs 8 hunger and 8 thirst, 120 s cooldown, refused when dead or too hungry/thirsty. Local to the player (works for guests without host involvement).
11. **Structure limit, consistently.** 400 live structures enforced at placement (single-player and, because guests ask the host to place, co-op). Saves above 400 load in full with a warning and block new placement (an old uncapped base is never destroyed); saves above 2000 are rejected as corrupt without touching the running game. In-place upgrades are allowed at the cap.
12. **Small perf fix.** The shelter warmth query no longer computes settlement warmth twice per frame.

## Defects fixed
- Round-2 clothing could be duplicated across co-op players (see 1).
- Round-2 storage-transfer/discard existed only as an API with no UI or co-op path (see 2, 4, 5).
- Over-cap or absurd structure counts in saves were not handled (see 11).

## Changed interfaces
| Interface | Change |
|---|---|
| `GameplayApi` | + `peerEquipment`, `discardItem`, `applyConsumedEffect`, `getNearbyStorage` |
| `GameplayAction` / interactables | + `'rest'` |
| `Inventory` | + `sort` |
| `VitalsSystem` | + `sleep`, `getWellFedSeconds`, `getSleepCooldown`; optional `wellFedSeconds` in `VitalsState`; new status id `well_fed` |
| `SharedAction` | + `equip`, `unequip`, `deposit`, `withdraw`, `discard`, `consume` |
| `DuoPacket` | + `equipment` (host→one guest), `consumed` (host→one guest) |
| Events | + `player:slept`, `item:discarded` |
| `construction` | + `MAX_RESTORED_STRUCTURES`, `getStructureCount()`; restore warns/rejects |

## Save compatibility
No `GAMEPLAY_SAVE_VERSION` change. New optional fields only: `peerWorn` (gameplay), `wellFedSeconds` (vitals). Older saves lack them and load unchanged (tested). Out-of-range `wellFedSeconds` is clamped; wrong types are rejected as corrupt and the live game is left untouched.

## Not implemented (explicitly out of this round)
- **Smooth movement/camera, animation blending, input latency:** owned by the player/camera/character modules, and unmeasurable without a browser. Not touched.
- **Drag-and-drop and a hotbar:** no hotbar exists in the code base; not added (cannot be verified without a browser).
- **Discoverable resource locations, rare regional materials, hidden caches, exploration objectives:** not implemented.
- **Villager activity/happiness, production-chain visibility, settlement rewards:** not implemented.
- **Construction placement preview, temperature/heat clothing, clothing durability:** not implemented.
- **Per-region survival tuning:** only the numeric envelope is guarded (see test report); real biome offsets were not measured.

## Team 7 handoff
- Touched shared files: `MultiplayerModule.ts` (additive cases, `sendEquipmentTo`, release on peer leave), `DuoProtocol.ts`, `GuestProxies.ts`, `InteractionModule.ts` (guests perform `rest` locally), `FrontierGamePanelsModule.ts` (inventory and craft tabs rewritten; Team 6 restyling should keep the `card`/`multiCard` calls), `GameplayModule.ts`.
- Re-run `tests/multiplayer/team3-coop-inventory.test.ts` and `coop-progress.test.ts` after merging any change to `GuestProxies.ts`.
- The host-side wiring inside `MultiplayerModule` (packet routing, ledger release on leave) is covered only by unit tests of its pure parts; it needs a two-client E2E run.

## Exact changed-file list (vs EMBERWAKE_TEAM3_SURVIVAL_FINAL.zip; A = added, M = modified; docs and this report excluded)
- A src/multiplayer/coop/InventoryActions.ts
- A tests/gameplay/team3-ultimate.test.ts
- A tests/multiplayer/team3-coop-inventory.test.ts
- M src/expansion/FrontierGamePanelsModule.ts
- M src/gameplay/GameplayModule.ts
- M src/gameplay/construction/construction.ts
- M src/gameplay/contracts/events.ts
- M src/gameplay/equipment/equipment.ts
- M src/gameplay/inventory/inventory.ts
- M src/gameplay/survival/vitals.ts
- M src/interaction/InteractionModule.ts
- M src/multiplayer/DuoProtocol.ts
- M src/multiplayer/MultiplayerModule.ts
- M src/multiplayer/coop/GuestProxies.ts
