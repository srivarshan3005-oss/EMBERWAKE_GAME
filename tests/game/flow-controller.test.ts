import { beforeEach, describe, expect, it, vi } from 'vitest';
import { EventBus } from '@/core/EventBus';
import { GameState } from '@/game/GameStateModule';
import { FlowController, matchEventHooks } from '@/game/flow/FlowController';
import { MatchService } from '@/game/flow/MatchService';
import { ProfileStore } from '@/game/ProfileStore';
import { MemorySaveStorage } from '@/save/MemorySaveStorage';
import { SaveManager } from '@/save/SaveManager';
import type { Saveable } from '@/shared/contracts/save';
import type { GameEvents } from '@/shared/events';
import '@/shared/contracts/engineEvents';

class Counter implements Saveable {
  saveId = 'counter';
  saveVersion = 1;
  value = 0;
  serialize(): unknown { return { value: this.value }; }
  deserialize(d: unknown): void { this.value = (d as { value: number }).value; }
  reset(): void { this.value = 0; }
}

function rig(options: { seed?: number } = {}) {
  const events = new EventBus<GameEvents>();
  const game = new GameState(events);
  const save = new SaveManager(new MemorySaveStorage(), events);
  const counter = new Counter();
  save.register(counter);
  const world = { seed: options.seed ?? 5, reseed: vi.fn((seed: number) => { world.seed = seed; }) };
  const locks = new Set<string>();
  const player = {
    position: { x: 3, y: 1, z: 4 },
    respawn: vi.fn(),
    lockControls: vi.fn((o: string) => locks.add(o)),
    unlockControls: vi.fn((o: string) => locks.delete(o)),
  };
  const streaming = { prepare: vi.fn() };
  const match: MatchService = new MatchService(matchEventHooks(events, () => match.matchId));
  const profile = new ProfileStore();
  const scenes = { disposeScope: vi.fn(() => 0) };
  const audio = { play: vi.fn(() => null) };
  const flow = new FlowController({
    events, game, save, world, player, streaming, match, profile,
    scenes: scenes as never, audio: audio as never, yieldFn: async () => undefined, random: () => 0.25,
  });
  const log: string[] = [];
  events.on('flow:stateChanged', ({ from, to }) => log.push(`${from}>${to}`));
  const toasts: string[] = [];
  events.on('ui:toast', (t) => toasts.push(t.message));
  const phases: string[] = [];
  events.on('game:phaseChanged', ({ to }) => phases.push(to));
  return { events, game, save, counter, world, player, locks, streaming, match, profile, scenes, audio, flow, log, toasts, phases };
}

