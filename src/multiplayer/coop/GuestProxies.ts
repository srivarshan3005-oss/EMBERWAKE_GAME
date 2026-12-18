import type { GameplayApi } from '@/gameplay/GameplayModule';
import type { FrontierBuildService } from '@/expansion/FrontierBuildModule';
import { PROGRESS_METHODS, type ProgressArg, type ProgressSystem, type SharedAction } from '../DuoProtocol';

/** How a guest's UI-triggered gameplay calls reach the host. `send` returns false if the host cannot be reached. */
export type GuestSend = (targetId: string, action: SharedAction) => boolean;

type Patchable = Record<string, unknown>;

/**
 * Routes crafting, research, experiments, structure placement and block building from a guest's existing UI
 * to the host, which owns the shared world. Each wrapper first runs the real local validation (against the guest's
 * replicated copy of the world) so obvious failures read exactly as they do in single player.
 * Returns a function that removes every patch (used when the host connection ends, so offline play keeps working).
 */
export interface ProgressTargets {
  /** The Claude 4 science/industry hub (lab, archive, inventions, field revival). */
  science?: object | undefined;
  /** The Claude 5 humanity revival system (mend, sample, revive, festivals, outposts). */
  revival?: object | undefined;
}

export function installGuestProxies(api: GameplayApi, build: FrontierBuildService | undefined, send: GuestSend, getYaw: () => number, progress: ProgressTargets = {}): () => void {
  const undo: Array<() => void> = [];
  const patch = <T extends Patchable>(target: T, key: string, replacement: unknown): void => {
    const hadOwn = Object.prototype.hasOwnProperty.call(target, key);
    const original = (target as Patchable)[key];
    (target as Patchable)[key] = replacement;
    undo.push(() => { if (hadOwn) (target as Patchable)[key] = original; else delete (target as Patchable)[key]; });
  };
  const unreachable = { ok: false, reason: 'host_unreachable' } as const;

  const crafting = api.crafting as unknown as Patchable & {
    canCraft(id: string): { ok: boolean; reason?: string };
  };
  patch(crafting, 'enqueue', (recipeId: string) => {
    const check = crafting.canCraft(recipeId);
    if (!check.ok) return check;
    return send(recipeId, { type: 'craft', recipeId }) ? { ok: true, queueId: -1 } : unreachable;
  });

  const science = api.science as unknown as Patchable & { canResearch(id: string): { ok: boolean; reason?: string } };
  patch(science, 'startResearch', (techId: string) => {
    const check = science.canResearch(techId);
    if (!check.ok) return check;
    return send(techId, { type: 'research', techId }) ? { ok: true } : unreachable;
  });
  patch(science, 'runExperiment', (experimentId: string) =>
    send(experimentId, { type: 'experiment', experimentId }) ? { ok: false, reason: 'request_sent_to_host' } : unreachable);

  const construction = api.construction as unknown as Patchable & {
    validatePlacement(bp: string, x: number, z: number, rot: number): string | null;
  };
  patch(construction, 'place', (blueprintId: string, x: number, z: number, rot: number) => {
    const failure = construction.validatePlacement(blueprintId, x, z, rot);
    if (failure) return { ok: false, reason: failure };
    return send(blueprintId, { type: 'place', blueprintId, px: x, pz: z, rot }) ? { ok: true, structure: {} } : unreachable;
  });

  if (build) {
    const svc = build as unknown as Patchable;
    patch(svc, 'place', (stack: boolean) =>
      send('world', { type: 'block-place', kind: build.selected, stack, yaw: getYaw() }) ? { ok: true } : { ok: false, reason: 'The host is unreachable.' });
    patch(svc, 'removeNearest', () => (send('world', { type: 'block-remove' }) ? { ok: true } : { ok: false, reason: 'The host is unreachable.' }));
  }
  // Science hub and revival system: the host owns this progression, so every whitelisted mutator becomes a host request.
  const hostOnly = (system: ProgressSystem, target: object | undefined, replies: Record<string, (sent: boolean) => unknown>): void => {
    if (!target) return;
    for (const method of Object.keys(PROGRESS_METHODS[system])) {
      patch(target as Patchable, method, (...args: unknown[]) => {
        const sent = send('world', { type: 'progress', system, method, args: args.filter((a): a is ProgressArg => a !== undefined) });
        return (replies[method] ?? ((ok: boolean) => (ok ? { ok: false, reason: 'request_sent_to_host' } : unreachable)))(sent);
      });
    }
  };
  hostOnly('science', progress.science, {});
  hostOnly('revival', progress.revival, {
    mend: (sent) => sent,
    takeSample: (sent) => sent,
    beginRevival: (sent) => (sent ? { ok: true } : { ok: false, reason: 'host_unreachable' }),
    holdFestival: (sent) => ({ ok: sent, text: sent ? 'Request sent to the host.' : 'The host is unreachable.' }),
    foundOutpost: (sent) => ({ ok: sent, text: sent ? 'Request sent to the host.' : 'The host is unreachable.' }),
    resolveConflict: (sent) => ({ ok: sent, text: sent ? 'Request sent to the host.' : 'The host is unreachable.' }),
  });
  return () => { for (const u of undo.reverse()) u(); };
}
