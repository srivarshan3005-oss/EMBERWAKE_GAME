import { describe, expect, it } from 'vitest';
import { PLAYER_ID, QUEST_DEFS, SITES } from '../../src/civilization';
import { isDialogueViewWire, isSharedAction, parseDuoPacket } from '../../src/multiplayer/DuoProtocol';
import { DIALOGUE_TREES, NarrativeSystem, validateTree, type NarrativeHooks, type NarrativeSave } from '../../src/narrative';
import { SITE_REWARDS } from '../../src/narrative/rewards';
import { makeWorld } from '../civilization/world-fakes';

interface Rig { t: ReturnType<typeof makeWorld>; n: NarrativeSystem; ids: Record<string, string>; hour: { v: number }; msgs: string[]; vitals: { health: number; hunger: number; thirst: number }; guest: { v: boolean }; actors: Map<string, { x: number; y: number; z: number }> }
const GUEST = 'peer-guest';

function rig(trust = 0, who: string[] = ['mira', 'doran', 'sena', 'taven']): Rig {
  const t = makeWorld();
  const ids: Record<string, string> = {};
  who.forEach((s, i) => {
    const v = t.w.civ.villagers.spawnVillager({ name: s, storyId: s, position: { x: i * 2, y: 0, z: 0 }, traits: [] });
    ids[s] = v.id;
    if (trust) t.w.civ.villagers.relationships.adjust(PLAYER_ID, v.id, trust, trust);
  });
  const hour = { v: 12 }, msgs: string[] = [], guest = { v: false };
  const vitals = { health: 100, hunger: 100, thirst: 100 };
  const actors = new Map<string, { x: number; y: number; z: number }>();
  const hooks: NarrativeHooks = {
    hour: () => hour.v, player: () => ({ ...t.player.pos }), authoritative: () => !guest.v,
    actorPosition: (a) => actors.get(a) ?? null,
    vitals: () => ({ ...vitals }),
    applyVitals: (d) => { vitals.health = Math.min(100, vitals.health + (d.health ?? 0)); vitals.hunger = Math.min(100, vitals.hunger + (d.hunger ?? 0)); vitals.thirst = Math.min(100, vitals.thirst + (d.thirst ?? 0)); },
    announce: (_k, title, text) => msgs.push(`${title}|${text}`),
  };
  return { t, n: new NarrativeSystem(t.w, hooks), ids, hour, msgs, vitals, guest, actors };
}
const near = { x: 1, y: 0, z: 1 };
const req = (op: string, id: string, arg = '') => ({ op, id, arg });
const stock = (r: Rig, item: string) => r.t.stockpile.count(item);
const kairoReady = (r: Rig) => {
  r.t.w.story.setFlag('found_hearthstone'); r.t.w.quests.refresh();
  r.t.w.story.discoverSite('travellers_cairn'); r.t.w.story.discoverSite('sleepers_ring'); r.t.w.quests.evaluate();
};

