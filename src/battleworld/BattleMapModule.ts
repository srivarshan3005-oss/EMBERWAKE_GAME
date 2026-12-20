import { WORLD_HALF } from '@/config/constants';
import { REGION_BY_ID } from '@/shared/regions';
import { Tokens } from '@/shared/tokens';
import type { FrameInfo, GameContext, GameModule } from '@/shared/contracts/module';
import type { TerrainSampler } from '@/world/TerrainSampler';
import { BaseMap } from './BaseMap';
import { BattleWorldToken, type BattleWorldService } from './BattleWorldModule';
import type { Site, SiteKind } from './types';

const KIND_STYLE: Readonly<Record<SiteKind, { color: string; glyph: string; label: string }>> = {
  city: { color: '#ffb347', glyph: 'C', label: 'City' },
  town: { color: '#f2d27a', glyph: 'T', label: 'Town' },
  village: { color: '#c8e08a', glyph: 'v', label: 'Village' },
  farm: { color: '#9fd36b', glyph: 'F', label: 'Farm' },
  industrial: { color: '#b0b6bd', glyph: 'I', label: 'Industrial zone' },
  research: { color: '#7fd6ff', glyph: 'R', label: 'Research facility' },
  airport: { color: '#d8e4ff', glyph: 'A', label: 'Airfield' },
  harbor: { color: '#6fb6ff', glyph: 'H', label: 'Harbor' },
  abandoned: { color: '#c58a8a', glyph: 'X', label: 'Abandoned district' },
  landmark: { color: '#ffd166', glyph: '★', label: 'Landmark' },
  hidden: { color: '#d6a2ff', glyph: '?', label: 'Hidden location' },
};

const MINI_RADII = [90, 150, 250, 420];

interface View {
  cx: number;
  cz: number;
  /** pixels per world metre */
  s: number;
  /** canvas rotation (radians) */
  rot: number;
  w: number;
  h: number;
  full: boolean;
}

declare module '@/shared/events' {
  interface GameEvents {
    'battle:mapToggled': { open: boolean };
  }
}

/** Minimap (top-right) and interactive full map (key U, tap the minimap, or the MAP button). */
export class BattleMapModule implements GameModule {
  readonly id = 'battlemap';
  readonly dependsOn = ['world', 'player', 'ui', 'input', 'battleworld', 'climate'] as const;
  private ctx!: GameContext;
  private bw!: BattleWorldService;
  private base!: BaseMap;
  private box!: HTMLDivElement;
  private mini!: HTMLCanvasElement;
  private caption!: HTMLDivElement;
  private full!: HTMLDivElement;
  private fullCanvas!: HTMLCanvasElement;
  private fullInfo!: HTMLDivElement;
  private miniRadius = 1;
  private miniTimer = 0;
  private miniSize = 132;
  private open = false;
  private fx = 0;
  private fz = 0;
  private fs = 0.35;
  private fitScale = 0.35;
  private readonly pointers = new Map<number, { x: number; y: number }>();
  private pinch = 0;
  private downAt = { x: 0, y: 0, t: 0 };
  private hover: { x: number; y: number } | null = null;
  private readonly offs: Array<() => void> = [];
  private onKey: ((e: KeyboardEvent) => void) | null = null;
  private onResize: (() => void) | null = null;

