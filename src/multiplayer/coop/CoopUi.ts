import { inviteLink } from '../inviteLink';
import type { CoopApi, PlayerRow } from './CoopApi';
import { MARKER_COLOR, MARKER_LABEL } from './Markers';
import { MARKER_KINDS, type MarkerKind } from '../DuoProtocol';

type TabId = 'session' | 'players' | 'missions' | 'voice' | 'friends';
const TABS: ReadonlyArray<[TabId, string]> = [['session', 'SESSION'], ['players', 'PLAYERS'], ['missions', 'MISSIONS & PINGS'], ['voice', 'VOICE & AUDIO'], ['friends', 'FRIENDS']];

type Child = Node | string | null | undefined | false;
function h<K extends keyof HTMLElementTagNameMap>(tag: K, props: Partial<Record<string, unknown>> = {}, ...children: Child[]): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v === undefined || v === null || v === false) continue;
    if (k === 'class') el.className = String(v);
    else if (k === 'style') el.style.cssText = String(v);
    else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2).toLowerCase(), v as EventListener);
    else if (k in el) (el as unknown as Record<string, unknown>)[k] = v;
    else el.setAttribute(k, String(v));
  }
  for (const c of children) if (c !== null && c !== undefined && c !== false) el.append(c instanceof Node ? c : document.createTextNode(c));
  return el;
}
const btn = (label: string, onClick: () => void, cls = ''): HTMLButtonElement => h('button', { type: 'button', class: `ew-btn ${cls}`.trim(), onClick }, label);
const hex = (c: number): string => `#${c.toString(16).padStart(6, '0')}`;
const stop = (e: Event): void => e.stopPropagation();

const CSS = `
.ew-coop{position:absolute;inset:0;z-index:50;display:none;align-items:center;justify-content:center;padding:12px;box-sizing:border-box;background:linear-gradient(135deg,rgba(5,9,13,.97),rgba(20,26,28,.95));pointer-events:auto}
.ew-coop.open{display:flex}
.ew-coop-panel{width:min(980px,100%);max-height:100%;overflow:auto;padding:clamp(14px,2.6vw,26px);box-sizing:border-box;text-align:left;display:flex;flex-direction:column;gap:12px;border-color:rgba(226,150,100,.45)}
.ew-coop h1{margin:0;color:#f2c49d;font:800 clamp(22px,4.5vw,34px) system-ui;letter-spacing:.07em}
.ew-coop h3{margin:0 0 6px;font:800 12px system-ui;letter-spacing:.14em;color:#9fe3ee}
.ew-coop p,.ew-coop .note{margin:0;color:rgba(243,233,216,.78);font-size:13px;line-height:1.55}
.ew-coop .dim{color:rgba(243,233,216,.52);font-size:11px}
.ew-coop .status{padding:10px 12px;border:1px solid rgba(255,255,255,.16);border-radius:8px;color:#f0c39c;font:700 13px system-ui;letter-spacing:.06em}
.ew-coop .status.ok{border-color:rgba(120,220,140,.65)}.ew-coop .status.bad{border-color:rgba(240,100,80,.75)}
.ew-coop .tabs{display:flex;flex-wrap:wrap;gap:6px}
.ew-coop .ew-btn{min-width:0;min-height:38px;padding:8px 12px;font-size:12px}
.ew-coop .tabs .ew-btn.on{background:rgba(25,150,175,.65)}
.ew-coop .grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,340px),1fr));gap:12px}
.ew-coop .card{padding:12px;background:rgba(0,0,0,.26);border:1px solid rgba(255,255,255,.08);border-radius:10px;display:flex;flex-direction:column;gap:8px}
.ew-coop .row{display:flex;flex-wrap:wrap;gap:8px;align-items:center}
.ew-coop input[type=text],.ew-coop input:not([type]),.ew-coop select,.ew-coop textarea{background:rgba(255,255,255,.07);color:#f3e9d8;border:1px solid rgba(255,255,255,.2);border-radius:6px;padding:8px 10px;font:13px system-ui;box-sizing:border-box;max-width:100%}
.ew-coop textarea{width:100%;min-height:84px;resize:vertical;font:11px ui-monospace,monospace}
.ew-coop input[type=range]{width:min(220px,100%)}
.ew-coop table{border-collapse:collapse;width:100%;font-size:13px}.ew-coop td,.ew-coop th{padding:6px 8px;text-align:left;border-bottom:1px solid rgba(255,255,255,.08)}
.ew-coop th{font:700 10px system-ui;letter-spacing:.12em;color:rgba(243,233,216,.55)}
.ew-coop .dot{display:inline-block;width:10px;height:10px;border-radius:50%;margin-right:6px;vertical-align:middle;border:1px solid rgba(255,255,255,.5)}
.ew-coop .bar{height:9px;background:rgba(255,255,255,.1);border-radius:5px;overflow:hidden}.ew-coop .bar>i{display:block;height:100%;background:linear-gradient(90deg,#3fb0c4,#8be0a0)}
.ew-coop .pill{display:inline-block;padding:2px 8px;border-radius:999px;font:700 10px system-ui;letter-spacing:.08em;background:rgba(255,255,255,.1)}
.ew-coop .pill.good{background:rgba(70,170,100,.4)}.ew-coop .pill.warn{background:rgba(220,150,60,.4)}.ew-coop .pill.bad{background:rgba(220,80,70,.4)}
.ew-hud{position:absolute;top:max(48px,calc(env(safe-area-inset-top,0px) + 12px));right:max(12px,env(safe-area-inset-right,0px));z-index:45;display:none;flex-direction:column;gap:5px;align-items:flex-end;pointer-events:none}
.ew-hud.on{display:flex}
.ew-chip{display:flex;gap:6px;align-items:center;padding:4px 9px;border-radius:999px;background:rgba(7,12,18,.74);border:1px solid rgba(255,255,255,.16);font:700 11px system-ui;color:#eef6f8;letter-spacing:.04em}
.ew-chip.talk{border-color:#78e08f;box-shadow:0 0 0 2px rgba(120,224,143,.35)}
.ew-chip .m{opacity:.8}
.ew-hud-btns{display:flex;gap:5px;pointer-events:auto}
.ew-hud-btns .ew-btn{min-width:0;min-height:30px;padding:4px 10px;font-size:12px;border-radius:999px}
.ew-hud-btns .ew-btn.live{background:rgba(60,170,90,.7)}.ew-hud-btns .ew-btn.off{background:rgba(120,120,120,.5)}.ew-hud-btns .ew-btn.mut{background:rgba(190,70,60,.7)}
.ew-chat{position:absolute;left:max(12px,env(safe-area-inset-left,0px));bottom:max(52px,calc(env(safe-area-inset-bottom,0px) + 40px));z-index:44;display:none;flex-direction:column;gap:3px;max-width:min(440px,72vw);pointer-events:none}
.ew-chat.on{display:flex}
.ew-chat .l{padding:3px 9px;border-radius:6px;background:rgba(7,12,18,.7);font:13px/1.35 system-ui;color:#eef6f8;transition:opacity .6s}
.ew-chat .l b{color:var(--c,#f2c49d)}
.ew-chat .l.old{opacity:0}
.ew-chat-box{display:none;pointer-events:auto;margin-top:4px}.ew-chat-box.on{display:flex;gap:6px}
.ew-chat-box input{flex:1;background:rgba(7,12,18,.92);color:#fff;border:1px solid rgba(255,255,255,.35);border-radius:8px;padding:8px 10px;font:14px system-ui}
`;

