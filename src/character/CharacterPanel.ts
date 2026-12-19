import { BROW_STYLES, EYE_COLORS, FACE_SHAPES, FACIAL_HAIR, HAIR_COLORS, HAIR_STYLES, HEADWEAR, HEIGHT_RANGE, BUILD_RANGE, OUTFIT_COLORS, OUTFIT_STYLES, SKIN_TONES } from './appearance';
import { PRESET_IDS, matchPreset, presetAppearance } from './presets';
import type { CharacterAppearance } from './appearance';
import type { PetrifiedStatus, StoneGrade, SurvivorRole } from './petrified';

export interface SurvivorRow {
  id: string; name: string; role: SurvivorRole; roleLabel: string; grade: StoneGrade; status: PetrifiedStatus; location: string;
  missing: string[]; requirement: string; story: string; revivedAs?: string;
}
export interface SiteRow { id: string; name: string; kind: string; region: string; looted: boolean }
export interface ExplorationSummary {
  kinds: Array<{ kind: string; label: string; found: number; total: number }>; sites: SiteRow[]; crates: number; rumours: string[];
}
export interface CameraSettings { sensitivity: number; invertY: boolean; zoom: number }

export interface PanelHost {
  appearance(): CharacterAppearance;
  setAppearance(patch: Partial<CharacterAppearance>): void;
  survivors(): SurvivorRow[];
  unknownSurvivors(): number;
  exploration(): ExplorationSummary;
  cameraSettings(): CameraSettings;
  setCameraSettings(s: CameraSettings): void;
  onVisibility(open: boolean, tab: string): void;
}

const CSS = `
.ew-char{position:absolute;inset:0;display:none;align-items:center;justify-content:flex-end;pointer-events:auto;background:linear-gradient(90deg,rgba(8,10,12,0) 0%,rgba(8,10,12,.55) 100%);z-index:30;font-family:inherit;color:#eee9dc}
.ew-char.open{display:flex}
.ew-char-card{touch-action:pan-y;overscroll-behavior:contain;-webkit-overflow-scrolling:touch;width:min(440px,100vw);max-height:100vh;height:100%;overflow:auto;background:rgba(18,22,24,.94);border-left:1px solid rgba(255,255,255,.12);padding:16px 16px 28px;box-sizing:border-box}
.ew-char h2{margin:0 0 10px;font-size:18px;letter-spacing:.08em;text-transform:uppercase}
.ew-char-tabs{display:flex;gap:6px;margin-bottom:12px;flex-wrap:wrap}
.ew-char-tabs button,.ew-char button.ew-btn{background:rgba(255,255,255,.07);color:inherit;border:1px solid rgba(255,255,255,.18);padding:8px 12px;border-radius:6px;cursor:pointer;font-size:13px;min-height:36px}
.ew-char-tabs button.on,.ew-char button.ew-btn.on{background:rgba(240,170,80,.25);border-color:rgba(240,170,80,.7)}
.ew-char label{display:block;margin:12px 0 4px;font-size:12px;opacity:.75;text-transform:uppercase;letter-spacing:.06em}
.ew-char .row{display:flex;gap:6px;flex-wrap:wrap}
.ew-char .sw{width:30px;height:30px;border-radius:50%;border:2px solid transparent;cursor:pointer;padding:0}
.ew-char .sw.on{border-color:#f0aa50}
.ew-char input[type=range]{width:100%}
.ew-char input[type=text]{width:100%;box-sizing:border-box;background:rgba(255,255,255,.07);border:1px solid rgba(255,255,255,.2);color:inherit;padding:8px;border-radius:6px}
.ew-char .item{border:1px solid rgba(255,255,255,.12);border-radius:8px;padding:10px;margin:8px 0;background:rgba(255,255,255,.03)}
.ew-char .item b{display:block}.ew-char .muted{opacity:.7;font-size:12px}.ew-char .ok{color:#8fd18f}.ew-char .need{color:#ffb070}
.ew-char .close{position:absolute;top:10px;right:12px}
@media(max-width:640px){.ew-char-card{width:100vw}}
`;

const TABS = ['appearance', 'survivors', 'exploration', 'controls'] as const;
type Tab = (typeof TABS)[number];
const hex = (n: number): string => `#${n.toString(16).padStart(6, '0')}`;
const KIND_LABEL: Record<string, string> = { ruin: 'Ancient ruins', city: 'Abandoned cities', research: 'Research sites', cache: 'Hidden caches', clue: 'Environmental clues', resource: 'Resource discoveries' };

/** Character, survivors and exploration journal. Opened with Z on PC or the ME button on touch. */
export class CharacterPanel {
  private readonly root = document.createElement('div');
  private readonly card = document.createElement('div');
  private tab: Tab = 'appearance';
  private opened = false;
  private style?: HTMLStyleElement;

  constructor(parent: HTMLElement, private readonly host: PanelHost) {
    this.root.className = 'ew-char';
    this.card.className = 'ew-char-card';
    this.root.appendChild(this.card);
    parent.appendChild(this.root);
    this.style = document.createElement('style');
    this.style.textContent = CSS;
    document.head.appendChild(this.style);
    this.root.addEventListener('keydown', (e) => e.stopPropagation());
  }

