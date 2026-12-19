import { describe, expect, it } from 'vitest';
import { LORE_BY_ID, PLAYER_ID, QUEST_DEFS, SITES, WorldSystem, type Cond } from '../../src/civilization';
import { DIALOGUE_TREES, ENCOUNTERS, NarrativeSystem, validateTree, type NarrativeCond, type NarrativeEffect } from '../../src/narrative';
import { makeWorld, type World } from '../civilization/world-fakes';

interface Rig { t: World; n: NarrativeSystem; hour: { v: number }; announced: string[]; ids: Record<string, string> }

/** A settlement with the four named companions already present; trust values are set per test. */
function rig(trust = 0, who: string[] = ['mira', 'doran', 'sena', 'taven']): Rig {
  const t = makeWorld();
  const ids: Record<string, string> = {};
  for (const [i, s] of who.entries()) {
    const v = t.w.civ.villagers.spawnVillager({ name: s[0]!.toUpperCase() + s.slice(1), storyId: s, position: { x: i * 2, y: 0, z: 0 }, traits: [] });
    ids[s] = v.id;
    if (trust) t.w.civ.villagers.relationships.adjust(PLAYER_ID, v.id, trust, trust);
  }
  const hour = { v: 12 }, announced: string[] = [];
  const n = new NarrativeSystem(t.w, { hour: () => hour.v, player: () => ({ ...t.player.pos }), announce: (_k, title) => announced.push(title) });
  return { t, n, hour, announced, ids };
}
const trustOf = (r: Rig, s: string) => r.t.w.view.bond(s);
const stock = (r: Rig, item: string) => r.t.stockpile.count(item);

describe('content integrity', () => {
  it('every dialogue tree is well formed and has no dead ends', () => {
    expect(DIALOGUE_TREES.map((x) => x.character).sort()).toEqual(['doran', 'kairo', 'mira', 'sena', 'taven']);
    for (const tree of DIALOGUE_TREES) expect(() => validateTree(tree), tree.id).not.toThrow();
  });
  it('rejects broken trees (dangling references, trapped choices)', () => {
    const base = { id: 'x', character: 'x', name: 'X', entries: [{ node: 'a' }] };
    expect(() => validateTree({ ...base, nodes: [{ id: 'a', text: 't', choices: [{ id: 'c', text: 'c', next: 'nope' }] }] })).toThrow(/unknown next/);
    expect(() => validateTree({ ...base, nodes: [{ id: 'a', text: 't', choices: [{ id: 'c', text: 'c', next: null, once: true }] }] })).toThrow(/ungated/);
    expect(() => validateTree({ ...base, entries: [{ when: { t: 'flag', flag: 'f' }, node: 'a' }], nodes: [{ id: 'a', text: 't' }] })).toThrow(/fallback/);
  });
  it('dialogue effects and conditions only reference real quests, lore, sites and characters', () => {
    const quests = new Set(QUEST_DEFS.map((q) => q.id)), sites = new Set(SITES.map((s) => s.id));
    const chars = new Set(DIALOGUE_TREES.map((x) => x.character));
    const eff = (e: NarrativeEffect, where: string) => {
      if (e.t === 'accept') expect(quests.has(e.quest), `${where}:${e.quest}`).toBe(true);
      if (e.t === 'lore') expect(LORE_BY_ID.has(e.id), `${where}:${e.id}`).toBe(true);
      if (e.t === 'site') expect(sites.has(e.id)).toBe(true);
      if (e.t === 'bond' || e.t === 'companion') expect(chars.has(e.story), `${where}:${e.story}`).toBe(true);
    };
    const cond = (c: NarrativeCond | undefined, where: string) => {
      if (!c) return;
      if (c.t === 'quest') expect(quests.has(c.id), where).toBe(true);
      if (c.t === 'bond' || c.t === 'companion') expect(chars.has(c.story), `${where}:${c.story}`).toBe(true);
      if (c.t === 'site') expect(sites.has(c.id)).toBe(true);
      if (c.t === 'nall' || c.t === 'nany' || c.t === 'all' || c.t === 'any') (c.of as NarrativeCond[]).forEach((x) => cond(x, where));
    };
    for (const tree of DIALOGUE_TREES) {
      tree.entries.forEach((e) => cond(e.when, tree.id));
      for (const node of tree.nodes) {
        node.effects?.forEach((e) => eff(e, `${tree.id}/${node.id}`)); node.variants?.forEach((v) => cond(v.when, node.id));
        for (const c of node.choices ?? []) { cond(c.requires, `${tree.id}/${c.id}`); c.effects?.forEach((e) => eff(e, `${tree.id}/${node.id}/${c.id}`)); }
      }
    }
    for (const e of ENCOUNTERS) { cond(e.when, e.id); e.effects.forEach((x) => eff(x, e.id)); }
  });
  it('the narrative quests reference real sites and every site is covered by the Seven Silences chain', () => {
    const silences = QUEST_DEFS.find((q) => q.id === 'mystery_seven_silences')!;
    const named = silences.stages.flatMap((s) => s.objectives).map((o) => (o.cond as Extract<Cond, { t: 'site' }>).id);
    expect(named).toHaveLength(7);
    for (const id of named) expect(SITES.some((s) => s.id === id)).toBe(true);
  });
});