/** All cooperative UI: lobby/session panel, in-game HUD (players, voice, ping), chat. Built once, updated by signature. */
export class CoopUi {
  private readonly style = h('style', {}, CSS);
  private readonly screen = h('div', { class: 'ew-coop' });
  private readonly body = h('div', { class: 'body' });
  private readonly statusBox = h('div', { class: 'status' });
  private readonly tabsBar = h('div', { class: 'tabs' });
  private readonly hud = h('div', { class: 'ew-hud' });
  private readonly hudChips = h('div', { style: 'display:flex;flex-direction:column;gap:5px;align-items:flex-end' });
  private readonly chatBox = h('div', { class: 'ew-chat' });
  private readonly chatLines = h('div', { style: 'display:flex;flex-direction:column;gap:3px' });
  private readonly chatForm = h('div', { class: 'ew-chat-box' });
  private readonly chatInput = h('input', { type: 'text', maxLength: 240, placeholder: 'Message your party…  (Enter to send, Esc to close)' });
  private tab: TabId = 'session';
  private opened = false;
  private chatIsOpen = false;
  private sigs = new Map<string, string>();
  private offChange: () => void;
  private dirty = true;
  private lastRender = 0;
  private micButton!: HTMLButtonElement;
  private lastChatCount = 0;
  private chatFade = 0;
  // Persistent session-tab elements (so typing is never interrupted by re-renders).
  private sessionRoot: HTMLElement | null = null;
  private serverInput!: HTMLInputElement;
  private nameInput!: HTMLInputElement;
  private seedInput!: HTMLInputElement;
  private roomCodeInput!: HTMLInputElement;
  private hostOffer!: HTMLTextAreaElement;
  private guestOffer!: HTMLTextAreaElement;
  private guestAnswer!: HTMLTextAreaElement;
  private hostAnswer!: HTMLTextAreaElement;
  private dyn!: HTMLElement;

