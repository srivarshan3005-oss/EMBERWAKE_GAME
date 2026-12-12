import { describe, expect, it } from 'vitest';
import { Phase5AdventureSystem } from '@/exploration/Phase5AdventureSystem';

describe('Phase 5 adventure systems', () => {
  it('requires proximity and an exposed weak point before a strike', () => {
    const system = new Phase5AdventureSystem(10, 0);
    expect(system.strike(0, 0).ok).toBe(false);
    expect(system.strike(10, 0).reason).toContain('protected');
    system.update(5);
    expect(system.getCreature().phase).toBe('exposed');
    expect(system.strike(10, 0)).toEqual({ ok: true, damage: 40 });
    expect(system.getCreature().health).toBe(200);
  });

  it('rotates through guarded, exposed and recovery phases deterministically', () => {
    const system = new Phase5AdventureSystem();
    system.update(5);
    expect(system.getCreature().phase).toBe('exposed');
    system.update(3);
    expect(system.getCreature().phase).toBe('recovering');
    system.update(2.5);
    expect(system.getCreature().phase).toBe('guarding');
  });

  it('defeats the creature after six exposed weak-point hits and grants one reward', () => {
    const system = new Phase5AdventureSystem(0, 0);
    for (let i = 0; i < 6; i++) {
      system.update(5);
      expect(system.strike(0, 0).ok).toBe(true);
      if (i < 5) system.update(2.5);
    }
    expect(system.getCreature().defeated).toBe(true);
    expect(system.claimReward().ok).toBe(true);
    expect(system.claimReward().ok).toBe(false);
    expect(system.getVictories()).toBe(1);
  });

  it('offers a bounded tether approach only within range', () => {
    const system = new Phase5AdventureSystem(30, 0);
    expect(system.grappleApproach(0, 0).ok).toBe(true);
    expect(system.grappleApproach(-20, 0).ok).toBe(false);
    const result = system.grappleApproach(0, 0);
    expect(Math.hypot(30 - (result.x ?? 0), result.z ?? 0)).toBeCloseTo(8);
  });

  it('resolves siege pressure against a settlement defense score', () => {
    const system = new Phase5AdventureSystem();
    expect(system.beginSiege(3, 80).ok).toBe(true);
    expect(system.resolveSiege(80)).toEqual({ ok: true, damage: 0 });
    expect(system.getSiege()?.success).toBe(true);
    expect(system.beginSiege(4, 100).ok).toBe(true);
    expect(system.resolveSiege(40)).toEqual({ ok: true, damage: 6 });
  });

  it('persists encounter, siege and victory state', () => {
    const system = new Phase5AdventureSystem(12, -4);
    system.update(5);
    system.strike(12, -4);
    system.beginSiege(2, 50);
    system.resolveSiege(20);
    const restored = new Phase5AdventureSystem();
    restored.deserialize(system.serialize());
    expect(restored.getCreature()).toEqual(system.getCreature());
    expect(restored.getSiege()).toEqual(system.getSiege());
    expect(restored.serialize()).toEqual(system.serialize());
  });

  it('rejects malformed save payloads', () => {
    const system = new Phase5AdventureSystem();
    expect(() => system.deserialize({ version: 9 })).toThrow();
    expect(() => system.deserialize({ version: 1, creature: { id: 2 } })).toThrow();
  });
});
