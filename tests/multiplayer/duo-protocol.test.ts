import { describe, expect, it } from 'vitest';
import {
  DUO_PROTOCOL_VERSION,
  MAX_DATA_MESSAGE,
  MAX_SIGNAL_TEXT,
  decodeManualSignal,
  encodeManualSignal,
  isActionPositionNearSnapshot,
  isRemoteSnapshot,
  isSharedAction,
  parseDuoPacket,
} from '@/multiplayer/DuoProtocol';

const validSdp = `v=0\r\no=- 123456789 2 IN IP4 127.0.0.1\r\ns=-\r\nt=0 0\r\na=group:BUNDLE 0\r\n`;

describe('EMBERWAKE Duo protocol', () => {
  it('round-trips a versioned manual offer and rejects the wrong signal type', () => {
    const encoded = encodeManualSignal('offer', validSdp);
    expect(decodeManualSignal(encoded, 'offer')).toMatchObject({
      protocol: 'emberwake-duo', version: DUO_PROTOCOL_VERSION, type: 'offer', sdp: validSdp,
    });
    expect(() => decodeManualSignal(encoded, 'answer')).toThrow(/not a valid EMBERWAKE Duo answer/i);
  });

  it('rejects malformed, oversized and incompatible signaling payloads', () => {
    expect(() => decodeManualSignal('{bad json', 'offer')).toThrow(/not valid JSON/i);
    expect(() => decodeManualSignal('x'.repeat(MAX_SIGNAL_TEXT + 1), 'offer')).toThrow(/64 KB/i);
    expect(() => decodeManualSignal(JSON.stringify({ protocol: 'emberwake-duo', version: 99, type: 'offer', sdp: validSdp }), 'offer')).toThrow(/version/i);
  });

  it('accepts valid player snapshots and rejects out-of-range values', () => {
    const snapshot = { x: 1, y: 0.4, z: -2, yaw: Math.PI, speed: 4, grounded: true, sprinting: true, crouched: false };
    expect(isRemoteSnapshot(snapshot)).toBe(true);
    expect(isRemoteSnapshot({ ...snapshot, speed: 999 })).toBe(false);
    expect(isActionPositionNearSnapshot(2, -1, snapshot)).toBe(true);
    expect(isActionPositionNearSnapshot(99, -1, snapshot)).toBe(false);
    expect(isActionPositionNearSnapshot(Number.NaN, -1, snapshot)).toBe(false);
    expect(parseDuoPacket(JSON.stringify({ v: 1, t: 'snapshot', seq: 2, ...snapshot }))).toMatchObject({ t: 'snapshot', seq: 2 });
    expect(parseDuoPacket(JSON.stringify({ v: 1, t: 'snapshot', seq: 2, ...snapshot, x: NaN }))).toBeNull();
  });

  it('accepts optional backward-compatible expression fields in player snapshots', () => {
    const snapshot = { x: 1, y: 0.4, z: -2, yaw: Math.PI, speed: 4, grounded: true, sprinting: true, crouched: false };
    expect(parseDuoPacket(JSON.stringify({ v: 1, t: 'snapshot', seq: 3, ...snapshot, expression: 'fearful' }))).toMatchObject({ t: 'snapshot', expression: 'fearful' });
    expect(parseDuoPacket(JSON.stringify({ v: 1, t: 'psnap', pid: 'peer-bbbbbb', seq: 3, ...snapshot, expression: 'curious' }))).toMatchObject({ t: 'psnap', expression: 'curious' });
    expect(parseDuoPacket(JSON.stringify({ v: 1, t: 'snapshot', seq: 4, ...snapshot, expression: 'unknown' }))).toBeNull();
    expect(isRemoteSnapshot({ ...snapshot, expression: 'relief' })).toBe(true);
    expect(isRemoteSnapshot({ ...snapshot, expression: 'unknown' })).toBe(false);
    // Older clients that do not send the optional field remain valid.
    expect(parseDuoPacket(JSON.stringify({ v: 1, t: 'snapshot', seq: 5, ...snapshot }))).toMatchObject({ t: 'snapshot', seq: 5 });
  });

  it('validates supported shared actions and rejects unexpected fields', () => {
    expect(isSharedAction({ type: 'gather' })).toBe(true);
    expect(isSharedAction({ type: 'plant', cropId: 'millet' })).toBe(true);
    expect(isSharedAction({ type: 'plant', cropId: 'millet', command: 'inject' })).toBe(false);
    expect(isSharedAction({ type: 'teleport' })).toBe(false);
    const packet = { v: 1, t: 'action-request', requestId: 'r1', targetId: 'node-1', action: { type: 'gather' }, x: 0, y: 0, z: 0 };
    expect(parseDuoPacket(JSON.stringify(packet))?.t).toBe('action-request');
    expect(parseDuoPacket(JSON.stringify({ ...packet, x: Number.POSITIVE_INFINITY }))).toBeNull();
  });

  it('bounds the inbound packet size and shared-state chunk dimensions', () => {
    expect(parseDuoPacket(' '.repeat(MAX_DATA_MESSAGE + 1))).toBeNull();
    expect(parseDuoPacket(JSON.stringify({ v: 1, t: 'shared-state-chunk', transferId: 't1', revision: 1, index: 1, total: 1, data: 'x' }))).toBeNull();
    expect(parseDuoPacket(JSON.stringify({ v: 1, t: 'shared-state-chunk', transferId: 't1', revision: 1, index: 0, total: 1, data: 'x'.repeat(12_001) }))).toBeNull();
  });
});
