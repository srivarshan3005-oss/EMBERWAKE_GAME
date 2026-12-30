import { AGE_BY_ID } from './ages';
import type { TreeNode } from './techtree';

export interface ResearchSuggestion {
  techId: string;
  name: string;
  status: TreeNode['status'];
  /** Why this is worth doing now. */
  why: string;
  /** What is still missing, in plain words (empty when the research can start). */
  missing: string;
  score: number;
}

/**
 * Picks the next few technologies worth researching. Pure: depends only on the tree snapshot, the focus age and the
 * technologies that collected evidence points toward.
 */
export function suggestResearch(nodes: readonly TreeNode[], focusAgeId: string | null, pointedAt: ReadonlySet<string>, limit = 4): ResearchSuggestion[] {
  const core = new Set(focusAgeId ? AGE_BY_ID.get(focusAgeId)?.core ?? [] : []);
  const out: ResearchSuggestion[] = [];
  for (const n of nodes) {
    if (n.status === 'researched' || n.status === 'researching' || n.status === 'locked_prereq') continue;
    let score = n.status === 'available' ? 100 : n.status === 'needs_resources' ? 70 : 20;
    const reasons: string[] = [];
    if (core.has(n.id)) { score += 30; reasons.push('a core technology of your current age'); }
    if (pointedAt.has(n.id)) { score += 25; reasons.push('your evidence points toward it'); }
    if (n.milestone) { score += 10; reasons.push('an era milestone'); }
    if (n.unlocks.length) reasons.push(`unlocks ${n.unlocks.slice(0, 3).map((u) => u.name).join(', ')}`);
    score -= Math.min(15, n.knowledgeCost / 40);
    const lacking = n.itemCost.filter((i) => i.have < i.count).map((i) => `${i.name} ×${i.count - i.have}`);
    const missing = n.status === 'locked_era' ? 'Complete the milestone technologies of the previous era first.' : lacking.length ? `Needs ${lacking.join(', ')}.` : '';
    out.push({ techId: n.id, name: n.name, status: n.status, why: reasons.length ? reasons[0]!.charAt(0).toUpperCase() + reasons.join('; ').slice(1) : 'A step toward the next age.', missing, score });
  }
  return out.sort((a, b) => b.score - a.score || a.name.localeCompare(b.name)).slice(0, limit);
}
