import type { Logger } from '@/core/Logger';
import { silentLogger } from '@/core/Logger';
import type {
  AudioBus,
  IAssetService,
  IAudioService,
  SoundHandle,
  SoundPlayOptions,
  SynthSpec,
} from '@/shared/contracts/engine';
import type { Vec3 } from '@/shared/types';

type PlayBus = Exclude<AudioBus, 'master'>;

type SoundDef =
  | { kind: 'synth'; specs: readonly SynthSpec[] }
  | { kind: 'buffer'; buffer: AudioBuffer; bus: PlayBus }
  | { kind: 'encoded'; data: ArrayBuffer; bus: PlayBus };

interface Voice {
  stop(fade: number): void;
}

export interface AudioServiceOptions {
  /** Creates the AudioContext. Only called on the first user gesture (browsers forbid earlier starts). */
  factory?: () => AudioContext | null;
  supported?: () => boolean;
  assets?: IAssetService;
  log?: Logger;
  onUnlocked?: () => void;
}

const BUS_NAMES: readonly AudioBus[] = ['master', 'music', 'sfx', 'ui', 'voice'];

function defaultFactory(): AudioContext | null {
  const g = globalThis as { AudioContext?: typeof AudioContext; webkitAudioContext?: typeof AudioContext };
  const Ctor = g.AudioContext ?? g.webkitAudioContext;
  return Ctor ? new Ctor({ latencyHint: 'interactive' }) : null;
}

/**
 * Web Audio mixer with master/music/sfx/ui/voice buses, spatial one-shots, music crossfade and
 * procedural synth sounds (so original effects need no asset files). Every call is a safe no-op when
 * audio is unsupported or still locked behind the browser's autoplay policy.
 */
export class AudioService implements IAudioService {
  private ctx: AudioContext | null = null;
  private readonly nodes = new Map<AudioBus, GainNode>();
  private readonly sounds = new Map<string, SoundDef>();
  private readonly volumes: Record<AudioBus, number> = { master: 0.8, music: 0.6, sfx: 0.9, ui: 0.8, voice: 1 };
  private mutedFlag = false;
  private unlockedFlag = false;
  private music: { id: string; voice: Voice | null } | null = null;
  private pendingMusic: { id: string; fade: number } | null = null;
  private noise: AudioBuffer | null = null;
  private readonly active = new Set<Voice>();
  private readonly log: Logger;

  constructor(private readonly options: AudioServiceOptions = {}) {
    this.log = options.log ?? silentLogger;
  }

  get available(): boolean {
    if (this.ctx) return true;
    if (this.options.supported) return this.options.supported();
    const g = globalThis as { AudioContext?: unknown; webkitAudioContext?: unknown };
    return Boolean(g.AudioContext ?? g.webkitAudioContext);
  }

  /** The shared AudioContext once created (read-only; used by co-op voice activity detection). */
  get context(): AudioContext | null {
    return this.ctx;
  }

  get unlocked(): boolean {
    return this.unlockedFlag;
  }

  get muted(): boolean {
    return this.mutedFlag;
  }

  /** Must be called from a user gesture. Idempotent. */
  async unlock(): Promise<boolean> {
    if (this.unlockedFlag) return true;
    if (!this.available) return false;
    try {
      const ctx = this.ensureContext();
      if (!ctx) return false;
      if (ctx.state !== 'running') await ctx.resume();
      if (ctx.state !== 'running') return false;
      this.unlockedFlag = true;
      await this.decodePending(ctx);
      this.options.onUnlocked?.();
      if (this.pendingMusic) {
        const { id, fade } = this.pendingMusic;
        this.pendingMusic = null;
        this.playMusic(id, fade);
      }
      return true;
    } catch (error) {
      this.log.warn('audio unlock failed', error);
      return false;
    }
  }

  async suspend(): Promise<void> {
    if (this.ctx?.state === 'running') await this.ctx.suspend().catch(() => undefined);
  }