  init(ctx: GameContext): void {
    this.ctx = ctx;
    this.bw = ctx.services.get(BattleWorldToken);
    const terrain = (ctx.services.get(Tokens.World) as unknown as { terrain: TerrainSampler }).terrain;
    this.base = new BaseMap(terrain, this.bw.layout);
    ctx.services.get(Tokens.Input).bind('worldMap', ['KeyY']);

    const root = ctx.services.get(Tokens.Ui).root;
    const mk = <K extends keyof HTMLElementTagNameMap>(tag: K, css: string, parent?: HTMLElement): HTMLElementTagNameMap[K] => {
      const e = document.createElement(tag);
      e.style.cssText = css;
      (parent ?? root).appendChild(e);
      return e;
    };
    this.box = mk('div', 'position:absolute;top:50px;right:max(10px,env(safe-area-inset-right,0px));z-index:25;display:none;flex-direction:column;align-items:flex-end;gap:4px;pointer-events:none');
    this.box.className = 'ew-battle-map';
    this.miniSize = Math.round(Math.max(96, Math.min(150, Math.min(window.innerWidth, window.innerHeight) * 0.26)));
    this.mini = mk('canvas', `width:${this.miniSize}px;height:${this.miniSize}px;border-radius:50%;border:2px solid rgba(255,174,102,.75);box-shadow:0 4px 18px #000a;pointer-events:auto;cursor:pointer;touch-action:manipulation;background:#16303f`, this.box);
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    this.mini.width = Math.round(this.miniSize * dpr);
    this.mini.height = Math.round(this.miniSize * dpr);
    this.mini.setAttribute('role', 'button');
    this.mini.setAttribute('aria-label', 'Minimap. Activate to open the world map.');
    this.mini.addEventListener('click', () => this.setOpen(true));
    this.mini.addEventListener('wheel', (e) => {
      e.preventDefault();
      this.miniRadius = Math.max(0, Math.min(MINI_RADII.length - 1, this.miniRadius + (e.deltaY > 0 ? 1 : -1)));
    }, { passive: false });
    this.caption = mk('div', 'max-width:190px;text-align:right;font:600 11px/1.35 system-ui;text-shadow:0 1px 4px #000,0 0 8px #000;color:#f3e9d8;pointer-events:none', this.box);
    this.caption.className = 'ew-battle-map-caption';
    const row = mk('div', 'display:flex;gap:5px;pointer-events:auto', this.box);
    row.className = 'ew-battle-map-actions';
    const small = (label: string, title: string, run: () => void): void => {
      const b = mk('button', 'min-width:38px;height:36px;border-radius:9px;border:1px solid rgba(255,174,102,.7);background:rgba(14,17,22,.78);color:#fff;font:800 12px system-ui;cursor:pointer;touch-action:manipulation;padding:0 8px', row);
      b.textContent = label;
      b.title = title;
      b.setAttribute('aria-label', title);
      b.addEventListener('click', run);
    };
    small('−', 'Zoom minimap out', () => (this.miniRadius = Math.min(MINI_RADII.length - 1, this.miniRadius + 1)));
    small('+', 'Zoom minimap in', () => (this.miniRadius = Math.max(0, this.miniRadius - 1)));
    small('MAP', 'Open world map (U)', () => this.setOpen(true));
    small('MATCH', 'Battle royale (Y)', () => this.bw.openMatchPanel());

    // Full map overlay
    this.full = mk('div', 'position:absolute;inset:0;z-index:58;display:none;background:#0b141a;pointer-events:auto;touch-action:none;user-select:none');
    this.fullCanvas = mk('canvas', 'position:absolute;inset:0;width:100%;height:100%;cursor:crosshair;touch-action:none', this.full);
    const bar = mk('div', 'position:absolute;top:max(8px,env(safe-area-inset-top,0px));left:10px;right:10px;display:flex;gap:6px;align-items:center;pointer-events:none', this.full);
    const title = mk('div', 'font:800 14px system-ui;letter-spacing:.14em;color:#ffb27a;text-shadow:0 1px 6px #000;flex:1', bar);
    title.textContent = 'WORLD MAP';
    const bt = (label: string, run: () => void): void => {
      const b = mk('button', 'min-height:40px;padding:0 12px;border-radius:10px;border:1px solid rgba(255,174,102,.75);background:rgba(14,17,22,.85);color:#fff;font:700 12px system-ui;cursor:pointer;pointer-events:auto;touch-action:manipulation', bar);
      b.textContent = label;
      b.addEventListener('click', run);
    };
    bt('Me', () => this.centerOnPlayer());
    bt('Clear marker', () => this.bw.clearWaypoint());
    bt('Close ✕', () => this.setOpen(false));
    this.fullInfo = mk('div', 'position:absolute;left:10px;right:10px;bottom:max(10px,env(safe-area-inset-bottom,0px));padding:8px 12px;border-radius:12px;background:rgba(14,17,22,.82);border:1px solid rgba(255,138,61,.35);font:12px/1.5 system-ui;color:#f3e9d8;pointer-events:none', this.full);
    this.bindFullMap();

    const mobileStyle = document.createElement('style');
    mobileStyle.textContent = `@media(max-width:600px){.ew-battle-map{top:8px!important;right:8px!important}.ew-battle-map-caption,.ew-battle-map-actions{display:none!important}.ew-battle-map canvas{width:84px!important;height:84px!important}}`;
    root.appendChild(mobileStyle);
    this.offs.push(() => mobileStyle.remove());

    this.onKey = (e: KeyboardEvent) => {
      if (this.open && (e.code === 'Escape' || e.code === 'KeyY' || e.code === 'KeyM')) {
        e.preventDefault();
        e.stopPropagation();
        this.setOpen(false);
      }
    };
    window.addEventListener('keydown', this.onKey, true);
    this.onResize = () => this.resizeFull();
    window.addEventListener('resize', this.onResize);

    this.offs.push(
      ctx.events.on('game:phaseChanged', ({ to }) => {
        this.box.style.display = to === 'playing' && this.bw.matchActive ? 'flex' : 'none';
        if (to !== 'playing' && this.open && to !== 'paused') this.setOpen(false);
      }),
    );
  }

