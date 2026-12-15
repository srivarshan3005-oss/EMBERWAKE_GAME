import type {} from '@/civilization';
import { CivilizationWorldToken } from '@/civilization/FoundationCivilizationModule';
import { createToken } from '@/core/ServiceRegistry';
import type {} from '@/gameplay/FoundationGameplayModule';
import type { FrameInfo, GameContext, GameModule } from '@/shared/contracts/module';
import { Tokens } from '@/shared/tokens';
import { ClimateServiceToken } from '@/world/ClimateModule';
import { AUDIO_CHANNELS, channelGain, loadAudio, masterGain, saveAudio, type AudioChannel, type AudioSettings } from './audioSettings';

export const AudioToken = createToken<AudioModule>('Audio');
type Bus = Exclude<AudioChannel, 'master'>;

const MUSIC_MODES = {
  lobby: { scale: [196, 233, 262, 294, 349, 392], pattern: [0, 2, 4, 2, 1, 3, 5, 3], every: 2.2, length: 3.2 },
  explore: { scale: [220, 262, 294, 330, 392, 440], pattern: [0, 2, 4, 3, 1, 5, 3, 2], every: 3.2, length: 2.4 },
  mission: { scale: [247, 294, 330, 392, 440, 494], pattern: [0, 3, 2, 4, 3, 5, 4, 2], every: 2.0, length: 1.8 },
} as const;
export type MusicMode = keyof typeof MUSIC_MODES;

/** Original synthesized audio: no asset files. Every sound routes through channel buses -> master -> destination. */
export class AudioModule implements GameModule {
  readonly id = 'audio';
  readonly dependsOn = ['ui', 'game', 'player', 'climate'] as const;
  private ctx!: GameContext;
  private audio: AudioContext | null = null;
  private master: GainNode | null = null;
  private buses: Partial<Record<Bus, GainNode>> = {};
  private loopSources: AudioBufferSourceNode[] = [];
  private layers: Record<'wind' | 'rain' | 'water' | 'settlement', GainNode | null> = { wind: null, rain: null, water: null, settlement: null };
  private settings: AudioSettings = loadAudio(null);
  private storage: Storage | null = null;
  private readonly offs: Array<() => void> = [];
  private readonly live = new Set<OscillatorNode>();
  private disposed = false;
  private missionUntil = 0;
  private clock = 0;
  private wait = 0;
  private beat = 0;
  private musicWait = 0;
  private footstepWait = 0;
  private forestWait = 0;
  private waterNear = false;
  private settlementNear = false;
  private lastToastTone = -1;
  /** Test/diagnostic counters. */
  readonly stats = { started: 0, tones: 0 };

  init(ctx: GameContext): void {
    this.ctx = ctx;
    ctx.services.register(AudioToken, this);
    try { this.storage = typeof localStorage === 'undefined' ? null : localStorage; } catch { this.storage = null; }
    this.settings = loadAudio(this.storage);
    const start = (): void => this.start();
    const click = (e: Event): void => { if ((e.target as Element | null)?.closest?.('button')) this.tone([520], 0.06, 'ui'); };
    document.addEventListener('pointerdown', start);
    document.addEventListener('keydown', start);
    document.addEventListener('click', click);
    const on = ctx.events.on.bind(ctx.events);
    // Civilization-team events are emitted on the shared bus without GameEvents typing.
    const bus = ctx.events as unknown as { on: (type: string, handler: (payload: unknown) => void) => () => void };
    const loose = (type: string, handler: (payload: unknown) => void): (() => void) => bus.on(type, handler);
    this.offs.push(
      () => document.removeEventListener('pointerdown', start),
      () => document.removeEventListener('keydown', start),
      () => document.removeEventListener('click', click),
      // Gathering / mining: lower, grittier knock for stone and ore, softer rustle otherwise.
      on('resource:gathered', (p) => this.tone(/stone|ore|rock|iron|copper|coal|clay/i.test(JSON.stringify(p)) ? [150, 95, 130] : [190, 140], 0.09)),
      on('craft:completed', () => this.tone([330, 440, 554], 0.12)),
      on('structure:placed', () => this.tone([110, 90], 0.14)),
      on('structure:completed', () => this.tone([220, 330, 440], 0.14)),
      on('research:completed', () => this.tone([523, 659, 784], 0.18)),
      on('experiment:completed', () => this.tone([440, 554, 659], 0.15)),
      on('discovery:made', () => this.tone([587, 740, 880], 0.2)),
      on('interaction:performed', () => this.tone([260], 0.045)),
      loose('villager:spawned', () => this.tone([330, 392, 523], 0.22)),
      loose('villager:jobChanged', () => this.tone([392, 440], 0.08, 'ui')),
      loose('villager:skillLevelUp', () => this.tone([494, 587, 740], 0.12)),
      loose('villager:gifted', () => this.tone([440, 587], 0.1)),
      loose('settlement:populationGrew', () => this.tone([392, 494, 587], 0.2)),
      loose('settlement:tierChanged', () => this.tone([262, 330, 392, 523, 659], 0.2)),
      loose('quest:completed', () => this.tone([523, 659, 784, 1046], 0.17, 'ui')),
      loose('quest:available', () => this.tone([660, 880], 0.12, 'ui')),
      loose('quest:started', () => { this.missionUntil = this.clock + 90; this.tone([440, 554], 0.12, 'ui'); }),
      loose('quest:stageAdvanced', () => this.tone([587, 740], 0.12, 'ui')),
      loose('quest:reward', () => this.tone([698, 880, 1175], 0.14, 'ui')),
      loose('quest:failed', () => this.tone([220, 175], 0.2, 'ui')),
      on('crop:harvested', () => this.tone([220, 294], 0.08)),
      loose('wildlife:born', () => this.tone([740, 880], 0.12, 'ambient')),
      loose('wildlife:killed', () => this.tone([150, 110], 0.12)),
      on('player:died', () => this.tone([220, 165, 110], 0.35)),
      on('ui:toast', (p) => {
        // Throttle: at most one notification tone per 0.25 s so bursts of toasts do not stack.
        if (this.clock - this.lastToastTone < 0.25) return;
        this.lastToastTone = this.clock;
        this.tone(p.kind === 'warning' ? [330, 247] : p.kind === 'success' ? [587, 784] : [494], 0.09, 'ui');
      }),
    );
  }

