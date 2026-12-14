import * as THREE from 'three';

/** Tileable procedural ripple bump map (sum of a few sine lattices); small and generated offline-first. */
export function createWaterBump(): THREE.Texture | null {
  if (typeof document === 'undefined') return null;
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  const img = typeof ctx.createImageData === 'function' ? ctx.createImageData(size, size) : undefined;
  // A decorative texture must never take the required world module down (stubbed or restricted canvases).
  if (!img?.data) return null;
  const tau = Math.PI * 2;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const v = y / size;
      const h = 0.5 + 0.18 * Math.sin(tau * (u * 3 + v * 2)) + 0.14 * Math.sin(tau * (u * 5 - v * 4) + 1.3) + 0.1 * Math.sin(tau * (u * 9 + v * 7) + 2.1) + 0.07 * Math.sin(tau * (v * 12 - u * 3) + 0.4);
      const g = Math.max(0, Math.min(255, h * 255));
      const i = (y * size + x) * 4;
      img.data[i] = g;
      img.data[i + 1] = g;
      img.data[i + 2] = g;
      img.data[i + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(640, 640);
  return tex;
}
