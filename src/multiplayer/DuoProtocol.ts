export const DUO_PROTOCOL_VERSION = 1;
export const MAX_SIGNAL_TEXT = 64_000;
export const MAX_DATA_MESSAGE = 16_000;
export const MAX_SHARED_STATE_CHUNKS = 64;

export type DuoRole = 'host' | 'guest';
export type DuoConnectionState = 'offline' | 'connecting' | 'connected' | 'reconnecting' | 'disconnected' | 'failed';
export type SharedAction =
  | { type: 'gather' }
  | { type: 'build' }
  | { type: 'refuel' }
  | { type: 'plant'; cropId: string }
  | { type: 'water' }
  | { type: 'fertilize' }
  | { type: 'harvest' }
  | { type: 'clear' }
  | { type: 'demolish' };

export interface ManualSignal {
  protocol: 'emberwake-duo';
  version: typeof DUO_PROTOCOL_VERSION;
  type: 'offer' | 'answer';
  sdp: string;
}

export type DuoPacket =
  | { v: 1; t: 'hello'; peerId: string; name: string; outfitColor: number; seed: number }
  | { v: 1; t: 'world-start'; seed: number }
  | { v: 1; t: 'snapshot'; seq: number; x: number; y: number; z: number; yaw: number; speed: number; grounded: boolean; sprinting: boolean; crouched: boolean }
  | { v: 1; t: 'ping'; stamp: number }
  | { v: 1; t: 'pong'; stamp: number }
  | { v: 1; t: 'bye' }
  | { v: 1; t: 'action-request'; requestId: string; targetId: string; action: SharedAction; x: number; y: number; z: number }
  | { v: 1; t: 'action-result'; requestId: string; ok: boolean; detail: string }
  | { v: 1; t: 'shared-state-chunk'; transferId: string; revision: number; index: number; total: number; data: string };

export interface RemoteSnapshot {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly yaw: number;
  readonly speed: number;
  readonly grounded: boolean;
  readonly sprinting: boolean;
  readonly crouched: boolean;
}

export function encodeManualSignal(type: 'offer' | 'answer', sdp: string): string {
  if (typeof sdp !== 'string' || sdp.length < 32 || sdp.length > 56_000) {
    throw new Error('The WebRTC session description is missing or too large.');
  }
  return JSON.stringify({ protocol: 'emberwake-duo', version: DUO_PROTOCOL_VERSION, type, sdp } satisfies ManualSignal);
}

export function decodeManualSignal(raw: string, expected: 'offer' | 'answer'): ManualSignal {
  if (typeof raw !== 'string' || raw.length === 0 || raw.length > MAX_SIGNAL_TEXT) {
    throw new Error('Invitation text is empty or exceeds the 64 KB limit.');
  }
  let parsed: unknown;
  try { parsed = JSON.parse(raw); } catch { throw new Error('Invitation text is not valid JSON. Copy the complete invitation.'); }
  if (!isRecord(parsed)
    || parsed.protocol !== 'emberwake-duo'
    || parsed.version !== DUO_PROTOCOL_VERSION
    || parsed.type !== expected
    || typeof parsed.sdp !== 'string'
    || parsed.sdp.length < 32
    || parsed.sdp.length > 56_000) {
    throw new Error(`This is not a valid EMBERWAKE Duo ${expected}. Check that both players use the same game version.`);
  }
  return parsed as unknown as ManualSignal;
}

