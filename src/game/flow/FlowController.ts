import { resolveMatchRules } from '@/config/matchConfig';
import type { EventBus } from '@/core/EventBus';
import type { Logger } from '@/core/Logger';
import { silentLogger } from '@/core/Logger';
import type { IAudioService, ISceneManager } from '@/shared/contracts/engine';
import type {
  FlowCleanup,
  FlowScreen,
  FlowSession,
  FlowState,
  IGameFlow,
  IProfileService,
  LoadStep,
  StartExplorationOptions,
} from '@/shared/contracts/flow';
import type { IGameState } from '@/shared/contracts/game';
import type { MatchResult, MatchRules } from '@/shared/contracts/match';
import type { ISaveService } from '@/shared/contracts/save';
import type { GameEvents } from '@/shared/events';
import '@/shared/contracts/engineEvents';
import type { CharacterId, Vec3 } from '@/shared/types';
import { FlowMachine, isMatchState, phaseFor, type FlowChange } from './FlowMachine';
import { LoadPipeline, type LoadProgress } from './LoadPipeline';
import type { MatchService} from './MatchService';
import { type MatchHooks } from './MatchService';

export interface FlowDeps {
  events: EventBus<GameEvents>;
  game: IGameState;
  save: ISaveService;
  world: { reseed(seed: number): void; readonly seed: number };
  player: {
    respawn(): void;
    readonly position: Readonly<Vec3>;
    lockControls(owner: string): void;
    unlockControls(owner: string): void;
  };
  streaming: { prepare(x: number, z: number): void };
  match: MatchService;
  profile: IProfileService;
  scenes?: ISceneManager;
  audio?: IAudioService;
  log?: Logger;
  now?: () => number;
  random?: () => number;
  /** Lets the browser paint between loading steps. */
  yieldFn?: () => Promise<void>;
}

/** Match hooks that publish the `match:*` events. Used by the module and by tests. */
export function matchEventHooks(events: EventBus<GameEvents>, idOf: () => string | null): MatchHooks {
  return {
    phaseChanged: (from, to) => events.emit('match:phaseChanged', { from, to }),
    participantRegistered: (p) => events.emit('match:participantRegistered', { id: p.id, kind: p.kind, team: p.team }),
    participantEliminated: (p, aliveRemaining) =>
      events.emit('match:participantEliminated', { id: p.id, by: p.eliminatedBy, cause: p.cause, placement: p.placement, aliveRemaining }),
    finished: (result) => events.emit('match:finished', { result }),
    closed: (matchId) => events.emit('match:closed', { matchId: matchId ?? idOf() ?? '' }),
  };
}

const DEATH_SAVE_LOCK = 'flow-death';
const MATCH_SAVE_LOCK = 'flow-match';
const DEATH_CONTROL_LOCK = 'flow-death';
const PREP_CONTROL_LOCK = 'flow-match-preparation';

/**
 * The game's session lifecycle: boot → menus → loading → exploration or battle royale match → death /
 * victory / defeat → results → lobby, with pause in between. All legality lives in `FlowMachine`; this class
 * performs the work each transition implies (loading, saving, locking input, tearing a session down) and keeps the
 * legacy coarse `GamePhase` in lockstep so every existing module keeps working unchanged.
 */
export class FlowController implements IGameFlow {
  private readonly machine = new FlowMachine();
  private readonly pipeline = new LoadPipeline();
  private readonly screens = new Map<FlowState, Set<FlowScreen>>();
  private readonly cleanups = new Map<string, FlowCleanup>();
  private readonly offs: Array<() => void> = [];
  private readonly log: Logger;
  private readonly now: () => number;
  private readonly random: () => number;
  private sessionValue: FlowSession | null = null;
  private pendingRules: MatchRules | null = null;
  private loading = false;
  private leaving = false;
  private syncing = false;
  private loadOrigin: FlowState = 'mainMenu';
  private recordedMatch: string | null = null;
  /** Cause of the most recent local death, for the death screen. */
  lastDeathCause: string | null = null;
  /** Message of the most recent load failure, for the UI. */
  lastLoadError: string | null = null;

