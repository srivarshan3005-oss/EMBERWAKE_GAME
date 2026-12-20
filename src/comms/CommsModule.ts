import { PLAYER_ID, CivilizationWorldToken } from '@/civilization';
import { createToken } from '@/core/ServiceRegistry';
import { GameplayApiToken } from '@/gameplay/FoundationGameplayModule';
import { ClimateServiceToken } from '@/world/ClimateModule';
import type { FrameInfo, GameContext, GameModule } from '@/shared/contracts/module';
import type { Interactable } from '@/shared/contracts/interaction';
import { Tokens } from '@/shared/tokens';
import { COMMS_EVENTS, Deduper, draftForEvent, toMessage, type CommsDraft, type CommsLookup } from './CommsRules';
import { conversation, type DialogueVillager, type DialogueWorld } from './Dialogue';
import type { CommsKind, CommsMessage } from './types';

declare module '@/shared/events' {
  interface GameEvents {
    /** Every message that reaches the player (local or received from the session host). */
    'comms:message': { message: CommsMessage; local: boolean };
    /** Emitted by any system that revives or recruits a person (e.g. a future revival mechanic). */
    'humanity:revived': { npcId?: string; name?: string };
    'comms:openLog': Record<string, never>;
    /** Topic of the NPC line currently being presented, used for the player's contextual reaction. */
    'comms:npcDialogue': { villagerId: string; topic: string };
  }
}

export interface CommsService {
  /** Create and show a message locally; when `broadcast` is true and a broadcaster is set (co-op host) it is also sent to players. */
  post(draft: CommsDraft, opts?: { broadcast?: boolean }): CommsMessage;
  /** Show a message produced elsewhere (the session host). */
  receive(message: CommsMessage): void;
  history(): readonly CommsMessage[];
  readonly unread: number;
  markRead(): void;
  /** Set by the co-op session on the host so world announcements reach every player. */
  setBroadcaster(fn: ((message: CommsMessage) => void) | null): void;
  /** Effect of talking to an NPC (relationship growth, cooldown-limited). Returns true if it applied. */
  applyTalk(npcId: string): boolean;
}
export const CommsToken = createToken<CommsService>('CommsService');

const MAX_HISTORY = 120;
const FEED_VISIBLE = 5;
const FEED_MS = 9000;
const PERSONAL_EVENTS = new Set(['player:died', 'vitals:critical', 'player:regionChanged']);
const KIND_LABEL: Record<CommsKind, string> = {
  npc: 'PEOPLE', settlement: 'SETTLEMENT', research: 'RESEARCH', mission: 'MISSIONS', revival: 'REVIVAL', discovery: 'DISCOVERY',
  community: 'COMMUNITY', trade: 'TRADE', diplomacy: 'DIPLOMACY', event: 'EVENTS', system: 'SYSTEM', chat: 'CHAT',
};
const KIND_COLOR: Record<CommsKind, string> = {
  npc: '#f2c49d', settlement: '#9fd8a6', research: '#86c8f0', mission: '#f0d27a', revival: '#d9a6f0', discovery: '#7de0d0',
  community: '#e8e0cc', trade: '#c9b17a', diplomacy: '#e8a0a0', event: '#ff9a6a', system: '#c8c8c8', chat: '#ffffff',
};
const TALK_COOLDOWN_MS = 15_000;

/**
 * Humanity communication: turns real simulation events into messages from the people of the world, lets the player
 * speak with villagers (dialogue composed from their actual state), keeps a searchable log and shows a fading feed.
 * Works completely offline; the co-op layer only adds delivery to other players.
 */
export class CommsModule implements GameModule {
  readonly id = 'comms';
  readonly dependsOn = ['ui', 'world', 'player', 'input', 'interaction', 'civilization', 'gameplay', 'climate'] as const;

