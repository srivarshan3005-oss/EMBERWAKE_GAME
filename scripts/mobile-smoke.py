"""Touch-only browser acceptance check for EMBERWAKE.

Build and serve first:
    npm ci
    npm run build
    npm run preview -- --host 127.0.0.1 --port 4173
Then run:
    python scripts/mobile-smoke.py
Optional URL override:
    EMBERWAKE_SMOKE_URL=http://127.0.0.1:4173/EMBERWAKE_GAME/ python scripts/mobile-smoke.py
Requires Playwright Python bindings and an installed Chromium browser.
"""
from __future__ import annotations

import json
import os
import re
import sys
import time
from playwright.sync_api import sync_playwright

BASE_URL = os.environ.get("EMBERWAKE_SMOKE_URL", "http://127.0.0.1:4173/EMBERWAKE_GAME/")
EXPECTED_CONTROLS = ["JUMP", "USE", "HIT", "HOOK", "TETHER", "CROUCH", "RUN", "VIEW", "II", "MENU"]


def wait_for_phase(page, phase: str) -> None:
    page.wait_for_function(
        "expected => window.__emberwake && "
        "[...window.__emberwake.services.services.entries()]"
        ".find(([token]) => token.name === 'game')?.[1]?.phase === expected",
        arg=phase,
        timeout=20_000,
    )


def dismiss_story(page) -> None:
    """Story cutscenes are full-screen tap-to-continue overlays; advance them like a player would."""
    for _ in range(12):
        point = page.evaluate(
            "() => { const el = [...document.querySelectorAll('div')].find(d => d.children.length && /(tap|click) to continue/.test(d.textContent || '')"
            " && getComputedStyle(d).display === 'flex' && getComputedStyle(d).position === 'absolute' && d.getBoundingClientRect().width > innerWidth * 0.9);"
            " if (!el) return null; const r = el.getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; }"
        )
        if not point:
            return
        page.touchscreen.tap(point[0], point[1])
        page.wait_for_timeout(150)


def tap(page, locator) -> None:
    dismiss_story(page)
    locator.scroll_into_view_if_needed()
    try:
        try:
            locator.tap(timeout=3_000)
        except Exception:
            dismiss_story(page)  # a story cutscene may have started while the tap was waiting
            locator.tap(timeout=8_000)
    except Exception as error:
        # Name whatever element is actually on top of the target so a blocked tap is diagnosable.
        top = locator.evaluate(
            "el => { const r = el.getBoundingClientRect(); const t = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);"
            " return t ? `${t.tagName}.${t.className} \"${(t.textContent || '').slice(0, 40)}\" at ${Math.round(r.x)},${Math.round(r.y)}` : 'nothing'; }"
        )
        raise RuntimeError(f"Tap blocked; element on top: {top}") from error


