import type { TechDef } from '@/gameplay/data/tech';
import { AGE_DEFS, ageOfTech, type AgeDef } from './ages';
import { TECH_EFFECTS, describeEffects } from './effects';

export type NodeStatus = 'researched' | 'researching' | 'available' | 'needs_resources' | 'locked_prereq' | 'locked_era';

export interface TreeNode {
  id: string;
  name: string;
  description: string;
  ageId: string;
  era: string;
  status: NodeStatus;
  prereqs: { id: string; name: string; done: boolean; ageId: string }[];
  dependents: { id: string; name: string }[];
  unlocks: { kind: 'recipe' | 'structure' | 'crop' | 'effect'; id: string; name: string }[];
  effects: string;
  knowledgeCost: number;
  itemCost: { itemId: string; name: string; count: number; have: number }[];
  station?: string;
  seconds: number;
  /** 0..1 while this tech is being researched. */
  progress: number;
  /** Horizontal rank inside its age (0 = no in-age prerequisite). */
  column: number;
  milestone: boolean;
}

export interface TreeSource {
  techs(): readonly TechDef[];
  isResearched(id: string): boolean;
  active(): { techId: string; remaining: number } | null;
  canResearch(id: string): { ok: true } | { ok: false; reason: string };
  recipeName(id: string): string;
  blueprintName(id: string): string;
  cropName(id: string): string;
  itemName(id: string): string;
  itemCount(id: string): number;
}

export function buildTechTree(src: TreeSource): TreeNode[] {
  const techs = src.techs();
  const byId = new Map(techs.map((t) => [t.id, t]));
  const dependents = new Map<string, string[]>();
  for (const t of techs) for (const p of t.prereqs) dependents.set(p, [...(dependents.get(p) ?? []), t.id]);
  const column = new Map<string, number>();
  const colOf = (id: string): number => {
    const known = column.get(id);
    if (known !== undefined) return known;
    const t = byId.get(id) as TechDef;
    const age = ageOfTech(id)?.id;
    const inAge = t.prereqs.filter((p) => ageOfTech(p)?.id === age);
    const c = inAge.length ? 1 + Math.max(...inAge.map(colOf)) : 0;
    column.set(id, c);
    return c;
  };
  const active = src.active();
  return techs.map((t): TreeNode => {
    const done = src.isResearched(t.id);
    let status: NodeStatus;
    if (done) status = 'researched';
    else if (active?.techId === t.id) status = 'researching';
    else {
      const c = src.canResearch(t.id);
      if (c.ok) status = 'available';
      else if (c.reason === 'era_locked') status = 'locked_era';
      else if (c.reason === 'missing_prereqs') status = 'locked_prereq';
      else status = 'needs_resources';
    }
    const unlocks: TreeNode['unlocks'] = [
      ...(t.unlocks.recipes ?? []).map((id) => ({ kind: 'recipe' as const, id, name: src.recipeName(id) })),
      ...(t.unlocks.blueprints ?? []).map((id) => ({ kind: 'structure' as const, id, name: src.blueprintName(id) })),
      ...(t.unlocks.crops ?? []).map((id) => ({ kind: 'crop' as const, id, name: src.cropName(id) })),
    ];
    const fx = TECH_EFFECTS[t.id];
    if (fx) unlocks.push({ kind: 'effect', id: `${t.id}:fx`, name: describeEffects(fx) });
    return {
      id: t.id, name: t.name, description: t.description, ageId: ageOfTech(t.id)?.id ?? 'stone_age', era: t.era, status,
      prereqs: t.prereqs.map((p) => ({ id: p, name: byId.get(p)?.name ?? p, done: src.isResearched(p), ageId: ageOfTech(p)?.id ?? '' })),
      dependents: (dependents.get(t.id) ?? []).map((id) => ({ id, name: byId.get(id)?.name ?? id })),
      unlocks, effects: fx ? describeEffects(fx) : '', knowledgeCost: t.knowledgeCost,
      itemCost: (t.itemCost ?? []).map((s) => ({ itemId: s.itemId, name: src.itemName(s.itemId), count: s.count, have: src.itemCount(s.itemId) })),
      ...(t.requiresStation ? { station: t.requiresStation } : {}), seconds: t.researchSeconds,
      progress: active?.techId === t.id ? Math.max(0, Math.min(1, 1 - active.remaining / t.researchSeconds)) : done ? 1 : 0,
      column: colOf(t.id), milestone: t.milestone === true,
    };
  });
}

export function nodesOfAge(nodes: readonly TreeNode[], age: AgeDef): TreeNode[] {
  return nodes.filter((n) => n.ageId === age.id).sort((a, b) => a.column - b.column || a.name.localeCompare(b.name));
}

export function treeSummary(nodes: readonly TreeNode[]): { total: number; researched: number; available: number; perAge: { age: AgeDef; done: number; total: number }[] } {
  return {
    total: nodes.length, researched: nodes.filter((n) => n.status === 'researched').length, available: nodes.filter((n) => n.status === 'available').length,
    perAge: AGE_DEFS.map((age) => { const own = nodes.filter((n) => n.ageId === age.id); return { age, done: own.filter((n) => n.status === 'researched').length, total: own.length }; }),
  };
}