  constructor(private readonly api: CoopApi, root: HTMLElement) {
    document.head.append(this.style);
    const panel = h('section', { class: 'ew-panel ew-coop-panel' },
      h('h1', {}, 'CO-OP · VOICE · FRIENDS'), this.statusBox, this.tabsBar, this.body);
    this.screen.append(panel);
    for (const [id, label] of TABS) this.tabsBar.append(btn(label, () => this.setTab(id), id === this.tab ? 'on' : ''));
    this.screen.addEventListener('keydown', stop);
    this.screen.addEventListener('keyup', stop);

    // HUD
    this.micButton = btn('🎤', () => this.toggleMic(), 'off');
    const hudBtns = h('div', { class: 'ew-hud-btns' }, this.micButton, btn('💬', () => this.openChat()), btn('📍', () => this.api.placePing()), btn('CO-OP', () => this.toggle()));
    this.hud.append(this.hudChips, hudBtns);
    this.chatInput.addEventListener('keydown', (e) => {
      e.stopPropagation();
      if (e.key === 'Enter') { const text = this.chatInput.value; this.chatInput.value = ''; this.closeChat(); if (text.trim()) this.api.sendChat(text); }
      else if (e.key === 'Escape') { this.chatInput.value = ''; this.closeChat(); }
    });
    this.chatInput.addEventListener('keyup', stop);
    this.chatForm.append(this.chatInput);
    this.chatBox.append(this.chatLines, this.chatForm);
    root.append(this.screen, this.hud, this.chatBox);
    this.offChange = api.onChange(() => { this.dirty = true; });
  }

  get isOpen(): boolean { return this.opened; }
  get chatOpen(): boolean { return this.chatIsOpen; }

  open(tab?: TabId): void {
    if (tab) this.setTab(tab, false);
    this.opened = true;
    this.screen.classList.add('open');
    this.api.lockUi('coop-panel');
    if (this.api.getSignaling() === null && this.api.serverUrl && this.api.phase === 'menu') this.api.connectServer();
    this.dirty = true;
    this.render(true);
  }
  close(): void {
    this.opened = false;
    this.screen.classList.remove('open');
    this.api.unlockUi('coop-panel');
  }
  toggle(): void { if (this.opened) this.close(); else this.open(); }

  openChat(): void {
    if (!this.api.sessionActive) { this.api.toast('Chat is available inside a co-op session. Press . for the co-op panel.', 'info'); return; }
    if (this.chatIsOpen) return;
    this.chatIsOpen = true;
    this.chatBox.classList.add('on'); // a hidden container cannot take focus, and update() would only show it next frame
    this.chatForm.classList.add('on');
    this.api.lockUi('coop-chat');
    this.chatFade = performance.now() + 60_000;
    this.refreshChat();
    this.chatInput.focus(); // synchronous: keys typed before a deferred focus go to the game instead
  }
  private closeChat(): void {
    if (!this.chatIsOpen) return;
    this.chatIsOpen = false;
    this.chatForm.classList.remove('on');
    this.chatInput.blur();
    this.api.unlockUi('coop-chat');
    this.chatFade = performance.now() + 8000;
  }

  private setTab(tab: TabId, render = true): void {
    this.tab = tab;
    [...this.tabsBar.children].forEach((el, i) => el.classList.toggle('on', TABS[i]?.[0] === tab));
    this.sigs.delete('body');
    if (render) this.render(true);
  }

  private async toggleMic(): Promise<void> {
    const v = this.api.voice;
    this.api.audio?.unlock();
    if (v.mic === 'off') await v.enableMic(); else v.toggleMute();
    this.dirty = true;
  }

  /** Called every frame by the module: cheap signature checks decide whether to touch the DOM. */
  update(): void {
    const playing = this.api.phase === 'playing';
    this.hud.classList.toggle('on', playing && this.api.sessionActive);
    const now = performance.now();
    if (playing && this.api.sessionActive) this.updateHud();
    const showChat = playing && this.api.sessionActive;
    this.chatBox.classList.toggle('on', showChat && (this.chatIsOpen || now < this.chatFade || this.api.chat.length > this.lastChatCount));
    if (this.api.chat.length !== this.lastChatCount) {
      this.lastChatCount = this.api.chat.length;
      this.chatFade = Math.max(this.chatFade, now + 9000);
      this.refreshChat();
    }
    if (this.chatBox.classList.contains('on')) for (const l of this.chatLines.children) (l as HTMLElement).classList.toggle('old', !this.chatIsOpen && now > this.chatFade);
    if (this.dirty && now - this.lastRender > 120) { this.dirty = false; this.lastRender = now; this.render(false); }
  }

  private refreshChat(): void {
    this.chatLines.replaceChildren(...this.api.chat.slice(-6).map((c) => h('div', { class: 'l', style: `--c:${c.self ? '#9fe3ee' : '#f2c49d'}` }, h('b', {}, `${c.name}: `), c.text)));
  }

  private updateHud(): void {
    const players = this.api.players();
    const sig = players.map((p) => `${p.id}${p.speaking}${p.mic}${p.rtt ?? ''}`).join('|') + this.api.voice.mic + this.api.voice.localSpeaking;
    if (this.sigs.get('hud') === sig) return;
    this.sigs.set('hud', sig);
    this.hudChips.replaceChildren(...players.map((p) => h('div', { class: `ew-chip${p.speaking ? ' talk' : ''}` },
      h('span', { class: 'dot', style: `background:${hex(p.color)}` }), p.name, h('span', { class: 'm' }, p.mic === 'live' ? '🎤' : p.mic === 'muted' ? '🔇' : ''), p.rtt !== null && !p.self ? h('span', { class: 'm' }, `${p.rtt}ms`) : null)));
    const mic = this.api.voice.mic;
    this.micButton.className = `ew-btn ${mic === 'live' ? 'live' : mic === 'muted' ? 'mut' : 'off'}`;
    this.micButton.title = mic === 'off' ? 'Enable microphone (hold apostrophe for push-to-talk)' : mic === 'muted' ? 'Muted — click to unmute' : 'Live — click to mute';
  }

