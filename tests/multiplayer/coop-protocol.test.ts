import { describe, expect, it } from 'vitest';
import { isSharedAction, parseDuoPacket } from '@/multiplayer/DuoProtocol';

const marker = { id: 'm1', kind: 'resource', x: 1, y: 2, z: 3, label: 'Oak', owner: 'peer-aaaaaa', ownerName: 'Mira' };

describe('co-op protocol extensions', () => {
  it('accepts the new shared actions and rejects malformed ones', () => {
    expect(isSharedAction({ type: 'craft', recipeId: 'stone_axe' })).toBe(true);
    expect(isSharedAction({ type: 'research', techId: 'fire' })).toBe(true);
    expect(isSharedAction({ type: 'experiment', experimentId: 'x' })).toBe(true);
    expect(isSharedAction({ type: 'place', blueprintId: 'hut', px: 1, pz: 2, rot: 0 })).toBe(true);
    expect(isSharedAction({ type: 'block-place', kind: 'stone', stack: false, yaw: 1 })).toBe(true);
    expect(isSharedAction({ type: 'block-remove' })).toBe(true);
    expect(isSharedAction({ type: 'talk', npcId: 'v1' })).toBe(true);
    expect(isSharedAction({ type: 'craft' })).toBe(false);
    expect(isSharedAction({ type: 'craft', recipeId: '' })).toBe(false);
    expect(isSharedAction({ type: 'place', blueprintId: 'hut', px: Number.NaN, pz: 2, rot: 0 })).toBe(false);
    expect(isSharedAction({ type: 'block-place', kind: 'stone', stack: 'yes', yaw: 1 })).toBe(false);
    expect(isSharedAction({ type: 'block-remove', extra: 1 })).toBe(false);
  });

  it('validates chat, roster, markers, discover, voice signaling and voice state packets', () => {
    expect(parseDuoPacket(JSON.stringify({ v: 1, t: 'chat', text: 'hello' }))).not.toBeNull();
    expect(parseDuoPacket(JSON.stringify({ v: 1, t: 'chat', text: '' }))).toBeNull();
    expect(parseDuoPacket(JSON.stringify({ v: 1, t: 'chat', text: 'x'.repeat(241) }))).toBeNull();
    expect(parseDuoPacket(JSON.stringify({ v: 1, t: 'marker', op: 'add', marker }))).not.toBeNull();
    expect(parseDuoPacket(JSON.stringify({ v: 1, t: 'marker', op: 'add', marker: { ...marker, kind: 'nuke' } }))).toBeNull();
    expect(parseDuoPacket(JSON.stringify({ v: 1, t: 'marker', op: 'remove', id: 'm1' }))).not.toBeNull();
    expect(parseDuoPacket(JSON.stringify({ v: 1, t: 'marker', op: 'explode' }))).toBeNull();
    expect(parseDuoPacket(JSON.stringify({ v: 1, t: 'markers-sync', markers: Array.from({ length: 25 }, () => marker) }))).toBeNull();
    expect(parseDuoPacket(JSON.stringify({ v: 1, t: 'discover', region: 'verdant_expanse' }))).not.toBeNull();
    expect(parseDuoPacket(JSON.stringify({ v: 1, t: 'vsig', link: 'l1', kind: 'offer', data: { sdp: 'v=0' } }))).not.toBeNull();
    expect(parseDuoPacket(JSON.stringify({ v: 1, t: 'vsig', link: 'l1', kind: 'hack', data: {} }))).toBeNull();
    expect(parseDuoPacket(JSON.stringify({ v: 1, t: 'vstate', mic: 'live', speaking: true, channel: 'near' }))).not.toBeNull();
    expect(parseDuoPacket(JSON.stringify({ v: 1, t: 'vstate', mic: 'loud', speaking: true, channel: 'near' }))).toBeNull();
    const entry = { id: 'peer-aaaaaa', name: 'Mira', color: 0x46534d, role: 'host', rtt: null, mic: 'off', speaking: false, link: 'local' };
    expect(parseDuoPacket(JSON.stringify({ v: 1, t: 'roster', hostId: 'peer-aaaaaa', players: [entry] }))).not.toBeNull();
    expect(parseDuoPacket(JSON.stringify({ v: 1, t: 'roster', hostId: 'peer-aaaaaa', players: [{ ...entry, role: 'admin' }] }))).toBeNull();
  });

  it('validates relayed snapshots, comms messages and missions', () => {
    const psnap = { v: 1, t: 'psnap', pid: 'peer-bbbbbb', seq: 3, x: 1, y: 2, z: 3, yaw: 0, speed: 1, grounded: true, sprinting: false, crouched: false };
    expect(parseDuoPacket(JSON.stringify(psnap))).not.toBeNull();
    expect(parseDuoPacket(JSON.stringify({ ...psnap, speed: 99 }))).toBeNull();
    const msg = { id: 'c1', kind: 'research', title: 'Research complete', text: 'Fire is understood.', ts: 1, priority: 'high' };
    expect(parseDuoPacket(JSON.stringify({ v: 1, t: 'comm', msg }))).not.toBeNull();
    expect(parseDuoPacket(JSON.stringify({ v: 1, t: 'comm', msg: { ...msg, kind: 'spam' } }))).toBeNull();
    expect(parseDuoPacket(JSON.stringify({ v: 1, t: 'comm', msg: { ...msg, text: 'y'.repeat(300) } }))).toBeNull();
    const mission = { id: 'm1', title: 'T', description: 'D', metric: 'gather', target: 10, progress: 3, status: 'active', contributions: { a: 3 }, reward: [{ itemId: 'wood', count: 2 }], completion: 'Done' };
    expect(parseDuoPacket(JSON.stringify({ v: 1, t: 'missions', rev: 2, missions: [mission] }))).not.toBeNull();
    expect(parseDuoPacket(JSON.stringify({ v: 1, t: 'missions', rev: 2, missions: [{ ...mission, progress: 11 }] }))).toBeNull();
    expect(parseDuoPacket(JSON.stringify({ v: 1, t: 'missions', rev: 2, missions: [{ ...mission, metric: 'cheat' }] }))).toBeNull();
  });

  it('keeps the original hello valid and validates the optional co-op flags', () => {
    const hello = { v: 1, t: 'hello', peerId: 'peer-123456', name: 'Mira', outfitColor: 1, seed: 5 };
    expect(parseDuoPacket(JSON.stringify(hello))).not.toBeNull();
    expect(parseDuoPacket(JSON.stringify({ ...hello, voice: true, coop: 1 }))).not.toBeNull();
    expect(parseDuoPacket(JSON.stringify({ ...hello, voice: 'yes' }))).toBeNull();
  });
});
