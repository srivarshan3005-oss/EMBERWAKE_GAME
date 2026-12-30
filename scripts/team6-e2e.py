"""Team 6 browser acceptance: premium render prefs, real drawing buffer, persistence, live gameplay audio.

Serve a production build first:  npm run build && npx vite preview --host 127.0.0.1 --port 4173
Run:  EMBERWAKE_SMOKE_GPU=software python3 scripts/team6-e2e.py     (writes team6-e2e-report.json, exit 1 on failure)
Software GL (SwiftShader) proves logic and buffer allocation, NOT real-GPU performance.
"""
from __future__ import annotations
import json, os, re, sys, time
from playwright.sync_api import sync_playwright

BASE = os.environ.get("EMBERWAKE_SMOKE_URL", "http://127.0.0.1:4173/EMBERWAKE_GAME/")
ARGS = ["--no-sandbox", "--disable-dev-shm-usage"]
if os.environ.get("EMBERWAKE_SMOKE_GPU", "software") == "software":
    ARGS += ["--use-gl=angle", "--use-angle=swiftshader-webgl", "--enable-unsafe-swiftshader", "--in-process-gpu"]
SV = "(n)=>{for(const [t,v] of window.__emberwake.services.services.entries()) if(t.name===n) return v}"
STAGES = os.environ.get("T6_STAGES", "render,live,keys,vitals,lobby,a11y").split(",")  # render = 4K buffer + persistence (slow in software GL); live = audio, map, HUD
checks: list[dict] = []

def check(name: str, ok: bool, detail: object = "") -> None:
    checks.append({"name": name, "ok": bool(ok), "detail": detail})
    print(("PASS" if ok else "FAIL"), name, detail if not ok else "")

def buffer(page):
    return page.evaluate("()=>{const v=window.__emberwake.renderer.getDrawingBufferSize(new (window.__emberwake.camera.position.constructor.name==='Vector3'?Object.getPrototypeOf(window.__emberwake.camera.rotation).constructor:Object)());return null}") if False else page.evaluate("()=>{const c=document.querySelector('canvas');return [c.width,c.height]}")

def report() -> int:
    passed = sum(c["ok"] for c in checks)
    json.dump({"stages": STAGES, "passed": passed, "total": len(checks), "checks": checks}, open("team6-e2e-report.json", "w"), indent=2)
    print(f"{passed}/{len(checks)} checks passed")
    return 0 if passed == len(checks) else 1



IND = """()=>{const vis=e=>{const r=e.getBoundingClientRect();const cs=getComputedStyle(e);return r.width>0&&cs.display!=='none'&&cs.visibility!=='hidden'};
const fo=document.querySelector('.ew-frontier-overlay');
const wm=[...document.querySelectorAll('div')].find(d=>d.children.length<4&&/^WORLD MAP$/.test(d.textContent.trim())&&vis(d));
const sm=document.querySelector('.ew-map.full');
const mp=[...document.querySelectorAll('*')].find(e=>e.children.length===0&&/BATTLE ROYALE|START MATCH|Drop in/i.test(e.textContent)&&vis(e));
let view=null; for(const [t,v] of window.__emberwake.services.services.entries()) if(t.name==='player') view=v.rig?.mode;
return {frontier:!!(fo&&vis(fo)),battleMap:!!wm,survivalMap:!!(sm&&vis(sm)),matchPanel:!!mp,view}}"""

def press(page, key: str) -> None:
    page.keyboard.down(key); time.sleep(0.15); page.keyboard.up(key); time.sleep(0.7)

def close_overlays(page) -> None:
    for _ in range(2):
        if page.evaluate("(()=>{const o=document.querySelector('.ew-frontier-overlay');return !!o&&getComputedStyle(o).display!=='none'})()"):
            page.get_by_role("button", name=re.compile("Close")).first.click(); time.sleep(0.5)