  dispose(): void {
    for (const off of this.offs) off();
    if (this.onKey) window.removeEventListener('keydown', this.onKey, true);
    if (this.onResize) window.removeEventListener('resize', this.onResize);
    if (this.open) this.setOpen(false);
    this.box.remove();
    this.full.remove();
  }

  // ------------------------------------------------------------------ open/close

  private setOpen(open: boolean): void {
    if (open === this.open) return;
    if (open && this.ctx.services.get(Tokens.Game).phase !== 'playing') return;
    const player = this.ctx.services.get(Tokens.Player);
    const input = this.ctx.services.get(Tokens.Input);
    this.open = open;
    this.full.style.display = open ? 'block' : 'none';
    if (open) {
      player.lockControls('battle-map');
      input.setGameplayEnabled(false);
      this.resizeFull();
      this.centerOnPlayer();
    } else {
      player.unlockControls('battle-map');
      input.setGameplayEnabled(true);
    }
    this.ctx.events.emit('battle:mapToggled', { open });
  }

  private resizeFull(): void {
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const w = window.innerWidth;
    const h = window.innerHeight;
    this.fullCanvas.width = Math.round(w * dpr);
    this.fullCanvas.height = Math.round(h * dpr);
    this.fitScale = Math.min(w, h) / (2 * WORLD_HALF) * 1.04;
    this.fs = Math.max(this.fs, this.fitScale * 0.9);
  }

  private centerOnPlayer(): void {
    const p = this.ctx.services.get(Tokens.Player).position;
    this.fx = p.x;
    this.fz = p.z;
    this.fs = Math.max(this.fitScale * 1.8, 0.7);
  }

  private bindFullMap(): void {
    const c = this.fullCanvas;
    const toWorld = (sx: number, sy: number): { x: number; z: number } => ({ x: this.fx + (sx - window.innerWidth / 2) / this.fs, z: this.fz + (sy - window.innerHeight / 2) / this.fs });
    const zoomBy = (f: number): void => {
      this.fs = Math.max(this.fitScale * 0.85, Math.min(5, this.fs * f));
    };
    c.addEventListener('pointerdown', (e) => {
      c.setPointerCapture(e.pointerId);
      this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (this.pointers.size === 1) this.downAt = { x: e.clientX, y: e.clientY, t: performance.now() };
      if (this.pointers.size === 2) this.pinch = this.pointerDistance();
    });
    c.addEventListener('pointermove', (e) => {
      this.hover = { x: e.clientX, y: e.clientY };
      const prev = this.pointers.get(e.pointerId);
      if (!prev) return;
      if (this.pointers.size === 1) {
        this.fx -= (e.clientX - prev.x) / this.fs;
        this.fz -= (e.clientY - prev.y) / this.fs;
      }
      this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (this.pointers.size === 2) {
        const d = this.pointerDistance();
        if (this.pinch > 0) zoomBy(d / this.pinch);
        this.pinch = d;
      }
    });
    const up = (e: PointerEvent): void => {
      const wasSingle = this.pointers.size === 1;
      this.pointers.delete(e.pointerId);
      this.pinch = 0;
      if (wasSingle && e.type === 'pointerup' && Math.hypot(e.clientX - this.downAt.x, e.clientY - this.downAt.y) < 8 && performance.now() - this.downAt.t < 500) {
        const w = toWorld(e.clientX, e.clientY);
        const wp = this.bw.waypoint;
        if (wp && Math.hypot(wp.x - w.x, wp.z - w.z) * this.fs < 18) this.bw.clearWaypoint();
        else this.bw.setWaypoint(Math.max(-WORLD_HALF, Math.min(WORLD_HALF, w.x)), Math.max(-WORLD_HALF, Math.min(WORLD_HALF, w.z)));
      }
    };
    c.addEventListener('pointerup', up);
    c.addEventListener('pointercancel', up);
    c.addEventListener('wheel', (e) => {
      e.preventDefault();
      zoomBy(e.deltaY > 0 ? 0.88 : 1.14);
    }, { passive: false });
  }

