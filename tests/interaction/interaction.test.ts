import { describe, expect, it, vi } from 'vitest';
import { InteractionSystem } from '@/interaction/InteractionSystem';
import { toGameplayInteractable } from '@/interaction/InteractionModule';
import type { Interactable } from '@/shared/contracts/interaction';
import type { Interactable as GameplayTarget } from '@/gameplay/GameplayModule';

const at = (id: string, x: number, z: number, extra: Partial<Interactable> = {}): Interactable => ({
  id, position: { x, y: 0, z }, radius: 3, prompt: id, onInteract: vi.fn(), ...extra,
});
const origin = { x: 0, y: 0, z: 0 };

describe('InteractionSystem', () => {
  it('focuses the nearest in-range target and reports changes once', () => {
    const onFocusChanged = vi.fn();
    const s = new InteractionSystem({ onFocusChanged });
    s.register(at('far', 0, -2.8)); s.register(at('near', 0, -1));
    s.update(origin, 0);
    expect(s.getFocused()?.id).toBe('near');
    s.update(origin, 0);
    expect(onFocusChanged).toHaveBeenCalledTimes(1);
  });
  it('reports again when the focused target changes its prompt', () => {
    const onFocusChanged = vi.fn();
    const s = new InteractionSystem({ onFocusChanged });
    const site = at('site', 0, -1, { prompt: 'Build hut' });
    s.register(site);
    s.update(origin, 0);
    (site as { prompt: string }).prompt = 'Repair hut';
    s.update(origin, 0); s.update(origin, 0);
    expect(onFocusChanged).toHaveBeenCalledTimes(2);
    expect(onFocusChanged.mock.calls[1]![0].prompt).toBe('Repair hut');
  });
  it('ignores out-of-range, disabled and behind-the-player targets', () => {
    const s = new InteractionSystem();
    s.register(at('out', 0, -10)); s.register(at('off', 0, -1, { isEnabled: () => false })); s.register(at('behind', 0, 2.5));
    s.update(origin, 0); // faces -Z
    expect(s.getFocused()).toBeNull();
  });
  it('prefers where the player looks and respects priority', () => {
    const s = new InteractionSystem();
    s.register(at('left', -2, 0)); s.register(at('ahead', 0, -2.2));
    s.update(origin, 0);
    expect(s.getFocused()?.id).toBe('ahead');
    s.register(at('vip', -2, 0.5, { priority: 2 }));
    s.update(origin, 0);
    expect(s.getFocused()?.id).toBe('vip');
  });
  it('interact calls onInteract and the performed hook; false with no focus', () => {
    const onPerformed = vi.fn();
    const s = new InteractionSystem({ onPerformed });
    expect(s.interact()).toBe(false);
    const t = at('t', 0, -1); s.register(t); s.update(origin, 0);
    expect(s.interact()).toBe(true);
    expect(t.onInteract).toHaveBeenCalledTimes(1);
    expect(onPerformed).toHaveBeenCalledWith(t);
  });
  it('providers contribute transient targets; unregister removes', () => {
    const s = new InteractionSystem();
    const off = s.registerProvider({ id: 'p', collect: (_o, _r, out) => { out.push(at('dyn', 0, -1)); } });
    s.update(origin, 0);
    expect(s.getFocused()?.id).toBe('dyn');
    off();
    s.update(origin, 0);
    expect(s.getFocused()).toBeNull();
    expect(() => { s.register(at('d', 5, 5)); s.register(at('d', 5, 5)); }).toThrow();
  });
});


describe('gameplay interaction adapter', () => {
  it('names the verb and missing tool for tool-gated resources, and explains a failed attempt', () => {
    const perform = vi.fn(() => ({ ok: false as const, reason: 'wrong_tool' }));
    const notify = vi.fn();
    const tree: GameplayTarget = {
      id: 'broadleaf_tree@3,4', kind: 'resource', label: 'Broadleaf Tree', position: { x: 3, y: 0, z: 4 },
      actions: ['gather'], verb: 'Chop', needsTool: 'axe',
    };
    const mapped = toGameplayInteractable(tree, perform, notify);
    expect(mapped?.prompt).toBe('Chop Broadleaf Tree (needs axe)');
    mapped?.onInteract();
    expect(notify).toHaveBeenCalledWith('You need an axe for the Broadleaf Tree.', 'warning');
    // With a suitable tool the "(needs ...)" hint disappears but the verb stays.
    const ready = toGameplayInteractable({ ...tree, needsTool: undefined }, perform, notify);
    expect(ready?.prompt).toBe('Chop Broadleaf Tree');
  });

  it('turns resource targets into working gather actions', () => {
    const perform = vi.fn(() => ({ ok: true as const, detail: 'depleted' }));
    const notify = vi.fn();
    const target: GameplayTarget = {
      id: 'fallen_branches@1,2', kind: 'resource', label: 'Fallen Branches',
      position: { x: 1, y: 0, z: 2 }, actions: ['gather'],
    };
    const mapped = toGameplayInteractable(target, perform, notify);
    expect(mapped?.prompt).toBe('Gather Fallen Branches');
    mapped?.onInteract();
    expect(perform).toHaveBeenCalledWith(target.id, { type: 'gather' });
    expect(notify).toHaveBeenCalledWith('Fallen Branches gathered.', 'success');
  });

  it('keeps unsupported gameplay targets out of the interaction list', () => {
    const target: GameplayTarget = {
      id: 'unused', kind: 'structure', label: 'Unused',
      position: { x: 0, y: 0, z: 0 }, actions: ['demolish'],
    };
    expect(toGameplayInteractable(target, () => ({ ok: true }), () => undefined)).toBeNull();
  });
});
