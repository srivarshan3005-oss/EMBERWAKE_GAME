import type * as THREE from 'three';
import { runtimeSettings } from '@/config/runtimeSettings';
import { renderTargetRatio } from '@/game/renderTarget';
import { MIN_RESOLUTION_SCALE, QUALITY_ORDER, QUALITY_PROFILES, farPlaneFor } from '@/config/qualityProfiles';
import type { EventBus } from '@/core/EventBus';
import type { IGraphicsService, IPerformanceService, QualityPreference, QualityProfile, QualityTier } from '@/shared/contracts/engine';
import type { GameConfig, RenderContext } from '@/shared/contracts/module';
import type { GameEvents } from '@/shared/events';
import '@/shared/contracts/engineEvents';

export interface GraphicsDeps {
  render: Pick<RenderContext, 'scene' | 'camera'> & { renderer: { setPixelRatio(ratio: number): void; shadowMap: { enabled: boolean } } };
  config: Pick<GameConfig, 'quality' | 'shadows'>;
  events: EventBus<GameEvents>;
  perf?: IPerformanceService;
  devicePixelRatio?: () => number;
  /** CSS viewport and the largest drawing-buffer edge the GPU accepts. Needed for a render-target request. */
  viewport?: () => { cssWidth: number; cssHeight: number; maxBufferEdge: number } | undefined;
  /** True on touch-first devices: render-target requests are ignored there to protect battery and memory. */
  isTouch?: () => boolean;
}

const ADAPT_INTERVAL_SECONDS = 1;

/**
 * Applies a quality tier to the live renderer and, when enabled, trades render resolution first and
 * tier second to hold the target frame rate. It never exceeds the tier the player's setting resolves to.
 * Shadows can be switched off and back on at runtime, but only up to what the renderer was created for
 * (shadow-casting lights and receivers are built once at boot from the saved quality setting).
 */
export class GraphicsController implements IGraphicsService {
  tier: QualityTier;
  baseTier: QualityTier;
  resolutionScale = 1;
  profile: Readonly<QualityProfile>;
  private adaptive = true;
  private timer = 0;
  private readonly shadowCapable: boolean;

  constructor(private readonly deps: GraphicsDeps) {
    this.baseTier = this.tier = deps.config.quality;
    this.profile = QUALITY_PROFILES[this.tier];
    this.shadowCapable = deps.config.shadows;
  }

  setAdaptive(enabled: boolean): void {
    this.adaptive = enabled;
    this.timer = 0;
  }

  /** Re-apply the current tier, e.g. after the premium render preferences changed. */
  refresh(): void { this.apply('settings'); }

  setTier(preference: QualityPreference): void {
    this.baseTier = preference === 'auto' ? this.deps.config.quality : preference;
    this.tier = this.baseTier;
    this.resolutionScale = 1;
    this.apply('settings');
  }

  /** Call once per frame. Only acts while the simulation runs and adaptive quality is on. */
  tick(dt: number, simulating: boolean): boolean {
    const perf = this.deps.perf;
    if (!this.adaptive || !simulating || !perf) return false;
    this.timer += dt;
    if (this.timer < ADAPT_INTERVAL_SECONDS) return false;
    this.timer = 0;
    const advice = perf.advice();
    if (advice === 'hold') return false;
    const changed = advice === 'lower' ? this.stepDown() : this.stepUp();
    perf.acknowledge();
    if (changed) this.apply('adaptive');
    return changed;
  }

  private stepDown(): boolean {
    if (this.resolutionScale > MIN_RESOLUTION_SCALE + 1e-6) {
      this.resolutionScale = Math.max(MIN_RESOLUTION_SCALE, round(this.resolutionScale - 0.1));
      return true;
    }
    const rank = QUALITY_ORDER.indexOf(this.tier);
    if (rank <= 0) return false;
    this.tier = QUALITY_ORDER[rank - 1]!;
    this.resolutionScale = 0.85;
    return true;
  }

  private stepUp(): boolean {
    if (this.resolutionScale < 1 - 1e-6) {
      this.resolutionScale = Math.min(1, round(this.resolutionScale + 0.1));
      return true;
    }
    const rank = QUALITY_ORDER.indexOf(this.tier);
    if (rank >= QUALITY_ORDER.indexOf(this.baseTier)) return false;
    this.tier = QUALITY_ORDER[rank + 1]!;
    this.resolutionScale = 0.9;
    return true;
  }

  private apply(reason: 'settings' | 'adaptive'): void {
    const { render, devicePixelRatio, events } = this.deps;
    const base = QUALITY_PROFILES[this.tier];
    // Ultra / Cinematic extend the High tier only; lower tiers (including adaptive step-downs) never get the bonus.
    const bonus = this.tier === 'high' ? runtimeSettings.viewDistanceBonus : 0;
    this.profile = bonus > 0 ? { ...base, viewDistanceChunks: Math.min(8, base.viewDistanceChunks + bonus) } : base;
    const dpr = devicePixelRatio?.() ?? (typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1);
    let ratio = Math.min(dpr, this.profile.maxPixelRatio);
    const view = this.deps.viewport?.();
    const wantTarget = runtimeSettings.renderTargetHeight > 0 && this.tier === 'high' && !(this.deps.isTouch?.() ?? false);
    let reached = !wantTarget;
    if (wantTarget && view) {
      const t = renderTargetRatio(runtimeSettings.renderTargetHeight, view.cssWidth, view.cssHeight, view.maxBufferEdge);
      ratio = t.pixelRatio; reached = t.reached;
    } else if (wantTarget) reached = false;
    const finalRatio = Math.max(0.5, ratio * this.resolutionScale);
    render.renderer.setPixelRatio(finalRatio);
    runtimeSettings.renderReadout = {
      bufferWidth: view ? Math.round(view.cssWidth * finalRatio) : 0, bufferHeight: view ? Math.round(view.cssHeight * finalRatio) : 0,
      pixelRatio: finalRatio, targetHeight: wantTarget ? runtimeSettings.renderTargetHeight : 0,
      // A target is only "reached" at full resolution scale: adaptive scaling that lowers it is reported honestly.
      targetReached: reached && this.resolutionScale >= 0.999, viewChunks: this.profile.viewDistanceChunks,
    };
    const shadows = this.profile.shadows && this.shadowCapable;
    if (render.renderer.shadowMap.enabled !== shadows) {
      render.renderer.shadowMap.enabled = shadows;
      // three.js bakes the shadow mode into compiled programs: every material must recompile after a toggle.
      render.scene.traverse((node) => {
        const material = (node as THREE.Mesh).material as THREE.Material | THREE.Material[] | undefined;
        if (material) for (const m of Array.isArray(material) ? material : [material]) m.needsUpdate = true;
      });
    }
    render.camera.far = farPlaneFor(this.profile.viewDistanceChunks);
    render.camera.updateProjectionMatrix();
    events.emit('engine:qualityChanged', { tier: this.tier, resolutionScale: this.resolutionScale, reason });
  }
}

function round(value: number): number {
  return Math.round(value * 100) / 100;
}
