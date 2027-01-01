import { CivilizationWorldToken } from '@/civilization';
import { CommsToken } from '@/comms/CommsModule';
import { GameplayApiToken } from '@/gameplay/FoundationGameplayModule';
import { MultiplayerToken } from '@/multiplayer/MultiplayerContract';
import type { GameContext, GameModule } from '@/shared/contracts/module';
import type { Saveable } from '@/shared/contracts/save';
import { Tokens } from '@/shared/tokens';
import { NarrativeSystem, NARRATIVE_SAVE_VERSION } from './NarrativeSystem';
import { PROFILE_BY_STORY } from './profiles';
import { NarrativeToken, type NarrativeRouter, type NarrativeService, type TrackerInfo } from './token';
import type { DialogueView } from './types';

const CSS = `
.ew-dlg{position:absolute;inset:auto 0 0 0;z-index:49;display:none;justify-content:center;padding:12px max(12px,env(safe-area-inset-right,0px)) max(12px,env(safe-area-inset-bottom,0px)) max(12px,env(safe-area-inset-left,0px));pointer-events:none}
.ew-dlg-box{pointer-events:auto;width:min(760px,100%);max-height:62vh;overflow:auto;padding:16px 18px;box-sizing:border-box;display:flex;flex-direction:column;gap:10px;text-align:left}
.ew-dlg-who{font:800 13px system-ui;letter-spacing:.16em;color:#f2c49d;text-transform:uppercase}
.ew-dlg-text{font:16px/1.5 system-ui;color:#eef6f8}
.ew-dlg-choices{display:flex;flex-direction:column;gap:8px}
.ew-dlg-choices .ew-btn{min-width:0;width:100%;text-align:left;font-size:15px;min-height:44px;padding:10px 14px}
.ew-dlg-choices .ew-btn[disabled]{opacity:.45;cursor:not-allowed}
.ew-dlg-hint{display:block;font:italic 12px system-ui;opacity:.7;margin-top:2px}
.ew-trk{position:absolute;left:max(10px,env(safe-area-inset-left,0px));top:calc(max(10px,env(safe-area-inset-top,0px)) + 54px);z-index:24;max-width:min(280px,46vw);padding:8px 10px;display:none;flex-direction:column;gap:4px;font:12px/1.35 system-ui;color:#eef6f8;pointer-events:none}
.ew-trk b{font-size:12px;letter-spacing:.06em;color:#f2c49d}
.ew-trk .ew-trk-row{display:flex;gap:6px;flex-wrap:wrap;pointer-events:auto}
.ew-trk .ew-btn{min-width:44px;min-height:44px;padding:6px 10px;font-size:12px}
.ew-trk-flash{color:#9fe3b0;font-weight:700}
/* Touch screens: sit below the button rows (one row in landscape, two in portrait) so it never covers them. */
@media(pointer:coarse){.ew-trk{top:calc(max(10px,env(safe-area-inset-top,0px)) + 106px)}}
@media(pointer:coarse) and (orientation:portrait){.ew-trk{top:calc(max(10px,env(safe-area-inset-top,0px)) + 156px)}}`;

const REMOTE_WAIT_MS = 6000;

/**
 * Narrative layer module: persists dialogue/encounter state, runs the daily story tick and companion upkeep, posts
 * discoveries and story moments to Communications, shows the branching-dialogue panel and a compact mission/companion
 * tracker (all touch targets are at least 44px). In co-op every story mutation is host-authoritative; on guests this
 * module only renders state and sends validated requests.
 */
export class NarrativeModule implements GameModule {
  readonly id = 'narrative';
  readonly dependsOn = ['civilization', 'save', 'ui', 'world', 'player', 'input', 'game'] as const;
  readonly optional = true;
  private ctx!: GameContext;
  private system!: NarrativeSystem;
  private root!: HTMLElement; private box!: HTMLElement; private tracker!: HTMLElement; private style!: HTMLStyleElement;
  private open = false;
  private lastDay = -1; private lastTrackerKey = '';
  private flash: { text: string; until: number } | null = null;
  private remote: { npc: string; view: DialogueView | null; awaitingSince: number | null } | null = null;
  private offs: Array<() => void> = [];

