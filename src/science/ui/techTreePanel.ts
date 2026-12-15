import { AGE_DEFS, ageProgress, ageOfTech } from '../ages';
import { buildTechTree, nodesOfAge, treeSummary, type NodeStatus, type TreeNode } from '../techtree';
import { REFINEMENT_DEFS } from '../effects';
import { bar, button, card, el, fmt, itemList, reason, section, type PanelEnv } from './kit';

const STATUS_STYLE: Record<NodeStatus, { color: string; label: string }> = {
  researched: { color: '#7bd88f', label: 'Researched' },
  researching: { color: '#ffd24d', label: 'Researching' },
  available: { color: '#ffa35a', label: 'Available' },
  needs_resources: { color: '#e6a0ff', label: 'Needs materials' },
  locked_prereq: { color: '#6b777e', label: 'Locked: prerequisites' },
  locked_era: { color: '#4b5a63', label: 'Locked: era' },
};

/** Persists across re-renders so the tree keeps its selection. */
export const treeState: { age: string | null; selected: string | null; filter: 'all' | 'available' | 'researched' } = { age: null, selected: null, filter: 'all' };

/** Plain-language explanation of why a technology cannot be started yet. */
export function blockMessage(env: PanelEnv, techId: string): string {
  const { api } = env;
  const t = api.science.getTech(techId);
  const check = api.science.canResearch(techId);
  if (!t || check.ok) return '';
  switch (check.reason) {
    case 'already_researched': return 'Already researched.';
    case 'already_researching': return 'Another technology is being researched. Finish or cancel it first.';
    case 'era_locked': return `Your settlement has not reached the ${t.era} era yet. Complete the era milestone technologies first.`;
    case 'missing_prereqs': return `Research first: ${t.prereqs.filter((p) => !api.science.isResearched(p)).map((p) => api.science.getTech(p)?.name ?? p).join(', ')}.`;
    case 'missing_station': return `Needs a working ${(t.requiresStation ?? '').replace(/_/g, ' ')} (built, fuelled and powered where required).`;
    case 'insufficient_knowledge': return `Needs ${t.knowledgeCost} knowledge; you have ${fmt(api.science.getKnowledge())}. Run experiments, study materials, file samples at the archive or explore to earn more.`;
    case 'missing_items': return `Missing materials: ${(t.itemCost ?? []).filter((c) => api.inventory.count(c.itemId) < c.count).map((c) => `${api.items.get(c.itemId).name} ×${c.count - api.inventory.count(c.itemId)}`).join(', ')}.`;
    default: return reason(check.reason);
  }
}

