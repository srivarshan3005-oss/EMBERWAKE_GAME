/** Pure, testable audio settings model. Persisted under one localStorage key. */
export const AUDIO_KEY = 'emberwake.audio.v1';
export type AudioChannel = 'master' | 'music' | 'ambient' | 'effects' | 'ui';
export const AUDIO_CHANNELS: readonly AudioChannel[] = ['master', 'music', 'ambient', 'effects', 'ui'];

export interface AudioSettings {
  master: number; music: number; ambient: number; effects: number; ui: number;
  /** Mute everything. */
  muted: boolean;
  /** Per-channel mute. */
  mutedChannels: Partial<Record<Exclude<AudioChannel, 'master'>, boolean>>;
}

export const DEFAULT_AUDIO: AudioSettings = { master: 0.7, music: 0.4, ambient: 0.5, effects: 0.8, ui: 0.6, muted: false, mutedChannels: {} };

const clamp01 = (v: unknown, fallback: number): number => (typeof v === 'number' && Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : fallback);

export function sanitizeAudio(raw: unknown): AudioSettings {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const mc = (r['mutedChannels'] && typeof r['mutedChannels'] === 'object' ? r['mutedChannels'] : {}) as Record<string, unknown>;
  const out: AudioSettings = {
    master: clamp01(r['master'], DEFAULT_AUDIO.master), music: clamp01(r['music'], DEFAULT_AUDIO.music),
    ambient: clamp01(r['ambient'], DEFAULT_AUDIO.ambient), effects: clamp01(r['effects'], DEFAULT_AUDIO.effects),
    ui: clamp01(r['ui'], DEFAULT_AUDIO.ui), muted: r['muted'] === true, mutedChannels: {},
  };
  for (const c of ['music', 'ambient', 'effects', 'ui'] as const) if (mc[c] === true) out.mutedChannels[c] = true;
  return out;
}

export function loadAudio(storage: Pick<Storage, 'getItem'> | null): AudioSettings {
  try { return sanitizeAudio(JSON.parse(storage?.getItem(AUDIO_KEY) ?? '{}')); } catch { return sanitizeAudio({}); }
}

export function saveAudio(storage: Pick<Storage, 'setItem'> | null, s: AudioSettings): void {
  try { storage?.setItem(AUDIO_KEY, JSON.stringify(s)); } catch { /* session only */ }
}

/** Linear gain for one channel bus (master is a separate bus, so it is not multiplied here). */
export function channelGain(s: AudioSettings, channel: Exclude<AudioChannel, 'master'>): number {
  return s.muted || s.mutedChannels[channel] ? 0 : s[channel];
}
export function masterGain(s: AudioSettings): number { return s.muted ? 0 : s.master; }
