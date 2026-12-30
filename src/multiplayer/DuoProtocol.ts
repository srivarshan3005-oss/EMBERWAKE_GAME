import { parseCommsMessage, type CommsMessage } from '@/comms/types';
import { parseMissionList, type MissionWire } from './coop/CoopMissions';
import { isLookWire, type LookWire } from '@/character/appearanceWire';
import { REMOTE_OPS } from '@/narrative/types';

export const DUO_PROTOCOL_VERSION = 1;
export const MAX_SIGNAL_TEXT = 64_000;
export const MAX_DATA_MESSAGE = 16_000;
export const MAX_SHARED_STATE_CHUNKS = 64;

export type DuoRole = 'host' | 'guest';
export type DuoConnectionState = 'offline' | 'connecting' | 'connected' | 'reconnecting' | 'disconnected' | 'failed';
export type WearSlotWire = 'head' | 'body' | 'feet';
export const WEAR_SLOTS_WIRE: readonly WearSlotWire[] = ['head', 'body', 'feet'];
export const MAX_ITEM_OPERATION_COUNT = 9999;

export type SharedAction =
  | { type: 'gather' }
  | { type: 'build' }
  | { type: 'refuel' }
  | { type: 'plant'; cropId: string }
  | { type: 'water' }
  | { type: 'fertilize' }
  | { type: 'harvest' }
  | { type: 'clear' }
  | { type: 'repair' }
  | { type: 'upgrade' }
  | { type: 'demolish' }
  // Inventory/clothing requests. The host owns the shared pack and each guest's worn clothing.
  | { type: 'equip'; itemId: string }
  | { type: 'unequip'; slot: WearSlotWire }
  | { type: 'deposit'; itemId: string; count: number }
  | { type: 'withdraw'; itemId: string; count: number }
  | { type: 'discard'; itemId: string; count: number }
  | { type: 'consume'; itemId: string }
  // Co-op extensions: the host executes these against the shared world on behalf of the requesting player.
  | { type: 'craft'; recipeId: string }
  | { type: 'research'; techId: string }
  | { type: 'experiment'; experimentId: string }
  | { type: 'place'; blueprintId: string; px: number; pz: number; rot: number }
  | { type: 'block-place'; kind: string; stack: boolean; yaw: number }
  | { type: 'block-remove' }
  | { type: 'talk'; npcId: string }
  /** Story actions (dialogue steps, mission accept/choose, dismiss companion). Executed and validated by the host only. */
  | { type: 'narrative'; op: string; id: string; arg: string }
  // Host-owned progression from the science (Claude 4) and revival (Claude 5) systems. Only whitelisted methods are accepted.
  | { type: 'progress'; system: ProgressSystem; method: string; args: ProgressArg[] };

export type ProgressSystem = 'science' | 'revival';
export type ProgressArg = string | number | string[];
/** The only methods a guest may invoke on the host's science hub / revival system, with the shape of their arguments. */
export const PROGRESS_METHODS: Readonly<Record<ProgressSystem, Readonly<Record<string, readonly ('s' | 'n' | 'a' | 'o')[]>>>> = {
  science: {
    useItem: ['s'], studyMaterial: ['s'], submitSample: ['s', 'n'], combine: ['a'], refine: ['s'], testInvention: ['s'],
    recoverSleeper: ['s'], startRevival: ['s', 's', 'a'], examineClue: ['s'],
  },
  revival: {
    mend: ['s'], takeSample: ['s'], beginRevival: ['s'], cancelRevival: ['s'], holdFestival: [], foundOutpost: ['o'],
    resolveConflict: ['s', 's'],
  },
};

export function isProgressAction(value: Record<string, unknown>): boolean {
  if (Object.keys(value).length !== 4) return false;
  const system = value.system;
  if (system !== 'science' && system !== 'revival') return false;
  if (typeof value.method !== 'string' || !Object.prototype.hasOwnProperty.call(PROGRESS_METHODS[system], value.method)) return false;
  const shape = PROGRESS_METHODS[system][value.method] ?? [];
  const args = value.args;
  if (!Array.isArray(args) || args.length > shape.length) return false;
  return shape.every((kind, i) => {
    const a = args[i];
    if (a === undefined) return kind === 'o' || kind === 'n';
    if (kind === 's' || kind === 'o') return isShortText(a, 64);
    if (kind === 'n') return isFiniteRange(a, 0, 1000);
    return Array.isArray(a) && a.length <= 8 && a.every((x) => isShortText(x, 64));
  });
}