export function parseDuoPacket(raw: unknown): DuoPacket | null {
  if (typeof raw !== 'string' || raw.length === 0 || raw.length > MAX_DATA_MESSAGE) return null;
  let value: unknown;
  try { value = JSON.parse(raw); } catch { return null; }
  if (!isRecord(value) || value.v !== DUO_PROTOCOL_VERSION || typeof value.t !== 'string') return null;
  switch (value.t) {
    case 'hello':
      return typeof value.peerId === 'string' && value.peerId.length >= 6 && value.peerId.length <= 80
        && isName(value.name) && isInt(value.outfitColor, 0, 0xffffff) && isInt(value.seed, 0, 0xffffffff)
        ? value as unknown as DuoPacket : null;
    case 'world-start':
      return isInt(value.seed, 0, 0xffffffff) ? value as unknown as DuoPacket : null;
    case 'snapshot':
      return isInt(value.seq, 0, Number.MAX_SAFE_INTEGER)
        && isFiniteRange(value.x, -100_000, 100_000) && isFiniteRange(value.y, -10_000, 10_000)
        && isFiniteRange(value.z, -100_000, 100_000) && isFiniteRange(value.yaw, -1000, 1000)
        && isFiniteRange(value.speed, 0, 30) && typeof value.grounded === 'boolean'
        && typeof value.sprinting === 'boolean' && typeof value.crouched === 'boolean'
        ? value as unknown as DuoPacket : null;
    case 'ping':
    case 'pong':
      return isFiniteRange(value.stamp, 0, Number.MAX_SAFE_INTEGER) ? value as unknown as DuoPacket : null;
    case 'bye':
      return value as unknown as DuoPacket;
    case 'action-request':
      return isShortText(value.requestId, 80) && isShortText(value.targetId, 128)
        && isSharedAction(value.action)
        && isFiniteRange(value.x, -100_000, 100_000)
        && isFiniteRange(value.y, -10_000, 10_000)
        && isFiniteRange(value.z, -100_000, 100_000)
        ? value as unknown as DuoPacket : null;
    case 'action-result':
      return isShortText(value.requestId, 80) && typeof value.ok === 'boolean' && isShortText(value.detail, 160)
        ? value as unknown as DuoPacket : null;
    case 'shared-state-chunk':
      return isShortText(value.transferId, 96)
        && isInt(value.revision, 0, Number.MAX_SAFE_INTEGER)
        && isInt(value.index, 0, MAX_SHARED_STATE_CHUNKS - 1)
        && isInt(value.total, 1, MAX_SHARED_STATE_CHUNKS)
        && value.index < value.total
        && typeof value.data === 'string' && value.data.length <= 12_000
        ? value as unknown as DuoPacket : null;
    default:
      return null;
  }
}

export function isSharedAction(value: unknown): value is SharedAction {
  if (!isRecord(value) || typeof value.type !== 'string') return false;
  switch (value.type) {
    case 'gather': case 'build': case 'refuel': case 'water': case 'fertilize': case 'harvest': case 'clear': case 'demolish':
      return Object.keys(value).length === 1;
    case 'plant':
      return Object.keys(value).length === 2 && isShortText(value.cropId, 64);
    default:
      return false;
  }
}

export function isRemoteSnapshot(value: unknown): value is RemoteSnapshot {
  if (!isRecord(value)) return false;
  return isFiniteRange(value.x, -100_000, 100_000)
    && isFiniteRange(value.y, -10_000, 10_000)
    && isFiniteRange(value.z, -100_000, 100_000)
    && isFiniteRange(value.yaw, -1000, 1000)
    && isFiniteRange(value.speed, 0, 30)
    && typeof value.grounded === 'boolean'
    && typeof value.sprinting === 'boolean'
    && typeof value.crouched === 'boolean';
}

/** Verify a requested interaction position is close to the most recent replicated avatar position. */
export function isActionPositionNearSnapshot(x: number, z: number, snapshot: RemoteSnapshot, maxDrift = 4): boolean {
  if (!Number.isFinite(x) || !Number.isFinite(z) || !Number.isFinite(maxDrift) || maxDrift < 0) return false;
  return Math.hypot(x - snapshot.x, z - snapshot.z) <= maxDrift;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
function isName(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0 && value.length <= 18;
}
function isShortText(value: unknown, max: number): value is string {
  return typeof value === 'string' && value.length > 0 && value.length <= max;
}
function isInt(value: unknown, min: number, max: number): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= min && value <= max;
}
function isFiniteRange(value: unknown, min: number, max: number): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= min && value <= max;
}
