import { describe, expect, it } from 'vitest';
import { AnimationController, IDLE_INPUT, legIK, LEG_LENGTH, POSE_KEYS } from '@/character/animation';
import type { AnimInput } from '@/character/animation';
import { DEFAULT_APPEARANCE, appearanceFromSeed, sanitizeAppearance } from '@/character/appearance';
import { Traversal } from '@/character/traversal';
import type { TraversalInput, TraversalWorld } from '@/character/traversal';
import { createMotorState } from '@/player/PlayerMotor';
import { ExplorationSystem, generateExploration } from '@/character/exploration';
import { PetrifiedSystem, REVIVAL_REQUIREMENTS, generatePetrified, linkClues } from '@/character/petrified';
import type { PetrifiedPorts } from '@/character/petrified';
import type { PlaceWorld } from '@/character/placement';
import { orbitPath, sampleShot, revivalPath } from '@/character/cameraDirector';

const place = (seed: number): PlaceWorld => ({
  seed, halfSize: 1024, waterLevel: 0, spawn: { x: 0, z: 0 },
  getHeightAt: (x, z) => 4 + Math.sin(x * 0.01) * 2 + Math.cos(z * 0.013) * 2, getSlopeAt: () => 0.1, getRegionAt: () => 'verdant_expanse',
});
const run = (a: AnimationController, input: Partial<AnimInput>, seconds: number): void => {
  for (let t = 0; t < seconds; t += 1 / 60) a.update(1 / 60, { ...IDLE_INPUT, ...input });
};

describe('animation', () => {
  it('blends to the right locomotion state for speed', () => {
    const a = new AnimationController();
    run(a, { speed: 0 }, 0.5); expect(a.locomotion).toBe('idle');
    run(a, { speed: 3.6 }, 0.7); expect(['walk', 'run']).toContain(a.locomotion);
    run(a, { speed: 6.2 }, 0.7); expect(a.locomotion).toBe('run');
    run(a, { speed: 8 }, 0.7); expect(a.locomotion).toBe('sprint');
  });
  it('covers airborne, water, climb, crouch and vault states', () => {
    const a = new AnimationController();
    run(a, { grounded: false, vy: 6 }, 0.6); expect(a.locomotion).toBe('jump');
    run(a, { grounded: false, vy: -8 }, 0.6); expect(a.locomotion).toBe('fall');
    run(a, { swimming: true }, 0.6); expect(a.locomotion).toBe('swim');
    run(a, { swimming: true, diving: true }, 0.6); expect(a.locomotion).toBe('dive');
    run(a, { climbing: true, climbDir: 1 }, 0.6); expect(a.locomotion).toBe('climb');
    run(a, { crouched: true }, 0.6); expect(a.locomotion).toBe('crouch');
    run(a, { vaulting: true }, 0.6); expect(a.locomotion).toBe('vault');
  });
  it('plays, prioritises and clears actions, with death and recovery', () => {
    const a = new AnimationController();
    expect(a.playAction('gather', 1, 'chop')).toBe(true);
    run(a, {}, 0.3); expect(a.action?.state).toBe('gather');
    expect(a.playAction('interact')).toBe(false); // lower priority than gather
    run(a, {}, 1.6); expect(a.action).toBeNull();
    a.playAction('death', Infinity); run(a, {}, 1.2);
    expect(a.isDead).toBe(true); expect(a.pose.rootPitch).toBeLessThan(-1);
    a.clearAction('death'); a.playAction('recover', 2.4); run(a, {}, 3.2);
    expect(a.isDead).toBe(false); expect(Math.abs(a.pose.rootPitch)).toBeLessThan(0.05);
  });
  it('produces finite poses and squashes on hard landings', () => {
    const a = new AnimationController();
    run(a, { grounded: false, vy: -14 }, 0.3);
    a.update(1 / 60, { ...IDLE_INPUT, grounded: true, vy: -14 });
    run(a, {}, 0.05);
    expect(a.landSquash).toBeGreaterThan(0.3);
    for (const k of POSE_KEYS) expect(Number.isFinite(a.pose[k])).toBe(true);
  });
  it('carry overlay raises both arms', () => {
    const a = new AnimationController();
    run(a, { carrying: true }, 0.8);
    expect(a.pose.shoulderL).toBeGreaterThan(1);
  });
  it('legIK keeps the foot on the ground', () => {
    for (const drop of [0.1, 0.3, 0.45]) {
      const { hip, knee } = legIK(drop, 0);
      const footY = -(0.36 * Math.cos(hip) + 0.46 * Math.cos(hip - knee));
      expect(footY).toBeCloseTo(-(LEG_LENGTH - drop), 2);
    }
  });
});

