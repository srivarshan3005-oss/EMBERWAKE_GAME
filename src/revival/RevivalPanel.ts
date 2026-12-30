import { Phase6WorldToken } from '@/expansion/Phase6WorldModule';
import { SceneGate, WAITING_NOTICE_SECONDS } from './sceneGate';
import type { GameContext } from '@/shared/contracts/module';
import { Tokens } from '@/shared/tokens';
import { PLAYER_ID } from '@/civilization/relationships';
import { CivilizationWorldToken } from '@/civilization/FoundationCivilizationModule';
import type { WorldSystem } from '@/civilization/world';
import type { JobId } from '@/civilization/types';
import type { RevivalSystem, TalkTopic } from './RevivalSystem';
import { REVIVE_RANGE } from './RevivalSystem';
import { ROSTER_BY_ID } from './roster';
import { REVIVAL_LORE } from './lore';
import { SKILL_EFFECT, SKILL_LABEL } from './expertise';
import { CIV_METRICS, EXPERT_SKILLS } from './types';

type Tab = 'sleepers' | 'people' | 'settlement' | 'missions' | 'lore';
const TABS: Array<[Tab, string]> = [['sleepers', 'Sleepers'], ['people', 'People'], ['settlement', 'Settlement'], ['missions', 'Missions'], ['lore', 'Lore']];
const JOBS: JobId[] = ['unemployed', 'gatherer', 'farmer', 'builder', 'healer', 'merchant', 'hunter', 'herder', 'craftsman'];
const REGION_NAMES: Record<string, string> = { verdant_expanse: 'Verdant Expanse', ironback_highlands: 'Ironback Highlands', silverflow_basin: 'Silverflow Basin', endless_coast: 'Endless Coast', sunken_plains: 'Sunken Plains', mistveil_wetlands: 'Mistveil Wetlands', forgotten_reach: 'Forgotten Reach' };

/** "Humanity Registry": sleepers, people, settlement, missions and lore. Press U. Also hosts cutscenes and the revival progress bar. */
export class RevivalPanel {
  private overlay: HTMLDivElement;
  private content: HTMLDivElement;
  private bar: HTMLDivElement;
  private barFill: HTMLDivElement;
  private barLabel: HTMLDivElement;
  private cut: HTMLDivElement;
  private cutBody: HTMLDivElement;
  private opened = false;
  private cutOpen = false;
  private tab: Tab = 'sleepers';
  private focus: string | undefined;
  private note = '';
  private timer = 0;
  private lastClose = 0;
  private tracker: HTMLDivElement;
  private trackerText: HTMLDivElement;
  private readonly onKey = (e: KeyboardEvent): void => this.keydown(e);
  private readonly onResize = (): void => this.applyLayout();

