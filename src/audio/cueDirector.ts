import type { IAudioService, SynthSpec } from '@/shared/contracts/engine';

/** Original synthesized gameplay audio on top of the engine mixer. No asset files, nothing external. */
type Spec = SynthSpec | readonly SynthSpec[];
const tri = (frequency: number, duration: number, gain = 0.22, endFrequency?: number): SynthSpec => ({ wave: 'triangle', frequency, duration, gain, ...(endFrequency ? { endFrequency } : {}) });
const arp = (notes: readonly number[], step = 0.09, gain = 0.2): SynthSpec[] => notes.map((f, i) => ({ wave: 'triangle', frequency: f, duration: step * 2.2 + i * 0.01, gain, attack: i * step }));

export const GAMEPLAY_SYNTHS: Readonly<Record<string, Spec>> = {
  'sfx.gather': [tri(190, 0.09, 0.2, 140), { wave: 'noise', frequency: 0, duration: 0.07, gain: 0.07 }],
  'sfx.mine': [tri(150, 0.1, 0.26, 90), { wave: 'noise', frequency: 0, duration: 0.09, gain: 0.12 }],
  'sfx.interact': tri(260, 0.05, 0.14),
  'sfx.craft': arp([330, 440, 554]),
  'sfx.build.place': [tri(110, 0.14, 0.28, 80), { wave: 'noise', frequency: 0, duration: 0.1, gain: 0.1 }],
  'sfx.build.done': arp([220, 330, 440], 0.1, 0.22),
  'sfx.repair': arp([330, 392], 0.08, 0.2),
  'sfx.research': arp([523, 659, 784], 0.11),
  'sfx.discover': arp([587, 740, 880], 0.12),
  'sfx.harvest': arp([220, 294], 0.08),
  'sfx.revive': arp([262, 392, 523, 784], 0.16, 0.24),
  'sfx.villager': arp([330, 392, 523], 0.12),
  'sfx.quest': arp([523, 659, 784, 1046], 0.1, 0.2),
  'sfx.quest.new': arp([440, 554], 0.1, 0.18),
  'sfx.quest.fail': arp([220, 175], 0.12, 0.2),
  'sfx.danger': [{ wave: 'sawtooth', frequency: 180, endFrequency: 130, duration: 0.3, gain: 0.16 }, tri(150, 0.3, 0.12)],
  'sfx.hurt': { wave: 'sawtooth', frequency: 200, endFrequency: 90, duration: 0.18, gain: 0.2 },
  'sfx.toast.info': tri(494, 0.1, 0.16),
  'sfx.toast.success': arp([587, 784], 0.08, 0.16),
  'sfx.toast.warning': arp([330, 247], 0.09, 0.18),
  'sfx.step.walk': [tri(125, 0.06, 0.16, 95), { wave: 'noise', frequency: 0, duration: 0.04, gain: 0.05 }],
  'sfx.step.run': [tri(145, 0.05, 0.18, 100), { wave: 'noise', frequency: 0, duration: 0.04, gain: 0.07 }],
  'amb.bird': [tri(1000, 0.1, 0.1, 1300), tri(1250, 0.1, 0.09, 1500)],
  'amb.cricket': [tri(620, 0.06, 0.06), tri(640, 0.06, 0.06)],
  'amb.wind': { wave: 'noise', frequency: 0, duration: 2.2, attack: 0.9, gain: 0.035 },
  'amb.rain': { wave: 'noise', frequency: 0, duration: 1.2, attack: 0.15, gain: 0.05 },
  'amb.water': { wave: 'noise', frequency: 0, duration: 1.6, attack: 0.5, gain: 0.03 },
};

export type MusicMode = 'lobby' | 'explore' | 'mission';
export const MUSIC_MODES: Readonly<Record<MusicMode, { scale: readonly number[]; pattern: readonly number[]; every: number; length: number }>> = {
  lobby: { scale: [196, 233, 262, 294, 349, 392], pattern: [0, 2, 4, 2, 1, 3, 5, 3], every: 2.2, length: 3.2 },
  explore: { scale: [220, 262, 294, 330, 392, 440], pattern: [0, 2, 4, 3, 1, 5, 3, 2], every: 3.2, length: 2.4 },
  mission: { scale: [247, 294, 330, 392, 440, 494], pattern: [0, 3, 2, 4, 3, 5, 4, 2], every: 2.0, length: 1.8 },
};
export const musicId = (mode: MusicMode, degree: number): string => `mus.${mode}.${degree}`;
for (const mode of Object.keys(MUSIC_MODES) as MusicMode[]) {
  const m = MUSIC_MODES[mode];
  m.scale.forEach((f, i) => { (GAMEPLAY_SYNTHS as Record<string, Spec>)[musicId(mode, i)] = { wave: 'sine', frequency: f, duration: m.length, attack: 0.4, gain: 0.5 }; });
}