export type VoiceMic = 'off' | 'muted' | 'live';
export type VoiceChannel = 'party' | 'near';
export type MarkerKind = 'resource' | 'danger' | 'camp' | 'help' | 'point';
export const MARKER_KINDS: readonly MarkerKind[] = ['resource', 'danger', 'camp', 'help', 'point'];
/** Highest valid facial-expression wire code (the character system defines nine expressions, 0 = neutral). */
export const MAX_EXPRESSION_CODE = 12;
/** `ex` stays within the original nine codes so peers built before the added expressions still accept every snapshot. */
export const LEGACY_MAX_EXPRESSION_CODE = 8;
export const MAX_CHAT_TEXT = 240;
export const MAX_MARKERS = 24;

export interface DialogueViewWire {
  tree: string; node: string; speaker: string; text: string; rev: number; ended: boolean;
  choices: Array<{ id: string; text: string; hint?: string; available: boolean }>;
}
export function isDialogueViewWire(value: unknown): value is DialogueViewWire {
  if (!isRecord(value)) return false;
  return isShortText(value.tree, 40) && isShortText(value.node, 40) && isShortText(value.speaker, 40)
    && typeof value.text === 'string' && value.text.length <= 1200 && isInt(value.rev, 0, 1_000_000) && typeof value.ended === 'boolean'
    && Array.isArray(value.choices) && value.choices.length <= 12
    && value.choices.every((c) => isRecord(c) && isShortText(c.id, 40) && typeof c.text === 'string' && c.text.length <= 300
      && (c.hint === undefined || (typeof c.hint === 'string' && c.hint.length <= 200)) && typeof c.available === 'boolean');
}

export interface RosterEntry {
  id: string; name: string; color: number; role: DuoRole; rtt: number | null; mic: VoiceMic; speaking: boolean;
  /** Which transport carries this player's game data on the host. */
  link: 'webrtc' | 'relay' | 'local' | 'none';
  /** Customised character look (13 small integers). Optional and additive: older hosts omit it, older guests ignore it. */
  look?: LookWire;
}
export interface MarkerWire {
  id: string; kind: MarkerKind; x: number; y: number; z: number; label: string; owner: string; ownerName: string;
}

export interface ManualSignal {
  protocol: 'emberwake-duo';
  version: typeof DUO_PROTOCOL_VERSION;
  type: 'offer' | 'answer';
  sdp: string;
}

export type DuoPacket =
  | { v: 1; t: 'hello'; peerId: string; name: string; outfitColor: number; seed: number; coop?: number; voice?: boolean; look?: LookWire }
  | { v: 1; t: 'world-start'; seed: number }
  | { v: 1; t: 'snapshot'; seq: number; x: number; y: number; z: number; yaw: number; speed: number; grounded: boolean; sprinting: boolean; crouched: boolean; ex?: number; ex2?: number }
  | { v: 1; t: 'ping'; stamp: number }
  | { v: 1; t: 'pong'; stamp: number }
  | { v: 1; t: 'bye' }
  | { v: 1; t: 'action-request'; requestId: string; targetId: string; action: SharedAction; x: number; y: number; z: number }
  | { v: 1; t: 'action-result'; requestId: string; ok: boolean; detail: string }
  /** Host -> one guest only: that guest's own worn clothing. Never broadcast. */
  | { v: 1; t: 'equipment'; worn: Partial<Record<WearSlotWire, string>> }
  /** Host -> the one guest who ate/used it: apply the item's effect to your own vitals (the host already removed the item). */
  | { v: 1; t: 'consumed'; itemId: string }
  | { v: 1; t: 'shared-state-chunk'; transferId: string; revision: number; index: number; total: number; data: string }
  // ---- Co-op layer (all additive; unknown packet types are ignored by older peers) ----
  | { v: 1; t: 'roster'; hostId: string; players: RosterEntry[] }
  | { v: 1; t: 'psnap'; pid: string; seq: number; x: number; y: number; z: number; yaw: number; speed: number; grounded: boolean; sprinting: boolean; crouched: boolean; ex?: number; ex2?: number }
  | { v: 1; t: 'chat'; text: string; from?: string; name?: string; ts?: number }
  | { v: 1; t: 'comm'; msg: CommsMessage }
  /** Host to one guest: the current state of that guest's conversation (or null when it ended). */
  | { v: 1; t: 'dialogue-view'; requestId: string; view: DialogueViewWire | null }
  | { v: 1; t: 'marker'; op: 'add'; marker: MarkerWire }
  | { v: 1; t: 'marker'; op: 'remove'; id: string }
  | { v: 1; t: 'markers-sync'; markers: MarkerWire[] }
  | { v: 1; t: 'missions'; rev: number; missions: MissionWire[] }
  | { v: 1; t: 'discover'; region: string }
  | { v: 1; t: 'vsig'; to?: string; from?: string; link: string; kind: 'offer' | 'answer' | 'ice' | 'bye'; data: unknown }
  | { v: 1; t: 'vstate'; from?: string; mic: VoiceMic; speaking: boolean; channel: VoiceChannel }
  | { v: 1; t: 'sync-request' }
  | { v: 1; t: 'kick'; reason: string };

