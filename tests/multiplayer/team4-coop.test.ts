import { describe, expect, it } from 'vitest';
import { PROGRESS_METHODS, isSharedAction } from '@/multiplayer/DuoProtocol';
import { installGuestProxies } from '@/multiplayer/coop/GuestProxies';
import type { SharedAction } from '@/multiplayer/DuoProtocol';
import type { GameplayApi } from '@/gameplay/GameplayModule';
import { describeClueFailure } from '@/science/clues';

describe('Team 4 co-op actions: evidence and ceremony cancellation', () => {
  it('whitelists examineClue and cancelRevival with exactly one string argument', () => {
    expect(PROGRESS_METHODS.science.examineClue).toEqual(['s']); expect(PROGRESS_METHODS.revival.cancelRevival).toEqual(['s']);
    expect(isSharedAction({ type: 'progress', system: 'science', method: 'examineClue', args: ['verdant_handprints'] })).toBe(true);
    expect(isSharedAction({ type: 'progress', system: 'revival', method: 'cancelRevival', args: ['sleeper_ashlin_voss'] })).toBe(true);
  });
  it('rejects malformed, oversized, wrong-system and extra-field requests', () => {
    for (const bad of [
      { type: 'progress', system: 'science', method: 'examineClue', args: [] },
      { type: 'progress', system: 'science', method: 'examineClue', args: [7] },
      { type: 'progress', system: 'science', method: 'examineClue', args: ['a', 'b'] },
      { type: 'progress', system: 'science', method: 'examineClue', args: ['x'.repeat(65)] },
      { type: 'progress', system: 'revival', method: 'examineClue', args: ['a'] },
      { type: 'progress', system: 'science', method: 'cancelRevival', args: ['a'] },
      { type: 'progress', system: 'revival', method: 'cancelRevival', args: [{}] },
      { type: 'progress', system: 'science', method: 'examineClue', args: ['a'], extra: 1 },
      { type: 'progress', system: 'science', method: 'noteBlockedExperiment', args: ['a', 'b', 'c'] },
      { type: 'progress', system: 'science', method: 'clues', args: [] },
    ]) expect(isSharedAction(bad), JSON.stringify(bad)).toBe(false);
  });
  it('does not let a guest touch host-only internals of the new systems', () => {
    for (const m of ['clues', 'noteBlockedExperiment', 'restore', 'serialize', 'ceremonySupported', 'abortRevival', 'paid']) {
      expect(isSharedAction({ type: 'progress', system: 'science', method: m, args: [] })).toBe(false);
      expect(isSharedAction({ type: 'progress', system: 'revival', method: m, args: ['x'] })).toBe(false);
    }
  });
  it('routes a guest\'s examine and cancel to the host and never runs them on the local replica', () => {
    const sent: SharedAction[] = []; const local: string[] = [];
    const hub = { examineClue: (id: string) => { local.push(id); return { ok: true }; } };
    const revival = { cancelRevival: (id: string) => { local.push(id); return { ok: true }; } };
    const api = { crafting: { canCraft: () => ({ ok: true }), enqueue: () => ({ ok: true }) }, science: { canResearch: () => ({ ok: true }), startResearch: () => ({ ok: true }), runExperiment: () => ({ ok: true }) }, construction: { validatePlacement: () => null, place: () => ({ ok: true }) } } as unknown as GameplayApi;
    const undo = installGuestProxies(api, undefined, (_t, a) => { sent.push(a); return true; }, () => 0, { science: hub, revival });
    expect(hub.examineClue('verdant_handprints')).toEqual({ ok: false, reason: 'request_sent_to_host' });
    expect(revival.cancelRevival('sleeper_ashlin_voss')).toEqual({ ok: true });
    expect(local).toEqual([]);
    expect(sent).toEqual([
      { type: 'progress', system: 'science', method: 'examineClue', args: ['verdant_handprints'] },
      { type: 'progress', system: 'revival', method: 'cancelRevival', args: ['sleeper_ashlin_voss'] },
    ]);
    sent.forEach((a) => expect(isSharedAction(a)).toBe(true));
    undo();
    expect(hub.examineClue('x')).toEqual({ ok: true }); expect(local).toEqual(['x']);
  });
  it('tells a guest the truth when the host cannot be reached', () => {
    const hub = { examineClue: () => ({ ok: true }) }; const revival = { cancelRevival: () => ({ ok: true }) };
    installGuestProxies({ crafting: {}, science: {}, construction: {} } as unknown as GameplayApi, undefined, () => false, () => 0, { science: hub, revival });
    expect(revival.cancelRevival()).toEqual({ ok: false, reason: 'host_unreachable' });
    const r = hub.examineClue() as { ok: boolean; reason: string };
    expect(r.ok).toBe(false);
    expect(describeClueFailure('request_sent_to_host')).toBe('Request sent to the host.');
    expect(describeClueFailure('host_unreachable')).toBe('The host is unreachable.');
  });
});
