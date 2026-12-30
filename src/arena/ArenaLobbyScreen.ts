import type { IGameFlow, FlowScreen, IProfileService } from '@/shared/contracts/flow';
import type { EventBus } from '@/core/EventBus';
import type { GameEvents } from '@/shared/events';
import { CHARACTERS } from '@/shared/lore';
import type { CharacterId } from '@/shared/types';
import { BUNDLES, HEROES, HUD_PRESET_COUNT, MAP_THEMES, TEAM_MODES, hudCssVars, type ArenaStore, type Hero, type MapTheme } from './arenaData';
import { createCharacterPreview, type CharacterPreview, type HairStyle } from '@/game/CharacterPreview';
import { companionArt, heroFigure, heroPortrait, icon } from './heroArt';

type View = 'home' | 'heroes' | 'maps' | 'bundles' | 'hud';

export interface LobbyDeps {
  root: HTMLElement;
  store: ArenaStore;
  profile: IProfileService;
  events: EventBus<GameEvents>;
  applyHud(): void;
  startMatch(): void;
}

function mapThumb(m: MapTheme): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = 150; c.height = 100;
  const g = c.getContext('2d');
  if (!g) return c;
  let s = m.seed >>> 0;
  const rnd = (): number => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296);
  const fog = `#${m.fog.toString(16).padStart(6, '0')}`;
  g.fillStyle = '#16303f'; g.fillRect(0, 0, 150, 100);
  g.fillStyle = fog; g.globalAlpha = .85;
  g.beginPath();
  for (let a = 0; a <= 24; a++) { const t = (a / 24) * Math.PI * 2; const r = 34 + rnd() * 16; const x = 75 + Math.cos(t) * r * 1.5; const y = 50 + Math.sin(t) * r; if (a) g.lineTo(x, y); else g.moveTo(x, y); }
  g.fill(); g.globalAlpha = 1;
  g.strokeStyle = m.accent; g.lineWidth = 1; g.globalAlpha = .5;
  for (let i = 0; i < 6; i++) { g.beginPath(); g.moveTo(rnd() * 150, rnd() * 100); g.lineTo(rnd() * 150, rnd() * 100); g.stroke(); }
  g.globalAlpha = 1; g.fillStyle = '#fff';
  for (let i = 0; i < 7; i++) g.fillRect(30 + rnd() * 90, 20 + rnd() * 60, 3, 3);
  return c;
}

/** Free-Fire-style battle lobby: profile bar, side menu, hero stage, squad slots, mode and a big START button. */
export class ArenaLobbyScreen implements FlowScreen {
  private readonly el = document.createElement('div');
  private view: View = 'home';
  private heroPick = '';
  private stage!: HTMLElement;
  private toastEl = document.createElement('div');
  private toastTimer: ReturnType<typeof setTimeout> | undefined;

  constructor(private readonly d: LobbyDeps) {
    this.el.className = 'ar-lobby ew-screen';
    d.root.appendChild(this.el);
  }

  show(): void {
    this.heroPick = this.d.store.state.heroId;
    this.view = 'home';
    this.el.style.display = 'block';
    this.render();
  }
  hide(): void { this.el.style.display = 'none'; this.disposePreview(); }

  private preview: CharacterPreview | null = null;
  private disposePreview(): void { this.preview?.dispose(); this.preview = null; }
  private static readonly HAIR: Record<string, HairStyle> = { short: 'short', long: 'long', spiky: 'swept', bun: 'tied', hood: 'short' };
  private is3d(): boolean { try { return localStorage.getItem('emberwake.lobby3d.v1') === '1'; } catch { return false; } }
  private set3d(on: boolean): void { try { localStorage.setItem('emberwake.lobby3d.v1', on ? '1' : '0'); } catch { /* storage unavailable: the choice just won't persist */ } }

