import { bar, button, card, el, fmt, itemList, pretty, reason, section, type PanelEnv } from './kit';
import { REVIVAL_METHODS, SPECIALTY_INFO, SLEEPER_STATES_LABEL } from './revivalLabels';

export const industryState = { picks: new Map<string, { recipe: string; cycles: number }>() };
export const revivalState = { method: 'ember_rite', bay: '', picks: new Set<string>() };

const STATUS_TEXT: Record<string, string> = {
  idle: 'Idle', running: 'Running', locked: 'Locked by research', no_station: 'No station', no_input: 'Waiting for materials in the stockpile',
  unpowered: 'No power', no_fuel: 'Out of fuel', offline: 'Offline',
};

export function renderIndustry(env: PanelEnv): void {
  const { api, hub } = env;
  const eff = hub.getEffects();
  const t = hub.power.totals();
  const root = section(env, 'Industry & power', `Machines draw materials from the settlement stockpile and deliver finished goods back to it. Output speed ×${fmt(1 + eff.productionSpeed, 2)}. ${api.science.isResearched('production_management') ? 'Automation is online.' : 'Research Production Management to automate workshops.'}`);

  // Power
  const grids = hub.power.getGrids();
  card(root, 'Power grid', grids.length ? `${grids.length} network${grids.length === 1 ? '' : 's'} · generating ${fmt(t.supply)} kW · demand ${fmt(t.demand)} kW · battery ${fmt(t.stored, 0)}/${fmt(t.capacity, 0)} kW·s` : 'No powered structures yet. Build a generator, a waterwheel, a windmill or a solar array and connect machines within wire reach (pylons reach farthest).', { tone: grids.length && t.supply >= t.demand ? 'ok' : grids.length ? 'warn' : 'dim' });
  for (const g of grids) {
    if (g.members.length < 1) continue;
    const names = g.members.map((id) => { const s = api.construction.getStructure(id); return s ? api.construction.getBlueprint(s.blueprintId)?.name ?? s.blueprintId : id; });
    const c = card(root, `Network ${g.id}`, `${names.join(', ')}\nSupply ${fmt(g.supply)} kW · demand ${fmt(g.demand)} kW · satisfaction ${Math.round(g.satisfaction * 100)}%${g.capacity ? ` · stored ${fmt(g.storedCharge, 0)}/${g.capacity} kW·s` : ''}`, { tone: g.satisfaction >= 0.99 ? 'ok' : g.satisfaction >= 0.5 ? 'warn' : 'dim' });
    (c.querySelector('small') as HTMLElement).style.whiteSpace = 'pre-line';
    c.querySelector('div')?.appendChild(bar(g.satisfaction, g.satisfaction >= 0.99 ? '#7bd88f' : '#ffa35a'));
  }

  // Machines
  const machines = api.construction.getAll().filter((s) => hub.production.isMachine(s.id));
  const mroot = section(env, 'Production machines', 'Furnaces, kilns, forges, lathes, assembly halls and the like can run repeatable jobs on their own.');
  if (!machines.length) mroot.appendChild(el('p', 'opacity:.7;font-size:13px', 'Build a completed kiln, furnace, forge or other machine to start a production line.'));
  for (const s of machines) {
    const bp = api.construction.getBlueprint(s.blueprintId);
    if (!bp) continue;
    const job = hub.production.getJob(s.id);
    const status = hub.production.getStatus(s.id);
    const recipes = hub.production.eligibleRecipes(s.id);
    const pick = industryState.picks.get(s.id) ?? { recipe: recipes[0]?.id ?? '', cycles: 1 };
    industryState.picks.set(s.id, pick);
    const c = card(mroot, `${bp.name} · ${STATUS_TEXT[status] ?? status}`, job ? `Job: ${api.crafting.getRecipe(job.recipeId)?.name ?? job.recipeId} · ${job.cycles < 0 ? 'repeating' : `${job.cycles} cycle${job.cycles === 1 ? '' : 's'} left`} · machine ×${bp.provides.machine?.speed}${bp.provides.power?.use ? ` · draws ${bp.provides.power.use} kW` : ''}` : `No job set · machine ×${bp.provides.machine?.speed}${bp.provides.power?.use ? ` · draws ${bp.provides.power.use} kW` : ''}`, { tone: status === 'running' ? 'ok' : status === 'idle' ? 'dim' : 'warn' });
    if (job) {
      const r = api.crafting.getRecipe(job.recipeId);
      if (r) c.querySelector('div')?.appendChild(bar(job.progress / r.craftSeconds, '#7bd88f'));
      c.appendChild(button('Stop job', () => { hub.production.clearJob(s.id); env.rerender(); }));
      continue;
    }
    if (!recipes.length) { c.appendChild(el('small', 'opacity:.7', 'No unlocked recipes for this machine.')); continue;
    }
    const sel = el('select', 'background:#0e1519;color:#f5eee4;border:1px solid #ffffff44;border-radius:6px;padding:5px;max-width:230px');
    for (const r of recipes) { const o = el('option', '', `${r.name} (${hub.production.cycleSeconds(s.id, r.id)?.toFixed(0) ?? r.craftSeconds}s)`); o.value = r.id; sel.appendChild(o); }
    sel.value = recipes.some((r) => r.id === pick.recipe) ? pick.recipe : recipes[0]?.id ?? '';
    pick.recipe = sel.value;
    sel.addEventListener('change', () => { pick.recipe = sel.value; env.rerender(); });
    const cyc = el('select', 'background:#0e1519;color:#f5eee4;border:1px solid #ffffff44;border-radius:6px;padding:5px');
    for (const n of [1, 5, 10, 25, -1]) { const o = el('option', '', n < 0 ? 'Repeat' : `${n}×`); o.value = String(n); cyc.appendChild(o); }
    cyc.value = String(pick.cycles);
    cyc.addEventListener('change', () => { pick.cycles = Number(cyc.value); });
    const chosen = api.crafting.getRecipe(pick.recipe);
    const wrap = el('div', 'display:flex;gap:6px;align-items:center;flex-wrap:wrap');
    wrap.append(sel, cyc, button('Start', () => { const r = hub.production.setJob(s.id, pick.recipe, pick.cycles); env.notify(r.ok ? 'Production started.' : `Cannot start: ${reason(r.reason)}.`, r.ok); env.rerender(); }, !api.science.isResearched('production_management')));
    c.appendChild(wrap);
    if (chosen) c.querySelector('div')?.appendChild(el('small', 'display:block;opacity:.65;margin-top:4px', `Stockpile: ${itemList(env, chosen.inputs.map((i) => ({ ...i })), true).replace(/\d+\/(\d+)/g, (_m, n) => `${n}`)} → ${chosen.outputs.map((o) => `${api.items.get(o.itemId).name} ×${o.count}`).join(', ')}`));
  }

  // Passive producers
  const passive = api.construction.getAll().filter((s) => s.complete && api.construction.getBlueprint(s.blueprintId)?.provides.passive);
  if (passive.length) {
    const p = section(env, 'Trap lines & traps', 'Passive producers deliver straight to the stockpile.');
    for (const s of passive) { const bp = api.construction.getBlueprint(s.blueprintId); const ps = bp?.provides.passive; if (bp && ps) card(p, bp.name, `Yields ${ps.amount} ${api.items.get(ps.itemId).name} every ${ps.every}s${ps.needs === 'water' ? ' while near fresh water' : ''}.`); }
  }
  // Production stats
  card(section(env, 'Production record'), `${hub.stats.cyclesRun} automated cycles`, `Machine-made goods: ${pretty('stockpile')} items are visible in the Stockpile tab.`, { action: { label: 'Open stockpile', run: () => env.go('stockpile') } });
}

