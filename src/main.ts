import { createGameConfig } from '@/config/gameConfig';
import { Game } from '@/core/Game';
import { createLogger } from '@/core/Logger';
import { ModuleInitError } from '@/core/ModuleManager';
import { SettingsStore } from '@/game/SettingsStore';
import { detectTouch } from '@/input/InputModule';
import { createModules } from '@/modules';
import { initMobileShell } from '@/pwa/mobileShell';
import '@/shared/contracts/engineEvents';

declare global {
  interface Window {
    /** Exposed only with ?debug=1 for smoke tests and console inspection. */
    __emberwake?: Game;
  }
}

function showFatal(message: string): void {
  if (document.getElementById('ew-fatal')) return;
  const div = document.createElement('div');
  div.id = 'ew-fatal';
  div.style.cssText = 'position:fixed;inset:0;z-index:9999;display:flex;flex-direction:column;gap:16px;align-items:center;justify-content:center;padding:24px;text-align:center;background:#0e1116;color:#f3e9d8;font:16px system-ui';
  const text = document.createElement('div');
  text.textContent = message;
  const reload = document.createElement('button');
  reload.textContent = 'Reload';
  reload.style.cssText = 'font:600 16px system-ui;padding:10px 22px;border-radius:10px;border:1px solid #7fc8dc;background:#0d2331;color:#fff;cursor:pointer';
  reload.addEventListener('click', () => window.location.reload());
  div.append(text, reload);
  document.body.appendChild(div);
}

function readSavedQuality(): 'low' | 'medium' | 'high' | null {
  try {
    const quality = new SettingsStore(window.localStorage).load().quality;
    return quality === 'auto' ? null : quality;
  } catch {
    return null; // blocked storage: fall back to device detection
  }
}

async function main(): Promise<void> {
  const canvas = document.getElementById('game') as HTMLCanvasElement | null;
  if (!canvas) throw new Error('Missing #game canvas');
  const params = new URLSearchParams(window.location.search);
  // The saved quality choice decides what the renderer is built for (e.g. shadow-capable lights), not only what is applied later.
  const savedQuality = readSavedQuality();
  if (!params.has('quality') && savedQuality) params.set('quality', savedQuality);
  const nav = navigator as Navigator & { deviceMemory?: number };
  const config = createGameConfig(params, { isTouch: detectTouch(), deviceMemoryGb: nav.deviceMemory, hardwareConcurrency: nav.hardwareConcurrency });
  const log = createLogger('emberwake', config.debug ? 'debug' : 'warn');

  let game: Game;
  try {
    game = new Game({ canvas, config, log });
  } catch (err) {
    log.error('renderer creation failed', err);
    showFatal('EMBERWAKE needs WebGL. Please use an up-to-date Chrome, Edge, Firefox or Safari (desktop or Android).');
    return;
  }
  game.events.on('engine:error', ({ message, fatal }) => fatal && showFatal(message));
  // Stray exceptions never take the loop down; they are logged, and the player is only interrupted if the engine says so.
  window.addEventListener('error', (event) => log.error('uncaught error', event.error ?? event.message));
  window.addEventListener('unhandledrejection', (event) => log.error('unhandled rejection', event.reason));

  for (const m of createModules()) game.addModule(m);
  if (config.debug) window.__emberwake = game;
  initMobileShell(game);
  const report = await game.start();
  if (report.failed.length > 0) {
    game.events.emit('ui:toast', { message: `Optional features unavailable: ${report.failed.map((f) => f.id).join(', ')}. Offline play is unaffected.`, kind: 'info' });
  }
}

main().catch((err: unknown) => {
  console.error(err);
  showFatal(err instanceof ModuleInitError ? `EMBERWAKE failed to start: the "${err.moduleId}" system could not initialize. Try reloading.` : 'EMBERWAKE failed to start. Check the browser console for details.');
});