  private ctx!: GameContext;
  private readonly log: CommsMessage[] = [];
  private unreadCount = 0;
  private broadcaster: ((m: CommsMessage) => void) | null = null;
  private readonly dedupe = new Deduper();
  private readonly talkAt = new Map<string, number>();
  private readonly pick = new Map<string, number>();
  private feed!: HTMLElement;
  private panel!: HTMLElement;
  private list!: HTMLElement;
  private badge!: HTMLButtonElement;
  private filter: CommsKind | 'all' = 'all';
  private panelOpen = false;
  private counter = 0;
  private lastResearch: string | undefined;
  private readonly offs: Array<() => void> = [];
  private feedItems: Array<{ el: HTMLElement; until: number }> = [];
  private style!: HTMLStyleElement;

  init(ctx: GameContext): void {
    this.ctx = ctx;
    const ui = ctx.services.get(Tokens.Ui);
    ctx.services.register(CommsToken, this.service());
    ctx.services.get(Tokens.Input).bind('comms', ['Comma']);
    this.buildUi(ui.root);

    const look = this.lookup();
    const bus = ctx.events as unknown as { on: (t: string, h: (p: unknown) => void) => () => void };
    for (const type of COMMS_EVENTS) {
      this.offs.push(bus.on(type, (payload) => {
        if (type === 'research:completed') this.lastResearch = String((payload as { techId?: string }).techId ?? '');
        const draft = draftForEvent(type, payload, look);
        if (!draft) return;
        if (!this.dedupe.allow(`${draft.kind}|${draft.title}|${draft.text}`, performance.now())) return;
        this.post(draft, { broadcast: !PERSONAL_EVENTS.has(type) });
      }));
    }
    this.offs.push(ctx.events.on('comms:openLog', () => this.togglePanel(true)));
    this.offs.push(ctx.events.on('game:phaseChanged', ({ to }) => { if (to !== 'playing') this.feed.style.display = 'none'; else this.feed.style.display = 'flex'; }));

    // Villagers are people you can talk to: they appear as interactables near the player.
    this.offs.push(ctx.services.get(Tokens.Interaction).registerProvider({
      id: 'comms-npc-dialogue',
      collect: (origin, radius, out) => {
        const civ = ctx.services.tryGet(CivilizationWorldToken);
        if (!civ) return;
        const max = Math.min(radius, 4);
        for (const v of civ.civ.villagers.list()) {
          const d = Math.hypot(v.position.x - origin.x, v.position.z - origin.z);
          if (d > max) continue;
          out.push(this.interactableFor(v.id, v.name, v.position));
        }
      },
    }));
  }

  private interactableFor(id: string, name: string, position: { x: number; y: number; z: number }): Interactable {
    return { id: `npc:${id}`, position, radius: 3.6, prompt: `Talk to ${name}`, priority: 3, onInteract: () => this.talk(id) };
  }

  private lookup(): CommsLookup {
    const ctx = this.ctx;
    return {
      villagerName: (id) => ctx.services.tryGet(CivilizationWorldToken)?.civ.villagers.get(id)?.name,
      techName: (id) => ctx.services.tryGet(GameplayApiToken)?.science.getTech(id)?.name,
      blueprintName: (id) => ctx.services.tryGet(GameplayApiToken)?.construction.getBlueprint(id)?.name,
      tribeName: (id) => {
        const t = ctx.services.tryGet(CivilizationWorldToken)?.civ.snapshot().tribes.find((x) => x.id === id);
        return t?.name;
      },
    };
  }

  private service(): CommsService {
    // eslint-disable-next-line @typescript-eslint/no-this-alias
    const self = this;
    return {
      post: (draft, opts) => this.post(draft, opts),
      receive: (message) => this.show(message, false),
      history: () => this.log,
      get unread() { return self.unreadCount; },
      markRead: () => this.markRead(),
      setBroadcaster: (fn) => { this.broadcaster = fn; },
      applyTalk: (npcId) => this.applyTalk(npcId),
    };
  }

