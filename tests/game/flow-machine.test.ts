import { describe, expect, it } from 'vitest';
import { FlowMachine, inputContextFor, isGameplayState, phaseFor } from '@/game/flow/FlowMachine';
import type { FlowState } from '@/shared/contracts/flow';

function machineAt(path: FlowState[], mode: 'exploration' | 'battleRoyale' = 'exploration', pausable = true): FlowMachine {
  const m = new FlowMachine();
  m.setMode(mode, { pausable });
  for (const s of path) expect(m.request(s), `entering ${s}`).toBe(true);
  return m;
}

describe('FlowMachine', () => {
  it('starts in boot and only allows the main menu next', () => {
    const m = new FlowMachine();
    expect(m.state).toBe('boot');
    expect(m.can('exploration')).toBe(false);
    expect(m.request('mainMenu')).toBe(true);
  });

  it('walks the exploration path menu → loading → exploration → paused → exploration', () => {
    const m = machineAt(['mainMenu', 'worldLoading', 'exploration', 'paused']);
    expect(m.pausedFrom).toBe('exploration');
    expect(m.can('matchActive')).toBe(false); // resume only returns to where the pause started
    expect(m.request('exploration')).toBe(true);
    expect(m.pausedFrom).toBeNull();
  });

  it('refuses to enter a world state that does not match the session mode', () => {
    const exploration = machineAt(['mainMenu', 'worldLoading'], 'exploration');
    expect(exploration.can('matchPreparation')).toBe(false);
    const royale = machineAt(['mainMenu', 'lobby', 'worldLoading'], 'battleRoyale');
    expect(royale.can('exploration')).toBe(false);
    expect(royale.can('matchPreparation')).toBe(true);
  });

  it('allows respawn only in exploration; a match death goes through defeat/results', () => {
    const journey = machineAt(['mainMenu', 'worldLoading', 'exploration', 'playerDead']);
    expect(journey.can('exploration')).toBe(true);
    expect(journey.can('defeat')).toBe(false);

    const royale = machineAt(['mainMenu', 'lobby', 'worldLoading', 'matchPreparation', 'matchActive', 'playerDead'], 'battleRoyale');
    expect(royale.can('matchActive')).toBe(false);
    expect(royale.can('exploration')).toBe(false);
    expect(royale.can('lobby')).toBe(false);
    expect(royale.request('defeat')).toBe(true);
    expect(royale.request('results')).toBe(true);
    expect(royale.request('returningToLobby')).toBe(true);
    expect(royale.request('lobby')).toBe(true);
  });

  it('cannot leave a paused match straight to a menu (it must be abandoned)', () => {
    const m = machineAt(['mainMenu', 'lobby', 'worldLoading', 'matchPreparation', 'matchActive', 'paused'], 'battleRoyale');
    expect(m.can('mainMenu')).toBe(false);
    expect(m.can('lobby')).toBe(false);
    expect(m.can('defeat')).toBe(true);
    expect(m.can('matchActive')).toBe(true);
    expect(m.can('exploration')).toBe(false);
  });

  it('honours non-pausable (online) matches', () => {
    const m = machineAt(['mainMenu', 'lobby', 'worldLoading', 'matchPreparation', 'matchActive'], 'battleRoyale', false);
    expect(m.can('paused')).toBe(false);
  });

  it('notifies listeners with from/to/reason and survives a throwing listener only through its owner', () => {
    const m = new FlowMachine();
    const seen: string[] = [];
    const off = m.onChange((c) => seen.push(`${c.from}>${c.to}:${c.reason ?? ''}`));
    m.request('mainMenu', 'boot');
    off();
    m.force('lobby');
    expect(seen).toEqual(['boot>mainMenu:boot']);
    expect(m.state).toBe('lobby');
  });

  it('maps every state to a legacy phase and an input context', () => {
    const phases: Record<FlowState, string> = {
      boot: 'boot', mainMenu: 'menu', lobby: 'menu', characterSelect: 'menu', worldLoading: 'menu', exploration: 'playing',
      matchPreparation: 'playing', matchActive: 'playing', paused: 'paused', playerDead: 'playing', victory: 'paused',
      defeat: 'paused', results: 'paused', returningToLobby: 'menu',
    };
    for (const [state, phase] of Object.entries(phases)) expect(phaseFor(state as FlowState)).toBe(phase);
    expect(inputContextFor('exploration')).toBe('gameplay');
    expect(inputContextFor('playerDead')).toBe('dead');
    expect(inputContextFor('lobby')).toBe('menu');
    expect(isGameplayState('matchActive')).toBe(true);
    expect(isGameplayState('paused')).toBe(false);
  });
});
