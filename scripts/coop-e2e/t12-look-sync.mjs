// Team 2: customised character appearance synchronisation between REAL game pages (host + two guests, real server).
import { setup, check, wait, startPair, modOf, errors, newPage, hostViaUi, joinViaUi, clickText, skipIntro, results } from './lib.mjs';
const env = await setup();
// T12_CLIENTS=2 runs host + one guest only (the guest-to-guest relay checks are skipped); default is host + two guests.
const clients = Number(process.env.T12_CLIENTS ?? 3);
// Three software-rendered pages can starve a 1-CPU machine, so T12_LIGHT=1 shrinks the viewports and starts the guests one at a time with long timeouts.
async function startLight(names) {
  const phasePlaying = () => [...window.__emberwake.services.services.entries()].find(([k]) => k.name === 'game')?.[1]?.phase === 'playing';
  const small = async (pg) => { await pg.setViewportSize({ width: 320, height: 200 }); return pg; };
  const host = await small(await newPage(env, names[0])); const code = await hostViaUi(env, host);
  await clickText(host, 'Start shared journey'); await host.waitForFunction(phasePlaying, null, { timeout: 120000 });
  const guests = [];
  for (const n of names.slice(1)) { const g = await small(await newPage(env, n)); await joinViaUi(g, code); await g.waitForFunction(phasePlaying, null, { timeout: 400000 }); guests.push(g); }
  for (const pg of [host, ...guests]) await skipIntro(pg);
  await wait(1500); return { host, guests, code };
}
const names3 = ['Hosty', 'Guesty', 'Thirdy'].slice(0, clients);
const { host, guests: [guest, third] } = process.env.T12_LIGHT ? await startLight(names3) : await startPair(env, names3);

// What a page currently draws for the remote player called `name` (read from the live multiplayer module).
const seen = (page, name) => modOf(page, (m, g, n) => {
  const r = [...m.remotes.values()].find((x) => x.name === n); const a = r?.avatar?.avatar?.currentAppearance;
  return a ? { hairStyle: a.hairStyle, skinTone: a.skinTone, outfit: a.outfit, outfitColor: a.outfitColor, hairColor: a.hairColor, facialHair: a.facialHair, headwear: a.headwear, backpack: a.backpack, face: a.face, brows: a.brows, name: a.name, visible: r.avatar.group.visible } : null;
}, name);
const setLook = (page, patch) => page.svc('CharacterApi', (s, g, p) => { s.setAppearance(p); return s.appearance; }, patch);
const waitLook = async (page, name, pred, ms = 8000) => { const t0 = Date.now(); let v = null; while (Date.now() - t0 < ms) { v = await seen(page, name); if (v && pred(v)) return v; await wait(250); } return v; };

// S1: host customises; both guests draw it.
const hostLook = { hairStyle: 'spiky', skinTone: 5, hairColor: 3, outfit: 'ranger', outfitColor: 0x2a6f97, facialHair: 'beard', headwear: 'hood', backpack: true, face: 'angular', brows: 'heavy' };
const applied = await setLook(host, hostLook);
const okKeys = (v, want) => Object.entries(want).every(([k, x]) => v?.[k] === x);
const wanted = Object.fromEntries(Object.keys(hostLook).map((k) => [k, applied[k]]));
const gSeesHost = await waitLook(guest, 'Hosty', (v) => okKeys(v, wanted));
check('guest draws the host’s customised character', okKeys(gSeesHost, wanted), JSON.stringify([wanted, gSeesHost]));
if (third) { const tSeesHost = await waitLook(third, 'Hosty', (v) => okKeys(v, wanted)); check('second guest draws the host’s customised character', okKeys(tSeesHost, wanted), JSON.stringify(tSeesHost)); }