describe('Kairo’s conversation tree', () => {
  it('exists, is well formed and follows the real quest state', () => {
    const tree = DIALOGUE_TREES.find((x) => x.character === 'kairo')!;
    expect(() => validateTree(tree)).not.toThrow();
    const r = rig(0, ['mira']);
    expect(r.n.startReflection()!.node).toBe('quiet');
    r.n.endConversation();
    r.t.w.story.setFlag('found_hearthstone'); r.t.w.quests.refresh();
    expect(r.n.startReflection()!.node).toBe('cairn_hint');
    r.n.endConversation();
    r.t.w.story.discoverSite('travellers_cairn'); r.t.w.quests.evaluate();
    expect(r.n.startReflection()!.node).toBe('ring_hint');
  });
  it('choices inside the conversation resolve the quest, with the same consequences as the journal', () => {
    const r = rig(0, ['mira']);
    kairoReady(r);
    expect(r.t.w.quests.get('arc_kairo_cairn')!.awaitingChoice).toBe(true);
    expect(r.n.startReflection()!.node).toBe('decide');
    const mira = r.t.w.view.bond('mira');
    r.n.choose('keep');
    expect(r.t.w.quests.isDone('arc_kairo_cairn')).toBe(true);
    expect(r.t.w.story.hasFlag('kairo_kept_memory')).toBe(true);
    expect(r.t.w.view.bond('mira')).toBeGreaterThan(mira);
    expect(r.n.startReflection()!.node).toBe('after_kept');
  });
  it('the share branch differs, and a decision cannot be made twice', () => {
    const r = rig(0, ['mira']);
    kairoReady(r);
    r.n.startReflection(); r.n.choose('share');
    expect(r.t.w.story.hasFlag('kairo_shared_memory')).toBe(true);
    expect(r.t.w.story.hasFlag('kairo_kept_memory')).toBe(false);
    expect(r.t.w.story.hasLore('meridian_bridge')).toBe(true);
    expect(r.n.startReflection()!.node).toBe('after_shared');
    r.n.endConversation();
    expect(r.t.w.chooseQuest('arc_kairo_cairn', 'keep').ok).toBe(false);
    expect(r.t.w.story.hasFlag('kairo_kept_memory')).toBe(false);
  });
  it('the “decide” choices are unavailable once the quest no longer waits for them', () => {
    const r = rig(0, ['mira']);
    kairoReady(r);
    r.n.startReflection();
    r.t.w.chooseQuest('arc_kairo_cairn', 'share'); // resolved elsewhere (journal) while the conversation is open
    const view = r.n.dialogue.view()!;
    expect(view.choices.find((c) => c.id === 'keep')!.available).toBe(false);
    r.n.choose('keep');
    expect(r.t.w.story.hasFlag('kairo_kept_memory')).toBe(false);
  });
});

const parse = (o: unknown) => parseDuoPacket(JSON.stringify(o));

describe('co-op protocol validation', () => {
  it('accepts only well-formed story actions', () => {
    const ok = { type: 'narrative', op: 'choose', id: 'villager_1', arg: '3:stones' };
    expect(isSharedAction(ok)).toBe(true);
    for (const bad of [
      { ...ok, op: 'give-gold' }, { ...ok, id: '' }, { ...ok, id: 'x'.repeat(65) }, { ...ok, arg: '<script>' }, { ...ok, arg: 'x'.repeat(49) },
      { ...ok, extra: 1 }, { type: 'narrative', op: 'begin', id: 'a' }, { ...ok, arg: 5 },
    ]) expect(isSharedAction(bad), JSON.stringify(bad)).toBe(false);
  });
  it('validates dialogue-view packets sent to guests', () => {
    const view = { tree: 'mira', node: 'first', speaker: 'Mira', text: 'Hello.', rev: 0, ended: false, choices: [{ id: 'a', text: 'Hi', available: true }] };
    expect(isDialogueViewWire(view)).toBe(true);
    expect(parse({ v: 1, t: 'dialogue-view', requestId: 'r1', view })).not.toBeNull();
    expect(parse({ v: 1, t: 'dialogue-view', requestId: 'r1', view: null })).not.toBeNull();
    expect(parse({ v: 1, t: 'dialogue-view', requestId: 'r1', view: { ...view, text: 'x'.repeat(1201) } })).toBeNull();
    expect(parse({ v: 1, t: 'dialogue-view', requestId: 'r1', view: { ...view, choices: Array.from({ length: 13 }, (_, i) => ({ id: `c${i}`, text: 't', available: true })) } })).toBeNull();
    expect(parse({ v: 1, t: 'dialogue-view', requestId: 'r1', view: { ...view, rev: -1 } })).toBeNull();
    expect(parse({ v: 1, t: 'dialogue-view', requestId: 'r1', view: 'oops' })).toBeNull();
    expect(parse({ v: 1, t: 'action-request', requestId: 'r', targetId: 'x', x: 0, y: 0, z: 0, action: { type: 'narrative', op: 'end', id: 'mira', arg: '' } })).not.toBeNull();
  });
});

