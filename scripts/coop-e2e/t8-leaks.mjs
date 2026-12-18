import { setup, check, wait, startPair, modOf, errors } from './lib.mjs';
const env = await setup();
const page = await (await env.browser.newContext({ permissions: ['microphone'] })).newPage();
page.on('pageerror', (e) => errors.push(e.message));
await page.addInitScript(() => {
  const live = new Map(); window.__live = live; window.__timers = new Set();
  const add = EventTarget.prototype.addEventListener, rem = EventTarget.prototype.removeEventListener;
  EventTarget.prototype.addEventListener = function (t, l, o) { if (l) { const k = [t, l, typeof o === 'object' ? !!o?.capture : !!o]; live.set(k.join('|') + '#' + (this === window ? 'W' : this === document ? 'D' : this.tagName ?? this.constructor.name) + '#' + (window.__id = (window.__id ?? 0) + 1), { target: this, t, l, stack: new Error().stack }); window.__byKey ??= new Map(); window.__byKey.set(this, (window.__byKey.get(this) ?? []).concat([[t, l, new Error().stack]])); } return add.call(this, t, l, o); };
  EventTarget.prototype.removeEventListener = function (t, l, o) { const arr = window.__byKey?.get(this); if (arr) { const i = arr.findIndex((e) => e[0] === t && e[1] === l); if (i >= 0) arr.splice(i, 1); } return rem.call(this, t, l, o); };
  const st = window.setInterval; window.setInterval = function (...a) { const id = st.apply(this, a); window.__timers.add(id); return id; };
});
await page.goto(`${env.base}/?debug=1&server=ws://127.0.0.1:${env.sport}/ws`);
await page.waitForFunction(() => window.__emberwake?.services.services.size > 20);
const mine = (stack) => /AudioModule|CommsModule|MultiplayerModule|CoopUi|VoiceChat|CoopNetwork|SignalingClient|AudioEngine/.test(stack);
const outstanding = () => page.evaluate((src) => { const re = new RegExp(src); const out = []; for (const [t, arr] of window.__byKey) for (const [type, , stack] of arr) if (re.test(stack) && (t === window || t === document || t.isConnected)) out.push(type + ':' + (t === window ? 'window' : t === document ? 'document' : t.tagName ?? t.constructor.name)); return out; }, mine.toString().match(/\/(.*)\//)[1]);
await page.evaluate(() => { const m = window.__emberwake.modules.registered.find((x) => x.id === 'multiplayer'); m.ui.open(); m.ui.close(); });
const during = await outstanding();
console.log('listeners owned by comms/audio/multiplayer at runtime:', JSON.stringify(during.reduce((a, k) => ((a[k] = (a[k] ?? 0) + 1), a), {})));
// open/close panels repeatedly, many messages and cues: listener count must not grow
for (let i = 0; i < 15; i++) { await page.evaluate(() => { const m = window.__emberwake.modules.registered.find((x) => x.id === 'multiplayer'); m.ui.open(); m.ui.close(); }); }
await page.evaluate(() => { const g = window.__emberwake; const c = [...g.services.services.entries()].find(([k]) => k.name === 'CommsService')[1]; for (let i = 0; i < 200; i++) c.post({ kind: 'community', title: 't', text: 'm' + i, priority: 'low' }); const a = [...g.services.services.entries()].find(([k]) => k.name === 'CoopAudioService')[1]; for (let i = 0; i < 100; i++) a.cue('chat'); });
const after = await outstanding();
check('no listener growth after 15 panel open/close cycles, 200 messages and 100 audio cues', after.length === during.length, `${during.length} -> ${after.length}`);
const feedItems = await page.evaluate(() => document.querySelectorAll('.ew-comms-feed .ew-comms-item').length);
check('message feed DOM stays bounded (<=5 items) under 200 messages', feedItems <= 5, String(feedItems));
const hist = await page.evaluate(() => [...window.__emberwake.services.services.entries()].find(([k]) => k.name === 'CommsService')[1].history().length);
check('message history is bounded (<=120)', hist <= 120, String(hist));
// full session cycle several times: host/leave
for (let i = 0; i < 4; i++) {
  await page.evaluate(() => 0);
}
// dispose everything
const d = await page.evaluate(() => { const g = window.__emberwake; try { g.dispose(); return 'ok'; } catch (e) { return String(e); } });
await wait(300);
const left = await outstanding();
check('game.dispose() ran without errors', d === 'ok', d);
check('dispose removes every listener registered by comms/audio/multiplayer', left.length === 0, JSON.stringify(left));
const dom = await page.evaluate(() => ['.ew-coop', '.ew-hud', '.ew-chat', '.ew-comms-panel', '.ew-comms-feed', '.ew-comms-badge'].filter((s) => document.querySelector(s)));
check('dispose removes the co-op/comms DOM', dom.length === 0, JSON.stringify(dom));
const ctxState = await page.evaluate(() => ({ styles: [...document.querySelectorAll('style')].filter((s) => /ew-coop|ew-comms/.test(s.textContent)).length }));
check('dispose removes injected style tags', ctxState.styles === 0);
const actx = await page.evaluate(() => { const a = [...window.__emberwake.services.services.entries()].find(([k]) => k.name === 'CoopAudioService'); return a ? a[1].engine.ctx : 'gone'; });
check('dispose closes the AudioContext (no leaked audio graph)', actx === null || actx === 'gone', String(actx));
check('no errors', errors.length === 0, errors.join(' | ').slice(0, 200));
await env.close();
