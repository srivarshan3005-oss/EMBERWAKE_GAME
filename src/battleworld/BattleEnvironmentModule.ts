import * as THREE from 'three';
import { Tokens } from '@/shared/tokens';
import type { FrameInfo, GameContext, GameModule } from '@/shared/contracts/module';
import type { BiomeId } from '@/shared/types';
import type { StructureLayer } from '@/world/StructureLayer';
import type { TerrainSampler } from '@/world/TerrainSampler';
import { WIND } from '@/world/WindUniforms';
import { ClimateServiceToken } from '@/world/ClimateModule';
import type { ClimateSnapshot } from '@/world/ClimateSystem';

interface AmbientStyle {
  color: number;
  size: number;
  /** 0..1 share of the particle pool shown. */
  density: number;
  opacity: number;
  /** m/s vertical motion (negative falls). */
  fall: number;
  /** wind drag factor. */
  drift: number;
  wobble: number;
  /** Only visible at night when true. */
  night?: boolean;
}

const NONE: AmbientStyle = { color: 0xffffff, size: 0.1, density: 0, opacity: 0, fall: 0, drift: 0, wobble: 0 };

function styleFor(biome: BiomeId, temperatureC: number, night: number): AmbientStyle {
  switch (biome) {
    case 'desert':
      return { color: 0xd9b77a, size: 0.17, density: 0.85, opacity: 0.4, fall: 0, drift: 1.2, wobble: 0.3 };
    case 'rainforest':
      return night > 0.45
        ? { color: 0xc8ff5a, size: 0.26, density: 0.45, opacity: 0.2 + 0.7 * night, fall: 0.05, drift: 0.05, wobble: 1.3, night: true }
        : { color: 0xfff3c4, size: 0.09, density: 0.4, opacity: 0.35, fall: -0.1, drift: 0.4, wobble: 0.8 };
    case 'wetland':
    case 'riverbank':
      return { color: 0xdfe9ee, size: 1.5, density: 0.35, opacity: 0.08 + 0.05 * night, fall: 0, drift: 0.3, wobble: 0.2 };
    case 'alpine':
    case 'highland':
      return temperatureC < 4
        ? { color: 0xffffff, size: 0.12, density: 0.9, opacity: 0.8, fall: -1.7, drift: 0.9, wobble: 0.5 }
        : { color: 0xb7b2a8, size: 0.1, density: 0.35, opacity: 0.25, fall: 0, drift: 1, wobble: 0.3 };
    case 'ruins':
      return { color: 0xff8a3d, size: 0.13, density: 0.45, opacity: 0.35 + 0.4 * night, fall: 0.9, drift: 0.6, wobble: 0.7 };
    case 'beach':
    case 'shallows':
    case 'deep_water':
      return { color: 0xffffff, size: 0.1, density: 0.5, opacity: 0.22, fall: -0.1, drift: 1.2, wobble: 0.4 };
    case 'grassland':
    case 'fertile_valley':
      return { color: 0xf4f1c8, size: 0.08, density: 0.3, opacity: 0.3, fall: -0.05, drift: 0.7, wobble: 0.6 };
    default:
      return NONE;
  }
}

const RAIN_BOX = 34;
const RAIN_HEIGHT = 26;
const AMBIENT_BOX = 28;
const AMBIENT_HEIGHT = 14;

function softDot(): THREE.Texture | null {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = 32;
  c.height = 32;
  const g = c.getContext('2d');
  if (!g) return null;
  const grd = g.createRadialGradient(16, 16, 0, 16, 16, 16);
  grd.addColorStop(0, 'rgba(255,255,255,1)');
  grd.addColorStop(0.45, 'rgba(255,255,255,.5)');
  grd.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grd;
  g.fillRect(0, 0, 32, 32);
  return new THREE.CanvasTexture(c);
}