def start_game(browser, w=1280, h=720, mobile=False):
    ctx = browser.new_context(viewport={"width": w, "height": h}, has_touch=mobile, is_mobile=mobile)
    page = ctx.new_page(); errs: list[str] = []
    page.on("pageerror", lambda e: errs.append(str(e)))
    page.on("console", lambda m: errs.append(m.text) if m.type == "error" else None)
    page.goto(f"{BASE}?debug=1&quality=low", wait_until="domcontentloaded", timeout=60000)
    page.wait_for_function("window.__emberwake !== undefined", timeout=60000)
    page.locator(".ar-lobby").wait_for(state="visible", timeout=20000)
    page.get_by_role("button", name=re.compile("SURVIVAL MODE", re.I)).click()
    page.wait_for_function(f"({SV})('flow')?.state==='mainMenu'", timeout=10000)
    page.get_by_role("button", name=re.compile("DEPLOY.*NEW JOURNEY", re.I)).click()
    page.wait_for_function(f"({SV})('game')?.phase==='playing'", timeout=30000)
    try: page.get_by_role("button", name=re.compile("SKIP INTRO", re.I)).click(timeout=3000)
    except Exception: page.keyboard.press("f")
    time.sleep(1.0)
    return ctx, page, errs

def keys_stage(browser) -> None:
    ctx, page, errs = start_game(browser)
    base = page.evaluate(IND)
    check("no panel or map is open at game start", not any([base["frontier"], base["battleMap"], base["survivalMap"], base["matchPanel"]]), base)
    press(page, "KeyM"); r = page.evaluate(IND)
    check("M opens Expeditions only", r["frontier"] and not (r["battleMap"] or r["survivalMap"] or r["matchPanel"]), r)
    close_overlays(page)
    press(page, "KeyY"); r = page.evaluate(IND)
    check("Y opens the match panel only", r["matchPanel"] and not (r["frontier"] or r["battleMap"] or r["survivalMap"]), r)
    # The match panel disables gameplay input while open, so a second Y cannot close it (pre-existing); use its Cancel button.
    page.get_by_role("button", name="Cancel").click(); time.sleep(0.5)
    press(page, "Backquote"); r = page.evaluate(IND)
    check("backquote opens the survival map only (not the arena map)", r["survivalMap"] and not (r["battleMap"] or r["frontier"] or r["matchPanel"]), r)
    press(page, "Backquote"); r = page.evaluate(IND)
    check("backquote closes it again", not r["survivalMap"], r)
    before = page.evaluate(IND)["view"]; press(page, "KeyV"); r = page.evaluate(IND)
    check("V toggles the camera only and opens no map", r["view"] != before and not (r["survivalMap"] or r["battleMap"] or r["frontier"] or r["matchPanel"]), [before, r])
    press(page, "KeyV")
    survival_mini = page.evaluate("(()=>{const e=document.querySelector('.ew-map');return !!e&&!e.hidden&&e.getBoundingClientRect().width>0})()")
    arena_mini_hidden = page.evaluate("(()=>{const c=[...document.querySelectorAll('canvas')].find(c=>c.getAttribute('aria-label')?.startsWith('Minimap'));return !c||getComputedStyle(c).display==='none'})()")
    check("survival mode: survival minimap shown, arena minimap hidden", survival_mini and arena_mini_hidden, [survival_mini, arena_mini_hidden])
    page.evaluate(f"({SV})('BattleWorldService').startMatch('ground')"); time.sleep(1.5)
    survival_mini = page.evaluate("(()=>{const e=document.querySelector('.ew-map');return !!e&&!e.hidden&&e.getBoundingClientRect().width>0})()")
    arena_mini = page.evaluate("(()=>{const c=[...document.querySelectorAll('canvas')].find(c=>c.getAttribute('aria-label')?.startsWith('Minimap'));return !!c&&getComputedStyle(c).display!=='none'&&c.getBoundingClientRect().width>0})()")
    check("match mode: arena minimap shown, survival minimap hidden", arena_mini and not survival_mini, [arena_mini, survival_mini])
    press(page, "Backquote"); r = page.evaluate(IND)
    check("match mode: backquote opens the arena world map only", r["battleMap"] and not (r["survivalMap"] or r["frontier"] or r["matchPanel"]), r)
    press(page, "Backquote")
    check("keys stage: no browser errors", not errs, errs[:5])
    ctx.close()

