/** Shared message model for humanity communication: NPCs, settlement, research, missions, community. */

export const COMMS_KINDS = [
  'npc', 'settlement', 'research', 'mission', 'revival', 'discovery', 'community',
  'trade', 'diplomacy', 'event', 'system', 'chat',
] as const;
export type CommsKind = (typeof COMMS_KINDS)[number];
export type CommsPriority = 'low' | 'normal' | 'high';

export interface CommsMessage {
  readonly id: string;
  readonly kind: CommsKind;
  readonly title: string;
  readonly text: string;
  /** Wall-clock ms when the message was created (informational only). */
  readonly ts: number;
  readonly priority: CommsPriority;
  /** Speaker / origin label, e.g. an NPC name or a player name. */
  readonly source?: string;
}

export const MAX_COMMS_TITLE = 60;
export const MAX_COMMS_TEXT = 280;

export function isCommsKind(value: unknown): value is CommsKind {
  return typeof value === 'string' && (COMMS_KINDS as readonly string[]).includes(value);
}

/** Strict validation for messages arriving over the network. Returns a clean copy or null. */
export function parseCommsMessage(value: unknown): CommsMessage | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return null;
  const v = value as Record<string, unknown>;
  if (typeof v.id !== 'string' || v.id.length === 0 || v.id.length > 64) return null;
  if (!isCommsKind(v.kind)) return null;
  if (typeof v.title !== 'string' || v.title.length > MAX_COMMS_TITLE) return null;
  if (typeof v.text !== 'string' || v.text.length === 0 || v.text.length > MAX_COMMS_TEXT) return null;
  if (typeof v.ts !== 'number' || !Number.isFinite(v.ts)) return null;
  const priority: CommsPriority = v.priority === 'low' || v.priority === 'high' ? v.priority : 'normal';
  if (v.source !== undefined && (typeof v.source !== 'string' || v.source.length > 40)) return null;
  return {
    id: v.id, kind: v.kind, title: v.title, text: v.text, ts: v.ts, priority,
    ...(typeof v.source === 'string' ? { source: v.source } : {}),
  };
}

/** Strips control characters and angle brackets, collapses whitespace, bounds the length. */
export function cleanText(value: string, max: number): string {
  // eslint-disable-next-line no-control-regex
  return value.replace(/[\u0000-\u001f\u007f<>]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
}