  // ---------- Rendering ----------
  private render(force: boolean): void {
    const status = this.api.status;
    const cls = status === 'connected' ? 'ok' : status === 'failed' ? 'bad' : '';
    const labels: Record<string, string> = { offline: 'OFFLINE', connecting: 'CONNECTING', connected: 'CONNECTED', reconnecting: 'RECONNECTING', disconnected: 'DISCONNECTED', failed: 'CONNECTION FAILED' };
    this.statusBox.className = `status ${cls}`;
    this.statusBox.textContent = `${labels[status] ?? status} · ${this.api.statusDetail}`;
    if (!this.opened && !force) return;
    switch (this.tab) {
      case 'session': this.renderSession(); break;
      case 'players': this.renderIf('players', JSON.stringify(this.api.players()), () => this.playersTab()); break;
      case 'missions': this.renderIf('missions', JSON.stringify([this.api.missions(), this.api.markers(), this.api.markerKind]), () => this.missionsTab()); break;
      case 'voice': this.renderIf('voice', this.voiceSig(), () => this.voiceTab()); break;
      case 'friends': this.renderIf('friends', JSON.stringify([this.api.getSignaling()?.friends, this.api.getSignaling()?.state, this.api.getSignaling()?.invites, this.api.getSignaling()?.room?.code, this.api.phase]), () => this.friendsTab()); break;
    }
  }

  private renderIf(_key: string, sig: string, build: () => HTMLElement): void {
    const full = `${this.tab}:${sig}`;
    if (this.sigs.get('body') === full) return;
    this.sigs.set('body', full);
    this.sessionRoot?.remove();
    this.body.replaceChildren(build());
  }

  // ---- Session tab (persistent DOM) ----
  private renderSession(): void {
    if (!this.sessionRoot) this.buildSession();
    if (this.sigs.get('body') !== 'session') { this.sigs.set('body', 'session'); this.body.replaceChildren(this.sessionRoot as HTMLElement); }
    const s = this.api.getSignaling();
    const sig = JSON.stringify([s?.state, s?.profile?.profileId, s?.room, this.api.role, this.api.status, this.api.phase, this.api.forceRelay, this.api.serverUrl, this.api.net.list().map((p) => [p.id, p.state])]);
    if (this.sigs.get('dyn') === sig) return;
    this.sigs.set('dyn', sig);
    this.dyn.replaceChildren(this.sessionDynamic());
    if (document.activeElement !== this.serverInput) this.serverInput.value = this.api.serverUrl ?? '';
  }