export interface RemoteSnapshot {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly yaw: number;
  readonly speed: number;
  readonly grounded: boolean;
  readonly sprinting: boolean;
  readonly crouched: boolean;
  /** Facial expression code (index in the character expression list, 1..8). Absent means neutral. Optional and additive. */
  readonly ex?: number;
  /** Exact expression code, sent only for expressions that older peers cannot parse in `ex` (9..12). Additive. */
  readonly ex2?: number;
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
        && (value.voice === undefined || typeof value.voice === 'boolean') && (value.coop === undefined || isInt(value.coop, 0, 100))
        && (value.look === undefined || isLookWire(value.look))
        ? value as unknown as DuoPacket : null;
    case 'world-start':
      return isInt(value.seed, 0, 0xffffffff) ? value as unknown as DuoPacket : null;
    case 'roster':
      return isShortText(value.hostId, 80) && Array.isArray(value.players) && value.players.length <= 8
        && value.players.every(isRosterEntry) ? value as unknown as DuoPacket : null;
    case 'psnap':
      return isShortText(value.pid, 80) && isInt(value.seq, 0, Number.MAX_SAFE_INTEGER)
        && isFiniteRange(value.x, -100_000, 100_000) && isFiniteRange(value.y, -10_000, 10_000)
        && isFiniteRange(value.z, -100_000, 100_000) && isFiniteRange(value.yaw, -1000, 1000)
        && isFiniteRange(value.speed, 0, 30) && typeof value.grounded === 'boolean'
        && typeof value.sprinting === 'boolean' && typeof value.crouched === 'boolean'
        && (value.ex === undefined || isInt(value.ex, 0, LEGACY_MAX_EXPRESSION_CODE))
        && (value.ex2 === undefined || isInt(value.ex2, 0, MAX_EXPRESSION_CODE))
        ? value as unknown as DuoPacket : null;
    case 'chat':
      return typeof value.text === 'string' && value.text.length > 0 && value.text.length <= MAX_CHAT_TEXT
        && (value.from === undefined || isShortText(value.from, 80))
        && (value.name === undefined || isName(value.name))
        && (value.ts === undefined || isFiniteRange(value.ts, 0, 8.64e15))
        ? value as unknown as DuoPacket : null;
    case 'comm': {
      const msg = parseCommsMessage(value.msg);
      return msg ? ({ v: 1, t: 'comm', msg } as DuoPacket) : null;
    }
    case 'marker':
      if (value.op === 'add') return isMarkerWire(value.marker) ? value as unknown as DuoPacket : null;
      if (value.op === 'remove') return isShortText(value.id, 48) ? value as unknown as DuoPacket : null;
      return null;
    case 'markers-sync':
      return Array.isArray(value.markers) && value.markers.length <= MAX_MARKERS && value.markers.every(isMarkerWire)
        ? value as unknown as DuoPacket : null;
    case 'missions': {
      const list = parseMissionList(value.missions);
      return list && isInt(value.rev, 0, Number.MAX_SAFE_INTEGER) ? ({ v: 1, t: 'missions', rev: value.rev, missions: list } as DuoPacket) : null;
    }
    case 'discover':
      return isShortText(value.region, 64) ? value as unknown as DuoPacket : null;
    case 'vsig':
      return isShortText(value.link, 64) && (value.kind === 'offer' || value.kind === 'answer' || value.kind === 'ice' || value.kind === 'bye')
        && (value.to === undefined || isShortText(value.to, 80)) && (value.from === undefined || isShortText(value.from, 80))
        && JSON.stringify(value.data ?? null).length <= 12_000
        ? value as unknown as DuoPacket : null;
    case 'vstate':
      return (value.mic === 'off' || value.mic === 'muted' || value.mic === 'live') && typeof value.speaking === 'boolean'
        && (value.channel === 'party' || value.channel === 'near') && (value.from === undefined || isShortText(value.from, 80))
        ? value as unknown as DuoPacket : null;
    case 'sync-request':
      return value as unknown as DuoPacket;
    case 'kick':
      return isShortText(value.reason, 120) ? value as unknown as DuoPacket : null;
    case 'snapshot':
      return isInt(value.seq, 0, Number.MAX_SAFE_INTEGER)
        && isFiniteRange(value.x, -100_000, 100_000) && isFiniteRange(value.y, -10_000, 10_000)
        && isFiniteRange(value.z, -100_000, 100_000) && isFiniteRange(value.yaw, -1000, 1000)
        && isFiniteRange(value.speed, 0, 30) && typeof value.grounded === 'boolean'
        && typeof value.sprinting === 'boolean' && typeof value.crouched === 'boolean'
        && (value.ex === undefined || isInt(value.ex, 0, LEGACY_MAX_EXPRESSION_CODE))
        && (value.ex2 === undefined || isInt(value.ex2, 0, MAX_EXPRESSION_CODE))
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
    case 'consumed':
      return isShortText(value.itemId, 64) ? value as unknown as DuoPacket : null;
    case 'equipment': {
      if (!isRecord(value.worn)) return null;
      const keys = Object.keys(value.worn);
      if (keys.length > WEAR_SLOTS_WIRE.length) return null;
      for (const k of keys) {
        if (!(WEAR_SLOTS_WIRE as readonly string[]).includes(k) || !isShortText((value.worn as Record<string, unknown>)[k], 64)) return null;
      }
      return value as unknown as DuoPacket;
    }
    case 'dialogue-view':
      return isShortText(value.requestId, 80) && (value.view === null || isDialogueViewWire(value.view)) ? value as unknown as DuoPacket : null;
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
    case 'gather': case 'build': case 'refuel': case 'water': case 'fertilize': case 'harvest': case 'clear': case 'repair': case 'upgrade': case 'demolish':
      return Object.keys(value).length === 1;
    case 'equip': case 'consume':
      return Object.keys(value).length === 2 && isShortText(value.itemId, 64);
    case 'unequip':
      return Object.keys(value).length === 2 && typeof value.slot === 'string' && (WEAR_SLOTS_WIRE as readonly string[]).includes(value.slot);
    case 'deposit': case 'withdraw': case 'discard':
      return Object.keys(value).length === 3 && isShortText(value.itemId, 64) && isInt(value.count, 1, MAX_ITEM_OPERATION_COUNT);
    case 'plant':
      return Object.keys(value).length === 2 && isShortText(value.cropId, 64);
    case 'craft':
      return Object.keys(value).length === 2 && isShortText(value.recipeId, 64);
    case 'research':
      return Object.keys(value).length === 2 && isShortText(value.techId, 64);
    case 'experiment':
      return Object.keys(value).length === 2 && isShortText(value.experimentId, 64);
    case 'place':
      return Object.keys(value).length === 5 && isShortText(value.blueprintId, 64)
        && isFiniteRange(value.px, -100_000, 100_000) && isFiniteRange(value.pz, -100_000, 100_000) && isFiniteRange(value.rot, -1000, 1000);
    case 'block-place':
      return Object.keys(value).length === 4 && isShortText(value.kind, 24) && typeof value.stack === 'boolean' && isFiniteRange(value.yaw, -1000, 1000);
    case 'block-remove':
      return Object.keys(value).length === 1;
    case 'talk':
      return Object.keys(value).length === 2 && isShortText(value.npcId, 64);
    case 'narrative':
      return Object.keys(value).length === 4 && typeof value.op === 'string' && (REMOTE_OPS as readonly string[]).includes(value.op)
        && isShortText(value.id, 64) && typeof value.arg === 'string' && value.arg.length <= 48 && /^[A-Za-z0-9_:-]*$/.test(value.arg);
    case 'progress':
      return isProgressAction(value);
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
    && typeof value.crouched === 'boolean'
    && (value.ex === undefined || isInt(value.ex, 0, LEGACY_MAX_EXPRESSION_CODE))
    && (value.ex2 === undefined || isInt(value.ex2, 0, MAX_EXPRESSION_CODE));
}