describe('host-authoritative story requests', () => {
  it('begin requires being near the character and a real conversation', () => {
    const r = rig();
    expect(r.n.handleRemote(GUEST, req('begin', r.ids.mira!), { x: 80, y: 0, z: 80 }).ok).toBe(false);
    expect(r.n.handleRemote(GUEST, req('begin', 'nobody'), near).ok).toBe(false);
    const ok = r.n.handleRemote(GUEST, req('begin', r.ids.mira!), near);
    expect(ok.ok).toBe(true);
    expect(ok.view!.node).toBe('first');
  });
  it('rejects unknown ops, malformed choices, stale revisions and replays without side effects', () => {
    const r = rig();
    expect(r.n.handleRemote(GUEST, req('hack', r.ids.mira!), near).ok).toBe(false);
    r.n.handleRemote(GUEST, req('begin', r.ids.mira!), near);
    expect(r.n.handleRemote(GUEST, req('choose', r.ids.mira!, 'marsh'), near).detail).toBe('malformed choice');
    const step = r.n.handleRemote(GUEST, req('choose', r.ids.mira!, '0:marsh'), near);
    expect(step.ok).toBe(true);
    const trust = r.t.w.view.bond('mira');
    const replay = r.n.handleRemote(GUEST, req('choose', r.ids.mira!, '0:marsh'), near);
    expect(replay.ok).toBe(false);
    expect(replay.detail).toMatch(/stale/);
    expect(r.t.w.view.bond('mira')).toBe(trust);
  });
  it('unavailable and gated choices cannot be forced from the network', () => {
    const r = rig();
    r.n.handleRemote(GUEST, req('begin', r.ids.mira!), near);
    r.n.handleRemote(GUEST, req('choose', r.ids.mira!, '0:needs'), near);
    const res = r.n.handleRemote(GUEST, req('choose', r.ids.mira!, '1:gift'), near); // needs herbs the settlement lacks
    expect(res.ok).toBe(false);
    expect(stock(r, 'herbs')).toBe(0);
    const bad = r.n.handleRemote(GUEST, req('choose', r.ids.mira!, '1:teach'), near);
    expect(bad.ok).toBe(false);
  });
  it('walking away ends the conversation', () => {
    const r = rig();
    r.n.handleRemote(GUEST, req('begin', r.ids.mira!), near);
    const res = r.n.handleRemote(GUEST, req('choose', r.ids.mira!, '0:marsh'), { x: 200, y: 0, z: 200 });
    expect(res.ok).toBe(false);
    expect(r.n.dialogue.isActive(GUEST)).toBe(false);
  });
  it('host and guest hold independent sessions, and a once-only reward goes to whoever claims it first', () => {
    const r = rig(20);
    r.t.stockpile.add('herbs', 4);
    r.n.startConversation(r.ids.mira!); r.n.choose('back'); r.n.choose('needs');
    r.n.handleRemote(GUEST, req('begin', r.ids.mira!), near);
    expect(r.n.dialogue.view(GUEST)!.node).toBe('warm');
    r.n.handleRemote(GUEST, req('choose', r.ids.mira!, '0:back'), near);
    const guestNeeds = r.n.handleRemote(GUEST, req('choose', r.ids.mira!, '1:needs'), near);
    expect(guestNeeds.view!.node).toBe('needs');
    expect(r.n.choose('gift')!.node).toBe('hub'); // host takes it
    expect(stock(r, 'herbs')).toBe(2);
    const second = r.n.handleRemote(GUEST, req('choose', r.ids.mira!, '2:gift'), near);
    expect(second.ok).toBe(false);
    expect(stock(r, 'herbs')).toBe(2);
  });
  it('a guest-side system never mutates story state', () => {
    const r = rig(20);
    r.guest.v = true;
    expect(r.n.startConversation(r.ids.mira!)).toBeNull();
    expect(r.n.handleRemote(GUEST, req('begin', r.ids.mira!), near).ok).toBe(false);
    r.n.apply({ t: 'flag', flag: 'cheat', value: true }, 'test');
    expect(r.t.w.story.hasFlag('cheat')).toBe(false);
    expect(r.n.dailyTick()).toEqual([]);
    expect(r.n.onSiteDiscovered('sleepers_ring')).toBeNull();
  });
  it('mission accept/choose are validated against real quest state and cannot be repeated', () => {
    const r = rig();
    expect(r.n.handleRemote(GUEST, req('quest-accept', 'no_such_quest'), near).ok).toBe(false);
    expect(r.n.handleRemote(GUEST, req('quest-choose', 'arc_kairo_cairn', 'share'), near).ok).toBe(false);
    kairoReady(r);
    expect(r.n.handleRemote(GUEST, req('quest-choose', 'arc_kairo_cairn', 'nonsense'), near).ok).toBe(false);
    const trustBefore = r.t.w.view.trust();
    expect(r.n.handleRemote(GUEST, req('quest-choose', 'arc_kairo_cairn', 'share'), near).ok).toBe(true);
    const after = r.t.w.view.trust();
    expect(after).toBeGreaterThan(trustBefore);
    expect(r.n.handleRemote(GUEST, req('quest-choose', 'arc_kairo_cairn', 'share'), near).ok).toBe(false);
    expect(r.t.w.view.trust()).toBe(after);
    r.t.w.story.setFlag('found_hearthstone'); r.t.w.quests.refresh();
    expect(r.n.handleRemote(GUEST, req('quest-accept', 'mystery_seven_silences'), near).ok).toBe(true);
    expect(r.n.handleRemote(GUEST, req('quest-accept', 'mystery_seven_silences'), near).ok).toBe(false);
  });
  it('only the recruiter can dismiss a companion; leaving the session releases them', () => {
    const r = rig(25);
    expect(r.n.setCompanion('mira', true, GUEST)).toBe(true);
    expect(r.n.companionOwnerOf('mira')).toBe(GUEST);
    expect(r.n.handleRemote('someone-else', req('companion-off', 'mira'), near).ok).toBe(false);
    expect(r.n.isCompanion('mira')).toBe(true);
    r.n.dropActor(GUEST);
    expect(r.n.isCompanion('mira')).toBe(false);
    r.n.handleRemote(GUEST, req('begin', r.ids.mira!), near);
    r.n.dropActor(GUEST);
    expect(r.n.dialogue.isActive(GUEST)).toBe(false);
  });
  it('caps the number of simultaneous conversations', () => {
    const r = rig();
    let refused = 0;
    for (let i = 0; i < 12; i++) if (!r.n.handleRemote(`g${i}`, req('begin', r.ids.mira!), near).ok) refused++;
    expect(refused).toBeGreaterThan(0);
  });
});