  /** Create the AudioContext and bus graph exactly once (first user gesture). */
  private start(): void {
    if (this.disposed) return;
    if (this.audio) { if (this.audio.state === 'suspended') void this.audio.resume(); return; }
    if (typeof AudioContext === 'undefined') return;
    const a = new AudioContext();
    this.audio = a;
    this.stats.started++;
    this.master = a.createGain();
    this.master.connect(a.destination);
    for (const c of AUDIO_CHANNELS) if (c !== 'master') { const g = a.createGain(); g.connect(this.master); this.buses[c] = g; }
    const buffer = a.createBuffer(1, a.sampleRate * 2, a.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
    const layer = (type: BiquadFilterType, frequency: number, q = 1): GainNode => {
      const source = a.createBufferSource();
      source.buffer = buffer; source.loop = true;
      const filter = a.createBiquadFilter();
      filter.type = type; filter.frequency.value = frequency; filter.Q.value = q;
      const gain = a.createGain();
      gain.gain.value = 0;
      source.connect(filter).connect(gain).connect(this.buses.ambient!);
      source.start();
      this.loopSources.push(source);
      return gain;
    };
    this.layers.wind = layer('lowpass', 380);
    this.layers.rain = layer('highpass', 2500);
    this.layers.water = layer('bandpass', 700, 0.8);
    this.layers.settlement = layer('bandpass', 1400, 2.5);
    this.applyVolumes();
  }

  private applyVolumes(): void {
    const a = this.audio;
    if (!a || !this.master) return;
    this.master.gain.setTargetAtTime(masterGain(this.settings), a.currentTime, 0.03);
    for (const c of AUDIO_CHANNELS) if (c !== 'master') this.buses[c]?.gain.setTargetAtTime(channelGain(this.settings, c), a.currentTime, 0.03);
  }

  getSettings(): Readonly<AudioSettings> { return this.settings; }

  setVolume(channel: AudioChannel, value: number): void {
    this.settings = { ...this.settings, [channel]: Math.min(1, Math.max(0, value)) };
    this.persist();
  }

  setMuted(muted: boolean, channel?: Bus): void {
    this.settings = channel
      ? { ...this.settings, mutedChannels: { ...this.settings.mutedChannels, [channel]: muted } }
      : { ...this.settings, muted };
    this.persist();
  }

  resetSettings(): void { this.settings = loadAudio(null); this.persist(); }

  private persist(): void { saveAudio(this.storage, this.settings); this.applyVolumes(); }

  tone(notes: number[], length: number, channel: Bus = 'effects'): void {
    const a = this.audio, bus = this.buses[channel];
    if (!a || !bus || a.state !== 'running' || channelGain(this.settings, channel) * masterGain(this.settings) <= 0) return;
    this.stats.tones++;
    const peak = channel === 'music' ? 0.09 : 0.18;
    notes.forEach((frequency, i) => {
      const at = a.currentTime + i * length * 0.7;
      const osc = a.createOscillator();
      const gain = a.createGain();
      osc.type = channel === 'music' ? 'sine' : 'triangle';
      osc.frequency.value = frequency;
      gain.gain.setValueAtTime(peak, at);
      gain.gain.exponentialRampToValueAtTime(0.0001, at + length);
      osc.connect(gain).connect(bus);
      this.live.add(osc);
      osc.onended = () => { this.live.delete(osc); osc.disconnect(); gain.disconnect(); };
      osc.start(at);
      osc.stop(at + length);
    });
  }

  musicMode(): MusicMode {
    if (this.ctx.services.get(Tokens.Game).phase !== 'playing') return 'lobby';
    return this.clock < this.missionUntil ? 'mission' : 'explore';
  }

  /** Original generative score; the scale/tempo follow the lobby, exploration and active-mission contexts. */
  private playMusic(dt: number): void {
    this.musicWait -= dt;
    if (this.musicWait > 0 || this.audio?.state !== 'running') return;
    const mode = MUSIC_MODES[this.musicMode()];
    this.musicWait = mode.every;
    const note = mode.scale[mode.pattern[this.beat++ % 8]!]!;
    this.tone(this.beat % 4 === 1 ? [note / 2] : [note], mode.length, 'music');
  }

  update(frame: FrameInfo): void {
    this.clock += frame.realDt;
    this.playMusic(frame.realDt);
    const game = this.ctx.services.get(Tokens.Game);
    const playing = game.phase === 'playing';
    if (playing && this.audio?.state === 'running') {
      const player = this.ctx.services.get(Tokens.Player);
      const snapshot = player.getSnapshot();
      const moving = Math.hypot(snapshot.velocity.x, snapshot.velocity.z);
      this.footstepWait -= frame.realDt;
      if (moving > 0.9 && snapshot.grounded && this.footstepWait <= 0) {
        this.footstepWait = snapshot.sprinting ? 0.27 : 0.42;
        this.tone(snapshot.sprinting ? [105, 145] : [125], 0.055, 'effects');
      }
      this.forestWait -= frame.realDt;
      if (this.forestWait <= 0) {
        this.forestWait = 6 + Math.random() * 8;
        // Birds in a rising chirp; a lower cricket-like pair when it is not near water.
        this.tone(Math.random() < 0.7 ? [880 + Math.random() * 300, 1175 + Math.random() * 250] : [620, 640, 620], 0.1, 'ambient');
      }
    }
    this.wait -= frame.realDt;
    const a = this.audio;
    if (!a || !this.layers.wind || this.wait > 0) return;
    this.wait = 0.5;
    let weather = 'clear';
    if (playing) {
      const p = this.ctx.services.get(Tokens.Player).position;
      weather = this.ctx.services.get(ClimateServiceToken).getAt(p).weather;
      const world = this.ctx.services.get(Tokens.World);
      this.waterNear = [[10, 0], [-10, 0], [0, 10], [0, -10]].some(([dx, dz]) => world.isWater(p.x + dx!, p.z + dz!));
      const villagers = this.ctx.services.tryGet(CivilizationWorldToken)?.civ.villagers.list() ?? [];
      this.settlementNear = villagers.some((v) => (v.position.x - p.x) ** 2 + (v.position.z - p.z) ** 2 < 45 * 45);
    } else { this.waterNear = false; this.settlementNear = false; }
    const t = a.currentTime;
    this.layers.wind.gain.setTargetAtTime(playing ? 0.12 : 0.06, t, 0.5);
    this.layers.rain?.gain.setTargetAtTime(/rain|storm/.test(weather) ? 0.1 : 0, t, 0.5);
    this.layers.water?.gain.setTargetAtTime(this.waterNear ? 0.09 : 0, t, 0.8);
    this.layers.settlement?.gain.setTargetAtTime(this.settlementNear ? 0.035 : 0, t, 0.8);
  }

  /** Volume controls, mounted in the settings screen. All routing goes through the bus gains. */
  controls(): HTMLElement {
    const box = document.createElement('fieldset');
    const row = (text: string, ...inputs: HTMLElement[]): void => {
      const label = document.createElement('label');
      label.style.cssText = 'display:flex;gap:12px;justify-content:space-between;min-height:36px;align-items:center';
      label.append(text, ...inputs);
      box.append(label);
    };
    for (const [key, text] of [['master', 'Master volume'], ['music', 'Music'], ['ambient', 'Ambient volume'], ['effects', 'Sound effects'], ['ui', 'Interface sounds']] as const) {
      const input = document.createElement('input');
      input.type = 'range'; input.min = '0'; input.max = '1'; input.step = '0.05';
      input.value = String(this.settings[key]);
      input.addEventListener('input', () => this.setVolume(key, Number(input.value)));
      if (key === 'master') { row(text, input); continue; }
      const mute = document.createElement('input');
      mute.type = 'checkbox'; mute.checked = this.settings.mutedChannels[key] === true;
      mute.title = `Mute ${text.toLowerCase()}`; mute.setAttribute('aria-label', `Mute ${text}`);
      mute.addEventListener('change', () => this.setMuted(mute.checked, key));
      row(text, input, mute);
    }
    const all = document.createElement('input');
    all.type = 'checkbox'; all.checked = this.settings.muted;
    all.addEventListener('change', () => this.setMuted(all.checked));
    row('Mute all audio', all);
    return box;
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.offs.splice(0).forEach((off) => off());
    for (const s of this.loopSources) { try { s.stop(); } catch { /* already stopped */ } s.disconnect(); }
    this.loopSources = [];
    for (const o of this.live) { try { o.stop(); } catch { /* not started */ } o.disconnect(); }
    this.live.clear();
    for (const k of Object.keys(this.layers) as Array<keyof typeof this.layers>) { this.layers[k]?.disconnect(); this.layers[k] = null; }
    for (const g of Object.values(this.buses)) g?.disconnect();
    this.buses = {};
    this.master?.disconnect(); this.master = null;
    void this.audio?.close(); this.audio = null;
    this.ctx.services.unregister(AudioToken);
  }
}