  init(ctx: GameContext): void {
    this.ctx = ctx;
    const civ = ctx.services.get(CivilizationWorldToken);
    const world = ctx.services.get(Tokens.World);
    const player = ctx.services.get(Tokens.Player);
    const mp = () => ctx.services.tryGet(MultiplayerToken);
    const vitals = () => ctx.services.tryGet(GameplayApiToken)?.vitals;
    this.system = new NarrativeSystem(civ, {
      hour: () => world.clock.hour,
      player: () => ({ ...player.position }),
      authoritative: () => mp()?.role !== 'guest',
      actorPosition: (actor) => {
        const m = mp();
        if (!m || actor === m.localId) return { ...player.position };
        const peer = m.remotePeers?.().find((p) => p.id === actor);
        return peer ? { x: peer.x, y: player.position.y, z: peer.z } : null;
      },
      remoteActors: () => (mp()?.role === 'host' ? (mp()?.remotePeers?.() ?? []).map((p) => ({ id: p.id, position: { x: p.x, y: player.position.y, z: p.z } })) : []),
      vitals: () => { const s = vitals()?.state; return s && !s.dead ? { health: s.health, hunger: s.hunger, thirst: s.thirst } : null; },
      applyVitals: (d) => { vitals()?.applyConsumable({ ...(d.health ? { health: d.health } : {}), ...(d.hunger ? { hunger: d.hunger } : {}), ...(d.thirst ? { thirst: d.thirst } : {}) }); },
      announce: (kind, title, text) => {
        ctx.services.tryGet(CommsToken)?.post({ kind, title, text, priority: kind === 'discovery' ? 'high' : 'normal' });
        if (kind === 'discovery') this.flash = { text: title, until: performance.now() + 6000 };
      },
      warn: (m) => ctx.log.warn(m),
    });
    const saveable: Saveable = {
      saveId: 'narrative', saveVersion: NARRATIVE_SAVE_VERSION,
      serialize: () => this.system.serialize(),
      deserialize: (data) => { const r = this.system.restore(data); if (!r.ok) ctx.log.warn(`narrative save ignored (${r.reason}); story state reset`); },
      reset: () => this.system.reset(),
    };
    ctx.services.get(Tokens.Save).register(saveable);

    const router: NarrativeRouter = {
      active: () => { const m = mp(); return !!m && m.role === 'guest' && m.connected; },
      send: (op, id, arg) => mp()?.requestAction(id, { type: 'narrative', op, id, arg }, { ...player.position }) ?? false,
    };
    const service: NarrativeService = {
      system: this.system, router,
      openConversation: (id) => this.openConversation(id),
      openReflection: () => this.openReflection(),
      currentView: () => (this.remote ? this.remote.view : this.system.dialogue.view()),
      acceptQuest: (id) => (router.active() ? router.send('quest-accept', id, '') : civ.acceptQuest(id)),
      chooseQuest: (id, choice) => (router.active() ? router.send('quest-choose', id, choice) : civ.chooseQuest(id, choice).ok),
      showRemoteView: (v) => this.showRemoteView(v),
      tracker: () => this.trackerInfo(),
    };
    ctx.services.register(NarrativeToken, service);
    this.offs.push(ctx.events.on('story:siteDiscovered' as never, ((e: { id: string }) => { this.system.onSiteDiscovered(e.id); }) as never) as () => void);
    this.offs.push(ctx.events.on('coop:peerLeft' as never, ((e: { id: string }) => { this.system.dropActor(e.id); }) as never) as () => void);
    this.buildUi(ctx.services.get(Tokens.Ui).root);
  }

  // ---- UI ---------------------------------------------------------------------
  private buildUi(parent: HTMLElement): void {
    this.style = document.createElement('style'); this.style.textContent = CSS; document.head.append(this.style);
    this.root = document.createElement('div'); this.root.className = 'ew-dlg';
    this.box = document.createElement('section'); this.box.className = 'ew-panel ew-dlg-box';
    this.root.append(this.box);
    this.tracker = document.createElement('aside'); this.tracker.className = 'ew-panel ew-trk'; this.tracker.setAttribute('aria-label', 'Mission and companions');
    parent.append(this.root, this.tracker);
  }