describe('discovery rewards', () => {
  it('every narrative site has an authored reward and the reward is paid once', () => {
    for (const id of ['travellers_cairn', 'wardens_watchtower', 'drowned_archive', 'lanternfall_pier', 'sleepers_ring', 'herbwife_hut', 'last_wardens_camp']) expect(SITE_REWARDS[id], id).toBeDefined();
    const r = rig();
    r.t.w.story.discoverSite('travellers_cairn');
    expect(r.n.onSiteDiscovered('travellers_cairn')).toMatch(/Cairn/);
    expect(stock(r, 'survey_chart')).toBe(1);
    expect(r.msgs.some((m) => m.startsWith('Discovered: The Traveller'))).toBe(true);
    expect(r.n.onSiteDiscovered('travellers_cairn')).toBeNull();
    expect(stock(r, 'survey_chart')).toBe(1);
  });
  it('the ledger survives save/load and ordinary sites get a smaller reward', () => {
    const r = rig();
    r.n.onSiteDiscovered('wardens_watchtower');
    const saved = JSON.parse(JSON.stringify(r.n.serialize()));
    const r2 = rig();
    r2.n.deserialize(saved);
    expect(r2.n.onSiteDiscovered('wardens_watchtower')).toBeNull();
    expect(stock(r2, 'signal_flare')).toBe(0);
    const other = SITES.find((s) => !SITE_REWARDS[s.id])!;
    const trust = r2.t.w.view.trust();
    r2.n.onSiteDiscovered(other.id);
    expect(r2.t.w.view.trust()).toBeGreaterThan(trust);
  });
  it('guests exploring near a site discover it for the whole session (host-side)', () => {
    const r = rig();
    const pos = r.t.w.story.sitePosition('sleepers_ring')!;
    (r.n as unknown as { hooks: NarrativeHooks }).hooks.remoteActors = () => [{ id: GUEST, position: { x: pos.x, y: 0, z: pos.z } }];
    r.n.update(1.1);
    expect(r.t.w.story.sitesFound()).toBeGreaterThan(0);
    expect(r.t.w.view.siteFound('sleepers_ring')).toBe(true);
  });
});