describe('appearance', () => {
  it('sanitises untrusted data', () => {
    const a = sanitizeAppearance({ name: '<b>Eve</b>', skinTone: 99, hairStyle: 'dreadlocks', height: 5, build: -1, backpack: 'yes', outfitColor: 0xabcdef });
    expect(a.name).toBe('bEveb'); expect(a.skinTone).toBe(DEFAULT_APPEARANCE.skinTone);
    expect(a.hairStyle).toBe(DEFAULT_APPEARANCE.hairStyle); expect(a.height).toBe(1.1); expect(a.build).toBe(0.88);
    expect(a.backpack).toBe(true); expect(a.outfitColor).toBe(0xabcdef);
    expect(sanitizeAppearance(null)).toEqual({ ...DEFAULT_APPEARANCE });
  });
  it('generates deterministic distinct survivors', () => {
    expect(appearanceFromSeed(5, 'A')).toEqual(appearanceFromSeed(5, 'A'));
    expect(appearanceFromSeed(5, 'A')).not.toEqual(appearanceFromSeed(6, 'A'));
  });
});

describe('traversal', () => {
  const flat = (rise = 0, at = 0.7): TraversalWorld => ({
    getHeightAt: (x, z) => (z < -at ? rise : 0) + 0 * x,
    obstacleTopAt: (x, z) => (z < -at && z > -at - 1 ? rise : 0) + 0 * x,
  });
  const input = (o: Partial<TraversalInput> = {}): TraversalInput => ({
    wishX: 0, wishZ: -1, moveMag: 1, jumpPressed: false, jumpHeld: false, crouchHeld: false, grounded: true, swimming: false, locked: false, carrying: false, staminaOk: true, ...o,
  });
  it('vaults a low obstacle onto the far side', () => {
    const m = createMotorState(0, 0, 0); m.grounded = true;
    const t = new Traversal();
    const w = flat(0.9);
    const r = t.step(1 / 60, m, input({ jumpPressed: true }), w);
    expect(r.started).toBe('vault');
    for (let i = 0; i < 90 && t.active; i++) t.step(1 / 60, m, input(), w);
    expect(t.active).toBe(false); expect(m.z).toBeLessThan(-1.2);
  });
  it('climbs a cliff, spends stamina and mantles onto the top', () => {
    const m = createMotorState(0, 0, 0); m.grounded = true;
    const t = new Traversal();
    const cliff: TraversalWorld = { getHeightAt: (x, z) => (z < -0.8 ? 4 : 0) + 0 * x, obstacleTopAt: (x, z) => (z < -0.8 ? 4 : 0) + 0 * x };
    let cost = 0;
    for (let i = 0; i < 600; i++) {
      const r = t.step(1 / 60, m, input(), cliff);
      cost += r.staminaCost;
      if (i > 10 && !t.active && m.y > 3.5) break;
    }
    expect(m.y).toBeGreaterThan(3.5); expect(cost).toBeGreaterThan(5); expect(m.z).toBeLessThan(-0.8);
  });
  it('refuses cliffs that are too high and when carrying or exhausted', () => {
    const tall: TraversalWorld = { getHeightAt: (x, z) => (z < -0.8 ? 30 : 0) + 0 * x, obstacleTopAt: (x, z) => (z < -0.8 ? 30 : 0) + 0 * x };
    const m = createMotorState(0, 0, 0); m.grounded = true;
    const t = new Traversal();
    let high = false;
    for (let i = 0; i < 60; i++) high = t.step(1 / 60, m, input(), tall).tooHigh || high;
    expect(high).toBe(true); expect(t.active).toBe(false);
    const cliff: TraversalWorld = { getHeightAt: (x, z) => (z < -0.8 ? 4 : 0) + 0 * x, obstacleTopAt: () => 0 };
    for (let i = 0; i < 60; i++) t.step(1 / 60, m, input({ staminaOk: false }), cliff);
    expect(t.active).toBe(false);
    for (let i = 0; i < 60; i++) t.step(1 / 60, m, input({ carrying: true }), cliff);
    expect(t.active).toBe(false);
  });
});