/**
 * Scalable atmosphere: 3D rain that follows the camera, weather-driven fog, GPU foliage wind,
 * lightning, and one particle pool restyled per biome (dust, fireflies, mist, snow, embers, spray).
 */
export class BattleEnvironmentModule implements GameModule {
  readonly id = 'battle-environment';
  readonly dependsOn = ['world', 'player', 'climate', 'game'] as const;
  private ctx!: GameContext;
  private rain!: THREE.LineSegments;
  private rainBase!: Float32Array;
  private rainMax = 600;
  private rainLevel = 0;
  private rainTarget = 0;
  private ambient!: THREE.Points;
  private ambientBase!: Float32Array;
  private ambientPhase!: Float32Array;
  private ambientMax = 300;
  private ambientTex: THREE.Texture | null = null;
  private style: AmbientStyle = NONE;
  private readonly curColor = new THREE.Color(0xffffff);
  private curSize = 0.1;
  private curOpacity = 0;
  private curDensity = 0;
  private fogFactor = 1;
  private fogTarget = 1;
  private snap: ClimateSnapshot | null = null;
  private sampleTimer = 0;
  private lightning = 0;
  private nextLightning = 8;
  private flash!: THREE.AmbientLight;
  private flashEl!: HTMLDivElement;
  private layer: StructureLayer | null = null;
  private indoors = false;

  init(ctx: GameContext): void {
    this.ctx = ctx;
    const q = ctx.config.quality;
    this.rainMax = q === 'low' ? 320 : q === 'medium' ? 700 : 1300;
    this.ambientMax = q === 'low' ? 140 : q === 'medium' ? 260 : 420;
    const terrain = (ctx.services.get(Tokens.World) as unknown as { terrain?: TerrainSampler }).terrain;
    this.layer = terrain?.structureLayer ?? null;

    const rg = new THREE.BufferGeometry();
    this.rainBase = new Float32Array(this.rainMax * 3);
    for (let i = 0; i < this.rainMax; i++) {
      this.rainBase[i * 3] = (Math.random() * 2 - 1) * RAIN_BOX;
      this.rainBase[i * 3 + 1] = Math.random() * RAIN_HEIGHT;
      this.rainBase[i * 3 + 2] = (Math.random() * 2 - 1) * RAIN_BOX;
    }
    rg.setAttribute('position', new THREE.BufferAttribute(new Float32Array(this.rainMax * 6), 3));
    this.rain = new THREE.LineSegments(rg, new THREE.LineBasicMaterial({ color: 0xbcd6ea, transparent: true, opacity: 0.45, depthWrite: false, fog: true }));
    this.rain.frustumCulled = false;
    this.rain.visible = false;
    ctx.render.scene.add(this.rain);

    const ag = new THREE.BufferGeometry();
    this.ambientBase = new Float32Array(this.ambientMax * 3);
    this.ambientPhase = new Float32Array(this.ambientMax);
    for (let i = 0; i < this.ambientMax; i++) {
      this.ambientBase[i * 3] = (Math.random() * 2 - 1) * AMBIENT_BOX;
      this.ambientBase[i * 3 + 1] = Math.random() * AMBIENT_HEIGHT;
      this.ambientBase[i * 3 + 2] = (Math.random() * 2 - 1) * AMBIENT_BOX;
      this.ambientPhase[i] = Math.random() * Math.PI * 2;
    }
    ag.setAttribute('position', new THREE.BufferAttribute(new Float32Array(this.ambientMax * 3), 3));
    this.ambientTex = softDot();
    this.ambient = new THREE.Points(ag, new THREE.PointsMaterial({ size: 0.1, map: this.ambientTex ?? undefined, transparent: true, depthWrite: false, opacity: 0, color: 0xffffff, sizeAttenuation: true }));
    this.ambient.frustumCulled = false;
    this.ambient.visible = false;
    ctx.render.scene.add(this.ambient);

    this.flash = new THREE.AmbientLight(0xcfe0ff, 0);
    ctx.render.scene.add(this.flash);
    this.flashEl = document.createElement('div');
    this.flashEl.setAttribute('aria-hidden', 'true');
    this.flashEl.style.cssText = 'position:absolute;inset:0;z-index:1;pointer-events:none;background:#dfe9ff;opacity:0';
    ctx.services.get(Tokens.Ui).root.appendChild(this.flashEl);
  }

