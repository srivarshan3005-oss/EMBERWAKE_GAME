import { createToken } from '@/core/ServiceRegistry';
import type { GameContext, GameModule } from '@/shared/contracts/module';
import type { AudioBus, SynthSpec } from '@/shared/contracts/engine';
import { Tokens } from '@/shared/tokens';
import type { CommsMessage } from '@/comms/types';

/**
 * Co-op / communication audio layered on the Claude 6 engine audio mixer (`Tokens.Audio`). It owns no second mixer:
 * every cue is a procedural synth sound played through the engine's sfx/ui buses, volumes and mute live in the
 * single Settings service, and NPC speech uses the browser's speech synthesis (optional, off by default).
 */
export type CueName =
  | 'gather' | 'craft' | 'build' | 'research' | 'discovery' | 'mission' | 'missionComplete' | 'announce' | 'revival'
  | 'chat' | 'join' | 'leave' | 'ping' | 'pingDanger' | 'pttOn' | 'pttOff' | 'mute' | 'unmute' | 'error' | 'settlement'
  | 'alert' | 'npcTalk';

export type CoopBus = 'master' | 'music' | 'sfx' | 'ui';

export interface CoopAudioSettings { master: number; music: number; sfx: number; ui: number; muted: boolean; npcSpeech: boolean }

export interface CoopAudioEngine {
  /** The shared Web Audio context once unlocked (used by voice activity detection). */
  readonly ctx: AudioContext | null;
  readonly settings: CoopAudioSettings;
  unlock(): void;
  setVolume(bus: CoopBus, value: number): void;
  setMuted(muted: boolean): void;
  setNpcSpeech(enabled: boolean): void;
  playCue(cue: CueName, opts?: { gain?: number; pan?: number }): void;
}

export interface CoopAudioService {
  readonly engine: CoopAudioEngine;
  cue(name: CueName, opts?: { gain?: number; pan?: number }): void;
  unlock(): void;
  /** Lower game audio while a teammate speaks. */
  setDuck(active: boolean): void;
}
export const CoopAudioToken = createToken<CoopAudioService>('CoopAudioService');

interface Note { f: number; d: number; wave?: SynthSpec['wave']; g: number; at?: number; to?: number }

/** Sequenced synth recipes (frequency, duration, wave, gain, delay, glide target). */
export const CUES: Readonly<Record<CueName, readonly Note[]>> = {
  gather: [{ f: 700, d: 0.09, wave: 'noise', g: 0.18 }, { f: 180, d: 0.08, wave: 'triangle', g: 0.18, to: 90 }],
  craft: [{ f: 520, d: 0.06, wave: 'square', g: 0.1 }, { f: 780, d: 0.06, wave: 'square', g: 0.1, at: 0.07 }],
  build: [{ f: 400, d: 0.11, wave: 'noise', g: 0.25 }, { f: 110, d: 0.12, wave: 'sine', g: 0.3, to: 60 }],
  research: [523, 659, 784, 1047].map((f, i) => ({ f, d: 0.22, wave: 'sine' as const, g: 0.16, at: i * 0.08 })),
  discovery: [392, 587, 784].map((f, i) => ({ f, d: 0.35, wave: 'triangle' as const, g: 0.17, at: i * 0.12 })),
  mission: [{ f: 440, d: 0.18, wave: 'sine', g: 0.18 }, { f: 660, d: 0.28, wave: 'sine', g: 0.18, at: 0.14 }],
  missionComplete: [523, 659, 784, 1047, 1319].map((f, i) => ({ f, d: 0.4, wave: 'triangle' as const, g: 0.17, at: i * 0.09 })),
  announce: [{ f: 330, d: 0.25, wave: 'sine', g: 0.2 }, { f: 247, d: 0.4, wave: 'sine', g: 0.2, at: 0.2 }],
  revival: [262, 330, 392, 523, 659].map((f, i) => ({ f, d: 0.9, wave: 'sine' as const, g: 0.13, at: i * 0.14 })),
  chat: [{ f: 880, d: 0.07, wave: 'sine', g: 0.12 }, { f: 1175, d: 0.09, wave: 'sine', g: 0.12, at: 0.06 }],
  join: [{ f: 392, d: 0.12, wave: 'triangle', g: 0.16 }, { f: 587, d: 0.18, wave: 'triangle', g: 0.16, at: 0.1 }],
  leave: [{ f: 587, d: 0.12, wave: 'triangle', g: 0.14 }, { f: 392, d: 0.2, wave: 'triangle', g: 0.14, at: 0.1 }],
  ping: [{ f: 1320, d: 0.12, wave: 'sine', g: 0.18 }, { f: 1760, d: 0.18, wave: 'sine', g: 0.15, at: 0.1 }],
  pingDanger: [{ f: 520, d: 0.12, wave: 'sawtooth', g: 0.12 }, { f: 520, d: 0.12, wave: 'sawtooth', g: 0.12, at: 0.18 }],
  pttOn: [{ f: 900, d: 0.05, wave: 'sine', g: 0.1 }],
  pttOff: [{ f: 600, d: 0.06, wave: 'sine', g: 0.08 }],
  mute: [{ f: 500, d: 0.1, wave: 'sine', g: 0.1, to: 300 }],
  unmute: [{ f: 400, d: 0.1, wave: 'sine', g: 0.1, to: 700 }],
  error: [{ f: 200, d: 0.18, wave: 'sawtooth', g: 0.14, to: 120 }],
  settlement: [330, 392, 494, 659].map((f, i) => ({ f, d: 0.5, wave: 'sine' as const, g: 0.14, at: i * 0.1 })),
  alert: [0, 0.2, 0.4].map((at) => ({ f: 740, d: 0.12, wave: 'square' as const, g: 0.1, at })),
  npcTalk: [{ f: 300, d: 0.05, wave: 'triangle', g: 0.1 }],
};

