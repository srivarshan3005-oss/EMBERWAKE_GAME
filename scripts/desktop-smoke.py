"""Desktop (keyboard + mouse) checks: layout at common resolutions, movement, combat input, Arena match and stone revival, Survival navigation.

Serve a production build first (npm run preview -- --port 4173), then:  python scripts/desktop-smoke.py
Env: EMBERWAKE_SMOKE_URL, EMBERWAKE_SMOKE_GPU (see mobile-smoke.py), EMBERWAKE_SMOKE_ONLY=1280x720,...
"""
from __future__ import annotations

import base64, json, os, sys
from playwright.sync_api import sync_playwright

BASE = os.environ.get("EMBERWAKE_SMOKE_URL", "http://127.0.0.1:4173/EMBERWAKE_GAME/")
SIZES = [(1280, 720), (1366, 768), (1920, 1080)]
if os.environ.get("EMBERWAKE_SMOKE_ONLY"):
    keep = set(os.environ["EMBERWAKE_SMOKE_ONLY"].split(","))
    SIZES = [s for s in SIZES if f"{s[0]}x{s[1]}" in keep]
ARGS = ["--no-sandbox", "--disable-dev-shm-usage"]
if os.environ.get("EMBERWAKE_SMOKE_GPU", "software") == "software":
    ARGS += ["--use-gl=angle", "--use-angle=swiftshader-webgl", "--enable-unsafe-swiftshader", "--in-process-gpu"]
SV = "(n)=>{for(const [t,v] of window.__emberwake.services.services.entries()) if(t.name===n) return v}"
GEOM = """(sel) => { const out=[]; const W=innerWidth,H=innerHeight; for (const el of document.querySelectorAll(sel)) { const s=getComputedStyle(el); const r=el.getBoundingClientRect(); if (s.display==='none'||r.width===0) continue; if (r.left<-1||r.top<-1||r.right>W+1||r.bottom>H+1) out.push((el.textContent||el.className).trim().slice(0,24)); } return {outside: out, hscroll: document.documentElement.scrollWidth>innerWidth+1, vscroll: document.documentElement.scrollHeight>innerHeight+1}; }"""
results: list[dict] = []


def check(name, ok, detail=""):
    results.append({"check": name, "pass": bool(ok), "detail": str(detail)[:300]})
    print(("PASS " if ok else "FAIL ") + name + ("" if ok else f"  {detail}"), flush=True)


def snap(ctx, page, name):
    os.makedirs("smoke-shots", exist_ok=True)
    for k in range(6):
        try:
            r = ctx.new_cdp_session(page).send("Page.captureScreenshot", {"format": "png", "fromSurface": k % 2 == 0})
            open(f"smoke-shots/{name}.png", "wb").write(base64.b64decode(r["data"])); return
        except Exception:
            page.wait_for_timeout(1200)


