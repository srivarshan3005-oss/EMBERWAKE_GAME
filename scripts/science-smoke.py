"""Optional browser check of the science/revival features against the production preview.

  npm run build
  npm run preview -- --host 127.0.0.1 --port 4173
  python -m pip install playwright && python -m playwright install chromium
  python scripts/science-smoke.py

Steps tagged FIXTURE grant techs/materials, teleport the player or fast-forward time through the
?debug=1 handle. They prove the wiring and UI work; they are not a normal-progression playthrough.
"""
from __future__ import annotations

import json
import os
import re
import sys

from playwright.sync_api import sync_playwright

URL = os.environ.get("EMBERWAKE_SMOKE_URL", "http://127.0.0.1:4173/EMBERWAKE_GAME/")

HELPERS = """
window.T = {
  s: (n) => [...window.__emberwake.services.services.entries()].find(([t]) => t.name === n)?.[1],
  get g() { return this.s('GameplayApi'); },
  get hub() { return this.s('ScienceProgress'); },
  // FIXTURE: mark every tech except `skip` as researched.
  unlockAllBut(skip) {
    const sc = this.g.science;
    sc.restore({ knowledge: sc.getKnowledge(), completed: sc.listTechs().map(t => t.id).filter(i => !skip.includes(i)),
      active: null, discoveries: sc.getDiscoveries(), experimentRuns: [] });
  },
  // FIXTURE: fast-forward gameplay and science timers.
  skip(seconds) { for (let i = 0; i < seconds; i++) { this.g.update(1); this.hub.update(1); } },
  tp(x, z) { this.s('player').teleportTo(x, z); },
  // FIXTURE: grant the cost, place near (x, z) on the first valid spot and finish building.
  build(id, x, z) {
    const g = this.g, bp = g.construction.getBlueprint(id);
    for (let r = 3; r < 60; r += 2) for (let a = 0; a < 12; a++) {
      const px = x + Math.cos(a / 12 * 6.283) * r, pz = z + Math.sin(a / 12 * 6.283) * r;
      for (const c of bp.cost) if (g.inventory.count(c.itemId) < c.count) g.inventory.add(c.itemId, c.count - g.inventory.count(c.itemId));
      const res = g.construction.place(id, px, pz, 0, g.inventory);
      if (res.ok) { g.construction.addWork(res.structure.id, 9999); return { id: res.structure.id, x: res.structure.position.x, z: res.structure.position.z }; }
    }
    throw new Error('no valid spot for ' + id);
  },
  snapshot() {
    const g = this.g, h = this.hub, civ = this.s('CivilizationWorld').civ;
    return { techs: g.science.getCompletedTechs().length, ages: h.completedAgeIds().size,
      revived: h.revival.revivedSites().map(s => [s.id, s.name, s.specialty, s.villagerId]),
      population: civ.villagers.population, names: civ.villagers.list().map(v => v.name).sort(),
      structures: g.construction.getAll().map(s => s.blueprintId).sort(), seed: h.seedValue() };
  },
};
"""

results: dict[str, str] = {}
errors: list[str] = []


def check(name: str, ok: bool, detail: object = "") -> None:
    results[name] = ("PASS" if ok else "FAIL") + (f" {detail}" if detail != "" else "")
    print(f"{name}: {results[name]}", flush=True)


def overlay_text(page) -> str:
    return page.inner_text("body")


def open_panel(page, key: str) -> str:
    page.keyboard.press(key)
    page.get_by_role("button", name="Close ×").wait_for()
    page.wait_for_timeout(1500)
    return overlay_text(page)


def close_panel(page) -> None:
    page.get_by_role("button", name="Close ×").click()
    page.wait_for_timeout(300)


def select_tech(page, name: str) -> None:
    node = page.get_by_role("button", name=re.compile("^.?.?" + re.escape(name)))
    tabs = page.get_by_role("button", name=re.compile(r"^\d{1,2}\. "))
    tabs.first.wait_for()
    for tab in tabs.all():
        tab.click()
        if node.count():
            node.first.click()
            return
    raise AssertionError(f"technology not listed: {name}")


def enter(page) -> None:
    page.wait_for_function("window.__emberwake !== undefined", timeout=60_000)
    page.evaluate(HELPERS)
    # The Arena lobby is the first screen; these scripts exercise the original Survival menu.
    page.evaluate("(() => { const f = T.s('flow'); if (f.state === 'lobby') f.openMainMenu(); })()")
    page.wait_for_timeout(500)


def wait_playing(page) -> None:
    page.wait_for_function("T.s('game').phase === 'playing'", timeout=30_000)
    try:
        page.get_by_role("button", name=re.compile("skip", re.I)).click(timeout=4_000)
    except Exception:
        page.keyboard.press("f")
    page.wait_for_timeout(1500)