  constructor(private readonly ctx: GameContext, private readonly sys: RevivalSystem) {
    const root = ctx.services.get(Tokens.Ui).root;
    this.overlay = el('div', 'position:absolute;inset:5% 4%;z-index:34;display:none;flex-direction:column;min-height:0;pointer-events:auto;background:rgba(14,18,20,.96);border:1px solid rgba(160,200,150,.55);border-radius:16px;box-shadow:0 18px 60px #000b;overflow:hidden;color:#eef2e8');
    const head = el('div', 'display:flex;align-items:center;justify-content:space-between;gap:12px;padding:12px 18px;flex:0 0 auto;border-bottom:1px solid #ffffff22;background:linear-gradient(90deg,#26361f,#1b2d33)');
    const title = el('strong', 'letter-spacing:.12em;font-size:13px;color:#b8e0a0'); title.textContent = 'HUMANITY REGISTRY  [U]';
    head.append(title, this.btn('Close ×', () => this.close()));
    const nav = el('div', 'display:flex;gap:6px;overflow:auto;flex:0 0 auto;padding:9px 12px;border-bottom:1px solid #ffffff1a');
    for (const [id, label] of TABS) { const b = this.btn(label, () => { this.focus = undefined; this.show(id); }); b.dataset.tab = id; nav.appendChild(b); }
    this.content = el('div', 'padding:14px 18px 22px;overflow:auto;flex:1 1 auto;min-height:0;box-sizing:border-box');
    this.overlay.append(head, nav, this.content);
    this.bar = el('div', 'position:absolute;left:50%;bottom:14%;transform:translateX(-50%);z-index:33;display:none;width:min(340px,80%);padding:10px 14px;border-radius:12px;background:rgba(14,18,20,.88);border:1px solid #ffd18a88;color:#fff4de;text-align:center;pointer-events:none');
    this.barLabel = el('div', 'font-size:12px;letter-spacing:.1em;margin-bottom:6px'); this.barLabel.textContent = 'THE SLEEPER IS WAKING';
    const track = el('div', 'height:8px;border-radius:5px;background:#ffffff22;overflow:hidden'); this.barFill = el('div', 'height:100%;width:0;background:linear-gradient(90deg,#ffb060,#ffe9a8)'); track.appendChild(this.barFill);
    this.bar.append(this.barLabel, track);
    this.cut = el('div', 'position:absolute;inset:0;z-index:40;display:none;align-items:center;justify-content:center;background:rgba(5,7,8,.9);color:#f4efe2;pointer-events:auto;cursor:pointer');
    this.cutBody = el('div', 'max-width:560px;padding:28px;text-align:center;font-size:18px;line-height:1.8;font-family:Georgia,serif');
    this.cut.appendChild(this.cutBody);
    this.cut.addEventListener('click', () => this.advanceCut());
    this.tracker = el('div', 'position:absolute;left:10px;top:76px;z-index:19;max-width:min(300px,62vw);padding:7px 10px;border-radius:10px;background:rgba(12,16,18,.72);border:1px solid #b8e0a055;color:#eef2e8;font-size:12px;line-height:1.4;pointer-events:none;display:none');
    this.trackerText = el('div', '');
    this.tracker.appendChild(this.trackerText);
    if (ctx.services.get(Tokens.Input).isTouch) {
      const open = this.btn('Registry', () => this.show(this.tab)); open.style.cssText += ';pointer-events:auto;margin-top:6px;min-height:40px;width:100%';
      this.tracker.appendChild(open);
    }
    // Shown when a scene has been held back for a while; tapping it is the player's own choice to watch now.
    this.waiting = el('button', 'position:absolute;left:50%;top:calc(58px + env(safe-area-inset-top,0px));transform:translateX(-50%);z-index:22;display:none;min-height:44px;padding:6px 14px;border-radius:22px;border:1px solid #ffe9a8;background:rgba(12,16,18,.88);color:#ffe9a8;font-size:12px;pointer-events:auto;cursor:pointer;white-space:nowrap') as HTMLButtonElement;
    this.waiting.textContent = 'Story event waiting · view';
    this.waiting.className = 'ew-story-waiting';
    this.waiting.addEventListener('click', () => { if (!this.opened) this.startCut(); });
    root.append(this.waiting);
    root.append(this.overlay, this.bar, this.cut, this.tracker);
    window.addEventListener('keydown', this.onKey); window.addEventListener('resize', this.onResize);
    this.applyLayout();
  }

  /** Full-screen, larger tap targets on narrow or touch screens; padded margins on desktop. */
  private applyLayout(): void {
    const compact = window.innerWidth < 700 || window.innerHeight < 520 || this.ctx.services.get(Tokens.Input).isTouch;
    this.overlay.style.inset = compact ? '0' : '4% 4%';
    this.overlay.style.borderRadius = compact ? '0' : '16px';
    this.overlay.dataset.compact = compact ? '1' : '0';
    for (const b of Array.from(this.overlay.querySelectorAll<HTMLElement>('button'))) b.style.minHeight = compact ? '40px' : '';
  }

  private keydown(e: KeyboardEvent): void {
    if (!this.opened || this.cutOpen) return;
    const t = e.target as HTMLElement | null;
    if (t && (t.tagName === 'SELECT' || t.tagName === 'INPUT')) { if (e.key !== 'Escape') return; }
    if (e.key === 'Escape' || e.key === 'u' || e.key === 'U') { e.preventDefault(); this.close(); return; }
    const idx = TABS.findIndex(([id]) => id === this.tab);
    if (e.key === 'ArrowRight') { e.preventDefault(); this.focus = undefined; this.show(TABS[(idx + 1) % TABS.length]![0]); }
    else if (e.key === 'ArrowLeft') { e.preventDefault(); this.focus = undefined; this.show(TABS[(idx + TABS.length - 1) % TABS.length]![0]); }
    else if (/^[1-5]$/.test(e.key)) { e.preventDefault(); this.focus = undefined; this.show(TABS[Number(e.key) - 1]![0]); }
  }