  post(draft: CommsDraft, opts: { broadcast?: boolean } = {}): CommsMessage {
    const message = toMessage(draft, `${Date.now().toString(36)}-${(++this.counter).toString(36)}-${Math.random().toString(36).slice(2, 6)}`, Date.now());
    this.show(message, true);
    if (opts.broadcast !== false && this.broadcaster) this.broadcaster(message);
    return message;
  }

  private show(message: CommsMessage, local: boolean): void {
    if (this.log.some((m) => m.id === message.id)) return;
    this.log.push(message);
    if (this.log.length > MAX_HISTORY) this.log.shift();
    if (!this.panelOpen) { this.unreadCount++; this.updateBadge(); }
    this.addFeed(message);
    if (this.panelOpen) this.renderList();
    this.ctx.events.emit('comms:message', { message, local });
  }

  // ---------- NPC conversation ----------
  private talk(villagerId: string): void {
    const civ = this.ctx.services.get(CivilizationWorldToken);
    const v = civ.civ.villagers.get(villagerId);
    if (!v) return;
    const player = this.ctx.services.get(Tokens.Player);
    const world = this.ctx.services.get(Tokens.World);
    const climate = this.ctx.services.tryGet(ClimateServiceToken);
    const journal = civ.journal().filter((j) => j.status === 'available' || j.status === 'active').map((j) => j.title);
    const dv: DialogueVillager = { id: v.id, name: v.name, job: v.job, traits: v.traits, needs: { ...v.needs }, storyId: v.storyId };
    const bond = civ.civ.villagers.relationships.label(PLAYER_ID, v.id);
    const dw: DialogueWorld = {
      hour: world.clock.hour, raining: climate?.getAt(player.position).isRaining ?? false, population: civ.civ.villagers.population,
      bond, openQuestTitles: journal, companions: this.companionCount?.() ?? 0, recentResearch: this.lastResearch,
    };
    const n = (this.pick.get(v.id) ?? 0) + 1;
    this.pick.set(v.id, n);
    const lines = conversation(dv, dw, n + Math.floor(world.clock.hour));
    const expressiveLine = lines.find((line) => line.topic === 'mission' || line.topic === 'research') ?? lines[0];
    if (expressiveLine) this.ctx.events.emit('comms:npcDialogue', { villagerId: v.id, topic: expressiveLine.topic });
    lines.forEach((line, i) => {
      setTimeout(() => this.post({ kind: 'npc', title: v.name, text: line.text, source: v.name, priority: 'normal' }, { broadcast: false }), i * 900);
    });
    // In co-op the session layer routes this to the host (the guest's own copy of the world is replicated).
    if (!this.talkRouter?.(v.id)) this.applyTalk(v.id);
  }

  /** Set by the co-op layer: returns true if it forwarded the talk effect to the host. */
  talkRouter: ((npcId: string) => boolean) | null = null;
  /** Set by the co-op layer: number of other players in the session. */
  companionCount: (() => number) | null = null;

  private applyTalk(npcId: string): boolean {
    const now = performance.now();
    if (now - (this.talkAt.get(npcId) ?? -1e9) < TALK_COOLDOWN_MS) return false;
    const civ = this.ctx.services.tryGet(CivilizationWorldToken);
    const v = civ?.civ.villagers.get(npcId);
    if (!civ || !v) return false;
    this.talkAt.set(npcId, now);
    civ.civ.villagers.relationships.adjust(PLAYER_ID, npcId, v.traits.includes('sociable') ? 3 : 2, 1);
    return true;
  }