  private h<K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', html = ''): HTMLElementTagNameMap[K] {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (html) e.innerHTML = html;
    return e;
  }
  private btn(cls: string, html: string, run: () => void, label?: string): HTMLButtonElement {
    const b = this.h('button', cls, html);
    b.type = 'button';
    if (label) b.setAttribute('aria-label', label);
    b.addEventListener('click', run);
    return b;
  }
  private toast(msg: string): void {
    this.toastEl.textContent = msg;
    this.toastEl.style.display = 'block';
    clearTimeout(this.toastTimer);
    this.toastTimer = setTimeout(() => (this.toastEl.style.display = 'none'), 2200);
  }
  private go(v: View): void { this.view = this.view === v ? 'home' : v; this.render(); }

  private render(): void {
    this.disposePreview();
    const { store } = this.d;
    const st = store.state;
    const hero = store.hero;
    this.el.replaceChildren();
    // top bar
    const top = this.h('div', 'ar-top');
    const ava = this.h('div', 'ar-ava', heroPortrait(hero)); ava.classList.add('ar-hero');
    const badge = this.h('div', 'ar-badge');
    const identity = this.h('div');
    const profileName = this.h('b');
    profileName.textContent = this.d.profile.name;
    const heroLine = this.h('small');
    heroLine.textContent = `${hero.name} · ${st.mapId.replace(/_/g, ' ')}`;
    identity.append(profileName, heroLine);
    badge.append(ava, identity);
    top.append(badge, this.h('div', 'ar-pill ar-title', 'BATTLE LOBBY'), this.h('div', 'ar-spacer'),
      this.h('div', 'ar-pill ar-gold', `<i></i>${st.gold.toLocaleString()}`), this.h('div', 'ar-pill ar-gem', `<i></i>${st.gems}`));
    // side menu
    const left = this.h('div', 'ar-left');
    const side = (v: View, ic: string, text: string): void => {
      const b = this.btn(`ar-side${this.view === v ? ' on' : ''}`, `${icon(ic)}<span>${text}</span>`, () => this.go(v), text);
      left.appendChild(b);
    };
    side('heroes', 'stone', 'HEROES'); side('maps', 'map', 'MAPS'); side('bundles', 'bag', 'BUNDLES'); side('hud', 'fire', 'HUD');
    // stage
    this.stage = this.h('div', 'ar-stage');
    const fig = this.h('div', 'ar-fig ar-hero', heroFigure(hero));
    fig.style.setProperty('--stone', '0');
    const pet = this.h('div', 'ar-pet', companionArt(hero.accent));
    this.stage.append(fig, pet);
    const name = this.h('div', 'ar-name', `${hero.name.toUpperCase()} <em>${hero.perkName}</em>`);
    const tog = this.h('div', 'ar-statebtn');
    // Opt-in interactive 3D view (same avatar as gameplay). Falls back to the illustration if WebGL is unavailable.
    const hex = (c: string): number => Number.parseInt(c.replace('#', ''), 16) || 0;
    if (this.is3d()) {
      const pv = createCharacterPreview(hex(hero.outfit));
      pv.setAppearance(hex(hero.skin), hex(hero.hair)); pv.setHairStyle(ArenaLobbyScreen.HAIR[hero.hairStyle] ?? 'short');
      pv.element.style.cssText += ';position:absolute;left:50%;top:6%;height:78%;width:min(46vw,340px);transform:translateX(-50%);z-index:3;border-radius:14px;background:transparent';
      pv.element.tabIndex = 0;
      pv.element.addEventListener('keydown', (e) => {
        const k = e.key;
        if (k === 'ArrowLeft') { pv.rotate(-0.25); e.preventDefault(); } else if (k === 'ArrowRight') { pv.rotate(0.25); e.preventDefault(); }
        else if (k === '+' || k === '=') { pv.zoom(-0.25); e.preventDefault(); } else if (k === '-') { pv.zoom(0.25); e.preventDefault(); }
      });
      this.preview = pv; this.stage.append(pv.element); fig.style.visibility = 'hidden';
      // If the browser refuses WebGL, restore the illustration instead of showing an empty stage.
      setTimeout(() => { if (this.preview === pv && !pv.ready) { pv.dispose(); this.preview = null; fig.style.visibility = ''; this.set3d(false); this.render(); } }, 1500);
    }
    tog.append(this.btn('ar-chipbtn', this.is3d() ? '3D VIEW: ON' : '3D VIEW: OFF', () => { this.set3d(!this.is3d()); this.render(); }, 'Toggle interactive 3D character view'));
    if (this.preview) {
      const pv = this.preview;
      const ctl = (text: string, label: string, run: () => void): void => { const b = this.btn('ar-chipbtn ar-3dctl', text, run, label); b.style.minWidth = '44px'; b.style.minHeight = '44px'; tog.append(b); };
      ctl('⟲', 'Rotate left', () => pv.rotate(-0.4)); ctl('⟳', 'Rotate right', () => pv.rotate(0.4));
      ctl('+', 'Zoom in', () => pv.zoom(-0.3)); ctl('−', 'Zoom out', () => pv.zoom(0.3));
    }
    let stone = false;
    // The stone/human toggle animates the illustration only, so it is omitted while the 3D view is showing.
    if (!this.preview) tog.append(this.btn('ar-chipbtn', 'PREVIEW STONE ⇄ HUMAN', () => {
      stone = !stone;
      fig.classList.remove('thaw');
      if (!stone) { void fig.offsetWidth; fig.classList.add('thaw'); }
      fig.style.setProperty('--stone', stone ? '1' : '0');
    }));
    // squad + mode
    const right = this.h('div', 'ar-right');
    const squad = this.h('div', 'ar-card', '<h4>TEAM PRESET</h4>');
    for (let i = 1; i <= 4; i++) {
      const on = i <= st.teamSize;
      const slot = this.h('div', `ar-slot${on ? '' : ' off'}`);
      if (i === 1) {
        slot.append(document.createTextNode(this.d.profile.name), this.h('small', '', '(you)'));
      } else if (on) {
        slot.append(document.createTextNode('Unavailable'), this.h('small', '', 'Arena squads are not connected'));
      } else {
        slot.textContent = '—';
      }
      slot.setAttribute('data-n', String(i));
      squad.appendChild(slot);
    }
    const info = this.h('div', 'ar-card', `<h4>HERO PERK</h4><div style="font:700 12px system-ui">${hero.perkName}</div><div style="font-size:11px;opacity:.8">${hero.perkText}</div>`);
    right.append(squad, info);
    const mode = TEAM_MODES.find((m) => m.size === st.teamSize) ?? (TEAM_MODES[0] as (typeof TEAM_MODES)[number]);
    const bottom = this.h('div', 'ar-bottom');
    bottom.append(
      this.btn('ar-mode', `${mode.label}<small>${store.map.name} · ${mode.size === 1 ? 'solo AI match' : 'preset only · no Arena squad matchmaking'}</small>`, () => {
        const next = TEAM_MODES[(TEAM_MODES.indexOf(mode) + 1) % TEAM_MODES.length] as (typeof TEAM_MODES)[number];
        store.setTeamSize(next.size);
        if (next.size > 1) this.toast('Duo/Squad is a saved preset only. Arena matches currently run solo against AI.');
        this.render();
      }),
      this.btn('ar-start', 'START <small style="font-size:.45em;letter-spacing:.1em">MATCH</small>', () => this.d.startMatch()),
    );
    const bl = this.h('div', 'ar-bl');
    bl.append(
      this.btn('ar-chipbtn', '◀ SURVIVAL MODE', () => void this.leave()),
      this.btn('ar-chipbtn', 'CO-OP SESSION', () => this.d.events.emit('multiplayer:open', {})),
      this.btn('ar-chipbtn', 'CHARACTER', () => this.flowRef?.openCharacterSelect()),
    );
    this.toastEl.className = 'ar-toast';
    this.el.append(top, left, this.stage, name, tog, right, bottom, bl, this.toastEl);
    if (this.view !== 'home') this.el.appendChild(this.panel());
  }

  private leave(): void { this.d.events.emit('ui:toast', { message: 'Returning to main menu', kind: 'info' }); this.flowRef?.openMainMenu(); }
  flowRef: IGameFlow | null = null;

  private panel(): HTMLElement {
    const p = this.h('div', 'ar-panel show');
    const titles: Record<View, string> = { home: '', heroes: 'HEROES — REVIVE THE STATUES', maps: 'SELECT MAP', bundles: 'BUNDLES', hud: 'CUSTOMIZE HUD' };
    const head = this.h('div', 'ar-ph', `<h3>${titles[this.view]}</h3>`);
    head.appendChild(this.btn('ar-x', '✕', () => { this.view = 'home'; this.render(); }, 'Close'));
    const body = this.h('div', 'ar-scroll');
    if (this.view === 'heroes') this.heroesBody(body);
    else if (this.view === 'maps') this.mapsBody(body);
    else if (this.view === 'bundles') this.bundlesBody(body);
    else this.hudBody(body);
    p.append(head, body);
    return p;
  }

  private heroesBody(body: HTMLElement): void {
    const { store } = this.d;
    const grid = this.h('div', 'ar-grid');
    const detail = this.h('div', 'ar-detail');
    const tiles = new Map<string, HTMLElement>();
    const paint = (): void => {
      const hero = HEROES.find((x) => x.id === this.heroPick) as Hero;
      const owned = store.owns('hero', hero.id);
      detail.replaceChildren(this.h('p', '', `<b>${hero.name} — ${hero.title}</b><br>${hero.perkName}: ${hero.perkText}`));
      if (owned) {
        const sel = store.state.heroId === hero.id;
        const b = this.btn('ar-cta', sel ? 'SELECTED' : 'SELECT HERO', () => this.pickHero(hero));
        b.disabled = sel;
        detail.appendChild(b);
      } else {
        const b = this.btn('ar-cta', `REVIVE · ${hero.cost.toLocaleString()} GOLD`, () => {
          const r = store.reviveHero(hero.id);
          if (!r.ok) return this.toast(r.reason === 'funds' ? 'Not enough gold to revive this hero.' : 'Cannot revive.');
          const t = tiles.get(hero.id)?.querySelector('.ar-hero');
          t?.classList.add('thaw');
          (t as HTMLElement | null)?.style.setProperty('--stone', '0');
          const goldPill = this.el.querySelector('.ar-gold');
          if (goldPill) goldPill.innerHTML = `<i></i>${store.state.gold.toLocaleString()}`;
          this.toast(`${hero.name} is human again!`);
          setTimeout(() => this.render(), 1700);
        });
        b.disabled = store.state.gold < hero.cost;
        detail.appendChild(b);
      }
      for (const [id, t] of tiles) t.classList.toggle('sel', id === this.heroPick);
    };
    for (const hero of HEROES) {
      const owned = store.owns('hero', hero.id);
      const t = this.btn('ar-tile', `<div class="ar-hero" style="--stone:${owned ? 0 : 1}">${heroPortrait(hero)}</div>${owned ? '' : '<div class="ar-lock">STONE</div>'}<span>${hero.name}<small>${hero.perkName}</small></span>`, () => { this.heroPick = hero.id; paint(); }, hero.name);
      tiles.set(hero.id, t);
      grid.appendChild(t);
    }
    body.append(detail, grid);
    paint();
  }

  private pickHero(hero: Hero): void {
    if (!this.d.store.selectHero(hero.id)) return;
    if (hero.id in CHARACTERS) this.flowRef?.selectCharacter(hero.id as CharacterId);
    this.render();
  }

  private mapsBody(body: HTMLElement): void {
    const wrap = this.h('div', 'ar-maps');
    for (const m of MAP_THEMES) {
      const b = this.btn(`ar-map${this.d.store.state.mapId === m.id ? ' sel' : ''}`, '', () => { this.d.store.selectMap(m.id); this.render(); }, m.name);
      b.append(mapThumb(m), this.h('div', '', `${m.name}<small>${m.tagline}</small>`));
      wrap.appendChild(b);
    }
    body.append(wrap, this.h('div', 'ar-note', 'Each map is a curated world seed with its own colour grade. Same engine and rules.'));
  }

  private bundlesBody(body: HTMLElement): void {
    const { store } = this.d;
    const wrap = this.h('div', 'ar-bundles');
    for (const b of BUNDLES) {
      const owned = store.owns('bundle', b.id);
      const equipped = store.state.bundleId === b.id;
      const card = this.h('div', `ar-bundle${equipped ? ' sel' : ''}`);
      const art = this.h('div', 'art', heroFigure({ ...store.hero, outfit: `#${b.outfitColor.toString(16).padStart(6, '0')}` }));
      art.style.background = b.css;
      const bd = this.h('div', 'bd', `<b>${b.name}</b><small>${b.blurb}</small>`);
      const act = this.btn('ar-cta', equipped ? 'EQUIPPED' : owned ? 'EQUIP' : `BUY · ${b.gold.toLocaleString()}G${b.gems ? ` + ${b.gems}◆` : ''}`, () => {
        if (!owned) {
          const r = store.buyBundle(b.id);
          if (!r.ok) return this.toast('Not enough gold or gems.');
        }
        store.equipBundle(b.id);
        this.d.profile.setOutfit(`0x${b.outfitColor.toString(16).padStart(6, '0')}`);
        this.d.events.emit('player:outfitChanged', { color: b.outfitColor });
        this.render();
      });
      act.disabled = equipped;
      bd.appendChild(act);
      card.append(art, bd);
      wrap.appendChild(card);
    }
    body.append(wrap, this.h('div', 'ar-note', 'Bundles only change your survivor\'s jacket colour. Purchases use in-game gold and gems earned from matches: no real money.'));
  }

  private hudBody(body: HTMLElement): void {
    const { store } = this.d;
    const prev = this.h('div', 'ar-hud-prev');
    prev.innerHTML = `<div class="f">${icon('fire')}</div>` + [['jump', 62, 40], ['crouch', 62, 66], ['run', 84, 12], ['use', 46, 12]].map(([n, r, b]) => `<div class="i" style="right:${r}%;bottom:${b}%">${icon(String(n))}</div>`).join('');
    const paintVars = (): void => { for (const [k, v] of Object.entries(hudCssVars(store.hudLayout))) prev.style.setProperty(k, v); this.d.applyHud(); };
    const presets = this.h('div', 'ar-presets');
    const sliders = this.h('div', 'ar-sliders');
    const build = (): void => {
      presets.replaceChildren(...Array.from({ length: HUD_PRESET_COUNT }, (_, i) => this.btn(`ar-chipbtn${store.state.hudPreset === i ? ' on' : ''}`, `HUD ${i + 1}`, () => { store.setHudPreset(i); build(); paintVars(); })));
      presets.appendChild(this.btn('ar-chipbtn', '↺ RESET', () => { store.resetHud(); build(); paintVars(); }));
      sliders.replaceChildren();
      const l = store.hudLayout;
      const row = (label: string, key: 'fireSize' | 'fireOpacity' | 'iconSize' | 'iconOpacity', lo: number, hi: number): void => {
        const r = this.h('label');
        const val = this.h('span', '', `${l[key]}%`);
        const inp = this.h('input');
        inp.type = 'range'; inp.min = String(lo); inp.max = String(hi); inp.value = String(l[key]);
        inp.addEventListener('input', () => { store.updateHud({ [key]: Number(inp.value) }); val.textContent = `${inp.value}%`; paintVars(); });
        r.append(this.h('span', '', label), inp, val);
        sliders.appendChild(r);
      };
      row('Fire button opacity', 'fireOpacity', 20, 100); row('Fire button size', 'fireSize', 30, 80);
      row('Icon opacity', 'iconOpacity', 20, 100); row('Icon size', 'iconSize', 30, 80);
    };
    build(); paintVars();
    body.append(presets, prev, sliders, this.h('div', 'ar-note', 'Changes save automatically per preset and apply to the touch controls in the next match (and right away if you are already playing on a phone).'));
  }
}