  constructor(private readonly deps: FlowDeps) {
    this.log = deps.log ?? silentLogger;
    this.now = deps.now ?? Date.now;
    this.random = deps.random ?? Math.random;
    this.registerBuiltInSteps();
    const { events } = deps;
    this.offs.push(
      this.machine.onChange((change) => this.applyState(change)),
      events.on('game:phaseChanged', ({ to }) => this.reconcileExternalPhase(to)),
      events.on('player:died', ({ cause }) => this.onPlayerDied(cause)),
      events.on('match:phaseChanged', ({ to }) => to === 'active' && this.onMatchActive()),
      events.on('match:participantEliminated', ({ id }) => id === deps.match.localId && this.onLocalEliminated()),
      events.on('match:finished', ({ result }) => this.onMatchFinished(result)),
    );
  }

  // ───────────── IGameFlow: state ─────────────

  get state(): FlowState { return this.machine.state; }
  get previousState(): FlowState { return this.machine.previousState; }
  get pausedFrom(): FlowState | null { return this.machine.pausedFrom; }
  get session(): Readonly<FlowSession> | null { return this.sessionValue; }
  get characterId(): CharacterId { return this.deps.profile.characterId; }
  get isSimulating(): boolean { return phaseFor(this.machine.state) === 'playing'; }
  get isLoading(): boolean { return this.loading; }

  can(to: FlowState): boolean { return this.machine.can(to); }

  request(to: FlowState, reason?: string): boolean {
    // Loading and activation are driven by startExploration/startMatch and by the match clock, never by callers.
    if (to === 'worldLoading') return false;
    if (to === 'matchActive' && this.deps.match.phase !== 'active') return false;
    return this.machine.request(to, reason);
  }

  /** Called once by the module after the UI exists. */
  boot(): boolean {
    return this.machine.request('mainMenu', 'boot');
  }

  // ───────────── navigation ─────────────

  openMainMenu(): boolean { return this.machine.request('mainMenu'); }
  openLobby(): boolean { return this.machine.request('lobby'); }
  openCharacterSelect(): boolean { return this.machine.request('characterSelect'); }

  selectCharacter(id: CharacterId): void {
    this.deps.profile.setCharacter(id);
    this.deps.events.emit('player:characterChanged', { characterId: this.deps.profile.characterId });
  }

  // ───────────── sessions ─────────────

  async startExploration(options: StartExplorationOptions): Promise<boolean> {
    if (this.loading || !this.machine.can('worldLoading')) return false;
    const seed = options.isNew ? (options.seed ?? this.randomSeed()) >>> 0 : this.deps.world.seed;
    this.machine.setMode('exploration');
    this.pendingRules = null;
    return this.runLoad({ mode: 'exploration', seed, isNew: options.isNew, characterId: this.characterId, matchId: null, startedAt: this.now() });
  }

  async startMatch(overrides: Partial<MatchRules> = {}): Promise<boolean> {
    if (this.loading || !this.machine.can('worldLoading')) return false;
    const rules = resolveMatchRules(overrides);
    this.machine.setMode('battleRoyale', { pausable: rules.pausable });
    this.pendingRules = rules;
    const seed = rules.seed ?? this.randomSeed();
    return this.runLoad({ mode: 'battleRoyale', seed, isNew: true, characterId: this.characterId, matchId: null, startedAt: this.now() });
  }

  pause(): boolean {
    const wasExploration = this.machine.state === 'exploration';
    if (!this.machine.request('paused', 'pause')) return false;
    // Only a journey is autosaved on pause; saves are suspended during matches.
    if (wasExploration) void this.deps.save.save(undefined, 'auto');
    return true;
  }

  resume(): boolean {
    const origin = this.machine.pausedFrom;
    if (this.machine.state !== 'paused' || !origin) return false;
    const ok = this.machine.request(origin, 'resume');
    this.syncMatchPhase();
    return ok;
  }

