import { describe, expect, it } from 'vitest';
import { VitalsSystem } from '../../src/gameplay/survival/vitals';
import { SaveDataError } from '../../src/gameplay/util/errors';
import { TestBus } from '../helpers/testPorts';

const POS = { x: 0, y: 0, z: 0 };
const noShelter = { getWarmthBonusC: () => 0, isSheltered: () => false };
const ctx = (ambientC = 18, raining = false) => ({ position: POS, ambientC, raining });
const make = (shelter = noShelter) => {
  const bus = new TestBus();
  return { v: new VitalsSystem(shelter, bus), bus };
};
const run = (v: VitalsSystem, seconds: number, c = ctx()) => { for (let i = 0; i < seconds; i++) v.update(1, c); };
const setState = (v: VitalsSystem, patch: Partial<ReturnType<VitalsSystem['serialize']>>) => v.restore({ ...v.serialize(), ...patch });

describe('VitalsSystem', () => {
  it('drains hunger and thirst at the tuned rates', () => {
    const { v } = make();
    run(v, 600);
    expect(v.state.hunger).toBeCloseTo(100 - (600 * 100) / 2400, 1);
    expect(v.state.thirst).toBeCloseTo(100 - (600 * 100) / 1500, 1);
  });

  it('starvation kills exactly once and reports the cause', () => {
    const { v, bus } = make();
    setState(v, { hunger: 0 });
    run(v, 300);
    expect(v.state.dead).toBe(true);
    expect(bus.events('player:died')).toEqual([{ cause: 'starvation' }]);
    run(v, 50);
    expect(bus.count('player:died')).toBe(1);
  });

  it('emits vitals:critical once per downward crossing', () => {
    const { v, bus } = make();
    setState(v, { thirst: 25 });
    run(v, 200);
    expect(bus.events('vitals:critical').filter((e) => e.stat === 'thirst')).toHaveLength(1);
    v.applyConsumable({ thirst: 80 });
    setState(v, { thirst: 21 });
    run(v, 50);
    expect(bus.events('vitals:critical').filter((e) => e.stat === 'thirst')).toHaveLength(2);
  });

  it('cold lowers body temperature, shelter/fire warmth prevents it', () => {
    const cold = make();
    run(cold.v, 900, ctx(-10));
    expect(cold.v.state.bodyTemp).toBeLessThan(35);
    expect(cold.bus.events('vitals:critical').some((e) => e.stat === 'temperature')).toBe(true);

    const warm = make({ getWarmthBonusC: () => 25, isSheltered: () => true });
    run(warm.v, 900, ctx(-10));
    expect(warm.v.state.bodyTemp).toBeGreaterThanOrEqual(36);
  });

  it('rain chills unless sheltered', () => {
    const wet = make();
    run(wet.v, 600, ctx(10, true));
    const dry = make({ getWarmthBonusC: () => 0, isSheltered: () => true });
    run(dry.v, 600, ctx(10, true));
    expect(wet.v.state.bodyTemp).toBeLessThan(dry.v.state.bodyTemp);
  });

  it('heat above the comfort band raises body temperature past the hyperthermia line', () => {
    const { v } = make();
    run(v, 900, ctx(45));
    expect(v.state.bodyTemp).toBeGreaterThan(39.5);
  });

  it('regenerates health only when well fed, hydrated and comfortable', () => {
    const { v } = make();
    setState(v, { health: 50 });
    run(v, 10);
    expect(v.state.health).toBeGreaterThan(50);
    setState(v, { health: 50, hunger: 30 });
    run(v, 10);
    expect(v.state.health).toBeLessThanOrEqual(50);
  });

  it('consumables apply effects; raw food causes sickness that poultice cures', () => {
    const { v } = make();
    setState(v, { hunger: 40 });
    v.applyConsumable({ hunger: 10, sicknessSeconds: 90 });
    expect(v.state.hunger).toBe(50);
    expect(v.state.sicknessSeconds).toBe(90);
    const h0 = v.state.health;
    run(v, 10);
    expect(v.state.health).toBeLessThan(h0);
    v.applyConsumable({ health: 25, cureSickness: true });
    expect(v.state.sicknessSeconds).toBe(0);
  });

  it('sickness speeds up hunger', () => {
    const a = make();
    const b = make();
    b.v.applyConsumable({ sicknessSeconds: 1000 });
    run(a.v, 300);
    run(b.v, 300);
    expect(b.v.state.hunger).toBeLessThan(a.v.state.hunger);
  });

  it('drink: fresh water helps, salt water hurts, no water does nothing', () => {
    const { v } = make();
    setState(v, { thirst: 50 });
    expect(v.drink('fresh')).toBe(30);
    expect(v.drink('salt')).toBe(-10);
    expect(v.drink('none')).toBe(0);
    expect(v.state.thirst).toBe(70);
  });

  it('stamina spending is atomic and regenerates', () => {
    const { v } = make();
    expect(v.spendStamina(60)).toBe(true);
    expect(v.spendStamina(60)).toBe(false);
    expect(v.state.stamina).toBe(40);
    run(v, 5);
    expect(v.state.stamina).toBeCloseTo(90, 5);
  });

  it('damage can kill; dead players ignore updates, healing and consumables until respawn', () => {
    const { v, bus } = make();
    v.damage(150, 'fall');
    expect(bus.events('player:died')).toEqual([{ cause: 'fall' }]);
    v.heal(50);
    v.applyConsumable({ health: 50 });
    expect(v.state.health).toBe(0);
    v.respawn();
    expect(v.state.dead).toBe(false);
    expect(v.state.health).toBe(60);
  });

  it('round-trips through JSON and rejects malformed data', () => {
    const a = make();
    run(a.v, 100);
    const b = make();
    b.v.restore(JSON.parse(JSON.stringify(a.v.serialize())));
    expect(b.v.serialize()).toEqual(a.v.serialize());
    expect(() => b.v.restore({ ...a.v.serialize(), hunger: 500 })).toThrow(SaveDataError);
    expect(() => b.v.restore(null)).toThrow(SaveDataError);
    expect(b.v.serialize()).toEqual(a.v.serialize());
  });
});
