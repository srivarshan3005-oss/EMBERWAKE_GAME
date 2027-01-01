/**
 * Mobile app shell: installable-app support (service worker + install button), and the
 * phone-specific behaviour a game needs: fullscreen, landscape lock while playing, screen
 * wake lock and suppression of browser gestures (pull-to-refresh, pinch zoom, long-press menus).
 * Deliberately independent from the game modules: it only listens to `game:phaseChanged`.
 */
import type { Game } from '@/core/Game';

type InstallEvent = Event & { prompt(): Promise<void>; userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }> };
type LockableOrientation = ScreenOrientation & { lock?: (orientation: string) => Promise<void> };
type WakeLockApi = { request(type: 'screen'): Promise<{ release(): Promise<void>; addEventListener(type: 'release', cb: () => void): void }> };

const DISMISS_KEY = 'emberwake.install.dismissed';

export function isStandalone(): boolean {
  const nav = navigator as Navigator & { standalone?: boolean };
  return window.matchMedia?.('(display-mode: standalone)').matches === true
    || window.matchMedia?.('(display-mode: fullscreen)').matches === true
    || nav.standalone === true;
}

function isIos(): boolean {
  const ua = navigator.userAgent;
  return /iPad|iPhone|iPod/.test(ua) || (ua.includes('Mac') && (navigator.maxTouchPoints ?? 0) > 1);
}

function isTouchDevice(): boolean {
  return (navigator.maxTouchPoints ?? 0) > 0 && window.matchMedia?.('(pointer: coarse)').matches !== false;
}

function registerServiceWorker(): void {
  if (!import.meta.env.PROD || !('serviceWorker' in navigator)) return;
  const url = `${import.meta.env.BASE_URL}sw.js`;
  window.addEventListener('load', () => {
    navigator.serviceWorker.register(url, { scope: import.meta.env.BASE_URL }).catch(() => undefined);
  });
}

/**
 * A second touch within 300 ms is cancelled to stop double-tap zoom, but cancelling `touchend` also cancels the click.
 * Controls are exempt: otherwise Close tapped right after the button that opened a panel does nothing.
 */
export function suppressesDoubleTap(target: Pick<Element, 'closest'> | null, msSinceLastTap: number): boolean {
  return msSinceLastTap < 300 && !target?.closest('button,a,label,summary,[role="button"],input,textarea,select');
}

function blockBrowserGestures(): void {
  const stop = (e: Event): void => e.preventDefault();
  // iOS Safari pinch gestures and double-tap zoom; Android/desktop long-press context menu.
  for (const type of ['gesturestart', 'gesturechange', 'gestureend', 'dragstart']) document.addEventListener(type, stop);
  document.addEventListener('contextmenu', (e) => { if (isTouchDevice()) e.preventDefault(); });
  let lastTap = 0;
  document.addEventListener('touchend', (e) => {
    const target = e.target as HTMLElement | null;
    const now = Date.now();
    if (suppressesDoubleTap(target, now - lastTap)) e.preventDefault();
    lastTap = now;
  }, { passive: false });
  // Multi-touch on the canvas must never zoom the page.
  document.addEventListener('touchmove', (e) => {
    if (e.touches.length > 1 && !(e.target as HTMLElement | null)?.closest('.ew-screen,.ew-frontier-overlay')) e.preventDefault();
  }, { passive: false });
}

