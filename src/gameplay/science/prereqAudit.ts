import type { TechDef } from '../data/tech';

/**
 * Completed technologies whose prerequisites are not completed. A normal save never has these, but a save from an older release may
 * (prerequisites were added later). They are reported, never removed: the player keeps everything they earned.
 */
export function completedWithoutPrereqs(completed: ReadonlySet<string>, techs: readonly TechDef[]): Array<{ techId: string; missing: string[] }> {
  const out: Array<{ techId: string; missing: string[] }> = [];
  for (const t of techs) {
    if (!completed.has(t.id)) continue;
    const missing = t.prereqs.filter((p) => !completed.has(p));
    if (missing.length) out.push({ techId: t.id, missing });
  }
  return out;
}
