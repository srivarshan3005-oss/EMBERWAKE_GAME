import { describe, expect, it, vi } from 'vitest';
import { InteractionSystem } from '@/interaction/InteractionSystem';
import { toGameplayInteractable } from '@/interaction/InteractionModule';
import { statueInteractable } from '@/revival/statueInteractable';
import { skiffOffer } from '@/expansion/Phase6WorldModule';
import { structureActions } from '@/gameplay/structureActions';
import { BLUEPRINT_DEFS } from '@/gameplay/data/blueprints';
import type { Interactable } from '@/shared/contracts/interaction';

const origin = { x: 0, y: 0, z: 0 };
const ahead = (d: number) => ({ x: 0, y: 0, z: -d });
const blueprint = (id: string) => BLUEPRINT_DEFS.find((b) => b.id === id)!;

/** A structure as the game would offer it: real blueprint, real action list, real mapping to a prompt. */
const structure = (id: string, hpFraction: number) => (d: number, run: () => void): Interactable | null => {
  const bp = blueprint(id);
  const actions = structureActions(bp, { complete: true, hp: bp.maxHp * hpFraction }, null, true);
  return toGameplayInteractable({ id, kind: 'structure', label: bp.name, position: ahead(d), actions }, () => { run(); return { ok: true }; }, () => {});
};

const OBJECTS = {
  node: (d: number, run: () => void) => toGameplayInteractable({ id: 'node', kind: 'resource', label: 'Fallen Branches', position: ahead(d), actions: ['gather'] }, () => { run(); return { ok: true }; }, () => {}),
  sleeper: (d: number, run: () => void) => statueInteractable({ id: 'a', position: ahead(d), reviving: 0 }, 4, run, origin),
  campfire: structure('campfire', 1),
  damaged: structure('lean_to', 0.5),
  upgradeable: structure('storage_chest', 1),
  station: structure('workbench', 1),
} as const;
type Name = keyof typeof OBJECTS | 'skiff';

const PROMPT: Record<Name, string | null> = {
  node: 'Gather Fallen Branches', sleeper: 'Examine the petrified human', campfire: 'Refuel Campfire',
  damaged: 'Repair Lean-to Shelter', upgradeable: 'Upgrade Storage Chest', station: null, skiff: 'Board the skiff',
};
// The expected ranking, written out independently of the implementation. Same-rank entries go to the nearer one.
// Every sleeper in this table stands within 3 m, so it is "adjacent" and beats gathering.
const rank = (name: Name, aimed: boolean): number => (name === 'skiff' ? (aimed ? 5 : 1) : name === 'sleeper' ? 4 : name === 'node' ? 3 : 2);

const names: Name[] = [...(Object.keys(OBJECTS) as Name[]), 'skiff'];
const subsets = Array.from({ length: 2 ** names.length }, (_, mask) => names.filter((__, i) => mask & (1 << i)));

describe('E target and prompt for every combination of nearby objects', () => {
  it.each([['boat looked at', true, false], ['boat looked at, order reversed', true, true], ['boat not looked at', false, false], ['boat not looked at, order reversed', false, true]] as const)(
    '%s', (_, aimed, reversed) => {
      for (const set of subsets) {
        const ran = vi.fn<(n: Name) => void>();
        let prompt: string | undefined;
        const system = new InteractionSystem({ onFocusChanged: (f) => { prompt = f?.prompt; } });
        const order = reversed ? [...set].reverse() : set;
        let slot = 0;
        const distance = new Map<Name, number>();
        for (const name of order) {
          if (name === 'skiff') {
            const offer = skiffOffer({ aboard: false, boatDistance: 3, nearPort: false, unlocked: true, facing: aimed })!;
            system.register({ id: 'skiff', position: origin, radius: 1, ...offer, onInteract: () => ran('skiff') });
            continue;
          }
          const d = 1.3 + 0.2 * slot++;
          distance.set(name, d);
          const item = OBJECTS[name](d, () => ran(name));
          if (item) system.register(item);
        }
        system.update(origin, 0);
        system.interact();
        const expected = set.filter((n) => PROMPT[n] !== null)
          .sort((a, b) => rank(b, aimed) - rank(a, aimed) || distance.get(a)! - distance.get(b)!)[0];
        const label = `[${order.join(', ')}]`;
        expect(prompt, label).toBe(expected ? PROMPT[expected]! : undefined);
        expect(ran.mock.calls, label).toEqual(expected ? [[expected]] : []);
      }
    });

  it.each([[0.5, 'statue:a'], [2.9, 'statue:a'], [3.6, 'gameplay:node']])('sleeper %s m ahead with a node 0.8 m ahead: E acts on %s', (d, expected) => {
    const s = new InteractionSystem();
    s.register(OBJECTS.node(0.8, vi.fn())!);
    s.register(OBJECTS.sleeper(d, vi.fn())!);
    s.update(origin, 0);
    expect(s.getFocused()?.id).toBe(expected);
  });
  it('an adjacent sleeper beats a node whichever way you face it, as long as it is not behind you', () => {
    const s = new InteractionSystem();
    s.register(OBJECTS.node(0.3, vi.fn())!);
    s.register(statueInteractable({ id: 'a', position: { x: 2.9, y: 0, z: 0 }, reviving: 0 }, 4, vi.fn(), origin));
    s.update(origin, 0);
    expect(s.getFocused()?.id).toBe('statue:a');
  });
  it('an unfinished construction site outranks a node and an adjacent sleeper', () => {
    const s = new InteractionSystem();
    const bp = blueprint('lean_to');
    const actions = structureActions(bp, { complete: false, hp: bp.maxHp }, null, false);
    s.register(OBJECTS.node(0.5, vi.fn())!);
    s.register(OBJECTS.sleeper(1, vi.fn())!);
    s.register(toGameplayInteractable({ id: 'site', kind: 'structure', label: bp.name, position: ahead(2), actions }, () => ({ ok: true }), () => {})!);
    s.update(origin, 0);
    expect(s.getFocused()?.prompt).toBe('Build Lean-to Shelter');
  });
  it('there is no door to interact with, and a crafting station offers nothing on E', () => {
    expect(BLUEPRINT_DEFS.some((b) => /door/i.test(b.id))).toBe(false);
    expect(OBJECTS.station(1.5, vi.fn())).toBeNull();
  });
  it('an unpayable repair still lets you feed a damaged fire', () => {
    const bp = blueprint('campfire');
    expect(structureActions(bp, { complete: true, hp: 1 }, null, false)).toContain('refuel');
    expect(structureActions(bp, { complete: true, hp: 1 }, null, true)).not.toContain('refuel');
  });
});