export function renderRevival(env: PanelEnv): void {
  const { api, hub } = env;
  const rev = hub.revival;
  const eff = hub.getEffects();
  const root = section(env, 'Medicine & Human Restoration', 'Dormant sleepers rest across the world. Locate them, bring them back on a restoration litter, then wake them with a rite in a Revival Bay. The rites, draughts and the emberbloom flower are fictional content for this game, not real medicine.');
  const counts = { dormant: rev.count('dormant'), located: rev.count('located'), recovered: rev.count('recovered'), revived: rev.count('revived') };
  card(root, 'Restoration progress', `${counts.revived} awake · ${counts.recovered} recovered · ${counts.located} located · ${counts.dormant} still hidden. Revival success bonus +${Math.round(eff.revivalSuccess * 100)}% · healing +${Math.round(eff.healing * 100)}%.`, { tone: counts.revived ? 'ok' : 'accent' });

  const methods = rev.unlockedMethods();
  const mroot = section(env, 'Rites');
  for (const m of REVIVAL_METHODS) {
    const unlocked = methods.some((x) => x.id === m.id);
    card(mroot, m.name, `${m.summary} Base chance ${Math.round(m.baseChance * 100)}% · ${m.seconds}s · needs ${api.items.get(m.draught).name}${m.equipment ? ` and a ${api.items.get(m.equipment).name}` : ''} · up to ${m.batch} sleeper${m.batch === 1 ? '' : 's'}${unlocked ? '' : ` · research ${api.science.getTech(m.tech)?.name ?? m.tech}`}`, { tone: unlocked ? 'ok' : 'dim', badge: unlocked ? 'unlocked' : 'locked' });
  }

  // Sleepers
  const sroot = section(env, 'Sleepers');
  const ppos = env.playerPosition();
  const sites = [...rev.getSites()].sort((a, b) => Math.hypot(a.x - ppos.x, a.z - ppos.z) - Math.hypot(b.x - ppos.x, b.z - ppos.z));
  for (const s of sites) {
    if (s.state === 'dormant') continue;
    const d = Math.round(Math.hypot(s.x - ppos.x, s.z - ppos.z));
    const info = SPECIALTY_INFO[s.specialty];
    const selectable = s.state === 'recovered';
    const picked = revivalState.picks.has(s.id);
    card(sroot, `${s.name} · ${info.title}`, `${SLEEPER_STATES_LABEL[s.state]}${s.state === 'located' || s.state === 'recovered' ? ` · ${d} m away · ${s.region.replace(/_/g, ' ')}` : ''}${s.attempts ? ` · ${s.attempts} failed rite${s.attempts === 1 ? '' : 's'}` : ''} · ${info.effect}`, {
      tone: s.state === 'revived' ? 'ok' : s.state === 'recovered' ? 'accent' : 'warn',
      ...(selectable ? { action: { label: picked ? '☑ Selected' : '☐ Select', run: () => { if (picked) revivalState.picks.delete(s.id); else revivalState.picks.add(s.id); env.rerender(); } } } : {}),
    });
  }
  if (!sites.some((s) => s.state !== 'dormant')) sroot.appendChild(el('p', 'opacity:.7;font-size:13px', 'No sleepers found yet. Explore, build a signal beacon, or unfold a survey chart to locate them. A sleeper must be recovered with a Restoration Litter before a rite.'));

  // Bays and start form
  const bays = hub.bays();
  const bro = section(env, 'Revival bays');
  if (!bays.length) bro.appendChild(el('p', 'opacity:.7;font-size:13px', `Build a Revival Bay (Restoration Studies). Free housing: ${env.hub.revival.getSites().length ? '' : ''}the settlement must have a home for each person you wake.`));
  if (!bays.some((b) => b.id === revivalState.bay)) revivalState.bay = bays[0]?.id ?? '';
  const methodOptions = methods.length ? methods : [];
  if (!methodOptions.some((m) => m.id === revivalState.method)) revivalState.method = methodOptions[0]?.id ?? '';
  for (const b of bays) {
    const proc = rev.getProcedures().find((p) => p.bayId === b.id);
    const c = card(bro, `${api.construction.getBlueprint(api.construction.getStructure(b.id)?.blueprintId ?? '')?.name ?? 'Revival Bay'} · quality ${b.quality}`, proc ? `Rite in progress: ${REVIVAL_METHODS.find((m) => m.id === proc.methodId)?.name} · ${Math.ceil(proc.remaining)}s left · ${Math.round(proc.chance * 100)}% chance${b.operating ? '' : ' · PAUSED (no power or fuel)'}` : b.operating ? 'Ready.' : 'Offline: needs power.', { tone: proc ? 'accent' : b.operating ? 'ok' : 'warn' });
    if (proc) { const m = REVIVAL_METHODS.find((x) => x.id === proc.methodId); if (m) c.querySelector('div')?.appendChild(bar(1 - proc.remaining / m.seconds, '#ffd24d')); c.appendChild(button('Abort', () => { rev.abort(b.id); env.rerender(); })); }
  }
  if (bays.length && methodOptions.length) {
    const form = el('div', 'display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin:8px 0');
    const ms = el('select', 'background:#0e1519;color:#f5eee4;border:1px solid #ffffff44;border-radius:6px;padding:6px');
    for (const m of methodOptions) { const o = el('option', '', m.name); o.value = m.id; ms.appendChild(o); }
    ms.value = revivalState.method; ms.addEventListener('change', () => { revivalState.method = ms.value; env.rerender(); });
    const bs = el('select', 'background:#0e1519;color:#f5eee4;border:1px solid #ffffff44;border-radius:6px;padding:6px');
    for (const b of bays) { const o = el('option', '', `Bay q${b.quality} · ${b.id.slice(-4)}`); o.value = b.id; bs.appendChild(o); }
    bs.value = revivalState.bay; bs.addEventListener('change', () => { revivalState.bay = bs.value; });
    const picks = [...revivalState.picks].filter((id) => rev.getSite(id)?.state === 'recovered');
    form.append(ms, bs, button(`Begin rite (${picks.length} sleeper${picks.length === 1 ? '' : 's'})`, () => {
      const r = hub.startRevival(revivalState.method, revivalState.bay, picks);
      env.notify(r.ok ? `The rite begins (${Math.round(r.chance * 100)}% chance).` : `Cannot begin: ${reason(r.reason)}.`, r.ok);
      if (r.ok) revivalState.picks.clear();
      env.rerender();
    }, !picks.length));
    bro.appendChild(form);
    const m = REVIVAL_METHODS.find((x) => x.id === revivalState.method);
    if (m) bro.appendChild(el('small', 'opacity:.7;display:block', `Needs ${api.items.get(m.draught).name} (you hold ${api.inventory.count(m.draught) + env.stock.count(m.draught)})${m.equipment ? ` and a ${api.items.get(m.equipment).name} (${api.inventory.count(m.equipment) + env.stock.count(m.equipment) > 0 ? 'ready' : 'missing'})` : ''}.`));
  }

  // Specialists and medical gear
  const revived = rev.revivedSites();
  const sp = section(env, 'Awakened specialists');
  for (const s of revived) { const info = SPECIALTY_INFO[s.specialty]; card(sp, `${s.name} · ${info.title}`, info.effect, { tone: 'ok' }); }
  if (!revived.length) sp.appendChild(el('p', 'opacity:.7;font-size:13px', 'No one has been woken yet.'));
  const med = section(env, 'Medical supplies', 'Medicines restore health when used from your pack (Inventory tab); medical research makes them stronger.');
  const meds = api.inventory.getSlots().filter((s) => s && api.items.get(s.itemId).category === 'medicine');
  card(med, 'Medical research bonus', `Healing ×${fmt(1 + eff.healing, 2)}. You carry ${meds.reduce((a, s) => a + (s?.count ?? 0), 0)} medicine items.`, { tone: 'accent' });
}