def run(page) -> None:
    page.goto(f"{URL}?debug=1&quality=low", wait_until="domcontentloaded", timeout=60_000)
    enter(page)
    page.get_by_role("button", name=re.compile("NEW JOURNEY")).click()
    wait_playing(page)

    # --- Fresh journey, no fixtures ---
    text = open_panel(page, "y")
    ages = re.findall(r"(?m)^(\d{1,2})\. .+? \d+/\d+", text, re.I)
    check("tech_tree_15_ages", sorted({int(a) for a in ages}) == list(range(1, 16)) and "0/92" in text, f"{len(set(ages))} ages")
    close_panel(page)
    for key, word in (("u", "experiment"), ("x", "power grid"), ("z", "restoration")):
        check(f"panel_{key.upper()}_opens", word in open_panel(page, key).lower())
        close_panel(page)

    # --- Research via the real buttons (FIXTURE: knowledge only) ---
    tech = page.evaluate("""() => { T.g.science.grantKnowledge(200);
      const sc = T.g.science; return sc.listTechs().find(t => sc.canResearch(t.id).ok); }""")
    open_panel(page, "y")
    select_tech(page, tech["name"])
    before = page.evaluate("T.g.science.getKnowledge()")
    page.get_by_role("button", name="Start research").click()
    paid = before - page.evaluate("T.g.science.getKnowledge()")
    check("research_start_charges_once", abs(paid - tech["knowledgeCost"]) < 1e-6, f"{tech['id']} paid {paid}")
    close_panel(page)
    page.evaluate(f"T.skip({int(tech['researchSeconds']) + 5})")
    check("research_completes", page.evaluate(f"T.g.science.isResearched('{tech['id']}')"))

    # --- Cancel with a full backpack (FIXTURE: prerequisites, table, materials) ---
    page.evaluate("""() => { T.unlockAllBut(['structural_engineering']); const p = T.s('player').position;
      T.build('research_table', p.x, p.z);
      T.g.inventory.restore({ slots: [] });
      T.g.inventory.add('planks', 6); T.g.inventory.add('nails', 10); T.g.science.grantKnowledge(200); }""")
    open_panel(page, "y")
    select_tech(page, page.evaluate("T.g.science.getTech('structural_engineering').name"))
    page.get_by_role("button", name="Start research").click()
    page.evaluate("() => { const free = T.g.inventory.getSlots().filter(s => !s).length; T.g.inventory.add('stone', free * 50); }")
    page.get_by_role("button", name="Cancel", exact=True).click()
    page.wait_for_timeout(300)
    held = page.evaluate("T.g.crafting.getPending()")
    page.evaluate("() => T.g.inventory.remove('stone', 100)")
    close_panel(page)
    page.wait_for_timeout(1000)
    back = page.evaluate("[T.g.inventory.count('planks'), T.g.inventory.count('nails'), T.g.crafting.getPending().length]")
    check("cancel_full_backpack_refunds", len(held) == 2 and back == [6, 10, 0], {"held": held, "back": back})

    # --- Power and automated production (FIXTURE: techs, structures, fuel, stockpile) ---
    page.evaluate("T.unlockAllBut([])")
    page.evaluate("""() => { T.g.inventory.restore({ slots: [] }); const p = T.s('player').position;
      window.gen = T.build('generator_shed', p.x + 12, p.z);
      window.kiln = T.build('kiln', p.x - 12, p.z);
      T.g.inventory.add('wood', 20); T.g.construction.addFuel(gen.id, T.g.inventory); T.g.construction.addFuel(kiln.id, T.g.inventory);
      T.skip(3); }""")
    power = page.evaluate("T.hub.power.totals()")
    check("generator_supplies_power", power["supply"] > 0, power)
    consumer = page.evaluate("""() => { const c = T.g.construction; const g = c.getStructure(gen.id).position;
      const m = T.build('street_lamp', g.x, g.z);
      const ok = () => { T.hub.power.markDirty(); T.skip(2); return T.hub.power.isOperational(c.getStructure(m.id), c.getBlueprint('street_lamp')); };
      const fuelled = ok(); const demand = T.hub.power.totals().demand; const saved = c.getStructure(gen.id).fuelSeconds;
      c.getStructure(gen.id).fuelSeconds = 0; const unfuelled = ok(); c.getStructure(gen.id).fuelSeconds = saved; ok();
      return { fuelled, unfuelled, demand }; }""")
    check("powered_station_follows_power", consumer["fuelled"] and not consumer["unfuelled"] and consumer["demand"] > 0, consumer)
    page.evaluate("""() => { const st = T.s('SettlementStockpile');
      const id = T.hub.production.eligibleRecipes(kiln.id)[0];
      for (const i of id.inputs) st.add(i.itemId, i.count * 2); window.recipe = id; }""")
    open_panel(page, "x")
    page.get_by_role("button", name="Start", exact=True).first.click()
    page.wait_for_timeout(300)
    close_panel(page)
    made = page.evaluate("""() => { const st = T.s('SettlementStockpile'); const o = recipe.outputs[0].itemId; const b = st.count(o);
      T.skip(Math.ceil(recipe.craftSeconds) * 2 + 5); return [recipe.id, st.count(o) - b, T.hub.stats.cyclesRun]; }""")
    check("production_job_delivers", made[1] > 0 and made[2] > 0, made)

    # --- Sleeper: locate, recover with E, revive with the panel (FIXTURE: teleport, supplies, homes) ---
    site = page.evaluate("""() => { const s = T.hub.revival.getSites()[0]; T.tp(s.x + 1, s.z); return { id: s.id, x: s.x, z: s.z, name: s.name }; }""")
    page.wait_for_timeout(2500)
    page.evaluate("T.skip(3)")
    state = f"T.hub.revival.getSite('{site['id']}').state"
    check("sleeper_located", page.evaluate(state) == "located", site["name"])
    page.evaluate("T.g.inventory.add('restoration_litter', 1)")
    page.wait_for_timeout(2500)
    for _ in range(3):
        if page.evaluate(state) == "recovered":
            break
        page.keyboard.press("e", delay=400)
        page.wait_for_timeout(2000)
    check("sleeper_recovered_with_E", page.evaluate(state) == "recovered", page.evaluate(state))
    pop0 = page.evaluate("T.snapshot().population")
    page.evaluate("""() => { const p = T.s('player').position;
      for (let i = 0; i < 3; i++) T.build('wooden_house', p.x + 14 * i, p.z + 14);
      T.build('revival_bay', p.x - 10, p.z - 10); T.g.inventory.restore({ slots: [] }); T.g.inventory.add('ember_draught', 20); }""")
    open_panel(page, "z")
    page.get_by_role("button", name=re.compile("Select")).first.click()
    for _ in range(12):
        if page.evaluate(state) == "revived":
            break
        begin = page.get_by_role("button", name=re.compile("Begin rite"))
        if begin.is_enabled():
            begin.click()
        close_panel(page)
        page.evaluate("T.skip(200)")
        open_panel(page, "z")
        sel = page.get_by_role("button", name="☐ Select")
        if sel.count():
            sel.first.click()
    close_panel(page)
    snap = page.evaluate("T.snapshot()")
    check("sleeper_revived", page.evaluate(state) == "revived")
    check("one_new_villager", snap["population"] == pop0 + 1 and len(snap["revived"]) == 1, snap["revived"])

    # --- Save, reload the page, resume ---
    page.keyboard.press("Escape")
    page.get_by_role("button", name="Save Game").click()
    page.wait_for_timeout(1000)
    saved = page.evaluate("T.snapshot()")
    page.reload(wait_until="domcontentloaded")
    enter(page)
    page.get_by_role("button", name=re.compile("RESUME")).click()
    wait_playing(page)
    loaded = page.evaluate("T.snapshot()")
    diff = {k: [saved[k], loaded[k]] for k in saved if saved[k] != loaded[k]}
    check("reload_preserves_science_and_revival", not diff, diff or "")
    check("tech_tree_after_reload", "92/92" in open_panel(page, "y"))
    page.screenshot(path=os.environ.get("EMBERWAKE_SHOT", "science-smoke.png"))


def main() -> int:
    with sync_playwright() as p:
        browser = p.chromium.launch(args=["--use-gl=angle", "--use-angle=swiftshader-webgl", "--enable-unsafe-swiftshader", "--in-process-gpu", "--no-sandbox"])
        page = browser.new_page(viewport={"width": 1280, "height": 800})
        page.set_default_timeout(20_000)
        page.on("pageerror", lambda e: errors.append(f"pageerror: {e}"))
        page.on("console", lambda m: errors.append(f"console: {m.text}") if m.type == "error" else None)
        try:
            run(page)
        except Exception as error:
            check("script", False, f"{type(error).__name__}: {str(error)[:400]}")
        check("no_console_errors", not errors, errors[:8] if errors else "")
        browser.close()
    print(json.dumps(results, indent=2))
    return 0 if all(v.startswith("PASS") for v in results.values()) else 1


if __name__ == "__main__":
    sys.exit(main())