describe('branching dialogue with real consequences', () => {
  it('a conversation starts from story state and choices change bonds and flags', () => {
    const r = rig();
    const view = r.n.startConversation(r.ids.mira!)!;
    expect(view.node).toBe('first');
    expect(view.choices.map((c) => c.id)).toContain('stones');
    const before = trustOf(r, 'mira');
    r.n.choose('marsh');
    expect(trustOf(r, 'mira')).toBeGreaterThan(before);
    r.n.choose('back');
  });
  it('different choices lead to different flags (and the other flag stays unset)', () => {
    const r = rig();
    r.n.startConversation(r.ids.mira!);
    expect(r.n.choose('stones')!.node).toBe('stones');
    expect(r.n.choose('danger')!.node).toBe('stones_danger');
    expect(r.t.w.story.hasFlag('mira_wary_of_lattice')).toBe(true);
    expect(r.t.w.story.hasFlag('mira_hopes_lattice')).toBe(false);
  });
  it('lines respond to the world: variants and entry points follow flags', () => {
    const r = rig();
    const plain = r.n.startConversation(r.ids.mira!)!.text;
    r.n.endConversation();
    r.t.w.story.setFlag('found_hearthstone');
    expect(r.n.startConversation(r.ids.mira!)!.text).not.toBe(plain);
    r.n.endConversation();
    r.t.w.story.setFlag('path_claim');
    expect(r.n.startConversation(r.ids.mira!)!.node).toBe('react_claim');
    r.n.endConversation();
    r.t.w.story.setFlag('path_claim', false);
    r.t.w.story.setFlag('taven_settled');
    expect(r.n.startConversation(r.ids.taven!)!.node).toBe('settled');
  });
  it('gated choices are shown unavailable until requirements hold, and cannot be forced', () => {
    const r = rig();
    r.n.startConversation(r.ids.mira!); r.n.choose('stones'); r.n.choose('back');
    const teach = r.n.dialogue.view()!.choices.find((c) => c.id === 'teach')!;
    expect(teach.available).toBe(false);
    expect(r.n.choose('teach')!.node).toBe('hub');
    expect(stock(r, 'herbs')).toBe(0);
  });
  it('costly choices consume the real stockpile and only once', () => {
    const r = rig(20);
    r.t.stockpile.add('herbs', 5);
    expect(r.n.startConversation(r.ids.mira!)!.node).toBe('warm');
    r.n.choose('back');
    r.n.choose('needs');
    expect(r.n.choose('gift')!.node).toBe('hub');
    expect(stock(r, 'herbs')).toBe(3);
    r.n.choose('needs');
    expect(r.n.dialogue.view()!.choices.map((c) => c.id)).not.toContain('gift');
    r.n.choose('gift');
    expect(stock(r, 'herbs')).toBe(3);
  });
  it('rewards are not paid twice, including after a save and load', () => {
    const r = rig(20);
    r.n.startConversation(r.ids.mira!);
    r.n.choose('back'); // warm greeting -> hub
    r.n.choose('teach'); // bond is high enough
    expect(stock(r, 'herbs')).toBe(3);
    const saved = JSON.parse(JSON.stringify(r.n.serialize()));
    const r2 = rig(20);
    r2.n.deserialize(saved);
    r2.n.startConversation(r2.ids.mira!);
    r2.n.choose('back');
    expect(r2.n.dialogue.view()!.choices.map((c) => c.id)).not.toContain('teach');
  });
  it('characters without authored trees fall back to the composed dialogue', () => {
    const r = rig(0, ['mira']);
    const other = r.t.w.civ.villagers.spawnVillager({ name: 'Guest', position: { x: 1, y: 0, z: 1 } });
    expect(r.n.canConverse(other.id)).toBe(false);
    expect(r.n.startConversation(other.id)).toBeNull();
    expect(r.n.canConverse(r.ids.mira!)).toBe(true);
  });
  it('ending a conversation closes it; talking counts once per day and feeds talk quests', () => {
    const r = rig();
    r.t.w.quests.refresh();
    for (let i = 0; i < 3; i++) r.t.w.civ.villagers.spawnVillager({ position: { x: i, y: 0, z: 4 } });
    r.t.w.quests.refresh();
    expect(r.t.w.acceptQuest('side_fireside_stories')).toBe(true);
    r.n.startConversation(r.ids.mira!); r.n.endConversation();
    r.n.startConversation(r.ids.mira!); r.n.endConversation(); // same day: no extra credit
    expect(r.n.timesTalked('mira')).toBe(1);
    r.n.startConversation(r.ids.doran!); r.n.endConversation();
    r.n.startConversation(r.ids.sena!); r.n.endConversation();
    expect(r.t.w.quests.isDone('side_fireside_stories')).toBe(true);
    expect(r.n.dialogue.isActive()).toBe(false);
  });
});