  // ---------- UI ----------
  private buildUi(root: HTMLElement): void {
    this.style = document.createElement('style');
    this.style.textContent = `
.ew-comms-feed{position:absolute;left:max(12px,env(safe-area-inset-left,0px));bottom:max(210px,28vh);display:flex;flex-direction:column;gap:6px;max-width:min(420px,70vw);pointer-events:none;z-index:15}
.ew-comms-item{padding:7px 11px;border-left:3px solid var(--k,#fff);background:rgba(7,12,18,.78);border-radius:8px;font:13px/1.4 system-ui;color:#eef6f8;animation:ewcomms .35s ease-out;box-shadow:0 4px 14px rgba(0,0,0,.35)}
.ew-comms-item b{display:block;font:800 10px system-ui;letter-spacing:.14em;color:var(--k,#fff);margin-bottom:2px}
.ew-comms-item.high{box-shadow:0 0 0 1px var(--k,#fff),0 4px 16px rgba(0,0,0,.4)}
@media(max-width:600px){.ew-comms-feed{left:8px;bottom:calc(170px + env(safe-area-inset-bottom,0px));max-width:min(54vw,220px);max-height:96px;overflow:hidden;gap:4px}.ew-comms-item{padding:5px 7px;font-size:10px;line-height:1.25;max-height:48px;overflow:hidden}.ew-comms-item b{font-size:8px;margin-bottom:1px}}
@keyframes ewcomms{from{opacity:0;transform:translateX(-12px)}to{opacity:1;transform:none}}
.ew-comms-panel{position:absolute;inset:0;z-index:48;display:none;align-items:center;justify-content:center;background:rgba(3,7,12,.88);pointer-events:auto;padding:14px;box-sizing:border-box}
.ew-comms-box{width:min(720px,100%);max-height:100%;display:flex;flex-direction:column;gap:10px;padding:18px;box-sizing:border-box}
.ew-comms-box h2{margin:0;font:800 20px system-ui;letter-spacing:.12em;color:#9fe3ee}
.ew-comms-tabs{display:flex;flex-wrap:wrap;gap:6px}
.ew-comms-tabs .ew-btn{min-width:0;min-height:34px;padding:6px 10px;font-size:11px;letter-spacing:.08em}
.ew-comms-tabs .ew-btn.on{background:rgba(25,150,175,.65)}
.ew-comms-list{overflow:auto;display:flex;flex-direction:column;gap:6px;min-height:120px;max-height:56vh;text-align:left}
.ew-comms-row{padding:8px 10px;border-left:3px solid var(--k,#fff);background:rgba(255,255,255,.04);border-radius:6px;font:13px/1.45 system-ui}
.ew-comms-row b{font:800 10px system-ui;letter-spacing:.14em;color:var(--k,#fff)}
.ew-comms-row i{float:right;font-style:normal;opacity:.5;font-size:11px}
.ew-comms-badge{position:absolute;right:max(12px,env(safe-area-inset-right,0px));bottom:max(12px,env(safe-area-inset-bottom,0px));display:none;pointer-events:auto;min-width:0;min-height:32px;padding:5px 10px;font-size:11px;letter-spacing:.1em;z-index:16}
`;
    document.head.append(this.style);
    this.feed = document.createElement('div');
    this.feed.className = 'ew-comms-feed';
    this.feed.style.display = 'none';
    this.panel = document.createElement('div');
    this.panel.className = 'ew-comms-panel';
    const box = document.createElement('section');
    box.className = 'ew-panel ew-comms-box';
    const title = document.createElement('h2');
    title.textContent = 'COMMUNICATIONS';
    const tabs = document.createElement('div');
    tabs.className = 'ew-comms-tabs';
    const kinds: Array<CommsKind | 'all'> = ['all', 'npc', 'settlement', 'research', 'mission', 'revival', 'discovery', 'community', 'event', 'trade', 'diplomacy', 'chat', 'system'];
    for (const k of kinds) {
      const b = document.createElement('button');
      b.type = 'button'; b.className = 'ew-btn'; b.textContent = k === 'all' ? 'ALL' : KIND_LABEL[k];
      b.addEventListener('click', () => { this.filter = k; for (const x of tabs.children) x.classList.remove('on'); b.classList.add('on'); this.renderList(); });
      if (k === 'all') b.classList.add('on');
      tabs.append(b);
    }
    this.list = document.createElement('div');
    this.list.className = 'ew-comms-list';
    const close = document.createElement('button');
    close.type = 'button'; close.className = 'ew-btn'; close.textContent = 'Close (,)';
    close.addEventListener('click', () => this.togglePanel(false));
    box.append(title, tabs, this.list, close);
    this.panel.append(box);
    this.badge = document.createElement('button');
    this.badge.type = 'button';
    this.badge.className = 'ew-btn ew-comms-badge';
    this.badge.addEventListener('click', () => this.togglePanel(true));
    root.append(this.feed, this.panel, this.badge);
  }