  private btn(label: string, run: () => void, disabled = false): HTMLButtonElement {
    const b = document.createElement('button'); b.textContent = label; b.disabled = disabled;
    b.style.cssText = 'padding:7px 12px;font-size:12px;border-radius:8px;border:1px solid #ffffff44;background:rgba(255,255,255,.07);color:inherit;cursor:pointer;opacity:' + (disabled ? '.45' : '1');
    b.addEventListener('click', run); return b;
  }

  open(tab: Tab, focus?: string): void { this.focus = focus; this.show(tab); }
  private show(tab: Tab): void {
    if (this.cutOpen) return;
    if (!this.opened) {
      this.opened = true; this.overlay.style.display = 'flex';
      this.ctx.services.get(Tokens.Input).setGameplayEnabled(false);
      this.ctx.services.get(Tokens.Player).lockControls('revival-panel');
    }
    this.tab = tab;
    for (const b of Array.from(this.overlay.querySelectorAll<HTMLButtonElement>('[data-tab]'))) { const sel = b.dataset.tab === tab; b.style.background = sel ? 'rgba(160,210,140,.35)' : 'rgba(255,255,255,.07)'; }
    this.render();
    this.applyLayout();
  }
  private close(): void {
    if (!this.opened) return;
    this.opened = false; this.lastClose = performance.now(); this.overlay.style.display = 'none';
    this.ctx.services.get(Tokens.Player).unlockControls('revival-panel');
    this.ctx.services.get(Tokens.Input).setGameplayEnabled(true);
  }

  /** Gathering and attack signals are fed in by the module. */
  readonly gate = new SceneGate();

  update(dt: number): void {
    const game = this.ctx.services.get(Tokens.Game);
    if (game.phase !== 'playing') { this.waiting.style.display = 'none'; if (game.phase === 'menu') { this.closeCut(); this.gate.reset(); } if (this.opened) this.close(); this.tracker.style.display = 'none'; this.bar.style.display = 'none'; return; }
    const input = this.ctx.services.get(Tokens.Input);
    if (!this.cutOpen && input.wasPressed('revival') && performance.now() - this.lastClose > 250) { if (this.opened) this.close(); else this.show(this.tab); }
    const reviving = this.sys.allStatues().find((s) => s.reviving > 0 && !s.revived);
    if (reviving) { this.bar.style.display = 'block'; this.barFill.style.width = `${Math.round(reviving.reviving * 100)}%`; } else this.bar.style.display = 'none';
    // Story cutscenes belong to the Survival journey: never lock the player in the middle of an Arena match (they stay queued).
    // A load or new journey can drop the scene on screen: close it rather than leave input locked.
    if (this.cutOpen && this.sys.peekCutscene()?.id !== this.cutId) { this.closeCut(); this.gate.reset(); }
    // Scenes also wait for a calm moment (see SceneGate); until then they stay queued and saved.
    const player = this.ctx.services.get(Tokens.Player);
    const calm = this.gate.update(dt, {
      swimming: player.swimming, climbing: (player as { climbing?: boolean }).climbing === true,
      aboard: this.ctx.services.tryGet(Phase6WorldToken)?.isAboard === true, gatherHeld: input.isDown('interact'), uiOpen: !this.cutOpen && player.controlsLocked,
    });
    const held = this.sys.pendingCutscenes() > 0 && !this.cutOpen && this.sys.clockSeconds() > 10;
    this.waited = held ? this.waited + dt : 0;
    this.waiting.style.display = this.waited > WAITING_NOTICE_SECONDS && !this.opened ? 'block' : 'none';
    if (calm && !this.cutOpen && !this.opened && this.sys.pendingCutscenes() > 0 && this.sys.clockSeconds() > 10 && (this.ctx.services.tryGet(Tokens.Match)?.phase ?? 'idle') === 'idle') this.startCut();
    this.timer += 1;
    if (this.timer % 30 === 1) {
      const g = this.sys.guide();
      this.trackerText.textContent = `${g.title} — ${g.line}`;
      this.tracker.style.display = this.opened || this.cutOpen ? 'none' : 'block';
    }
    if (this.opened || this.cutOpen) this.tracker.style.display = 'none';
    if (this.opened && this.timer % 90 === 0 && this.tab !== 'people') this.render();
  }

