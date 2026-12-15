import * as THREE from 'three';
import { runtimeSettings } from '@/config/runtimeSettings';
import type { GameConfig, RenderContext } from '@/shared/contracts/module';
import type { WorldStreaming } from '@/world/WorldModule';
import type { GraphicsSettings, Level3 } from './settingsModel';

export interface ResolvedGraphics {
  pixelRatio: number;
  shadows: boolean;
  chunkRadius: number;
  cameraFar: number;
  frameCap: number;
  particleScale: number;
  environmentScale: number;
  adaptive: boolean;
}

const LEVEL_SCALE: Record<Level3, number> = { low: 0.25, medium: 0.6, high: 1 };

/** Pure: turn user settings + device + config into concrete renderer values. */
export function resolveGraphics(s: GraphicsSettings, devicePixelRatio: number, isTouch: boolean): ResolvedGraphics {
  const mobile = s.mobileMode || (isTouch && s.preset === 'auto');
  let chunkRadius = s.renderDistance, scale = s.renderScale, shadows = s.shadows, frameCap: number = s.frameCap;
  let particles = LEVEL_SCALE[s.particles], environment = LEVEL_SCALE[s.environment];
  if (mobile) {
    chunkRadius = Math.min(chunkRadius, 4); scale = Math.min(scale, 0.85); shadows = false;
    frameCap = frameCap === 0 || frameCap > 45 ? 45 : frameCap;
    particles = Math.min(particles, LEVEL_SCALE.low); environment = Math.min(environment, LEVEL_SCALE.medium);
  }
  const clampedDpr = Math.min(Math.max(devicePixelRatio || 1, 1), 2);
  return {
    pixelRatio: Math.max(0.5, clampedDpr * scale), shadows, chunkRadius, cameraFar: chunkRadius * 64 + 256, frameCap,
    particleScale: particles, environmentScale: environment, adaptive: s.adaptiveResolution,
  };
}

/** Pure adaptive-resolution tracker: lowers scale when frames run long, restores it when there is headroom. */
export class AdaptiveResolution {
  scale = 1;
  private avg = 1 / 60;
  private since = 0;
  static readonly MIN = 0.6;
  update(dt: number, targetFps: number): number {
    if (!(dt > 0) || dt > 0.5) return this.scale;
    this.avg += (dt - this.avg) * 0.1;
    this.since += dt;
    if (this.since < 1) return this.scale;
    this.since = 0;
    const target = 1 / Math.max(20, targetFps);
    if (this.avg > target * 1.2) this.scale = Math.max(AdaptiveResolution.MIN, this.scale - 0.05);
    else if (this.avg < target * 0.85) this.scale = Math.min(1, this.scale + 0.025);
    return this.scale;
  }
  reset(): void { this.scale = 1; this.avg = 1 / 60; this.since = 0; }
}

/**
 * The single graphics controller. Owned by FlowModule (it replaces the old inline applySettings);
 * nothing else touches renderer pixel ratio, shadow flags, camera far or frame cap.
 */
export class GraphicsController {
  readonly adaptive = new AdaptiveResolution();
  private resolved: ResolvedGraphics | null = null;
  private lastShadows: boolean | null = null;
  private appliedPixelRatio = 0;

  constructor(
    private readonly render: RenderContext,
    private readonly world: Pick<WorldStreaming, 'setViewDistance' | 'setShadows'> | null,
    private readonly config: Pick<GameConfig, 'quality'>,
    private readonly isTouch: boolean,
    private readonly dpr: () => number = () => (typeof window === 'undefined' ? 1 : window.devicePixelRatio || 1),
  ) {}

  get current(): ResolvedGraphics | null { return this.resolved; }

  /** The preset used when the player chooses 'auto'. */
  autoLevel(): Level3 { return this.config.quality; }

  apply(s: GraphicsSettings): ResolvedGraphics {
    const r = resolveGraphics(s, this.dpr(), this.isTouch);
    this.resolved = r;
    this.adaptive.reset();
    this.setPixelRatio(r.pixelRatio);
    if (this.lastShadows !== r.shadows) {
      this.render.renderer.shadowMap.enabled = r.shadows;
      this.render.renderer.shadowMap.needsUpdate = true;
      // Materials compiled with the old shadow state must be rebuilt.
      this.render.scene.traverse((o) => {
        if (!(o instanceof THREE.Mesh)) return;
        const mats = Array.isArray(o.material) ? o.material : [o.material];
        for (const m of mats) m.needsUpdate = true;
      });
      this.lastShadows = r.shadows;
    }
    this.world?.setShadows(r.shadows);
    this.world?.setViewDistance(r.chunkRadius);
    this.render.camera.far = r.cameraFar;
    this.render.camera.updateProjectionMatrix();
    runtimeSettings.frameCap = r.frameCap;
    runtimeSettings.particleScale = r.particleScale;
    runtimeSettings.environmentScale = r.environmentScale;
    return r;
  }

  /** Call once per frame with the real frame time. Only acts when adaptive resolution is enabled. */
  update(realDt: number): void {
    const r = this.resolved;
    if (!r?.adaptive) return;
    const scale = this.adaptive.update(realDt, r.frameCap || 60);
    this.setPixelRatio(Math.max(0.5, r.pixelRatio * scale));
  }

  private setPixelRatio(ratio: number): void {
    if (Math.abs(ratio - this.appliedPixelRatio) < 0.01) return;
    this.appliedPixelRatio = ratio;
    this.render.renderer.setPixelRatio(ratio);
    const size = this.render.renderer.getSize(new THREE.Vector2());
    this.render.renderer.setSize(size.x, size.y, false);
  }
}