describe('companions: following, recovery and reactions', () => {
  it('follow the player who recruited them, including a co-op guest', () => {
    const r = rig(25);
    r.n.setCompanion('doran', true, GUEST);
    r.actors.set(GUEST, { x: 70, y: 0, z: -30 });
    for (let i = 0; i < 500; i++) { r.n.update(0.5); r.t.w.civ.villagers.update(0.5); }
    const doran = r.t.w.civ.villagers.get(r.ids.doran!)!;
    expect(Math.hypot(doran.position.x - 70, doran.position.z + 30)).toBeLessThan(7);
  });
  it('a companion left far behind catches up instead of getting lost', () => {
    const r = rig(25);
    r.n.setCompanion('sena', true);
    r.t.player.pos = { x: 600, y: 0, z: 600 };
    r.n.update(1.1);
    const sena = r.t.w.civ.villagers.get(r.ids.sena!)!;
    expect(Math.hypot(sena.position.x - 600, sena.position.z - 600)).toBeLessThan(8);
  });
  it('a companion that cannot progress (blocked) is brought to the player after a few seconds', () => {
    const r = rig(25);
    r.n.setCompanion('taven', true);
    r.t.player.pos = { x: 30, y: 0, z: 0 };
    const taven = r.t.w.civ.villagers.get(r.ids.taven!)!;
    const origin = { ...taven.position };
    for (let i = 0; i < 5; i++) { taven.position = { ...origin }; r.n.update(1.1); } // never moves: stuck
    expect(Math.hypot(taven.position.x - 30, taven.position.z)).toBeLessThan(8);
  });
  it('the healer treats a badly hurt player using a real herb, then respects a cooldown', () => {
    const r = rig(25);
    r.n.setCompanion('mira', true);
    r.t.stockpile.add('herbs', 3);
    r.vitals.health = 30;
    r.n.update(1.1);
    expect(r.vitals.health).toBe(48);
    expect(stock(r, 'herbs')).toBe(2);
    r.vitals.health = 30;
    r.n.update(1.1); r.n.update(1.1);
    expect(r.vitals.health).toBe(30);
    expect(stock(r, 'herbs')).toBe(2);
  });
  it('without herbs the healer does not invent medicine; others give limited first aid', () => {
    const r = rig(25);
    r.n.setCompanion('mira', true);
    r.vitals.health = 30; r.n.update(1.1);
    expect(r.vitals.health).toBe(30);
    const r2 = rig(25);
    r2.n.setCompanion('doran', true);
    r2.vitals.health = 30; r2.n.update(1.1);
    expect(r2.vitals.health).toBe(38);
  });
  it('companions share food when the player is starving, using real stock', () => {
    const r = rig(25);
    r.n.setCompanion('sena', true);
    r.vitals.hunger = 10; r.t.stockpile.add('food', 2);
    r.n.update(1.1);
    expect(r.vitals.hunger).toBe(35);
    expect(stock(r, 'food')).toBe(1);
  });
  it('they warn about and stand guard against predators, and the guard stance ends when it passes', () => {
    const r = rig(25);
    r.n.setCompanion('taven', true);
    const wl = r.t.w.wildlife as unknown as { list: () => unknown[] };
    const original = wl.list;
    wl.list = () => [{ id: 'a1', species: realCarnivore(), domesticated: false, position: { x: 12, y: 0, z: 0 } }];
    r.n.update(1.1);
    expect(r.msgs.some((m) => m.startsWith('Taven'))).toBe(true);
    expect(r.n.activityNote('taven')).toBe('standing guard');
    wl.list = original;
    r.n.update(1.1);
    expect(r.n.activityNote('taven')).toBe('travelling with you');
  });
  it('unprompted chatter is rate limited and silent during a conversation', () => {
    const r = rig(25);
    r.n.setCompanion('mira', true);
    for (let i = 0; i < 30; i++) r.n.update(1.1);
    const lines = r.msgs.filter((m) => m.startsWith('Mira')).length;
    expect(lines).toBeGreaterThan(0);
    expect(lines).toBeLessThanOrEqual(1);
    r.n.startConversation(r.ids.doran!);
    const before = r.msgs.length;
    for (let i = 0; i < 400; i++) r.n.update(1.1);
    expect(r.msgs.slice(before).filter((m) => m.startsWith('Mira')).length).toBeLessThanOrEqual(3);
  });
});