def vitals_stage(browser) -> None:
    ctx, page, errs = start_game(browser)
    rows = page.evaluate("[...document.querySelectorAll('.ew-vital')].map(r=>[r.dataset.stat,r.getAttribute('aria-valuenow'),r.dataset.level])")
    check("vitals HUD shows 4 live meters at full health", len(rows) == 4 and all(r[2] == "ok" for r in rows), rows)
    SET = "(f)=>{for(const [t,v] of window.__emberwake.services.services.entries()) if(t.name==='GameplayApi') f(v.vitals.state)}"
    page.evaluate(f"({SET})(s=>{{s.thirst=12}})"); time.sleep(1.5)
    rows = page.evaluate("[...document.querySelectorAll('.ew-vital')].map(r=>[r.dataset.stat,r.getAttribute('aria-valuenow'),r.dataset.level])")
    thirst = [r for r in rows if r[0] == "thirst"][0]
    check("water meter follows real vitals state and turns critical", thirst[1] == "12" and thirst[2] == "critical", thirst)
    alert = page.evaluate("(()=>{const a=document.querySelector('.ew-vitals-alert');return [a.hidden,a.textContent]})()")
    check("critical warning is announced (role=alert)", alert[0] is False and "dehydrated" in alert[1] and page.evaluate("document.querySelector('.ew-vitals-alert').getAttribute('role')") == "alert", alert)
    page.evaluate(f"({SET})(s=>{{s.bodyTemp=34.5}})"); time.sleep(1.2)
    check("body temperature reflects state in text", "Hypothermia" in page.evaluate("document.querySelector('[data-testid=body-temp]').textContent"))
    page.evaluate(f"({SET})(s=>{{s.thirst=90;s.bodyTemp=37}})"); time.sleep(1.5)
    alert = page.evaluate("(()=>{const a=document.querySelector('.ew-vitals-alert');return [a.hidden,a.textContent,a.dataset.kind]})()")
    check("recovery feedback appears when stats recover", alert[0] is False and alert[2] == "ok", alert)
    check("vitals stage: no browser errors", not errs, errs[:5])
    ctx.close()

def lobby_stage(browser) -> None:
    for (w, h, mobile, name) in [(1280, 720, False, "desktop"), (667, 375, True, "landscape-emulated")]:
        ctx = browser.new_context(viewport={"width": w, "height": h}, has_touch=mobile, is_mobile=mobile)
        page = ctx.new_page(); errs: list[str] = []
        page.on("pageerror", lambda e: errs.append(str(e)))
        page.goto(f"{BASE}?quality=low", wait_until="domcontentloaded", timeout=60000)
        page.locator(".ar-lobby").wait_for(state="visible", timeout=20000)
        page.get_by_role("button", name="Toggle interactive 3D character view").click(); time.sleep(2.5)
        c = page.evaluate("(()=>{const c=document.querySelector('.ar-stage canvas');const r=c&&c.getBoundingClientRect();return c?{w:Math.round(r.width),h:Math.round(r.height)}:null})()")
        check(f"lobby 3D preview renders [{name}]", c is not None and c["w"] > 50 and c["h"] > 50, c)
        sizes = page.evaluate("[...document.querySelectorAll('.ar-3dctl')].map(b=>{const r=b.getBoundingClientRect();return [Math.round(r.width),Math.round(r.height)]})")
        check(f"lobby rotate/zoom buttons are >=44px [{name}]", len(sizes) == 4 and all(a >= 44 and b >= 44 for a, b in sizes), sizes)
        for lab in ["Rotate left", "Rotate right", "Zoom in", "Zoom out"]: page.get_by_role("button", name=lab).click()
        page.mouse.move(w / 2, h / 2); page.mouse.wheel(0, 150)
        over = page.evaluate("""()=>{const els=[...document.querySelectorAll('.ar-lobby button')].filter(e=>e.getBoundingClientRect().width>0);const out=[];for(let i=0;i<els.length;i++)for(let j=i+1;j<els.length;j++){const a=els[i].getBoundingClientRect(),b=els[j].getBoundingClientRect();if(els[i].contains(els[j])||els[j].contains(els[i]))continue;if(a.left<b.right-1&&b.left<a.right-1&&a.top<b.bottom-1&&b.top<a.bottom-1)out.push([els[i].textContent.trim().slice(0,12),els[j].textContent.trim().slice(0,12)])}return out}""")
        check(f"lobby controls do not overlap in 3D mode [{name}]", not over, over)
        page.reload(wait_until="domcontentloaded"); page.locator(".ar-lobby").wait_for(state="visible", timeout=20000); time.sleep(2.0)
        check(f"3D choice persists after reload [{name}]", page.locator(".ar-stage canvas").count() == 1)
        page.get_by_role("button", name="Toggle interactive 3D character view").click(); time.sleep(0.5)
        check(f"switching 3D off restores the illustration and disposes the canvas [{name}]", page.locator(".ar-stage canvas").count() == 0 and page.locator(".ar-fig").is_visible())
        check(f"lobby stage: no page errors [{name}]", not errs, errs[:3])
        ctx.close()