  private addFeed(m: CommsMessage): void {
    if (m.priority === 'low' && m.kind !== 'npc') return; // low-priority items live in the log only
    const el = document.createElement('div');
    el.className = `ew-comms-item ${m.priority}`;
    el.style.setProperty('--k', KIND_COLOR[m.kind]);
    const head = document.createElement('b');
    head.textContent = m.source ? m.source.toUpperCase() : `${KIND_LABEL[m.kind]} · ${m.title.toUpperCase()}`;
    const body = document.createElement('span');
    body.textContent = m.text;
    el.append(head, body);
    this.feed.append(el);
    this.feedItems.push({ el, until: performance.now() + FEED_MS + m.text.length * 25 });
    while (this.feedItems.length > FEED_VISIBLE) this.feedItems.shift()?.el.remove();
  }

  private updateBadge(): void {
    this.badge.style.display = this.unreadCount > 0 && !this.panelOpen && this.ctx.services.get(Tokens.Game).phase === 'playing' ? 'block' : 'none';
    this.badge.textContent = `✉ ${Math.min(99, this.unreadCount)} · U`;
  }

  private renderList(): void {
    this.list.replaceChildren();
    const items = this.log.filter((m) => this.filter === 'all' || m.kind === this.filter).slice(-60).reverse();
    if (!items.length) {
      const empty = document.createElement('div');
      empty.className = 'ew-comms-row';
      empty.textContent = 'Nothing here yet. News, research, missions and conversations will gather in this log as the world changes.';
      this.list.append(empty);
      return;
    }
    for (const m of items) {
      const row = document.createElement('div');
      row.className = 'ew-comms-row';
      row.style.setProperty('--k', KIND_COLOR[m.kind]);
      const head = document.createElement('b');
      head.textContent = `${m.source ?? KIND_LABEL[m.kind]} · ${m.title}`.toUpperCase();
      const time = document.createElement('i');
      time.textContent = new Date(m.ts).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
      const body = document.createElement('div');
      body.textContent = m.text;
      row.append(time, head, body);
      this.list.append(row);
    }
  }

  private markRead(): void { this.unreadCount = 0; this.updateBadge(); }

  private togglePanel(open?: boolean): void {
    const next = open ?? !this.panelOpen;
    if (next === this.panelOpen) return;
    this.panelOpen = next;
    const input = this.ctx.services.get(Tokens.Input);
    const player = this.ctx.services.get(Tokens.Player);
    this.panel.style.display = next ? 'flex' : 'none';
    if (next) { this.renderList(); this.markRead(); player.lockControls('comms'); input.setGameplayEnabled(false); if (document.pointerLockElement) document.exitPointerLock(); }
    else { player.unlockControls('comms'); input.setGameplayEnabled(true); }
  }

  update(frame: FrameInfo): void {
    void frame;
    const now = performance.now();
    while (this.feedItems.length && (this.feedItems[0] as { until: number }).until < now) this.feedItems.shift()?.el.remove();
    const input = this.ctx.services.get(Tokens.Input);
    const playing = this.ctx.services.get(Tokens.Game).phase === 'playing';
    if (this.panelOpen) {
      if (input.wasPressed('pause') || input.wasPressed('comms') || !playing) this.togglePanel(false);
      return;
    }
    if (playing && input.wasPressed('comms')) this.togglePanel(true);
  }

  dispose(): void {
    for (const off of this.offs) off();
    this.offs.length = 0;
    if (this.panelOpen) this.togglePanel(false);
    this.feed.remove(); this.panel.remove(); this.badge.remove(); this.style.remove();
    this.ctx.services.unregister(CommsToken);
  }
}