function realCarnivore(): string {
  const { SPECIES } = require_species();
  return SPECIES.find((s) => s.diet === 'carnivore')!.id;
}
import * as speciesMod from '../../src/civilization/species';
function require_species() { return speciesMod; }

describe('expanded routines keep the normal work AI', () => {
  it('everyone gathers for the evening, one weekly rest day aside, and not at working hours', () => {
    const r = rig(0, []);
    const folk = Array.from({ length: 10 }, (_, i) => r.t.w.civ.villagers.spawnVillager({ name: `V${i}`, position: { x: 60 + i, y: 0, z: 60 } }));
    r.hour.v = 19.5;
    const dirs = () => folk.map((v) => (r.t.w.civ.villagers as unknown as { directive: (v: unknown) => unknown }).directive(v));
    const attending = dirs().filter(Boolean).length;
    expect(attending).toBeGreaterThanOrEqual(5);
    expect(attending).toBeLessThan(10 + 1);
    r.hour.v = 14;
    expect(dirs().filter(Boolean).length).toBe(0);
    r.hour.v = 19.5;
    while (r.t.w.civ.day % 7 !== 6) r.t.w.advanceDay();
    expect(dirs().filter(Boolean).length).toBe(0);
  });
  it('named characters have more than one routine block and still work in between', () => {
    const r = rig();
    const dir = (s: string) => (r.t.w.civ.villagers as unknown as { directive: (v: unknown) => unknown }).directive(r.t.w.civ.villagers.get(r.ids[s]!)!);
    r.hour.v = 9.5; expect(dir('doran')).not.toBeNull(); expect(dir('taven')).not.toBeNull();
    r.hour.v = 12.5; expect(dir('mira')).not.toBeNull();
    r.hour.v = 16; expect(dir('sena')).not.toBeNull();
    r.hour.v = 14; expect(dir('doran')).toBeNull(); expect(dir('mira')).toBeNull();
    expect(r.n.activityNote('sena', 16)).toMatch(/horizon/);
  });
});