const CUE_BUS: Partial<Record<CueName, 'sfx' | 'ui'>> = {
  chat: 'ui', join: 'ui', leave: 'ui', ping: 'ui', pingDanger: 'ui', pttOn: 'ui', pttOff: 'ui', mute: 'ui', unmute: 'ui', error: 'ui',
  announce: 'ui', mission: 'ui', missionComplete: 'ui', research: 'ui', discovery: 'ui', settlement: 'ui', alert: 'ui', revival: 'ui', npcTalk: 'ui',
};

const NPC_SPEECH_KEY = 'emberwake.coop.npcSpeech.v1';
const DUCK_FACTOR = 0.35;

function readNpcSpeech(): boolean {
  try { return globalThis.localStorage?.getItem(NPC_SPEECH_KEY) === '1'; } catch { return false; }
}

export class CoopAudioModule implements GameModule {
  readonly id = 'coop-audio';
  readonly dependsOn = ['settings', 'audio', 'ui', 'player'] as const;
  /** Cooperative audio never blocks offline play. */
  readonly optional = true;

  private ctx!: GameContext;
  private readonly offs: Array<() => void> = [];
  private npcSpeech = readNpcSpeech();
  private ducked = false;
  private baseVolumes: { music: number; sfx: number } | null = null;
  private readonly timers = new Set<ReturnType<typeof setTimeout>>();

  init(ctx: GameContext): void {
    this.ctx = ctx;
    const audio = ctx.services.get(Tokens.Audio);
    for (const [name, notes] of Object.entries(CUES) as Array<[CueName, readonly Note[]]>) {
      notes.forEach((n, i) => audio.registerSynth(`coop.${name}.${i}`, {
        wave: n.wave ?? 'sine', frequency: n.f, ...(n.to ? { endFrequency: n.to } : {}), duration: n.d, gain: n.g,
      }));
    }
    // eslint-disable-next-line @typescript-eslint/no-this-alias
    const self = this;
    const engine: CoopAudioEngine = {
      get ctx() { return (ctx.services.get(Tokens.Audio) as unknown as { context?: AudioContext | null }).context ?? null; },
      get settings() { return self.settings(); },
      unlock: () => { void ctx.services.get(Tokens.Audio).unlock?.(); },
      setVolume: (bus, value) => { const v = Math.min(1, Math.max(0, value)); ctx.services.get(Tokens.Settings).update({ audio: { [bus]: v } }); ctx.services.get(Tokens.Settings).persist(); },
      setMuted: (muted) => { ctx.services.get(Tokens.Settings).update({ audio: { muted } }); ctx.services.get(Tokens.Settings).persist(); },
      setNpcSpeech: (enabled) => { self.npcSpeech = enabled; try { globalThis.localStorage?.setItem(NPC_SPEECH_KEY, enabled ? '1' : '0'); } catch { /* session only */ } },
      playCue: (cue, opts) => this.playCue(cue, opts),
    };
    ctx.services.register(CoopAudioToken, {
      engine,
      cue: (name, opts) => this.playCue(name, opts),
      unlock: () => engine.unlock(),
      setDuck: (active) => this.setDuck(active),
    });

    const bus = ctx.events as unknown as { on: (t: string, h: (p: never) => void) => () => void };
    const on = <T,>(type: string, h: (p: T) => void): void => { this.offs.push(bus.on(type, h as (p: never) => void)); };
    on<{ message: CommsMessage; local: boolean }>('comms:message', ({ message }) => this.onMessage(message));
    on<{ position: { x: number; y: number; z: number } }>('resource:gathered', ({ position }) => {
      const p = ctx.services.get(Tokens.Player).position;
      const d = Math.hypot(position.x - p.x, position.z - p.z);
      if (d < 14) this.playCue('gather', { gain: Math.max(0.15, 1 - d / 14) });
    });
    on('craft:completed', () => this.playCue('craft'));
    on('structure:completed', () => this.playCue('build'));
    on('coop:peerJoined', () => this.playCue('join'));
    on('coop:peerLeft', () => this.playCue('leave'));
    on<{ kind: string }>('coop:marker', ({ kind }) => this.playCue(kind === 'danger' ? 'pingDanger' : 'ping'));
    on('coop:chat', () => this.playCue('chat'));
    on<{ cue: CueName }>('audio:cue', ({ cue }) => this.playCue(cue));
  }