  respawn(): boolean {
    if (this.machine.state !== 'playerDead' || this.machine.mode !== 'exploration') return false;
    this.deps.events.emit('player:respawnRequested', { reason: 'flow' });
    this.deps.player.respawn();
    if (!this.machine.request('exploration', 'respawn')) return false;
    this.deps.events.emit('player:respawned', { position: { ...this.deps.player.position } });
    this.deps.audio?.play('player.respawn');
    return true;
  }

  abandonMatch(): boolean {
    const state = this.machine.state;
    const inMatch = isMatchState(state) || (state === 'paused' && isMatchState(this.machine.pausedFrom ?? 'exploration')) || (state === 'playerDead' && this.machine.mode === 'battleRoyale');
    if (!inMatch) return false;
    const result = this.deps.match.result ?? this.deps.match.forfeit();
    if (this.machine.state === 'victory' || this.machine.state === 'defeat') return true;
    return this.machine.request(result?.outcome ?? 'defeat', 'abandon') || this.machine.request('defeat', 'abandon');
  }

  showResults(): boolean {
    return this.machine.request('results');
  }

  returnToLobby(): Promise<boolean> { return this.leave('lobby'); }
  returnToMainMenu(): Promise<boolean> { return this.leave('mainMenu'); }

  // ───────────── registries ─────────────

  registerScreen(state: FlowState, screen: FlowScreen): () => void {
    let set = this.screens.get(state);
    if (!set) this.screens.set(state, (set = new Set()));
    set.add(screen);
    return () => this.screens.get(state)?.delete(screen);
  }

  screensFor(state: FlowState): readonly FlowScreen[] {
    return [...(this.screens.get(state) ?? [])];
  }

  registerLoadStep(step: LoadStep): () => void { return this.pipeline.register(step); }

  registerCleanup(id: string, cleanup: FlowCleanup): () => void {
    this.cleanups.set(id, cleanup);
    return () => { if (this.cleanups.get(id) === cleanup) this.cleanups.delete(id); };
  }

  onChange(listener: (change: FlowChange) => void): () => void { return this.machine.onChange(listener); }

  /** Fixed-step hook (match clock). */
  fixedUpdate(dt: number): void { this.deps.match.update(dt); }

  dispose(): void {
    for (const off of this.offs) off();
    this.offs.length = 0;
  }

  // ───────────── loading ─────────────

  private registerBuiltInSteps(): void {
    const { world, save, events, player, streaming, match, profile } = this.deps;
    this.pipeline.register({
      id: 'flow.session',
      label: 'Preparing session',
      stage: 'prepare',
      run: async () => {
        const s = this.sessionValue!;
        if (s.mode === 'battleRoyale') save.suspend(MATCH_SAVE_LOCK);
        else save.resume(MATCH_SAVE_LOCK);
        if (s.mode === 'exploration' && !s.isNew) {
          if (!(await save.load())) throw new Error('No valid save found.');
          this.sessionValue = { ...s, seed: world.seed };
          return;
        }
        world.reseed(s.seed);
        save.resetAll();
        // Reseed every simulation that owns a random stream after resetAll restores its pristine baseline,
        // but before streaming repopulates resource nodes for the new map.
        events.emit('world:seedChanged', { seed: s.seed });
        player.respawn();
        if (s.mode === 'battleRoyale') {
          const rules = this.pendingRules ?? resolveMatchRules();
          const matchId = match.open(rules, s.seed);
          match.registerParticipant({ id: match.localId, name: profile.name, kind: 'local' });
          events.emit('match:opened', { matchId, seed: s.seed, teamSize: rules.teamSize });
          this.sessionValue = { ...s, matchId };
        }
      },
    });
    this.pipeline.register({
      id: 'flow.terrain',
      label: 'Streaming terrain',
      stage: 'world',
      weight: 3,
      run: () => streaming.prepare(player.position.x, player.position.z),
    });
    this.pipeline.register({
      id: 'flow.activate',
      label: 'Entering the world',
      stage: 'finalize',
      weight: 0.5,
      run: () => {
        const s = this.sessionValue!;
        const target: FlowState = s.mode === 'exploration' ? 'exploration' : 'matchPreparation';
        if (!this.machine.request(target, 'loaded')) throw new Error(`Cannot enter ${target} from ${this.machine.state}.`);
        events.emit('player:spawned', { position: { ...player.position } });
        events.emit('game:started', { seed: s.seed, isNew: s.isNew, mode: s.mode });
        if (s.mode === 'exploration') {
          if (s.isNew) void save.save(undefined, 'auto');
          else events.emit('ui:toast', { message: 'Game loaded.', kind: 'success' });
        }
      },
    });
  }