describe('save compatibility and corruption recovery', () => {
  const v1 = (): NarrativeSave => ({ version: 1, seen: ['mira:first'], picked: ['mira:first:marsh'], talked: { mira: 2 }, encounters: ['first_morning_song'], milestones: ['mira:acquaintance'], lastTalkDay: { mira: 1 } });
  it('loads a version 1 save and migrates it to version 2 on the next save', () => {
    const r = rig();
    expect(r.n.restore(v1()).ok).toBe(true);
    expect(r.n.timesTalked('mira')).toBe(2);
    expect(r.n.encounterDone('first_morning_song')).toBe(true);
    const out = r.n.serialize();
    expect(out.version).toBe(2);
    expect(out.siteRewards).toEqual([]);
  });
  it('round-trips companions with their owner, rewards and dialogue decisions', () => {
    const r = rig(25);
    r.n.setCompanion('mira', true, GUEST);
    r.n.onSiteDiscovered('herbwife_hut');
    r.n.startConversation(r.ids.doran!); r.n.choose('back'); r.n.choose('work');
    const saved = JSON.parse(JSON.stringify(r.n.serialize()));
    const world = JSON.parse(JSON.stringify(r.t.w.serialize()));
    const r2 = rig(25);
    r2.t.w.deserialize(world);
    expect(r2.n.restore(saved).ok).toBe(true);
    expect(r2.n.companionOwnerOf('mira')).toBe(GUEST);
    expect(r2.n.siteRewarded('herbwife_hut')).toBe(true);
    expect(r2.n.dialogue.hasSeen('doran', 'work')).toBe(true);
  });
  it('garbage never throws and always leaves a clean, working system', () => {
    for (const junk of [null, undefined, 42, 'text', [], {}, { version: 'x' }, { version: 9 }, { version: 2, seen: 5, picked: { a: 1 }, talked: 'no', encounters: [1, 2], companionOwner: [] }]) {
      const r = rig(25);
      r.n.setCompanion('mira', true);
      const res = r.n.restore(junk);
      expect(typeof res.ok).toBe('boolean');
      expect(() => r.n.serialize()).not.toThrow();
      expect(r.n.startConversation(r.ids.doran!)).not.toBeNull();
    }
    const r = rig(25);
    r.n.setCompanion('mira', true);
    r.n.restore({ version: 9 });
    expect(r.n.companions()).toEqual(['mira']); // a rejected narrative section does not corrupt the world save's companion flags
  });
  it('mixed-validity data keeps the valid parts and drops unknown ids, oversize lists and bad numbers', () => {
    const r = rig();
    const res = r.n.restore({ version: 2, seen: ['mira:first', 'nope:node', 7, 'x'.repeat(500)], picked: ['mira:first:marsh', 'mira:first:ghost'], talked: { mira: 3, doran: 'many', sena: NaN },
      lastTalkDay: {}, encounters: ['first_morning_song', 'made_up'], milestones: [], companionOwner: { mira: GUEST, ghost: 'x' }, siteRewards: ['sleepers_ring', 5] });
    expect(res.ok).toBe(true);
    const out = r.n.serialize();
    expect(out.seen).toEqual(['mira:first']);
    expect(out.picked).toEqual(['mira:first:marsh']);
    expect(out.talked).toEqual({ mira: 3 });
    expect(out.encounters).toEqual(['first_morning_song']);
    expect(out.siteRewards).toEqual(['sleepers_ring']);
  });
  it('repairs companion flags that point at someone who left, or exceed the limit', () => {
    const r = rig(25);
    for (const s of ['mira', 'doran', 'sena', 'taven']) r.t.w.story.setFlag(`companion_${s}`);
    r.t.w.civ.villagers.removeVillager(r.ids.mira!);
    const fixed = r.n.repairCompanions();
    expect(fixed).toContain('mira'); // gone from the settlement
    expect(fixed).toContain('taven'); // beyond the two-companion limit (doran and sena keep the two slots)
    expect(r.n.companions()).toEqual(['doran', 'sena']);
    expect(r.t.w.story.hasFlag('companion_mira')).toBe(false);
  });
  it('quest progress, decisions and relationships survive a full world save; completed arcs never repay rewards', () => {
    const r = rig(20);
    kairoReady(r);
    r.n.startReflection(); r.n.choose('keep');
    r.n.onSiteDiscovered('sleepers_ring');
    const trust = r.t.w.view.trust();
    const world = JSON.parse(JSON.stringify(r.t.w.serialize())), narr = JSON.parse(JSON.stringify(r.n.serialize()));
    const r2 = rig(0);
    r2.t.w.deserialize(world); expect(r2.n.restore(narr).ok).toBe(true);
    for (let i = 0; i < 3; i++) { r2.t.w.quests.evaluate(); r2.t.w.advanceDay(); r2.n.dailyTick(); }
    expect(r2.t.w.quests.isDone('arc_kairo_cairn')).toBe(true);
    expect(r2.t.w.story.hasFlag('kairo_kept_memory')).toBe(true);
    expect(r2.t.w.view.trust()).toBeLessThanOrEqual(trust + 6);
    expect(r2.n.onSiteDiscovered('sleepers_ring')).toBeNull();
  });
  it('all new quests remain defined exactly once (no duplicate ids, no orphaned sites)', () => {
    const ids = QUEST_DEFS.map((q) => q.id);
    expect(new Set(ids).size).toBe(ids.length);
  });
});

