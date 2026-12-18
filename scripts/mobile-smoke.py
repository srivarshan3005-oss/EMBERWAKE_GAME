"""Touch browser acceptance check for EMBERWAKE (Arena first, Survival reachable).

Serve a production build first (the Vite base path is /EMBERWAKE_GAME/):
    npm ci && npm run build && npm run preview -- --host 127.0.0.1 --port 4173
Then:
    python scripts/mobile-smoke.py
Environment:
    EMBERWAKE_SMOKE_URL   default http://127.0.0.1:4173/EMBERWAKE_GAME/
    EMBERWAKE_SMOKE_GPU   "software" adds flags that keep headless Chromium alive with SwiftShader (default on Linux CI)
    EMBERWAKE_SMOKE_ONLY  comma list of viewports to run, e.g. 844x390
Writes mobile-smoke-report.json and exits 1 on any failed check. Requires playwright (pip install playwright; playwright install chromium).
"""
from __future__ import annotations

import base64
import json
import os
import sys
from playwright.sync_api import sync_playwright

BASE = os.environ.get("EMBERWAKE_SMOKE_URL", "http://127.0.0.1:4173/EMBERWAKE_GAME/")
VIEWPORTS = [(412, 915), (844, 390), (667, 375)]
if os.environ.get("EMBERWAKE_SMOKE_ONLY"):
    keep = set(os.environ["EMBERWAKE_SMOKE_ONLY"].split(","))
    VIEWPORTS = [v for v in VIEWPORTS if f"{v[0]}x{v[1]}" in keep]
ARGS = ["--no-sandbox", "--disable-dev-shm-usage"]
if os.environ.get("EMBERWAKE_SMOKE_GPU", "software") == "software":
    ARGS += ["--use-gl=angle", "--use-angle=swiftshader-webgl", "--enable-unsafe-swiftshader", "--in-process-gpu"]

SV = "(n)=>{for(const [t,v] of window.__emberwake.services.services.entries()) if(t.name===n) return v}"
GEOM = """() => {
  const vis = (el) => { const s = getComputedStyle(el); const r = el.getBoundingClientRect(); return s.display !== 'none' && s.visibility !== 'hidden' && r.width > 0 && r.height > 0; };
  const els = [...document.querySelectorAll(%s)].filter(vis);
  const rects = els.map((el) => { const r = el.getBoundingClientRect(); return {label: (el.getAttribute('aria-label') || el.textContent || el.className).trim().slice(0, 24), l: r.left, t: r.top, r: r.right, b: r.bottom, w: r.width, h: r.height}; });
  const W = innerWidth, H = innerHeight;
  const outside = rects.filter((q) => q.l < -1 || q.t < -1 || q.r > W + 1 || q.b > H + 1).map((q) => q.label);
  const overlaps = [];
  for (let i = 0; i < rects.length; i++) for (let j = i + 1; j < rects.length; j++) { const a = rects[i], b = rects[j]; if (a.l < b.r - 1 && a.r > b.l + 1 && a.t < b.b - 1 && a.b > b.t + 1) overlaps.push([a.label, b.label]); }
  const small = rects.filter((q) => q.w < 30 || q.h < 28).map((q) => q.label + ' ' + Math.round(q.w) + 'x' + Math.round(q.h));
  return {count: rects.length, outside, overlaps, small, hscroll: document.documentElement.scrollWidth > innerWidth + 1};
}"""


