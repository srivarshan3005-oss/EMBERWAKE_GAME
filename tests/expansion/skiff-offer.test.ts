import { describe, expect, it, vi } from 'vitest';
import { skiffOffer } from '@/expansion/Phase6WorldModule';
import { InteractionSystem } from '@/interaction/InteractionSystem';

const origin = { x: 0, y: 0, z: 0 };
const offer = (o: Partial<Parameters<typeof skiffOffer>[0]> = {}) => skiffOffer({ aboard: false, boatDistance: 3, nearPort: false, unlocked: true, facing: false, ...o });

describe('one E press, one action, named by the prompt', () => {
  it('offers the skiff only in reach and says what is missing', () => {
    expect(offer({ boatDistance: 20 })).toBeNull();
    expect(offer({ boatDistance: 20, nearPort: true })?.prompt).toBe('Board the skiff');
    expect(offer({ unlocked: false })?.prompt).toContain('Woodworking');
    expect(offer({ aboard: true, boatDistance: 99 })?.prompt).toBe('Leave the skiff');
  });
  it.each([
    ['node nearer than the sleeper', -0.8, -2.6],
    ['sleeper nearer than the node', -2.6, -0.8],
  ])('node and sleeper both in range (%s): E runs exactly the focused one, whose prompt was announced', (_, nodeZ, sleeperZ) => {
    const node = vi.fn(); const sleeper = vi.fn(); let shown: string | undefined;
    const s = new InteractionSystem({ onFocusChanged: (f) => { shown = f?.prompt; } });
    s.register({ id: 'node', position: { x: 0, y: 0, z: nodeZ }, radius: 3.2, prompt: 'Gather', priority: 2, onInteract: node });
    s.register({ id: 'sleeper', position: { x: 0, y: 0, z: sleeperZ }, radius: 3.2, prompt: 'Examine', priority: 2, onInteract: sleeper });
    s.update(origin, 0);
    s.interact();
    expect(shown).toBe(nodeZ > sleeperZ ? 'Gather' : 'Examine');
    expect(node.mock.calls.length + sleeper.mock.calls.length).toBe(1);
    expect(shown === 'Gather' ? node : sleeper).toHaveBeenCalledOnce();
  });
  it('a gatherable beside you loses to the skiff only while you look at the boat', () => {
    const focus = (facing: boolean): string | undefined => {
      const s = new InteractionSystem();
      s.register({ id: 'branches', position: { x: 0, y: 0, z: -0.8 }, radius: 3, prompt: 'Gather', priority: 3, onInteract: vi.fn() });
      s.register({ id: 'skiff', position: origin, radius: 1, ...offer({ facing })!, onInteract: vi.fn() });
      s.update(origin, 0);
      return s.getFocused()?.id;
    };
    expect(focus(true)).toBe('skiff');
    expect(focus(false)).toBe('branches');
  });
  it('looking toward a distant boat near a harbour does not outrank a building site', () => {
    expect(offer({ facing: true, nearPort: true, boatDistance: 20 })!.priority).toBeLessThan(2);
    expect(offer({ facing: true, boatDistance: 3 })!.priority).toBeGreaterThan(3);
  });
  it('aboard, leaving the skiff wins over anything on the shore', () => {
    const s = new InteractionSystem();
    s.register({ id: 'sleeper', position: { x: 0, y: 0, z: -0.5 }, radius: 3, prompt: 'Examine', priority: 8, onInteract: vi.fn() });
    s.register({ id: 'skiff', position: origin, radius: 1, ...offer({ aboard: true })!, onInteract: vi.fn() });
    s.update(origin, 0);
    expect(s.getFocused()?.id).toBe('skiff');
  });
});
