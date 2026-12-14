import type * as THREE from 'three';

/** One shared wind state; foliage materials read it through `applyWindSway`, the environment module writes it. */
export const WIND = {
  time: { value: 0 },
  strength: { value: 0.35 },
  /** Wind heading in radians (direction the wind blows toward, in the XZ plane). */
  heading: { value: 0.6 },
};

/**
 * Adds a GPU wind sway to an instanced Lambert material. Cost is one sin per vertex; no per-frame CPU work.
 * `amount` scales how far this kind of foliage bends (reeds more, cacti barely).
 */
export function applyWindSway(material: THREE.MeshLambertMaterial, amount: number): void {
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uWindTime = WIND.time;
    shader.uniforms.uWindStrength = WIND.strength;
    shader.uniforms.uWindHeading = WIND.heading;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float uWindTime;\nuniform float uWindStrength;\nuniform float uWindHeading;')
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
#ifdef USE_INSTANCING
  float ewPhase = instanceMatrix[3].x * 0.31 + instanceMatrix[3].z * 0.27;
  float ewSway = (sin(uWindTime * 1.7 + ewPhase) + 0.45 * sin(uWindTime * 3.1 + ewPhase * 1.7)) * uWindStrength * max(transformed.y, 0.0) * ${(0.07 * amount).toFixed(4)};
  transformed.x += ewSway * cos(uWindHeading);
  transformed.z += ewSway * sin(uWindHeading);
#endif`,
      );
  };
  material.needsUpdate = true;
}
