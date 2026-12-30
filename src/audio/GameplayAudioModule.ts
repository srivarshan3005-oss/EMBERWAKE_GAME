import type { FrameInfo, GameContext, GameModule } from '@/shared/contracts/module';
import { Tokens } from '@/shared/tokens';
import { ClimateServiceToken } from '@/world/ClimateModule';
import { CueDirector, type WorldAudioState } from './cueDirector';

/**
 * Gameplay sound on the live engine mixer (`Tokens.Audio`): gather/mine/craft/build/research/discovery/revival cues,
 * footsteps, weather/water/bird ambience and a generative score. It owns no AudioContext and no volume store, so the
 * existing master/music/effects sliders and the mute switch control it, and the context still starts only from a user gesture
 * (the engine AudioModule unlocks it; until then every cue is a no-op).
 */
export class GameplayAudioModule implements GameModule {
  readonly id = 'gameplayAudio';
  readonly dependsOn = ['audio', 'player', 'climate', 'game'] as const;
  readonly optional = true;
  private ctx!: GameContext;
  private director: CueDirector | null = null;
  private offs: Array<() => void> = [];
  private clock = 0;
  private missionUntil = 0;
  private envWait = 0;
  private waterNear = false;
  private weather = 'clear';

  /** Cue counters for tests and diagnostics. */
  get counts(): Readonly<Record<string, number>> { return this.director?.counts ?? {}; }

  init(ctx: GameContext): void {
    this.ctx = ctx;
    const audio = ctx.services.tryGet(Tokens.Audio);
    if (!audio || this.director) return; // no mixer: stay silent; already initialised: never subscribe twice
    const d = this.director = new CueDirector(audio);
    const bus = ctx.events as unknown as { on: (type: string, handler: (payload: unknown) => void) => () => void };
    const on = (type: string, handler: (payload: unknown) => void): void => { this.offs.push(bus.on(type, handler)); };
    const cue = (id: string, gap = 0.12, channel: 'sfx' | 'ui' = 'sfx') => (): void => { d.cue(id, gap, channel); };
    on('resource:gathered', (p) => d.gathered(p));
    on('interaction:performed', cue('sfx.interact', 0.1));
    on('craft:completed', cue('sfx.craft', 0.2));
    on('structure:placed', cue('sfx.build.place', 0.15));
    on('structure:completed', cue('sfx.build.done', 0.2));
    on('structure:repaired', cue('sfx.repair', 0.2));
    on('structure:upgraded', cue('sfx.build.done', 0.2));
    on('structure:damaged', cue('sfx.danger', 1));
    on('research:completed', cue('sfx.research', 0.3));
    on('experiment:completed', cue('sfx.research', 0.3));
    on('discovery:made', cue('sfx.discover', 0.3));
    on('exploration:siteDiscovered', cue('sfx.discover', 0.3));
    on('petrified:discovered', cue('sfx.discover', 0.3));
    on('crop:harvested', cue('sfx.harvest', 0.1));
    // Revival: all of these describe the same moment, so one shared cue id with a gap collapses them to a single chime.
    for (const t of ['petrified:revived', 'revival:completed', 'revival:recruited']) on(t, cue('sfx.revive', 1.5));
    on('villager:spawned', cue('sfx.villager', 0.5));
    on('settlement:populationGrew', cue('sfx.villager', 0.5));
    on('settlement:tierChanged', cue('sfx.quest', 0.5));
    on('quest:completed', cue('sfx.quest', 0.4, 'ui'));
    on('quest:reward', cue('sfx.quest', 0.4, 'ui'));
    on('quest:available', cue('sfx.quest.new', 0.4, 'ui'));
    on('quest:started', () => { this.missionUntil = this.clock + 90; d.cue('sfx.quest.new', 0.4, 'ui'); });
    on('quest:failed', cue('sfx.quest.fail', 0.4, 'ui'));
    on('environment:hazardStarted', cue('sfx.danger', 2));
    on('wildlife:killed', cue('sfx.hurt', 0.2));
    on('ui:toast', (p) => d.toast((p as { kind?: unknown } | null)?.kind));
    // 'player:died' / 'player:respawn' sounds are already played by FlowController; not duplicated here.
  }

  update(frame: FrameInfo): void {
    const d = this.director;
    if (!d) return;
    this.clock += frame.realDt;
    const services = this.ctx.services;
    const playing = services.tryGet(Tokens.Game)?.phase === 'playing';
    const state: WorldAudioState = { playing, moving: false, grounded: false, sprinting: false, weather: this.weather, waterNear: this.waterNear, missionActive: this.clock < this.missionUntil };
    if (playing) {
      const player = services.tryGet(Tokens.Player);
      if (player) {
        const snap = player.getSnapshot();
        state.moving = Math.hypot(snap.velocity.x, snap.velocity.z) > 0.9; state.grounded = snap.grounded; state.sprinting = snap.sprinting;
        this.envWait -= frame.realDt;
        if (this.envWait <= 0) { // environment probes are cheap but not per-frame
          this.envWait = 0.5;
          const p = player.position;
          this.weather = services.tryGet(ClimateServiceToken)?.getAt(p).weather ?? 'clear';
          const world = services.tryGet(Tokens.World);
          this.waterNear = world ? [[10, 0], [-10, 0], [0, 10], [0, -10]].some(([dx, dz]) => world.isWater(p.x + dx!, p.z + dz!)) : false;
          state.weather = this.weather; state.waterNear = this.waterNear;
        }
      }
    }
    d.tick(frame.realDt, state);
  }

  dispose(): void {
    this.offs.splice(0).forEach((off) => off());
    this.director = null;
  }
}
