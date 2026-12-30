/**
 * Shared GPU resources for procedural characters: geometries, static materials and bump
 * textures are created once and reference-counted, so any number of characters reuse them
 * and they are disposed exactly once when the last character releases them.
 */
import * as THREE from 'three';
import { RefCountedCache } from './sharedCache';
import { geoKey } from './geometrySpec';
import type { GeoSpec } from './geometrySpec';
import { bumpPixels } from './proceduralTextures';
import type { BumpKind } from './proceduralTextures';

export const sharedGeometries = new RefCountedCache<THREE.BufferGeometry>((g) => g.dispose());
export const sharedMaterials = new RefCountedCache<THREE.Material>((m) => m.dispose());
export const sharedTextures = new RefCountedCache<THREE.Texture>((t) => t.dispose());

export function buildGeometry(s: GeoSpec): THREE.BufferGeometry {
  switch (s.t) {
    case 'sphere': return new THREE.SphereGeometry(1, s.w, s.h);
    case 'box': return new THREE.BoxGeometry(s.w, s.h, s.d);
    case 'capsule': return new THREE.CapsuleGeometry(s.r, s.l, s.cap, s.seg);
    case 'cyl': return new THREE.CylinderGeometry(s.rt, s.rb, s.h, s.seg);
    case 'cone': return new THREE.ConeGeometry(s.r, s.h, s.seg);
  }
}

/** Shared geometry for a spec. Release it with `sharedGeometries.release(key)`. */
export function acquireGeometry(spec: GeoSpec): { key: string; geometry: THREE.BufferGeometry } {
  const key = geoKey(spec);
  return { key, geometry: sharedGeometries.acquire(key, () => buildGeometry(spec)) };
}

export interface StaticMaterialSpec { color: number; roughness: number; metalness?: number; emissive?: number; emissiveIntensity?: number }

export function createStaticMaterial(spec: StaticMaterialSpec): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({ color: spec.color, roughness: spec.roughness, metalness: spec.metalness ?? 0 });
  if (spec.emissive !== undefined) { m.emissive.set(spec.emissive); m.emissiveIntensity = spec.emissiveIntensity ?? 0.9; }
  return m;
}

/** Shared material for parts that never change colour per character (leather, metal, wood...). */
export function acquireStaticMaterial(id: string, spec: StaticMaterialSpec): { key: string; material: THREE.MeshStandardMaterial } {
  const key = `mat:${id}:${spec.color.toString(16)}:${spec.roughness}:${spec.metalness ?? 0}:${spec.emissive ?? 'n'}`;
  return { key, material: sharedMaterials.acquire(key, () => createStaticMaterial(spec)) as THREE.MeshStandardMaterial };
}

/** Shared tileable bump texture. Release it with `sharedTextures.release(key)`. */
export function acquireBumpTexture(kind: BumpKind): { key: string; texture: THREE.Texture } {
  const key = `bump:${kind}`;
  const texture = sharedTextures.acquire(key, () => {
    const size = 64;
    const t = new THREE.DataTexture(bumpPixels(kind, size), size, size, THREE.RGBAFormat);
    t.wrapS = THREE.RepeatWrapping;
    t.wrapT = THREE.RepeatWrapping;
    t.magFilter = THREE.LinearFilter;
    t.minFilter = THREE.LinearMipmapLinearFilter;
    t.generateMipmaps = true;
    if (kind === 'weave') t.repeat.set(3, 3);
    t.needsUpdate = true;
    return t;
  });
  return { key, texture };
}
