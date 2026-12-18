import { describe, expect, it } from 'vitest';
import { CoopMissionBoard, MISSION_TEMPLATES, MAX_ACTIVE_MISSIONS, parseMissionList, type MissionTemplate } from '@/multiplayer/coop/CoopMissions';

const tpl = (over: Partial<MissionTemplate> & { id: string }): MissionTemplate => ({ title: 'T', description: 'D', metric: 'gather', target: 5, reward: [{ itemId: 'wood', count: 2 }], completion: 'Done', ...over });
const seq = (...values: number[]) => { let i = 0; return () => values[i++ % values.length] as number; };

describe('cooperative mission board', () => {
  it('fills to the active limit without repeating templates', () => {
    const board = new CoopMissionBoard(MISSION_TEMPLATES, seq(0.1, 0.5, 0.9));
    board.fill();
    const active = board.active();
    expect(active).toHaveLength(MAX_ACTIVE_MISSIONS);
    expect(new Set(active.map((m) => m.templateId)).size).toBe(MAX_ACTIVE_MISSIONS);
  });

  it('tracks per-player contributions, caps overflow and completes exactly once', () => {
    const board = new CoopMissionBoard([tpl({ id: 'a', metric: 'gather', match: 'wood', target: 10 })], () => 0);
    board.fill();
    let completed = 0;
    board.onComplete = () => { completed++; };
    board.record('gather', 'p1', 4, 'wood');
    board.record('gather', 'p2', 3, 'wood');
    board.record('gather', 'p1', 1, 'stone'); // wrong item: ignored
    expect(board.active()[0]?.progress).toBe(7);
    const done = board.record('gather', 'p2', 50, 'wood');
    expect(done).toHaveLength(1);
    expect(completed).toBe(1);
    const m = board.list()[0];
    expect(m?.status).toBe('completed');
    expect(m?.progress).toBe(10);
    expect(m?.contributions).toEqual({ p1: 4, p2: 6 });
    expect(board.topContributor(m as NonNullable<typeof m>)).toBe('p2');
    expect(board.record('gather', 'p1', 5, 'wood')).toHaveLength(0);
    expect(completed).toBe(1);
  });

  it('ignores invalid amounts and other metrics', () => {
    const board = new CoopMissionBoard([tpl({ id: 'a', metric: 'craft', target: 2 })], () => 0);
    board.fill();
    expect(board.record('craft', 'p', Number.NaN)).toHaveLength(0);
    expect(board.record('craft', 'p', -3)).toHaveLength(0);
    board.record('build', 'p', 1);
    expect(board.active()[0]?.progress).toBe(0);
  });

  it('round-trips through the wire format and validates it', () => {
    const board = new CoopMissionBoard(MISSION_TEMPLATES, () => 0.3);
    board.fill();
    board.record('gather', 'p1', 2, 'wood');
    const wire = board.toWire();
    expect(parseMissionList(JSON.parse(JSON.stringify(wire)))).toEqual(wire);
    expect(parseMissionList([{ ...wire[0], target: 0 }])).toBeNull();
    expect(parseMissionList('nope')).toBeNull();
    const copy = new CoopMissionBoard(MISSION_TEMPLATES, () => 0.3);
    copy.restore(board.serialize());
    expect(copy.toWire()).toEqual(wire);
  });

  it('only uses reward items that exist in the item registry', async () => {
    const { ITEM_DEFS } = await import('@/gameplay/data/items');
    const ids = ITEM_DEFS.map((i) => i.id);
    for (const t of MISSION_TEMPLATES) for (const r of t.reward) expect(ids).toContain(r.itemId);
    // Matched gather items must exist too.
    for (const t of MISSION_TEMPLATES) if (t.match) expect(ids).toContain(t.match);
  });
});
