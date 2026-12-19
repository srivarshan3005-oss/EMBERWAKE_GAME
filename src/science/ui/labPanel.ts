import { AGE_DEFS, ageOfTech } from '../ages';
import { COMPOUND_DEFS, OBJECTIVE_DEFS } from '../lab';
import { REFINEMENT_DEFS, describeEffects } from '../effects';
import type { InventionDef } from '../inventions';
import { renderJournal } from './journalPanel';
import { bar, button, card, el, fmt, itemList, pretty, reason, section, type PanelEnv } from './kit';

export const labState = { picks: new Set<string>(), compoundMessage: '', inventionAge: 0, noteDraft: '', noteFilter: 'all', objectiveAge: 0 };

function packItems(env: PanelEnv): { id: string; name: string; count: number }[] {
  const seen = new Map<string, number>();
  for (const s of env.api.inventory.getSlots()) if (s) seen.set(s.itemId, (seen.get(s.itemId) ?? 0) + s.count);
  return [...seen.entries()].map(([id, count]) => ({ id, name: env.api.items.get(id).name, count })).sort((a, b) => a.name.localeCompare(b.name));
}

export function renderLab(env: PanelEnv): void {
  const { api, hub } = env;
  const eff = hub.getEffects();
  const head = section(env, 'Laboratory', `${fmt(api.science.getKnowledge())} knowledge. Your research culture: research ×${fmt(1 + eff.researchSpeed, 2)}, knowledge ×${fmt(1 + eff.knowledgeGain, 2)}, crafting ×${fmt(1 + eff.craftSpeed, 2)}, machines ×${fmt(1 + eff.productionSpeed, 2)}, fuel use ×${fmt(1 / (1 + eff.fuelEfficiency), 2)}, healing ×${fmt(1 + eff.healing, 2)}, travel ×${fmt(1 + eff.travelSpeed, 2)}.`);
  card(head, 'Technology Tree', 'Browse all 15 ages, prerequisites and unlocks.', { action: { label: 'Open tree', run: () => env.go('techtree') } });

  // Usable knowledge items
  const manual = api.inventory.count('printed_manual'), chart = api.inventory.count('survey_chart');
  if (manual || chart) {
    const use = section(env, 'Field items');
    if (manual) card(use, `Printed Field Manual × ${manual}`, 'Read a manual to gain knowledge.', { action: { label: 'Read', run: () => { const r = hub.useItem('printed_manual'); env.notify(r.ok ? r.message : reason(r.reason), r.ok); env.rerender(); } } });
    if (chart) card(use, `Survey Chart × ${chart}`, 'Unfold the chart to mark the nearest unlocated sleeper.', { action: { label: 'Use chart', run: () => { const r = hub.useItem('survey_chart'); env.notify(r.ok ? r.message : reason(r.reason), r.ok); env.rerender(); } } });
  }

  // Objectives and challenges
  const obj = section(env, 'Research objectives & challenges', 'Complete goals for knowledge and materials. Challenges are timed: finish within the deadline or they reset.');
  const ageFilter = el('div', 'display:flex;gap:5px;flex-wrap:wrap;margin-bottom:8px');
  for (const a of [{ index: 0, name: 'Active' }, ...AGE_DEFS]) {
    const b = button(a.index === 0 ? 'Active' : String(a.index), () => { labState.objectiveAge = a.index; env.rerender(); }, false, `font-size:11px;padding:4px 8px;${labState.objectiveAge === a.index ? 'background:rgba(255,163,90,.35)' : ''}`);
    b.title = a.name; ageFilter.appendChild(b);
  }
  obj.appendChild(ageFilter);
  const rows = hub.objectives.list().filter((o) => o.visible || labState.objectiveAge === o.def.ageIndex);
  let shown = 0;
  for (const { def, state, visible } of rows) {
    if (labState.objectiveAge === 0 ? (state.done || !visible) : def.ageIndex !== labState.objectiveAge) continue;
    shown++;
    const reward = `${def.reward.knowledge} knowledge${def.reward.items?.length ? `, ${itemList(env, def.reward.items).replace(/ \d+\/(\d+)/g, ' ×$1')}` : ''}`;
    const c = card(obj, `${state.done ? '✓ ' : ''}${def.text}`, `Age ${def.ageIndex} · reward ${reward}${def.withinDays ? ` · challenge: ${def.withinDays} days${state.fails ? ` (reset ${state.fails}×)` : ''}` : ''}${visible ? '' : ' · locked'}`, { tone: state.done ? 'ok' : def.withinDays ? 'warn' : 'dim', badge: def.withinDays ? 'Challenge' : undefined });
    c.querySelector('div')?.appendChild(bar(state.progress / def.target, state.done ? '#7bd88f' : '#ffa35a', `${fmt(state.progress, 0)}/${def.target}`));
  }
  if (!shown) obj.appendChild(el('p', 'opacity:.7;font-size:13px', labState.objectiveAge === 0 ? 'No active objectives. Research and build to uncover more.' : 'No objectives in this age.'));
  obj.appendChild(el('small', 'opacity:.6', `${hub.objectives.completedCount()}/${OBJECTIVE_DEFS.length} objectives completed`));

  // Experiments
  const exp = section(env, 'Experiments', 'Controlled trials at a research station: first runs earn full knowledge, repeats earn less.');
  for (const e of api.science.listExperiments()) {
    const locked = Boolean(e.requiredTech && !api.science.isResearched(e.requiredTech));
    if (locked) continue;
    const runs = api.science.getExperimentRuns(e.id);
    card(exp, `${e.name} · ${runs} trial${runs === 1 ? '' : 's'}`, `${e.description} Needs: ${pretty(e.station)} · ${itemList(env, e.inputs)}. Result: ${e.conclusion}`, { action: { label: 'Run', run: () => { const r = api.science.runExperiment(e.id); if (!r.ok) hub.noteBlockedExperiment(e.id, e.name, reason(r.reason)); env.notify(r.ok ? `${e.name}: +${fmt(r.knowledge)} knowledge${r.firstTime ? ' · new discovery' : ''}` : `Blocked: ${reason(r.reason)}`, r.ok); env.rerender(); } } });
  }

  // Material study
  const study = section(env, 'Study materials', 'Examine what you carry. The first study of each material earns knowledge and a field note.');
  const items = packItems(env);
  if (!items.length) study.appendChild(el('p', 'opacity:.7;font-size:13px', 'Your pack is empty.'));
  for (const it of items) {
    const done = hub.studiedItems().has(it.id);
    card(study, `${it.name} × ${it.count}`, done ? 'Studied.' : 'Not studied yet.', { tone: done ? 'ok' : 'dim', action: { label: done ? 'Studied' : 'Study', disabled: done, run: () => { const r = hub.studyMaterial(it.id); env.notify(r.ok ? r.note : reason(r.reason), r.ok); env.rerender(); } } });
  }

  // Field archive and settlement insight (repeatable, daily-capped knowledge)
  const arch = section(env, 'Field archive', `File samples with the archive for knowledge (needs a research table or laboratory). Each material is capped per day. Your settlement also adds about ${fmt(hub.insightPerDay())} knowledge each day through study and discussion.`);
  const sellable = items.filter((it) => hub.archiveValue(it.id) > 0 && api.items.get(it.id).category !== 'tool');
  for (const it of sellable.slice(0, 40)) {
    const [left, total] = hub.archiveRemaining(it.id);
    card(arch, `${it.name} × ${it.count}`, `${fmt(hub.archiveValue(it.id), 2)} knowledge each · ${left} left today for this material (${total} overall).`, { action: { label: 'File 1', disabled: left <= 0 || total <= 0, run: () => { const r = hub.submitSample(it.id, 1); env.notify(r.ok ? `Filed ${it.name}: +${fmt(r.knowledge, 2)} knowledge` : `Cannot file: ${reason(r.reason)}.`, r.ok); env.rerender(); } } });
  }
  if (!sellable.length) arch.appendChild(el('p', 'opacity:.7;font-size:13px', 'Carry some materials to file samples.'));

  // Compound trials
  const cmp = section(env, 'Compound trials', 'Pick two or three materials and combine them. Unknown mixtures change nothing and cost nothing; real discoveries use up one of each and may unlock new recipes.');
  const pickRow = el('div', 'display:flex;flex-wrap:wrap;gap:6px;margin-bottom:8px');
  for (const it of items) {
    const on = labState.picks.has(it.id);
    pickRow.appendChild(button(`${on ? '☑' : '☐'} ${it.name}`, () => { if (on) labState.picks.delete(it.id); else if (labState.picks.size < 3) labState.picks.add(it.id); env.rerender(); }, false, `font-size:11px;padding:4px 8px;${on ? 'background:rgba(255,163,90,.35)' : ''}`));
  }
  cmp.appendChild(pickRow);
  const picks = [...labState.picks].filter((id) => items.some((i) => i.id === id));
  cmp.appendChild(button(`Combine${picks.length ? ` (${picks.length})` : ''}`, () => {
    const r = hub.combine(picks);
    labState.compoundMessage = r.ok ? r.message : `Cannot combine: ${reason(r.reason)}.`;
    if (r.ok && r.compound) labState.picks.clear();
    env.notify(labState.compoundMessage, r.ok);
    env.rerender();
  }, picks.length < 2));
  if (labState.compoundMessage) cmp.appendChild(el('p', 'font-size:13px;opacity:.85;margin:8px 0', labState.compoundMessage));
  cmp.appendChild(el('small', 'opacity:.65;display:block;margin-top:6px', `${hub.discoveredCompounds().size}/${COMPOUND_DEFS.length} compounds discovered: ${COMPOUND_DEFS.filter((c) => hub.discoveredCompounds().has(c.id)).map((c) => c.title).join(', ') || 'none yet'}`));

  // Refinements
  const ref = section(env, 'Technology refinements', 'Improve technology you already own with knowledge and materials. Bonuses apply immediately.');
  for (const r of REFINEMENT_DEFS) {
    const unlocked = api.science.isResearched(r.tech);
    const level = hub.refinementLevel(r.id);
    const next = r.levels[level];
    const have = unlocked && next ? api.inventory.hasAll(next.items) && api.science.getKnowledge() >= next.knowledge : false;
    card(ref, `${r.name} · level ${level}/${r.levels.length}`, `${r.description}${next ? ` Next: ${describeEffects([next.effect])} for ${next.knowledge} knowledge + ${itemList(env, next.items)}.` : ' Fully refined.'}${unlocked ? '' : ` Requires ${api.science.getTech(r.tech)?.name ?? r.tech}.`}`, { tone: level >= r.levels.length ? 'ok' : unlocked ? 'accent' : 'dim', action: { label: next ? 'Refine' : 'Max', disabled: !next || !have, run: () => { const res = hub.refine(r.id); env.notify(res.ok ? `${r.name} improved to level ${res.level}.` : `Cannot refine: ${reason(res.reason)}.`, res.ok); env.rerender(); } } });
  }
}