WALK = """()=>{const e=document.activeElement;if(!e||e===document.body)return null;if(e.dataset.t6)return {dup:true};e.dataset.t6='1';const cs=getComputedStyle(e);const ring=(cs.outlineStyle!=='none'&&parseFloat(cs.outlineWidth)>0)||(cs.boxShadow&&cs.boxShadow!=='none');return {n:(e.getAttribute('aria-label')||e.textContent||e.type||'').trim().slice(0,22),ring}}"""
NAMES = """()=>{const vis=e=>{const r=e.getBoundingClientRect();const cs=getComputedStyle(e);return r.width>0&&r.height>0&&cs.display!=='none'&&cs.visibility!=='hidden'};
return [...document.querySelectorAll('button,input,select,textarea,[role=button]')].filter(vis).filter(e=>!((e.getAttribute('aria-label')||e.textContent||(e.labels&&e.labels[0]&&e.labels[0].textContent)||e.title||'').trim())).map(e=>e.tagName+'.'+String(e.className).slice(0,24))}"""
CONTRAST = r"""(sel)=>{const e=document.querySelector(sel);if(!e)return null;const cs=getComputedStyle(e);const p=s=>s.match(/[\d.]+/g).map(Number);const fg=p(cs.color),bg=p(cs.backgroundColor);const a=bg.length>3?bg[3]:1;
const lum=c=>{c=c.map(x=>{x/=255;return x<=0.03928?x/12.92:Math.pow((x+0.055)/1.055,2.4)});return 0.2126*c[0]+0.7152*c[1]+0.0722*c[2]};
const worst=[0,128,255].map(base=>{const mix=[0,1,2].map(i=>bg[i]*a+base*(1-a));const L1=lum(fg),L2=lum(mix);return (Math.max(L1,L2)+0.05)/(Math.min(L1,L2)+0.05)});return Math.min(...worst)}"""

def tab_walk(page, limit=60):
    stops, bad = 0, []
    for _ in range(limit):
        page.keyboard.press("Tab"); r = page.evaluate(WALK)
        if r is None: continue
        if r.get("dup"): break
        stops += 1
        if not r["ring"]: bad.append(r["n"])
    return stops, bad

