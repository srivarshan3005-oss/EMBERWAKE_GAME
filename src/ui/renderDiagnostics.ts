/** Pure render-diagnostics model: what the display is, what the renderer really draws, and how that compares. */
export interface DiagnosticsInput {
  screenWidth: number; screenHeight: number; devicePixelRatio: number;
  cssWidth: number; cssHeight: number;
  bufferWidth: number; bufferHeight: number;
  fps: number; frameMs: number;
  drawCalls: number; triangles: number;
  /** JS heap in MB when the browser exposes it, otherwise null. */
  heapMb: number | null;
}

export interface Diagnostics {
  displayResolution: string;
  renderResolution: string;
  /** Drawing-buffer pixels over native display pixels of the canvas (1 = native). */
  renderScale: number;
  /** True only when the drawing buffer is at least 3840x2160. */
  is4K: boolean;
  /** Colour + depth/stencil estimate for the main framebuffer only; textures and geometry are not included. */
  framebufferMb: number;
  lines: string[];
}

const fmt = (w: number, h: number): string => `${Math.round(w)}×${Math.round(h)}`;

export function buildDiagnostics(i: DiagnosticsInput): Diagnostics {
  const dpr = i.devicePixelRatio > 0 ? i.devicePixelRatio : 1;
  const nativeW = i.cssWidth * dpr;
  const renderScale = nativeW > 0 ? i.bufferWidth / nativeW : 0;
  const is4K = i.bufferWidth >= 3840 && i.bufferHeight >= 2160;
  const framebufferMb = (i.bufferWidth * i.bufferHeight * 8) / (1024 * 1024);
  const displayResolution = fmt(i.screenWidth * dpr, i.screenHeight * dpr);
  const renderResolution = fmt(i.bufferWidth, i.bufferHeight);
  const lines = [
    `display ${displayResolution}  render ${renderResolution}${is4K ? '  (4K buffer)' : ''}`,
    `render scale ${(renderScale * 100).toFixed(0)}%  dpr ${dpr.toFixed(2)}`,
    `${i.fps.toFixed(0)} fps  ${i.frameMs.toFixed(1)} ms/frame`,
    `calls ${i.drawCalls}  tris ${i.triangles}`,
    `framebuffer ≈${framebufferMb.toFixed(0)} MB` + (i.heapMb === null ? '  (heap n/a)' : `  heap ${i.heapMb.toFixed(0)} MB`),
  ];
  return { displayResolution, renderResolution, renderScale, is4K, framebufferMb, lines };
}