export function renderInventions(env: PanelEnv): void {
  const { hub } = env;
  const proven = hub.inventions.filter((i) => hub.inventionStatus(i) === 'proven').length;
  const root = section(env, 'Invention book', `${hub.inventions.length} inventions · ${proven} proven in the field. Build or craft an invention, then field-test it to prove it and earn knowledge.`);
  const filter = el('div', 'display:flex;gap:5px;flex-wrap:wrap;margin-bottom:8px');
  for (const a of [{ index: 0, name: 'All' }, ...AGE_DEFS]) filter.appendChild(button(a.index === 0 ? 'All' : String(a.index), () => { labState.inventionAge = a.index; env.rerender(); }, false, `font-size:11px;padding:4px 8px;${labState.inventionAge === a.index ? 'background:rgba(255,163,90,.35)' : ''}`));
  root.appendChild(filter);
  const list = hub.inventions.filter((i) => labState.inventionAge === 0 || (ageOfTech(i.tech ?? '')?.index ?? 1) === labState.inventionAge);
  for (const inv of list) card(root, inv.name, describeInvention(env, inv), invCard(env, inv));
  if (!list.length) root.appendChild(el('p', 'opacity:.7', 'No inventions in this age.'));
}

function describeInvention(env: PanelEnv, inv: InventionDef): string {
  return [
    `${inv.kind === 'structure' ? 'Structure' : 'Item'} · ${inv.unlockCondition}`,
    `Requirements: ${inv.requirements.join('; ')}`,
    `Materials: ${itemList(env, inv.materials, true)}`,
    `Process: ${inv.process}`,
    `Function: ${inv.gameplayFunction}`,
  ].join('\n');
}