  private settings(): CoopAudioSettings {
    const a = this.ctx.services.get(Tokens.Settings).values.audio;
    return { master: a.master, music: a.music, sfx: a.sfx, ui: a.ui, muted: a.muted, npcSpeech: this.npcSpeech };
  }

  playCue(name: CueName, opts: { gain?: number; pan?: number } = {}): void {
    const audio = this.ctx.services.tryGet(Tokens.Audio);
    const notes = CUES[name];
    if (!audio || !audio.unlocked || !notes) return; // locked behind the browser's gesture policy: a safe no-op
    const bus: AudioBus = CUE_BUS[name] ?? 'sfx';
    const volume = Math.min(1, Math.max(0, opts.gain ?? 1));
    notes.forEach((n, i) => {
      const play = (): void => { audio.play(`coop.${name}.${i}`, { bus: bus as Exclude<AudioBus, 'master'>, volume }); };
      if (!n.at) play();
      else {
        const t = setTimeout(() => { this.timers.delete(t); play(); }, n.at * 1000);
        this.timers.add(t);
      }
    });
  }

  /** Lowers music and effects while a teammate speaks, then restores exactly what the player had set. */
  setDuck(active: boolean): void {
    const audio = this.ctx.services.tryGet(Tokens.Audio);
    if (!audio || active === this.ducked) return;
    this.ducked = active;
    if (active) {
      this.baseVolumes = { music: audio.getBusVolume('music'), sfx: audio.getBusVolume('sfx') };
      audio.setBusVolume('music', this.baseVolumes.music * DUCK_FACTOR);
      audio.setBusVolume('sfx', this.baseVolumes.sfx * DUCK_FACTOR);
    } else if (this.baseVolumes) {
      const s = this.ctx.services.get(Tokens.Settings).values.audio;
      audio.setBusVolume('music', s.music);
      audio.setBusVolume('sfx', s.sfx);
      this.baseVolumes = null;
    }
  }

  private onMessage(m: CommsMessage): void {
    switch (m.kind) {
      case 'npc': if (m.source) this.speak(m.source, m.text); return;
      case 'research': this.playCue('research'); return;
      case 'discovery': this.playCue('discovery'); return;
      case 'mission': this.playCue(/complete/i.test(m.title) ? 'missionComplete' : 'mission'); return;
      case 'revival': this.playCue('revival'); return;
      case 'settlement': this.playCue(m.priority === 'high' ? 'settlement' : 'announce'); return;
      case 'event': this.playCue(m.priority === 'high' ? 'alert' : 'announce'); return;
      case 'diplomacy': case 'trade': case 'community': if (m.priority !== 'low') this.playCue('announce'); return;
      case 'chat': this.playCue('chat'); return;
      case 'system': if (m.priority === 'high') this.playCue('alert'); return;
    }
  }

  /** A short blip per speaker, plus optional browser speech synthesis. */
  private speak(name: string, text: string): void {
    this.playCue('npcTalk');
    if (!this.npcSpeech || typeof speechSynthesis === 'undefined' || typeof SpeechSynthesisUtterance === 'undefined') return;
    try {
      speechSynthesis.cancel();
      const u = new SpeechSynthesisUtterance(`${name}. ${text}`.slice(0, 240));
      u.volume = Math.min(1, this.settings().ui);
      speechSynthesis.speak(u);
    } catch { /* speech is optional */ }
  }

  dispose(): void {
    for (const off of this.offs) off();
    this.offs.length = 0;
    for (const t of this.timers) clearTimeout(t);
    this.timers.clear();
    this.setDuck(false);
    this.ctx.services.unregister(CoopAudioToken);
  }
}
