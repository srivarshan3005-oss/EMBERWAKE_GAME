import type { GameplayApi } from '@/gameplay/GameplayModule';
import type { ProgressionHub } from '../hub';

/** Shared context passed to every science panel renderer. */
export interface PanelEnv {
  host: HTMLElement;
  api: GameplayApi;
  hub: ProgressionHub;
  /** Re-renders the active panel (preserves scroll). */
  rerender(): void;
  notify(message: string, ok?: boolean): void;
  /** Settlement stockpile (shared goods). */
  stock: { count(item: string): number };
  playerPosition(): { x: number; y: number; z: number };
  /** Switches the overlay to another tab. */
  go(tab: string): void;
}

export const el = <K extends keyof HTMLElementTagNameMap>(tag: K, css = '', text?: string): HTMLElementTagNameMap[K] => {
  const e = document.createElement(tag);
  if (css) e.style.cssText = css;
  if (text !== undefined) e.textContent = text;
  return e;
};

export function button(label: string, run: () => void, disabled = false, css = ''): HTMLButtonElement {
  const b = el('button', `pointer-events:auto;min-width:auto;min-height:32px;font-size:12px;padding:7px 12px;${css}`, label);
  b.type = 'button'; b.className = 'ew-btn'; b.disabled = disabled;
  b.addEventListener('click', run);
  return b;
}

export function section(env: PanelEnv, heading: string, description?: string): HTMLElement {
  const wrap = el('section', 'margin:0 0 20px');
  wrap.appendChild(el('h2', 'margin:0 0 6px;font-size:18px;color:#ffd0a5', heading));
  if (description) wrap.appendChild(el('p', 'margin:0 0 10px;opacity:.74;font-size:13px;line-height:1.5', description));
  env.host.appendChild(wrap);
  return wrap;
}

export interface CardOptions { action?: { label: string; run: () => void; disabled?: boolean }; badge?: string; tone?: 'ok' | 'warn' | 'dim' | 'accent'; extra?: HTMLElement }

const TONES = { ok: '#7bd88f', warn: '#ffb35c', dim: '#8d99a0', accent: '#ffbe88' } as const;

export function card(parent: HTMLElement, title: string, body: string, o: CardOptions = {}): HTMLElement {
  const c = el('article', `display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;margin:6px 0;padding:10px 12px;border:1px solid ${o.tone ? TONES[o.tone] + '66' : '#ffffff22'};border-radius:10px;background:#ffffff08`);
  const info = el('div', 'flex:1 1 260px;min-width:0');
  const t = el('strong', 'display:block;font-size:14px');
  t.textContent = title;
  if (o.badge) t.appendChild(el('span', `margin-left:8px;font-size:11px;padding:1px 7px;border-radius:9px;border:1px solid ${TONES[o.tone ?? 'dim']};color:${TONES[o.tone ?? 'dim']}`, o.badge));
  info.append(t, el('small', 'display:block;opacity:.76;line-height:1.5;margin-top:3px', body));
  if (o.extra) info.appendChild(o.extra);
  c.appendChild(info);
  if (o.action) c.appendChild(button(o.action.label, o.action.run, o.action.disabled ?? false));
  parent.appendChild(c);
  return c;
}

export function bar(fraction: number, color = '#ffa35a', label?: string): HTMLElement {
  const outer = el('div', 'position:relative;height:9px;border-radius:5px;background:#ffffff1c;overflow:hidden;margin-top:6px');
  outer.appendChild(el('div', `height:100%;width:${Math.round(Math.max(0, Math.min(1, fraction)) * 100)}%;background:${color}`));
  if (label) outer.title = label;
  return outer;
}

export const pretty = (id: string): string => id.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
export const fmt = (n: number, d = 1): string => (Math.round(n * 10 ** d) / 10 ** d).toString();
export const reason = (r: string): string => r.replace(/_/g, ' ');

export function itemList(env: PanelEnv, specs: readonly { itemId: string; count: number }[], useStock = false): string {
  return specs.map((s) => {
    const have = env.api.inventory.count(s.itemId) + (useStock ? env.stock.count(s.itemId) : 0);
    return `${env.api.items.get(s.itemId).name} ${Math.min(have, s.count)}/${s.count}`;
  }).join(', ');
}