  // --- cutscene ---
  private waiting!: HTMLButtonElement; private waited = 0; private cutId = ''; private cutLines: string[] = []; private cutTitle = ''; private cutIndex = 0;
  private startCut(): void {
    const c = this.sys.peekCutscene(); if (!c) return;
    this.cutId = c.id;
    this.cutLines = c.lines; this.cutTitle = c.title; this.cutIndex = 0; this.cutOpen = true;
    this.cut.style.display = 'flex';
    this.ctx.services.get(Tokens.Input).setGameplayEnabled(false);
    this.ctx.services.get(Tokens.Player).lockControls('revival-cutscene');
    this.drawCut();
  }
  private drawCut(): void {
    this.cutBody.replaceChildren();
    const t = el('div', 'font-size:12px;letter-spacing:.2em;color:#b8e0a0;margin-bottom:14px'); t.textContent = this.cutTitle.toUpperCase();
    const l = el('div', ''); l.textContent = this.cutLines[this.cutIndex] ?? '';
    const h = el('div', 'font-size:11px;opacity:.5;margin-top:22px'); h.textContent = this.ctx.services.get(Tokens.Input).isTouch ? 'tap to continue' : 'click to continue';
    this.cutBody.append(t, l, h);
  }
  private advanceCut(): void {
    this.cutIndex++;
    if (this.cutIndex < this.cutLines.length) { this.drawCut(); return; }
    this.sys.finishCutscene(this.cutId);
    this.gate.rest();
    this.closeCut();
  }
  private closeCut(): void {
    if (!this.cutOpen) return;
    this.cutOpen = false; this.cut.style.display = 'none';
    this.ctx.services.get(Tokens.Player).unlockControls('revival-cutscene');
    this.ctx.services.get(Tokens.Input).setGameplayEnabled(true);
  }

  // --- rendering ---
  private render(): void {
    this.sys.ensureGenerated();
    this.content.replaceChildren();
    if (this.note) { const n = el('div', 'padding:8px 12px;margin-bottom:10px;border-radius:8px;background:#ffffff10;font-size:13px'); n.textContent = this.note; this.content.appendChild(n); }
    if (this.tab === 'sleepers') this.renderSleepers();
    else if (this.tab === 'people') this.renderPeople();
    else if (this.tab === 'settlement') this.renderSettlement();
    else if (this.tab === 'missions') this.renderMissions();
    else this.renderLore();
  }
  private say(msg: string): void { this.note = msg; this.render(); }

  private card(title: string, body: string, actions: HTMLElement[] = []): HTMLElement {
    const c = el('article', 'display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;margin:7px 0;padding:11px 13px;border:1px solid #ffffff22;border-radius:10px;background:#ffffff08');
    const info = el('div', 'flex:1 1 240px'); const s = el('strong', 'display:block;font-size:14px'); s.textContent = title;
    const sm = el('small', 'display:block;opacity:.75;line-height:1.5;margin-top:3px;white-space:pre-line'); sm.textContent = body; info.append(s, sm); c.appendChild(info);
    if (actions.length) { const a = el('div', 'display:flex;gap:6px;flex-wrap:wrap'); a.append(...actions); c.appendChild(a); }
    this.content.appendChild(c); return c;
  }
  private heading(text: string, sub?: string): void {
    const h = el('h2', 'margin:12px 0 6px;font-size:18px;color:#c8e8b0'); h.textContent = text; this.content.appendChild(h);
    if (sub) { const p = el('p', 'margin:0 0 10px;opacity:.7;font-size:13px'); p.textContent = sub; this.content.appendChild(p); }
  }