  dispose(): void {
    for (const o of [this.rain, this.ambient]) {
      o.removeFromParent();
      o.geometry.dispose();
      (o.material as THREE.Material).dispose();
    }
    this.ambientTex?.dispose();
    this.flash.removeFromParent();
    this.flashEl.remove();
  }

  update(frame: FrameInfo): void {
    const game = this.ctx.services.get(Tokens.Game);
    if (game.phase !== 'playing' && game.phase !== 'menu') return;
    const world = this.ctx.services.get(Tokens.World);
    const player = this.ctx.services.get(Tokens.Player);
    const climate = this.ctx.services.tryGet(ClimateServiceToken);
    const dt = Math.min(frame.realDt, 0.1);
    const pos = game.phase === 'menu' ? world.spawnPoint : player.position;
    const night = 1 - world.clock.daylight;

    this.sampleTimer -= dt;
    if (this.sampleTimer <= 0 && climate) {
      this.sampleTimer = 0.5;
      this.snap = climate.getAt(pos);
      const w = this.snap.weather;
      this.rainTarget = w === 'storm' ? 1 : w === 'rain' ? 0.55 : 0;
      this.fogTarget = w === 'fog' ? 0.36 : w === 'storm' ? 0.55 : w === 'rain' ? 0.76 : w === 'cloudy' ? 0.93 : 1;
      WIND.heading.value = (this.snap.windDirectionDeg * Math.PI) / 180;
      this.indoors = Boolean(this.layer?.shellAt(pos.x, pos.z)) && game.phase === 'playing';
      this.style = styleFor(this.snap.biome, this.snap.temperatureC, night);
    }
    const snap = this.snap;
    // wind
    WIND.time.value += dt;
    const windTarget = snap ? Math.max(0.2, Math.min(2.4, snap.windSpeedMps / 6)) : 0.4;
    WIND.strength.value += (windTarget - WIND.strength.value) * Math.min(1, dt * 0.8);
    const windX = Math.cos(WIND.heading.value) * WIND.strength.value * 2.2;
    const windZ = Math.sin(WIND.heading.value) * WIND.strength.value * 2.2;

    // fog
    this.fogFactor += (this.fogTarget - this.fogFactor) * Math.min(1, dt * 0.5);
    const fog = this.ctx.render.scene.fog as THREE.Fog | null;
    if (fog && this.fogFactor < 0.999) {
      fog.far = Math.max(60, fog.far * this.fogFactor);
      fog.near = fog.near * this.fogFactor * 0.6;
    }

    // rain
    const target = this.indoors ? 0 : this.rainTarget;
    this.rainLevel += (target - this.rainLevel) * Math.min(1, dt * 1.2);
    const cam = this.ctx.render.camera.position;
    if (this.rainLevel > 0.02) {
      this.rain.visible = true;
      const count = Math.floor(this.rainMax * this.rainLevel);
      const posAttr = this.rain.geometry.getAttribute('position') as THREE.BufferAttribute;
      const arr = posAttr.array as Float32Array;
      const fall = 26 + 14 * this.rainLevel;
      const slantX = windX * 0.35;
      const slantZ = windZ * 0.35;
      for (let i = 0; i < count; i++) {
        let y = (this.rainBase[i * 3 + 1] as number) - fall * dt;
        if (y < 0) y += RAIN_HEIGHT;
        this.rainBase[i * 3 + 1] = y;
        const x = cam.x + (this.rainBase[i * 3] as number);
        const z = cam.z + (this.rainBase[i * 3 + 2] as number);
        const wy = cam.y - 6 + y;
        arr[i * 6] = x;
        arr[i * 6 + 1] = wy;
        arr[i * 6 + 2] = z;
        arr[i * 6 + 3] = x + slantX * 0.05;
        arr[i * 6 + 4] = wy + 0.9;
        arr[i * 6 + 5] = z + slantZ * 0.05;
      }
      this.rain.geometry.setDrawRange(0, count * 2);
      posAttr.needsUpdate = true;
      (this.rain.material as THREE.LineBasicMaterial).opacity = 0.25 + 0.3 * this.rainLevel;
    } else {
      this.rain.visible = false;
    }

    // lightning
    if (snap?.weather === 'storm' && !this.indoors) {
      this.nextLightning -= dt;
      if (this.nextLightning <= 0) {
        this.lightning = 1;
        this.nextLightning = 5 + Math.random() * 11;
      }
    }
    if (this.lightning > 0) {
      this.lightning = Math.max(0, this.lightning - dt * 2.6);
      const f = this.lightning > 0.55 ? 1 : this.lightning > 0.4 ? 0.2 : this.lightning;
      this.flash.intensity = f * 2.1;
      this.flashEl.style.opacity = String(f * 0.18);
    } else if (this.flash.intensity !== 0) {
      this.flash.intensity = 0;
      this.flashEl.style.opacity = '0';
    }

    this.updateAmbient(dt, cam, windX, windZ, frame.time);
  }