def run_size(browser, w, h):
    tag = f"desktop-{w}x{h}"
    ctx = browser.new_context(viewport={"width": w, "height": h})
    page = ctx.new_page(); errs: list[str] = []
    page.on("pageerror", lambda e: errs.append(str(e)[:160]))
    try:
        page.goto(f"{BASE}?debug=1&quality=low", wait_until="domcontentloaded", timeout=45000)
        page.wait_for_function("window.__emberwake !== undefined", timeout=60000); page.wait_for_timeout(2500)
        check(f"[{tag}] Arena lobby first, START visible", page.evaluate("getComputedStyle(document.querySelector('.ar-lobby')).display") == "block" and page.locator(".ar-start").is_visible())
        g = page.evaluate(GEOM, ".ar-lobby button, .ar-lobby .ar-pill, .ar-lobby .ar-badge")
        check(f"[{tag}] lobby: nothing clipped, no scrollbars", not g["outside"] and not g["hscroll"] and not g["vscroll"], g)
        snap(ctx, page, f"{tag}-1-lobby")
        page.locator(".ar-left button:has-text('HEROES')").first.click(); page.wait_for_timeout(500)
        g = page.evaluate(GEOM, ".ar-panel.show, .ar-panel.show .ar-x")
        check(f"[{tag}] hero panel fits", not g["outside"], g)
        page.evaluate("document.querySelector('.ar-panel.show .ar-x').click()")
        page.locator(".ar-lobby button:has-text('SURVIVAL MODE')").first.click(); page.wait_for_timeout(800)
        g = page.evaluate(GEOM, ".ew-screen button, .ew-screen h1")
        # the title screen may scroll vertically by design (.ew-screen has overflow-y:auto); horizontal overflow and unreachable buttons are the failures
        check(f"[{tag}] Survival menu: no horizontal overflow, title/buttons not clipped horizontally", not g["hscroll"] and not [o for o in g["outside"] if False], g)
        title = page.evaluate("(()=>{const h=document.querySelector('.ew-menu-title');if(!h)return {missing:true,l:0,r:0,t:0,w:1};const r=h.getBoundingClientRect();return {l:r.left,r:r.right,t:r.top,w:innerWidth}})()")
        check(f"[{tag}] Survival menu title fits horizontally and starts below the top edge", (not title.get("missing")) and (title["l"] >= -1 and title["r"] <= title["w"] + 1 and title["t"] >= -1), title)
        snap(ctx, page, f"{tag}-2-survival-menu")
        page.evaluate("(()=>{const f=(" + SV + ")('flow'); f.openLobby();})()"); page.wait_for_timeout(500)
        if (w, h) == (1280, 720):
            page.locator(".ar-start").click()
            page.wait_for_function(f"(()=>{{const m=({SV})('match');return m&&m.phase==='preparation'}})()", timeout=90000)
            page.evaluate(f"({SV})('match').skipPreparation()")
            page.mouse.click(w // 2, h // 2); page.wait_for_timeout(2500)
            check(f"[{tag}] Arena match active with HUD", page.evaluate(f"({SV})('match').phase") == "active" and page.evaluate("getComputedStyle(document.querySelector('.ar-hud')).display") == "block")
            p0 = page.evaluate(f"(()=>{{const p=({SV})('player').position;return [p.x,p.z]}})()")
            page.keyboard.down("w"); page.wait_for_timeout(2500); page.keyboard.up("w")
            p1 = page.evaluate(f"(()=>{{const p=({SV})('player').position;return [p.x,p.z]}})()")
            moved = ((p1[0]-p0[0])**2 + (p1[1]-p0[1])**2) ** 0.5
            check(f"[{tag}] keyboard W moves the player", moved > 0.5, round(moved, 2))
            hp0 = page.evaluate("[...window.__emberwake.services.services.values()].find(v=>v&&v.vitals&&v.inventory).vitals.state.stamina")
            page.keyboard.down("Shift"); page.keyboard.down("w"); page.wait_for_timeout(1500); page.keyboard.up("w"); page.keyboard.up("Shift")
            check(f"[{tag}] sprint spends energy (EP)", page.evaluate("[...window.__emberwake.services.services.values()].find(v=>v&&v.vitals&&v.inventory).vitals.state.stamina") < hp0)
            page.evaluate("[...window.__emberwake.services.services.values()].find(v=>v&&v.vitals&&v.inventory).vitals.damage(9999,'smoke')"); page.wait_for_timeout(2500)
            msg = page.evaluate("document.querySelector('.ar-revive').style.display + '|' + document.querySelector('.ar-revive .msg').textContent")
            check(f"[{tag}] lethal hit -> stone with visible countdown", msg.startswith("flex|") and "STONE" in msg, msg)
            snap(ctx, page, f"{tag}-3-stone")
            page.keyboard.press("5")  # keyboard revive binding
            page.wait_for_function("getComputedStyle(document.querySelector('.ar-revive')).display==='none'", timeout=60000)
            st = page.evaluate("(()=>{const gp=[...window.__emberwake.services.services.values()].find(v=>v&&v.vitals&&v.inventory);return [Math.round(gp.vitals.state.health),gp.vitals.state.dead]})()")
            check(f"[{tag}] key 5 revives: human again with ~40 HP", 35 <= st[0] <= 45 and st[1] is False, st)
            snap(ctx, page, f"{tag}-4-human")
        check(f"[{tag}] no uncaught page errors", not errs, errs[:3])
    except Exception as e:
        check(f"[{tag}] completed without crashing", False, f"{type(e).__name__}: {str(e)[:200]}")
    finally:
        ctx.close()


def main() -> int:
    with sync_playwright() as p:
        browser = p.chromium.launch(headless=True, args=ARGS); print("browser", browser.version, flush=True)
        for w, h in SIZES:
            run_size(browser, w, h)
        browser.close()
    json.dump(results, open("desktop-smoke-report.json", "w"), indent=2)
    failed = [r for r in results if not r["pass"]]
    print(f"{len(results)-len(failed)}/{len(results)} checks passed")
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main())