  private buildSession(): void {
    const a = this.api;
    this.nameInput = h('input', { type: 'text', maxLength: 18, placeholder: 'Display name', value: a.profileName, onInput: () => { a.profileName = this.nameInput.value.trim().replace(/\s+/g, ' ').slice(0, 18) || 'Wayfarer'; try { localStorage.setItem('emberwake.profile.name', a.profileName); } catch { /* ignore */ } a.getSignaling()?.updateProfile(a.profileName, 0x46534d); } });
    this.seedInput = h('input', { type: 'text', maxLength: 32, placeholder: 'World seed (optional, host)', value: a.seedText, onInput: () => { a.seedText = this.seedInput.value; } });
    this.serverInput = h('input', { type: 'text', placeholder: 'wss://your-server.example/ws  (blank = none)', style: 'min-width:min(320px,100%)', value: a.serverUrl ?? '' });
    this.roomCodeInput = h('input', { type: 'text', maxLength: 7, placeholder: 'ROOM CODE', style: 'width:130px;letter-spacing:.2em;text-transform:uppercase' });
    this.hostOffer = h('textarea', { placeholder: 'Host invitation appears here', spellcheck: false, readOnly: true });
    this.guestOffer = h('textarea', { placeholder: 'Paste the host invitation here', spellcheck: false });
    this.guestAnswer = h('textarea', { placeholder: 'Guest answer appears here', spellcheck: false, readOnly: true });
    this.hostAnswer = h('textarea', { placeholder: 'Paste the guest answer here', spellcheck: false });
    this.dyn = h('div', { style: 'display:flex;flex-direction:column;gap:10px' });
    const copy = (get: () => string): void => { void this.copy(get()); };

    const identity = h('div', { class: 'card' }, h('h3', {}, 'YOU'), h('div', { class: 'row' }, this.nameInput, this.seedInput),
      h('p', { class: 'dim' }, 'Offline single-player always works. Co-op, voice and friends are optional and only start when you choose them.'));

    const server = h('div', { class: 'card' }, h('h3', {}, 'ONLINE ROOMS · SELF-HOSTED SERVER'),
      h('p', {}, 'Rooms, invitations and friends use a small free server you run yourself (server/ in this project: node server/index.mjs). Game data still flows peer-to-peer.'),
      h('div', { class: 'row' }, this.serverInput,
        btn('Save & connect', () => { const url = a.setServerUrl(this.serverInput.value); if (this.serverInput.value.trim() && !url) { a.toast('That is not a valid server address.', 'warning'); return; } if (url) a.connectServer(); }),
        btn('Disconnect', () => a.disconnectServer())),
      h('div', { class: 'row' }, this.roomCodeInput,
        btn('Join room', () => { a.joinRoom(this.roomCodeInput.value); }),
        btn('Host a room', () => { a.hostRoom({ maxPlayers: 4, public: false }); }),
        btn('Host public room', () => { a.hostRoom({ maxPlayers: 4, public: true }); }),
        btn('Browse public rooms', () => { a.getSignaling()?.listRooms(); this.sigs.delete('rooms'); })));

    const direct = h('div', { class: 'card' }, h('h3', {}, 'DIRECT LINK · NO SERVER'),
      h('p', {}, 'Copy/paste connection text between two browsers. Works on a LAN or the internet without any backend. Repeat to invite up to three guests.'),
      h('div', { class: 'row' },
        btn('Create host invitation', () => { void a.hostManual().then((t) => { this.hostOffer.value = t; this.hostAnswer.value = ''; }).catch((e) => a.toast(String(e instanceof Error ? e.message : e), 'warning')); }),
        btn('Apply guest answer', () => { void a.applyManualAnswer(this.hostAnswer.value).catch((e) => a.toast(String(e instanceof Error ? e.message : e), 'warning')); }),
        btn('Join with host invitation', () => { void a.joinManual(this.guestOffer.value).then((t) => { this.guestAnswer.value = t; }).catch((e) => a.toast(String(e instanceof Error ? e.message : e), 'warning')); })),
      h('div', { class: 'grid' },
        h('label', {}, h('h3', {}, 'HOST · COPY INVITATION'), this.hostOffer, btn('Copy', () => copy(() => this.hostOffer.value))),
        h('label', {}, h('h3', {}, 'GUEST · PASTE INVITATION'), this.guestOffer),
        h('label', {}, h('h3', {}, 'GUEST · COPY ANSWER'), this.guestAnswer, btn('Copy', () => copy(() => this.guestAnswer.value))),
        h('label', {}, h('h3', {}, 'HOST · PASTE ANSWER'), this.hostAnswer)));

    const iceArea = h('textarea', { placeholder: '[{"urls":"turn:turn.example.org:3478","username":"user","credential":"secret"}]', spellcheck: false, value: a.customIceJson });
    const relayBox = h('input', { type: 'checkbox', checked: a.forceRelay, onChange: () => a.setForceRelay(relayBox.checked) });
    const advanced = h('details', { class: 'card' }, h('summary', {}, 'Advanced network options'),
      h('p', {}, 'Strict NATs may need a TURN relay. Add your own (for example coturn) here; it is stored only in this browser. Without one, rooms automatically fall back to relaying game data through the room server (voice needs a direct WebRTC link).'),
      iceArea, h('div', { class: 'row' }, btn('Save ICE servers', () => { const err = a.setCustomIce(iceArea.value); a.toast(err ?? 'ICE servers saved.', err ? 'warning' : 'success'); }),
        h('label', { class: 'row' }, relayBox, 'Always use the room data relay (test fallback)')));

    this.sessionRoot = h('div', { style: 'display:flex;flex-direction:column;gap:12px' }, this.dyn, identity, server, direct, advanced);
  }

  private sessionDynamic(): HTMLElement {
    const a = this.api;
    const s = a.getSignaling();
    const serverLine = !a.serverUrl ? 'No server configured. Use a direct link, or enter your server address below.'
      : !s ? `Server: ${a.serverUrl} · not connected.` : `Server: ${s.url} · ${s.state}${s.state === 'online' && s.profile ? ` · you are ${s.profile.name}` : s.detail ? ` — ${s.detail}` : ''}`;
    const items: Array<HTMLElement | null> = [h('p', { class: 'dim' }, serverLine)];
    const room = s?.room;
    if (room && a.net.mode === 'room') {
      items.push(h('div', { class: 'card' }, h('h3', {}, `ROOM ${room.code}`),
        h('div', { class: 'row' }, btn('Copy room code', () => { void this.copy(room.code); }), btn('Copy invite link', () => { void this.copy(inviteLink(location.href, room.code)); }), h('span', { class: 'pill' }, `${room.members.length}/${room.maxPlayers} players`), h('span', { class: 'pill' }, room.state === 'playing' ? 'IN PLAY' : 'LOBBY'),
          h('span', { class: 'pill' }, room.public ? 'PUBLIC' : 'PRIVATE')),
        h('p', {}, room.members.map((m) => `${m.name}${m.isHost ? ' (host)' : ''}${m.connected ? '' : ' — reconnecting'}`).join(' · '))));
    }
    const actions = h('div', { class: 'row' });
    if (a.role === 'host' && a.phase === 'menu') actions.append(btn('Start shared journey', () => a.startSharedJourney(), 'on'));
    if (a.sessionActive) actions.append(btn('Leave session', () => a.leave()));
    actions.append(btn('Close', () => this.close()));
    items.push(actions);
    const rooms = this.roomsList();
    if (rooms) items.push(rooms);
    return h('div', { style: 'display:flex;flex-direction:column;gap:10px' }, ...items);
  }

