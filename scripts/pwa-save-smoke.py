"""Browser checks for the PWA (manifest, service worker, offline start) and Survival/Arena save-load recovery.

Serve a production build first:  npm run build && npm run preview -- --host 127.0.0.1 --port 4173
Run:  python scripts/pwa-save-smoke.py     (env: EMBERWAKE_SMOKE_URL, EMBERWAKE_SMOKE_GPU as in mobile-smoke.py)
"""
from __future__ import annotations

import json
import os
import sys
from playwright.sync_api import sync_playwright

BASE = os.environ.get("EMBERWAKE_SMOKE_URL", "http://127.0.0.1:4173/EMBERWAKE_GAME/")
ARGS = ["--no-sandbox", "--disable-dev-shm-usage"]
if os.environ.get("EMBERWAKE_SMOKE_GPU", "software") == "software":
    ARGS += ["--use-gl=angle", "--use-angle=swiftshader-webgl", "--enable-unsafe-swiftshader", "--in-process-gpu"]
SV = "(n)=>{for(const [t,v] of window.__emberwake.services.services.entries()) if(t.name===n) return v}"
results: list[dict] = []


def check(name, ok, detail=""):
    results.append({"check": name, "pass": bool(ok), "detail": str(detail)[:300]})
    print(("PASS " if ok else "FAIL ") + name + ("" if ok else f"  {detail}"), flush=True)


def open_page(ctx, query="?debug=1&quality=low"):
    page = ctx.new_page()
    errs: list[str] = []
    page.on("pageerror", lambda e: errs.append(str(e)[:160]))
    page.goto(BASE + query, wait_until="domcontentloaded", timeout=45000)
    page.wait_for_function("window.__emberwake !== undefined", timeout=60000)
    page.wait_for_timeout(2000)
    return page, errs


def state(page):
    return page.evaluate(f"(()=>{{const sv={SV};return sv('flow').state}})()")