def run_device(browser, width: int, height: int) -> dict[str, object]:
    errors: list[str] = []
    result: dict[str, object] = {"viewport": f"{width}x{height}"}
    context = browser.new_context(
        viewport={"width": width, "height": height},
        screen={"width": width, "height": height},
        device_scale_factor=1,
        is_mobile=True,
        has_touch=True,
    )
    page = context.new_page()
    page.on("pageerror", lambda error: errors.append(f"pageerror: {error}"))
    page.on("console", lambda message: errors.append(f"console: {message.text}") if message.type == "error" else None)
    try:
        page.goto(f"{BASE_URL}?debug=1&quality=low", wait_until="domcontentloaded", timeout=45_000)
        page.wait_for_function("window.__emberwake !== undefined", timeout=45_000)
        begin = page.get_by_role("button", name=re.compile("NEW JOURNEY", re.I))
        tap(page, begin)
        wait_for_phase(page, "playing")
        try:
            tap(page, page.get_by_role("button", name=re.compile("SKIP INTRO", re.I)))
        except Exception:
            page.evaluate("document.querySelector('.ew-cinema-skip')?.click()")
        page.wait_for_function("document.querySelector('.ew-touch')?.style.display === 'block'", timeout=12_000)

        # Action buttons are icon-only: identify them by their stable class and accessible name.
        labels = page.locator(".ew-tbtn").evaluate_all("els => els.map(e => e.getAttribute('aria-label') || e.textContent.trim())")
        css_name = {"II": "pause"}
        missing = [label for label in EXPECTED_CONTROLS if page.locator(f".ew-tbtn--{css_name.get(label, label.lower())}").count() == 0]
        if missing:
            raise RuntimeError(f"Missing touch controls: {missing}")
        result["touch_buttons"] = labels

        # Probe every virtual action through its actual pointer handlers, not InputState shortcuts.
        control_probe = page.evaluate("""() => {
          const root = document.querySelector('.ew-touch');
          const input = [...window.__emberwake.services.services.entries()].find(([t]) => t.name === 'input')?.[1];
          if (!root || !input) throw new Error('Touch layer or input service is missing');
          const button = (name) => root.querySelector('.ew-tbtn--' + name.toLowerCase());
          const pointer = (type, pointerId) => new PointerEvent(type, {bubbles:true,cancelable:true,pointerId,pointerType:'touch',isPrimary:true,button:0,buttons:type === 'pointerup' ? 0 : 1,clientX:20,clientY:20});
          const crouch = button('CROUCH');
          crouch.dispatchEvent(pointer('pointerdown', 702));
          const crouchHeld = input.isDown('crouch');
          crouch.dispatchEvent(pointer('pointerup', 702));
          const crouchReleased = !input.isDown('crouch');
          const actionResults = {};
          for (const [label, action] of [['HIT','attack'],['HOOK','grapple'],['TETHER','tether'],['USE','interact']]) {
            const target = button(label);
            target.dispatchEvent(pointer('pointerdown', 710 + label.length));
            actionResults[action] = input.wasPressed(action);
            input.endFrame();
            target.dispatchEvent(pointer('pointerup', 710 + label.length));
          }
          const zone = root.querySelector('.ew-touch-zone--left');
          zone.dispatchEvent(new PointerEvent('pointerdown', {bubbles:true,cancelable:true,pointerId:799,pointerType:'touch',clientX:120,clientY:280,button:0,buttons:1}));
          zone.dispatchEvent(new PointerEvent('pointermove', {bubbles:true,cancelable:true,pointerId:799,pointerType:'touch',clientX:120,clientY:220,button:0,buttons:1}));
          const move = {...input.move};
          zone.dispatchEvent(new PointerEvent('pointerup', {bubbles:true,cancelable:true,pointerId:799,pointerType:'touch',clientX:120,clientY:220,button:0,buttons:0}));
          return {crouchHeld,crouchReleased,actionResults,move};
        }""")
        result["input_probe"] = control_probe
        if not control_probe["crouchHeld"] or not control_probe["crouchReleased"]:
            raise RuntimeError("Touch crouch did not engage and release correctly.")
        if not all(control_probe["actionResults"].values()):
            raise RuntimeError(f"A touch action did not reach InputState: {control_probe['actionResults']}")
        if control_probe["move"]["y"] <= 0.2:
            raise RuntimeError(f"Touch joystick did not produce forward movement: {control_probe['move']}")

        # Test real tap-driven inventory, crafting and voxel building controls.
        page.evaluate("""() => {
          const entries = [...window.__emberwake.services.services.entries()];
          const api = entries.find(([t]) => t.name === 'GameplayApi')?.[1];
          if (!api) throw new Error('Gameplay API is missing');
          api.inventory.add('wood', 5);
          api.inventory.add('stone', 5);
          api.inventory.add('plant_fiber', 5);
        }""")
        tap(page, page.get_by_role("button", name="Open game panels"))
        overlay = page.locator('.ew-frontier-overlay')
        overlay.wait_for(state="visible", timeout=8_000)
        tap(page, overlay.get_by_role("button", name=re.compile(r"Crafting")))
        queue_button = overlay.get_by_role("button", name="Queue craft").first
        tap(page, queue_button)
        craft_queue = page.evaluate("""() => {
          const api = [...window.__emberwake.services.services.entries()].find(([t]) => t.name === 'GameplayApi')?.[1];
          return api.crafting.getQueue().length;
        }""")
        if craft_queue < 1:
            raise RuntimeError("Touch crafting tap did not add a recipe to the workshop queue.")
        result["craft_queue_after_touch"] = craft_queue

        tap(page, overlay.get_by_role("button", name=re.compile(r"Block build")))
        place_button = overlay.get_by_role("button", name="Place", exact=True)
        tap(page, place_button)
        blocks_after_place = page.evaluate("""() => {
          const service = [...window.__emberwake.services.services.entries()].find(([t]) => t.name === 'frontier-build')?.[1];
          return service?.blockCount ?? -1;
        }""")
        if blocks_after_place < 1:
            raise RuntimeError("Touch building tap did not place a voxel block.")
        tap(page, overlay.get_by_role("button", name="Stack", exact=True))
        blocks_after_stack = page.evaluate("""() => {
          const service = [...window.__emberwake.services.services.entries()].find(([t]) => t.name === 'frontier-build')?.[1];
          return service?.blockCount ?? -1;
        }""")
        result["blocks_after_place"] = blocks_after_place
        result["blocks_after_stack"] = blocks_after_stack
        if blocks_after_stack < blocks_after_place:
            raise RuntimeError("Touch stack action reduced the block count unexpectedly.")

        # Confirm controls fit the viewport without intersecting one another.
        geometry = page.evaluate("""() => {
          const rects = [...document.querySelectorAll('.ew-tbtn')].map((el) => {
            const r = el.getBoundingClientRect();
            return {label:el.textContent.trim(),left:r.left,top:r.top,right:r.right,bottom:r.bottom,width:r.width,height:r.height};
          });
          const w = innerWidth, h = innerHeight;
          const outside = rects.filter((r) => r.left < 0 || r.top < 0 || r.right > w || r.bottom > h);
          const overlaps = [];
          for (let i=0;i<rects.length;i++) for (let j=i+1;j<rects.length;j++) {
            const a=rects[i],b=rects[j];
            if (a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top) overlaps.push([a.label,b.label]);
          }
          return {rects,outside,overlaps};
        }""")
        result["control_layout"] = geometry
        if geometry["outside"] or geometry["overlaps"]:
            raise RuntimeError(f"Touch button layout has off-screen or overlapping controls: {geometry}")

        overlay.get_by_role("button", name=re.compile(r"Close")).tap()
        result["result"] = "PASS"
    except Exception as error:
        result["result"] = "FAIL"
        result["failure"] = f"{type(error).__name__}: {error}"
        try:
            page.screenshot(path=f"mobile-smoke-{width}x{height}-failure.png", full_page=True)
        except Exception:
            pass
    finally:
        result["browser_errors"] = errors
        context.close()
    if errors and result.get("result") == "PASS":
        result["result"] = "FAIL"
        result["failure"] = f"Browser errors: {errors}"
    return result


def main() -> int:
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch(headless=True)
        results = [run_device(browser, 412, 915), run_device(browser, 844, 390), run_device(browser, 667, 375)]
        browser.close()
    print(json.dumps(results, indent=2))
    return 0 if all(r.get("result") == "PASS" for r in results) else 1


if __name__ == "__main__":
    raise SystemExit(main())
