// Handcart: research unlock -> hitch key + on-screen hint -> overflow capacity (no duplication) -> unload -> unhitch
// -> cannot enter deep water -> save/reload. The key presses are real; shortcuts are marked "setup".
import { results, setup, check, wait, newPage, clickContains, skipIntro, dismissStory } from '../coop-e2e/lib.mjs';
const env = await setup({ withServer: false });
const page = await newPage(env, 'Cart', { server: false });
const problems = []; page.on('pageerror', (e) => problems.push(e.message));
const mod = (id, fn, a) => page.evaluate(({ id, src, a }) => { const m = window.__emberwake.modules.registered.find((x) => x.id === id); return new Function('m', 'g', 'a', `return (${src})(m, window.__emberwake, a)`)(m, window.__emberwake, a); }, { id, src: fn.toString(), a });
const gp = (fn, a) => page.svc('GameplayApi', fn, a);
// Story cutscenes can open at any moment of play and correctly take over input; click through them (as a player would) before each key press.
const press = async (key) => { await dismissStory(page); await page.keyboard.press(key); };
const cart = () => mod('transport', (m) => ({ hitched: m.hitched, load: m.load }));
const packTotal = () => gp((s) => { let n = 0; for (const x of s.inventory.getSlots()) if (x) n += x.count; return n; });
// Shortcut: every slot filled and every partial stack topped up, so anything gathered next can only go to the cart.
const fillPack = () => gp((s) => {
  const inv = s.inventory; const had = inv.overflow; inv.overflow = null;
  while (inv.add('stone', 50) === 0) { /* until no free slot */ }
  for (const x of [...inv.getSlots()]) if (x) { const max = s.items.get(x.itemId).stackSize; if (x.count < max) inv.add(x.itemId, max - x.count); }
  inv.overflow = had;
});
const emptyStone = () => gp((s) => { for (const stack of [...s.inventory.getSlots()]) if (stack && Number.isInteger(stack.count) && stack.count > 0) s.inventory.remove(stack.itemId, stack.count); return true; });
const hint = () => page.evaluate(() => { const e = document.querySelector('.ew-hint'); return e && getComputedStyle(e).display !== 'none' ? { key: e.querySelector('b')?.textContent, text: e.textContent } : null; });
const boot = async (resume) => {
  await clickContains(page, 'SURVIVAL MODE'); await wait(500); await clickContains(page, resume ? 'RESUME OPERATION' : 'DEPLOY');
  await page.waitForFunction(() => [...window.__emberwake.services.services.entries()].find(([k]) => k.name === 'game')?.[1]?.phase === 'playing', null, { timeout: 40000 });
  await skipIntro(page); await dismissStory(page); await wait(1200);
};
await boot(false);

// 1) research gate for the recipe
check('handcart recipe is locked before Wheel and Axle', (await gp((s) => s.crafting.canCraft('handcart'))).reason === 'locked');
await gp((s) => { s.science.completed.add('wheel_and_axle'); });
const afterTech = await gp((s) => s.crafting.canCraft('handcart'));
check('Wheel and Axle unlocks the handcart recipe (now only needs a workbench/materials)', afterTech.reason !== 'locked', JSON.stringify(afterTech));
check('no hint and no effect while you own no handcart', (await hint()) === null);
await press('Backslash'); await wait(400);
check('pressing the hitch key without a cart changes nothing', (await cart()).hitched === false);

// 2) setup: the player owns a handcart (building it needs a workbench; the building test covers stations)
await gp((s) => { s.inventory.add('handcart', 1); }); await wait(500);
const h1 = await hint();
check('on-screen hint names the key and the action', h1 && h1.key === '\\' && /Hitch handcart/.test(h1.text), JSON.stringify(h1));
await press('Backslash'); await wait(600);
const c1 = await cart();
check('the hitch key hitches the cart (item leaves the pack)', c1.hitched === true && (await gp((s) => s.inventory.count('handcart'))) === 0);
check('hitched: sprint is blocked', (await page.svc('player', (s) => s.sprintAllowed)) === false);
check('hint switches to Unhitch', /Unhitch handcart/.test((await hint())?.text ?? ''));