export interface WorldAudioState {
  playing: boolean;
  moving: boolean; grounded: boolean; sprinting: boolean;
  weather: string; waterNear: boolean;
  missionActive: boolean;
}

/**
 * Decides which cue plays when. Pure apart from the injected audio port, clock and rng, so it is unit-tested without a
 * browser. Every one-shot passes through a per-cue minimum interval, which is what prevents duplicated playback when
 * several systems report the same moment.
 */
export class CueDirector {
  private clock = 0;
  private readonly lastAt = new Map<string, number>();
  private footstepWait = 0; private musicWait = 0; private birdWait = 3; private windWait = 4; private rainWait = 0; private waterWait = 0; private beat = 0;
  readonly counts: Record<string, number> = {};

  constructor(private readonly audio: Pick<IAudioService, 'play' | 'registerSynth' | 'has' | 'unlocked'>, private readonly rng: () => number = Math.random) {
    for (const [id, spec] of Object.entries(GAMEPLAY_SYNTHS)) if (!audio.has(id)) audio.registerSynth(id, spec);
  }

  /** Play a one-shot unless the same cue already played within `minGap` seconds. Returns whether it played. */
  cue(id: string, minGap = 0.12, bus: 'sfx' | 'ui' | 'music' = 'sfx', volume?: number): boolean {
    if (!this.audio.unlocked) return false;
    const last = this.lastAt.get(id);
    if (last !== undefined && this.clock - last < minGap) return false;
    this.lastAt.set(id, this.clock);
    this.counts[id] = (this.counts[id] ?? 0) + 1;
    this.audio.play(id, { bus, ...(volume === undefined ? {} : { volume }) });
    return true;
  }

  /** Map a `resource:gathered` payload to a mining or gathering cue. */
  gathered(payload: unknown): void {
    let text = ''; try { text = JSON.stringify(payload) ?? ''; } catch { /* unserialisable payload */ }
    this.cue(/stone|ore|rock|iron|copper|coal|clay/i.test(text) ? 'sfx.mine' : 'sfx.gather', 0.08);
  }

  toast(kind: unknown): void {
    this.cue(kind === 'warning' ? 'sfx.toast.warning' : kind === 'success' ? 'sfx.toast.success' : 'sfx.toast.info', 0.25, 'ui');
  }

  tick(dt: number, s: WorldAudioState): void {
    if (!(dt > 0) || dt > 1) return;
    this.clock += dt;
    if (!this.audio.unlocked) return;
    this.musicWait -= dt;
    if (this.musicWait <= 0) {
      const mode: MusicMode = !s.playing ? 'lobby' : s.missionActive ? 'mission' : 'explore';
      const def = MUSIC_MODES[mode];
      this.musicWait = def.every;
      const degree = def.pattern[this.beat++ % def.pattern.length] ?? 0;
      this.cue(musicId(mode, degree), def.every * 0.5, 'music');
    }
    if (!s.playing) return;
    this.footstepWait -= dt;
    if (s.moving && s.grounded && this.footstepWait <= 0) {
      this.footstepWait = s.sprinting ? 0.27 : 0.42;
      this.cue(s.sprinting ? 'sfx.step.run' : 'sfx.step.walk', 0.1);
    }
    this.birdWait -= dt;
    if (this.birdWait <= 0) { this.birdWait = 6 + this.rng() * 8; this.cue(this.rng() < 0.7 ? 'amb.bird' : 'amb.cricket', 1, 'sfx', 0.7); }
    this.windWait -= dt;
    if (this.windWait <= 0) { this.windWait = 5 + this.rng() * 4; this.cue('amb.wind', 2, 'sfx'); }
    this.rainWait -= dt;
    if (/rain|storm/.test(s.weather) && this.rainWait <= 0) { this.rainWait = 0.9; this.cue('amb.rain', 0.5, 'sfx'); }
    this.waterWait -= dt;
    if (s.waterNear && this.waterWait <= 0) { this.waterWait = 1.4; this.cue('amb.water', 0.5, 'sfx'); }
  }
}