  private async runLoad(session: FlowSession): Promise<boolean> {
    this.loading = true;
    this.lastLoadError = null;
    this.loadOrigin = this.machine.state === 'lobby' ? 'lobby' : 'mainMenu';
    this.sessionValue = session;
    this.machine.request('worldLoading', session.mode);
    try {
      const report = await this.pipeline.run(session, {
        yieldFn: this.deps.yieldFn,
        onProgress: (p: LoadProgress) => this.deps.events.emit('flow:loadProgress', { stage: p.stage, label: p.label, progress: p.progress }),
      });
      if (report.ok) return true;
      const failure = report.failed[report.failed.length - 1];
      this.lastLoadError = failure?.error ?? 'Loading was cancelled.';
      this.log.error(`loading failed at "${failure?.stepId}": ${this.lastLoadError}`);
      this.deps.events.emit('flow:loadFailed', { error: this.lastLoadError, stepId: failure?.stepId ?? null });
      this.deps.events.emit('ui:toast', { message: this.lastLoadError, kind: 'warning' });
      this.deps.audio?.play('ui.error');
      // A late (finalize-stage) step can fail after activation: fall back to the menu even if the table forbids it.
      if (!this.machine.request(this.loadOrigin, 'load-failed')) this.machine.force(this.loadOrigin, 'load-failed');
      await this.teardown();
      return false;
    } finally {
      this.loading = false;
    }
  }

  // ───────────── leaving / teardown ─────────────

  private async leave(target: 'lobby' | 'mainMenu'): Promise<boolean> {
    if (this.leaving || this.loading) return false;
    this.leaving = true;
    try {
      const state = this.machine.state;
      if (state === 'lobby' || state === 'characterSelect') return this.machine.request(target);
      if (state === 'results') {
        this.machine.request('returningToLobby');
        const ok = this.machine.request(target);
        await this.teardown();
        return ok;
      }
      const inExploration =
        this.machine.mode === 'exploration' && (state === 'exploration' || state === 'paused' || state === 'playerDead');
      if (inExploration) {
        await this.deps.save.save(undefined, 'auto'); // suspended (and therefore skipped) while dead: never persist a corpse
        const ok = this.machine.request(target);
        await this.teardown();
        return ok;
      }
      // A match in progress cannot be dropped silently: it is abandoned, which records a defeat and shows results.
      return this.abandonMatch();
    } finally {
      this.leaving = false;
    }
  }

  private async teardown(): Promise<void> {
    const session = this.sessionValue;
    if (session) {
      for (const [id, cleanup] of [...this.cleanups]) {
        try {
          await cleanup(session);
        } catch (error) {
          this.log.error(`session cleanup "${id}" failed`, error);
        }
      }
    }
    this.deps.scenes?.disposeScope('match');
    this.deps.scenes?.disposeScope('session');
    this.deps.match.close();
    this.deps.save.resume(MATCH_SAVE_LOCK);
    this.deps.save.resume(DEATH_SAVE_LOCK);
    this.deps.player.unlockControls(DEATH_CONTROL_LOCK);
    this.deps.player.unlockControls(PREP_CONTROL_LOCK);
    this.machine.setMode(null);
    this.sessionValue = null;
    this.pendingRules = null;
    if (session) this.deps.events.emit('flow:sessionEnded', { mode: session.mode });
  }

