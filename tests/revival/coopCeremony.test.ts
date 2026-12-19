import { describe, expect, it } from 'vitest';
import { REVIVE_RANGE } from '../../src/revival/RevivalSystem';
import { setup } from './helpers';

const FAR = { x: 5000, y: 0, z: 5000 };
type T = ReturnType<typeof setup>;
const prime = (t: T, id = 'ashlin_voss') => { t.ready(); const s = t.sys.statueFor(id)!; s.discovered = true; s.mended = true; s.condition = 'sound'; return s; };
const run = (t: T, seconds: number) => { for (let i = 0; i < seconds; i++) t.sys.update(1); };
const villagersOf = (t: T, id: string) => t.vm.list().filter((v) => v.storyId === id);
const fluid = (t: T) => t.inv.count('revival_fluid') + t.stock.count('revival_fluid');

/** Models the host executing requests: state.pos is whoever is acting right now; attendees is everyone connected. */
describe('co-op ceremony: starting', () => {
  it('lets a guest standing at the sleeper start it while the host is far away, and finishes it once', () => {
    const t = setup(); const s = prime(t);
    t.state.pos = { ...s.position }; // the host is executing the guest's request at the guest's position
    expect(t.sys.beginRevival(s.id).ok).toBe(true);
    t.state.pos = { ...FAR }; // the host's own position when idle
    t.state.attendees = [{ ...FAR }, { ...s.position }];
    run(t, 14);
    expect(t.sys.getStatue(s.id)!.revived).toBe(true);
    expect(villagersOf(t, 'ashlin_voss')).toHaveLength(1);
    expect(t.sys.revivedCount()).toBe(1);
  });
  it('refuses a request from a player who is not beside the sleeper, and charges nothing', () => {
    const t = setup(); const s = prime(t); const before = fluid(t);
    t.state.pos = { x: s.position.x + REVIVE_RANGE + 5, y: 0, z: s.position.z };
    const r = t.sys.beginRevival(s.id);
    expect(r.ok).toBe(false); expect(fluid(t)).toBe(before); expect(t.sys.getStatue(s.id)!.reviving).toBe(0);
  });
  it('treats two simultaneous requests for the same sleeper as one: one charge, one person', () => {
    const t = setup(); const s = prime(t); t.state.pos = { ...s.position }; const before = fluid(t);
    const a = t.sys.beginRevival(s.id), b = t.sys.beginRevival(s.id), c = t.sys.beginRevival(s.id);
    expect([a.ok, b.ok, c.ok]).toEqual([true, false, false]);
    expect(fluid(t)).toBe(before - 1);
    run(t, 14);
    expect(villagersOf(t, 'ashlin_voss')).toHaveLength(1);
    expect(t.sys.beginRevival(s.id).ok).toBe(false); // and nobody can wake an awake person
    expect(fluid(t)).toBe(before - 1);
  });
  it('never lets two guests spend the same limited fluid twice (all or nothing per request)', () => {
    const t = setup(); t.techs.add('revival_fluid'); t.build('revival_basin'); t.inv.add('revival_fluid', 1);
    const a = t.sys.statueFor('ashlin_voss')!, b = t.sys.statueFor('brennick_hale')!;
    for (const s of [a, b]) { s.discovered = true; s.mended = true; s.condition = 'sound'; }
    t.state.pos = { ...a.position }; expect(t.sys.beginRevival(a.id).ok).toBe(true);
    t.state.pos = { ...b.position }; expect(t.sys.beginRevival(b.id).ok).toBe(false);
    expect(fluid(t)).toBe(0); expect(t.sys.getStatue(b.id)!.reviving).toBe(0);
  });
});