  private renderSleepers(): void {
    const list = this.sys.allStatues();
    const g = this.sys.guide();
    this.card(`Next step: ${g.title}`, g.line);
    this.heading('Petrified humanity', `${this.sys.discoveredCount()} found · ${this.sys.revivedCount()} awake · ${list.length} sleepers across the seven regions. Walk beside a sleeper and press E.`);
    const sorted = [...list].sort((a, b) => (a.id === this.focus ? -1 : b.id === this.focus ? 1 : Number(b.discovered) - Number(a.discovered)));
    const pp = this.ctx.services.get(Tokens.Player).position;
    for (const s of sorted) {
      if (!s.discovered && !s.revived) { if (s.id === this.focus) continue; continue; }
      const c = ROSTER_BY_ID.get(s.characterId); const name = this.sys.displayName(s);
      const d = Math.round(Math.hypot(s.position.x - pp.x, s.position.z - pp.z));
      if (s.revived) { this.card(`${name} — awake`, `${c?.epithet ?? ''} · woken in the ${REGION_NAMES[s.region] ?? s.region}`); continue; }
      const check = this.sys.checkRevival(s.id);
      const reqs = check.requirements.map((r) => `${r.met ? '✔' : '✘'} ${r.label}${r.detail ? ` (${r.detail})` : ''}`).join('\n');
      const adv = check.advisories.map((a) => `⚠ ${a}`).join('\n');
      const body = `${REGION_NAMES[s.region] ?? s.region} · ${s.discovery.replace('_', ' ')} · ${d} units away\nCondition: ${s.condition}. ${this.sys.conditionText(s.condition)}\n${c?.discoveryHint ?? ''}\n${reqs}${adv ? `\n${adv}` : ''}`;
      const acts: HTMLElement[] = [];
      const near = d <= REVIVE_RANGE;
      if (s.reviving > 0) {
        acts.push(this.btn(`Waking… ${Math.round(s.reviving * 100)}%${this.sys.ceremonySupported(s.id) ? '' : ' (paused: nobody near)'}`, () => undefined, true));
        acts.push(this.btn('Cancel ceremony', () => { const r = this.sys.cancelRevival(s.id); this.say(r.ok ? 'Ceremony cancelled. Your fluid is returned.' : r.reason ?? 'Not possible.'); }));
      }
      else {
        acts.push(this.btn('Take sample', () => this.say(this.sys.takeSample(s.id) ? 'Sample collected.' : near ? 'No sample possible (already taken?).' : 'Move closer to the sleeper.'), s.sampled || !near));
        if (s.condition === 'fragmentary' && !s.mended) acts.push(this.btn('Mend statue', () => this.say(this.sys.mend(s.id) ? 'The statue is mended.' : 'Needs restorative chemistry, cement ×2, clay ×3 and proximity.'), !this.sys.canMend(s.id)));
        acts.push(this.btn('Revive', () => { const r = this.sys.beginRevival(s.id); if (r.ok) { this.note = ''; this.close(); } else this.say(r.reason ?? 'Not possible.'); }, !check.eligible));
      }
      this.card(name, body, acts);
    }
    const visited = this.sys.visitedRegionList();
    if (visited.length) {
      this.heading('Survey of explored regions', 'Counts of sleepers you have not found yet, for regions you have already walked through.');
      for (const r of visited) { const left = list.filter((s) => s.region === r && !s.discovered && !s.revived).length; this.card(REGION_NAMES[r] ?? r, left ? `${left} sleeper${left > 1 ? 's' : ''} still unaccounted for here.` : 'Every known sleeper here has been found.'); }
    }
    if (!list.some((s) => s.discovered)) this.card('No sleepers found yet', 'Explore around the starting camp. Three sleepers stand within about 120 units; the rest lie across the regions.');
  }

