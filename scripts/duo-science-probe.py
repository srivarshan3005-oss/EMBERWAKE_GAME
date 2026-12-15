"""Observes what a real two-peer Duo session does and does not share (needs the preview server).

It reports behaviour; it does not assert that science progress is fully shared, because it is not.
Uses FIXTURE knowledge/state through ?debug=1. Run like scripts/science-smoke.py.
"""
from __future__ import annotations

import importlib.util
import json
import pathlib
import re

from playwright.sync_api import sync_playwright

spec = importlib.util.spec_from_file_location("smoke", pathlib.Path(__file__).with_name("science-smoke.py"))
smoke = importlib.util.module_from_spec(spec)
spec.loader.exec_module(smoke)

SCIENCE = "({ done: T.g.science.getCompletedTechs().sort(), knowledge: T.g.science.getKnowledge(), studied: [...T.hub.studiedItems()].sort() })"


def open_page(browser):
    page = browser.new_context(viewport={"width": 800, "height": 600}).new_page()
    page.set_default_timeout(40_000)
    page.goto(f"{smoke.URL}?debug=1&quality=low", wait_until="domcontentloaded")
    smoke.enter(page)
    page.get_by_role("button", name=re.compile("DUO LINK")).click()
    return page


def signal(page, placeholder: str) -> str:
    box = page.get_by_placeholder(placeholder)
    page.wait_for_function("p => [...document.querySelectorAll('textarea')].find(t => t.placeholder === p)?.value.length > 50", arg=placeholder)
    return box.input_value()


def main() -> None:
    out: dict[str, object] = {}
    with sync_playwright() as p:
        browser = p.chromium.launch(args=["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader",
                                          "--disable-features=WebRtcHideLocalIpsWithMdns"])
        host, guest = open_page(browser), open_page(browser)
        host.get_by_role("button", name="Create host invitation").click()
        guest.get_by_placeholder("Paste the host invitation here").fill(signal(host, "Host invitation appears here"))
        guest.get_by_role("button", name="Join using host invitation").click()
        host.get_by_placeholder("Paste the guest answer here").fill(signal(guest, "Guest answer appears here"))
        host.get_by_role("button", name="Apply guest answer (host)").click()
        start = host.get_by_role("button", name="Start shared journey (host)")
        host.wait_for_timeout(5000)
        start.click()
        for page in (host, guest):
            page.wait_for_function("T.s('game').phase === 'playing'", timeout=60_000)
        out["connected"] = True
        host.wait_for_timeout(3000)

        # Host researches a tech and studies a material.
        tech = host.evaluate("""() => { T.g.science.grantKnowledge(100); const sc = T.g.science;
            const t = sc.listTechs().find(t => sc.canResearch(t.id).ok); sc.startResearch(t.id);
            T.skip(Math.ceil(t.researchSeconds) + 5); T.g.inventory.add('stone', 1); T.hub.studyMaterial('stone'); return t.id; }""")
        host.wait_for_timeout(4000)
        out["host"] = host.evaluate(SCIENCE)
        out["guest_after_host_research"] = guest.evaluate(SCIENCE)
        out["research_tree_reaches_guest"] = tech in out["guest_after_host_research"]["done"]
        out["lab_progress_reaches_guest"] = "stone" in out["guest_after_host_research"]["studied"]

        # Guest changes its own research state; see whether the host learns it.
        before = host.evaluate("T.g.science.getKnowledge()")
        guest.evaluate("T.g.science.grantKnowledge(50)")
        guest.wait_for_timeout(3000)
        out["guest_change_reaches_host"] = host.evaluate("T.g.science.getKnowledge()") >= before + 50
        browser.close()
    print(json.dumps(out, indent=1))


if __name__ == "__main__":
    main()
