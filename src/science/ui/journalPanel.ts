import { REGIONS } from '@/shared/regions';
import { ageOfTech } from '../ages';
import { bearingText, describeClueFailure, EXAMINE_RADIUS } from '../clues';
import { suggestResearch } from '../guidance';
import { buildTechTree } from '../techtree';
import { treeState } from './techTreePanel';
import { bar, button, card, el, fmt, reason, section, type PanelEnv } from './kit';

const regionName = (id: string): string => REGIONS.find((r) => r.id === id)?.name ?? id;

/** The research journal: where you are, what to do next, the evidence you have gathered and the trials you have run. */
export function renderJournal(env: PanelEnv): void {
  const { api, hub } = env;
  const science = api.science;
  const completed = new Set(science.getCompletedTechs());
  const nodes = buildTechTree({
    techs: () => science.listTechs(), isResearched: (id) => science.isResearched(id), active: () => science.getActiveResearch(), canResearch: (id) => science.canResearch(id),
    recipeName: (id) => api.crafting.getRecipe(id)?.name ?? id, blueprintName: (id) => api.construction.getBlueprint(id)?.name ?? id, cropName: (id) => id,
    itemName: (id) => (api.items.has(id) ? api.items.get(id).name : id), itemCount: (id) => api.inventory.count(id),
  });
  const total = nodes.length;
  const focus = hub.getFocusAge();
  const ctx = { isResearched: (t: string) => science.isResearched(t) };
  const experiments = science.listExperiments();
  const trials = experiments.reduce((n, e) => n + science.getExperimentRuns(e.id), 0);

  const head = section(env, 'Research journal', `${completed.size}/${total} technologies · ${fmt(science.getKnowledge())} knowledge · ${hub.clues.collectedCount()}/${hub.clues.all().length} pieces of evidence · ${trials} experiment trials${focus ? ` · working toward the ${focus.name} age` : ' · every age complete'}`);
  const active = science.getActiveResearch();
  if (active) {
    const t = science.getTech(active.techId);
    const c = card(head, `Researching: ${t?.name ?? active.techId}`, `${fmt(active.remaining, 0)}s remaining.`, { tone: 'accent' });
    c.querySelector('div')?.appendChild(bar(t ? 1 - active.remaining / t.researchSeconds : 0, '#ffd24d'));
  }

  // ---- next steps
  const pointedAt = new Set<string>();
  for (const d of hub.clues.all()) if (d.points && hub.clues.isCollected(d.id)) pointedAt.add(d.points);
  const next = section(env, 'Next objectives', 'Chosen from your current age, your materials and the evidence you have gathered.');
  const suggestions = active ? [] : suggestResearch(nodes, focus?.id ?? null, pointedAt, 4);
  for (const s of suggestions) {
    const startable = s.status === 'available' && science.canResearch(s.techId).ok;
    const age = ageOfTech(s.techId);
    const c = card(next, s.name, `${s.why}.${s.missing ? ` ${s.missing}` : ''}`, { tone: startable ? 'accent' : 'dim', badge: age ? `Age ${age.index}` : undefined });
    const row = el('div', 'display:flex;gap:6px;margin-top:6px;flex-wrap:wrap');
    row.appendChild(button('Start research', () => { const r = science.startResearch(s.techId); env.notify(r.ok ? `Researching ${s.name}.` : reason(r.reason), r.ok); env.rerender(); }, !startable));
    row.appendChild(button('Show in tree', () => { if (age) treeState.age = age.id; treeState.selected = s.techId; env.go('techtree'); }));
    c.appendChild(row);
  }
  if (active) next.appendChild(el('p', 'opacity:.75;font-size:13px', 'Finish the research in progress to see new suggestions.'));
  else if (!suggestions.length) next.appendChild(el('p', 'opacity:.75;font-size:13px', 'Nothing ready right now. Open the tech tree to see what blocks each technology.'));
  const near = hub.clues.nearest(env.playerPosition(), ctx, 'available');
  if (near) card(next, 'Evidence you can understand', `${near.clue.glimpse} About ${Math.round(near.distance)} units ${bearingText(near.dx, near.dz)} in the ${regionName(near.clue.region)}.`, { tone: 'ok' });
  else {
    const gated = hub.clues.all().filter((d) => hub.clues.status(d.id, ctx) === 'locked_tech' && d.needsTech);
    const first = gated[0];
    if (first?.needsTech) card(next, 'Evidence waiting on research', `Something in the ${regionName(first.region)} cannot be read yet. Research ${science.getTech(first.needsTech)?.name ?? first.needsTech} to decipher it.`, { tone: 'warn' });
  }

  // ---- the dossier
  const dossier = section(env, 'The Stilling Dossier', 'Evidence about what turned humanity to stone. Each region you fully understand improves your research; the whole dossier improves it further.');
  dossier.appendChild(button('Examine evidence beside me', () => {
    const here = env.playerPosition();
    const target = hub.clues.all().find((d) => { const p = hub.clues.placement(d.id); return !hub.clues.isCollected(d.id) && !!p && Math.hypot(p.x - here.x, p.z - here.z) <= EXAMINE_RADIUS; });
    if (!target) { env.notify('No evidence within reach. Look for glowing markers near you.', false); return; }
    const r = hub.examineClue(target.id);
    env.notify(r.ok ? `${r.clue.title}: +${r.knowledge} knowledge` : describeClueFailure(r.reason), r.ok); env.rerender();
  }, false, 'margin-bottom:8px'));
  for (const r of REGIONS) {
    const prog = hub.clues.regionProgress(r.id);
    const box = card(dossier, `${prog.done === prog.total ? '✓ ' : ''}${r.name}`, `${prog.done}/${prog.total} pieces understood`, { tone: prog.done === prog.total ? 'ok' : 'dim' });
    box.querySelector('div')?.appendChild(bar(prog.total ? prog.done / prog.total : 0, prog.done === prog.total ? '#7bd88f' : '#ffa35a'));
    for (const d of hub.clues.all().filter((x) => x.region === r.id)) {
      const status = hub.clues.status(d.id, ctx);
      if (status === 'collected') { const k = card(dossier, `✓ ${d.title}`, `${d.text}${d.points ? ` This points toward ${science.getTech(d.points)?.name ?? d.points}.` : ''}`, { tone: 'ok', badge: `Day ${hub.clues.collectedDay(d.id) ?? 0}` }); k.style.marginLeft = '14px'; }
      else if (hub.clues.isNoticed(d.id)) {
        const why = status === 'locked_clue' ? 'You cannot make sense of it yet; other evidence comes first.' : status === 'locked_tech' ? `Research ${science.getTech(d.needsTech ?? '')?.name ?? d.needsTech} to decipher it.` : 'Go to the marker and examine it.';
        const k = card(dossier, d.glimpse, why, { tone: status === 'available' ? 'accent' : 'warn' }); k.style.marginLeft = '14px';
      }
    }
  }

  // ---- experiment records
  const records = section(env, 'Experiment records', 'Every trial you have run, and the attempts that could not be started.');
  const run = experiments.filter((e) => science.getExperimentRuns(e.id) > 0);
  for (const e of run) card(records, `${e.name} · ${science.getExperimentRuns(e.id)} trial${science.getExperimentRuns(e.id) === 1 ? '' : 's'}`, e.conclusion, { tone: 'ok' });
  const blocked = hub.log.list('experiment').filter((e) => e.title.endsWith(': not run')).slice(-4).reverse();
  for (const b of blocked) card(records, b.title, b.text, { tone: 'warn', badge: `Day ${b.day}` });
  if (!run.length && !blocked.length) records.appendChild(el('p', 'opacity:.75;font-size:13px', 'No trials yet. Run an experiment in the Lab tab at a research station.'));
}
