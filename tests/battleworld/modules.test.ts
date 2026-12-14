import { describe, expect, it } from 'vitest';
import { createModules } from '@/modules';

describe('module graph', () => {
  it('registers the battle world modules with known dependencies and no cycles', () => {
    const mods = createModules();
    const byId = new Map(mods.map((m) => [m.id, m]));
    expect(byId.size).toBe(mods.length);
    for (const id of ['battleworld', 'battlemap', 'battle-environment']) expect(byId.has(id), id).toBe(true);
    const state = new Map<string, 1 | 2>();
    const visit = (id: string, path: string[]): void => {
      if (state.get(id) === 2) return;
      expect(state.get(id), `cycle: ${[...path, id].join(' -> ')}`).toBeUndefined();
      state.set(id, 1);
      for (const dep of byId.get(id)?.dependsOn ?? []) {
        expect(byId.has(dep), `${id} depends on unknown module ${dep}`).toBe(true);
        visit(dep, [...path, id]);
      }
      state.set(id, 2);
    };
    for (const m of mods) visit(m.id, []);
  });
});
