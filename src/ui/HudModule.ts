import { Vector2 } from 'three';
import { REGION_BY_ID } from '@/shared/regions';
import { buildDiagnostics } from './renderDiagnostics';
import type { GameContext, GameModule, FrameInfo } from '@/shared/contracts/module';
import { Tokens } from '@/shared/tokens';
import { ClimateServiceToken } from '@/world/ClimateModule';

export function formatClock(hour: number): string {
  const h = Math.floor(hour);
  const m = Math.floor((hour - h) * 60);
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

export class HudModule implements GameModule {
  readonly id = 'hud';
  readonly dependsOn = ['ui', 'world', 'player', 'interaction', 'input', 'climate'] as const;
  private ctx!: GameContext;
  private prompt!: HTMLElement;
  private hint!: HTMLElement;
  private banner!: HTMLElement;
  private clock!: HTMLElement;
  private debug!: HTMLElement;
  private bannerTimer: ReturnType<typeof setTimeout> | undefined;
  private showDebug = false;
  private fps = 0;
  private fpsAcc = 0;
  private fpsFrames = 0;

  init(ctx: GameContext): void {
    this.ctx = ctx;
    const root = ctx.services.get(Tokens.Ui).root;
    const mk = (cls: string): HTMLElement => {
      const el = document.createElement('div');
      el.className = cls;
      root.appendChild(el);
      return el;
    };
    this.prompt = mk('ew-panel ew-prompt');
    this.prompt.style.display = 'none';
    this.hint = mk('ew-panel ew-prompt ew-hint');
    this.hint.style.display = 'none';
    this.hint.style.bottom = 'calc(22% + 54px)';
    this.banner = mk('ew-banner');
    this.clock = mk('ew-panel');
    this.clock.style.cssText = 'position:absolute;top:10px;right:12px;padding:6px 12px;font-size:13px;display:none';
    this.debug = mk('ew-panel ew-debug');
    this.debug.style.display = 'none';
    this.showDebug = ctx.config.debug;

    const touch = ctx.services.get(Tokens.Input).isTouch;
    ctx.events.on('interaction:focusChanged', ({ prompt }) => {
      if (!prompt) {
        this.prompt.style.display = 'none';
        return;
      }
      this.prompt.innerHTML = '';
      const key = document.createElement('b');
      key.textContent = touch ? 'USE' : 'E';
      this.prompt.append(key, document.createTextNode(prompt));
      this.prompt.style.display = 'block';
    });
    ctx.events.on('transport:hint', ({ text, key }) => {
      if (!text) { this.hint.style.display = 'none'; return; }
      this.hint.innerHTML = '';
      const hk = document.createElement('b');
      hk.textContent = touch ? 'CART' : (key ?? '\\');
      this.hint.append(hk, document.createTextNode(text));
      this.hint.style.display = 'block';
    });
    ctx.events.on('player:regionChanged', ({ to, isNewDiscovery }) => this.showBanner(REGION_BY_ID[to].name, isNewDiscovery ? 'New region discovered' : REGION_BY_ID[to].description));
    ctx.events.on('game:phaseChanged', ({ to }) => {
      const playing = to === 'playing' || to === 'paused';
      this.clock.style.display = playing ? 'block' : 'none';
      if (!playing) { this.prompt.style.display = 'none'; this.hint.style.display = 'none'; }
    });
  }

  private perfLine(): string {
    const perf = this.ctx.services.tryGet(Tokens.Perf)?.snapshot;
    const gfx = this.ctx.services.tryGet(Tokens.Graphics);
    if (!perf) return '';
    const heap = perf.heapMb === null ? '' : `  heap ${perf.heapMb.toFixed(0)}MB`;
    return `\np95 ${perf.frameMsP95.toFixed(1)}ms  hitches ${perf.longFrames}  geo ${perf.geometries} tex ${perf.textures}${heap}` + (gfx ? `\ntier ${gfx.tier}  res ${(gfx.resolutionScale * 100).toFixed(0)}%` : '');
  }

  private showBanner(title: string, subtitle: string): void {
    this.banner.innerHTML = '';
    this.banner.append(document.createTextNode(title.toUpperCase()));
    const small = document.createElement('small');
    small.textContent = subtitle;
    this.banner.appendChild(small);
    this.banner.classList.add('show');
    clearTimeout(this.bannerTimer);
    this.bannerTimer = setTimeout(() => this.banner.classList.remove('show'), 3600);
  }

  update(frame: FrameInfo): void {
    const { services } = this.ctx;
    const input = services.get(Tokens.Input);
    if (input.wasPressed('debug')) {
      this.showDebug = !this.showDebug;
      this.debug.style.display = this.showDebug ? 'block' : 'none';
    }
    this.fpsAcc += frame.realDt;
    this.fpsFrames++;
    if (this.fpsAcc >= 0.5) {
      this.fps = this.fpsFrames / this.fpsAcc;
      this.fpsAcc = 0;
      this.fpsFrames = 0;
      const world = services.get(Tokens.World);
      const climate = services.get(ClimateServiceToken).getAt(services.get(Tokens.Player).position);
      const weather = climate.weather === 'clear' ? 'Clear' : climate.weather[0]?.toUpperCase() + climate.weather.slice(1);
      this.clock.textContent = `Day ${world.clock.day} · ${formatClock(world.clock.hour)} · ${weather} ${climate.temperatureC.toFixed(0)}°C`;
      if (this.showDebug) {
        const p = services.get(Tokens.Player).position;
        const info = this.ctx.render.renderer.info;
        const w = world as unknown as { loadedChunkCount?: number };
        this.debug.style.display = 'block';
        const r = this.ctx.render.renderer;
        const buffer = r.getDrawingBufferSize(new Vector2());
        const css = r.getSize(new Vector2());
        const perf = services.tryGet(Tokens.Perf)?.snapshot;
        const diag = buildDiagnostics({
          screenWidth: window.screen.width, screenHeight: window.screen.height, devicePixelRatio: window.devicePixelRatio || 1,
          cssWidth: css.x, cssHeight: css.y, bufferWidth: buffer.x, bufferHeight: buffer.y,
          fps: this.fps, frameMs: this.fps > 0 ? 1000 / this.fps : 0, drawCalls: info.render.calls, triangles: info.render.triangles,
          heapMb: perf?.heapMb ?? null,
        });
        this.debug.textContent =
          `${this.ctx.config.quality} tier\n${diag.lines.join('\n')}\n` +
          `pos ${p.x.toFixed(1)}, ${p.y.toFixed(1)}, ${p.z.toFixed(1)}\n` +
          `${world.getRegionAt(p.x, p.z)} / ${world.getBiomeAt(p.x, p.z)}\n` +
          `seed ${world.seed}  chunks ${w.loadedChunkCount ?? '?'}\n` +
          this.perfLine().trimStart();
      }
    }
  }
}