class Run:
    def __init__(self, browser, w, h, tag):
        self.w, self.h, self.tag = w, h, tag
        self.checks: list[dict] = []
        self.errors: list[str] = []
        self.ctx = browser.new_context(viewport={"width": w, "height": h}, device_scale_factor=1, has_touch=True, is_mobile=True)
        self.page = self.ctx.new_page()
        self.page.on("pageerror", lambda e: self.errors.append(f"pageerror: {str(e)[:160]}"))
        self.page.on("console", lambda m: self.errors.append(f"console: {m.text[:160]}") if m.type == "error" else None)
        self.page.on("requestfailed", lambda r: self.errors.append(f"requestfailed: {r.url[-80:]}"))

    def check(self, name, ok, detail=""):
        self.checks.append({"check": name, "pass": bool(ok), "detail": str(detail)[:300]})
        print(("PASS " if ok else "FAIL ") + f"[{self.tag}] {name} {detail if not ok else ''}", flush=True)
        return ok

    def shot(self, name):
        for k in range(6):
            try:
                r = self.ctx.new_cdp_session(self.page).send("Page.captureScreenshot", {"format": "png", "fromSurface": k % 2 == 0})
                os.makedirs("smoke-shots", exist_ok=True)
                open(f"smoke-shots/{self.tag}-{name}.png", "wb").write(base64.b64decode(r["data"]))
                return
            except Exception:
                self.page.wait_for_timeout(1200)

    def tap(self, text, scope="body"):
        self.page.locator(f"{scope} button:has-text('{text}')").first.dispatch_event("click")
        self.page.wait_for_timeout(500)

    def geom(self, selector):
        return self.page.evaluate(GEOM % json.dumps(selector))

    def svc(self, name, js):
        return self.page.evaluate(f"(()=>{{const sv={SV};const s=sv('{name}');{js}}})()")

    def close(self):
        self.ctx.close()