  private roomsList(): HTMLElement | null {
    const s = this.api.getSignaling();
    if (!s || !this.listedRooms.length) return null;
    return h('div', { class: 'card' }, h('h3', {}, 'PUBLIC ROOMS'), ...this.listedRooms.map((r) => h('div', { class: 'row' },
      h('span', {}, `${r.name} · ${r.players}/${r.maxPlayers} · host ${r.host}`), btn('Join', () => { this.api.joinRoom(r.code); }))));
  }
  private listedRooms: Array<{ code: string; name: string; players: number; maxPlayers: number; host: string }> = [];
  setRooms(list: Array<{ code: string; name: string; players: number; maxPlayers: number; host: string }>): void { this.listedRooms = list; this.sigs.delete('dyn'); this.dirty = true; }

  // ---- Players ----
  private playersTab(): HTMLElement {
    const rows = this.api.players();
    if (!rows.length) return h('p', {}, 'You are playing solo. Create a room or invitation (Session tab) and your party will appear here.');
    const host = this.api.role === 'host';
    const linkLabel = (p: PlayerRow): string => p.link === 'local' ? 'this device' : p.link === 'webrtc' ? 'WebRTC · direct' : p.link === 'relay' ? 'room relay' : 'via host';
    return h('div', { class: 'card' }, h('table', {}, h('thead', {}, h('tr', {}, ...['PLAYER', 'ROLE', 'LINK', 'PING', 'VOICE', ''].map((t) => h('th', {}, t)))),
      h('tbody', {}, ...rows.map((p) => h('tr', {},
        h('td', {}, h('span', { class: 'dot', style: `background:${hex(p.color)}` }), p.name + (p.self ? ' (you)' : '')),
        h('td', {}, p.role), h('td', {}, linkLabel(p)), h('td', {}, p.rtt === null ? '—' : `${p.rtt} ms`),
        h('td', {}, p.mic === 'off' ? 'off' : p.mic === 'muted' ? 'muted' : p.speaking ? 'speaking' : 'live'),
        h('td', {}, host && !p.self ? btn('Remove', () => this.api.kick(p.id)) : null))))));
  }

  // ---- Missions & pings ----
  private missionsTab(): HTMLElement {
    const missions = this.api.missions();
    const cards = missions.length ? missions.map((m) => h('div', { class: 'card' },
      h('div', { class: 'row' }, h('h3', { style: 'margin:0' }, m.title), h('span', { class: `pill ${m.status === 'completed' ? 'good' : ''}` }, m.status === 'completed' ? 'DONE' : `${m.progress}/${m.target}`)),
      h('p', {}, m.description),
      h('div', { class: 'bar' }, h('i', { style: `width:${Math.round((m.progress / m.target) * 100)}%` })),
      h('p', { class: 'dim' }, Object.entries(m.contributions).map(([id, n]) => `${this.api.nameOf(id)}: ${n}`).join(' · ') || 'No contributions yet.'),
      h('p', { class: 'dim' }, `Reward: ${m.reward.map((r) => `${r.count} ${r.itemId.replace(/_/g, ' ')}`).join(', ')}`)))
      : [h('p', {}, this.api.sessionActive ? 'The host will assign cooperative missions as soon as a second player is connected.' : 'Cooperative missions appear while you are in a session. Story missions live in the Journal (J).')];
    const kinds = h('div', { class: 'row' }, ...MARKER_KINDS.map((k: MarkerKind) => btn(MARKER_LABEL[k], () => this.api.setMarkerKind(k), this.api.markerKind === k ? 'on' : '')));
    const markers = this.api.markers();
    return h('div', { style: 'display:flex;flex-direction:column;gap:10px' }, h('h3', {}, 'SHARED MISSIONS'), ...cards,
      h('h3', {}, 'PINGS · SHARED DISCOVERIES (/)'), h('p', {}, 'Press / in the world to ping what you are looking at. A resource node becomes a shared resource marker everyone can see.'), kinds,
      ...(markers.length ? markers.map((m) => h('div', { class: 'row' }, h('span', { class: 'dot', style: `background:${MARKER_COLOR[m.kind]}` }), `${m.label} · ${m.ownerName}`, btn('Remove', () => this.api.removeMarker(m.id)))) : [h('p', { class: 'dim' }, 'No markers placed.')]));
  }

  // ---- Voice & audio ----
  private voiceSig(): string {
    const v = this.api.voice;
    const a = this.api.audio?.engine.settings;
    return JSON.stringify([v.mic, v.permission, v.error, v.pushToTalk, v.channel, v.inputDevices.map((d) => d.deviceId), v.outputDevices.map((d) => d.deviceId), v.inputDeviceId, v.outputDeviceId, v.peerStates().map((p) => [p.id, p.link, p.mic]), a?.muted, a?.npcSpeech, this.api.status]);
  }

