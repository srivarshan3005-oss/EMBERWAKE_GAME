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
  /** Requested drawing-buffer height (0 = none). Written by renderPrefs, applied by the engine GraphicsController. */
  renderTargetHeight: 0 as 0 | 1080 | 1440 | 2160,
  /** Visual style chosen in Settings ('auto' = cel look on Medium/High). Written by renderPrefs, read by Game. */
  visualStyle: 'auto' as 'auto' | 'anime' | 'realistic',
  /** Ambient occlusion requested in Settings (only effective on the High tier). */
  ambientOcclusion: false,
  /** True when the player chose the Ultra or Cinematic preset: ambient occlusion may then run at full resolution even at 4K. */
  aoFullResolution: false,
  /** Extra view-distance chunks granted by the Ultra / Cinematic presets. */
  viewDistanceBonus: 0,
  /** What the renderer last actually applied; read by the settings screen. Never set by the UI. */
  renderReadout: { bufferWidth: 0, bufferHeight: 0, pixelRatio: 1, targetHeight: 0, targetReached: true, viewChunks: 0 },
};