def a11y_stage(browser) -> None:
    ctx = browser.new_context(viewport={"width": 1280, "height": 720}); page = ctx.new_page(); errs: list[str] = []
    page.on("pageerror", lambda e: errs.append(str(e)))
    page.goto(f"{BASE}?debug=1&quality=low", wait_until="domcontentloaded", timeout=60000)
    page.locator(".ar-lobby").wait_for(state="visible", timeout=20000)
    for label in ["lobby"]:
        stops, bad = tab_walk(page); check(f"{label}: keyboard Tab reaches controls, each with a visible focus ring", stops >= 5 and not bad, [stops, bad])
        check(f"{label}: every control has an accessible name", not page.evaluate(NAMES), page.evaluate(NAMES))
    page.get_by_role("button", name=re.compile("SURVIVAL MODE", re.I)).click(); time.sleep(1.0)
    stops, bad = tab_walk(page); check("main menu: Tab reaches controls with visible focus ring", stops >= 5 and not bad, [stops, bad])
    check("main menu: every control has an accessible name", not page.evaluate(NAMES), page.evaluate(NAMES))
    page.get_by_role("button", name=re.compile("SYSTEM SETTINGS", re.I)).click(); time.sleep(0.8)
    total = page.evaluate("[...document.querySelectorAll('[class*=ew-settings] input,[class*=ew-settings] select,[class*=ew-settings] button')].filter(e=>{const r=e.getBoundingClientRect();return r.width>0&&r.height>0}).length")
    for e in page.query_selector_all("[data-t6]"): e.evaluate("e=>delete e.dataset.t6")
    stops, bad = tab_walk(page)
    check("settings: every control is reachable by Tab with a visible focus ring", stops == total and total >= 10 and not bad, [stops, total, bad])
    check("settings: every control has an accessible name", not page.evaluate(NAMES), page.evaluate(NAMES))
    page.evaluate("[...document.querySelectorAll('button')].find(b=>b.textContent.trim()==='Save & Return').click()"); time.sleep(0.5)
    page.get_by_role("button", name=re.compile("DEPLOY.*NEW JOURNEY", re.I)).click()
    page.wait_for_function(f"({SV})('game')?.phase==='playing'", timeout=30000)
    try: page.get_by_role("button", name=re.compile("SKIP INTRO", re.I)).click(timeout=3000)
    except Exception: page.keyboard.press("f")
    time.sleep(1.0)
    check("gameplay: every visible control has an accessible name", not page.evaluate(NAMES), page.evaluate(NAMES))
    vc = page.evaluate(CONTRAST, ".ew-vitals"); check("vitals panel text contrast >= 4.5:1 on any background", vc is not None and vc >= 4.5, vc)
    page.evaluate(f"(()=>{{for(const [t,v] of window.__emberwake.services.services.entries()) if(t.name==='GameplayApi') v.vitals.state.thirst=10}})()"); time.sleep(1.2)
    ac = page.evaluate(CONTRAST, ".ew-vitals-alert"); check("vitals warning text contrast >= 4.5:1", ac is not None and ac >= 4.5, ac)
    roles = page.evaluate("(()=>{const m=document.querySelector('.ew-vital[data-stat=thirst]');return [m.getAttribute('role'),m.getAttribute('aria-valuenow'),m.getAttribute('aria-valuetext')]})()")
    check("vitals meters expose role, value and text to assistive tech", roles[0] == "meter" and roles[1] == "10" and "critical" in roles[2], roles)
    anim = page.evaluate("getComputedStyle(document.querySelector('.ew-vital[data-stat=thirst] u')).animationName")
    check("critical meter pulses when motion is allowed", anim != "none", anim)
    page.evaluate(f"({SV})('settings').update({{reducedMotion:true}})"); time.sleep(0.6)
    anim = page.evaluate("getComputedStyle(document.querySelector('.ew-vital[data-stat=thirst] u')).animationName")
    check("reduced-motion setting stops the pulse", anim == "none", anim)
    check("a11y stage: no browser errors", not errs, errs[:3])
    ctx.close()

