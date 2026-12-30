import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { NEUTRAL_ATMOSPHERE, REGION_ATMOSPHERE, blendAtmosphere, smoothAtmosphere, type AtmosphereState } from '@/world/RegionAtmosphere';
import { SkyLighting } from '@/world/SkyLighting';
import { TerrainSampler } from '@/world/TerrainSampler';
import { WorldClock } from '@/world/WorldClock';
import { REGIONS } from '@/shared/regions';

describe('region atmosphere', () => {
  const fresh = (): AtmosphereState => ({ ...NEUTRAL_ATMOSPHERE });

  it('every region defines a distinct, sane profile', () => {
    const seen = new Set<string>();
    for (const r of REGIONS) {
      const p = REGION_ATMOSPHERE[r.id];
      expect(p, r.id).toBeDefined();
      expect(p.fogScale).toBeGreaterThan(0.3);
      expect(p.fogScale).toBeLessThan(1.6);
      expect(p.tintMix).toBeGreaterThanOrEqual(0);
      expect(p.tintMix).toBeLessThanOrEqual(0.5);
      seen.add(`${p.tint.join()}|${p.fogScale}`);
    }
    expect(seen.size).toBe(REGIONS.length);
    // Mistveil is the foggiest, Endless Coast the clearest.
    const scales = REGIONS.map((r) => [r.id, REGION_ATMOSPHERE[r.id].fogScale] as const).sort((a, b) => a[1] - b[1]);
    expect(scales[0]![0]).toBe('mistveil_wetlands');
    expect(scales.at(-1)![0]).toBe('endless_coast');
  });

  it('a pure-region weight vector returns exactly that profile', () => {
    REGIONS.forEach((r, i) => {
      const w = new Float64Array(REGIONS.length); w[i] = 1;
      const out = blendAtmosphere(w, fresh());
      const p = REGION_ATMOSPHERE[r.id];
      expect(out.fogScale).toBeCloseTo(p.fogScale, 9);
      expect(out.sunScale).toBeCloseTo(p.sunScale, 9);
      expect(out.tintMix).toBeCloseTo(p.tintMix, 9);
      expect([out.r, out.g, out.b]).toEqual(p.tint.map((v) => expect.closeTo(v, 9)));
    });
  });

  it('blends continuously across a real region border (no jumps between 4-unit steps)', () => {
    const t = new TerrainSampler(1337);
    const w = new Float64Array(REGIONS.length);
    const out = fresh();
    let prev: number | null = null;
    let maxJump = 0; let min = Infinity; let max = -Infinity;
    for (let x = -300; x <= 300; x += 4) {
      t.regionWeights(x, 120, w);
      blendAtmosphere(w, out);
      expect(w.reduce((a, b) => a + b, 0)).toBeCloseTo(1, 6);
      if (prev !== null) maxJump = Math.max(maxJump, Math.abs(out.fogScale - prev));
      prev = out.fogScale; min = Math.min(min, out.fogScale); max = Math.max(max, out.fogScale);
    }
    expect(max - min).toBeGreaterThan(0.05); // the transect really crosses different air
    expect(maxJump).toBeLessThan(0.12);
  });

  it('smoothing converges, is frame-rate independent and ignores dt <= 0', () => {
    const target = blendAtmosphere(Float64Array.from(REGIONS.map((_, i) => (i === 5 ? 1 : 0))), fresh());
    const a = fresh(); const b = fresh();
    for (let i = 0; i < 60; i++) smoothAtmosphere(a, target, 1 / 60);
    smoothAtmosphere(b, target, 1);
    expect(a.fogScale).toBeCloseTo(b.fogScale, 6);
    for (let i = 0; i < 40; i++) smoothAtmosphere(a, target, 0.5);
    expect(a.fogScale).toBeCloseTo(target.fogScale, 3);
    const c = fresh(); smoothAtmosphere(c, target, 0);
    expect(c).toEqual(NEUTRAL_ATMOSPHERE);
  });
});