// S2: guest customises mid-session; host and the other guest (via host roster) update.
const guestApplied = await setLook(guest, { hairStyle: 'bun', skinTone: 1, outfitColor: 0x9b2226, facialHair: 'none', headwear: 'none', face: 'round' });
const gw = { hairStyle: guestApplied.hairStyle, skinTone: guestApplied.skinTone, outfitColor: guestApplied.outfitColor, face: guestApplied.face };
const hSeesGuest = await waitLook(host, 'Guesty', (v) => okKeys(v, gw));
check('host draws the guest’s customised character (live change)', okKeys(hSeesGuest, gw), JSON.stringify(hSeesGuest));
if (third) { const tSeesGuest = await waitLook(third, 'Guesty', (v) => okKeys(v, gw), 12000); check('guest-to-guest look arrives through the host roster', okKeys(tSeesGuest, gw), JSON.stringify(tSeesGuest)); }

await guest.evaluate((l) => { window.__emberwakeMiraLook = l; }, [2, 6, 1, 2, 0, 38, 62, 1, 0xb85c38, 0, 0, 1, 3]);
// S2b: roster relay path (what a third player receives). The host's real roster carries the guest's exact look, and a
// guest that receives a roster entry for a player it has no direct link to draws that player with the announced look.
const hostRow = await modOf(host, (m) => m.buildRoster().find((r) => r.name === 'Guesty')?.look ?? null);
const guestWire = await modOf(guest, (m) => m.localLook());
check('host roster carries the guest’s look (13 ints, equal to what the guest announces)', Array.isArray(hostRow) && hostRow.length === 13 && JSON.stringify(hostRow) === JSON.stringify(guestWire), JSON.stringify([hostRow, guestWire]));
// With a real third client the relay is checked end to end below; without one, inject a roster entry for a player the guest has no direct link to.
if (!third) {
const relayed = await modOf(guest, (m) => {
  m.voice.connectPeer = () => undefined; // the fake third player has no voice link
  const mira = window.__emberwakeMiraLook; // injected below
  m.applyRoster([...m.roster, { id: 'relay-third-01', name: 'Thirdy', color: 0x3366cc, role: 'guest', rtt: 10, mic: 'off', speaking: false, link: 'relay', look: mira }]);
  const r = [...m.remotes.values()].find((x) => x.name === 'Thirdy'); return !!r && JSON.stringify(r.look) === JSON.stringify(mira);
});
check('guest-to-guest: a roster entry with a look is stored for that remote player', relayed === true);
}

// S3: looks stay independent (no shared-material bleed): the guest’s edit did not touch how the host looks.
const gSeesHostAfter = await seen(guest, 'Hosty');
check('one player’s change does not alter another remote avatar', okKeys(gSeesHostAfter, wanted), JSON.stringify(gSeesHostAfter));

// S4: avatars are visible and positioned, and the remote avatar count is exactly the other players.
const counts = await Promise.all([host, guest, third].filter(Boolean).map((p) => p.evaluate(() => window.__emberwake.scene.children.filter((c) => c.name === 'emberwake-remote-duo-player').length)));
check('each page draws exactly the other players', counts.every((c) => c === clients - 1), JSON.stringify(counts));

// S5: a peer that announced no look (older client) is drawn with the default look in its announced outfit colour.
const legacy = await modOf(guest, (m) => {
  const r = [...m.remotes.values()][0]; const Avatar = r.avatar.constructor; const fresh = new Avatar('Old', 0x445566);
  fresh.setLook(null, 'Old', 0x445566); const a = fresh.avatar.currentAppearance; const out = { hairStyle: a.hairStyle, outfitColor: a.outfitColor }; fresh.dispose(); return out;
});
check('look-less (legacy) peer is drawn with the default look in its announced colour', legacy.hairStyle !== 'spiky' && legacy.outfitColor === 0x445566, JSON.stringify(legacy));

await wait(500);
const bad = errors.filter((e) => !/ws:\/\/localhost:8787/.test(e));
check('no console/page errors during look sync', bad.length === 0, JSON.stringify(bad.slice(0, 3)));
await env.close();
const failed = results.filter((r) => !r.ok).length;
process.exit(failed ? 1 : 0);