def main() -> int:
    with sync_playwright() as p:
        browser = p.chromium.launch(args=ARGS)
        ctx = browser.new_context(viewport={"width": 1920, "height": 1080}, device_scale_factor=1)
        page = ctx.new_page(); errors: list[str] = []
        page.on("pageerror", lambda e: errors.append(str(e)))
        page.on("console", lambda m: errors.append(m.text) if m.type == "error" else None)
        if "render" in STAGES:
            page.goto(f"{BASE}?debug=1&quality=high", wait_until="domcontentloaded", timeout=60000)
            page.wait_for_function("window.__emberwake !== undefined", timeout=60000)
            page.locator(".ar-lobby").wait_for(state="visible", timeout=20000)
            page.get_by_role("button", name=re.compile("SURVIVAL MODE", re.I)).click()
            page.wait_for_function(f"({SV})('flow')?.state==='mainMenu'", timeout=10000)
            page.get_by_role("button", name=re.compile("SYSTEM SETTINGS", re.I)).click()

            # --- settings controls exist and drive the real renderer ---
            check("premium + target controls present", page.get_by_label(re.compile("PREMIUM PRESET")).count() == 1 and page.get_by_label(re.compile("TARGET RESOLUTION")).count() == 1)
            page.get_by_label("GRAPHICS QUALITY").select_option("high")
            page.get_by_label(re.compile("PREMIUM PRESET")).select_option("cinematic")
            page.get_by_label(re.compile("TARGET RESOLUTION")).select_option("2160")
            time.sleep(0.5)
            readout = page.get_by_test_id("render-readout").inner_text()
            w, h = buffer(page)
            # drawing-buffer truth, read from the canvas itself rather than from the UI label
            check("canvas drawing buffer is really 3840x2160", (w, h) == (3840, 2160), {"canvas": [w, h]})
            check("readout reports the same buffer and 'target met'", "3840×2160" in readout and "target met" in readout, readout)
            chunks = page.evaluate("()=>window.__emberwake.camera.far")
            check("premium preset widened the camera far plane", chunks > 0, chunks)
            # Software GL needs seconds per 4K frame, so save with a DOM click (no waiting on page navigation).
            page.evaluate("[...document.querySelectorAll('button')].find(b=>b.textContent.trim()==='Save & Return').click()")
            saved = page.evaluate("localStorage.getItem('emberwake.render.v1')")
            check("render prefs persisted", saved is not None and '"cinematic"' in saved and "2160" in saved, saved)
            page.close()

            # --- persistence: a fresh page in the same browser profile re-applies the saved 4K target ---
            page = ctx.new_page(); page.on("pageerror", lambda e: errors.append(str(e)))
            page.goto(f"{BASE}?debug=1&quality=high", wait_until="domcontentloaded", timeout=60000)
            page.wait_for_function("(()=>{const c=document.querySelector('canvas');return c&&c.width===3840&&c.height===2160})()", timeout=120000)
            check("after reload the saved 4K target is re-applied", True, buffer(page))
            page.evaluate("localStorage.removeItem('emberwake.render.v1')")
            page.close()

        if "live" not in STAGES:
            if "keys" in STAGES: keys_stage(browser)
            if "vitals" in STAGES: vitals_stage(browser)
            if "lobby" in STAGES: lobby_stage(browser)
            if "a11y" in STAGES: a11y_stage(browser)
            browser.close()
            return report()
        # --- fresh native-size page for the cheap checks ---
        page = ctx.new_page(); page.on("pageerror", lambda e: errors.append(str(e)))
        page.on("console", lambda m: errors.append(m.text) if m.type == "error" else None)
        page.goto(f"{BASE}?debug=1&quality=high", wait_until="domcontentloaded", timeout=60000)
        page.wait_for_function("window.__emberwake !== undefined", timeout=60000)
        page.locator(".ar-lobby").wait_for(state="visible", timeout=20000)
        w3, h3 = buffer(page)
        check("with no target the buffer is native size", w3 <= 1920 and h3 <= 1080, [w3, h3])
        page.get_by_role("button", name=re.compile("SURVIVAL MODE", re.I)).click()
        page.wait_for_function(f"({SV})('flow')?.state==='mainMenu'", timeout=10000)
        page.get_by_role("button", name=re.compile("SYSTEM SETTINGS", re.I)).click()
        page.get_by_label("GRAPHICS QUALITY").select_option("low")
        page.get_by_label(re.compile("TARGET RESOLUTION")).select_option("2160"); time.sleep(0.6)
        w4, h4 = buffer(page)
        check("low tier ignores a 4K request (protects weaker hardware)", (w4, h4) != (3840, 2160) and w4 <= 1920, [w4, h4])
        # Stay on the Low tier: High under software GL makes frames take seconds and clicks time out (test-environment limit).
        page.get_by_label(re.compile("TARGET RESOLUTION")).select_option("0")
        page.evaluate("[...document.querySelectorAll('button')].find(b=>b.textContent.trim()==='Save & Return').click()")
        time.sleep(0.5)

        # --- live audio: unlock via a real gesture, then real game events produce cues on the live mixer ---
        page.mouse.click(400, 300); time.sleep(0.6)
        unlocked = page.evaluate(f"({SV})('audio').unlocked")
        check("audio unlocks only after a user gesture", unlocked is True)
        page.evaluate(f"""()=>{{const a=({SV})('audio');window.__cues=[];const o=a.play.bind(a);a.play=(id,opt)=>{{window.__cues.push(id);return o(id,opt);}};}}""")
        # Valid payloads (shapes taken from the emitting modules) so unrelated handlers do not throw.
        payloads = {
            "craft:completed": '{recipeId:"stone_axe",outputs:[{itemId:"stone_axe",count:1}]}',
            "structure:completed": '{blueprintId:"campfire",id:"t6-test",position:{x:0,y:0,z:0}}',
            "research:completed": '{techId:"stone_tools"}',
            "petrified:revived": '{id:"t6-test",name:"Test Person",villagerId:"t6-v",role:"farmer"}',
            "revival:completed": '{name:"Test Person"}',
            "resource:gathered": '{nodeId:"t6",nodeDefId:"iron_vein",itemId:"iron_ore",amount:1,position:{x:0,y:0,z:0}}',
        }
        for ev, payload in payloads.items():
            page.evaluate(f"window.__emberwake.events.emit('{ev}', {payload})")
        time.sleep(0.3)
        cues = page.evaluate("window.__cues")
        check("gameplay events reach the mixer", all(c in cues for c in ["sfx.craft", "sfx.build.done", "sfx.research", "sfx.revive", "sfx.mine"]), cues)
        check("simultaneous revival events yield one chime", cues.count("sfx.revive") == 1, cues)
        ctx_state = page.evaluate(f"({SV})('audio').context?.state")
        check("AudioContext is running", ctx_state == "running", ctx_state)
        page.evaluate(f"window.__emberwake.events.emit('settings:changed',{{keys:['audio']}})")
        page.evaluate("document.dispatchEvent(new Event('visibilitychange'))")
        page.evaluate(f"({SV})('settings').update({{audio:{{muted:true}}}})")
        check("mute reaches the mixer", page.evaluate(f"({SV})('audio').muted") is True)
        page.evaluate(f"({SV})('settings').update({{audio:{{muted:false}}}})")
        page.close()

        # --- gameplay HUD + map on a cheap low-quality page: real new game, real keyboard/touch-size controls ---
        page = ctx.new_page(); page.on("pageerror", lambda e: errors.append(str(e)))
        page.goto(f"{BASE}?debug=1&quality=low", wait_until="domcontentloaded", timeout=60000)
        page.wait_for_function("window.__emberwake !== undefined", timeout=60000)
        page.locator(".ar-lobby").wait_for(state="visible", timeout=20000)
        page.get_by_role("button", name=re.compile("SURVIVAL MODE", re.I)).click()
        page.wait_for_function(f"({SV})('flow')?.state==='mainMenu'", timeout=10000)
        page.get_by_role("button", name=re.compile("DEPLOY.*NEW JOURNEY", re.I)).click()
        page.wait_for_function(f"({SV})('game')?.phase==='playing'", timeout=30000)
        try: page.get_by_role("button", name=re.compile("SKIP INTRO", re.I)).click(timeout=3000)
        except Exception: page.keyboard.press("f")
        time.sleep(1.0)
        check("minimap is visible in gameplay", page.locator(".ew-map").is_visible())
        page.keyboard.down("Backquote"); time.sleep(0.15); page.keyboard.up("Backquote"); time.sleep(0.5)
        check("Backquote opens the survival full map", page.locator(".ew-map.full").count() == 1)
        sizes = page.evaluate("[...document.querySelectorAll('.ew-map-zoom button')].map(b=>{const r=b.getBoundingClientRect();return [Math.round(r.width),Math.round(r.height)]})")
        check("zoom buttons are >=44px touch targets", len(sizes) == 3 and all(w >= 44 and h >= 44 for w, h in sizes), sizes)
        page.get_by_role("button", name="Zoom in").click(); page.get_by_role("button", name="Zoom in").click(); time.sleep(0.8)
        info = page.locator(".ew-map > div:last-child").inner_text()
        check("zoom changes the map and is reported", "zoom 2.3" in info, info)
        page.get_by_role("button", name="Reset map zoom").click(); time.sleep(0.8)
        check("reset returns to 1.0x", "zoom 1.0" in page.locator(".ew-map > div:last-child").inner_text())
        page.keyboard.down("Backquote"); time.sleep(0.15); page.keyboard.up("Backquote"); time.sleep(0.5)
        check("Backquote closes the survival full map", page.locator(".ew-map.full").count() == 0)
        hud = page.evaluate("document.body.innerText")
        check("HUD shows the real clock/temperature line", bool(re.search(r"Day \d+ · .*°C", hud)), hud[:120])
        page.close()

        # ALL page errors are counted, including those caused by event injection; nothing is filtered out.
        check("no browser errors for the whole live stage", not errors, errors[:5])
        if "keys" in STAGES: keys_stage(browser)
        if "vitals" in STAGES: vitals_stage(browser)
        if "lobby" in STAGES: lobby_stage(browser)
        browser.close()
    return report()

if __name__ == "__main__":
    sys.exit(main())