describe('FlowController', () => {
  let r: ReturnType<typeof rig>;
  beforeEach(() => { r = rig(); r.flow.boot(); });

  it('boots to the main menu and keeps the legacy phase in lockstep', () => {
    expect(r.flow.state).toBe('mainMenu');
    expect(r.game.phase).toBe('menu');
  });

  it('starts a new exploration journey with the original side effects in order', async () => {
    const seen: string[] = [];
    r.events.on('world:seedChanged', () => seen.push('seedChanged'));
    r.events.on('player:spawned', () => seen.push('spawned'));
    r.events.on('game:started', (e) => seen.push(`started:${e.isNew}:${e.mode}`));
    r.player.respawn.mockImplementation(() => seen.push('respawn'));
    r.streaming.prepare.mockImplementation(() => seen.push('prepare'));

    expect(await r.flow.startExploration({ isNew: true, seed: 99 })).toBe(true);
    expect(r.flow.state).toBe('exploration');
    expect(r.game.phase).toBe('playing');
    expect(r.world.reseed).toHaveBeenCalledWith(99);
    expect(r.flow.session).toMatchObject({ mode: 'exploration', seed: 99, isNew: true });
    expect(seen).toEqual(['seedChanged', 'respawn', 'prepare', 'spawned', 'started:true:exploration']);
    expect(r.streaming.prepare).toHaveBeenCalledWith(3, 4);
  });

  it('emits load progress and ignores a second start while loading', async () => {
    const progress: number[] = [];
    r.events.on('flow:loadProgress', (p) => progress.push(p.progress));
    const first = r.flow.startExploration({ isNew: true, seed: 1 });
    expect(r.flow.state).toBe('worldLoading');
    expect(await r.flow.startExploration({ isNew: true, seed: 2 })).toBe(false);
    expect(await r.flow.startMatch()).toBe(false);
    await first;
    expect(progress.at(-1)).toBe(1);
  });

  it('continues from the saved slot and restores the saved world seed', async () => {
    await r.flow.startExploration({ isNew: true, seed: 77 });
    r.counter.value = 12;
    await r.flow.returnToMainMenu(); // saves, then tears down
    expect(r.flow.state).toBe('mainMenu');
    r.counter.value = 0;
    r.world.seed = 1;
    expect(await r.flow.startExploration({ isNew: false })).toBe(true);
    expect(r.counter.value).toBe(12);
    expect(r.flow.session?.isNew).toBe(false);
    expect(r.toasts).toContain('Game loaded.');
  });

  it('recovers to the menu with a message when there is nothing to continue', async () => {
    const failed = vi.fn();
    r.events.on('flow:loadFailed', failed);
    expect(await r.flow.startExploration({ isNew: false })).toBe(false);
    expect(r.flow.state).toBe('mainMenu');
    expect(r.game.phase).toBe('menu');
    expect(r.flow.session).toBeNull();
    expect(r.toasts).toContain('No valid save found.');
    expect(failed).toHaveBeenCalledWith({ error: 'No valid save found.', stepId: 'flow.session' });
    // and the flow is usable again
    expect(await r.flow.startExploration({ isNew: true, seed: 3 })).toBe(true);
  });

  it('pauses with an autosave, resumes to where it was, and refuses invalid requests', async () => {
    await r.flow.startExploration({ isNew: true, seed: 1 });
    const saved = vi.fn();
    r.events.on('save:completed', saved);
    expect(r.flow.pause()).toBe(true);
    expect(r.game.phase).toBe('paused');
    await vi.waitFor(() => expect(saved).toHaveBeenCalledWith({ slot: 'autosave', reason: 'auto' }));
    expect(r.flow.request('worldLoading')).toBe(false);
    expect(r.flow.request('matchActive')).toBe(false);
    expect(r.flow.resume()).toBe(true);
    expect(r.flow.state).toBe('exploration');
    expect(r.flow.resume()).toBe(false);
  });

  describe('death in exploration', () => {
    it('shows the death state, locks controls and blocks saving a dead player, then respawns', async () => {
      await r.flow.startExploration({ isNew: true, seed: 1 });
      await r.save.save(undefined, 'manual');
      const respawnRequested = vi.fn();
      r.events.on('player:respawnRequested', respawnRequested);
      r.events.emit('player:died', { cause: 'dehydration' });
      expect(r.flow.state).toBe('playerDead');
      expect(r.flow.lastDeathCause).toBe('dehydration');
      expect(r.game.phase).toBe('playing'); // the world keeps running
      expect(r.locks.has('flow-death')).toBe(true);
      expect(r.save.suspended).toBe(true);
      expect(await r.save.save(undefined, 'auto')).toBe(false);
      expect(r.profile.stats.deaths).toBe(1);

      expect(r.flow.respawn()).toBe(true);
      expect(respawnRequested).toHaveBeenCalledOnce();
      expect(r.flow.state).toBe('exploration');
      expect(r.locks.size).toBe(0);
      expect(r.save.suspended).toBe(false);
      expect(r.flow.respawn()).toBe(false);
    });

    it('can give up from the death screen without persisting the dead state', async () => {
      await r.flow.startExploration({ isNew: true, seed: 1 });
      r.counter.value = 1;
      await r.save.save(undefined, 'manual');
      r.counter.value = 999;
      r.events.emit('player:died', { cause: 'injury' });
      expect(await r.flow.returnToMainMenu()).toBe(true);
      expect(r.flow.state).toBe('mainMenu');
      r.counter.value = 0;
      await r.save.load();
      expect(r.counter.value).toBe(1); // the pre-death save is what remains
    });
  });

  describe('battle royale match', () => {
    async function startMatch(rules = {}) {
      expect(r.flow.openLobby()).toBe(true);
      expect(await r.flow.startMatch({ preparationSeconds: 5, ...rules })).toBe(true);
    }

    it('loads a match, suspends saves, and runs preparation → active on the match clock', async () => {
      await startMatch({ seed: 123 });
      expect(r.flow.state).toBe('matchPreparation');
      expect(r.world.reseed).toHaveBeenCalledWith(123);
      expect(r.save.suspended).toBe(true);
      expect(r.match.getParticipant('local')).toMatchObject({ kind: 'local', alive: true });
      expect(r.game.phase).toBe('playing');
      r.flow.fixedUpdate(3);
      expect(r.flow.state).toBe('matchPreparation');
      r.flow.fixedUpdate(2.5);
      expect(r.flow.state).toBe('matchActive');
      expect(r.audio.play).toHaveBeenCalledWith('match.start');
    });

    it('does not let a match touch the journey slot', async () => {
      await r.flow.startExploration({ isNew: true, seed: 1 });
      r.counter.value = 5;
      await r.flow.returnToLobby();
      await r.flow.startMatch({ seed: 9 });
      r.counter.value = 777;
      expect(await r.save.save(undefined, 'auto')).toBe(false);
      expect(r.flow.pause()).toBe(true); // pausing a match must not autosave
      await r.save.save(undefined, 'manual');
      r.counter.value = 0;
      r.save.resume('flow-match');
      await r.save.load();
      expect(r.counter.value).toBe(5);
    });

    it('victory: last team standing → victory → results → lobby, recording career stats once', async () => {
      await startMatch();
      r.match.registerParticipant({ id: 'bot', name: 'Bot', kind: 'bot' });
      r.match.skipPreparation();
      expect(r.flow.state).toBe('matchActive');
      r.match.eliminate('bot', 'local', 'rifle');
      expect(r.flow.state).toBe('victory');
      expect(r.game.phase).toBe('paused');
      expect(r.profile.stats).toMatchObject({ matchesPlayed: 1, victories: 1, kills: 1, bestPlacement: 1 });
      expect(r.flow.showResults()).toBe(true);
      expect(r.flow.state).toBe('results');
      expect(await r.flow.returnToLobby()).toBe(true);
      expect(r.flow.state).toBe('lobby');
      expect(r.game.phase).toBe('menu');
      expect(r.match.phase).toBe('idle');
      expect(r.save.suspended).toBe(false);
      expect(r.scenes.disposeScope).toHaveBeenCalledWith('match');
      expect(r.flow.session).toBeNull();
      expect(r.profile.stats.matchesPlayed).toBe(1);
    });

    it('defeat: dying in a match eliminates the player, then continue leads to defeat and results', async () => {
      await startMatch();
      r.match.registerParticipant({ id: 'b1', name: 'B1', kind: 'bot' });
      r.match.registerParticipant({ id: 'b2', name: 'B2', kind: 'bot' });
      r.match.skipPreparation();
      r.events.emit('player:died', { cause: 'injury' });
      expect(r.flow.state).toBe('playerDead');
      expect(r.match.getParticipant('local')).toMatchObject({ alive: false, placement: 3, cause: 'injury' });
      expect(r.flow.respawn()).toBe(false); // no respawns in a match
      expect(r.game.phase).toBe('playing'); // the match goes on without you
      expect(r.flow.abandonMatch()).toBe(true);
      expect(r.flow.state).toBe('defeat');
      expect(r.flow.showResults()).toBe(true);
      expect(r.match.result).toMatchObject({ outcome: 'defeat', placement: 3 });
      expect(r.profile.stats).toMatchObject({ matchesPlayed: 1, victories: 0, bestPlacement: 3 });
    });

    it('a match that ends while the player is dead waits for the player to continue', async () => {
      await startMatch();
      r.match.registerParticipant({ id: 'b1', name: 'B1', kind: 'bot' });
      r.match.registerParticipant({ id: 'b2', name: 'B2', kind: 'bot' });
      r.match.skipPreparation();
      r.events.emit('player:died', { cause: 'injury' });
      r.match.eliminate('b1', 'b2');
      expect(r.match.phase).toBe('finished');
      expect(r.flow.state).toBe('playerDead');
      expect(r.flow.abandonMatch()).toBe(true);
      expect(r.flow.state).toBe('defeat');
      expect(r.profile.stats.matchesPlayed).toBe(1);
    });

    it('abandoning from pause records a defeat; returning to the menu mid-match is routed through abandon', async () => {
      await startMatch();
      r.match.skipPreparation();
      r.flow.pause();
      expect(r.flow.request('mainMenu')).toBe(false);
      expect(await r.flow.returnToMainMenu()).toBe(true); // abandon
      expect(r.flow.state).toBe('defeat');
      expect(r.match.result?.outcome).toBe('defeat');
      r.flow.showResults();
      await r.flow.returnToMainMenu();
      expect(r.flow.state).toBe('mainMenu');
    });

    it('honours non-pausable matches and control locks during preparation', async () => {
      await startMatch({ pausable: false, lockControlsDuringPreparation: true });
      expect(r.flow.pause()).toBe(false);
      expect(r.locks.has('flow-match-preparation')).toBe(true);
      r.match.skipPreparation();
      expect(r.locks.has('flow-match-preparation')).toBe(false);
    });

    it('runs registered load steps and cleanups, and tears down on failure', async () => {
      const cleanup = vi.fn();
      r.flow.registerCleanup('map', cleanup);
      const order: string[] = [];
      r.flow.registerLoadStep({ id: 'map.build', label: 'Building island', stage: 'world', modes: ['battleRoyale'], run: () => void order.push('map') });
      r.flow.registerLoadStep({ id: 'ai.bots', label: 'Placing bots', stage: 'entities', modes: ['battleRoyale'], run: () => { r.match.registerParticipant({ id: 'bot1', name: 'Bot', kind: 'bot' }); order.push('bots'); } });
      await startMatch();
      expect(order).toEqual(['map', 'bots']);
      expect(r.match.totalCount).toBe(2);
      r.match.skipPreparation();
      r.flow.abandonMatch();
      r.flow.showResults();
      await r.flow.returnToLobby();
      expect(cleanup).toHaveBeenCalledWith(expect.objectContaining({ mode: 'battleRoyale' }));

      r.flow.registerLoadStep({ id: 'map.broken', label: 'Broken', stage: 'world', run: () => { throw new Error('map failed'); } });
      expect(await r.flow.startMatch()).toBe(false);
      expect(r.flow.state).toBe('lobby');
      expect(r.match.phase).toBe('idle');
      expect(r.save.suspended).toBe(false);
      expect(r.toasts).toContain('map failed');
    });
  });

  describe('external phase changes (legacy code such as the duo-join flow)', () => {
    it('adopts setPhase("playing") as a running exploration session', () => {
      r.game.setPhase('playing');
      expect(r.flow.state).toBe('exploration');
      expect(r.flow.session?.mode).toBe('exploration');
      expect(r.flow.pause()).toBe(true);
    });

    it('adopts setPhase("menu") and keeps the flow log consistent', () => {
      r.game.setPhase('playing');
      r.game.setPhase('menu');
      expect(r.flow.state).toBe('mainMenu');
    });
  });

  it('screens and lobby navigation', () => {
    const screen = { show: vi.fn(), hide: vi.fn() };
    const off = r.flow.registerScreen('lobby', screen);
    expect(r.flow.screensFor('lobby')).toEqual([screen]);
    off();
    expect(r.flow.screensFor('lobby')).toEqual([]);
    expect(r.flow.openLobby()).toBe(true);
    expect(r.flow.openCharacterSelect()).toBe(true);
    r.flow.selectCharacter('sena');
    expect(r.flow.characterId).toBe('sena');
    expect(r.flow.openLobby()).toBe(true);
    expect(r.flow.openMainMenu()).toBe(true);
    expect(r.log).toContain('lobby>characterSelect');
  });
});