export function renderTechTree(env: PanelEnv): void {
  const { api, hub } = env;
  const science = api.science;
  const nodes = buildTechTree({
    techs: () => science.listTechs(), isResearched: (id) => science.isResearched(id), active: () => science.getActiveResearch(),
    canResearch: (id) => science.canResearch(id),
    recipeName: (id) => api.crafting.getRecipe(id)?.name ?? id,
    blueprintName: (id) => api.construction.getBlueprint(id)?.name ?? id,
    cropName: (id) => id,
    itemName: (id) => (api.items.has(id) ? api.items.get(id).name : id),
    itemCount: (id) => api.inventory.count(id),
  });
  const summary = treeSummary(nodes);
  const done = new Set(science.getCompletedTechs());
  const progress = ageProgress(done);
  const focus = hub.getFocusAge();
  if (!treeState.age) treeState.age = (focus ?? AGE_DEFS[AGE_DEFS.length - 1])?.id ?? 'stone_age';
  const age = AGE_DEFS.find((a) => a.id === treeState.age) ?? AGE_DEFS[0];
  if (!age) return;

  const head = section(env, 'Technology Tree', `${summary.researched}/${summary.total} technologies researched · ${fmt(science.getKnowledge())} knowledge · ${progress.filter((p) => p.complete).length}/15 ages complete${focus ? ` · focus: ${focus.name}` : ' · every age complete'}`);
  const active = science.getActiveResearch();
  if (active) {
    const t = science.getTech(active.techId);
    const c = card(head, `Researching: ${t?.name ?? active.techId}`, `${fmt(active.remaining, 0)}s remaining at ×${fmt(science.researchSpeedMultiplier, 2)} research speed.`, { tone: 'accent', action: { label: 'Cancel', run: () => { science.cancelResearch(); env.rerender(); } } });
    c.querySelector('div')?.appendChild(bar(t ? 1 - active.remaining / t.researchSeconds : 0, '#ffd24d'));
  }

  // Age navigation
  const nav = el('div', 'display:flex;gap:6px;flex-wrap:wrap;margin:8px 0 12px');
  for (const p of progress) {
    const selected = p.age.id === age.id;
    const tint = p.complete ? '#7bd88f' : focus?.id === p.age.id ? '#ffa35a' : '#ffffff55';
    const b = button(`${p.age.index}. ${p.age.name} ${p.techsDone}/${p.techsTotal}${p.complete ? ' ✓' : ''}`, () => { treeState.age = p.age.id; treeState.selected = null; env.rerender(); });
    b.style.cssText += `;border-color:${tint};${selected ? 'background:rgba(255,163,90,.35);' : ''}font-size:11px;padding:5px 9px`;
    nav.appendChild(b);
  }
  head.appendChild(nav);

  // Filters
  const filters = el('div', 'display:flex;gap:6px;margin-bottom:10px');
  for (const f of ['all', 'available', 'researched'] as const) {
    const b = button(f[0]?.toUpperCase() + f.slice(1), () => { treeState.filter = f; env.rerender(); });
    if (treeState.filter === f) b.style.background = 'rgba(255,163,90,.35)';
    filters.appendChild(b);
  }
  head.appendChild(filters);

  // Age panel
  const prog = progress.find((p) => p.age.id === age.id);
  const ageBox = section(env, `${age.index}. ${age.name}`, `${age.summary} Complete the core techs (${age.core.map((id) => nodes.find((n) => n.id === id)?.name ?? id).join(', ')}) to earn ${age.reward.knowledge} knowledge and: ${age.reward.perk}.`);
  ageBox.appendChild(bar((prog?.coreDone ?? 0) / Math.max(1, prog?.coreTotal ?? 1), '#7bd88f', `${prog?.coreDone}/${prog?.coreTotal} core techs`));
  const own = nodesOfAge(nodes, age).filter((n) => treeState.filter === 'all' || (treeState.filter === 'available' ? n.status === 'available' || n.status === 'needs_resources' || n.status === 'researching' : n.status === 'researched'));

  const graph = el('div', 'position:relative;display:flex;gap:34px;overflow-x:auto;padding:14px 4px 16px;margin-top:10px;align-items:flex-start');
  const svgNS = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(svgNS, 'svg');
  svg.setAttribute('style', 'position:absolute;inset:0;width:100%;height:100%;pointer-events:none;overflow:visible');
  graph.appendChild(svg);
  const cols = new Map<number, TreeNode[]>();
  for (const n of own) cols.set(n.column, [...(cols.get(n.column) ?? []), n]);
  const els = new Map<string, HTMLElement>();
  for (const [col, list] of [...cols.entries()].sort((a, b) => a[0] - b[0])) {
    const colEl = el('div', 'display:flex;flex-direction:column;gap:10px;min-width:180px;z-index:1');
    colEl.dataset.col = String(col);
    for (const n of list) {
      const st = STATUS_STYLE[n.status];
      const node = el('button', `pointer-events:auto;text-align:left;cursor:pointer;padding:9px 10px;border-radius:10px;border:2px solid ${treeState.selected === n.id ? '#fff' : st.color};background:${n.status === 'researched' ? '#18382333' : '#0e1519'};color:#f5eee4;font:inherit;font-size:12px`);
      node.type = 'button';
      node.appendChild(el('strong', 'display:block;font-size:13px', `${n.status === 'researched' ? '✓ ' : n.milestone ? '★ ' : ''}${n.name}`));
      node.appendChild(el('span', `color:${st.color};font-size:11px`, `${st.label} · ${n.knowledgeCost} knowledge`));
      if (n.status === 'researching') node.appendChild(bar(n.progress, '#ffd24d'));
      const outside = n.prereqs.filter((p) => p.ageId !== age.id);
      if (outside.length) node.appendChild(el('div', 'font-size:10px;opacity:.65;margin-top:3px', `needs ${outside.map((p) => `${p.done ? '✓' : '·'} ${p.name}`).join(', ')}`));
      node.addEventListener('click', () => { treeState.selected = n.id; env.rerender(); });
      els.set(n.id, node);
      colEl.appendChild(node);
    }
    graph.appendChild(colEl);
  }
  ageBox.appendChild(graph);
  if (!own.length) ageBox.appendChild(el('p', 'opacity:.7;font-size:13px', 'No technologies match this filter.'));

  // Draw prerequisite connectors once layout exists.
  requestAnimationFrame(() => {
    const origin = graph.getBoundingClientRect();
    svg.setAttribute('width', String(graph.scrollWidth)); svg.setAttribute('height', String(graph.scrollHeight));
    for (const n of own) for (const p of n.prereqs) {
      const from = els.get(p.id), to = els.get(n.id);
      if (!from || !to) continue;
      const a = from.getBoundingClientRect(), b = to.getBoundingClientRect();
      const x1 = a.right - origin.left + graph.scrollLeft, y1 = a.top + a.height / 2 - origin.top;
      const x2 = b.left - origin.left + graph.scrollLeft, y2 = b.top + b.height / 2 - origin.top;
      const path = document.createElementNS(svgNS, 'path');
      path.setAttribute('d', `M${x1},${y1} C${x1 + 18},${y1} ${x2 - 18},${y2} ${x2},${y2}`);
      path.setAttribute('fill', 'none'); path.setAttribute('stroke', p.done ? '#7bd88f' : '#6b777e'); path.setAttribute('stroke-width', '2');
      svg.appendChild(path);
    }
  });

  // Detail panel
  const sel = nodes.find((n) => n.id === treeState.selected);
  if (sel) renderDetail(env, sel, nodes);
  else section(env, 'Technology details', 'Select a technology to see its prerequisites, unlocks, effects and costs.');
}

