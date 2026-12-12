import * as THREE from 'three';

export { islandPatchHeight } from './IslandTerrainMath';
export type { IslandTerrainPatch } from './IslandTerrainMath';
import type { IslandTerrainPatch } from './IslandTerrainMath';

/** Builds a radial top-surface mesh sampled from the same height function used by player collision. */
export function createIslandGeometry(
  patch: IslandTerrainPatch,
  heightAt: (x: number, z: number) => number,
  baseColour: THREE.Color,
): THREE.BufferGeometry {
  const rings = 32;
  const segments = 64;
  const sandColour = new THREE.Color(0xc9b887);
  const positions: number[] = [];
  const colours: number[] = [];
  const indices: number[] = [];
  for (let ring = 0; ring <= rings; ring++) {
    const radius = patch.radius * ring / rings;
    for (let segment = 0; segment <= segments; segment++) {
      const angle = segment / segments * Math.PI * 2;
      const x = Math.cos(angle) * radius;
      const z = Math.sin(angle) * radius;
      const wx = patch.x + x;
      const wz = patch.z + z;
      const y = heightAt(wx, wz);
      positions.push(x, y, z);
      const elevation = THREE.MathUtils.clamp((y - 0.4) / 9, 0, 1);
      const shoreMix = THREE.MathUtils.clamp((y + 1.2) / 2.3, 0, 1);
      const colour = baseColour.clone().lerp(sandColour, 1 - shoreMix).multiplyScalar(0.78 + elevation * 0.28);
      colours.push(colour.r, colour.g, colour.b);
    }
  }
  for (let ring = 0; ring < rings; ring++) {
    for (let segment = 0; segment < segments; segment++) {
      const a = ring * (segments + 1) + segment;
      const b = a + segments + 1;
      indices.push(a, a + 1, b, b, a + 1, b + 1);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colours, 3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return geometry;
}