describe('companions and daily routines', () => {
  it('companions need trust, follow the player, and are limited to two', () => {
    const low = rig(0);
    expect(low.n.setCompanion('mira', true)).toBe(false);
    const r = rig(25);
    expect(r.n.setCompanion('mira', true)).toBe(true);
    expect(r.n.setCompanion('doran', true)).toBe(true);
    expect(r.n.setCompanion('sena', true)).toBe(false);
    expect(r.n.companions()).toEqual(['mira', 'doran']);
    r.t.player.pos = { x: 60, y: 0, z: 40 };
    for (let i = 0; i < 400; i++) r.t.w.civ.villagers.update(0.5);
    const mira = r.t.w.civ.villagers.get(r.ids.mira!)!;
    expect(Math.hypot(mira.position.x - 60, mira.position.z - 40)).toBeLessThan(6);
    expect(r.n.activityNote('mira')).toBe('travelling with you');
  });
  it('companion choices in dialogue switch behaviour on and off', () => {
    const r = rig(25);
    r.n.startConversation(r.ids.sena!);
    expect(r.n.dialogue.view()!.node).toBe('warm');
    r.n.choose('back');
    r.n.choose('join');
    expect(r.n.isCompanion('sena')).toBe(true);
    r.n.choose('leave');
    expect(r.n.isCompanion('sena')).toBe(false);
  });
  it('companions survive a world save and load', () => {
    const r = rig(25);
    r.n.setCompanion('taven', true);
    const save = JSON.parse(JSON.stringify(r.t.w.serialize()));
    const r2 = rig(25);
    r2.t.w.deserialize(save);
    expect(r2.n.isCompanion('taven')).toBe(true);
  });
  it('characters keep distinct routines and hungry ones ignore them', () => {
    const r = rig();
    r.hour.v = 19;
    r.t.player.pos = { x: 500, y: 0, z: 500 };
    for (let i = 0; i < 300; i++) r.t.w.civ.villagers.update(0.5);
    const doran = r.t.w.civ.villagers.get(r.ids.doran!)!;
    expect(Math.hypot(doran.position.x, doran.position.z)).toBeLessThan(6);
    expect(r.n.activityNote('doran', 19)).toMatch(/fire/);
    expect(r.n.activityNote('taven', 22)).toMatch(/watch/);
    expect(r.n.activityNote('taven', 12)).toBeNull();
    const mira = r.t.w.civ.villagers.get(r.ids.mira!)!;
    mira.position = { x: 40, y: 0, z: 40 }; mira.needs.hunger = 5; r.t.stockpile.add('food', 5);
    r.t.w.civ.villagers.update(0.5);
    expect(mira.activity?.data?.directive).not.toBe(1);
  });
  it('a companion who is no longer in the settlement cannot be recruited (no stuck state)', () => {
    const r = rig(25, ['mira']);
    expect(r.n.setCompanion('taven', true)).toBe(false);
    r.t.w.civ.villagers.removeVillager(r.ids.mira!);
    expect(r.n.setCompanion('mira', true)).toBe(false);
  });
});

