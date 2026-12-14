import { WORLD_HALF } from '@/config/constants';
import { BIOME_COLORS, type TerrainSample, type TerrainSampler } from '@/world/TerrainSampler';
import type { BattleLayout } from './types';

export const MAP_PX = 256;
export const MAP_MPP = (2 * WORLD_HALF) / MAP_PX;

/** Progressive terrain raster used by the minimap and full map (hill-shaded biome colours). */
export class BaseMap {
  readonly canvas: HTMLCanvasElement;
  private readonly ctx2d: CanvasRenderingContext2D;
  private readonly heights = new Float32Array(MAP_PX * MAP_PX);
  private readonly biomes = new Array<TerrainSample['biome']>(MAP_PX * MAP_PX);
  private next = 0;
  ready = false;

  constructor(private readonly sampler: TerrainSampler, private readonly layout: BattleLayout) {
    this.canvas = document.createElement('canvas');
    this.canvas.width = MAP_PX;
    this.canvas.height = MAP_PX;
    const c = this.canvas.getContext('2d');
    if (!c) throw new Error('2D canvas unavailable');
    this.ctx2d = c;
    this.ctx2d.fillStyle = '#16303f';
    this.ctx2d.fillRect(0, 0, MAP_PX, MAP_PX);
  }

  get progress(): number {
    return this.next / (MAP_PX * MAP_PX);
  }

  /** Samples terrain within the time budget (ms); paints the final image when sampling completes. */
  step(budgetMs: number): void {
    if (this.ready) return;
    const start = performance.now();
    const s: TerrainSample = { height: 0, region: 'verdant_expanse', biome: 'rainforest', river: 0 };
    while (this.next < MAP_PX * MAP_PX && performance.now() - start < budgetMs) {
      for (let k = 0; k < 64 && this.next < MAP_PX * MAP_PX; k++, this.next++) {
        const i = this.next % MAP_PX;
        const j = Math.floor(this.next / MAP_PX);
        this.sampler.sample(-WORLD_HALF + (i + 0.5) * MAP_MPP, -WORLD_HALF + (j + 0.5) * MAP_MPP, s);
        this.heights[this.next] = s.height;
        this.biomes[this.next] = s.biome;
      }
    }
    if (this.next >= MAP_PX * MAP_PX) this.paint();
  }

  private paint(): void {
    const img = this.ctx2d.createImageData(MAP_PX, MAP_PX);
    const h = this.heights;
    const at = (i: number, j: number): number => h[Math.max(0, Math.min(MAP_PX - 1, j)) * MAP_PX + Math.max(0, Math.min(MAP_PX - 1, i))] as number;
    for (let j = 0; j < MAP_PX; j++) {
      for (let i = 0; i < MAP_PX; i++) {
        const k = j * MAP_PX + i;
        const height = h[k] as number;
        let r: number;
        let g: number;
        let b: number;
        if (height < 0) {
          const d = Math.min(1, -height / 9);
          r = 0.2 - 0.1 * d;
          g = 0.5 - 0.22 * d;
          b = 0.68 - 0.18 * d;
        } else {
          const base = BIOME_COLORS[this.biomes[k] as TerrainSample['biome']];
          const shade = 1 + Math.max(-0.4, Math.min(0.4, (at(i - 1, j) - at(i + 1, j) + at(i, j - 1) - at(i, j + 1)) * 0.03));
          r = base[0] * shade;
          g = base[1] * shade;
          b = base[2] * shade;
        }
        img.data[k * 4] = Math.max(0, Math.min(255, r * 255));
        img.data[k * 4 + 1] = Math.max(0, Math.min(255, g * 255));
        img.data[k * 4 + 2] = Math.max(0, Math.min(255, b * 255));
        img.data[k * 4 + 3] = 255;
      }
    }
    this.ctx2d.putImageData(img, 0, 0);
    // Roads and bridges drawn into the raster so both maps share them.
    const px = (v: number): number => (v + WORLD_HALF) / MAP_MPP;
    this.ctx2d.lineCap = 'round';
    this.ctx2d.lineJoin = 'round';
    for (const paved of [false, true]) {
      this.ctx2d.strokeStyle = paved ? 'rgba(235,232,222,.92)' : 'rgba(200,170,120,.85)';
      this.ctx2d.lineWidth = paved ? 1.25 : 0.9;
      for (const r of this.layout.roads) {
        if (r.paved !== paved) continue;
        this.ctx2d.beginPath();
        r.points.forEach((p, n) => (n === 0 ? this.ctx2d.moveTo(px(p.x), px(p.z)) : this.ctx2d.lineTo(px(p.x), px(p.z))));
        this.ctx2d.stroke();
      }
    }
    this.ctx2d.strokeStyle = '#7a5a3a';
    this.ctx2d.lineWidth = 1.8;
    for (const b of this.layout.bridges) {
      this.ctx2d.beginPath();
      this.ctx2d.moveTo(px(b.x0), px(b.z0));
      this.ctx2d.lineTo(px(b.x1), px(b.z1));
      this.ctx2d.stroke();
    }
    this.ready = true;
  }
}