  private pointerDistance(): number {
    const [a, b] = [...this.pointers.values()];
    return a && b ? Math.hypot(a.x - b.x, a.y - b.y) : 0;
  }

  // ------------------------------------------------------------------ per frame

  update(frame: FrameInfo): void {
    const phase = this.ctx.services.get(Tokens.Game).phase;
    const matchVisible = phase === 'playing' && this.bw.matchActive;
    this.box.style.display = matchVisible ? 'flex' : 'none';
    this.base.step(phase === 'playing' ? 3 : 7);
    if (!matchVisible) return;
    const player = this.ctx.services.get(Tokens.Player);
    if (!this.open && this.ctx.services.get(Tokens.Input).wasPressed('worldMap')) this.setOpen(true);
    this.miniTimer -= frame.realDt;
    if (this.miniTimer <= 0) {
      this.miniTimer = 0.05;
      this.drawMini(player.position.x, player.position.z, player.lookYaw);
      this.updateCaption(player.position.x, player.position.z);
    }
    if (this.open) {
      const canvas = this.fullCanvas;
      const dpr = canvas.width / Math.max(1, window.innerWidth);
      const c = canvas.getContext('2d');
      if (c) {
        c.setTransform(dpr, 0, 0, dpr, 0, 0);
        this.drawMap(c, { cx: this.fx, cz: this.fz, s: this.fs, rot: 0, w: window.innerWidth, h: window.innerHeight, full: true }, player.position.x, player.position.z, player.lookYaw);
      }
      this.updateFullInfo(player.position.x, player.position.z);
    }
  }

  private updateCaption(px: number, pz: number): void {
    const world = this.ctx.services.get(Tokens.World);
    const site = this.bw.siteAt(px, pz, 4);
    const region = REGION_BY_ID[world.getRegionAt(px, pz)];
    const lines: string[] = [site ? site.name : region.name];
    const wp = this.bw.waypoint;
    if (wp) lines.push(`⚑ ${Math.round(Math.hypot(wp.x - px, wp.z - pz))} m ${this.bearing(wp.x - px, wp.z - pz)}`);
    const zone = this.bw.zone;
    if (zone && this.bw.matchActive) {
      const out = zone.outsideBy(px, pz);
      lines.push(out > 0 ? `STORM · ${Math.round(out)} m to safety` : `Safe zone · ${Math.round(zone.current.r - Math.hypot(px - zone.current.x, pz - zone.current.z))} m inside`);
    }
    this.caption.textContent = lines.join('\n');
    this.caption.style.whiteSpace = 'pre-line';
  }

  private bearing(dx: number, dz: number): string {
    const deg = (Math.atan2(dx, -dz) * 180) / Math.PI;
    return ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'][Math.round(((deg + 360) % 360) / 45) % 8] as string;
  }

  private updateFullInfo(px: number, pz: number): void {
    let text = 'Drag to pan · scroll or pinch to zoom · tap to place a marker (tap it again to remove)';
    if (this.hover) {
      const wx = this.fx + (this.hover.x - window.innerWidth / 2) / this.fs;
      const wz = this.fz + (this.hover.y - window.innerHeight / 2) / this.fs;
      let best: Site | null = null;
      let bd = 22 / this.fs + 18;
      for (const s of this.bw.sites) {
        if (!this.bw.isRevealed(s)) continue;
        const d = Math.hypot(s.x - wx, s.z - wz);
        if (d < bd) {
          bd = d;
          best = s;
        }
      }
      if (best) text = `${best.name} · ${KIND_STYLE[best.kind].label} · ${Math.round(Math.hypot(best.x - px, best.z - pz))} m away — ${best.blurb}`;
    }
    this.fullInfo.textContent = text;
  }