  private renderPeople(): void {
    const sys = this.sys; const world = this.ctx.services.get(CivilizationWorldToken) as WorldSystem; const vm = world.civ.villagers;
    this.heading('People of the settlement', `${vm.population} villagers · ${sys.revivedCount()} woken · community trust ${vm.communityTrust().toFixed(0)} · reputation ${sys.getReputation().toFixed(0)}`);
    const records = sys.revivedRecords();
    if (this.focus) records.sort((a, b) => (a.characterId === this.focus ? -1 : b.characterId === this.focus ? 1 : 0));
    for (const r of records) {
      const c = ROSTER_BY_ID.get(r.characterId); const v = vm.get(r.villagerId); const rt = sys.runtimeOf(r.villagerId);
      if (!c || !v || !rt) continue;
      const bond = vm.relationships.get(PLAYER_ID, v.id);
      const skills = EXPERT_SKILLS.filter((s) => rt.expert[s] > 0).map((s) => `${SKILL_LABEL[s]} ${rt.expert[s]}`).join(' · ');
      const friends = vm.relationships.friendsOf(v.id).map((id) => vm.get(id)?.name).filter(Boolean).join(', ') || 'none yet';
      const body = [`${rt.role} · ${c.epithet} · age ${c.age} · ${sys.stage(rt)}`, `${c.temperament}. ${c.quirk}.`, `Doing: ${rt.activityLabel} · mood ${rt.mood.toFixed(0)}`,
        `Hunger ${v.needs.hunger.toFixed(0)} · Rest ${v.needs.rest.toFixed(0)} · Social ${v.needs.social.toFixed(0)} · Health ${v.needs.health.toFixed(0)}`,
        `Skills: ${skills}`, `Knows: ${c.knowledge.join(', ')}`, `Trust ${bond.trust.toFixed(0)} · affinity ${bond.affinity.toFixed(0)} (${vm.relationships.label(PLAYER_ID, v.id)}) · friends: ${friends}`,
        `Carries: ${rt.equipment.map((e) => `${e.itemId}×${e.qty}`).join(', ') || 'nothing'}`].join('\n');
      const acts: HTMLElement[] = [];
      const topics: Array<[TalkTopic, string]> = [['chat', 'Chat'], ['past', 'Past'], ['knowledge', 'Learn'], ['work', 'Work'], ['gift', 'Share meal'], ['mission', 'Request']];
      for (const [t, label] of topics) acts.push(this.btn(label, () => { const res = sys.talk(c.id, t); this.say([...res.lines, res.note ?? ''].filter(Boolean).join('  ')); }));
      const sel = document.createElement('select'); sel.style.cssText = 'padding:6px;border-radius:8px;background:#1c2428;color:inherit;border:1px solid #ffffff44;font-size:12px';
      for (const j of JOBS) { const o = document.createElement('option'); o.value = j; o.textContent = j; o.selected = j === v.job; sel.appendChild(o); }
      sel.addEventListener('change', () => { const ok = vm.assignJob(v.id, sel.value as JobId); this.say(ok ? `${v.name} is now ${sel.value}.` : 'Assignment failed.'); });
      acts.push(sel);
      this.card(v.name, body, acts);
    }
    if (!records.length) this.card('No one is awake yet', 'Wake your first sleeper: research Petrification Studies and Restoration Fluid, build a Revival Basin and brew the fluid.');
    const others = vm.list().filter((v) => !v.storyId);
    if (others.length) { this.heading('Other settlers'); for (const v of others) this.card(`${v.name} · ${v.job}`, `Hunger ${v.needs.hunger.toFixed(0)} · Rest ${v.needs.rest.toFixed(0)} · Social ${v.needs.social.toFixed(0)} · Health ${v.needs.health.toFixed(0)}`); }
    const open = sys.openConflicts();
    if (open.length) {
      this.heading('Disputes', 'Unresolved arguments sour the settlement. Leaders and festivals help; you can also step in.');
      for (const cf of open) {
        const a = vm.get(cf.a)?.name ?? '?', b = vm.get(cf.b)?.name ?? '?';
        this.card(`${a} and ${b}`, `Over ${cf.cause}.`, [
          this.btn('Mediate', () => this.say(sys.resolveConflict(cf.id, 'mediate').text)), this.btn('Separate duties', () => this.say(sys.resolveConflict(cf.id, 'separate').text)),
          this.btn(`Side with ${a}`, () => this.say(sys.resolveConflict(cf.id, 'side_a').text)), this.btn(`Side with ${b}`, () => this.say(sys.resolveConflict(cf.id, 'side_b').text)),
        ]);
      }
    }
  }