function createInstallUi(): { setVisible(visible: boolean): void; setPrompt(event: InstallEvent | null): void } {
  const box = document.createElement('div');
  box.className = 'ew-install';
  box.setAttribute('role', 'dialog');
  box.setAttribute('aria-label', 'Install EMBERWAKE');
  box.style.cssText = 'position:fixed;z-index:60;left:50%;transform:translateX(-50%);bottom:max(12px,env(safe-area-inset-bottom,0px));display:none;gap:10px;align-items:center;max-width:min(94vw,440px);padding:10px 12px;border-radius:14px;background:rgba(14,17,22,.94);border:1px solid rgba(255,174,102,.7);color:#f3e9d8;font:600 13px/1.35 system-ui;box-shadow:0 6px 24px #000a;pointer-events:auto;touch-action:manipulation';
  const text = document.createElement('span');
  text.style.flex = '1';
  const action = document.createElement('button');
  action.type = 'button';
  action.style.cssText = 'font:800 13px system-ui;padding:9px 14px;border-radius:10px;border:0;background:#ff8a3d;color:#1a0f06;min-height:40px';
  const close = document.createElement('button');
  close.type = 'button';
  close.textContent = '✕';
  close.setAttribute('aria-label', 'Dismiss');
  close.style.cssText = 'font:700 15px system-ui;padding:0 8px;min-height:40px;border:0;background:transparent;color:#f3e9d8';
  box.append(text, action, close);
  document.body.appendChild(box);

  let prompt: InstallEvent | null = null;
  let allowed = false;
  const dismissed = (): boolean => { try { return window.localStorage.getItem(DISMISS_KEY) === '1'; } catch { return false; } };
  const refresh = (): void => {
    const canPrompt = prompt !== null;
    const iosHint = isIos() && !canPrompt;
    const show = allowed && !isStandalone() && !dismissed() && isTouchDevice() && (canPrompt || iosHint);
    box.style.display = show ? 'flex' : 'none';
    if (!show) return;
    if (canPrompt) { text.textContent = 'Install EMBERWAKE as an app for fullscreen play and offline use.'; action.textContent = 'Install'; action.style.display = ''; }
    else { text.textContent = 'To install: tap Share, then “Add to Home Screen”.'; action.style.display = 'none'; }
  };
  action.addEventListener('click', () => {
    if (!prompt) return;
    const current = prompt;
    prompt = null;
    void current.prompt().then(() => current.userChoice).catch(() => undefined).finally(refresh);
  });
  close.addEventListener('click', () => {
    try { window.localStorage.setItem(DISMISS_KEY, '1'); } catch { /* storage blocked: it simply reappears next visit */ }
    refresh();
  });
  window.addEventListener('appinstalled', () => { prompt = null; refresh(); });
  return {
    setVisible(visible) { allowed = visible; refresh(); },
    setPrompt(event) { prompt = event; refresh(); },
  };
}

export function initMobileShell(game: Game): void {
  registerServiceWorker();
  const touch = isTouchDevice();
  const install = createInstallUi();
  window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); install.setPrompt(e as InstallEvent); });
  install.setVisible(true);
  if (!touch) return;

  blockBrowserGestures();

  let wakeLock: Awaited<ReturnType<WakeLockApi['request']>> | null = null;
  let playing = false;

  const requestFullscreen = (): void => {
    if (isStandalone() || document.fullscreenElement) return;
    const root = document.documentElement as HTMLElement & { webkitRequestFullscreen?: () => Promise<void> | void };
    try {
      const result = root.requestFullscreen ? root.requestFullscreen({ navigationUI: 'hide' }) : root.webkitRequestFullscreen?.();
      void Promise.resolve(result).catch(() => undefined);
    } catch { /* fullscreen is optional (iPhone Safari has none): the installed app is fullscreen already */ }
  };
  const lockLandscape = (): void => {
    const orientation = screen.orientation as LockableOrientation | undefined;
    void orientation?.lock?.('landscape').catch(() => undefined);
  };
  const unlockOrientation = (): void => { try { screen.orientation?.unlock?.(); } catch { /* unsupported */ } };
  const acquireWakeLock = async (): Promise<void> => {
    const api = (navigator as Navigator & { wakeLock?: WakeLockApi }).wakeLock;
    if (!api || wakeLock || document.hidden) return;
    try {
      wakeLock = await api.request('screen');
      wakeLock.addEventListener('release', () => { wakeLock = null; });
    } catch { wakeLock = null; }
  };
  const releaseWakeLock = (): void => { void wakeLock?.release().catch(() => undefined); wakeLock = null; };

  // Fullscreen and orientation lock need a user gesture: take the first touch after the game starts.
  const onGesture = (): void => {
    if (!playing) return;
    requestFullscreen();
    lockLandscape();
    void acquireWakeLock();
  };
  document.addEventListener('pointerup', onGesture, { passive: true });
  document.addEventListener('visibilitychange', () => { if (!document.hidden && playing) void acquireWakeLock(); });

  game.events.on('game:phaseChanged', ({ to }) => {
    playing = to === 'playing';
    install.setVisible(!playing);
    if (playing) { lockLandscape(); void acquireWakeLock(); }
    else { releaseWakeLock(); unlockOrientation(); }
  });
}
