/**
 * Which build output files the service worker downloads at install time. Everything except:
 * - source maps and housekeeping files,
 * - the optional rigged-character assets (`models/`) and the KTX2 transcoder (`basis/`), which only the opt-in
 *   `?body=glb` body uses. The service worker caches them at runtime on first use instead, so a default install
 *   never downloads them and the opt-in body still works offline after one load.
 */
export function shouldPrecache(file: string): boolean {
  if (file === 'sw.js' || file === 'precache.json') return false;
  if (file.endsWith('.map') || file.endsWith('.nojekyll')) return false;
  if (file.startsWith('models/') || file.startsWith('basis/')) return false;
  return true;
}