  // ------------------------------------------------------------------ drawing

  private drawMini(px: number, pz: number, yaw: number): void {
    const c = this.mini.getContext('2d');
    if (!c) return;
    const dpr = this.mini.width / this.miniSize;
    c.setTransform(dpr, 0, 0, dpr, 0, 0);
    const size = this.miniSize;
    c.clearRect(0, 0, size, size);
    c.save();
    c.beginPath();
    c.arc(size / 2, size / 2, size / 2, 0, Math.PI * 2);
    c.clip();
    this.drawMap(c, { cx: px, cz: pz, s: size / 2 / (MINI_RADII[this.miniRadius] as number), rot: yaw, w: size, h: size, full: false }, px, pz, yaw);
    c.restore();
    // heading cone + north tick
    c.save();
    c.translate(size / 2, size / 2);
    c.fillStyle = '#ffd166';
    c.strokeStyle = '#000';
    c.lineWidth = 1.2;
    c.beginPath();
    c.moveTo(0, -7);
    c.lineTo(5, 6);
    c.lineTo(0, 3);
    c.lineTo(-5, 6);
    c.closePath();
    c.fill();
    c.stroke();
    c.rotate(yaw);
    c.fillStyle = '#fff';
    c.font = '700 10px system-ui';
    c.textAlign = 'center';
    c.fillText('N', 0, -size / 2 + 12);
    c.restore();
  }