  private updateAmbient(dt: number, cam: THREE.Vector3, windX: number, windZ: number, time: number): void {
    const s = this.style;
    const k = Math.min(1, dt * 1.5);
    this.curDensity += (s.density - this.curDensity) * k;
    this.curOpacity += (s.opacity - this.curOpacity) * k;
    this.curSize += (s.size - this.curSize) * k;
    this.curColor.lerp(new THREE.Color(s.color), k);
    const mat = this.ambient.material as THREE.PointsMaterial;
    mat.color.copy(this.curColor);
    mat.size = this.curSize;
    mat.opacity = this.curOpacity;
    const count = Math.floor(this.ambientMax * this.curDensity);
    if (count < 4 || this.curOpacity < 0.02) {
      this.ambient.visible = false;
      return;
    }
    this.ambient.visible = true;
    const posAttr = this.ambient.geometry.getAttribute('position') as THREE.BufferAttribute;
    const arr = posAttr.array as Float32Array;
    for (let i = 0; i < count; i++) {
      let x = (this.ambientBase[i * 3] as number) + (windX * s.drift - 0) * dt;
      let y = (this.ambientBase[i * 3 + 1] as number) + s.fall * dt;
      let z = (this.ambientBase[i * 3 + 2] as number) + windZ * s.drift * dt;
      const ph = this.ambientPhase[i] as number;
      x += Math.sin(time * 0.9 + ph) * s.wobble * dt;
      z += Math.cos(time * 0.8 + ph * 1.3) * s.wobble * dt;
      if (x > AMBIENT_BOX) x -= 2 * AMBIENT_BOX;
      else if (x < -AMBIENT_BOX) x += 2 * AMBIENT_BOX;
      if (z > AMBIENT_BOX) z -= 2 * AMBIENT_BOX;
      else if (z < -AMBIENT_BOX) z += 2 * AMBIENT_BOX;
      if (y > AMBIENT_HEIGHT) y -= AMBIENT_HEIGHT;
      else if (y < 0) y += AMBIENT_HEIGHT;
      this.ambientBase[i * 3] = x;
      this.ambientBase[i * 3 + 1] = y;
      this.ambientBase[i * 3 + 2] = z;
      arr[i * 3] = cam.x + x;
      arr[i * 3 + 1] = cam.y - 3 + y;
      arr[i * 3 + 2] = cam.z + z;
    }
    this.ambient.geometry.setDrawRange(0, count);
    posAttr.needsUpdate = true;
  }
}