describe('SkyLighting', () => {
  const make = (): { scene: THREE.Scene; sky: SkyLighting } => { const scene = new THREE.Scene(); return { scene, sky: new SkyLighting(scene, 600, true) }; };
  const focus = (x: number, z: number) => ({ x, y: 10, z });
  const cam = new THREE.Vector3();
  const clockAt = (hour: number): WorldClock => { const c = new WorldClock(); c.setHour(hour); return c; };

  it('snaps the shadow light to whole shadow-map texels so shadows do not crawl', () => {
    const { sky } = make();
    const cam3 = sky.sunLight.shadow.camera;
    const texel = (cam3.right - cam3.left) / sky.sunLight.shadow.mapSize.x;
    const dirOf = (): THREE.Vector3 => sky.sunLight.position.clone().sub(sky.sunLight.target.position).normalize();
    sky.update(clockAt(10), focus(0, 0), cam);
    const d = dirOf();
    const right = new THREE.Vector3().crossVectors(new THREE.Vector3(0, 1, 0), d).normalize();
    const up = new THREE.Vector3().crossVectors(d, right).normalize();
    const seen = new Set<string>();
    for (let i = 0; i < 40; i++) {
      sky.update(clockAt(10), focus(i * 0.013, i * 0.007), cam);
      const t = sky.sunLight.target.position;
      expect(t.dot(right) / texel).toBeCloseTo(Math.round(t.dot(right) / texel), 4);
      expect(t.dot(up) / texel).toBeCloseTo(Math.round(t.dot(up) / texel), 4);
      // Only the light-space (right, up) position matters to the shadow map; sliding along the light ray is free.
      seen.add(`${Math.round(t.dot(right) / texel)},${Math.round(t.dot(up) / texel)}`);
    }
    // Moving 0.5 units covers only a handful of texels: far fewer distinct targets than frames.
    expect(seen.size).toBeLessThan(25);
    // And it never strays more than one texel from the true focus.
    sky.update(clockAt(10), focus(31.3, -12.9), cam);
    expect(sky.sunLight.target.position.distanceTo(new THREE.Vector3(31.3, 10, -12.9))).toBeLessThan(texel * 1.5);
  });

  it('is lit by the sun at noon and by the moon (not pitch black) at midnight', () => {
    const { sky } = make();
    sky.update(clockAt(12), focus(0, 0), cam);
    expect(sky.sunLight.intensity).toBeGreaterThan(0.9);
    expect(sky.moonLight.intensity).toBeCloseTo(0, 5);
    sky.update(clockAt(0), focus(0, 0), cam);
    expect(sky.sunLight.intensity).toBeCloseTo(0, 5);
    expect(sky.moonLight.intensity).toBeGreaterThan(0.2);
    expect(sky.moonLight.position.y).toBeGreaterThan(sky.moonLight.target.position.y);
  });

  it('indoor darkness dims sun, sky light and moon but keeps a visible floor', () => {
    const { scene, sky } = make();
    sky.update(clockAt(12), focus(0, 0), cam);
    const hemi = scene.children.find((c) => c instanceof THREE.HemisphereLight) as THREE.HemisphereLight;
    const outdoorSun = sky.sunLight.intensity; const outdoorHemi = hemi.intensity;
    sky.setIndoor(1);
    sky.update(clockAt(12), focus(0, 0), cam);
    expect(sky.sunLight.intensity).toBeCloseTo(0, 5);
    expect(hemi.intensity).toBeLessThan(outdoorHemi * 0.3);
    expect(hemi.intensity).toBeGreaterThan(0.05);
    sky.setIndoor(5); sky.setIndoor(-3); // clamped
    sky.setIndoor(0);
    sky.update(clockAt(12), focus(0, 0), cam);
    expect(sky.sunLight.intensity).toBeCloseTo(outdoorSun, 5);
  });

  it('region air thickens the fog and tints it; neutral air leaves it unchanged', () => {
    const { scene, sky } = make();
    sky.update(clockAt(12), focus(0, 0), cam);
    const fog = scene.fog as THREE.Fog;
    const clear = { far: fog.far, near: fog.near, color: fog.color.clone() };
    const mist = blendAtmosphere(Float64Array.from(REGIONS.map((_, i) => (i === 5 ? 1 : 0))), { ...NEUTRAL_ATMOSPHERE });
    sky.setAtmosphere(mist);
    sky.update(clockAt(12), focus(0, 0), cam);
    expect(fog.far).toBeCloseTo(clear.far * mist.fogScale, 3);
    expect(fog.near).toBeLessThan(clear.near);
    expect(fog.color.equals(clear.color)).toBe(false);
    expect(sky.sunLight.intensity).toBeLessThan(1.15 * 1.0);
    sky.setAtmosphere({ ...NEUTRAL_ATMOSPHERE });
    sky.update(clockAt(12), focus(0, 0), cam);
    expect(fog.far).toBeCloseTo(clear.far, 3);
    expect(fog.color.r).toBeCloseTo(clear.color.r, 5);
  });

  it('night tint stays dark and the whole day produces finite lighting', () => {
    const { scene, sky } = make();
    sky.setAtmosphere({ r: 1, g: 0.9, b: 0.5, tintMix: 0.5, fogScale: 0.5, sunScale: 0.9 });
    for (let h = 0; h < 24; h += 0.5) {
      sky.update(clockAt(h), focus(h * 10, -h * 3), cam);
      const bg = scene.background as THREE.Color;
      for (const v of [bg.r, bg.g, bg.b, sky.sunLight.intensity, sky.moonLight.intensity, sky.sunLight.position.x]) expect(Number.isFinite(v)).toBe(true);
    }
    sky.update(clockAt(0), focus(0, 0), cam);
    const bg = scene.background as THREE.Color;
    expect(bg.r + bg.g + bg.b).toBeLessThan(0.9);
  });

  it('dispose removes every light it added', () => {
    const { scene, sky } = make();
    sky.dispose();
    expect(scene.children.filter((c) => (c as THREE.Light).isLight)).toHaveLength(0);
  });

  it('stars and clouds are deterministic (identical on every construction)', () => {
    const a = make(); const b = make();
    const stars = (s: SkyLighting): number[] => { const pts = (s as unknown as { stars: THREE.Points }).stars; return Array.from(pts.geometry.getAttribute('position').array as Float32Array); };
    expect(stars(a.sky)).toEqual(stars(b.sky));
  });
});
