"""Optional headless browser smoke test for the production preview.

Run after `npm run build` and `npm run preview -- --host 127.0.0.1 --port 4173`.
Install the optional browser tooling with:
    python -m pip install playwright
    python -m playwright install chromium
The smoke test exercises the actual labels and flow in the current game UI.
"""
from __future__ import annotations

import json
import math
import os
import re
import sys
import time
from playwright.sync_api import TimeoutError as PlaywrightTimeoutError
from playwright.sync_api import sync_playwright

BASE_URL = os.environ.get("EMBERWAKE_SMOKE_URL", "http://127.0.0.1:4173/EMBERWAKE_GAME/")


def game_state(page):
    return page.evaluate("""() => {
      const game = window.__emberwake;
      if (!game) return null;
      const registry = game.services.services;
      const get = (name) => [...registry.entries()].find(([token]) => token.name === name)?.[1];
      const player = get('player');
      const state = get('game');
      const world = get('world');
      if (!player || !state || !world) return null;
      return {
        phase: state.phase,
        position: [player.position.x, player.position.y, player.position.z],
        region: world.getRegionAt(player.position.x, player.position.z),
        seed: world.seed,
        renderCalls: game.renderer.info.render.calls,
        triangles: game.renderer.info.render.triangles,
        hour: world.clock.hour
      };
    }""")


def wait_for_phase(page, phase: str, timeout: int = 15_000) -> None:
    page.wait_for_function(
        "expected => window.__emberwake && "
        "[...window.__emberwake.services.services.entries()]"
        ".find(([token]) => token.name === 'game')?.[1]?.phase === expected",
        arg=phase,
        timeout=timeout,
    )


def main() -> int:
    errors: list[str] = []
    observations: dict[str, object] = {}
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch(args=[
            "--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader",
            "--ignore-gpu-blocklist",
        ])
        context = browser.new_context(viewport={"width": 1280, "height": 800})
        page = context.new_page()
        page.on("pageerror", lambda error: errors.append(f"pageerror: {error}"))
        page.on("console", lambda message: errors.append(f"console: {message.text}") if message.type == "error" else None)
        try:
            page.goto(f"{BASE_URL}?debug=1&quality=low", wait_until="domcontentloaded", timeout=45_000)
            page.wait_for_function("window.__emberwake !== undefined", timeout=45_000)
            page.locator(".ar-lobby").wait_for(state="visible", timeout=15_000)
            observations["initial"] = {"flow": "lobby", **(game_state(page) or {})}
            page.get_by_role("button", name=re.compile("SURVIVAL MODE", re.I)).click()
            page.wait_for_function("[...window.__emberwake.services.services.entries()].find(([k]) => k.name === 'flow')?.[1]?.state === 'mainMenu'", timeout=10_000)

            page.get_by_role("button", name=re.compile("SYSTEM SETTINGS", re.I)).click()
            page.get_by_label("GRAPHICS QUALITY").select_option("low")
            page.get_by_label("REDUCE MOTION").check()
            page.get_by_role("button", name="Save & Return").click()
            observations["settings_saved"] = page.evaluate("localStorage.getItem('emberwake.settings.v1')")
            if not observations["settings_saved"]:
                raise RuntimeError("Settings were not persisted to local browser storage.")

            page.get_by_role("button", name=re.compile("DEPLOY.*NEW JOURNEY", re.I)).click()
            wait_for_phase(page, "playing")
            try:
                page.get_by_role("button", name=re.compile("SKIP INTRO", re.I)).click(timeout=3_000)
            except PlaywrightTimeoutError:
                page.keyboard.press("f")
            time.sleep(0.4)
            start = game_state(page)
            observations["after_new_journey"] = start

            page.keyboard.down("w")
            page.keyboard.down("Shift")
            time.sleep(1.8)
            page.keyboard.up("w")
            page.keyboard.up("Shift")
            moved = game_state(page)
            observations["after_movement"] = moved
            if not start or not moved:
                raise RuntimeError("Could not inspect the initialized gameplay services.")
            distance = math.dist(start["position"], moved["position"])
            observations["movement_distance"] = distance
            if distance < 0.25:
                raise RuntimeError(f"Player did not move far enough during smoke test ({distance:.3f}).")

            page.keyboard.press("Space")
            page.keyboard.press("Escape")
            page.get_by_role("button", name="Save Game").wait_for(timeout=5_000)
            page.get_by_role("button", name="Save Game").click()
            time.sleep(0.4)
            page.get_by_role("button", name=re.compile("Logout.*Return to Hub", re.I)).click()
            wait_for_phase(page, "menu")
            continue_button = page.get_by_role("button", name=re.compile("RESUME OPERATION", re.I))
            page.wait_for_function(
                "[...document.querySelectorAll('button')].some(b => "
                "b.textContent.includes('RESUME OPERATION') && !b.disabled)",
                timeout=15_000,
            )
            observations["continue_enabled_after_save"] = not continue_button.is_disabled()

            page.reload(wait_until="domcontentloaded", timeout=45_000)
            page.wait_for_function("window.__emberwake !== undefined", timeout=45_000)
            page.locator(".ar-lobby").wait_for(state="visible", timeout=15_000)
            page.get_by_role("button", name=re.compile("SURVIVAL MODE", re.I)).click()
            page.wait_for_function("[...window.__emberwake.services.services.entries()].find(([k]) => k.name === 'flow')?.[1]?.state === 'mainMenu'", timeout=10_000)
            page.get_by_role("button", name=re.compile("RESUME OPERATION", re.I)).wait_for(timeout=15_000)
            page.wait_for_function(
                "[...document.querySelectorAll('button')].some(b => "
                "b.textContent.includes('RESUME OPERATION') && !b.disabled)",
                timeout=15_000,
            )
            page.get_by_role("button", name=re.compile("RESUME OPERATION", re.I)).click()
            wait_for_phase(page, "playing")
            time.sleep(0.4)
            observations["after_continue"] = game_state(page)
            observations["result"] = "PASS"
        except Exception as error:  # keep artifacts and report a useful failure summary
            observations["result"] = "FAIL"
            observations["failure"] = f"{type(error).__name__}: {error}"
            try:
                page.screenshot(path="emberwake-smoke-failure.png", full_page=True)
            except Exception:
                pass
        finally:
            observations["browser_errors"] = errors
            browser.close()

    print(json.dumps(observations, indent=2, default=str))
    if observations.get("result") != "PASS" or errors:
        return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