  private svc(): NarrativeService { return this.ctx.services.get(NarrativeToken); }
  private guestMode(): boolean { return this.svc().router?.active() ?? false; }

  private lock(): void {
    if (this.open) return;
    this.open = true;
    this.ctx.services.get(Tokens.Player).lockControls('dialogue');
    this.ctx.services.get(Tokens.Input).setGameplayEnabled(false);
    if (document.pointerLockElement) document.exitPointerLock();
    this.root.style.display = 'flex';
  }

  private openConversation(villagerId: string): boolean {
    if (!this.system.canConverse(villagerId)) return false;
    if (this.guestMode()) {
      this.remote = { npc: villagerId, view: null, awaitingSince: performance.now() };
      if (!this.svc().router?.send('begin', villagerId, '')) { this.remote = null; return false; }
      this.lock(); this.renderWaiting();
      return true;
    }
    const view = this.system.startConversation(villagerId);
    if (!view) return false;
    this.lock(); this.render(view);
    return true;
  }

  private openReflection(): boolean {
    if (this.open) return false;
    if (this.guestMode()) {
      this.remote = { npc: 'kairo', view: null, awaitingSince: performance.now() };
      if (!this.svc().router?.send('begin', 'kairo', '')) { this.remote = null; return false; }
      this.lock(); this.renderWaiting();
      return true;
    }
    const view = this.system.startReflection();
    if (!view) return false;
    this.lock(); this.render(view);
    return true;
  }

  private showRemoteView(view: DialogueView | null): void {
    if (!this.remote) return; // never render a conversation this guest did not ask for
    this.remote.awaitingSince = null;
    if (!view || view.ended) { this.close(); return; }
    this.remote.view = view;
    this.render(view);
  }

  private close(): void {
    const wasRemote = this.remote;
    if (wasRemote && this.guestMode()) this.svc().router?.send('end', wasRemote.npc, '');
    this.remote = null;
    if (!this.open) return;
    this.open = false;
    this.system.endConversation();
    this.root.style.display = 'none';
    this.ctx.services.get(Tokens.Player).unlockControls('dialogue');
    this.ctx.services.get(Tokens.Input).setGameplayEnabled(true);
  }

  private renderWaiting(): void {
    this.box.replaceChildren();
    const t = document.createElement('div'); t.className = 'ew-dlg-text'; t.textContent = 'Waiting for the host…';
    const b = document.createElement('button'); b.type = 'button'; b.className = 'ew-btn'; b.textContent = 'Cancel'; b.addEventListener('click', () => this.close());
    this.box.append(t, b);
  }

  private render(view: DialogueView | null): void {
    if (!view || view.ended) { this.close(); return; }
    this.box.replaceChildren();
    const who = document.createElement('div'); who.className = 'ew-dlg-who'; who.textContent = view.speaker;
    const text = document.createElement('div'); text.className = 'ew-dlg-text'; text.textContent = view.text;
    const list = document.createElement('div'); list.className = 'ew-dlg-choices';
    const waiting = this.remote?.awaitingSince != null;
    for (const c of view.choices) {
      const b = document.createElement('button'); b.type = 'button'; b.className = 'ew-btn'; b.disabled = !c.available || waiting;
      b.textContent = c.text;
      if (c.hint) { const h = document.createElement('span'); h.className = 'ew-dlg-hint'; h.textContent = c.hint; b.append(h); }
      b.addEventListener('click', () => this.pick(view, c.id));
      list.append(b);
    }
    this.box.append(who, text, list);
  }

  private pick(view: DialogueView, choiceId: string): void {
    if (this.remote) {
      if (this.remote.awaitingSince != null) return; // one request in flight at a time
      this.remote.awaitingSince = performance.now();
      if (!this.svc().router?.send('choose', this.remote.npc, `${view.rev}:${choiceId}`)) { this.remote.awaitingSince = null; return; }
      this.render(view);
      return;
    }
    this.render(this.system.choose(choiceId));
  }

