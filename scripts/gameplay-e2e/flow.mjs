// Helpers that drive the real in-game panels (research T, structures B, crafting C) with clicks and key presses.
import { wait } from '../coop-e2e/lib.mjs';

export const panelCards = (page) => page.evaluate(() => [...document.querySelectorAll('article')].filter((a) => a.offsetParent).map((a) => ({ title: a.querySelector('strong')?.textContent ?? '', body: a.querySelector('small')?.textContent ?? '', buttons: [...a.querySelectorAll('button')].map((b) => ({ label: b.textContent, disabled: b.disabled })) })));

let lastKey = null;
/** Opens a panel with its hotkey if it is not already open (a visible article list means open). */
export async function openPanel(page, key) {
  lastKey = key;
  if ((await panelCards(page)).length === 0) { await page.keyboard.press(key); await wait(600); }
}
/** Closes (if open) and reopens with the hotkey so the panel re-renders with the current game state. */
export async function reopenPanel(page, key) {
  lastKey = key;
  await closePanel(page);
  await page.keyboard.press(key); await wait(700);
}
/** Closes the open panel by clicking its visible "Close" button (Escape opens the pause menu; the hotkey does not close it). */
export async function closePanel(page) {
  for (let i = 0; i < 3 && (await panelCards(page)).length > 0; i++) {
    const h = await page.evaluateHandle(() => [...document.querySelectorAll('button')].filter((b) => b.offsetParent && /^\s*Close/.test(b.textContent ?? '')).pop() ?? null);
    const el = h.asElement(); if (!el) break;
    await el.click(); await wait(500);
  }
}
/** Clicks the button of the card whose title contains `title` (real mouse click on the element). */
export async function clickCard(page, title, buttonText) {
  const handle = await page.evaluateHandle(({ title, buttonText }) => {
    for (const a of document.querySelectorAll('article')) {
      if (!a.offsetParent) continue;
      if (!(a.querySelector('strong')?.textContent ?? '').includes(title)) continue;
      for (const b of a.querySelectorAll('button')) if (!buttonText || b.textContent.includes(buttonText)) return b;
    }
    return null;
  }, { title, buttonText });
  const el = handle.asElement();
  if (!el) {
    const card = (await panelCards(page)).find((c) => c.title.includes(title));
    return { ok: false, why: card ? `no button matching "${buttonText}"; buttons: ${card.buttons.map((b) => b.label).join(' | ')}` : `no card titled "${title}"` };
  }
  if (await el.evaluate((b) => b.disabled)) return { ok: false, why: `disabled: ${await el.evaluate((b) => b.textContent)}` };
  await el.scrollIntoViewIfNeeded(); await el.click(); await wait(300);
  return { ok: true };
}
/** Starts a tech from the Research panel; resolves the real button state first. */
export async function startResearchViaPanel(page, techName) {
  await reopenPanel(page, 'KeyT');
  return clickCard(page, techName, 'Start research');
}
export const activeResearch = (page) => page.svc('GameplayApi', (s) => { const a = s.science.getActiveResearch(); return a ? { techId: a.techId, remaining: a.remaining } : null; });

// ---- persistent-profile session (a long flow is split across several runs that resume the same save) ----
import { chromium } from 'playwright';
import { rmSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import { skipIntro, dismissStory } from '../coop-e2e/lib.mjs';

export const GL_ARGS = ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'];
export function loadState(file) { return existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : {}; }
export function saveState(file, s) { writeFileSync(file, JSON.stringify(s, null, 1)); }

export async function openSession({ dir, fresh, base, viewport = { width: 480, height: 270 } }) {
  if (fresh) rmSync(dir, { recursive: true, force: true });
  const ctx = await chromium.launchPersistentContext(dir, { viewport, args: GL_ARGS });
  const page = ctx.pages()[0] ?? await ctx.newPage();
  page.setDefaultTimeout(60000);
  page.svc = (name, fn, arg) => page.evaluate(({ name, src, arg }) => {
    const g = window.__emberwake; const entry = [...g.services.services.entries()].find(([k]) => k.name === name);
    if (!entry) throw new Error('no service ' + name);
    return new Function('s', 'g', 'a', `return (${src})(s, g, a)`)(entry[1], g, arg);
  }, { name, src: fn.toString(), arg });
  page.mod = (id, fn, arg) => page.evaluate(({ id, src, arg }) => {
    const g = window.__emberwake; const m = g.modules.registered.find((x) => x.id === id);
    if (!m) throw new Error('no module ' + id);
    return new Function('m', 'g', 'a', `return (${src})(m, g, a)`)(m, g, arg);
  }, { id, src: fn.toString(), arg });
  const errors = []; page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(`${base}/?debug=1&quality=low&adaptive=0`, { waitUntil: 'load' });
  await page.waitForFunction(() => window.__emberwake && window.__emberwake.services.services.size > 20, null, { timeout: 90000 });
  await wait(1500);
  await clickText(page, 'SURVIVAL MODE'); await wait(500);
  await clickText(page, fresh ? 'DEPLOY' : 'RESUME OPERATION');
  await page.waitForFunction(() => [...window.__emberwake.services.services.entries()].find(([k]) => k.name === 'game')?.[1]?.phase === 'playing', null, { timeout: 90000 });
  await skipIntro(page); await dismissStory(page); await wait(1200);
  return { ctx, page, errors };
}
async function clickText(page, text) {
  const h = await page.evaluateHandle((t) => [...document.querySelectorAll('button, [role=button], div, span')].filter((e) => e.offsetParent && e.children.length < 3 && (e.textContent ?? '').includes(t)).pop() ?? null, text);
  const el = h.asElement(); if (!el) throw new Error('no element with text ' + text);
  await el.click();
}