function renderDetail(env: PanelEnv, n: TreeNode, nodes: readonly TreeNode[]): void {
  const { api, hub } = env;
  const st = STATUS_STYLE[n.status];
  const box = section(env, n.name, n.description);
  const age = ageOfTech(n.id);
  const lines: string[] = [
    `Age: ${age ? `${age.index}. ${age.name}` : '—'} · Era gate: ${n.era} · Status: ${st.label}`,
    `Cost: ${n.knowledgeCost} knowledge · ${n.seconds}s${n.station ? ` · needs a ${n.station.replace(/_/g, ' ')}` : ''}`,
  ];
  if (n.itemCost.length) lines.push(`Materials: ${n.itemCost.map((i) => `${i.name} ${Math.min(i.have, i.count)}/${i.count}`).join(', ')}`);
  if (n.effects) lines.push(`Effects: ${n.effects}`);
  card(box, 'Overview', lines.join('\n'), n.status === 'researched' ? { badge: 'Done', tone: 'ok' } : { badge: st.label, tone: n.status === 'available' ? 'accent' : 'dim', action: { label: n.status === 'researching' ? 'In progress' : 'Start research', disabled: n.status !== 'available', run: () => { const r = api.science.startResearch(n.id); env.notify(r.ok ? `${n.name} research started.` : blockMessage(env, n.id), r.ok); env.rerender(); } } });
  (box.lastElementChild?.querySelector('small') as HTMLElement | null)?.style.setProperty('white-space', 'pre-line');
  if (n.status !== 'researched' && n.status !== 'researching') { const why = blockMessage(env, n.id); if (why) box.appendChild(el('p', 'margin:6px 0;font-size:12px;color:#ffb35c', why)); }

  const link = (id: string): void => { const t = nodes.find((x) => x.id === id); if (!t) return; treeState.age = t.ageId; treeState.selected = id; env.rerender(); };
  const rel = el('div', 'display:flex;flex-wrap:wrap;gap:6px;margin:6px 0');
  rel.appendChild(el('span', 'opacity:.7;font-size:12px;align-self:center', 'Requires:'));
  if (!n.prereqs.length) rel.appendChild(el('span', 'font-size:12px;opacity:.7', 'nothing'));
  for (const p of n.prereqs) rel.appendChild(button(`${p.done ? '✓ ' : ''}${p.name}`, () => link(p.id), false, `font-size:11px;padding:4px 8px;${p.done ? 'border-color:#7bd88f' : ''}`));
  rel.appendChild(el('span', 'opacity:.7;font-size:12px;align-self:center;margin-left:10px', 'Leads to:'));
  if (!n.dependents.length) rel.appendChild(el('span', 'font-size:12px;opacity:.7', 'nothing yet'));
  for (const d of n.dependents) rel.appendChild(button(d.name, () => link(d.id), false, 'font-size:11px;padding:4px 8px'));
  box.appendChild(rel);

  const un = n.unlocks.filter((u) => u.kind !== 'effect');
  if (un.length) {
    const inventions = hub.inventions.filter((i) => i.tech === n.id);
    for (const u of un) {
      const inv = inventions.find((i) => i.sourceId === u.id);
      const status = inv ? hub.inventionStatus(inv) : null;
      card(box, `${u.kind === 'structure' ? 'Structure' : u.kind === 'recipe' ? 'Recipe' : 'Crop'}: ${u.name}`, inv ? `${inv.gameplayFunction}${inv.materials.length ? ` Materials: ${itemList(env, inv.materials)}.` : ''}` : 'Planted in fields once researched.', { badge: status ?? undefined, tone: status === 'proven' ? 'ok' : status === 'locked' ? 'dim' : 'accent' });
    }
  }
  const refs = REFINEMENT_DEFS.filter((r) => r.tech === n.id);
  for (const r of refs) card(box, `Refinement: ${r.name}`, `${r.description} Upgrade it in the Lab tab (${hub.refinementLevel(r.id)}/${r.levels.length}).`, { tone: 'accent', action: { label: 'Open Lab', run: () => env.go('lab') } });
}