function invCard(env: PanelEnv, inv: InventionDef): { badge: string; tone: 'ok' | 'warn' | 'dim' | 'accent'; action?: { label: string; run: () => void; disabled?: boolean } } {
  const status = env.hub.inventionStatus(inv);
  const tone = status === 'proven' ? 'ok' : status === 'built' ? 'accent' : status === 'available' ? 'warn' : 'dim';
  return {
    badge: status, tone,
    ...(status === 'built' || status === 'available' ? { action: { label: 'Field test', disabled: status === 'available', run: () => { const r = env.hub.testInvention(inv.id); env.notify(r.ok ? `${inv.name} proven: +${fmt(r.knowledge)} knowledge` : `Test failed: ${reason(r.reason)}.`, r.ok); env.rerender(); } } } : {}),
  };
}

export function renderNotes(env: PanelEnv): void {
  const { hub } = env;
  renderJournal(env);
  const root = section(env, 'Scientific notes & history', 'Every discovery, experiment, rite and milestone is logged here. Add your own observations too.');
  const input = el('textarea', 'width:100%;min-height:60px;box-sizing:border-box;background:#0e1519;color:#f5eee4;border:1px solid #ffffff33;border-radius:8px;padding:8px;font:inherit;font-size:13px');
  input.placeholder = 'Write a field note…'; input.maxLength = 400; input.value = labState.noteDraft;
  input.addEventListener('input', () => { labState.noteDraft = input.value; });
  input.addEventListener('keydown', (e) => e.stopPropagation());
  root.append(input, button('Save note', () => { const e = hub.log.addNote(labState.noteDraft); if (e) { labState.noteDraft = ''; env.notify('Note saved.', true); env.rerender(); } }, false, 'margin-top:6px'));
  const kinds = ['all', 'research', 'discovery', 'experiment', 'study', 'compound', 'invention', 'objective', 'refinement', 'age', 'revival', 'note'];
  const f = el('div', 'display:flex;gap:5px;flex-wrap:wrap;margin:10px 0');
  for (const k of kinds) f.appendChild(button(pretty(k), () => { labState.noteFilter = k; env.rerender(); }, false, `font-size:11px;padding:4px 8px;${labState.noteFilter === k ? 'background:rgba(255,163,90,.35)' : ''}`));
  root.appendChild(f);
  const entries = (labState.noteFilter === 'all' ? [...hub.log.list()] : hub.log.list(labState.noteFilter as never).slice()).reverse().slice(0, 80);
  for (const e of entries) card(root, e.title, e.text, { badge: `Day ${e.day} · ${e.kind}`, tone: e.kind === 'age' || e.kind === 'revival' ? 'ok' : 'dim' });
  if (!entries.length) root.appendChild(el('p', 'opacity:.7;font-size:13px', 'Nothing logged yet. Research something to begin your record.'));
}
