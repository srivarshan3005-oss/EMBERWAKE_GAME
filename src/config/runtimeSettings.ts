/**
 * Live, module-shared preference values. Written by the settings layer, read by systems that must react
 * without a restart (game loop, input, visual modules). Same pattern as the existing `lookSettings`.
 */
export const runtimeSettings = {
  /** 0 = uncapped. Enforced by GameLoop. */
  frameCap: 0,
  /** Multiplier for particle / ambient-effect counts (0..1). */
  particleScale: 1,
  /** Multiplier for decorative environment detail (0..1). */
  environmentScale: 1,
  /** 0..1 strength of camera-motion effects (bob, shake, cinematic sweeps). */
  cameraMotion: 1,
  /** Reduced-motion preference mirrors the accessibility setting. */
  reducedMotion: false,
};