  private voiceTab(): HTMLElement {
    const v = this.api.voice;
    const sup = v.support();
    const engine = this.api.audio?.engine;
    const state = (ok: boolean, yes: string, no: string): HTMLElement => h('span', { class: `pill ${ok ? 'good' : 'bad'}` }, ok ? yes : no);
    const permission = { unknown: 'not requested', prompt: 'waiting for you…', granted: 'granted', denied: 'denied', unsupported: 'unsupported', error: 'error' }[v.permission];
    const sel = (devices: MediaDeviceInfo[], current: string, onPick: (id: string) => void, disabled: boolean): HTMLSelectElement => {
      const s = h('select', { disabled }, h('option', { value: '' }, 'System default'), ...devices.map((d, i) => h('option', { value: d.deviceId, selected: d.deviceId === current }, d.label || `Device ${i + 1}`)));
      s.addEventListener('change', () => onPick(s.value));
      return s;
    };
    const status = h('div', { class: 'card' }, h('h3', {}, 'WHAT WORKS ON THIS DEVICE'),
      h('div', { class: 'row' }, state(sup.webrtc, 'WebRTC', 'No WebRTC'), state(sup.getUserMedia && sup.secure, 'Microphone capture', sup.secure ? 'No microphone API' : 'Needs HTTPS/localhost'), state(sup.setSinkId, 'Output selection', 'Output follows system'), h('span', { class: 'pill' }, `Mic permission: ${permission}`)),
      v.error ? h('p', { class: 'note', style: 'color:#f0a090' }, v.error) : null,
      h('p', { class: 'dim' }, 'Voice is real peer-to-peer WebRTC audio inside a co-op session. Game audio lowers automatically while someone speaks. If a direct link cannot be made on your network, voice is unavailable (add a TURN server under Session → Advanced); the game keeps working.'));
    const controls = h('div', { class: 'card' }, h('h3', {}, 'MICROPHONE'),
      h('div', { class: 'row' },
        btn(v.mic === 'off' ? 'Enable microphone' : 'Turn microphone off', () => { this.api.audio?.unlock(); if (v.mic === 'off') void v.enableMic(); else v.disableMic(); }),
        btn(v.muted ? 'Unmute' : 'Mute', () => { v.toggleMute(); }, v.muted ? 'on' : ''),
        h('label', { class: 'row' }, h('input', { type: 'checkbox', checked: v.pushToTalk, onChange: (e: Event) => v.setPushToTalk((e.target as HTMLInputElement).checked) }), 'Push-to-talk (hold apostrophe key)')),
      h('div', { class: 'row' }, h('span', {}, 'Speak to:'),
        btn('Whole party', () => v.setChannel('party'), v.channel === 'party' ? 'on' : ''), btn('Nearby only', () => v.setChannel('near'), v.channel === 'near' ? 'on' : '')),
      h('div', { class: 'row' }, h('span', {}, 'Input:'), sel(v.inputDevices, v.inputDeviceId, (id) => { void v.setInputDevice(id); }, !sup.getUserMedia),
        h('span', {}, 'Output:'), sel(v.outputDevices, v.outputDeviceId, (id) => { void v.setOutputDevice(id); }, !sup.setSinkId)),
      h('div', { class: 'row' }, h('span', {}, 'Voice volume'), h('input', { type: 'range', min: 0, max: 100, value: Math.round(v.outputVolume * 100), onInput: (e: Event) => v.setOutputVolume(Number((e.target as HTMLInputElement).value) / 100) })));
    const peers = v.peerStates();
    const links = h('div', { class: 'card' }, h('h3', {}, 'VOICE LINKS'), ...(peers.length ? peers.map((p) => h('div', { class: 'row' },
      h('span', {}, this.api.nameOf(p.id)), h('span', { class: `pill ${p.link === 'connected' ? 'good' : p.link === 'failed' ? 'bad' : 'warn'}` }, p.link.toUpperCase()), h('span', { class: 'dim' }, p.mic === 'live' ? 'mic live' : p.mic === 'muted' ? 'muted' : 'no mic')))
      : [h('p', { class: 'dim' }, this.api.sessionActive ? 'Waiting for voice links to the other players…' : 'Voice links appear once you are in a session.')]));
    const slider = (label: string, bus: 'master' | 'music' | 'sfx' | 'ui'): HTMLElement => h('div', { class: 'row' }, h('span', { style: 'width:110px' }, label),
      h('input', { type: 'range', min: 0, max: 100, value: Math.round((engine?.settings[bus] ?? 0) * 100), disabled: !engine, onInput: (e: Event) => { engine?.unlock(); engine?.setVolume(bus, Number((e.target as HTMLInputElement).value) / 100); } }));
    const audio = h('div', { class: 'card' }, h('h3', {}, 'GAME AUDIO'),
      slider('Master', 'master'), slider('Music & ambience', 'music'), slider('Effects', 'sfx'), slider('Interface & alerts', 'ui'),
      h('div', { class: 'row' }, btn(engine?.settings.muted ? 'Unmute game audio' : 'Mute game audio', () => { engine?.unlock(); engine?.setMuted(!engine.settings.muted); this.sigs.delete('body'); this.dirty = true; }),
        h('label', { class: 'row' }, h('input', { type: 'checkbox', checked: engine?.settings.npcSpeech ?? false, onChange: (e: Event) => engine?.setNpcSpeech((e.target as HTMLInputElement).checked) }), 'Read NPC dialogue aloud (browser speech)')),
      btn('Test sound', () => { engine?.unlock(); engine?.playCue('discovery'); }));
    return h('div', { class: 'grid' }, status, controls, links, audio);
  }

