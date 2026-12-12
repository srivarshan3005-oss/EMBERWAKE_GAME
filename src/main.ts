import { createGameConfig } from '@/config/gameConfig';
import { Game } from '@/core/Game';
import { createLogger } from '@/core/Logger';
import { detectTouch } from '@/input/InputModule';
import { createModules } from '@/modules';

declare global {
  interface Window {
    /** Exposed only with ?debug=1 for smoke tests and console inspection. */
    __emberwake?: Game;
  }
}

function showFatal(message: string): void {
  const div = document.createElement('div');
  div.style.cssText = 'position:fixed;inset:0;display:flex;align-items:center;justify-content:center;padding:24px;text-align:center;background:#0e1116;color:#f3e9d8;font:16px system-ui';
  div.textContent = message;
  document.body.appendChild(div);
}

async function main(): Promise<void> {
  const canvas = document.getElementById('game') as HTMLCanvasElement | null;
  if (!canvas) throw new Error('Missing #game canvas');
  const params = new URLSearchParams(window.location.search);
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
  for (const m of createModules()) game.addModule(m);
  await game.start();
  if (config.debug) window.__emberwake = game;
}

main().catch((err: unknown) => {
  console.error(err);
  showFatal('EMBERWAKE failed to start. Check the browser console for details.');
});