  async resume(): Promise<void> {
    if (this.unlockedFlag && this.ctx?.state === 'suspended') await this.ctx.resume().catch(() => undefined);
  }

  registerSynth(id: string, spec: SynthSpec | readonly SynthSpec[]): void {
    this.sounds.set(id, { kind: 'synth', specs: Array.isArray(spec) ? (spec as readonly SynthSpec[]) : [spec as SynthSpec] });
  }

  async registerBuffer(id: string, source: string | AudioBuffer, bus: PlayBus = 'sfx'): Promise<boolean> {
    if (typeof source !== 'string') {
      this.sounds.set(id, { kind: 'buffer', buffer: source, bus });
      return true;
    }
    if (!this.options.assets) return false;
    try {
      const data = await this.options.assets.load<ArrayBuffer>('arrayBuffer', source);
      this.options.assets.release('arrayBuffer', source);
      this.sounds.set(id, { kind: 'encoded', data, bus });
      if (this.ctx) await this.decodePending(this.ctx);
      return true;
    } catch (error) {
      this.log.warn(`audio asset "${source}" failed to load; "${id}" stays silent`, error);
      return false;
    }
  }

  has(id: string): boolean {
    return this.sounds.has(id);
  }

  play(id: string, options: SoundPlayOptions = {}): SoundHandle | null {
    const ctx = this.ctx;
    const def = this.sounds.get(id);
    if (!ctx || !this.unlockedFlag || !def || def.kind === 'encoded') return null;
    const bus = options.bus ?? (def.kind === 'buffer' ? def.bus : 'sfx');
    const busNode = this.nodes.get(bus);
    if (!busNode) return null;
    try {
      const out = this.spatialOutput(ctx, busNode, options.position);
      const level = Math.min(1, Math.max(0, options.volume ?? 1));
      const voices = def.kind === 'synth' ? def.specs.map((spec) => this.synthVoice(ctx, out, spec, level)) : [this.bufferVoice(ctx, out, def.buffer, options, level)];
      const voice: Voice = { stop: (fade) => voices.forEach((v) => v.stop(fade)) };
      this.active.add(voice);
      return { stop: (fade = 0) => { voice.stop(fade); this.active.delete(voice); } };
    } catch (error) {
      this.log.warn(`playing "${id}" failed`, error);
      return null;
    }
  }

  playMusic(id: string, fadeSeconds = 1): SoundHandle | null {
    if (!this.unlockedFlag) {
      this.pendingMusic = { id, fade: fadeSeconds };
      return null;
    }
    if (this.music?.id === id) return null;
    this.stopMusic(fadeSeconds);
    const handle = this.play(id, { bus: 'music', loop: true, fadeIn: fadeSeconds });
    this.music = { id, voice: handle ? { stop: (fade) => handle.stop(fade) } : null };
    return handle;
  }

  stopMusic(fadeSeconds = 1): void {
    this.pendingMusic = null;
    this.music?.voice?.stop(fadeSeconds);
    this.music = null;
  }

  setBusVolume(bus: AudioBus, volume: number): void {
    this.volumes[bus] = Math.min(1, Math.max(0, Number.isFinite(volume) ? volume : 0));
    this.applyGain(bus);
  }

  getBusVolume(bus: AudioBus): number {
    return this.volumes[bus];
  }

  setMuted(muted: boolean): void {
    this.mutedFlag = muted;
    this.applyGain('master');
  }

  setListener(position: Vec3, yaw: number): void {
    const listener = this.ctx?.listener;
    if (!listener || !this.unlockedFlag) return;
    const fx = -Math.sin(yaw);
    const fz = -Math.cos(yaw);
    try {
      if (listener.positionX) {
        listener.positionX.value = position.x;
        listener.positionY.value = position.y;
        listener.positionZ.value = position.z;
        listener.forwardX.value = fx;
        listener.forwardY.value = 0;
        listener.forwardZ.value = fz;
        listener.upX.value = 0;
        listener.upY.value = 1;
        listener.upZ.value = 0;
      } else {
        listener.setPosition(position.x, position.y, position.z);
        listener.setOrientation(fx, 0, fz, 0, 1, 0);
      }
    } catch {
      /* listener updates are cosmetic: never let them break a frame */
    }
  }