describe('relationship milestones and encounters', () => {
  it('milestones fire once per level and announce themselves', () => {
    const r = rig();
    r.t.w.civ.villagers.relationships.adjust(PLAYER_ID, r.ids.mira!, 10, 35);
    r.n.checkMilestones(); r.n.checkMilestones();
    expect(r.t.w.story.hasFlag('bond_mira_acquaintance')).toBe(true);
    expect(r.t.w.story.hasFlag('bond_mira_confidant')).toBe(true);
    expect(r.t.w.story.hasFlag('bond_mira_devoted')).toBe(false);
    expect(r.announced.filter((x) => x === 'Mira')).toHaveLength(2);
  });
  it('trust-gated dialogue opens as the bond grows', () => {
    const r = rig();
    r.n.startConversation(r.ids.mira!);
    expect(r.n.dialogue.view()!.node).toBe('first');
    r.n.endConversation();
    r.t.w.civ.villagers.relationships.adjust(PLAYER_ID, r.ids.mira!, 20, 35);
    expect(r.n.startConversation(r.ids.mira!)!.node).toBe('close');
  });
  it('encounters fire once when conditions hold and persist across save and load', () => {
    const r = rig();
    expect(r.n.dailyTick()).toEqual([]);
    r.t.w.story.setFlag('revived_3');
    r.t.w.advanceDay();
    expect(r.n.dailyTick()).toContain('first_morning_song');
    r.t.w.advanceDay();
    expect(r.n.dailyTick()).not.toContain('first_morning_song');
    const saved = JSON.parse(JSON.stringify(r.n.serialize()));
    const r2 = rig();
    r2.n.deserialize(saved);
    r2.t.w.story.setFlag('revived_3');
    r2.t.w.advanceDay();
    expect(r2.n.dailyTick()).not.toContain('first_morning_song');
    expect(r2.n.encounterDone('first_morning_song')).toBe(true);
  });
  it('rejects a narrative save from an unknown version', () => {
    const r = rig();
    expect(() => r.n.deserialize({ version: 3 } as never)).toThrow(/Unsupported/);
  });
});

