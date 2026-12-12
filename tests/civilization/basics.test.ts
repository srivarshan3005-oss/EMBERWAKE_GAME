import { describe, expect, it } from 'vitest';
import { RelationshipBook, Rng, compatibility, efficiency, levelFromXp, PLAYER_ID } from '../../src/civilization';
import { newNeeds, tickNeeds } from '../../src/civilization/needs';
import type { Villager } from '../../src/civilization';
import { newSkills } from '../../src/civilization/skills';

const dummy = (): Villager => ({ id: 'a', name: 'A', position: { x: 0, y: 0, z: 0 }, needs: newNeeds(), skills: newSkills(), traits: [], job: 'unemployed', jobLocked: false, activity: null, carry: null, socialCooldown: 0, blockedTime: 0 });

describe('skills', () => {
  it('derives levels from xp and caps at 20', () => {
    expect(levelFromXp(0)).toBe(1);
    expect(levelFromXp(25)).toBe(2);
    expect(levelFromXp(1e9)).toBe(20);
    expect(efficiency(1)).toBe(1);
    expect(efficiency(11)).toBeCloseTo(1.8);
  });
});

describe('needs', () => {
  it('decays hunger, damages health when starving, and recovers rest while sleeping', () => {
    const v = dummy();
    v.needs.hunger = 10.05; v.needs.rest = 10;
    const crossed = tickNeeds(v, 1, false);
    expect(v.needs.hunger).toBeLessThan(10);
    expect(crossed).toContain('hunger' as never);
    v.needs.hunger = 0;
    const h = v.needs.health;
    tickNeeds(v, 5, false);
    expect(v.needs.health).toBeLessThan(h);
    const r = v.needs.rest;
    tickNeeds(v, 5, true);
    expect(v.needs.rest).toBeGreaterThan(r);
  });
  it('clamps to 0..100', () => {
    const v = dummy();
    tickNeeds(v, 1e6, false);
    expect(Object.values(v.needs).every((n) => n >= 0 && n <= 100)).toBe(true);
  });
});

describe('relationships', () => {
  it('is symmetric, clamped, and labelled', () => {
    const b = new RelationshipBook(); const rng = new Rng(1);
    for (let i = 0; i < 40; i++) b.interact('x', 'y', 'gift', rng);
    expect(b.get('y', 'x')).toEqual(b.get('x', 'y'));
    expect(b.get('x', 'y').affinity).toBe(100);
    expect(b.get('x', 'y').trust).toBe(100);
    expect(b.label('x', 'y')).toBe('close');
    for (let i = 0; i < 40; i++) b.interact('p', 'q', 'argue', rng);
    expect(b.label('p', 'q')).toBe('rival');
    expect(b.get('p', 'q').trust).toBe(0);
  });
  it('computes community trust from player bonds', () => {
    const b = new RelationshipBook(); const rng = new Rng(1);
    b.interact(PLAYER_ID, 'a', 'quest', rng);
    expect(b.communityTrust(['a', 'b'])).toBe(3);
    expect(b.communityTrust([])).toBe(0);
  });
  it('trait compatibility is order independent', () => {
    expect(compatibility(['sociable'], ['gruff'])).toBe(compatibility(['gruff'], ['sociable']));
  });
  it('round-trips through serialize', () => {
    const b = new RelationshipBook(); b.interact('a', 'b', 'gift', new Rng(2));
    const c = new RelationshipBook(); c.deserialize(b.serialize());
    expect(c.get('a', 'b')).toEqual(b.get('a', 'b'));
  });
});