// 3) capacity: fill the pack (setup), then gather with a real key press; the overflow lands in the cart, nothing is duplicated
await fillPack();
const packFull = await packTotal(); const loadBefore = (await cart()).load;
// Keep clear of petrified sleepers: E beside one opens its panel instead of gathering.
const sleepers = await page.svc('RevivalSystem', (s) => s.allStatues().map((x) => ({ x: x.position.x, z: x.position.z })));
const node = await gp((s, g, statues) => { for (const r of [40, 90, 160]) for (const n of s.resources.getNodesNear({ x: 0, y: 0, z: 0 }, r)) { const d = s.resources.getDef(n.defId); if (!d.tool && /Berry|Fibrous|Legume|Tuber|Herb/.test(d.name) && statues.every((p) => Math.hypot(p.x - n.position.x, p.z - n.position.z) > 9)) return { x: n.position.x, y: n.position.y, z: n.position.z, name: d.name }; } return null; }, sleepers);
await page.svc('player', (s, g, a) => { s.teleportTo(a.x + 1.2, a.z, a.y + 2); const dx = a.x - s.position.x; const dz = a.z - s.position.z; s.rig.yaw = Math.atan2(-dx, -dz); }, node); await wait(1200);
// Stop as soon as it lands: a used-up patch hands E to whatever else is nearby.
const why = () => page.evaluate((n) => { const g = window.__emberwake; const sv = (k) => [...g.services.services.entries()].find(([t]) => t.name === k)?.[1]; const p = sv('player'); const f = sv('interaction').getFocused(); const gp = sv('GameplayApi'); return { node: n, focus: f && [f.id, f.prompt, f.priority], at: [p.position.x, p.position.y, p.position.z].map((v) => +v.toFixed(1)), swim: p.swimming, locked: p.controlsLocked, near: gp.resources.getNodesNear(p.position, 6).map((x) => [x.defId, +Math.hypot(x.position.x - p.position.x, x.position.z - p.position.z).toFixed(1)]), toasts: [...document.querySelectorAll('.ew-toast')].map((e) => e.textContent.slice(0, 80)) }; }, node);
for (let i = 0; i < 4 && (await cart()).load <= loadBefore; i++) {
  const seen = await why(); await press('KeyE'); await wait(700);
  if ((await cart()).load <= loadBefore) console.log('GATHER MISS', JSON.stringify({ seen, then: await why() }));
}
const loadAfter = (await cart()).load; const packAfter = await packTotal();
check(`full pack: gathering ${node?.name} with E puts the yield in the cart`, loadAfter > loadBefore, `cart ${loadBefore} -> ${loadAfter}`);
check('...and the backpack total did not change (no duplication)', packAfter === packFull, `${packFull} -> ${packAfter}`);
check('hint shows the cart load', ((await hint())?.text ?? '').includes(`Unload handcart (${loadAfter} item`), JSON.stringify(await hint()));
const cap = await mod('transport', (m) => { let max = 0; for (const s of m.cartInventory.getSlots()) if (s) max += s.count; return { slots: m.cartInventory.slotCount, load: max }; });
check('the cart has a hard capacity of 16 slots', cap.slots === 16, JSON.stringify(cap));

// 4) overfill the cart (setup) and prove the cap: nothing beyond 16 slots is ever stored
const overfill = await gp((s) => { let leftover = s.inventory.add('stone', 5000); return leftover; });
const capped = await cart();
check('adding far more than fits returns the excess instead of inventing space', overfill > 0 && capped.load <= 16 * 50 + 16 * 99, `leftover ${overfill}, cart load ${capped.load}`);

// 5) unhitch is refused while the cart holds items; unloading needs room in the pack
await press('Backslash'); await wait(500);
check('with a full pack, unload keeps items in the cart and the cart stays hitched', (await cart()).hitched === true && (await cart()).load > 0);
await emptyStone(); await wait(300);
const beforeUnload = await cart();
await press('Backslash'); await wait(600);
const afterUnload = await cart();
check('the hitch key unloads the cart into the pack (the cart load drops)', afterUnload.load < beforeUnload.load, `${beforeUnload.load} -> ${afterUnload.load}`);
for (let i = 0; i < 6 && (await cart()).load > 0; i++) { await emptyStone(); await press('Backslash'); await wait(400); }
check('once empty the hint offers Unhitch', /Unhitch handcart/.test((await hint())?.text ?? ''), JSON.stringify(await hint()));

