import * as THREE from 'three';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { MAX_EXPRESSION_CODE, isRemoteSnapshot, parseDuoPacket } from '@/multiplayer/DuoProtocol';
import type { RemoteSnapshot } from '@/multiplayer/DuoProtocol';
import { RemotePlayerAvatar } from '@/multiplayer/RemotePlayerAvatar';
import { PlayerAvatar } from '@/player/PlayerAvatar';
import { EXPRESSIONS, REMOTE_EXPRESSION_HOLD, expressionFromWire, expressionToWire } from '@/character/face';
import { setCharacterQuality } from '@/character/lod';
import { sharedGeometries, sharedMaterials, sharedTextures } from '@/character/materials';

/** `parseDuoPacket` takes the raw data-channel string, so every test packet is serialized first (NaN and Infinity become null, as on the wire). */
const wire = (value: unknown): string => JSON.stringify(value);
const base = { v: 1, t: 'snapshot', seq: 1, x: 1, y: 2, z: 3, yaw: 0.5, speed: 2, grounded: true, sprinting: false, crouched: false };
const snap = (extra: Partial<RemoteSnapshot> = {}): RemoteSnapshot => ({ x: 0, y: 0, z: 0, yaw: 0, speed: 0, grounded: true, sprinting: false, crouched: false, ...extra });

describe('expression wire format', () => {
  it('uses the index of the expression list and stays in step with the protocol limit', () => {
    expect(MAX_EXPRESSION_CODE).toBe(EXPRESSIONS.length - 1);
    EXPRESSIONS.forEach((name, i) => { expect(expressionToWire(name)).toBe(i); expect(expressionFromWire(i)).toBe(i === 0 ? null : name); });
    for (const bad of [-1, 13, 1.5, NaN, Infinity, '3', null, undefined, {}, []]) expect(expressionFromWire(bad)).toBeNull();
  });
  it('costs nothing when neutral: only non-neutral expressions have a non-zero code', () => {
    expect(expressionToWire('neutral')).toBe(0);
    for (const name of EXPRESSIONS.slice(1)) expect(expressionToWire(name)).toBeGreaterThan(0);
  });
});

describe('protocol validation of the optional expression field', () => {
  it('accepts snapshots without ex (older peers) and with a valid ex, for both snapshot and psnap', () => {
    expect(parseDuoPacket(wire(base))).not.toBeNull();
    expect(parseDuoPacket(wire({ ...base, ex: 3 }))).not.toBeNull();
    expect(parseDuoPacket(wire({ ...base, ex: 0 }))).not.toBeNull();
    expect(parseDuoPacket(wire({ ...base, t: 'psnap', pid: 'p1', ex: 8 }))).not.toBeNull();
    expect(parseDuoPacket(wire({ ...base, t: 'psnap', pid: 'p1', ex: 9 }))).toBeNull(); // ex stays within the original range; added expressions use ex2
    expect(parseDuoPacket(wire({ ...base, t: 'psnap', pid: 'p1', ex2: 12 }))).not.toBeNull();
    expect(parseDuoPacket(wire({ ...base, t: 'psnap', pid: 'p1', ex2: 13 }))).toBeNull();
    expect(parseDuoPacket(wire({ ...base, t: 'psnap', pid: 'p1' }))).not.toBeNull();
  });
  it('rejects out-of-range, non-integer and non-numeric expression codes', () => {
    for (const ex of [9, -1, 1.5, NaN, Infinity, '3', null, {}, [], true]) {
      expect(parseDuoPacket(wire({ ...base, ex }))).toBeNull();
      expect(parseDuoPacket(wire({ ...base, t: 'psnap', pid: 'p1', ex }))).toBeNull();
    }
  });
  it('validates RemoteSnapshot objects the same way', () => {
    expect(isRemoteSnapshot(snap({ ex: 2 }))).toBe(true); expect(isRemoteSnapshot(snap())).toBe(true);
    expect(isRemoteSnapshot({ ...snap(), ex: 99 })).toBe(false); expect(isRemoteSnapshot({ ...snap(), ex: '1' })).toBe(false);
  });
});