describe('character arcs, mystery and side missions', () => {
  const unlockTaven = (r: Rig) => { r.t.w.civ.villagers.relationships.adjust(PLAYER_ID, r.ids.taven!, 20, 20); r.t.w.quests.refresh(); };

  it('Taven’s arc opens with trust, needs real materials, and the choice has lasting effects', () => {
    const r = rig();
    expect(r.t.w.quests.get('arc_taven_watch')).toBeUndefined();
    unlockTaven(r);
    expect(r.t.w.quests.get('arc_taven_watch')!.status).toBe('available');
    expect(r.t.w.acceptQuest('arc_taven_watch')).toBe(true);
    r.t.w.story.discoverSite('wardens_watchtower'); r.t.w.quests.evaluate();
    expect(r.t.w.quests.get('arc_taven_watch')!.stageId).toBe('beacon');
    r.t.stockpile.add('wood', 12); r.t.stockpile.add('tools', 2); r.t.w.quests.evaluate();
    expect(stock(r, 'wood')).toBe(2);
    expect(stock(r, 'tools')).toBe(0);
    expect(r.t.w.chooseQuest('arc_taven_watch', 'stay').ok).toBe(true);
    expect(r.t.w.story.hasFlag('taven_settled')).toBe(true);
    expect(stock(r, 'signal_flare')).toBe(2);
    for (let i = 0; i < 3; i++) { r.t.w.quests.evaluate(); r.t.w.advanceDay(); }
    expect(stock(r, 'signal_flare')).toBe(2);
    expect(r.t.w.quests.isDone('arc_taven_watch')).toBe(true);
    expect(r.n.startConversation(r.ids.taven!)!.node).toBe('settled');
  });
  it('the alternative ending of Taven’s arc leads somewhere different', () => {
    const r = rig();
    unlockTaven(r); r.t.w.acceptQuest('arc_taven_watch');
    r.t.w.story.discoverSite('wardens_watchtower'); r.t.stockpile.add('wood', 10); r.t.stockpile.add('tools', 2); r.t.w.quests.evaluate();
    r.t.w.chooseQuest('arc_taven_watch', 'return');
    expect(r.t.w.story.hasFlag('taven_settled')).toBe(false);
    expect(r.n.startConversation(r.ids.taven!)!.node).toBe('returned');
    expect(r.t.w.quests.outcomeOf('arc_taven_watch')).toBe('returned');
  });
  it('Sena’s arc needs a real Windward trade and its choice changes tribe standing', () => {
    const r = rig();
    r.t.w.civ.villagers.relationships.adjust(PLAYER_ID, r.ids.sena!, 20, 20); r.t.w.quests.refresh();
    r.t.w.acceptQuest('arc_sena_star_road');
    r.t.w.story.discoverSite('lanternfall_pier'); r.t.w.quests.evaluate();
    expect(r.t.w.quests.get('arc_sena_star_road')!.stageId).toBe('trade');
    r.t.w.quests.onEvent('trade:completed', { tribeId: 'sylvan' });
    expect(r.t.w.quests.get('arc_sena_star_road')!.stageId).toBe('trade');
    r.t.w.quests.onEvent('trade:completed', { tribeId: 'windward' });
    expect(r.t.w.quests.get('arc_sena_star_road')!.awaitingChoice).toBe(true);
    const before = r.t.w.view.standing('windward').affinity;
    r.t.w.chooseQuest('arc_sena_star_road', 'share');
    expect(r.t.w.view.standing('windward').affinity).toBeGreaterThan(before);
    expect(r.t.w.story.hasFlag('sena_shared_charts')).toBe(true);
    expect(r.n.startConversation(r.ids.sena!)!.node).toBe('shared');
  });
  it('Kairo’s thread starts at the Humming Stone, advances through two places, and the choice reaches other characters', () => {
    const r = rig();
    expect(r.t.w.quests.get('arc_kairo_cairn')).toBeUndefined();
    r.t.w.story.setFlag('found_hearthstone'); r.t.w.quests.refresh();
    expect(r.t.w.quests.get('arc_kairo_cairn')!.status).toBe('active');
    r.t.w.story.discoverSite('travellers_cairn'); r.t.w.quests.evaluate();
    r.t.w.story.discoverSite('sleepers_ring'); r.t.w.quests.evaluate();
    expect(r.t.w.quests.get('arc_kairo_cairn')!.awaitingChoice).toBe(true);
    expect(r.t.w.story.hasLore('kairo_memory_ring')).toBe(true);
    const mira = trustOf(r, 'mira');
    r.t.w.chooseQuest('arc_kairo_cairn', 'keep');
    expect(trustOf(r, 'mira')).toBeGreaterThan(mira);
    expect(r.t.w.story.hasFlag('kairo_kept_memory')).toBe(true);
  });
  it('The Seven Silences completes only after all seven places are found, and cannot be skipped', () => {
    const r = rig();
    r.t.w.story.setFlag('found_hearthstone'); r.t.w.quests.refresh(); r.t.w.acceptQuest('mystery_seven_silences');
    for (const s of ['travellers_cairn', 'wardens_watchtower', 'lanternfall_pier']) r.t.w.story.discoverSite(s);
    r.t.w.quests.evaluate();
    expect(r.t.w.quests.get('mystery_seven_silences')!.stageId).toBe('far');
    for (const s of ['drowned_archive', 'sleepers_ring', 'herbwife_hut']) r.t.w.story.discoverSite(s);
    r.t.w.quests.evaluate();
    expect(r.t.w.quests.get('mystery_seven_silences')!.stageId).toBe('far');
    r.t.w.story.discoverSite('last_wardens_camp'); r.t.w.quests.evaluate();
    expect(r.t.w.quests.get('mystery_seven_silences')!.awaitingChoice).toBe(true);
    expect(r.t.w.story.hasLore('seven_silences')).toBe(true);
    r.t.w.chooseQuest('mystery_seven_silences', 'chronicle');
    expect(stock(r, 'relic')).toBe(1);
    r.t.w.advanceDay();
    expect(r.n.dailyTick()).toContain('silences_witnessed');
    expect(r.t.w.story.hasLore('meridian_bridge')).toBe(true);
  });
  it('the hidden Drowned Archive stays hidden until the Humming Stone is found', () => {
    const r = rig();
    expect(r.t.w.story.isHidden('drowned_archive')).toBe(true);
    expect(r.t.w.story.discoverSite('drowned_archive')).toBe(false);
    r.t.w.story.setFlag('found_hearthstone');
    expect(r.t.w.story.discoverSite('drowned_archive')).toBe(true);
  });
  it('quest and narrative state survive a full world save and load; completed arcs stay completed', () => {
    const r = rig();
    unlockTaven(r); r.t.w.acceptQuest('arc_taven_watch');
    r.t.w.story.discoverSite('wardens_watchtower'); r.t.stockpile.add('wood', 10); r.t.stockpile.add('tools', 2); r.t.w.quests.evaluate();
    r.t.w.chooseQuest('arc_taven_watch', 'stay');
    const world = JSON.parse(JSON.stringify(r.t.w.serialize())), narr = JSON.parse(JSON.stringify(r.n.serialize()));
    const r2 = rig();
    r2.t.w.deserialize(world); r2.n.deserialize(narr);
    expect(r2.t.w.quests.isDone('arc_taven_watch')).toBe(true);
    expect(r2.t.w.story.hasFlag('taven_settled')).toBe(true);
    for (let i = 0; i < 3; i++) r2.t.w.advanceDay();
    expect(r2.t.stockpile.count('signal_flare')).toBe(0); // reward was paid in the first world, not repaid after loading
  });
  it('older saves without the new quests still load; new content becomes available afterwards', () => {
    const r = rig();
    r.t.w.story.setFlag('found_hearthstone'); r.t.w.quests.refresh();
    const save = JSON.parse(JSON.stringify(r.t.w.serialize()));
    save.quests.instances = save.quests.instances.filter((i: { defId: string }) => !i.defId.startsWith('arc_') && !i.defId.startsWith('mystery_') && !i.defId.startsWith('side_'));
    const r2 = rig();
    expect(() => r2.t.w.deserialize(save)).not.toThrow();
    expect(r2.t.w.quests.get('arc_kairo_cairn')!.status).toBe('active');
    expect(r2.t.w.quests.get('mystery_seven_silences')!.status).toBe('available');
  });
  it('quest effects aimed at a missing character are harmless (no crash, no stuck quest)', () => {
    const r = rig(0, []);
    r.t.w.story.setFlag('found_hearthstone'); r.t.w.quests.refresh();
    r.t.w.story.discoverSite('travellers_cairn'); r.t.w.story.discoverSite('sleepers_ring'); r.t.w.quests.evaluate();
    expect(() => r.t.w.chooseQuest('arc_kairo_cairn', 'keep')).not.toThrow();
    expect(r.t.w.quests.isDone('arc_kairo_cairn')).toBe(true);
  });
});

describe('integration with the real world engine', () => {
  it('the world still advances days and quests with the narrative layer attached', () => {
    const r = rig(15);
    r.t.days(3);
    expect(r.t.w.civ.day).toBeGreaterThanOrEqual(3);
    expect(r.t.w.quests.list().length).toBeGreaterThan(0);
    expect(r.t.w instanceof WorldSystem).toBe(true);
  });
});
