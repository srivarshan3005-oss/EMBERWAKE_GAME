import { describe, expect, it, vi } from 'vitest';
import { resolveMatchRules } from '@/config/matchConfig';
import { MatchService } from '@/game/flow/MatchService';

function openMatch(overrides = {}, hooks = {}) {
  const match = new MatchService(hooks);
  match.open(resolveMatchRules({ preparationSeconds: 5, ...overrides }), 42);
  match.registerParticipant({ id: 'local', name: 'You', kind: 'local' });
  return match;
}

describe('MatchService', () => {
  it('counts down preparation, can be held, then goes active', () => {
    const match = openMatch();
    match.holdPreparation('map');
    match.update(10);
    expect(match.phase).toBe('preparation');
    match.releasePreparation('map');
    match.update(3);
    expect(match.preparationRemaining).toBe(2);
    match.update(3);
    expect(match.phase).toBe('active');
    match.update(2);
    expect(match.elapsedSeconds).toBe(2);
  });

  it('rejects duplicates, overflow and registration once the roster is locked', () => {
    const match = openMatch({ maxParticipants: 3 });
    expect(match.registerParticipant({ id: 'local', name: 'again', kind: 'local' })).toBeNull();
    expect(match.registerParticipant({ id: 'b1', name: 'Bot', kind: 'bot' })).not.toBeNull();
    expect(match.registerParticipant({ id: 'b2', name: 'Bot', kind: 'bot' })).not.toBeNull();
    expect(match.registerParticipant({ id: 'b3', name: 'Bot', kind: 'bot' })).toBeNull();
    match.skipPreparation();
    expect(match.registerParticipant({ id: 'late', name: 'Late', kind: 'remote' })).toBeNull();
  });

  it('assigns placements by elimination order and declares the last team the winner', () => {
    const finished = vi.fn();
    const match = openMatch({}, { finished });
    for (const id of ['b1', 'b2', 'b3']) match.registerParticipant({ id, name: id, kind: 'bot' });
    match.skipPreparation();
    expect(match.aliveCount).toBe(4);
    expect(match.eliminate('b1', 'local', 'rifle')).toBe(true);
    expect(match.getParticipant('b1')?.placement).toBe(4);
    expect(match.eliminate('b1')).toBe(false); // already out
    match.eliminate('b2', 'b3');
    expect(match.getParticipant('b2')?.placement).toBe(3);
    expect(match.phase).toBe('active');
    match.eliminate('b3', 'local');
    expect(match.phase).toBe('finished');
    const result = match.result!;
    expect(result).toMatchObject({ outcome: 'victory', placement: 1, kills: 2, totalTeams: 4, seed: 42 });
    expect(finished).toHaveBeenCalledOnce();
  });

  it('reports defeat with the local placement when a bot wins', () => {
    const match = openMatch();
    match.registerParticipant({ id: 'b1', name: 'Bot', kind: 'bot' });
    match.registerParticipant({ id: 'b2', name: 'Bot', kind: 'bot' });
    match.skipPreparation();
    match.update(30);
    match.eliminate('b1', 'b2');
    match.eliminate('local', 'b2', 'rifle');
    expect(match.result).toMatchObject({ outcome: 'defeat', placement: 2, survivalSeconds: 30 });
    expect(match.getParticipant('b2')?.kills).toBe(2);
  });

  it('plays team modes: a team lives while any member lives, placement is per team, friendly fire is no kill', () => {
    const match = openMatch();
    // rebuild with teams
    match.close();
    match.open(resolveMatchRules({ teamSize: 2, preparationSeconds: 0 }), 7);
    match.registerParticipant({ id: 'local', name: 'You', kind: 'local', team: 'A' });
    match.registerParticipant({ id: 'mate', name: 'Mate', kind: 'bot', team: 'A' });
    match.registerParticipant({ id: 'e1', name: 'E1', kind: 'bot', team: 'B' });
    match.registerParticipant({ id: 'e2', name: 'E2', kind: 'bot', team: 'B' });
    match.skipPreparation();
    expect(match.totalTeams).toBe(2);
    match.eliminate('mate', 'local'); // friendly fire
    expect(match.getParticipant('local')?.kills).toBe(0);
    expect(match.phase).toBe('active');
    match.eliminate('e1', 'local');
    match.eliminate('e2', 'local');
    expect(match.result?.outcome).toBe('victory');
    expect(match.result?.kills).toBe(2);
  });

  it('has no natural winner with fewer than the minimum teams, but can be forfeited', () => {
    const match = openMatch();
    match.skipPreparation();
    expect(match.phase).toBe('active');
    expect(match.result).toBeNull();
    const result = match.forfeit()!;
    expect(result.outcome).toBe('defeat');
    expect(match.getParticipant('local')?.cause).toBe('abandoned');
  });

  it('ignores eliminations outside a running match and bad damage values', () => {
    const match = new MatchService();
    expect(match.eliminate('local')).toBe(false);
    const live = openMatch();
    live.skipPreparation();
    live.recordDamage('local', 25.4);
    live.recordDamage('local', -5);
    live.recordDamage('local', Number.NaN);
    live.recordDamage('ghost', 10);
    expect(live.getParticipant('local')?.damageDealt).toBeCloseTo(25.4);
  });

  it('close() resets everything and announces it once', () => {
    const closed = vi.fn();
    const match = openMatch({}, { closed });
    match.close();
    match.close();
    expect(match.phase).toBe('idle');
    expect(match.totalCount).toBe(0);
    expect(closed).toHaveBeenCalledOnce();
  });
});

describe('resolveMatchRules', () => {
  it('clamps and defaults untrusted values', () => {
    const rules = resolveMatchRules({ maxParticipants: 9999, teamSize: 0, preparationSeconds: -3, seed: Number.NaN });
    expect(rules).toMatchObject({ maxParticipants: 100, teamSize: 1, preparationSeconds: 0, seed: null, pausable: true });
    expect(resolveMatchRules({ seed: -1 }).seed).toBe(0xffffffff);
  });
});