  private renderSettlement(): void {
    const sys = this.sys; const r = sys.getReport();
    this.heading(`${r.tierName} — restoration index ${r.index}`, `${r.revived}/${r.totalSleepers} woken · population cap ${r.populationCap}${r.nextTierName ? ` · next: ${r.nextTierName}` : ' · highest tier reached'}`);
    if (r.nextTierNeeds.length) this.card('To reach the next tier', r.nextTierNeeds.join('\n'));
    for (const m of CIV_METRICS) {
      const v = r.metrics[m]; const wrap = el('div', 'margin:5px 0'); const lab = el('div', 'display:flex;justify-content:space-between;font-size:12px'); const n = el('span', ''); n.textContent = m[0]!.toUpperCase() + m.slice(1); const val = el('span', ''); val.textContent = String(v);
      lab.append(n, val); const tr = el('div', 'height:7px;border-radius:4px;background:#ffffff18;overflow:hidden'); tr.appendChild(el('div', `height:100%;width:${Math.min(100, v)}%;background:${v < 30 ? '#c8704a' : v < 60 ? '#d0b050' : '#7ac070'}`)); wrap.append(lab, tr); this.content.appendChild(wrap);
    }
    this.heading('Community actions');
    const fest = sys.canHoldFestival();
    this.card('Hold a feast', fest.ok ? 'Share food, mend rifts and lift everyone\'s spirits. Costs food from the stockpile.' : (fest.reason ?? ''), [this.btn('Hold feast', () => this.say(sys.holdFestival().text), !fest.ok)]);
    const out = sys.canFoundOutpost();
    this.card('Found an outpost here', out.ok ? 'Establish a satellite camp on this spot; scouts there watch for sleepers within 60 units.' : (out.reason ?? ''), [this.btn('Found outpost', () => this.say(sys.foundOutpost().text), !out.ok)]);
    for (const o of sys.getOutposts()) this.card(o.name, `${REGION_NAMES[o.region] ?? o.region} · founded day ${o.day}`);
    this.heading('What skills do', 'Total skill levels across the woken, and the effect each has on the game.');
    const totals = sys.skillTotals();
    for (const s of EXPERT_SKILLS) this.card(`${SKILL_LABEL[s]} — ${totals[s]}`, SKILL_EFFECT[s]);
  }

  private renderMissions(): void {
    const views = this.sys.missionViews();
    for (const [status, title] of [['active', 'Active'], ['completed', 'Completed']] as const) {
      const list = views.filter((v) => v.status === status);
      this.heading(`${title} (${list.length})`);
      for (const v of list) {
        const prog = v.progress.map((p) => `${p.done ? '✔' : '○'} ${p.label} (${Math.floor(p.current)}/${p.target})`).join('\n');
        this.card(`[${v.def.category}] ${v.def.title} — ${v.def.giver}`, status === 'completed' ? v.def.outro : `${v.def.text}\n${prog}`);
      }
    }
    const offered = views.filter((v) => v.status === 'locked' && v.def.category === 'character' && v.def.needsCharacter && this.sys.runtimeByCharacter(v.def.needsCharacter));
    if (offered.length) { this.heading('Waiting for trust'); for (const v of offered) this.card(v.def.title, `${v.def.giver} will ask for your help once you know each other better.`); }
  }

  private renderLore(): void {
    const have = new Set(this.sys.loreUnlocked());
    this.heading('Lore of the Stilling', `${have.size}/${REVIVAL_LORE.length} entries recovered`);
    for (const l of REVIVAL_LORE) this.card(have.has(l.id) ? l.title : '???', have.has(l.id) ? l.text : 'Not yet discovered.');
  }

  dispose(): void { window.removeEventListener('keydown', this.onKey); window.removeEventListener('resize', this.onResize); this.tracker.remove(); this.overlay.remove(); this.bar.remove(); this.cut.remove(); this.waiting.remove(); if (this.opened) this.close(); }
}

function el<K extends keyof HTMLElementTagNameMap>(tag: K, css: string): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag); if (css) e.style.cssText = css; return e;
}
