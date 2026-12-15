import { createToken } from '@/core/ServiceRegistry';
import type { GameContext, GameModule, FrameInfo } from '@/shared/contracts/module';
import { Tokens } from '@/shared/tokens';
import type { Vec3 } from '@/shared/types';
import { ClimateSystem, type ClimateSnapshot } from './ClimateSystem';

export interface ClimateService {
  getAt(position: Vec3, hoursAhead?: number): ClimateSnapshot;
  forecast(position: Vec3, periods?: number): ClimateSnapshot[];
  soilMoistureDrainMultiplier(position: Vec3): number;
}

export const ClimateServiceToken = createToken<ClimateService>('ClimateService');

declare module '@/shared/events' {
  interface GameEvents {
    'environment:weatherChanged': { snapshot: ClimateSnapshot };
    'environment:hazardStarted': { kind: 'severe_storm'; region: string; day: number; rainfallMmPerHour: number; windSpeedMps: number };
  }
}

/** Bridges the deterministic climate model into the shared world/game event system. */
export class ClimateModule implements GameModule {
  readonly id = 'climate';
  readonly dependsOn = ['world', 'player', 'game'] as const;
  private ctx!: GameContext;
  private system!: ClimateSystem;
  private lastKey = '';
  private lastHazardKey = '';
  private lastWeatherEmissionAt = -Infinity;
  private overlay!: HTMLDivElement;

  init(ctx: GameContext): void {
    this.ctx = ctx;
    this.system = new ClimateSystem(ctx.services.get(Tokens.World));
    ctx.services.register(ClimateServiceToken, this.system);
    this.overlay = document.createElement('div');
    this.overlay.setAttribute('aria-hidden', 'true');
    this.overlay.style.cssText = 'position:absolute;inset:0;z-index:1;pointer-events:none;opacity:0;transition:opacity 1.4s ease;will-change:opacity;background-size:80px 120px';
    const style = document.createElement('style');
    style.dataset.emberwakeClimate = 'true';
    style.textContent = '@keyframes ew-rainfall { from { background-position:0 0 } to { background-position:-32px 120px } }';
    if (!document.querySelector('style[data-emberwake-climate="true"]')) document.head.appendChild(style);
    ctx.services.get(Tokens.Ui).root.appendChild(this.overlay);
  }

  update(frame: FrameInfo): void {
    if (frame.dt <= 0 || this.ctx.services.get(Tokens.Game).phase !== 'playing') return;
    const pos = this.ctx.services.get(Tokens.Player).position;
    const snapshot = this.system.getAt(pos);
    const key = `${snapshot.day}:${Math.floor(snapshot.hour / 6)}:${snapshot.region}:${snapshot.weather}`;
    if (key === this.lastKey || frame.time - this.lastWeatherEmissionAt < 0.5) return;
    this.lastKey = key;
    this.lastWeatherEmissionAt = frame.time;
    if (snapshot.weather === 'rain' || snapshot.weather === 'storm') {
      this.overlay.style.backgroundImage = 'repeating-linear-gradient(108deg, transparent 0 7px, rgba(190,220,240,.22) 8px, transparent 9px 15px)';
      this.overlay.style.animation = `ew-rainfall ${snapshot.weather === 'storm' ? '0.42s' : '0.72s'} linear infinite`;
      this.overlay.style.opacity = snapshot.weather === 'storm' ? '0.62' : '0.32';
    } else if (snapshot.weather === 'fog') {
      this.overlay.style.animation = 'none';
      this.overlay.style.backgroundImage = 'radial-gradient(ellipse at 50% 48%, rgba(210,220,216,.08), rgba(180,195,195,.34))';
      this.overlay.style.opacity = '0.58';
    } else if (snapshot.weather === 'cloudy') {
      this.overlay.style.animation = 'none';
      this.overlay.style.backgroundImage = 'linear-gradient(rgba(35,45,55,.14), rgba(35,45,55,.14))';
      this.overlay.style.opacity = '0.5';
    } else {
      this.overlay.style.animation = 'none';
      this.overlay.style.backgroundImage = 'none';
      this.overlay.style.opacity = '0';
    }
    this.ctx.events.emit('environment:weatherChanged', { snapshot });
    if (snapshot.severe && this.lastHazardKey !== key) {
      this.lastHazardKey = key;
      this.ctx.events.emit('environment:hazardStarted', {
        kind: 'severe_storm', region: snapshot.region, day: snapshot.day,
        rainfallMmPerHour: snapshot.rainfallMmPerHour, windSpeedMps: snapshot.windSpeedMps,
      });
    }
  }

  dispose(): void {
    this.overlay?.remove();
    document.querySelector('style[data-emberwake-climate="true"]')?.remove();
    this.ctx.services.unregister(ClimateServiceToken);
  }
}