def arena_flow(browser, w, h) -> dict:
    r = Run(browser, w, h, f"arena-{w}x{h}")
    try:
        r.page.goto(f"{BASE}?debug=1&quality=low", wait_until="domcontentloaded", timeout=45000)
        r.page.wait_for_function("window.__emberwake !== undefined", timeout=60000)
        r.page.wait_for_timeout(2500)
        r.check("Arena lobby is the first screen", r.page.evaluate("getComputedStyle(document.querySelector('.ar-lobby')).display") == "block" and r.svc("flow", "return s.state") == "lobby")
        g = r.geom(".ar-lobby button, .ar-lobby .ar-pill, .ar-lobby .ar-badge")
        r.check("lobby: no horizontal overflow", not g["hscroll"])
        r.check("lobby: controls inside the viewport", not g["outside"], g["outside"])
        r.check("lobby: no overlapping controls", not g["overlaps"], g["overlaps"])
        r.check("lobby: touch targets >= 30x28", not g["small"], g["small"])
        r.shot("1-lobby")
        for label, cls in (("HEROES", ".ar-tile"), ("MAPS", ".ar-map"), ("BUNDLES", ".ar-bundle"), ("HUD", ".ar-hud-prev")):
            r.tap(label, ".ar-left")
            ok = r.page.locator(cls).count() > 0
            pg = r.geom(".ar-panel.show, .ar-panel.show .ar-x")
            r.check(f"{label} panel opens and fits", ok and not pg["outside"] and not pg["hscroll"], pg["outside"])
            r.shot(f"2-{label.lower()}")
            if label == "HUD":
                # visual resize: the preview fire button must really change size with the slider
                def fire_w(v):
                    r.page.evaluate(f"(()=>{{const i=document.querySelectorAll('.ar-sliders input')[1];i.value='{v}';i.dispatchEvent(new Event('input'));}})()")
                    return r.page.evaluate("document.querySelector('.ar-hud-prev .f').getBoundingClientRect().width")
                small, big = fire_w(30), fire_w(80)
                r.check("HUD editor: fire button preview resizes (30% vs 80%)", big > small * 2.0, f"{small:.0f}px -> {big:.0f}px")
                r.page.evaluate("(()=>{const i=document.querySelectorAll('.ar-sliders input')[0];i.value='40';i.dispatchEvent(new Event('input'));})()")
                op = r.page.evaluate("getComputedStyle(document.querySelector('.ar-hud-prev .f')).opacity")
                r.check("HUD editor: fire button opacity changes", abs(float(op) - 0.4) < 0.02, op)
                r.page.evaluate("(()=>{const i=document.querySelectorAll('.ar-sliders input')[1];i.value='60';i.dispatchEvent(new Event('input'));})()")
            r.page.evaluate("document.querySelector('.ar-panel.show .ar-x')?.click()")
            r.page.wait_for_timeout(300)
        saved = r.page.evaluate("JSON.parse(localStorage.getItem('emberwake.arena.v1')||'{}').hud?.[0]")
        r.check("HUD layout persisted to localStorage", bool(saved) and saved.get("fireSize") == 60 and saved.get("fireOpacity") == 40, saved)

        r.tap("START", ".ar-bottom")
        r.page.wait_for_function(f"(()=>{{const sv={SV};const m=sv('match');return m&&m.phase==='preparation'}})()", timeout=90000)
        r.check("START launches a real match", True)
        r.svc("match", "return s.skipPreparation()")
        r.page.mouse.click(w // 2, h // 2)
        r.page.wait_for_timeout(3000)
        r.check("match is active", r.svc("match", "return s.phase") == "active")
        r.check("arena HUD visible", r.page.evaluate("getComputedStyle(document.querySelector('.ar-hud')).display") == "block")
        # real touch fire button vs the saved preset (size 60% => scale 1.333, opacity 0.4)
        meas = r.page.evaluate("""() => { const b = document.querySelector('.ew-tbtn--hit'); const r = b.getBoundingClientRect(); const short = innerHeight <= 460; const m = Math.min(innerWidth, innerHeight); const base = short ? Math.min(96, Math.max(70, 0.26 * m)) : Math.min(118, Math.max(78, 0.24 * m)); return {w: r.width, expected: base * 60 / 45, op: getComputedStyle(b).opacity}; }""")
        r.check("touch fire button visibly follows the saved size preset", abs(meas["w"] - meas["expected"]) < 3, meas)
        r.check("touch fire button follows the saved opacity preset", abs(float(meas["op"]) - 0.4) < 0.03, meas["op"])
        g = r.geom(".ew-touch .ew-action-pad .ew-tbtn, .ew-touch .ew-tbtn--menu, .ew-touch .ew-tbtn--pause")
        r.check("touch cluster: inside the viewport", not g["outside"], g["outside"])
        r.check("touch cluster: no overlapping controls", not g["overlaps"], g["overlaps"])
        r.shot("3-match")
        # stone transformation and revival through the real UI
        r.svc("GameplayApi", "return 0") if False else None
        r.page.evaluate("[...window.__emberwake.services.services.values()].find(v=>v&&v.vitals&&v.inventory).vitals.damage(9999,'smoke')")
        r.page.wait_for_timeout(2500)
        panel = r.page.evaluate("[getComputedStyle(document.querySelector('.ar-revive')).display, document.querySelector('.ar-revive .msg').textContent]")
        r.check("lethal hit turns the player to stone (not eliminated)", panel[0] == "flex" and "STONE" in panel[1] and r.svc("flow", "return s.state") == "matchActive", panel)
        g = r.geom(".ar-revive button, .ew-tbtn--hit")
        r.check("revive buttons reachable and not covered", not g["outside"], g["outside"])
        r.shot("4-stone")
        r.page.evaluate("document.querySelector('.ar-revive button').click()")
        r.page.wait_for_function("getComputedStyle(document.querySelector('.ar-revive')).display==='none'", timeout=60000)
        hp = r.page.evaluate("Math.round([...window.__emberwake.services.services.values()].find(v=>v&&v.vitals&&v.inventory).vitals.state.health)")
        r.check("Thaw Tonic restores a human with ~40 HP", 35 <= hp <= 45, hp)
        r.shot("5-human")
    except Exception as e:
        r.check("flow completed without crashing", False, f"{type(e).__name__}: {str(e)[:200]}")
    finally:
        r.close()
    return {"flow": f"arena {w}x{h}", "checks": r.checks, "browser_errors": r.errors[:10]}


def survival_flow(browser, w, h) -> dict:
    r = Run(browser, w, h, f"survival-{w}x{h}")
    try:
        r.page.goto(f"{BASE}?debug=1&quality=low", wait_until="domcontentloaded", timeout=45000)
        r.page.wait_for_function("window.__emberwake !== undefined", timeout=60000)
        r.page.wait_for_timeout(2500)
        r.tap("SURVIVAL MODE", ".ar-lobby")
        r.check("SURVIVAL MODE opens the original menu", r.svc("flow", "return s.state") == "mainMenu")
        g = r.geom(".ew-screen button")
        r.check("survival menu: buttons reachable (no horizontal overflow)", not g["hscroll"], g)
        t = r.page.evaluate("(()=>{const h=document.querySelector('.ew-menu-title');if(!h)return null;const q=h.getBoundingClientRect();return {l:q.left,r:q.right,t:q.top,w:innerWidth}})()")
        r.check("survival menu: title not clipped (top and sides)", bool(t) and t["t"] >= -1 and t["l"] >= -1 and t["r"] <= t["w"] + 1, t)
        r.shot("1-menu")
        r.tap("NEW JOURNEY", ".ew-screen")
        r.page.wait_for_function(f"(()=>{{const sv={SV};const g=sv('game');return g&&g.phase==='playing'}})()", timeout=90000)
        r.check("a Survival journey starts", True)
        r.page.evaluate("document.querySelector('.ew-cinema-skip')?.click()")
        r.page.mouse.click(w // 2, h // 2)
        r.page.wait_for_function("document.querySelector('.ew-touch')?.style.display === 'block'", timeout=30000)
        r.check("touch controls present in Survival", True)
        r.check("Arena HUD hidden in Survival", r.page.evaluate("getComputedStyle(document.querySelector('.ar-hud')).display") == "none")
        g = r.geom(".ew-touch .ew-action-pad .ew-tbtn, .ew-touch .ew-tbtn--menu, .ew-touch .ew-tbtn--pause")
        r.check("survival touch cluster: inside viewport", not g["outside"], g["outside"])
        r.check("survival touch cluster: no overlaps", not g["overlaps"], g["overlaps"])
        probe = r.page.evaluate("""() => { const root=document.querySelector('.ew-touch'); const input=[...window.__emberwake.services.services.entries()].find(([t])=>t.name==='input')[1];
          const btn=(n)=>root.querySelector('.ew-tbtn--'+n); const ev=(t,id)=>new PointerEvent(t,{bubbles:true,cancelable:true,pointerId:id,pointerType:'touch',isPrimary:true,button:0,buttons:t==='pointerup'?0:1,clientX:20,clientY:20});
          const out={}; btn('crouch').dispatchEvent(ev('pointerdown',702)); out.crouch=input.isDown('crouch'); btn('crouch').dispatchEvent(ev('pointerup',702)); out.released=!input.isDown('crouch');
          btn('hit').dispatchEvent(ev('pointerdown',703)); out.attack=input.wasPressed('attack'); input.endFrame(); btn('hit').dispatchEvent(ev('pointerup',703));
          const z=root.querySelector('.ew-touch-zone--left'); z.dispatchEvent(new PointerEvent('pointerdown',{bubbles:true,cancelable:true,pointerId:799,pointerType:'touch',clientX:120,clientY:280,button:0,buttons:1}));
          z.dispatchEvent(new PointerEvent('pointermove',{bubbles:true,cancelable:true,pointerId:799,pointerType:'touch',clientX:120,clientY:220,button:0,buttons:1})); out.moveY=input.move.y;
          z.dispatchEvent(new PointerEvent('pointerup',{bubbles:true,cancelable:true,pointerId:799,pointerType:'touch',clientX:120,clientY:220,button:0,buttons:0})); return out; }""")
        r.check("touch crouch / attack / joystick reach InputState", probe["crouch"] and probe["released"] and probe["attack"] and probe["moveY"] > 0.2, probe)
        r.shot("2-gameplay")
    except Exception as e:
        r.check("flow completed without crashing", False, f"{type(e).__name__}: {str(e)[:200]}")
    finally:
        r.close()
    return {"flow": f"survival {w}x{h}", "checks": r.checks, "browser_errors": r.errors[:10]}


def main() -> int:
    results = []
    with sync_playwright() as p:
        browser = p.chromium.launch(headless=True, args=ARGS)
        print("browser", browser.version, flush=True)
        for (w, h) in VIEWPORTS:
            for flow in (arena_flow, survival_flow):
                results.append(flow(browser, w, h))
        browser.close()
    with open("mobile-smoke-report.json", "w") as f:
        json.dump(results, f, indent=2)
    total = sum(len(x["checks"]) for x in results)
    failed = [(x["flow"], c["check"]) for x in results for c in x["checks"] if not c["pass"]]
    print(f"{total - len(failed)}/{total} checks passed")
    for fl, c in failed:
        print("FAILED:", fl, "-", c)
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main())