function installCanvasDocument(): void {
  (globalThis as Record<string, unknown>).document = { createElement: () => ({ width: 0, height: 0, getContext: () => null }) };
}
const inner = (r: RemotePlayerAvatar): PlayerAvatar => (r as unknown as { avatar: PlayerAvatar }).avatar;
const run = (r: RemotePlayerAvatar, seconds: number, camera?: THREE.Vector3): void => { for (let t = 0; t < seconds; t += 1 / 60) r.update(1 / 60, camera); };

describe('remote character expression, LOD and animation', () => {
  beforeEach(installCanvasDocument);
  afterEach(() => { setCharacterQuality('high'); });

  it('shows a received expression, holds it while it keeps arriving, and returns to neutral when it stops', () => {
    const r = new RemotePlayerAvatar('Wren', 0x46534d);
    r.setSnapshot(snap({ ex: expressionToWire('happy') }));
    run(r, 0.5); expect(inner(r).activeExpression).toBe('happy');
    for (let i = 0; i < 6; i++) { r.setSnapshot(snap({ ex: expressionToWire('happy') })); run(r, 0.5); }
    expect(inner(r).activeExpression).toBe('happy');
    r.setSnapshot(snap()); run(r, REMOTE_EXPRESSION_HOLD + 0.6);
    expect(inner(r).activeExpression).toBe('neutral');
    r.dispose();
  });
  it('ignores invalid or neutral codes and cannot be pushed outside the expression set', () => {
    const r = new RemotePlayerAvatar('Wren', 0x46534d);
    for (const ex of [0, 99, -4, 2.5, NaN] as number[]) { r.setSnapshot(snap({ ex })); run(r, 0.2); expect(inner(r).activeExpression).toBe('neutral'); }
    r.dispose();
  });
  it('follows camera distance: LOD 0 near, simplified mid-range, hidden and not animated beyond the cull distance', () => {
    const r = new RemotePlayerAvatar('Wren', 0x46534d);
    r.setSnapshot(snap({ speed: 4 })); r.group.position.set(0, 0, 0);
    run(r, 0.3, new THREE.Vector3(0, 1.6, 4)); expect(inner(r).lod).toBe(0); expect(inner(r).group.visible).toBe(true);
    run(r, 0.3, new THREE.Vector3(40, 1.6, 0)); expect(inner(r).lod).toBe(1);
    run(r, 0.3, new THREE.Vector3(90, 1.6, 0)); expect(inner(r).lod).toBe(2);
    const yBefore = inner(r).group.children.length;
    run(r, 0.3, new THREE.Vector3(500, 1.6, 0)); expect(inner(r).group.visible).toBe(false);
    const phase = inner(r).anim.pose.hipL; run(r, 0.5, new THREE.Vector3(500, 1.6, 0));
    expect(inner(r).anim.pose.hipL).toBe(phase); expect(inner(r).group.children.length).toBe(yBefore);
    run(r, 0.3, new THREE.Vector3(0, 1.6, 3)); expect(inner(r).group.visible).toBe(true); expect(inner(r).lod).toBe(0);
    r.dispose();
  });
  it('animates walking from the replicated speed and never needs the camera argument', () => {
    const r = new RemotePlayerAvatar('Wren', 0x46534d);
    r.setSnapshot(snap({ speed: 4.6 })); expect(() => run(r, 1.5)).not.toThrow();
    expect(inner(r).anim.locomotion).not.toBe('idle');
    r.setSnapshot(snap({ speed: 0 })); run(r, 3); expect(inner(r).anim.locomotion).toBe('idle');
    r.dispose();
  });
  it('releases every shared resource when remote players join, change and leave repeatedly', () => {
    for (let round = 0; round < 25; round++) {
      const peers = Array.from({ length: 4 }, (_, i) => new RemotePlayerAvatar(`P${i}`, 0x336699 + i));
      peers.forEach((p, i) => { p.setSnapshot(snap({ ex: i + 1, speed: i })); run(p, 0.1, new THREE.Vector3(i * 30, 0, 0)); });
      for (const p of peers) p.dispose();
    }
    expect(PlayerAvatar.liveCount).toBe(0);
    expect(sharedGeometries.size).toBe(0); expect(sharedMaterials.size).toBe(0); expect(sharedTextures.size).toBe(0);
  });
});
