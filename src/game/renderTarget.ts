/** Pure render-target maths shared by the live GraphicsController and the (dormant) settings model. */
export type TargetHeight = 0 | 1080 | 1440 | 2160;
export const TARGET_HEIGHTS: readonly TargetHeight[] = [0, 1080, 1440, 2160];

export interface RenderTargetResult {
  pixelRatio: number;
  bufferWidth: number;
  bufferHeight: number;
  /** True when no target was requested, or the device granted the requested height. */
  reached: boolean;
}

/**
 * Pixel ratio that yields a drawing buffer `targetHeight` tall for a CSS viewport, limited by the largest buffer edge
 * the GPU accepts. Never relabels a smaller buffer as the target: `reached` is false when a limit reduced it.
 */
export function renderTargetRatio(targetHeight: number, cssWidth: number, cssHeight: number, maxBufferEdge: number): RenderTargetResult {
  if (!(targetHeight > 0) || !(cssWidth > 0) || !(cssHeight > 0)) return { pixelRatio: 1, bufferWidth: Math.round(cssWidth), bufferHeight: Math.round(cssHeight), reached: !(targetHeight > 0) };
  const wanted = targetHeight / cssHeight;
  const edgeLimit = Math.max(1, maxBufferEdge) / Math.max(cssWidth, cssHeight);
  const pixelRatio = Math.max(0.5, Math.min(wanted, edgeLimit, 4));
  return { pixelRatio, bufferWidth: Math.round(cssWidth * pixelRatio), bufferHeight: Math.round(cssHeight * pixelRatio), reached: Math.abs(pixelRatio - wanted) < 0.01 };
}
