# EMBERWAKE v0.7.0 — Frontier Operations Interface

## What changed
- Reworked the title screen into an original tactical/frontier operations lobby with a cool cyan/steel palette, layered command-console styling, a map-inspired information panel, and responsive desktop/mobile layouts.
- Restyled primary actions, local profile/save controls, inputs, touch action buttons, joystick and in-game banners.
- Updated menu copy and action labels while preserving the existing start, continue, save-slot, outfit, import, settings and experimental Duo Co-op event handlers.
- Preserved the existing Three.js world, player movement, survival/civilization systems, save format and keyboard/touch control wiring.

## Important scope boundaries
- The map graphic in the lobby is a decorative interface treatment; it is not a live tactical minimap or a new battle-royale map.
- This remains EMBERWAKE's survival/civilization game. This UI pass does not add Free Fire-style weapons, shooting, loot drops, shrinking battle zones, ranked matchmaking, player accounts, friends, or a server-authoritative battle-royale mode.
- Duo Co-op remains the existing experimental two-peer WebRTC data-channel feature. It is not global matchmaking and has no relay/signaling backend.
- No microphone/voice-chat control is presented as functional. Voice chat needs a signaling path, peer audio negotiation, permission/error handling and network relay strategy; none is provided by the current static GitHub Pages deployment.
- No paid assets, paid APIs, external asset downloads or new runtime services were added. Visual lobby treatments are CSS and use the existing project code.

## Verification
Run on Windows PowerShell from the project root:

```powershell
npm ci
npm run verify
```

A successful production build validates the TypeScript and bundling pipeline, but does not replace browser/device visual testing or two-device multiplayer testing.