  // ---- Friends ----
  private friendsTab(): HTMLElement {
    const a = this.api;
    const s = a.getSignaling();
    if (!s || !s.isOnline) {
      return h('div', { class: 'card' }, h('h3', {}, 'FRIENDS NEED A SERVER'),
        h('p', {}, 'Friends, invitations and online status are provided by the optional self-hosted cooperative server. Nothing here is simulated: without a server there are no friends to show.'),
        btn(a.serverUrl ? 'Connect to server' : 'Set up a server (Session tab)', () => { if (a.serverUrl) a.connectServer(); else this.setTab('session'); }));
    }
    const f = s.friends;
    const codeBox = h('input', { type: 'text', placeholder: 'FRIEND-CODE', maxLength: 9, style: 'width:150px;letter-spacing:.15em;text-transform:uppercase' });
    const mine = h('div', { class: 'card' }, h('h3', {}, 'YOUR FRIEND CODE'),
      h('div', { class: 'row' }, h('b', { style: 'font:800 20px ui-monospace,monospace;letter-spacing:.15em' }, f?.friendCode ?? s.profile?.friendCode ?? '…'), btn('Copy', () => { void this.copy(f?.friendCode ?? s.profile?.friendCode ?? ''); })),
      h('div', { class: 'row' }, codeBox, btn('Add friend', () => { if (codeBox.value.trim()) { s.requestFriend(codeBox.value); codeBox.value = ''; } })),
      h('p', { class: 'dim' }, 'Share your code; your friend enters it to send a request. Only friends can see when you are online or invite you.'));
    const inRoom = a.net.mode === 'room' && Boolean(s.room);
    const friends = h('div', { class: 'card' }, h('h3', {}, `FRIENDS (${f?.friends.length ?? 0})`),
      ...(f && f.friends.length ? f.friends.map((fr) => h('div', { class: 'row' }, h('span', { class: 'dot', style: `background:${hex(fr.color)}` }), fr.name,
        h('span', { class: `pill ${fr.online ? 'good' : ''}` }, fr.online ? 'ONLINE' : 'OFFLINE'),
        fr.online && inRoom ? btn('Invite', () => a.inviteFriend(fr.profileId)) : null,
        fr.roomCode && a.phase === 'menu' && !inRoom ? btn('Join their room', () => { a.joinRoom(fr.roomCode as string); }) : null,
        btn('Remove', () => s.removeFriend(fr.profileId)))) : [h('p', { class: 'dim' }, 'No friends yet.')]));
    const incoming = f?.incoming.length ? h('div', { class: 'card' }, h('h3', {}, 'REQUESTS'), ...f.incoming.map((p) => h('div', { class: 'row' }, p.name, btn('Accept', () => s.acceptFriend(p.profileId)), btn('Decline', () => s.declineFriend(p.profileId))))) : null;
    const outgoing = f?.outgoing.length ? h('p', { class: 'dim' }, `Waiting for: ${f.outgoing.map((p) => p.name).join(', ')}`) : null;
    const invites = s.invites.length ? h('div', { class: 'card' }, h('h3', {}, 'INVITATIONS'), ...s.invites.map((i) => h('div', { class: 'row' }, `${i.from.name} · ${i.roomName || 'room'} (${i.code})`,
      a.phase === 'menu' ? btn('Join', () => { s.dismissInvite(i.code); a.joinRoom(i.code); }) : h('span', { class: 'dim' }, 'Return to the title menu to join'), btn('Dismiss', () => { s.dismissInvite(i.code); this.sigs.delete('body'); this.dirty = true; })))) : null;
    return h('div', { class: 'grid' }, mine, friends, incoming, outgoing, invites);
  }

  private async copy(value: string): Promise<void> {
    if (!value.trim()) { this.api.toast('Nothing to copy yet.', 'warning'); return; }
    try { await navigator.clipboard.writeText(value); this.api.toast('Copied.', 'success'); } catch { this.api.toast('Automatic copy is unavailable. Select the text and copy it manually.', 'info'); }
  }

  dispose(): void {
    this.offChange();
    this.close();
    this.closeChat();
    this.screen.remove(); this.hud.remove(); this.chatBox.remove(); this.style.remove();
  }
}