describe('exploration', () => {
  const ports = () => {
    const inv = new Map<string, number>(); let knowledge = 0; const discoveries = new Set<string>(); const events: string[] = [];
    return {
      inv, events, get knowledge() { return knowledge; },
      p: {
        addItem: (id: string, n: number) => { inv.set(id, (inv.get(id) ?? 0) + n); return n; },
        grantKnowledge: (n: number) => { knowledge += n; },
        awardDiscovery: (id: string) => { if (discoveries.has(id)) return false; discoveries.add(id); return true; },
        emit: (t: string) => { events.push(t); },
      },
    };
  };
  it('generates a deterministic, varied layout', () => {
    const a = generateExploration(place(7)); const b = generateExploration(place(7)); const c = generateExploration(place(8));
    expect(a).toEqual(b); expect(a.sites).not.toEqual(c.sites);
    const kinds = new Set(a.sites.map((s) => s.kind));
    for (const k of ['ruin', 'city', 'research', 'cache', 'clue', 'resource']) expect(kinds.has(k as 'ruin')).toBe(true);
    expect(a.crates.length).toBeGreaterThan(0);
    expect(new Set(a.sites.map((s) => s.id)).size).toBe(a.sites.length);
  });
  it('discovers by proximity, loots caches once, and rewards knowledge', () => {
    const g = generateExploration(place(7)); const pp = ports();
    const sys = new ExplorationSystem(7, g.sites, g.crates, pp.p);
    const ruin = g.sites.find((s) => s.kind === 'ruin')!;
    expect(sys.update(ruin.x + 500, ruin.z)).toHaveLength(0);
    expect(sys.update(ruin.x, ruin.z).some((s) => s.id === ruin.id)).toBe(true);
    expect(sys.update(ruin.x, ruin.z).some((s) => s.id === ruin.id)).toBe(false);
    const cache = g.sites.find((s) => s.kind === 'cache')!;
    expect(sys.update(cache.x, cache.z).some((s) => s.id === cache.id)).toBe(false); // caches stay hidden
    expect(sys.searchableNear(cache.x, cache.z)?.id).toBe(cache.id);
    expect(sys.loot(cache.id).ok).toBe(true);
    expect(sys.loot(cache.id).ok).toBe(false);
    expect(pp.inv.size).toBeGreaterThan(0); expect(pp.knowledge).toBeGreaterThan(0);
  });
  it('carries and delivers one crate at a time, and persists', () => {
    const g = generateExploration(place(7)); const pp = ports();
    const sys = new ExplorationSystem(7, g.sites, g.crates, pp.p);
    const [c1, c2] = g.crates;
    expect(sys.pickUp(c1!.id)).toBe(true); expect(sys.pickUp(c2!.id)).toBe(false);
    const stock = new Map<string, number>();
    const got = sys.deliver((i, n) => stock.set(i, (stock.get(i) ?? 0) + n));
    expect(got?.length).toBeGreaterThan(0); expect(stock.size).toBeGreaterThan(0);
    const saved = JSON.parse(JSON.stringify(sys.serialize()));
    const sys2 = new ExplorationSystem(7, g.sites, g.crates, pp.p);
    sys2.deserialize(saved);
    expect(sys2.deliveredCount).toBe(1); expect(sys2.pickUp(c1!.id)).toBe(false);
    const other = new ExplorationSystem(8, g.sites, g.crates, pp.p); other.deserialize(saved);
    expect(other.deliveredCount).toBe(0); // different seed ignores stale progress
  });
});

