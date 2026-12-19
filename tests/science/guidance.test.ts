import { describe, expect, it } from 'vitest';
import { AGE_DEFS } from '../../src/science/ages';
import { suggestResearch } from '../../src/science/guidance';
import type { TreeNode } from '../../src/science/techtree';

const node = (id: string, over: Partial<TreeNode> = {}): TreeNode => ({
  id, name: id.replace(/_/g, ' '), description: '', ageId: 'a', era: 'e', status: 'available', prereqs: [], dependents: [], unlocks: [], effects: '', knowledgeCost: 40,
  itemCost: [], seconds: 10, progress: 0, column: 0, milestone: false, ...over,
});

describe('research suggestions', () => {
  it('prefers startable research over blocked research and never suggests finished, running or prerequisite-blocked techs', () => {
    const out = suggestResearch([
      node('done', { status: 'researched' }), node('busy', { status: 'researching' }), node('deep', { status: 'locked_prereq' }),
      node('ready', { status: 'available' }), node('needs', { status: 'needs_resources', itemCost: [{ itemId: 'clay', name: 'Clay', count: 5, have: 2 }] }), node('era', { status: 'locked_era' }),
    ], null, new Set());
    expect(out.map((s) => s.techId)).toEqual(['ready', 'needs', 'era']);
    expect(out[1]!.missing).toBe('Needs Clay ×3.'); expect(out[2]!.missing).toContain('previous era'); expect(out[0]!.missing).toBe('');
  });
  it('boosts the current age\'s core techs and techs that collected evidence points toward', () => {
    const core = AGE_DEFS[0]!.core[0]!;
    const out = suggestResearch([node('plain'), node(core), node('hinted')], AGE_DEFS[0]!.id, new Set(['hinted']));
    expect(out[0]!.techId).toBe(core); expect(out[1]!.techId).toBe('hinted');
    expect(out[0]!.why).toContain('core technology'); expect(out[1]!.why).toContain('evidence');
  });
  it('explains what a technology unlocks and respects the limit, with a stable order for ties', () => {
    const many = Array.from({ length: 9 }, (_, i) => node(`t${i}`, { unlocks: [{ kind: 'recipe', id: 'r', name: `Recipe ${i}` }] }));
    const a = suggestResearch(many, null, new Set(), 3), b = suggestResearch([...many].reverse(), null, new Set(), 3);
    expect(a).toHaveLength(3); expect(a.map((s) => s.techId)).toEqual(b.map((s) => s.techId));
    expect(a[0]!.why).toContain('Unlocks Recipe');
  });
  it('returns nothing when everything is finished', () => { expect(suggestResearch([node('x', { status: 'researched' })], null, new Set())).toEqual([]); });
});