  stopAll(): void {
    for (const voice of [...this.active]) voice.stop(0);
    this.active.clear();
    this.music = null;
    this.pendingMusic = null;
  }

  dispose(): void {
    this.stopAll();
    const ctx = this.ctx;
    this.ctx = null;
    this.nodes.clear();
    this.unlockedFlag = false;
    void ctx?.close().catch(() => undefined);
  }

  // ───────────── internals ─────────────

  private ensureContext(): AudioContext | null {
    if (this.ctx) return this.ctx;
    const ctx = (this.options.factory ?? defaultFactory)();
    if (!ctx) return null;
    this.ctx = ctx;
    const master = ctx.createGain();
    master.connect(ctx.destination);
    this.nodes.set('master', master);
    for (const bus of BUS_NAMES) {
      if (bus === 'master') continue;
      const node = ctx.createGain();
      node.connect(master);
      this.nodes.set(bus, node);
    }
    for (const bus of BUS_NAMES) this.applyGain(bus, true);
    return ctx;
  }

  private applyGain(bus: AudioBus, immediate = false): void {
    const node = this.nodes.get(bus);
    const ctx = this.ctx;
    if (!node || !ctx) return;
    const target = bus === 'master' && this.mutedFlag ? 0 : this.volumes[bus];
    if (immediate) node.gain.value = target;
    else node.gain.setTargetAtTime(target, ctx.currentTime, 0.03);
  }

  private async decodePending(ctx: AudioContext): Promise<void> {
    for (const [id, def] of [...this.sounds]) {
      if (def.kind !== 'encoded') continue;
      try {
        const buffer = await ctx.decodeAudioData(def.data.slice(0));
        this.sounds.set(id, { kind: 'buffer', buffer, bus: def.bus });
      } catch (error) {
        this.log.warn(`decoding audio "${id}" failed`, error);
        this.sounds.delete(id);
      }
    }
  }

  private spatialOutput(ctx: AudioContext, bus: GainNode, position?: Vec3): AudioNode {
    if (!position) return bus;
    const panner = ctx.createPanner();
    panner.panningModel = 'equalpower';
    panner.distanceModel = 'inverse';
    panner.refDistance = 6;
    panner.maxDistance = 240;
    panner.rolloffFactor = 1.2;
    if (panner.positionX) {
      panner.positionX.value = position.x;
      panner.positionY.value = position.y;
      panner.positionZ.value = position.z;
    } else {
      panner.setPosition(position.x, position.y, position.z);
    }
    panner.connect(bus);
    return panner;
  }

  private envelope(ctx: AudioContext, out: AudioNode): GainNode {
    const gain = ctx.createGain();
    gain.connect(out);
    return gain;
  }

  private synthVoice(ctx: AudioContext, out: AudioNode, spec: SynthSpec, level: number): Voice {
    const t0 = ctx.currentTime;
    const end = t0 + Math.max(0.02, spec.duration);
    const attack = Math.min(spec.attack ?? 0.005, spec.duration / 2);
    const env = this.envelope(ctx, out);
    env.gain.setValueAtTime(0.0001, t0);
    env.gain.linearRampToValueAtTime(Math.max(0.0002, (spec.gain ?? 0.4) * level), t0 + attack);
    env.gain.exponentialRampToValueAtTime(0.0001, end);
    let source: AudioScheduledSourceNode;
    if (spec.wave === 'noise') {
      const noise = ctx.createBufferSource();
      noise.buffer = this.noiseBuffer(ctx);
      noise.loop = true;
      noise.connect(env);
      source = noise;
    } else {
      const osc = ctx.createOscillator();
      osc.type = spec.wave;
      osc.frequency.setValueAtTime(spec.frequency, t0);
      if (spec.endFrequency && spec.endFrequency !== spec.frequency) osc.frequency.exponentialRampToValueAtTime(Math.max(1, spec.endFrequency), end);
      osc.connect(env);
      source = osc;
    }
    source.start(t0);
    source.stop(end + 0.02);
    return { stop: (fade) => this.fadeOut(ctx, env, source, fade) };
  }