def main() -> int:
    with sync_playwright() as p:
        browser = p.chromium.launch(headless=True, args=ARGS)
        ctx = browser.new_context(viewport={"width": 960, "height": 540})
        try:
            # ---- PWA ----
            page, errs = open_page(ctx)
            man = page.evaluate("fetch(document.querySelector('link[rel=manifest]').href).then(r=>r.json())")
            check("manifest is linked and parses", man.get("name") and man.get("start_url") == "./" and len(man.get("icons", [])) >= 2, man.get("name"))
            icon_ok = page.evaluate("Promise.all([...document.querySelectorAll('link[rel=manifest]')].map(()=>fetch('icon-192.png').then(r=>r.ok&&r.headers.get('content-type')))).then(a=>a[0])")
            check("manifest icons are served as images", str(icon_ok).startswith("image/"), icon_ok)
            page.wait_for_function("navigator.serviceWorker.ready.then(()=>true)", timeout=30000)
            page.wait_for_timeout(2500)
            cached = page.evaluate("""async () => { const keys = (await caches.keys()).filter(k => k.startsWith('emberwake-')); const pre = await (await fetch('precache.json', {cache:'no-store'})).json();
              const c = await caches.open(keys[keys.length-1]); const missing = []; for (const f of pre.files) { if (!(await c.match(new URL(f, document.baseURI).href))) missing.push(f); } return {keys, files: pre.files.length, missing}; }""")
            check("service worker installed and precached every build file", len(cached["keys"]) >= 1 and not cached["missing"], cached)
            page.reload(wait_until="domcontentloaded"); page.wait_for_function("window.__emberwake !== undefined", timeout=60000)
            check("page is controlled by the service worker after reload", page.evaluate("!!navigator.serviceWorker.controller"))
            page.close()

            # ---- offline start + offline Survival ----
            ctx.set_offline(True)
            page, errs = open_page(ctx)
            check("OFFLINE: Arena lobby loads from cache", page.evaluate("getComputedStyle(document.querySelector('.ar-lobby')).display") == "block" and state(page) == "lobby")
            page.locator(".ar-lobby button:has-text('SURVIVAL MODE')").first.dispatch_event("click"); page.wait_for_timeout(600)
            page.locator(".ew-screen button:has-text('NEW JOURNEY')").first.dispatch_event("click")
            try:
                page.wait_for_function(f"(()=>{{const sv={SV};return sv('game')?.phase==='playing'}})()", timeout=90000)
                check("OFFLINE: a Survival journey starts and runs", True)
            except Exception as e:
                check("OFFLINE: a Survival journey starts and runs", False, str(e)[:120])
            page.close()
            ctx.set_offline(False)

            # ---- save / load ----
            page, errs = open_page(ctx)
            page.locator(".ar-lobby button:has-text('SURVIVAL MODE')").first.dispatch_event("click"); page.wait_for_timeout(600)
            page.locator(".ew-screen button:has-text('NEW JOURNEY')").first.dispatch_event("click")
            page.wait_for_function(f"(()=>{{const sv={SV};return sv('game')?.phase==='playing'}})()", timeout=90000)
            page.evaluate("document.querySelector('.ew-cinema-skip')?.click()")
            marker = page.evaluate(f"""(async()=>{{const sv={SV}; const gp=[...window.__emberwake.services.services.values()].find(v=>v&&v.vitals&&v.inventory);
              gp.inventory.add('wood', 7); const ok = await sv('save').save(undefined,'manual'); return {{ok, wood: gp.inventory.count('wood')}}; }})()""")
            check("Survival save succeeds", marker["ok"] is True, marker)
            page.close()
            page, errs = open_page(ctx)  # browser-restart equivalent: fresh page, same profile storage
            page.locator(".ar-lobby button:has-text('SURVIVAL MODE')").first.dispatch_event("click"); page.wait_for_timeout(600)
            resume = page.locator(".ew-screen button:has-text('RESUME OPERATION')").first
            check("Survival: RESUME is enabled after a refresh", resume.is_enabled())
            resume.dispatch_event("click")
            page.wait_for_function(f"(()=>{{const sv={SV};return sv('game')?.phase==='playing'}})()", timeout=90000)
            wood = page.evaluate("[...window.__emberwake.services.services.values()].find(v=>v&&v.vitals&&v.inventory).inventory.count('wood')")
            check("Survival: saved inventory restored after refresh", wood >= 7, wood)
            page.close()

            # Arena profile persistence and corrupt-data recovery
            page, errs = open_page(ctx)
            page.evaluate("document.querySelector('.ar-left button').click()")
            page.wait_for_timeout(300)
            page.evaluate("localStorage.setItem('emberwake.arena.v1', JSON.stringify({gold: 1234, heroes:['kairo'], heroId:'kairo', mapId:'frostline_ridge'}))")
            page.close()
            page, errs = open_page(ctx)
            gold = page.evaluate("document.querySelector('.ar-gold').textContent")
            check("Arena profile persists across refresh (gold, map)", "1,234" in gold and page.evaluate("JSON.parse(localStorage.getItem('emberwake.arena.v1')).mapId") == "frostline_ridge", gold)
            page.close()
            page = ctx.new_page(); errs = []
            page.on("pageerror", lambda e: errs.append(str(e)[:160]))
            page.goto(BASE + "?debug=1&quality=low", wait_until="domcontentloaded")
            page.evaluate("localStorage.setItem('emberwake.arena.v1','{{{ not json')"); page.reload(wait_until="domcontentloaded")
            page.wait_for_function("window.__emberwake !== undefined", timeout=60000); page.wait_for_timeout(2000)
            check("Arena corrupt save: falls back to defaults, lobby still opens, no errors", state(page) == "lobby" and "5,000" in page.evaluate("document.querySelector('.ar-gold').textContent") and not errs, errs)
            page.close()
            page, errs = open_page(ctx)
            page.evaluate("indexedDB.databases().then(d=>d.map(x=>x.name))")
            page.locator(".ar-lobby button:has-text('SURVIVAL MODE')").first.dispatch_event("click"); page.wait_for_timeout(500)
            bad = page.evaluate(f"(async()=>{{const sv={SV}; try {{ return await sv('save').importSave('{{\"not\":\"a save\"}}'); }} catch (e) {{ return 'threw:' + String(e).slice(0,60); }} }})()")
            check("Survival: importing a corrupt save is rejected safely", bad is False or str(bad).startswith("threw"), bad)
            check("Survival: game still on the menu after the corrupt import", state(page) == "mainMenu")
            page.close()
        finally:
            browser.close()
    json.dump(results, open("pwa-save-report.json", "w"), indent=2)
    failed = [r for r in results if not r["pass"]]
    print(f"{len(results)-len(failed)}/{len(results)} checks passed")
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main())