/** Verify a requested interaction position is close to the most recent replicated avatar position. */
export function isActionPositionNearSnapshot(x: number, z: number, snapshot: RemoteSnapshot, maxDrift = 4): boolean {
  if (!Number.isFinite(x) || !Number.isFinite(z) || !Number.isFinite(maxDrift) || maxDrift < 0) return false;
  return Math.hypot(x - snapshot.x, z - snapshot.z) <= maxDrift;
}

function isRosterEntry(value: unknown): value is RosterEntry {
  if (!isRecord(value)) return false;
  return isShortText(value.id, 80) && isName(value.name) && isInt(value.color, 0, 0xffffff)
    && (value.role === 'host' || value.role === 'guest')
    && (value.rtt === null || isFiniteRange(value.rtt, 0, 600_000))
    && (value.mic === 'off' || value.mic === 'muted' || value.mic === 'live') && typeof value.speaking === 'boolean'
    && (value.link === 'webrtc' || value.link === 'relay' || value.link === 'local' || value.link === 'none')
    && (value.look === undefined || isLookWire(value.look));
}
export function isMarkerWire(value: unknown): value is MarkerWire {
  if (!isRecord(value)) return false;
  return isShortText(value.id, 48) && MARKER_KINDS.includes(value.kind as MarkerKind)
    && isFiniteRange(value.x, -100_000, 100_000) && isFiniteRange(value.y, -10_000, 10_000) && isFiniteRange(value.z, -100_000, 100_000)
    && typeof value.label === 'string' && value.label.length <= 40 && isShortText(value.owner, 80) && isName(value.ownerName);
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