  private drawMap(c: CanvasRenderingContext2D, v: View, px: number, pz: number, yaw: number): void {
    c.save();
    c.fillStyle = '#0f2230';
    c.fillRect(0, 0, v.w, v.h);
    c.translate(v.w / 2, v.h / 2);
    c.rotate(v.rot);
    c.scale(v.s, v.s);
    c.translate(-v.cx, -v.cz);
    c.imageSmoothingEnabled = true;
    if (this.base.ready) c.drawImage(this.base.canvas, -WORLD_HALF, -WORLD_HALF, 2 * WORLD_HALF, 2 * WORLD_HALF);
    else {
      c.fillStyle = '#16303f';
      c.fillRect(-WORLD_HALF, -WORLD_HALF, 2 * WORLD_HALF, 2 * WORLD_HALF);
    }
    // world border
    c.strokeStyle = 'rgba(255,90,70,.6)';
    c.lineWidth = 3 / v.s;
    c.strokeRect(-WORLD_HALF, -WORLD_HALF, 2 * WORLD_HALF, 2 * WORLD_HALF);

    const zone = this.bw.matchActive ? this.bw.zone : null;
    if (zone) {
      c.beginPath();
      c.rect(-WORLD_HALF * 3, -WORLD_HALF * 3, WORLD_HALF * 6, WORLD_HALF * 6);
      c.arc(zone.current.x, zone.current.z, zone.current.r, 0, Math.PI * 2, true);
      c.fillStyle = 'rgba(60,70,220,.32)';
      c.fill('evenodd');
      c.strokeStyle = '#ffffff';
      c.lineWidth = 2 / v.s;
      c.beginPath();
      c.arc(zone.current.x, zone.current.z, zone.current.r, 0, Math.PI * 2);
      c.stroke();
      if (zone.status !== 'final' && zone.next.r < zone.current.r - 1) {
        c.setLineDash([8 / v.s, 6 / v.s]);
        c.strokeStyle = '#8fc6ff';
        c.beginPath();
        c.arc(zone.next.x, zone.next.z, zone.next.r, 0, Math.PI * 2);
        c.stroke();
        c.setLineDash([]);
      }
    }

    const icon = (x: number, z: number, draw: () => void): void => {
      c.save();
      c.translate(x, z);
      c.rotate(-v.rot);
      c.scale(1 / v.s, 1 / v.s);
      draw();
      c.restore();
    };
    const viewR = Math.hypot(v.w, v.h) / 2 / v.s + 120;
    for (const s of this.bw.sites) {
      if (!this.bw.isRevealed(s)) continue;
      if (!v.full && Math.hypot(s.x - v.cx, s.z - v.cz) > viewR) continue;
      const st = KIND_STYLE[s.kind];
      icon(s.x, s.z, () => {
        const r = v.full ? (s.kind === 'city' || s.kind === 'airport' ? 8 : 6.5) : 4;
        c.beginPath();
        c.arc(0, 0, r, 0, Math.PI * 2);
        c.fillStyle = 'rgba(10,14,18,.8)';
        c.fill();
        c.lineWidth = 2;
        c.strokeStyle = st.color;
        c.stroke();
        if (v.full) {
          c.fillStyle = st.color;
          c.font = '800 9px system-ui';
          c.textAlign = 'center';
          c.textBaseline = 'middle';
          c.fillText(st.glyph, 0, 0.5);
          if (v.s > 0.16 || s.kind === 'city' || s.kind === 'airport') {
            c.font = '700 11px system-ui';
            c.textBaseline = 'top';
            c.lineWidth = 3;
            c.strokeStyle = 'rgba(0,0,0,.85)';
            c.strokeText(s.name, 0, r + 3);
            c.fillStyle = '#f6efe2';
            c.fillText(s.name, 0, r + 3);
          }
        }
      });
    }
    for (const d of this.bw.airdrops) {
      if (!d.opened) icon(d.x, d.z, () => {
        c.fillStyle = '#ff7a3d';
        c.strokeStyle = '#000';
        c.lineWidth = 1.5;
        c.fillRect(-5, -5, 10, 10);
        c.strokeRect(-5, -5, 10, 10);
      });
    }
    for (const m of this.bw.teamMarkers()) {
      icon(m.x, m.z, () => {
        c.beginPath();
        c.arc(0, 0, v.full ? 6 : 4, 0, Math.PI * 2);
        c.fillStyle = '#5be37a';
        c.fill();
        c.strokeStyle = '#000';
        c.lineWidth = 1.5;
        c.stroke();
        if (v.full) {
          c.fillStyle = '#fff';
          c.font = '700 10px system-ui';
          c.textAlign = 'center';
          c.fillText(m.name, 0, -9);
        }
      });
    }
    if (!v.full && this.bw.matchPhase === 'ground') {
      for (const r of this.bw.contenders) {
        if (r.state !== 'alive' || Math.hypot(r.x - px, r.z - pz) > 45) continue;
        icon(r.x, r.z, () => {
          c.beginPath();
          c.arc(0, 0, 3.2, 0, Math.PI * 2);
          c.fillStyle = '#ff4b4b';
          c.fill();
        });
      }
    }
    const wp = this.bw.waypoint;
    if (wp) {
      icon(wp.x, wp.z, () => {
        c.fillStyle = '#ff3b6b';
        c.strokeStyle = '#fff';
        c.lineWidth = 1.5;
        c.beginPath();
        c.moveTo(0, 0);
        c.lineTo(-6, -12);
        c.lineTo(0, -9);
        c.lineTo(6, -12);
        c.closePath();
        c.fill();
        c.stroke();
      });
    }
    if (v.full) {
      icon(px, pz, () => {
        c.rotate(-yaw + v.rot);
        c.fillStyle = '#ffd166';
        c.strokeStyle = '#000';
        c.lineWidth = 1.5;
        c.beginPath();
        c.moveTo(0, -10);
        c.lineTo(7, 8);
        c.lineTo(0, 4);
        c.lineTo(-7, 8);
        c.closePath();
        c.fill();
        c.stroke();
      });
    }
    c.restore();
    if (!v.full && wp) {
      // Off-screen navigation indicator on the minimap rim.
      const dx = wp.x - v.cx;
      const dz = wp.z - v.cz;
      if (Math.hypot(dx, dz) * v.s > v.w / 2 - 6) {
        const a = Math.atan2(dz, dx) + v.rot;
        c.save();
        c.translate(v.w / 2 + Math.cos(a) * (v.w / 2 - 8), v.h / 2 + Math.sin(a) * (v.h / 2 - 8));
        c.rotate(a);
        c.fillStyle = '#ff3b6b';
        c.beginPath();
        c.moveTo(6, 0);
        c.lineTo(-5, -5);
        c.lineTo(-5, 5);
        c.closePath();
        c.fill();
        c.restore();
      }
    }
  }
}
