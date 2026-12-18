import { describe, expect, it } from 'vitest';
import { PROGRESS_METHODS, isSharedAction } from '@/multiplayer/DuoProtocol';
import { installGuestProxies } from '@/multiplayer/coop/GuestProxies';
import type { SharedAction } from '@/multiplayer/DuoProtocol';
import type { GameplayApi } from '@/gameplay/GameplayModule';

describe('co-op progression actions (science + revival)', () => {
  it('accepts every whitelisted science and revival method with correctly shaped arguments', () => {
    expect(isSharedAction({ type: 'progress', system: 'science', method: 'studyMaterial', args: ['iron_ore'] })).toBe(true);
    expect(isSharedAction({ type: 'progress', system: 'science', method: 'submitSample', args: ['iron_ore', 2] })).toBe(true);
    expect(isSharedAction({ type: 'progress', system: 'science', method: 'submitSample', args: ['iron_ore'] })).toBe(true);
    expect(isSharedAction({ type: 'progress', system: 'science', method: 'combine', args: [['a', 'b']] })).toBe(true);
    expect(isSharedAction({ type: 'progress', system: 'science', method: 'startRevival', args: ['method', 'bay', ['site1']] })).toBe(true);
    expect(isSharedAction({ type: 'progress', system: 'revival', method: 'beginRevival', args: ['statue_1'] })).toBe(true);
    expect(isSharedAction({ type: 'progress', system: 'revival', method: 'holdFestival', args: [] })).toBe(true);
    expect(isSharedAction({ type: 'progress', system: 'revival', method: 'foundOutpost', args: [] })).toBe(true);
    expect(isSharedAction({ type: 'progress', system: 'revival', method: 'foundOutpost', args: ['Dawn'] })).toBe(true);
  });

  it('rejects unknown systems and methods, including prototype names', () => {
    for (const method of ['serialize', 'restore', 'reset', 'constructor', '__proto__', 'toString', 'hasOwnProperty', 'update']) {
      expect(isSharedAction({ type: 'progress', system: 'science', method, args: [] })).toBe(false);
      expect(isSharedAction({ type: 'progress', system: 'revival', method, args: [] })).toBe(false);
    }
    expect(isSharedAction({ type: 'progress', system: 'world', method: 'studyMaterial', args: ['x'] })).toBe(false);
    expect(isSharedAction({ type: 'progress', system: 'science', method: 'mend', args: ['x'] })).toBe(false);
  });

  it('rejects malformed arguments', () => {
    expect(isSharedAction({ type: 'progress', system: 'science', method: 'studyMaterial', args: [] })).toBe(false);
    expect(isSharedAction({ type: 'progress', system: 'science', method: 'studyMaterial', args: [42] })).toBe(false);
    expect(isSharedAction({ type: 'progress', system: 'science', method: 'studyMaterial', args: ['a', 'b'] })).toBe(false);
    expect(isSharedAction({ type: 'progress', system: 'science', method: 'studyMaterial', args: ['x'.repeat(65)] })).toBe(false);
    expect(isSharedAction({ type: 'progress', system: 'science', method: 'submitSample', args: ['a', -1] })).toBe(false);
    expect(isSharedAction({ type: 'progress', system: 'science', method: 'submitSample', args: ['a', Number.NaN] })).toBe(false);
    expect(isSharedAction({ type: 'progress', system: 'science', method: 'combine', args: [Array.from({ length: 9 }, () => 'a')] })).toBe(false);
    expect(isSharedAction({ type: 'progress', system: 'science', method: 'combine', args: [[1, 2]] })).toBe(false);
    expect(isSharedAction({ type: 'progress', system: 'science', method: 'refine', args: ['a'], extra: true })).toBe(false);
    expect(isSharedAction({ type: 'progress', system: 'science', method: 'refine' })).toBe(false);
  });

  it('every whitelisted method name is a real own key (no accidental prototype access)', () => {
    for (const methods of Object.values(PROGRESS_METHODS)) {
      for (const name of Object.keys(methods)) expect(Object.prototype.hasOwnProperty.call(methods, name)).toBe(true);
    }
  });
});

describe('guest proxies for science hub and revival system', () => {
  const makeApi = (): GameplayApi => ({
    crafting: { canCraft: () => ({ ok: true }), enqueue: () => ({ ok: true }) },
    science: { canResearch: () => ({ ok: true }), startResearch: () => ({ ok: true }), runExperiment: () => ({ ok: true }) },
    construction: { validatePlacement: () => null, place: () => ({ ok: true }) },
  } as unknown as GameplayApi);

  it('routes hub and revival mutators to the host and restores the originals afterwards', () => {
    const sent: SharedAction[] = [];
    const localCalls: string[] = [];
    const hub = { studyMaterial: (id: string) => { localCalls.push(id); return { ok: true }; }, submitSample: (_id: string, _n?: number) => ({ ok: true }) };
    const revival = { mend: (id: string) => { localCalls.push(id); return true; }, beginRevival: (_id: string) => ({ ok: true }), holdFestival: () => ({ ok: true, text: 'local' }) };
    const originalStudy = hub.studyMaterial;
    const undo = installGuestProxies(makeApi(), undefined, (_t, a) => { sent.push(a); return true; }, () => 0, { science: hub, revival });

    expect(hub.studyMaterial('iron_ore')).toEqual({ ok: false, reason: 'request_sent_to_host' });
    expect(hub.submitSample('iron_ore', 2)).toEqual({ ok: false, reason: 'request_sent_to_host' });
    expect(revival.mend('statue_3')).toBe(true);
    expect(revival.beginRevival('statue_3')).toEqual({ ok: true });
    expect(revival.holdFestival()).toEqual({ ok: true, text: 'Request sent to the host.' });
    expect(localCalls).toEqual([]); // nothing ran against the guest's local replica
    expect(sent).toEqual([
      { type: 'progress', system: 'science', method: 'studyMaterial', args: ['iron_ore'] },
      { type: 'progress', system: 'science', method: 'submitSample', args: ['iron_ore', 2] },
      { type: 'progress', system: 'revival', method: 'mend', args: ['statue_3'] },
      { type: 'progress', system: 'revival', method: 'beginRevival', args: ['statue_3'] },
      { type: 'progress', system: 'revival', method: 'holdFestival', args: [] },
    ]);
    sent.forEach((a) => expect(isSharedAction(a)).toBe(true));

    undo();
    expect(hub.studyMaterial).toBe(originalStudy);
    expect(hub.studyMaterial('x')).toEqual({ ok: true });
    expect(localCalls).toEqual(['x']);
  });

  it('reports an unreachable host instead of pretending success', () => {
    const hub = { studyMaterial: () => ({ ok: true }) };
    const revival = { mend: () => true, holdFestival: () => ({ ok: true, text: '' }) };
    installGuestProxies(makeApi(), undefined, () => false, () => 0, { science: hub, revival });
    expect(hub.studyMaterial()).toEqual({ ok: false, reason: 'host_unreachable' });
    expect(revival.mend()).toBe(false);
    expect(revival.holdFestival()).toEqual({ ok: false, text: 'The host is unreachable.' });
  });

  it('still works when science/revival targets are absent (older or partial builds)', () => {
    const undo = installGuestProxies(makeApi(), undefined, () => true, () => 0);
    expect(typeof undo).toBe('function');
    undo();
  });
});