  private bufferVoice(ctx: AudioContext, out: AudioNode, buffer: AudioBuffer, options: SoundPlayOptions, level: number): Voice {
    const env = this.envelope(ctx, out);
    const source = ctx.createBufferSource();
    source.buffer = buffer;
    source.loop = options.loop === true;
    source.playbackRate.value = options.rate ?? 1;
    source.connect(env);
    const now = ctx.currentTime;
    if (options.fadeIn && options.fadeIn > 0) {
      env.gain.setValueAtTime(0.0001, now);
      env.gain.linearRampToValueAtTime(Math.max(0.0001, level), now + options.fadeIn);
    } else {
      env.gain.value = level;
    }
    source.start();
    return { stop: (fade) => this.fadeOut(ctx, env, source, fade) };
  }

  private fadeOut(ctx: AudioContext, env: GainNode, source: AudioScheduledSourceNode, fade: number): void {
    try {
      const now = ctx.currentTime;
      env.gain.cancelScheduledValues(now);
      env.gain.setValueAtTime(Math.max(0.0001, env.gain.value), now);
      env.gain.linearRampToValueAtTime(0.0001, now + Math.max(0.01, fade));
      source.stop(now + Math.max(0.01, fade) + 0.02);
    } catch {
      /* already stopped */
    }
  }

  private noiseBuffer(ctx: AudioContext): AudioBuffer {
    if (this.noise) return this.noise;
    const buffer = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    let seed = 0x9e3779b9; // deterministic white noise: no Math.random in audio code
    for (let i = 0; i < data.length; i++) {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      data[i] = (seed / 0xffffffff) * 2 - 1;
    }
    this.noise = buffer;
    return buffer;
  }
}

/** Original procedural sound set used by the foundation flow. Other teams register their own ids. */
export const BUILT_IN_SYNTHS: Readonly<Record<string, SynthSpec | readonly SynthSpec[]>> = {
  'ui.click': { wave: 'triangle', frequency: 620, endFrequency: 440, duration: 0.07, gain: 0.25 },
  'ui.confirm': [
    { wave: 'triangle', frequency: 520, duration: 0.12, gain: 0.25 },
    { wave: 'triangle', frequency: 780, duration: 0.2, gain: 0.2 },
  ],
  'ui.back': { wave: 'triangle', frequency: 420, endFrequency: 280, duration: 0.1, gain: 0.22 },
  'ui.error': { wave: 'square', frequency: 180, endFrequency: 120, duration: 0.18, gain: 0.18 },
  'match.countdown': { wave: 'sine', frequency: 660, duration: 0.16, gain: 0.3 },
  'match.start': [
    { wave: 'sawtooth', frequency: 330, endFrequency: 660, duration: 0.5, gain: 0.22 },
    { wave: 'sine', frequency: 990, duration: 0.45, gain: 0.18 },
  ],
  'match.victory': [
    { wave: 'triangle', frequency: 523, duration: 0.25, gain: 0.28 },
    { wave: 'triangle', frequency: 659, duration: 0.4, gain: 0.24 },
    { wave: 'triangle', frequency: 784, duration: 0.7, gain: 0.22 },
  ],
  'match.defeat': { wave: 'sawtooth', frequency: 260, endFrequency: 90, duration: 0.9, gain: 0.22 },
  'player.death': [
    { wave: 'sawtooth', frequency: 200, endFrequency: 55, duration: 0.8, gain: 0.25 },
    { wave: 'noise', frequency: 0, duration: 0.5, gain: 0.12 },
  ],
  'player.respawn': { wave: 'sine', frequency: 330, endFrequency: 880, duration: 0.5, gain: 0.25 },
};