// 6) deep water: the cart cannot be pulled in (setup: teleport into deep water; the guard must put the player back)
const spots = await page.svc('world', (s, g, a) => { let deep = null; let dry = null; for (let r = 4; r < 160 && !(deep && dry); r += 4) for (let i = 0; i < 48; i++) { const x = a.x + Math.cos(i / 48 * 6.283) * r; const z = a.z + Math.sin(i / 48 * 6.283) * r; const d = s.waterLevel - s.getHeightAt(x, z); if (!deep && d > 1.2) deep = { x, z, d }; if (!dry && d < -0.4) dry = { x, z }; } return { deep, dry }; }, await page.svc('player', (s) => ({ x: s.position.x, z: s.position.z })));
check('setup: found deep water and dry land nearby', !!(spots.deep && spots.dry), JSON.stringify(spots));
await page.svc('player', (s, g, a) => s.teleportTo(a.x, a.z), spots.dry); await wait(1500);
await page.svc('player', (s, g, a) => s.teleportTo(a.x, a.z, 3), spots.deep); await wait(2500);
const depthNow = await page.svc('world', (s, g, a) => s.waterLevel - s.getHeightAt(a.x, a.z), await page.svc('player', (s) => ({ x: s.position.x, z: s.position.z })));
check('hitched cart: the player is put back out of deep water', depthNow < 0.6, `depth ${depthNow.toFixed(2)} m`);
check('...with an explanation', /cannot cross deep water/.test(await page.evaluate(() => document.body.innerText)));

// 7) unhitch with the key, then hitch again for the save test
await press('Backslash'); await wait(600);
const c7 = await cart();
check('the hitch key unhitches the empty cart and returns the item', c7.hitched === false && (await gp((s) => s.inventory.count('handcart'))) === 1);
check('unhitched: sprint is allowed again', (await page.svc('player', (s) => s.sprintAllowed)) === true);
await press('Equal'); await wait(500); // the second default key hitches too
if (!(await cart()).hitched) console.log('HITCH MISS', JSON.stringify(await page.evaluate(() => { const g = window.__emberwake; const sv = (k) => [...g.services.services.entries()].find(([t]) => t.name === k)?.[1]; const i = sv('input'); const f = sv('interaction').getFocused(); return { focus: f && f.prompt, enabled: i.gameplayEnabled, down: [...i.down], locked: sv('player').controlsLocked, swim: sv('player').swimming, scene: [...document.querySelectorAll('div')].some((e) => e.style.display === 'flex' && e.style.zIndex === '40'), carts: sv('GameplayApi').inventory.count('handcart'), toasts: [...document.querySelectorAll('.ew-toast')].map((e) => e.textContent.slice(0, 80)) }; })));
check('the second default key (=) hitches the cart', (await cart()).hitched === true);
await fillPack();
await gp((s) => { s.inventory.add('wood', 40); });
const beforeSave = { cart: await cart(), pack: await packTotal() };
check('setup for save: hitched with a loaded cart', beforeSave.cart.hitched && beforeSave.cart.load >= 40, JSON.stringify(beforeSave));

// 8) save -> reload -> resume
const saved = await page.svc('save', (s) => s.save(undefined, 'manual')); check('manual save succeeds', saved === true);
await page.reload(); await page.waitForFunction(() => window.__emberwake && window.__emberwake.services.services.size > 20, null, { timeout: 60000 }); await wait(2000);
await boot(true);
const afterLoad = { cart: await cart(), pack: await packTotal() };
check('after reload the cart is still hitched with the same load', afterLoad.cart.hitched === beforeSave.cart.hitched && afterLoad.cart.load === beforeSave.cart.load, JSON.stringify(afterLoad));
check('...and the backpack is unchanged', afterLoad.pack === beforeSave.pack);
check('...and sprint is still blocked', (await page.svc('player', (s) => s.sprintAllowed)) === false);
check('...and new overflow still goes to the cart after loading', await (async () => { await gp((s) => { s.inventory.add('clay', 5); }); return (await cart()).load > afterLoad.cart.load; })());
// 9) rebinding: move the cart action to X in the live input state; the hint follows the new key and X works
await page.evaluate(() => { const input = [...window.__emberwake.services.services.entries()].find(([k]) => k.name === 'input')[1]; input.applyBindings({ cart: ['KeyJ'] }); });
await wait(600);
const hr = await hint();
check('after rebinding, the hint shows the new key', hr && hr.key === 'J', JSON.stringify(hr));
const hitchedBefore = (await cart()).hitched;
const loadNow = (await cart()).load;
await press('KeyJ'); await wait(500);
check('the rebound key acts on the cart (shows the unload message)', /Unloaded \d+/.test(await page.evaluate(() => document.body.innerText)));
const beforeOld = await cart(); const hintBefore = await hint();
await press('Backslash'); await wait(500);
const afterOld = await cart();
check('the old key no longer acts after rebinding (state and hint unchanged)', afterOld.hitched === beforeOld.hitched && afterOld.load === beforeOld.load && JSON.stringify(await hint()) === JSON.stringify(hintBefore), JSON.stringify({ beforeOld, afterOld }));
check('no uncaught page errors', problems.length === 0, problems.join(' ; '));
await env.close();
process.exit(results.some((r) => !r.ok) ? 1 : 0);
