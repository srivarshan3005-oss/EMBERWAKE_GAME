# EMBERWAKE Team 2: final completion report and test report

Scope: human characters, NPC visuals, animation, character customisation. This report covers the second Team 2 session
(on top of the ten features documented in [CLAUDE_2_FINAL_REPORT.md](CLAUDE_2_FINAL_REPORT.md), which are preserved
unchanged). Nothing was pushed or deployed.

## Features completed this session
1. **Remote appearance synchronisation.** A customised character now appears on other players' screens: host to guests,
   guest to host, and guest to guest (relayed in the host roster), including late joiners and changes made mid-session.
2. **Dialogue to lip-sync and expression.** When a villager speaks a dialogue line, its mouth is driven by the text and the
   face shows an expression that fits the topic and the player's bond with the villager, for exactly the length of the line.
3. **Quality tiers match the engine.** Character quality follows the engine's real tiers (`low`, `medium`, `high`), preset
   changes, and the adaptive render scale, with a regression test against the real `GraphicsController`.
4. **Verified:** NPC visuals, level of detail, culling, resource cleanup, all five appearance presets, old-save
   compatibility, and older-peer multiplayer compatibility (see tests below).

## Bugs fixed
| # | Bug | Fix |
|---|-----|-----|
| 1 | Customised looks never reached remote players (they were always drawn with the default look) | optional `look` on `hello` and roster entries, `CoopNetwork.refreshIdentity()`, `RemotePlayerAvatar.setLook()`, live re-announce when the look changes |
| 2 | Adaptive two-tier quality step-down was unreachable: it required a render scale below 0.6, but the engine never goes below `MIN_RESOLUTION_SCALE` (0.6) | threshold tied to the engine constant (`scale <= MIN_RESOLUTION_SCALE + 0.05`) |
| 3 | `CharacterModule` relied on array order to initialise after graphics | `graphics` added to `dependsOn` |
| 4 | `quality-bridge.test.ts` asserted on a non-existent `spy.calls` (failing test and the only typecheck error) | replaced by the check it was meant to make (a disposed avatar does not re-acquire textures) |
| 5 | `expression-sync.test.ts` hid the `parseDuoPacket` contract behind a shadowing wrapper | explicit `wire()` serialisation; new test pins "raw string in, objects rejected" |

## Wire format and compatibility
* `look` is an array of exactly 13 integers (skin, hair style, hair colour, eye colour, facial hair, height step 0..100,
  build step 0..100, outfit, outfit colour, headwear, backpack, face, brows), about 50 bytes, validated against the
  shared appearance lists and decoded through `sanitizeAppearance`. It carries no free text; the name travels in `name`.
* Optional on `hello` and roster entries. A packet without it is valid (older peers); older peers ignore the extra field
  (verified: stripping `look` yields the exact legacy packet). A malformed `look` rejects that packet, like every other field.
* Saves are untouched: no save format change, existing version-1 appearance tests still pass.

## Commands and genuine results
All run with the project's own toolchain (Node v22.24.0) in `gh-fresh`, after the final edit, `npm ci` having completed
with network access.

| Command | Result |
|---|---|
| `npm ci` | passed, 0 vulnerabilities |
| `npm run check:integrity` | passed: 379 source and test files, 1,743 local imports, 0 parser diagnostics, 0 failures |
| `npm run typecheck` | passed (baseline: 1 error) |
| `npm run lint` | passed |
| `npm test` | 96 test files, **928 tests passed, 0 failed** (baseline: 906 passed, 1 failed) in about 106 s |
| `npm run build` | passed (`tsc --noEmit && vite build`); the "chunk larger than 1200 kB" notice also appears in the untouched baseline build |

The same five commands were also run again inside the extracted release ZIP (see `RELEASE_VERIFICATION.md` in the deliverables).

New tests (all in the 928): `appearance-wire` (round-trip of all five presets, range/type rejection), `look-sync`
(protocol validation, serialised-packet contract, remote avatar for all five presets, legacy fallback, no shared-material
leak, nothing left in the shared caches after dispose), `dialogue-lipsync` (expression mapping, mouth opens during a line,
unknown/empty/culled villagers ignored, listener removed on dispose), `quality-engine` (real graphics controller).

## Browser and multiplayer verification
Headless Chromium 153 (Playwright 1.63.0 installed with `--no-save`, so `package.json` and the lockfile are unchanged),
software WebGL (SwiftShader), the real built game served by `vite preview`, the real cooperative server, one CPU core.

| Scenario | Result |
|---|---|
| `t12-look-sync.mjs`, two clients (new) | 8 of 8 checks passed, no console errors |
| `t12-look-sync.mjs`, three clients (new, `T12_LIGHT=1 T12_CLIENTS=3`) | 9 of 9 passed, including guest to guest through the host roster and 2 remote avatars on every page |
| `t10-authority-explore.mjs` (forged packets, shared exploration) | all checks passed with the new `look` field present |
| `t11-direct-kick.mjs` (direct WebRTC link, kick) | isolated rerun: direct link connect, follow, replicate, chat, kick all passed. 3 checks failed, none due to Team 2: (a) a fixed 6 s wait raced the reconnect banner; (b, c) the kick checks open the panel with the `.` hotkey, which does not fire in this sandbox. Repeating the kick with the panel opened through the UI passed both checks (guest out of session, room back to 1 member, guest banned). The untouched baseline fails the same checks here (more of them). |
| `t1-single.mjs` (single player) | W-movement and `.`/`,` hotkey checks fail on both my build and the untouched baseline (different ones flake from run to run), so this is sandbox key/frame timing; everything else passes |

## Remaining limitations (honest)
* Lip-sync is verified with the real `CreatureVisualModule` and face controller in unit tests, **not** in a real browser run
  (a villager has to be in camera range, which the e2e harness cannot arrange reliably).
* Direct WebRTC (t11) and the hotkey checks are flaky in this sandbox as described; they were not made to pass by
  changing the scenarios.
* Remote players' mouths do not move from voice chat or text chat; only NPC dialogue drives lip-sync.
* Software-rendered pages run at a very low frame rate here, so no frame-rate or visual-quality conclusions are drawn.
* The scripts folder is outside ESLint's scope (`eslint.config` ignores it), so `t12-look-sync.mjs` was syntax-checked
  with `node --check` and exercised by the runs above.
