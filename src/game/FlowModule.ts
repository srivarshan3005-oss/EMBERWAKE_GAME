import { DEFAULT_SEED } from '@/config/constants';
import { ProfileStore } from './ProfileStore';
import { FlowController, matchEventHooks } from './flow/FlowController';
import { inputContextFor, isGameplayState } from './flow/FlowMachine';
import { FlowUi } from './flow/FlowUi';
import { MatchService } from './flow/MatchService';
import { WorldStreamingToken } from '@/world/WorldModule';
import type { PlayerController } from '@/player/PlayerModule';
import type { WorldService } from '@/world/WorldService';
import type { FrameInfo, GameContext, GameModule } from '@/shared/contracts/module';
import { Tokens } from '@/shared/tokens';
import '@/shared/contracts/engineEvents';

/** Parses user seed text: digits => number, other text => stable string hash, empty => random. */
export function parseSeed(text: string): number {
  const t = text.trim();
  if (t === '') return Math.floor(Math.random() * 0xffffffff) >>> 0;
  if (/^\d+$/.test(t)) return Number(t) >>> 0;
  let h = 2166136261;
  for (let i = 0; i < t.length; i++) h = Math.imul(h ^ t.charCodeAt(i), 16777619);
  return h >>> 0;
}

function localStorageOrUndefined(): Storage | undefined {
  try {
    return window.localStorage;
  } catch {
    return undefined;
  }
}

/**
 * Game flow: owns the session lifecycle (menu → lobby → loading → exploration / match → results) through
 * `FlowController`, the local profile, the match service and every flow screen.
 * Other systems integrate through `Tokens.Flow` / `Tokens.Match` (see shared/contracts/flow.ts and match.ts).
 */
export class FlowModule implements GameModule {
  readonly id = 'flow';
  readonly dependsOn = ['save', 'game', 'ui', 'world', 'player', 'input', 'interaction', 'hud', 'gameplay', 'civilization', 'engine', 'settings', 'graphics'] as const;
  private ctx!: GameContext;
  private controller!: FlowController;
  private ui!: FlowUi;
  private readonly cleanups: Array<() => void> = [];

  init(ctx: GameContext): void {
    this.ctx = ctx;
    const { services, events } = ctx;
    const save = services.get(Tokens.Save);
    const profile = new ProfileStore(localStorageOrUndefined());
    services.register(Tokens.Profile, profile);

    const match: MatchService = new MatchService(matchEventHooks(events, () => match.matchId));
    services.register(Tokens.Match, match);

    this.controller = new FlowController({
      events,
      game: services.get(Tokens.Game),
      save,
      world: services.get(Tokens.World) as WorldService,
      player: services.get(Tokens.Player) as PlayerController,
      streaming: services.get(WorldStreamingToken),
      match,
      profile,
      scenes: services.tryGet(Tokens.Scenes),
      audio: services.tryGet(Tokens.Audio),
      log: ctx.log.child('flow'),
    });
    services.register(Tokens.Flow, this.controller);

    this.ui = new FlowUi({
      root: services.get(Tokens.Ui).root,
      flow: this.controller,
      profile,
      settings: services.get(Tokens.Settings),
      save,
      match,
      events,
      isTouch: services.get(Tokens.Input).isTouch,
      bootShadows: ctx.config.shadows,
      parseSeed,
      getAudio: () => services.tryGet(Tokens.Audio),
    });

    // Input ownership follows the flow state (e.g. 'dead' disables gameplay input while the world keeps running).
    const router = services.get(Tokens.InputRouter);
    this.cleanups.push(events.on('flow:stateChanged', ({ to }) => router.setBase(inputContextFor(to))));

    // Never lose progress or run unattended: a hidden tab pauses a running single-player game.
    const onVisibility = (): void => {
      if (document.hidden && isGameplayState(this.controller.state)) this.controller.pause();
    };
    document.addEventListener('visibilitychange', onVisibility);
    this.cleanups.push(() => document.removeEventListener('visibilitychange', onVisibility));

    events.emit('player:outfitChanged', { color: Number(profile.outfit) });
    save.setActiveSlot(profile.slot);
    this.controller.boot();
  }

  fixedUpdate(dt: number): void {
    this.controller.fixedUpdate(dt);
  }

  update(frame: FrameInfo): void {
    this.ui.update(frame.realDt);
    const input = this.ctx.services.get(Tokens.Input);
    if (!input.wasPressed('pause')) return;
    if (this.ui.closeOverlay()) return;
    const flow = this.controller;
    switch (flow.state) {
      case 'exploration':
      case 'matchPreparation':
      case 'matchActive':
        flow.pause();
        break;
      case 'paused':
        flow.resume();
        break;
      case 'characterSelect':
        flow.openLobby();
        break;
      case 'lobby':
        flow.openMainMenu();
        break;
      default:
        break;
    }
  }

  dispose(): void {
    for (const cleanup of this.cleanups) cleanup();
    this.cleanups.length = 0;
    this.ui.dispose();
    this.controller.dispose();
  }
}

export { DEFAULT_SEED };