describe('petrified humans and revival', () => {
  const setup = (seed = 7) => {
    const w = place(seed); const g = generateExploration(w); const pet = generatePetrified(w, g.sites); linkClues(g.sites, pet.defs, seed);
    const inv = new Map<string, number>(); const researched = new Set<string>(); const events: string[] = []; const spawned: string[] = [];
    const ports: PetrifiedPorts = {
      isResearched: (t) => researched.has(t), count: (i) => inv.get(i) ?? 0,
      remove: (i, n) => { if ((inv.get(i) ?? 0) < n) return false; inv.set(i, (inv.get(i) ?? 0) - n); return true; },
      spawnVillager: (d) => { spawned.push(d.name); return `villager_${spawned.length}`; }, addKnowledge: () => undefined, emit: (t) => { events.push(t); },
    };
    return { g, pet, inv, researched, events, spawned, sys: new PetrifiedSystem(seed, pet.defs, ports) };
  };
  it('places unique survivors deterministically with early shallow grades', () => {
    const a = setup(); const b = setup();
    expect(a.pet.defs).toEqual(b.pet.defs);
    expect(a.pet.defs.length).toBeGreaterThanOrEqual(10);
    expect(new Set(a.pet.defs.map((d) => d.name)).size).toBe(a.pet.defs.length);
    expect(a.pet.defs.slice(0, 3).every((d) => d.grade === 1)).toBe(true);
    expect(a.g.sites.filter((s) => s.kind === 'clue').every((s) => s.pointsTo)).toBe(true);
  });
  it('requires discovery, examination, research and the right thaw agent', () => {
    const { sys, pet, inv, researched, spawned } = setup();
    const d = pet.defs.find((x) => x.grade === 1)!;
    expect(sys.revive(d.id).reason).toBe('not_examined');
    expect(sys.scan(d.x, d.z).some((x) => x.id === d.id)).toBe(true);
    expect(sys.examine(d.id).firstTime).toBe(true); expect(sys.examine(d.id).firstTime).toBe(false);
    expect(sys.check(d.id).missing.length).toBe(2);
    inv.set(REVIVAL_REQUIREMENTS[1].item, 1);
    expect(sys.revive(d.id).ok).toBe(false);
    researched.add(REVIVAL_REQUIREMENTS[1].tech);
    const r = sys.revive(d.id);
    expect(r.ok).toBe(true); expect(spawned).toEqual([d.name]);
    expect(inv.get('thaw_tonic')).toBe(0);
    expect(sys.statusOf(d.id)).toBe('revived'); expect(sys.villagerFor(d.id)).toBe(r.villagerId);
    expect(sys.revive(d.id).ok).toBe(false); // cannot revive twice
  });
  it('deeper stone needs stronger agents', () => {
    const { sys, pet, inv, researched } = setup();
    const d = pet.defs.find((x) => x.grade === 3);
    if (!d) return;
    sys.discover(d.id); sys.examine(d.id);
    inv.set('thaw_tonic', 5); researched.add('revival_science');
    expect(sys.check(d.id).ok).toBe(false);
    inv.set('thaw_elixir', 1); researched.add('deep_revival');
    expect(sys.check(d.id).ok).toBe(true);
  });
  it('round-trips save data and ignores another seed', () => {
    const { sys, pet, inv, researched } = setup();
    const d = pet.defs[0]!;
    sys.discover(d.id); sys.examine(d.id); inv.set('thaw_tonic', 1); researched.add('revival_science'); sys.revive(d.id);
    const saved = JSON.parse(JSON.stringify(sys.serialize()));
    const again = setup().sys; again.deserialize(saved);
    expect(again.statusOf(d.id)).toBe('revived'); expect(again.villagerFor(d.id)).toBeDefined();
    const other = setup(9).sys; other.deserialize(saved);
    expect(other.count('revived')).toBe(0);
  });
});

describe('camera director', () => {
  it('interpolates shots smoothly and clamps at the ends', () => {
    const path = orbitPath(0, 0, 0, 5, 2, 0, Math.PI, 4);
    const s0 = sampleShot(path, 0); const s1 = sampleShot(path, 2); const s2 = sampleShot(path, 99);
    expect(s0.y).toBe(2); expect(Math.hypot(s1.x, s1.z)).toBeGreaterThan(3); expect(s2.z).toBeCloseTo(-5, 4);
    const rev = revivalPath(10, 3, 10, 0.5, 7);
    expect(rev.frames.length).toBeGreaterThanOrEqual(4);
    expect(sampleShot(rev, 3.5).fov).toBeLessThan(60);
  });
});