describe('co-op ceremony: attendance, disconnects and reconnects', () => {
  it('pauses (without losing anything) when nobody is near, and resumes when a player returns', () => {
    const t = setup(); const s = prime(t); t.state.pos = { ...s.position };
    expect(t.sys.beginRevival(s.id).ok).toBe(true); const spent = fluid(t);
    t.state.attendees = [{ ...FAR }]; run(t, 4);
    run(t, 5);
    const stuck = t.sys.getStatue(s.id)!.reviving;
    run(t, 5);
    expect(t.sys.getStatue(s.id)!.reviving).toBe(stuck); expect(t.sys.ceremonySupported(s.id)).toBe(false);
    expect(fluid(t)).toBe(spent); expect(villagersOf(t, 'ashlin_voss')).toHaveLength(0);
    t.state.attendees = [{ ...FAR }, { ...s.position }]; // a guest (re)connects beside the sleeper
    expect(t.sys.ceremonySupported(s.id)).toBe(true); run(t, 14);
    expect(t.sys.getStatue(s.id)!.revived).toBe(true); expect(villagersOf(t, 'ashlin_voss')).toHaveLength(1);
  });
  it('survives the initiating guest disconnecting: the host (or any other player) can carry it on', () => {
    const t = setup(); const s = prime(t); t.state.pos = { ...s.position };
    t.sys.beginRevival(s.id); t.state.pos = { ...FAR }; // the host's own position once the request is done
    t.state.attendees = [{ ...FAR }, { ...s.position }]; run(t, 3);
    t.state.attendees = [{ ...FAR }]; run(t, 4); // the guest drops
    const mid = t.sys.getStatue(s.id)!.reviving; expect(mid).toBeGreaterThan(0); expect(mid).toBeLessThan(1);
    t.state.attendees = [{ x: s.position.x + 3, y: 0, z: s.position.z }]; run(t, 14); // the host walks over
    expect(villagersOf(t, 'ashlin_voss')).toHaveLength(1); expect(t.sys.revivedCount()).toBe(1);
  });
  it('does not double-count when host and guest both stand beside the sleeper', () => {
    const t = setup(); const s = prime(t); t.state.pos = { ...s.position }; t.sys.beginRevival(s.id);
    t.state.attendees = [{ ...s.position }, { x: s.position.x + 1, y: 0, z: s.position.z }, { x: s.position.x - 1, y: 0, z: s.position.z }];
    const solo = setup(); const ss = prime(solo); solo.state.pos = { ...ss.position }; solo.sys.beginRevival(ss.id);
    run(t, 5); run(solo, 5);
    expect(t.sys.getStatue(s.id)!.reviving).toBeCloseTo(solo.sys.getStatue(ss.id)!.reviving, 6);
  });
  it('ignores unusable positions from a half-connected peer', () => {
    const t = setup(); const s = prime(t); t.state.pos = { ...s.position }; t.sys.beginRevival(s.id);
    t.state.attendees = [{ x: Number.NaN, y: 0, z: 0 }, { x: Infinity, y: 0, z: 1 }];
    expect(() => run(t, 3)).not.toThrow();
    expect(t.sys.getStatue(s.id)!.reviving).toBeGreaterThan(0); // fell back to the local player, who is beside the sleeper
  });
  it('lets a guest beside an undiscovered sleeper find it even when the host is far away', () => {
    const t = setup(); t.sys.ensureGenerated(); const s = t.sys.statueFor('ashlin_voss')!; expect(s.discovered).toBe(false);
    t.state.pos = { ...FAR }; t.state.attendees = [{ ...FAR }, { x: s.position.x + 2, y: 0, z: s.position.z }];
    run(t, 3);
    expect(t.sys.getStatue(s.id)!.discovered).toBe(true);
  });
  it('places the newly woken person beside whoever is present, not beside a distant host', () => {
    const t = setup(); const s = prime(t); t.state.pos = { ...s.position }; t.sys.beginRevival(s.id); t.state.pos = { ...FAR };
    t.state.attendees = [{ ...FAR }, { x: s.position.x + 5, y: 0, z: s.position.z }]; run(t, 14);
    const v = villagersOf(t, 'ashlin_voss')[0]!;
    expect(Math.hypot(v.position.x - s.position.x, v.position.z - s.position.z)).toBeLessThan(10);
  });
});

