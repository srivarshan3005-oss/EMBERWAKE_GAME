import { NarrativeToken } from '@/narrative/token';
import { CivilizationWorldToken } from '@/civilization/FoundationCivilizationModule';
import { TRIBE_IDS } from '@/civilization/tribes';
import type { GameContext, GameModule, FrameInfo } from '@/shared/contracts/module';
import { Tokens } from '@/shared/tokens';
import { BattleWorldToken } from '@/battleworld/BattleWorldModule';
import { clampZoom, clayLabel, findClayHint, mapWindow, toCanvas } from './mapView';

/** Minimap, full map (` or tap) and tracked objective, all read from live game state. */
export class MapHudModule implements GameModule {
  readonly id = 'map-hud';
  readonly dependsOn = ['ui', 'world', 'player', 'input', 'game', 'civilization', 'hud'] as const;
  private ctx!: GameContext;
  private box!: HTMLDivElement;
  private canvas!: HTMLCanvasElement;
  private info!: HTMLDivElement;
  private full = false;
  private zoom = 1;
  private controls!: HTMLDivElement;
  private readonly cleanup: Array<() => void> = [];
  private wait = 0;
  private clay: { seed: number; at: { x: number; z: number } | null; label: string } | null = null;

  init(ctx: GameContext): void {
    this.ctx = ctx;
    // Full map: backquote outside an arena match (the arena world map owns the same key during a match). M stays Expeditions, Y the match panel.
    ctx.services.get(Tokens.Input).bind('fullMap', ['Backquote']);
    this.box = document.createElement('div');
    this.box.className = 'ew-map';
    this.canvas = document.createElement('canvas');
    this.canvas.width = this.canvas.height = 320;
    this.canvas.tabIndex = 0;
    this.canvas.setAttribute('role', 'button');
    this.canvas.setAttribute('aria-label', 'Toggle full map');
    this.canvas.addEventListener('click', () => this.toggle());
    this.canvas.addEventListener('keydown', (e) => { if (e.key === 'Enter') this.toggle(); });
    this.info = document.createElement('div');
    this.controls = document.createElement('div');
    this.controls.className = 'ew-map-zoom';
    const mk = (text: string, label: string, fn: () => void): void => {
      const b = document.createElement('button'); b.type = 'button'; b.textContent = text; b.setAttribute('aria-label', label);
      b.addEventListener('click', (e) => { e.stopPropagation(); fn(); }); this.controls.append(b);
    };
    mk('−', 'Zoom out', () => this.setZoom(this.zoom / 1.5));
    mk('+', 'Zoom in', () => this.setZoom(this.zoom * 1.5));
    mk('Reset', 'Reset map zoom', () => this.setZoom(1));
    this.controls.hidden = true;
    const wheel = (e: WheelEvent): void => { if (!this.full) return; e.preventDefault(); this.setZoom(this.zoom * (e.deltaY < 0 ? 1.25 : 0.8)); };
    this.canvas.addEventListener('wheel', wheel, { passive: false });
    this.cleanup.push(() => this.canvas.removeEventListener('wheel', wheel));
    const keys = (e: KeyboardEvent): void => { if (!this.full) return; if (e.key === '+' || e.key === '=') this.setZoom(this.zoom * 1.5); else if (e.key === '-') this.setZoom(this.zoom / 1.5); };
    window.addEventListener('keydown', keys);
    this.cleanup.push(() => window.removeEventListener('keydown', keys));
    this.box.append(this.canvas, this.controls, this.info);
    this.box.hidden = true;
    const style = document.createElement('style');
    style.textContent = `.ew-map{position:absolute;top:calc(100px + env(safe-area-inset-top,0px));right:12px;width:148px;z-index:21;pointer-events:auto;color:#f1ead8;font-size:12px;text-shadow:0 1px 2px #000}
.ew-map canvas{width:100%;aspect-ratio:1;border:2px solid #c9b990;border-radius:50%;background:#172b2c;cursor:pointer;display:block}
.ew-map div{margin-top:6px;white-space:pre-line;text-align:right}
.ew-map.full{top:50%;left:50%;right:auto;transform:translate(-50%,-50%);width:min(90vw,72vh);z-index:40}
.ew-map-zoom{display:flex;gap:8px;justify-content:center;margin-top:6px}.ew-map-zoom button{min-width:44px;min-height:44px;border-radius:10px;border:1px solid #c9b990;background:rgba(23,43,44,.9);color:#f1ead8;font:700 16px system-ui;cursor:pointer;touch-action:manipulation}.ew-map-zoom[hidden]{display:none}
.ew-map.full canvas{border-radius:8px;touch-action:none}.ew-map.full div{text-align:center}
@media(max-width:760px),(max-height:500px){.ew-map:not(.full){width:80px;top:calc(98px + env(safe-area-inset-top,0px))}.ew-map:not(.full) div{font-size:10px;width:160px;margin-left:-80px}}
@media(max-height:500px){.ew-map.full{width:min(90vw,52vh)}.ew-map.full div{font-size:10px}}`;
    ctx.services.get(Tokens.Ui).root.append(style, this.box);
  }

  private setZoom(z: number): void { this.zoom = clampZoom(z); this.wait = 0; }

  private toggle(): void {
    this.full = !this.full;
    this.controls.hidden = !this.full;
    if (!this.full) this.zoom = 1;
    this.box.classList.toggle('full', this.full);
    this.wait = 0;
  }

