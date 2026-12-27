import { it } from 'vitest';
import { TECH_DEFS } from '@/gameplay/data/tech';
import { EXPERIMENT_DEFS } from '@/gameplay/data/experiments';
it('chain', () => {
  const by = new Map(TECH_DEFS.map((t) => [t.id, t])); const need: string[] = [];
  const add = (id: string) => { const t = by.get(id)!; t.prereqs.forEach(add); if (!need.includes(id)) need.push(id); };
  add('revival_fluid');
  const ts = need.map((i) => by.get(i)!);
  console.log(ts.map((t) => `${t.id} ${t.knowledgeCost}k ${t.researchSeconds}s`).join(', '));
  console.log('total', ts.reduce((a, t) => a + t.knowledgeCost, 0), ts.reduce((a, t) => a + t.researchSeconds, 0));
  console.log(EXPERIMENT_DEFS.filter((e) => ['survival', 'community'].includes(e.era)).map((e) => `${e.id} ${e.era} ${e.knowledge}k tech=${e.requiredTech ?? '-'} st=${e.station}`).join('; '));
});
