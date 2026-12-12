export interface IslandTerrainPatch {
  readonly id: string;
  readonly x: number;
  readonly z: number;
  readonly radius: number;
  readonly seed: number;
}

/** Shared deterministic height function for island collision and rendering. */
export function islandPatchHeight(x: number, z: number, patch: IslandTerrainPatch): number | null {
  const dx = x - patch.x;
  const dz = z - patch.z;
  const distance = Math.hypot(dx, dz);
  if (distance >= patch.radius) return null;
  const edge = 1 - distance / patch.radius;
  const wave = Math.sin((dx + patch.seed * 0.013) * 0.19) * Math.cos((dz - patch.seed * 0.009) * 0.17);
  const ridge = Math.sin((dx + dz) * 0.075 + patch.seed * 0.001) * 0.55;
  return -1.7 + 10.2 * Math.pow(edge, 0.62) + edge * (wave * 1.15 + ridge);
}