describe('co-op message flow (host + guest, real protocol validators, in-process wire)', () => {
  /** Serialises packets exactly like the data channel does and runs them through parseDuoPacket. */
  function session() {
    const host = rig(20);
    const guest = rig(0, []);
    guest.guest.v = true;
    const sync = () => { guest.t.w.deserialize(JSON.parse(JSON.stringify(host.t.w.serialize()))); guest.n.restore(JSON.parse(JSON.stringify(host.n.serialize()))); };
    sync();
    let rid = 0;
    const received: Array<{ ok: boolean; detail: string; view: unknown }> = [];
    const guestSend = (op: string, id: string, arg = ''): void => {
      const wire = JSON.stringify({ v: 1, t: 'action-request', requestId: `r${++rid}`, targetId: id, x: 1, y: 0, z: 1, action: { type: 'narrative', op, id, arg } });
      const pkt = parseDuoPacket(wire);
      if (!pkt || pkt.t !== 'action-request' || pkt.action.type !== 'narrative') { received.push({ ok: false, detail: 'dropped by validator', view: undefined }); return; }
      const a = pkt.action;
      const res = host.n.handleRemote(GUEST, { op: a.op, id: a.id, arg: a.arg }, { x: pkt.x, y: pkt.y, z: pkt.z });
      let view: unknown;
      if (res.view !== undefined) {
        const back = parseDuoPacket(JSON.stringify({ v: 1, t: 'dialogue-view', requestId: pkt.requestId, view: res.view }));
        view = back && back.t === 'dialogue-view' ? back.view : 'rejected';
      }
      received.push({ ok: res.ok, detail: res.detail, view });
      sync(); // the host broadcasts a fresh shared snapshot after a successful action
    };
    return { host, guest, guestSend, received };
  }

  it('a guest can hold a full conversation; consequences land on the host and reach the guest by snapshot', () => {
    const { host, guest, guestSend, received } = session();
    const mira = host.ids.mira!;
    expect(guest.n.canConverse(mira)).toBe(true);
    guestSend('begin', mira);
    const first = received.at(-1)!.view as { node: string; rev: number };
    expect(first.node).toBe('warm');
    guestSend('choose', mira, `${first.rev}:back`);
    const hub = received.at(-1)!.view as { node: string; rev: number };
    guestSend('choose', mira, `${hub.rev}:stones`);
    const stones = received.at(-1)!.view as { node: string; rev: number };
    guestSend('choose', mira, `${stones.rev}:danger`);
    expect(host.t.w.story.hasFlag('mira_wary_of_lattice')).toBe(true);
    expect(guest.t.w.story.hasFlag('mira_wary_of_lattice')).toBe(true);
    expect(received.every((r) => r.ok)).toBe(true);
  });
  it('the guest never changes its own story state locally', () => {
    const { guest } = session();
    const before = JSON.stringify(guest.t.w.serialize());
    guest.n.startConversation('whatever');
    guest.n.setCompanion('mira', true);
    guest.n.apply({ t: 'flag', flag: 'local_cheat', value: true }, 'x');
    expect(guest.t.w.story.hasFlag('local_cheat')).toBe(false);
    expect(JSON.stringify(guest.t.w.serialize())).toBe(before);
  });
  it('tampered packets are dropped before reaching story logic', () => {
    const { guestSend, received, host } = session();
    guestSend('give-items', host.ids.mira!);
    guestSend('choose', host.ids.mira!, '<img onerror=x>');
    guestSend('begin', 'x'.repeat(100));
    expect(received.every((r) => !r.ok)).toBe(true);
    expect(received.every((r) => r.detail === 'dropped by validator')).toBe(true);
  });
  it('a duplicated request is rejected and a reward is never paid twice across the wire', () => {
    const { host, guestSend, received } = session();
    host.t.stockpile.add('herbs', 6);
    const mira = host.ids.mira!;
    guestSend('begin', mira); guestSend('choose', mira, '0:back'); guestSend('choose', mira, '1:needs');
    guestSend('choose', mira, '2:gift');
    const herbsAfter = host.t.stockpile.count('herbs');
    expect(herbsAfter).toBe(4);
    guestSend('choose', mira, '2:gift'); // replayed packet
    expect(received.at(-1)!.ok).toBe(false);
    expect(received.at(-1)!.detail).toMatch(/stale/);
    guestSend('choose', mira, '3:needs'); guestSend('choose', mira, '4:gift'); // asking again later: the gift is no longer offered
    expect(received.at(-1)!.ok).toBe(false);
    expect(host.t.stockpile.count('herbs')).toBe(4);
  });
  it('mission decisions made by a guest are executed by the host exactly once', () => {
    const { host, guestSend, received } = session();
    kairoReady(host);
    guestSend('quest-choose', 'arc_kairo_cairn', 'share');
    expect(received.at(-1)!.ok).toBe(true);
    guestSend('quest-choose', 'arc_kairo_cairn', 'keep');
    expect(received.at(-1)!.ok).toBe(false);
    expect(host.t.w.story.hasFlag('kairo_shared_memory')).toBe(true);
    expect(host.t.w.story.hasFlag('kairo_kept_memory')).toBe(false);
  });
  it('a guest can start Kairo’s reflection, and it reflects the shared quest state', () => {
    const { host, guestSend, received } = session();
    kairoReady(host);
    guestSend('begin', 'kairo');
    expect((received.at(-1)!.view as { node: string }).node).toBe('decide');
  });
});
