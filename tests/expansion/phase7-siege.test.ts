import { describe, expect, it } from 'vitest';
import { Phase7SiegeSystem } from '@/expansion/Phase7SiegeSystem';

describe('Phase 7 multi-wave settlement siege', () => {
  it('starts deterministic waves and rejects overlapping alerts', () => {
    const a = new Phase7SiegeSystem(); const b = new Phase7SiegeSystem();
    expect(a.begin(3, { x: 10, z: -5 }).ok).toBe(true);
    expect(b.begin(3, { x: 10, z: -5 }).ok).toBe(true);
    expect(a.getEnemies()).toEqual(b.getEnemies());
    expect(a.begin(3, { x: 10, z: -5 }).ok).toBe(false);
  });
  it('scales the initial siege force with world progression', () => {
    const early = new Phase7SiegeSystem(); early.begin(1, { x: 0, z: 0 }, 1);
    const late = new Phase7SiegeSystem(); late.begin(80, { x: 0, z: 0 }, 1.85);
    expect(late.getEnemies().length).toBeGreaterThan(early.getEnemies().length);
    for (const enemy of early.getEnemies()) early.damageEnemy(enemy.id, 10000);
    for (const enemy of late.getEnemies()) late.damageEnemy(enemy.id, 10000);
    for (let i = 0; i < 61; i++) { early.advance(0.1, [], () => undefined); late.advance(0.1, [], () => undefined); }
    expect(late.getEnemies().length).toBeGreaterThan(early.getEnemies().length);
  });
  it('damages constructed defenses and permits defenders to defeat attackers', () => {
    const system = new Phase7SiegeSystem(); system.begin(1, { x: 0, z: 0 });
    const first = system.getEnemies()[0]!;
    expect(system.damageEnemy(first.id, first.maxHealth + 1)).toBe(true);
    expect(system.getSnapshot().defeated).toBe(1);
    const damages: number[] = [];
    let wallHp = 1000;
    for (let i = 0; i < 300; i++) system.advance(0.1, [{ id: 'wall-1', x: 0, z: 0, radius: 2, complete: true }], (_id, damage) => { damages.push(damage); wallHp -= damage; });
    expect(damages.length).toBeGreaterThan(0);
    expect(wallHp).toBeLessThan(1000);
  });
  it('persists and rejects malformed siege saves', () => {
    const system = new Phase7SiegeSystem(); system.begin(8, { x: 1, z: 2 });
    const restored = new Phase7SiegeSystem(); restored.deserialize(system.serialize());
    expect(restored.getSnapshot()).toEqual(system.getSnapshot());
    expect(() => restored.deserialize({ version: 9 })).toThrow();
  });
  it('preserves an exact intermission timer when the world is saved', () => {
    const system = new Phase7SiegeSystem(); system.begin(4, { x: 0, z: 0 });
    for (const enemy of system.getEnemies()) system.damageEnemy(enemy.id, 10000);
    system.advance(0.1, [], () => undefined);
    for (let i = 0; i < 17; i++) system.advance(0.1, [], () => undefined);
    const saved = system.serialize();
    expect(saved.phase).toBe('intermission');
    expect(saved.intermissionRemaining).toBeCloseTo(4.3, 5);
    const restored = new Phase7SiegeSystem(); restored.deserialize(saved);
    expect(restored.getSnapshot()).toEqual(system.getSnapshot());
    system.advance(0.1, [], () => undefined); restored.advance(0.1, [], () => undefined);
    expect(restored.getSnapshot()).toEqual(system.getSnapshot());
  });

  it('can breach an undefended settlement core after the attackers reach it', () => {
    const system = new Phase7SiegeSystem(); system.begin(3, { x: 0, z: 0 });
    for (let i = 0; i < 3600 && system.getSnapshot().phase === 'assault'; i++) system.advance(0.1, [], () => undefined);
    expect(system.getSnapshot().phase).toBe('breached');
    expect(system.getSnapshot().integrity).toBe(0);
  });

  it('reaches a defended state after all three waves are cleared', () => {
    const system = new Phase7SiegeSystem(); system.begin(2, { x: 0, z: 0 });
    for (let wave = 0; wave < 3; wave++) {
      for (const enemy of system.getEnemies()) system.damageEnemy(enemy.id, 10000);
      for (let i = 0; i < 61; i++) system.advance(0.1, [], () => undefined);
    }
    expect(system.getSnapshot().phase).toBe('defended');
  });
});