describe('co-op ceremony: cancellation', () => {
  it('refunds every ingredient to where it came from and lets the ceremony be started again', () => {
    const t = setup(); t.techs.add('revival_fluid'); t.build('revival_basin');
    const s = t.sys.statueFor('ashlin_voss')!; s.discovered = true; s.mended = true; s.condition = 'weathered'; t.state.pos = { ...s.position };
    t.inv.add('revival_fluid', 1); t.stock.add('revival_fluid', 2);
    expect(t.sys.beginRevival(s.id).ok).toBe(true); run(t, 3);
    expect(t.sys.cancelRevival(s.id)).toEqual({ ok: true });
    expect([t.inv.count('revival_fluid'), t.stock.count('revival_fluid')]).toEqual([1, 2]);
    expect(t.sys.getStatue(s.id)!.reviving).toBe(0); expect(t.state.emitted).toContain('revival:aborted');
    expect(t.sys.beginRevival(s.id).ok).toBe(true); run(t, 14);
    expect(villagersOf(t, 'ashlin_voss')).toHaveLength(1);
  });
  it('is refused for a player who is too far, when nothing is under way, and for someone already awake', () => {
    const t = setup(); const s = prime(t); t.state.pos = { ...s.position };
    expect(t.sys.cancelRevival(s.id)).toMatchObject({ ok: false });
    expect(t.sys.cancelRevival('sleeper_nobody')).toMatchObject({ ok: false });
    t.sys.beginRevival(s.id); const held = fluid(t);
    t.state.pos = { ...FAR }; expect(t.sys.cancelRevival(s.id)).toMatchObject({ ok: false, reason: expect.stringContaining('too far') });
    expect(fluid(t)).toBe(held); expect(t.sys.getStatue(s.id)!.reviving).toBeGreaterThan(0);
    t.state.pos = { ...s.position }; run(t, 14);
    expect(t.sys.cancelRevival(s.id)).toMatchObject({ ok: false, reason: 'Already awake.' });
    expect(villagersOf(t, 'ashlin_voss')).toHaveLength(1);
  });
  it('refunds the right amount even after the ceremony was reloaded from a save', () => {
    const t = setup(); const s = prime(t); t.state.pos = { ...s.position }; const start = fluid(t);
    t.sys.beginRevival(s.id); run(t, 3);
    const saved = JSON.parse(JSON.stringify(t.sys.serialize()));
    t.sys.deserialize(saved); t.sys.reconcile();
    expect(t.sys.cancelRevival(s.id).ok).toBe(true);
    expect(fluid(t)).toBe(start);
  });
});

describe('co-op ceremony: host departure and save/load', () => {
  it('a ceremony in progress is saved, resumes in a fresh session and still produces exactly one person', () => {
    const t = setup(); const s = prime(t); t.state.pos = { ...s.position }; t.sys.beginRevival(s.id); run(t, 5);
    const saved = JSON.parse(JSON.stringify(t.sys.serialize()));
    const fresh = setup(); fresh.ready();
    fresh.sys.deserialize(saved); fresh.sys.reconcile(); fresh.state.pos = { ...s.position };
    const spent = fresh.inv.count('revival_fluid');
    run(fresh, 14);
    expect(fresh.sys.getStatue(s.id)!.revived).toBe(true); expect(villagersOf(fresh, 'ashlin_voss')).toHaveLength(1);
    expect(fresh.inv.count('revival_fluid')).toBe(spent); // resuming never charges again
    fresh.sys.deserialize(JSON.parse(JSON.stringify(fresh.sys.serialize()))); fresh.sys.reconcile();
    expect(villagersOf(fresh, 'ashlin_voss')).toHaveLength(1);
  });
});