  update(frame: FrameInfo): void {
    const { services } = this.ctx;
    const phase = services.get(Tokens.Game).phase;
    // Hidden while paused or while another panel holds the controls, so it never covers a menu.
    const player = services.get(Tokens.Player);
    const inMatch = services.tryGet(BattleWorldToken)?.matchActive ?? false;
    this.box.hidden = phase !== 'playing' || player.controlsLocked || inMatch;
    if (inMatch && this.full) this.toggle();
    if (this.box.hidden) return;
    if (services.get(Tokens.Input).wasPressed('fullMap')) this.toggle();
    this.wait -= frame.realDt;
    if (this.wait > 0) return;
    this.wait = this.full ? 0.5 : 0.25;
    this.draw();
  }

  private draw(): void {
    const world = this.ctx.services.get(Tokens.World);
    const player = this.ctx.services.get(Tokens.Player);
    const system = this.ctx.services.get(CivilizationWorldToken);
    const g = this.canvas.getContext('2d');
    if (!g || !world.isReady) return;
    const size = this.canvas.width;
    const p = player.position;
    // Full map shows the whole world; minimap is a window around the player.
    const win = mapWindow(this.full, this.zoom, p, world.size);
    const { cx, cz, span } = win;
    const cells = 64;
    const step = size / cells;
    for (let i = 0; i < cells; i++) for (let j = 0; j < cells; j++) {
      const x = cx + ((i + 0.5) / cells - 0.5) * span;
      const z = cz + ((j + 0.5) / cells - 0.5) * span;
      if (Math.abs(x) > world.halfSize || Math.abs(z) > world.halfSize) g.fillStyle = '#10191c';
      else if (world.isWater(x, z)) g.fillStyle = '#24505c';
      else g.fillStyle = `hsl(${hue(world.getBiomeAt(x, z))} 26% ${Math.max(20, Math.min(62, 28 + world.getHeightAt(x, z)))}%)`;
      g.fillRect(i * step, j * step, step + 1, step + 1);
    }
    const at = (x: number, z: number): [number, number] => toCanvas(win, size, x, z);
    const dot = (x: number, z: number, color: string, label = ''): void => {
      const [a, b] = at(x, z);
      g.fillStyle = color;
      g.beginPath(); g.arc(a, b, 4, 0, Math.PI * 2); g.fill();
      if (label && this.full) { g.font = '11px sans-serif'; g.fillText(label, a + 6, b + 4); }
    };
    const known = new Set(world.discoveredRegions);
    const civ = system.civ;
    for (const id of TRIBE_IDS) {
      const s = civ.siteOf(id);
      if (known.has(world.getRegionAt(s.x, s.z))) dot(s.x, s.z, '#ffd27a', civ.economy.def(id).name);
    }
    const villagers = civ.villagers.list();
    const narrative = this.ctx.services.tryGet(NarrativeToken);
    const tracker = narrative?.tracker();
    for (const v of villagers) {
      const companion = !!v.storyId && !!tracker?.companions.some((n) => n.toLowerCase() === v.storyId);
      dot(v.position.x, v.position.z, companion ? '#ffffff' : '#9fe3b0', companion ? `${v.name} (with you)` : v.name);
    }
    // Discovered story sites (undiscovered ones stay hidden so exploration still means something).
    for (const site of system.siteViews().filter((x) => x.discovered)) dot(site.position.x, site.position.z, '#6fd6e8', site.name);
    if (this.full) {
      if (this.clay?.seed !== world.seed) {
        const hint = findClayHint(world.spawnPoint, world);
        this.clay = { seed: world.seed, at: hint, label: hint ? clayLabel(world.spawnPoint, hint, world) : '' };
      }
      if (this.clay.at) dot(this.clay.at.x, this.clay.at.z, '#e0906a', this.clay.label);
    }
    const [px, py] = at(p.x, p.z);
    g.save(); g.translate(px, py); g.rotate(-player.yaw);
    g.fillStyle = '#fff'; g.strokeStyle = '#000';
    g.beginPath(); g.moveTo(0, -10); g.lineTo(6, 7); g.lineTo(-6, 7); g.closePath(); g.fill(); g.stroke();
    g.restore();

    const quest = system.quests.journal().find((q) => q.status === 'active');
    const goal = quest?.objectives.find((o) => !o.done && !o.optional);
    this.info.textContent = [
      `Villagers: ${villagers.length}`,
      tracker?.title ?? quest?.title ?? 'No active mission',
      tracker?.goal ?? (goal ? `${goal.text} (${goal.progress}/${goal.target})` : ''),
      tracker && tracker.companions.length ? `With you: ${tracker.companions.join(', ')}` : '',
      this.full ? `North is up · zoom ${this.zoom.toFixed(1)}× (wheel, +/−, or buttons). Gold: settlements. Green: villagers. White: companions. Cyan: discovered sites. Orange: nearest clay. Tap the map or press the backquote key to close.` : '',
    ].filter(Boolean).join('\n');
  }

  dispose(): void { this.cleanup.splice(0).forEach((f) => f()); }
}

function hue(biome: string): number {
  let h = 0;
  for (const c of biome) h = (h * 31 + c.charCodeAt(0)) % 90;
  return 55 + h;
}