  get isOpen(): boolean { return this.opened; }
  open(tab?: string): void {
    if (tab && (TABS as readonly string[]).includes(tab)) this.tab = tab as Tab;
    this.opened = true; this.root.classList.add('open'); this.render(); this.host.onVisibility(true, this.tab);
  }
  close(): void { if (!this.opened) return; this.opened = false; this.root.classList.remove('open'); this.host.onVisibility(false, this.tab); }
  toggle(): void { if (this.opened) this.close(); else this.open(); }
  refresh(): void { if (this.opened) this.render(); }

  dispose(): void { this.root.remove(); this.style?.remove(); }

  private el<K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', text = ''): HTMLElementTagNameMap[K] {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text) e.textContent = text;
    return e;
  }

  private render(): void {
    const c = this.card;
    c.replaceChildren();
    const close = this.el('button', 'ew-btn close', 'Close ✕');
    close.addEventListener('click', () => this.close());
    c.appendChild(close);
    c.appendChild(this.el('h2', '', 'Survivor'));
    const tabs = this.el('div', 'ew-char-tabs');
    for (const t of TABS) {
      const b = this.el('button', t === this.tab ? 'on' : '', t[0]?.toUpperCase() + t.slice(1));
      b.addEventListener('click', () => { this.tab = t; this.host.onVisibility(true, t); this.render(); });
      tabs.appendChild(b);
    }
    c.appendChild(tabs);
    if (this.tab === 'appearance') this.renderAppearance(c);
    else if (this.tab === 'survivors') this.renderSurvivors(c);
    else if (this.tab === 'exploration') this.renderExploration(c);
    else this.renderControls(c);
  }

  private swatches(parent: HTMLElement, label: string, colors: readonly number[], current: number, pick: (i: number) => void, byIndex = true): void {
    parent.appendChild(this.el('label', '', label));
    const row = this.el('div', 'row');
    colors.forEach((col, i) => {
      const b = this.el('button', `sw${(byIndex ? i === current : col === current) ? ' on' : ''}`);
      b.style.background = hex(col); b.setAttribute('aria-label', `${label} ${i + 1}`);
      b.addEventListener('click', () => { pick(byIndex ? i : col); this.render(); });
      row.appendChild(b);
    });
    parent.appendChild(row);
  }

  private choices<T extends string>(parent: HTMLElement, label: string, list: readonly T[], current: T, pick: (v: T) => void): void {
    parent.appendChild(this.el('label', '', label));
    const row = this.el('div', 'row');
    for (const v of list) {
      const b = this.el('button', `ew-btn${v === current ? ' on' : ''}`, v);
      b.addEventListener('click', () => { pick(v); this.render(); });
      row.appendChild(b);
    }
    parent.appendChild(row);
  }

  private slider(parent: HTMLElement, label: string, min: number, max: number, value: number, step: number, change: (v: number) => void): void {
    parent.appendChild(this.el('label', '', label));
    const s = this.el('input');
    s.type = 'range'; s.min = String(min); s.max = String(max); s.step = String(step); s.value = String(value);
    s.addEventListener('input', () => change(Number(s.value)));
    parent.appendChild(s);
  }

  private renderAppearance(c: HTMLElement): void {
    const a = this.host.appearance();
    c.appendChild(this.el('label', '', 'Name'));
    const name = this.el('input'); name.type = 'text'; name.maxLength = 18; name.value = a.name;
    name.addEventListener('change', () => this.host.setAppearance({ name: name.value }));
    c.appendChild(name);
    // Named looks change the appearance but never the player's own name.
    this.choices(c, 'Look preset', PRESET_IDS, (matchPreset(a) ?? '') as string as (typeof PRESET_IDS)[number], (id) => {
      const { name: _name, ...look } = presetAppearance(id);
      this.host.setAppearance(look);
    });
    this.swatches(c, 'Skin tone', SKIN_TONES, a.skinTone, (i) => this.host.setAppearance({ skinTone: i }));
    this.choices(c, 'Hair style', HAIR_STYLES, a.hairStyle, (v) => this.host.setAppearance({ hairStyle: v }));
    this.swatches(c, 'Hair colour', HAIR_COLORS, a.hairColor, (i) => this.host.setAppearance({ hairColor: i }));
    this.swatches(c, 'Eye colour', EYE_COLORS, a.eyeColor, (i) => this.host.setAppearance({ eyeColor: i }));
    this.choices(c, 'Facial hair', FACIAL_HAIR, a.facialHair, (v) => this.host.setAppearance({ facialHair: v }));
    this.choices(c, 'Face shape', FACE_SHAPES, a.face, (v) => this.host.setAppearance({ face: v }));
    this.choices(c, 'Brows', BROW_STYLES, a.brows, (v) => this.host.setAppearance({ brows: v }));
    this.slider(c, 'Height', HEIGHT_RANGE.min, HEIGHT_RANGE.max, a.height, 0.01, (v) => this.host.setAppearance({ height: v }));
    this.slider(c, 'Build', BUILD_RANGE.min, BUILD_RANGE.max, a.build, 0.01, (v) => this.host.setAppearance({ build: v }));
    this.choices(c, 'Outfit', OUTFIT_STYLES, a.outfit, (v) => this.host.setAppearance({ outfit: v }));
    this.swatches(c, 'Outfit colour', OUTFIT_COLORS, a.outfitColor, (col) => this.host.setAppearance({ outfitColor: col }), false);
    this.choices(c, 'Headwear', HEADWEAR, a.headwear, (v) => this.host.setAppearance({ headwear: v }));
    this.choices(c, 'Backpack', ['yes', 'no'] as const, a.backpack ? 'yes' : 'no', (v) => this.host.setAppearance({ backpack: v === 'yes' }));
  }

  private renderSurvivors(c: HTMLElement): void {
    const rows = this.host.survivors();
    const revived = rows.filter((r) => r.status === 'revived').length;
    c.appendChild(this.el('p', 'muted', `Revived ${revived} · Found ${rows.length} · Still unknown ${this.host.unknownSurvivors()}`));
    if (rows.length === 0) c.appendChild(this.el('p', 'muted', 'Explore ruins, abandoned cities and the wild to find people turned to stone by the Stillfall.'));
    for (const r of rows) {
      const it = this.el('div', 'item');
      it.appendChild(this.el('b', '', `${r.status === 'hidden' ? 'Rumoured survivor' : r.name} — ${r.roleLabel}`));
      it.appendChild(this.el('div', 'muted', `${r.location} · Stone grade ${r.grade} · ${r.status}`));
      if (r.status === 'revived') it.appendChild(this.el('div', 'ok', `Revived and living in your settlement${r.revivedAs ? ` (${r.revivedAs})` : ''}.`));
      else if (r.status === 'hidden') it.appendChild(this.el('div', 'muted', 'A clue points toward this person. Search the area.'));
      else {
        it.appendChild(this.el('div', 'muted', r.story));
        it.appendChild(this.el('div', r.missing.length ? 'need' : 'ok', r.status === 'discovered' ? 'Examine them to learn what revival needs.' : r.missing.length ? `Needs: ${r.missing.join(', ')}` : `Ready to revive (${r.requirement}).`));
      }
      c.appendChild(it);
    }
  }

  private renderExploration(c: HTMLElement): void {
    const s = this.host.exploration();
    for (const k of s.kinds) c.appendChild(this.el('div', '', `${k.label}: ${k.found}/${k.total}`));
    c.appendChild(this.el('div', 'muted', `Supply crates delivered: ${s.crates}`));
    if (s.rumours.length) { c.appendChild(this.el('label', '', 'Leads')); for (const r of s.rumours) c.appendChild(this.el('div', 'muted', r)); }
    c.appendChild(this.el('label', '', 'Discovered'));
    for (const site of s.sites) c.appendChild(this.el('div', 'item', `${site.name} — ${KIND_LABEL[site.kind] ?? site.kind}, ${site.region}${site.looted ? ' (searched)' : ''}`));
    if (s.sites.length === 0) c.appendChild(this.el('p', 'muted', 'Nothing found yet. Walk the world: ruins reveal themselves as you approach; caches must be searched.'));
  }

  private renderControls(c: HTMLElement): void {
    const cam = this.host.cameraSettings();
    this.slider(c, 'Camera sensitivity', 0.25, 2.5, cam.sensitivity, 0.05, (v) => this.host.setCameraSettings({ ...this.host.cameraSettings(), sensitivity: v }));
    this.slider(c, 'Camera distance (scroll to zoom)', 2.2, 9, cam.zoom, 0.1, (v) => this.host.setCameraSettings({ ...this.host.cameraSettings(), zoom: v }));
    this.choices(c, 'Invert vertical look', ['off', 'on'] as const, cam.invertY ? 'on' : 'off', (v) => this.host.setCameraSettings({ ...this.host.cameraSettings(), invertY: v === 'on' }));
    c.appendChild(this.el('label', '', 'PC controls'));
    c.appendChild(this.el('div', 'muted', 'WASD move · Shift sprint · Space jump / vault · Ctrl crouch (hold to dive when swimming) · E interact · X gather nearest · C craft · B build · I inventory · M map · V view · Z this panel · scroll to zoom'));
    c.appendChild(this.el('label', '', 'Traversal'));
    c.appendChild(this.el('div', 'muted', 'Jump toward a low rock or ledge to vault. Walk into a tall cliff to climb it (W up, S or Ctrl down, Space to leap away). Climbing costs stamina.'));
    c.appendChild(this.el('label', '', 'Touch'));
    c.appendChild(this.el('div', 'muted', 'Left stick moves, drag the right side to look, buttons: Jump, Sprint, Use, Gather, Craft, Build, Bag, Map, Me.'));
  }
}
