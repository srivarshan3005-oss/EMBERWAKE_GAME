import type { TechDef } from '@/gameplay/data/tech';
import { ageOfTech } from './ages';

/** Whole-tree structural audit. Returns human-readable problems; an empty list means the tree is sound. */
export function auditTechTree(techs: readonly TechDef[]): string[] {
  const problems: string[] = [];
  const byId = new Map<string, TechDef>();
  for (const t of techs) { if (byId.has(t.id)) problems.push(`duplicate tech id ${t.id}`); byId.set(t.id, t); }
  for (const t of techs) {
    for (const p of t.prereqs) {
      if (!byId.has(p)) problems.push(`${t.id}: missing prerequisite ${p}`);
      if (p === t.id) problems.push(`${t.id}: requires itself`);
    }
    if (!ageOfTech(t.id)) problems.push(`${t.id}: not assigned to an age`);
  }
  const state = new Map<string, 1 | 2>();
  const visit = (id: string, path: string[]): void => {
    const s = state.get(id);
    if (s === 2) return;
    if (s === 1) { problems.push(`dependency cycle: ${[...path.slice(path.indexOf(id)), id].join(' -> ')}`); return; }
    state.set(id, 1);
    for (const p of byId.get(id)?.prereqs ?? []) if (byId.has(p)) visit(p, [...path, id]);
    state.set(id, 2);
  };
  for (const t of techs) visit(t.id, []);
  return problems;
}

export { completedWithoutPrereqs } from '@/gameplay/science/prereqAudit';
