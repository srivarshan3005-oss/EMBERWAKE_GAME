import * as THREE from 'three';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { DEFAULT_APPEARANCE } from '@/character/appearance';
import { encodeLook } from '@/character/appearanceWire';
import { CHARACTER_PRESETS, PRESET_IDS } from '@/character/presets';
import { parseDuoPacket } from '@/multiplayer/DuoProtocol';
import { RemotePlayerAvatar } from '@/multiplayer/RemotePlayerAvatar';
import { PlayerAvatar } from '@/player/PlayerAvatar';
import { sharedGeometries, sharedMaterials, sharedTextures } from '@/character/materials';

// The name label draws on a canvas; a context-less canvas is a supported path in RemotePlayerAvatar (it skips the drawing).
let savedDocument: unknown;
beforeEach(() => { savedDocument = (globalThis as Record<string, unknown>).document; (globalThis as Record<string, unknown>).document = { createElement: () => ({ width: 0, height: 0, getContext: () => null }) }; });
afterEach(() => { (globalThis as Record<string, unknown>).document = savedDocument; });
const wire = (v: unknown): string => JSON.stringify(v);
const hello = { v: 1, t: 'hello', peerId: 'peer-01', name: 'Mira', outfitColor: 0x3366cc, seed: 7, coop: 1, voice: false };
const entry = { id: 'peer-01', name: 'Mira', color: 0x3366cc, role: 'guest', rtt: 20, mic: 'off', speaking: false, link: 'webrtc' };
const look = encodeLook(CHARACTER_PRESETS.doran);

describe('parseDuoPacket contract', () => {
  it('takes the raw string: serialized packets parse, raw objects and non-strings are rejected', () => {
    expect(parseDuoPacket(wire(hello))).not.toBeNull();
    for (const raw of [hello, null, undefined, 5, ['x']] as unknown[]) expect(parseDuoPacket(raw as string)).toBeNull();
    expect(parseDuoPacket('{not json')).toBeNull();
  });
});

describe('look field in hello and roster', () => {
  it('old hello (no look) is still valid; a valid look is accepted and preserved', () => {
    expect(parseDuoPacket(wire(hello))).toEqual(hello);
    expect(parseDuoPacket(wire({ ...hello, look }))).toEqual({ ...hello, look });
  });
  it('rejects malformed looks in hello (wrong length, range, type, null)', () => {
    for (const bad of [[], look.slice(1), [...look, 1], look.map(() => -1), look.map(() => 'a'), 'x', null, { 0: 1 }]) expect(parseDuoPacket(wire({ ...hello, look: bad }))).toBeNull();
  });
  it('roster entries accept an optional look, old entries still parse, bad looks reject the roster', () => {
    const roster = (e: unknown) => wire({ v: 1, t: 'roster', hostId: 'host-01', players: [e] });
    expect(parseDuoPacket(roster(entry))).not.toBeNull();
    expect(parseDuoPacket(roster({ ...entry, look }))).not.toBeNull();
    expect(parseDuoPacket(roster({ ...entry, look: [1, 2] }))).toBeNull();
  });
  it('hello with look is only an additive field: stripping it yields the legacy packet older peers expect', () => {
    const { look: _l, ...legacy } = { ...hello, look } as typeof hello & { look: number[] };
    expect(parseDuoPacket(wire(legacy))).toEqual(hello);
  });
});

describe('RemotePlayerAvatar.setLook', () => {
  const inner = (r: RemotePlayerAvatar) => (r as unknown as { avatar: PlayerAvatar }).avatar;
  it('applies every preset to the remote character and keeps the peer name', () => {
    for (const id of PRESET_IDS) {
      const r = new RemotePlayerAvatar('Peer', 0x112233);
      r.setLook(encodeLook(CHARACTER_PRESETS[id]), 'Peer', 0x112233);
      const a = inner(r).currentAppearance;
      expect(a.hairStyle).toBe(CHARACTER_PRESETS[id].hairStyle); expect(a.outfit).toBe(CHARACTER_PRESETS[id].outfit); expect(a.name).toBe('Peer');
      r.dispose();
    }
  });
  it('legacy peers (null or invalid look) keep the default look in their outfit colour', () => {
    for (const l of [null, [1, 2, 3]] as const) {
      const r = new RemotePlayerAvatar('Old', 0xaa5500); r.setLook(l as never, 'Old', 0xaa5500);
      expect(inner(r).currentAppearance.hairStyle).toBe(DEFAULT_APPEARANCE.hairStyle); expect(inner(r).currentAppearance.outfitColor).toBe(0xaa5500); r.dispose();
    }
  });
  it('a live look change re-skins only that avatar (no shared-material leak) and disposal leaves nothing behind', () => {
    const a = new RemotePlayerAvatar('A', 1); const b = new RemotePlayerAvatar('B', 2);
    const before = inner(b).currentAppearance.skinTone;
    a.setLook(encodeLook({ ...DEFAULT_APPEARANCE, skinTone: 5, hairColor: 3 }), 'A', 1);
    expect(inner(a).currentAppearance.skinTone).toBe(5); expect(inner(b).currentAppearance.skinTone).toBe(before);
    a.setLook(encodeLook(CHARACTER_PRESETS.sena), 'A', 1);
    a.group.removeFromParent(); b.group.removeFromParent(); a.dispose(); b.dispose();
    expect(PlayerAvatar.liveCount).toBe(0);
    expect(sharedGeometries.size).toBe(0); expect(sharedMaterials.size).toBe(0); expect(sharedTextures.size).toBe(0);
    expect(new THREE.Group()).toBeTruthy();
  });
});