  // ───────────── reactions ─────────────

  private applyState(change: FlowChange): void {
    const { to } = change;
    const { game, player, save, events } = this.deps;
    this.syncing = true;
    try {
      game.setPhase(phaseFor(to));
    } finally {
      this.syncing = false;
    }
    if (to === 'playerDead') {
      player.lockControls(DEATH_CONTROL_LOCK);
      save.suspend(DEATH_SAVE_LOCK);
    } else {
      player.unlockControls(DEATH_CONTROL_LOCK);
      save.resume(DEATH_SAVE_LOCK);
    }
    if (to === 'matchPreparation' && this.deps.match.rules.lockControlsDuringPreparation) player.lockControls(PREP_CONTROL_LOCK);
    else if (to !== 'paused') player.unlockControls(PREP_CONTROL_LOCK);
    this.playStateSound(change);
    events.emit('flow:stateChanged', change);
  }

  private playStateSound({ from, to }: FlowChange): void {
    const audio = this.deps.audio;
    if (!audio) return;
    if (to === 'playerDead') audio.play('player.death');
    else if (to === 'victory') audio.play('match.victory');
    else if (to === 'defeat') audio.play('match.defeat');
    else if (to === 'matchActive' && from === 'matchPreparation') audio.play('match.start');
  }

  /** Another system (e.g. the duo-join code) changed the coarse phase directly: adopt it instead of drifting apart. */
  private reconcileExternalPhase(to: ReturnType<typeof phaseFor>): void {
    if (this.syncing || phaseFor(this.machine.state) === to) return;
    this.log.debug(`adopting external phase change to "${to}" while flow was "${this.machine.state}"`);
    if (to === 'playing') {
      if (!this.sessionValue) {
        this.machine.setMode('exploration');
        this.sessionValue = { mode: 'exploration', seed: this.deps.world.seed, isNew: true, characterId: this.characterId, matchId: null, startedAt: this.now() };
      }
      this.machine.force(this.machine.mode === 'battleRoyale' ? 'matchActive' : 'exploration', 'external');
    } else if (to === 'paused') {
      this.machine.force('paused', 'external');
    } else if (to === 'menu') {
      this.machine.force('mainMenu', 'external');
    }
  }

  private onPlayerDied(cause: string): void {
    this.lastDeathCause = cause;
    this.deps.profile.recordDeath();
    const state = this.machine.state;
    if (state === 'exploration') {
      this.machine.request('playerDead', cause);
    } else if (isMatchState(state)) {
      // Becomes an elimination; the match bookkeeping decides placement and whether the match ends.
      this.deps.match.eliminate(this.deps.match.localId, null, cause);
    }
  }

  private onLocalEliminated(): void {
    if (isMatchState(this.machine.state)) this.machine.request('playerDead', 'eliminated');
  }

  private onMatchActive(): void {
    if (this.machine.state === 'matchPreparation') this.machine.request('matchActive', 'countdown');
  }

  private syncMatchPhase(): void {
    if (this.machine.state === 'matchPreparation' && this.deps.match.phase === 'active') this.machine.request('matchActive', 'countdown');
  }

  private onMatchFinished(result: MatchResult): void {
    if (this.recordedMatch !== result.matchId) {
      this.recordedMatch = result.matchId;
      this.deps.profile.recordMatch(result);
    }
    const state = this.machine.state;
    const live = isMatchState(state) || (state === 'paused' && isMatchState(this.machine.pausedFrom ?? 'exploration'));
    if (live) this.machine.request(result.outcome, 'match-finished');
    // A dead player keeps watching until they choose to continue (abandonMatch / showResults).
  }

  private randomSeed(): number {
    return Math.floor(this.random() * 0xffffffff) >>> 0;
  }
}
