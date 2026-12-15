import { describe, expect, it, vi } from 'vitest';
import { RevivalModule } from '@/civilization/RevivalModule';
import { Tokens } from '@/shared/tokens';
import { GameplayApiToken } from '@/gameplay/FoundationGameplayModule';

describe('revival', () => {
  it('needs discovery, research and materials, then spawns once', () => {
    let stocked = false;
    const spawn = vi.fn();
    const services = new Map<unknown, unknown>([
      [Tokens.World, { seed: 1, spawnPoint: { x: 0, y: 0, z: 0 }, isWater: () => false, getHeightAt: () => 0 }],
      [Tokens.Player, { position: { x: 0, y: 0, z: 0 } }],
      [GameplayApiToken, { science: { isResearched: () => true }, inventory: { count: () => (stocked ? 99 : 0), removeAll: () => true } }],
    ]);
    const module = new RevivalModule();
    Object.assign(module, { ctx: { events: { emit: vi.fn() }, services: { tryGet: () => undefined, get: (t: unknown) => services.get(t) ?? { civ: { villagers: { spawnVillager: spawn } } } } } });
    module.deserialize({ found: ['asha'] });
    expect(module.revive('asha')).toBe(false);
    stocked = true;
    expect(module.revive('tomas')).toBe(false);
    expect(module.revive('asha')).toBe(true);
    expect(module.revive('asha')).toBe(false);
    expect(spawn).toHaveBeenCalledTimes(1);
  });
});