  // ---- tracker --------------------------------------------------------------------
  private trackerInfo(): TrackerInfo {
    const civ = this.ctx.services.get(CivilizationWorldToken);
    const journal = civ.journal().filter((q) => q.status === 'active');
    // Prefer the story arcs over generated tasks so the tracker follows the narrative.
    const q = journal.find((x) => x.category === 'main') ?? journal.find((x) => /^(arc_|mystery_|side_)/.test(x.id)) ?? journal[0];
    const goal = q?.objectives.find((o) => !o.done && !o.optional);
    return {
      title: q?.title ?? null, goal: goal ? goal.text : q?.awaitingChoice ? 'A decision is waiting in your journal' : null,
      progress: goal ? `${goal.progress}/${goal.target}` : null, awaitingChoice: q?.awaitingChoice ?? false,
      companions: this.system.companions().map((s) => PROFILE_BY_STORY.get(s)?.name ?? s),
    };
  }

  private renderTracker(): void {
    const info = this.trackerInfo();
    const flashing = !!this.flash && performance.now() < this.flash.until;
    const canReflect = this.ctx.services.get(CivilizationWorldToken).view.hasFlag('found_hearthstone'); // Kairo's memories begin at the Humming Stone
    const key = JSON.stringify([info, flashing ? this.flash?.text : '', this.guestMode(), canReflect]);
    if (key === this.lastTrackerKey) return;
    this.lastTrackerKey = key;
    const t = this.tracker; t.replaceChildren();
    if (!info.title && !info.companions.length && !flashing && !canReflect) { t.style.display = 'none'; return; }
    t.style.display = 'flex';
    if (flashing && this.flash) { const d = document.createElement('div'); d.className = 'ew-trk-flash'; d.textContent = `★ ${this.flash.text}`; t.append(d); }
    if (info.title) {
      const h = document.createElement('b'); h.textContent = info.title.toUpperCase(); t.append(h);
      if (info.goal) { const g = document.createElement('div'); g.textContent = info.progress && info.progress !== '0/1' ? `${info.goal} (${info.progress})` : info.goal; t.append(g); }
    }
    if (info.companions.length) { const c = document.createElement('div'); c.textContent = `With you: ${info.companions.join(', ')}`; t.append(c); }
    const row = document.createElement('div'); row.className = 'ew-trk-row';
    const reflect = document.createElement('button'); reflect.type = 'button'; reflect.className = 'ew-btn'; reflect.textContent = 'Reflect'; reflect.title = 'Think about what Kairo remembers';
    reflect.addEventListener('click', () => { this.openReflection(); });
    row.append(reflect);
    for (const name of info.companions) {
      const story = [...PROFILE_BY_STORY.values()].find((p) => p.name === name)?.story;
      if (!story) continue;
      const b = document.createElement('button'); b.type = 'button'; b.className = 'ew-btn'; b.textContent = `Send ${name} home`;
      b.addEventListener('click', () => { if (this.guestMode()) this.svc().router?.send('companion-off', story, ''); else this.system.setCompanion(story, false); });
      row.append(b);
    }
    t.append(row);
  }

  fixedUpdate(dt: number): void {
    const input = this.ctx.services.get(Tokens.Input);
    if (this.open && (input.wasPressed('pause') || this.ctx.services.get(Tokens.Game).phase !== 'playing')) this.close();
    // A host that never answers must not trap the guest in a dialog.
    if (this.remote?.awaitingSince != null && performance.now() - this.remote.awaitingSince > REMOTE_WAIT_MS) {
      if (this.remote.view) { this.remote.awaitingSince = null; this.render(this.remote.view); } else this.close();
    }
    this.system.update(dt);
    const day = this.ctx.services.get(CivilizationWorldToken).civ.day;
    if (day !== this.lastDay) { this.lastDay = day; this.system.dailyTick(); }
    this.renderTracker();
  }

  dispose(): void {
    this.close();
    for (const off of this.offs.splice(0)) off();
    this.system.dispose();
    this.root.remove(); this.tracker.remove(); this.style.remove();
    this.ctx.services.unregister(NarrativeToken);
  }
}
