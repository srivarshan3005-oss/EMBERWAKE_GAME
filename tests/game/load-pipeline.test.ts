import { describe, expect, it } from 'vitest';
import { LoadPipeline, type LoadProgress } from '@/game/flow/LoadPipeline';
import type { FlowSession, LoadStep } from '@/shared/contracts/flow';

const session = (mode: FlowSession['mode'] = 'exploration'): FlowSession => ({ mode, seed: 1, isNew: true, characterId: 'kairo', matchId: null, startedAt: 0 });
const instant = async (): Promise<void> => undefined;

describe('LoadPipeline', () => {
  it('runs stage by stage, in registration order within a stage, filtered by mode', async () => {
    const order: string[] = [];
    const step = (id: string, extra: Partial<LoadStep> = {}): LoadStep => ({ id, label: id, run: () => void order.push(id), ...extra });
    const p = new LoadPipeline();
    p.register(step('finalize-1', { stage: 'finalize' }));
    p.register(step('world-a'));
    p.register(step('prepare-1', { stage: 'prepare' }));
    p.register(step('royale-only', { modes: ['battleRoyale'] }));
    p.register(step('world-b'));
    p.register(step('entities-1', { stage: 'entities' }));
    const report = await p.run(session('exploration'), { yieldFn: instant });
    expect(report.ok).toBe(true);
    expect(order).toEqual(['prepare-1', 'world-a', 'world-b', 'entities-1', 'finalize-1']);
  });

  it('reports weighted, monotonic progress ending at 1', async () => {
    const p = new LoadPipeline();
    p.register({ id: 'a', label: 'A', weight: 1, run: () => undefined });
    p.register({ id: 'b', label: 'B', weight: 3, run: (ctx) => ctx.report('B half', 0.5) });
    const seen: LoadProgress[] = [];
    await p.run(session(), { yieldFn: instant, onProgress: (x) => seen.push(x) });
    const values = seen.map((x) => x.progress);
    expect([...values].sort((x, y) => x - y)).toEqual(values);
    expect(values[values.length - 1]).toBe(1);
    expect(seen.some((x) => x.label === 'B half' && Math.abs(x.progress - 0.625) < 1e-9)).toBe(true);
  });

  it('aborts on a required failure but continues past an optional one', async () => {
    const ran: string[] = [];
    const p = new LoadPipeline();
    p.register({ id: 'optional', label: 'o', optional: true, run: () => { throw new Error('nice to have'); } });
    p.register({ id: 'ok', label: 'ok', run: () => void ran.push('ok') });
    p.register({ id: 'required', label: 'r', run: async () => { throw new Error('map missing'); } });
    p.register({ id: 'never', label: 'n', run: () => void ran.push('never') });
    const report = await p.run(session(), { yieldFn: instant });
    expect(report.ok).toBe(false);
    expect(report.failed.map((f) => f.stepId)).toEqual(['optional', 'required']);
    expect(report.failed[1]).toMatchObject({ error: 'map missing', optional: false });
    expect(ran).toEqual(['ok']);
  });

  it('can be cancelled and rejects duplicate ids; unregister removes a step', async () => {
    const controller = new AbortController();
    const p = new LoadPipeline();
    const off = p.register({ id: 'x', label: 'x', run: () => controller.abort() });
    expect(() => p.register({ id: 'x', label: 'again', run: () => undefined })).toThrow(/Duplicate/);
    p.register({ id: 'y', label: 'y', run: () => { throw new Error('should not run'); } });
    const report = await p.run(session(), { yieldFn: instant, signal: controller.signal });
    expect(report).toMatchObject({ ok: false, cancelled: true });
    off();
    expect(p.plan(session()).map((s) => s.id)).toEqual(['y']);
  });
});
