import { describe, expect, it } from 'vitest';
import { WildlifeSystem } from '../../src/civilization/wildlife';

/** A wolf 10 m from an unsheltered player: hungry ones attack, fed ones still back away. */
function run(hunger: number): { attacks: number; gap: number } {
  let attacks = 0;
  const player = { x: 0, y: 0, z: 0 };
  const w = new WildlifeSystem({
    world: { isWalkable: () => true, groundHeightAt: () => 0 }, regions: { regionAt: () => 'sunken_plains', center: () => ({ x: 0, y: 0, z: 0 }) } as never,
    stockpile: { count: () => 0, remove: () => false, add: () => {} } as never,
    events: { emit: (n: string) => { if (n === 'wildlife:playerAttack') attacks++; } } as never,
    penCenter: () => ({ x: 0, y: 0, z: 0 }), playerPosition: () => player, sanctuary: () => null,
  } as never, { seed: 1, populate: false });
  const [wolf] = w.spawn('ash_wolf', 'sunken_plains', 1, { adult: true, at: { x: 10, y: 0, z: 0 } });
  wolf!.position = { x: 10, y: 0, z: 0 }; wolf!.hunger = hunger; wolf!.thirst = 100;
  for (let i = 0; i < 100; i++) w.update(0.1);
  return { attacks, gap: Math.hypot(wolf!.position.x, wolf!.position.z) };
}

describe('ash wolf near the player', () => {
  it('attacks when hungry', () => { expect(run(50).attacks).toBeGreaterThan(0); });
  it('backs away when fed', () => { const r = run(100); expect(r.attacks).toBe(0); expect(r.gap).toBeGreaterThan(10); });
});
