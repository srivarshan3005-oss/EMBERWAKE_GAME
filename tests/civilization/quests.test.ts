import { describe, expect, it } from 'vitest';
import { ENDINGS, LORE_BY_ID, QUEST_DEFS, QuestSystem, Rng, SITES, evalCond, type Cond, type QuestDef, type WorldQuery } from '../../src/civilization';
import { friendWith } from './civ-fakes';
import { makeWorld, names, type World } from './world-fakes';

const q = (over: Partial<WorldQuery> = {}): WorldQuery => ({
  day: () => 5, season: () => 'spring', population: () => 5, tier: () => 'hamlet', pacts: () => 1, alliances: () => 0, trust: () => 30, era: () => 2, stock: (i) => (i === 'food' ? 10 : 0),
  standing: () => ({ status: 'neutral', affinity: 10, trust: 5 }), hasFlag: (f) => f === 'x', questDone: () => false, hasLore: () => false, animals: () => 4, domesticated: () => 1,
  biodiversity: () => 0.9, sitesFound: () => 2, siteFound: () => true, regionsVisited: () => 3, fragments: () => 2, hostile: () => 0, routeSafety: () => 0.8, bond: () => 5,
  playerPosition: () => ({ x: 0, z: 0 }), sitePosition: () => ({ x: 3, z: 4 }), ...over,
});

const crew = (t: World, n = 3) => { for (let i = 0; i < n; i++) t.w.civ.villagers.spawnVillager({ position: { x: i, y: 0, z: 0 }, traits: [] }); };
const state = (t: World, id: string) => t.w.quests.get(id);
const reach = (t: World, ...ids: string[]) => { for (const id of ids) t.w.story.discoverSite(id); t.w.quests.evaluate(); };

describe('content integrity', () => {
  it('every quest, lore entry, site and ending cross-reference resolves', () => {
    const sites = new Set(SITES.map((s) => s.id));
    for (const s of SITES) for (const l of s.lore.concat(s.dig?.lore ?? [])) expect(LORE_BY_ID.has(l), `${s.id}:${l}`).toBe(true);
    const qids = new Set(QUEST_DEFS.map((d) => d.id));
    expect(qids.size).toBe(QUEST_DEFS.length);
    const checkCond = (c: Cond | undefined) => {
      if (!c) return;
      if (c.t === 'site' || c.t === 'nearSite') expect(sites.has(c.id), c.id).toBe(true);
      if (c.t === 'quest') expect(qids.has(c.id), c.id).toBe(true);
      if (c.t === 'lore') expect(LORE_BY_ID.has(c.id)).toBe(true);
      if (c.t === 'all' || c.t === 'any') c.of.forEach(checkCond);
      if (c.t === 'not') checkCond(c.c);
    };
    for (const d of QUEST_DEFS) {
      d.requires?.forEach(checkCond);
      for (const s of d.stages) {
        s.objectives.forEach((o) => checkCond(o.cond)); checkCond(s.failIf);
        for (const e of [...(s.onStart ?? []), ...(s.onComplete ?? []), ...(s.choices ?? []).flatMap((c) => c.effects)]) {
          if (e.t === 'lore') expect(LORE_BY_ID.has(e.id), `${d.id}:${e.id}`).toBe(true);
          if (e.t === 'site') expect(sites.has(e.id)).toBe(true);
        }
        for (const c of s.choices ?? []) checkCond(c.requires);
      }
    }
    for (const e of ENDINGS) expect(e.text.length).toBeGreaterThan(40);
    const chains = QUEST_DEFS.filter((d) => d.category === 'diplomacy' && d.tribe);
    expect(chains.map((d) => d.tribe).sort()).toEqual(['ashenfolk', 'greenhollow', 'rivermark', 'stoneveil', 'sylvan', 'windward']);
    expect(QUEST_DEFS.length).toBeGreaterThanOrEqual(22);
    for (const cat of ['main', 'side', 'exploration', 'survival', 'civilization', 'science', 'diplomacy', 'npc', 'wildlife']) if (cat !== 'side') expect(QUEST_DEFS.some((d) => d.category === cat), cat).toBe(true);
  });
  it('the engine rejects quests with dangling stage references', () => {
    const bad: QuestDef = { id: 'bad', title: 'b', category: 'side', summary: '', start: 'a', stages: [{ id: 'a', title: 'a', text: '', objectives: [], next: 'nowhere' }] };
    const sys = new QuestSystem({ query: q(), apply: () => undefined, events: { emit: () => undefined }, history: () => undefined }, [], new Rng(1));
    expect(() => sys.register(bad)).toThrow(/unknown stage/);
    expect(() => sys.register({ ...bad, start: 'zzz' })).toThrow(/start stage/);
  });
});

describe('conditions', () => {
  it('evaluate every kind correctly', () => {
    const w = q();
    const yes: Cond[] = [{ t: 'pop', min: 5 }, { t: 'tier', min: 'hamlet' }, { t: 'pacts', min: 1 }, { t: 'trust', min: 30 }, { t: 'era', min: 2 }, { t: 'stock', item: 'food', min: 10 }, { t: 'standing', tribe: 'sylvan', min: 10 },
      { t: 'status', tribe: 'sylvan', atLeast: 'neutral' }, { t: 'flag', flag: 'x' }, { t: 'flag', flag: 'y', not: true }, { t: 'season', is: 'spring' }, { t: 'day', min: 5 }, { t: 'quest', id: 'z', done: false },
      { t: 'animals', min: 4, max: 4 }, { t: 'domesticated', min: 1 }, { t: 'biodiversity', min: 0.9 }, { t: 'sites', min: 2 }, { t: 'site', id: 's' }, { t: 'regions', min: 3 }, { t: 'fragments', min: 2 },
      { t: 'hostile', min: 0 }, { t: 'routeSafety', tribe: 'sylvan', max: 0.8 }, { t: 'bond', story: 'mira', min: 5 }, { t: 'near', x: 3, z: 4, r: 5 }, { t: 'nearSite', id: 's' },
      { t: 'all', of: [{ t: 'pop', min: 1 }, { t: 'pop', min: 5 }] }, { t: 'any', of: [{ t: 'pop', min: 99 }, { t: 'pop', min: 5 }] }, { t: 'not', c: { t: 'pop', min: 99 } }];
    for (const c of yes) expect(evalCond(c, w), JSON.stringify(c)).toBe(true);
    const no: Cond[] = [{ t: 'tier', min: 'village' }, { t: 'status', tribe: 'sylvan', atLeast: 'friendly' }, { t: 'quest', id: 'z' }, { t: 'lore', id: 'a' }, { t: 'near', x: 100, z: 0, r: 5 }, { t: 'all', of: [{ t: 'pop', min: 5 }, { t: 'pop', min: 99 }] }];
    for (const c of no) expect(evalCond(c, w), JSON.stringify(c)).toBe(false);
    expect(evalCond({ t: 'near', x: 0, z: 0, r: 1 }, q({ playerPosition: () => null }))).toBe(false);
  });
});

describe('quest lifecycle', () => {
  it('auto-starts the main quest and sidequests; others wait to be accepted; requirements gate availability', () => {
    const t = makeWorld();
    expect(state(t, 'main_ember_road')?.status).toBe('active');
    expect(state(t, 'first_hunt')?.status).toBe('active');
    expect(state(t, 'tame_beast')).toBeUndefined();
    expect(state(t, 'tribe_sylvan_rootsong')).toBeUndefined();
    crew(t);
    t.w.quests.refresh();
    expect(state(t, 'tame_beast')?.status).toBe('available');
    expect(t.w.acceptQuest('tame_beast')).toBe(true);
    expect(t.w.acceptQuest('tame_beast')).toBe(false);
    expect(names(t.log, 'quest:available').length).toBeGreaterThan(2);
  });
  it('event objectives count matching events only', () => {
    const t = makeWorld({ seed: 2 });
    const [d1, d2] = t.w.wildlife.list().filter((a) => a.species === 'dusk_deer');
    t.w.attackAnimal(d1?.id ?? '', 1e6);
    expect(t.w.quests.get('first_hunt')?.progress.kills).toBe(1);
    t.w.signal('trade:completed', { id: 'o', tribeId: 'sylvan', lost: false, value: 1 });
    expect(t.w.quests.get('first_hunt')?.progress.kills).toBe(1);
    t.w.attackAnimal(d2?.id ?? '', 1e6);
    expect(state(t, 'first_hunt')?.status).toBe('completed');
    expect(t.stockpile.count('food')).toBe(4);
    expect(names(t.log, 'quest:reward')[0]).toMatchObject({ item: 'food', qty: 4 });
    expect(t.w.chronicle().some((h) => h.text.includes('First Hunt'))).toBe(true);
  });
  it('a journal shows objectives, progress and choices for the UI', () => {
    const t = makeWorld();
    const j = t.w.journal().find((e) => e.id === 'main_ember_road');
    expect(j).toMatchObject({ status: 'active', stage: 'camp', category: 'main' });
    expect(j?.objectives.map((o) => o.done)).toEqual([false, false]);
    crew(t); t.stockpile.add('food', 10); t.w.quests.evaluate();
    expect(t.w.journal().find((e) => e.id === 'main_ember_road')?.stage).toBe('wake_stone');
  });
  it('main quests cannot be abandoned; others can be and restarted', () => {
    const t = makeWorld(); crew(t); t.w.quests.refresh();
    expect(t.w.abandonQuest('main_ember_road')).toBe(false);
    t.w.acceptQuest('tame_beast');
    expect(t.w.abandonQuest('tame_beast')).toBe(true);
    expect(state(t, 'tame_beast')?.status).toBe('available');
  });
  it('time limits and fail conditions end quests (winter survival), success rewards the survivors', () => {
    const play = (feed: boolean) => {
      const t = makeWorld(); crew(t); t.stockpile.add('food', 200);
      for (let i = 0; i < 20; i++) t.w.advanceDay(); // day 20 = autumn
      t.w.quests.refresh();
      expect(t.w.acceptQuest('winter_survival')).toBe(true);
      t.w.quests.evaluate();
      expect(state(t, 'winter_survival')?.stageId).toBe('winter');
      for (let i = 0; i < 20; i++) { if (!feed) t.stockpile.items.set('food', 0); t.w.advanceDay(); }
      return t;
    };
    const fail = play(false);
    expect(state(fail, 'winter_survival')).toMatchObject({ status: 'failed', outcome: 'starved' });
    const ok = play(true);
    expect(state(ok, 'winter_survival')).toMatchObject({ status: 'completed' });
  });
});

describe('main storyline and endings', () => {
  function reachChoice(t: World) {
    crew(t); t.stockpile.add('food', 20);
    t.w.quests.evaluate();
    expect(state(t, 'main_ember_road')?.stageId).toBe('wake_stone');
    expect(t.w.civ.villagers.list().some((v) => v.storyId === 'mira')).toBe(true);
    reach(t, 'hearthstone_verdant');
    expect(t.w.story.hasFlag('found_hearthstone')).toBe(true);
    expect(state(t, 'main_ember_road')?.stageId).toBe('fragments');
    for (const f of ['sylvan', 'rivermark', 'greenhollow', 'windward']) t.w.story.setFlag(`frag_${f}`);
    t.w.quests.evaluate();
    expect(state(t, 'main_ember_road')?.stageId).toBe('reach');
    reach(t, 'lattice_vault_reach');
    expect(t.w.story.fragments()).toBe(4);
    expect(state(t, 'main_ember_road')?.stageId).toBe('reach');
    const dig = t.w.excavate('lattice_vault_reach', 100);
    expect(dig.complete).toBe(true);
    t.w.quests.evaluate();
    expect(state(t, 'main_ember_road')).toMatchObject({ stageId: 'choice', awaitingChoice: true });
  }
  const finish = (t: World, choice: string) => { expect(t.w.chooseQuest('main_ember_road', choice).ok).toBe(true); return t.w.ending(); };

  it('the vault is hidden until the hearthstone is found; excavation yields artifacts and lore', () => {
    const t = makeWorld();
    expect(t.w.story.discoverSite('lattice_vault_reach')).toBe(false);
    t.w.story.setFlag('found_hearthstone');
    expect(t.w.story.discoverSite('lattice_vault_reach')).toBe(true);
    expect(t.w.excavate('plains_monolith', 10).reason).toBe('notExcavatable');
    expect(t.w.excavate('lattice_vault_reach', 40)).toMatchObject({ ok: true, complete: false });
    expect(t.stockpile.count('lattice_shard')).toBe(0);
    expect(t.w.excavate('lattice_vault_reach', 60).complete).toBe(true);
    expect(t.stockpile.count('lattice_shard')).toBe(3);
    expect(t.w.story.hasLore('lattice_heart')).toBe(true);
    expect(t.w.excavate('lattice_vault_reach', 5).reason).toBe('alreadyExcavated');
  });
  it('The Rekindling needs the right era or tier; otherwise the option is closed', () => {
    const t = makeWorld({}, { era: 1 }); reachChoice(t);
    expect(t.w.chooseQuest('main_ember_road', 'rekindle').reason).toBe('requirementNotMet');
    expect(t.w.chooseQuest('main_ember_road', 'concord').reason).toBe('requirementNotMet');
    t.tech.era = 4;
    expect(finish(t, 'rekindle')?.id).toBe('rekindling');
    expect(state(t, 'main_ember_road')).toMatchObject({ status: 'completed', outcome: 'rekindle' });
    expect(names(t.log, 'story:ending')[0]).toMatchObject({ id: 'rekindling' });
    expect(t.w.civ.diplomacy.bond('stoneveil').affinity).toBeGreaterThan(0);
  });
  it('The Concord of Six needs pacts, fragments and trust', () => {
    const t = makeWorld(); reachChoice(t);
    for (const id of ['sylvan', 'rivermark', 'windward'] as const) friendWith(t.w.civ, id);
    for (const v of t.w.civ.villagers.list()) t.w.civ.villagers.relationships.adjust('player', v.id, 0, 60);
    expect(finish(t, 'concord')?.id).toBe('concord');
    expect(t.w.civ.diplomacy.bond('sylvan').affinity).toBeGreaterThan(40);
  });
  it('The Concord falls short if the world is not ready: Embers Fade', () => {
    const t = makeWorld(); reachChoice(t);
    for (const id of ['sylvan', 'rivermark', 'windward'] as const) friendWith(t.w.civ, id);
    expect(finish(t, 'concord')?.id).toBe('embers_fade'); // villagers' trust is only 0
  });
  it('The Quiet Hearth rewards a thriving ecosystem', () => {
    const t = makeWorld(); reachChoice(t);
    expect(finish(t, 'seal')?.id).toBe('quiet_hearth');
    expect(t.w.civ.diplomacy.bond('greenhollow').affinity).toBeGreaterThan(0);
  });
  it('a collapsed ecosystem turns the Quiet Hearth into Embers Fade', () => {
    const t = makeWorld({ seed: 3 }); reachChoice(t);
    for (const a of t.w.wildlife.list().filter((x) => ['ash_wolf', 'stripe_cat', 'ember_bear', 'silver_stag', 'glass_eel'].includes(x.species))) t.w.wildlife.attack(a.id, 1e6);
    expect(t.w.ecosystem().biodiversity).toBeLessThan(0.8);
    expect(finish(t, 'seal')?.id).toBe('embers_fade');
  });
  it('taking the Heart, or letting neighbours turn hostile, leads to Ashes Remembered', () => {
    const t = makeWorld(); reachChoice(t);
    expect(finish(t, 'claim')?.id).toBe('ashes_remembered');
    expect(t.w.civ.diplomacy.statusOf('sylvan')).not.toBe('unmet');
    const u = makeWorld(); reachChoice(u);
    u.w.civ.diplomacy.contact('sylvan'); u.w.civ.diplomacy.contact('ashenfolk');
    u.w.civ.diplomacy.adjust('sylvan', -80, 0); u.w.civ.diplomacy.adjust('ashenfolk', -80, 0);
    expect(finish(u, 'seal')?.id).toBe('ashes_remembered');
  });
  it('the vault study objective can be met by technology instead of excavation', () => {
    const t = makeWorld({}, { era: 3 }); crew(t); t.stockpile.add('food', 20); t.w.quests.evaluate(); reach(t, 'hearthstone_verdant');
    for (const f of ['a', 'b', 'c']) t.w.story.setFlag(`frag_${f}`);
    t.w.quests.evaluate(); reach(t, 'lattice_vault_reach');
    expect(state(t, 'main_ember_road')?.awaitingChoice).toBe(true);
  });
});

describe('tribe missions: consequences and relationships', () => {
  const ready = (t: World, ...tribes: Array<'sylvan' | 'rivermark' | 'stoneveil' | 'greenhollow' | 'ashenfolk' | 'windward'>) => {
    crew(t); t.stockpile.add('food', 20); t.w.quests.evaluate(); reach(t, 'hearthstone_verdant');
    for (const id of tribes) { t.w.civ.diplomacy.contact(id); t.w.civ.diplomacy.adjust(id, 15, 5); }
    t.w.quests.refresh();
  };
  it('missions appear only once the tribe is known and the hearthstone found', () => {
    const t = makeWorld(); crew(t); t.stockpile.add('food', 20); t.w.quests.evaluate();
    t.w.civ.diplomacy.contact('sylvan'); t.w.civ.diplomacy.adjust('sylvan', 15, 0); t.w.quests.refresh();
    expect(state(t, 'tribe_sylvan_rootsong')).toBeUndefined();
    reach(t, 'hearthstone_verdant'); t.w.quests.refresh();
    expect(state(t, 'tribe_sylvan_rootsong')?.status).toBe('available');
    expect(state(t, 'tribe_rivermark_tally')).toBeUndefined();
  });
  it('Sylvan: sharing the song raises villager trust; keeping it raises Sylvan standing more', () => {
    const play = (choice: string) => {
      const t = makeWorld(); ready(t, 'sylvan'); t.w.acceptQuest('tribe_sylvan_rootsong');
      t.stockpile.add('herbs', 8); t.w.quests.evaluate();
      expect(t.stockpile.count('herbs')).toBe(0);
      reach(t, 'rootsong_grove');
      const trust0 = t.w.civ.villagers.communityTrust(), a0 = t.w.civ.diplomacy.bond('sylvan').affinity;
      expect(t.w.chooseQuest('tribe_sylvan_rootsong', choice).ok).toBe(true);
      return { t, trust: t.w.civ.villagers.communityTrust() - trust0, aff: t.w.civ.diplomacy.bond('sylvan').affinity - a0 };
    };
    const share = play('share'), keep = play('keep');
    expect(share.t.w.story.hasFlag('frag_sylvan') && keep.t.w.story.hasFlag('frag_sylvan')).toBe(true);
    expect(share.trust).toBeGreaterThan(keep.trust);
    expect(keep.aff).toBeGreaterThan(share.aff);
    expect(share.t.w.story.hasLore('rootsong')).toBe(true);
  });
  it('Rivermark: needs real trade events; buying costs tools, copying costs trust', () => {
    const t = makeWorld(); ready(t, 'rivermark'); t.w.acceptQuest('tribe_rivermark_tally');
    t.w.signal('trade:completed', { id: 'a', tribeId: 'sylvan', lost: false, value: 1 });
    expect(state(t, 'tribe_rivermark_tally')?.stageId).toBe('trade');
    for (let i = 0; i < 2; i++) t.w.signal('trade:completed', { id: `o${i}`, tribeId: 'rivermark', lost: false, value: 1 });
    expect(state(t, 'tribe_rivermark_tally')?.awaitingChoice).toBe(true);
    expect(t.w.chooseQuest('tribe_rivermark_tally', 'buy').reason).toBe('requirementNotMet');
    const a0 = t.w.civ.diplomacy.bond('rivermark').affinity;
    expect(t.w.chooseQuest('tribe_rivermark_tally', 'copy').ok).toBe(true);
    expect(t.w.civ.diplomacy.bond('rivermark').affinity).toBeLessThan(a0);
    expect(t.w.story.hasFlag('copied_ledgers')).toBe(true);
  });
  it('Stoneveil: the quest brings Taven, a hunter, to the settlement', () => {
    const t = makeWorld(); ready(t, 'stoneveil'); t.w.acceptQuest('tribe_stoneveil_keystone');
    t.stockpile.add('stone', 25); t.w.quests.evaluate();
    const taven = t.w.civ.villagers.list().find((v) => v.storyId === 'taven');
    expect(taven).toMatchObject({ name: 'Taven', job: 'hunter' });
    expect(t.stockpile.count('stone')).toBe(0);
  });
  it('Ashenfolk vs Stoneveil: siding with one costs standing with the other; peace needs trust', () => {
    const t = makeWorld(); ready(t, 'ashenfolk', 'stoneveil'); t.w.acceptQuest('tribe_ashenfolk_cinder');
    reach(t, 'ashen_gate');
    const s0 = t.w.civ.diplomacy.bond('stoneveil').affinity;
    expect(t.w.chooseQuest('tribe_ashenfolk_cinder', 'peace').reason).toBe('requirementNotMet');
    t.w.chooseQuest('tribe_ashenfolk_cinder', 'aid');
    expect(t.w.civ.diplomacy.bond('stoneveil').affinity).toBeLessThan(s0);
    expect(t.w.story.hasFlag('aided_ashenfolk')).toBe(true);
    const u = makeWorld(); ready(u, 'ashenfolk', 'stoneveil'); u.w.acceptQuest('tribe_ashenfolk_cinder'); reach(u, 'ashen_gate');
    for (const v of u.w.civ.villagers.list()) u.w.civ.villagers.relationships.adjust('player', v.id, 0, 50);
    const s1 = u.w.civ.diplomacy.bond('stoneveil').affinity;
    expect(u.w.chooseQuest('tribe_ashenfolk_cinder', 'peace').ok).toBe(true);
    expect(u.w.civ.diplomacy.bond('stoneveil').affinity).toBeGreaterThan(s1);
    expect(u.w.story.hasFlag('broker_peace')).toBe(true);
  });
  it('Windward: lending a navigator brings Sena; Greenhollow: harvest gives medicine but costs standing', () => {
    const t = makeWorld(); ready(t, 'windward'); t.w.acceptQuest('tribe_windward_starwake'); reach(t, 'starwake_obs');
    t.w.signal('trade:completed', { id: 'w', tribeId: 'windward', lost: false, value: 1 });
    t.w.chooseQuest('tribe_windward_starwake', 'navigator');
    expect(t.w.civ.villagers.list().find((v) => v.storyId === 'sena')?.job).toBe('merchant');
    const g = makeWorld(); ready(g, 'greenhollow'); g.w.acceptQuest('tribe_greenhollow_remedy');
    g.stockpile.add('herbs', 10); g.w.quests.evaluate(); reach(g, 'remedy_garden');
    const a0 = g.w.civ.diplomacy.bond('greenhollow').affinity;
    g.w.chooseQuest('tribe_greenhollow_remedy', 'harvest');
    expect(g.stockpile.count('medicine')).toBe(2);
    expect(g.w.civ.diplomacy.bond('greenhollow').affinity).toBeLessThan(a0);
  });
});

describe('NPC-generated and event-driven quests', () => {
  const open = (t: World, prefix: string) => t.w.quests.list().find((i) => i.id.startsWith(prefix));
  it('tribal aid requests become relief missions whose completion pays off diplomatically', () => {
    const t = makeWorld(); t.w.civ.diplomacy.contact('stoneveil');
    const req = t.w.civ.diplomacy.createAidRequest('stoneveil', 'food', 12, 5);
    t.w.advanceDay();
    const inst = open(t, 'gen_aid_');
    expect(inst?.status).toBe('available');
    t.w.acceptQuest(inst?.id ?? '');
    const a0 = t.w.civ.diplomacy.bond('stoneveil').affinity;
    t.stockpile.add('food', 12); t.w.quests.evaluate();
    expect(t.w.quests.get(inst?.id ?? '')?.status).toBe('completed');
    expect(t.w.civ.diplomacy.bond('stoneveil').affinity).toBeGreaterThan(a0);
    expect(t.w.civ.diplomacy.aidRequests().some((r) => r.id === req?.id)).toBe(false);
  });
  it('hungry villagers ask for food and remember kindness', () => {
    const t = makeWorld({ seed: 7 }); const v = t.w.civ.villagers.spawnVillager({ position: { x: 0, y: 0, z: 0 }, traits: [] });
    v.needs.hunger = 10;
    for (let i = 0; i < 6 && !open(t, 'gen_hungry_'); i++) { v.needs.hunger = 10; t.w.advanceDay(); }
    const inst = open(t, 'gen_hungry_'); expect(inst).toBeDefined();
    t.w.acceptQuest(inst?.id ?? ''); t.stockpile.add('food', 4);
    const trust0 = t.w.civ.villagers.relationships.get('player', v.id).trust;
    t.w.quests.evaluate();
    expect(t.w.quests.get(inst?.id ?? '')?.status).toBe('completed');
    expect(t.w.civ.villagers.relationships.get('player', v.id).trust).toBeGreaterThan(trust0);
  });
  it('feuding villagers can be reconciled through gifts', () => {
    const t = makeWorld({ seed: 4 }); crew(t, 2);
    const [a, b] = t.w.civ.villagers.list();
    t.w.civ.villagers.relationships.adjust(a?.id ?? '', b?.id ?? '', -40, 0);
    for (let i = 0; i < 12 && !open(t, 'gen_feud_'); i++) t.w.advanceDay();
    const inst = open(t, 'gen_feud_'); expect(inst).toBeDefined();
    t.w.acceptQuest(inst?.id ?? '');
    t.stockpile.add('food', 4);
    expect(t.w.giftVillager(a?.id ?? '', 'food')).toBe(true);
    expect(t.w.quests.get(inst?.id ?? '')?.status).toBe('active');
    t.w.giftVillager(b?.id ?? '', 'food');
    expect(t.w.quests.get(inst?.id ?? '')?.status).toBe('completed');
    expect(t.w.civ.villagers.relationships.get(a?.id ?? '', b?.id ?? '').affinity).toBeGreaterThan(-20);
    expect(t.w.giftVillager(a?.id ?? '', 'food', 99)).toBe(false);
  });
  it('predators near camp and unsafe roads create hunting missions; endangered species create conservation missions', () => {
    const t = makeWorld({ seed: 2 });
    t.w.wildlife.spawn('ash_wolf', 'sunken_plains', 1, { at: { x: 30, y: 0, z: 30 } });
    t.w.advanceDay();
    expect(open(t, 'gen_predator_')).toBeDefined();
    friendWith(t.w.civ, 'sylvan'); t.w.civ.trade.setRouteSafety('sylvan', 0.5);
    t.w.advanceDay();
    expect(open(t, 'gen_road_')).toBeDefined();
    for (const a of t.w.wildlife.list().filter((x) => x.species === 'ember_bear').slice(0, 5)) t.w.wildlife.attack(a.id, 1e6);
    t.w.advanceDay(); t.w.advanceDay();
    const c = open(t, 'gen_conserve_ember_bear');
    expect(c).toBeDefined();
    expect(t.w.quests.get(c?.id ?? '')?.def?.tribe).toBe('ashenfolk');
  });
  it('outbreaks and festivals generate community missions', () => {
    const t = makeWorld(); crew(t);
    t.w.events.start('disease', { region: 'sunken_plains', severity: 2, durationDays: 8 });
    t.w.advanceDay();
    const med = open(t, 'gen_medicine_'); expect(med).toBeDefined();
    t.w.acceptQuest(med?.id ?? ''); t.stockpile.add('herbs', 4); t.w.quests.evaluate();
    expect(t.w.quests.get(med?.id ?? '')?.status).toBe('completed');
    const f = makeWorld(); crew(f);
    for (let i = 0; i < 10; i++) f.w.advanceDay();
    expect(open(f, 'gen_feast_')).toBeDefined();
  });
  it('generation is capped, deduplicated and at most one per day', () => {
    const t = makeWorld(); crew(t, 6);
    for (const v of t.w.civ.villagers.list()) v.needs.hunger = 5;
    t.w.civ.diplomacy.contact('sylvan'); t.w.civ.diplomacy.contact('stoneveil'); t.w.civ.diplomacy.contact('windward');
    t.w.civ.diplomacy.createAidRequest('sylvan', 'food', 9, 9); t.w.civ.diplomacy.createAidRequest('stoneveil', 'food', 9, 9); t.w.civ.diplomacy.createAidRequest('windward', 'food', 9, 9);
    const gen = () => t.w.quests.list().filter((i) => i.def).length;
    t.w.advanceDay(); expect(gen()).toBe(1);
    t.w.advanceDay(); t.w.advanceDay(); t.w.advanceDay();
    for (let i = 0; i < 6; i++) { for (const v of t.w.civ.villagers.list()) v.needs.hunger = 5; t.w.advanceDay(); }
    expect(t.w.quests.generatedOpen()).toBeLessThanOrEqual(4);
    const ids = t.w.quests.list().filter((i) => i.def).map((i) => i.def?.dedupe);
    expect(new Set(ids).size).toBe(ids.length);
  });
  it('unaccepted generated quests expire', () => {
    const t = makeWorld(); t.w.civ.diplomacy.contact('stoneveil'); t.w.civ.diplomacy.createAidRequest('stoneveil', 'food', 9, 2);
    t.w.advanceDay();
    const id = open(t, 'gen_aid_')?.id ?? '';
    for (let i = 0; i < 4; i++) t.w.advanceDay();
    expect(t.w.quests.get(id)).toMatchObject({ status: 'failed', outcome: 'expired' });
  });
});

describe('companions, science and exploration', () => {
  it('Mira’s arc is gated on her trust in you, and levels her medicine skill', () => {
    const t = makeWorld(); crew(t); t.stockpile.add('food', 60); t.w.quests.evaluate();
    expect(state(t, 'companion_mira')).toBeUndefined();
    const mira = t.w.civ.villagers.list().find((v) => v.storyId === 'mira');
    for (let i = 0; i < 4; i++) t.w.giftVillager(mira?.id ?? '', 'food');
    t.w.quests.refresh();
    expect(state(t, 'companion_mira')?.status).toBe('available');
    t.w.acceptQuest('companion_mira'); t.stockpile.add('herbs', 12); t.w.quests.evaluate(); reach(t, 'remedy_garden');
    expect(state(t, 'companion_mira')?.status).toBe('completed');
    expect(t.w.civ.villagers.get(mira?.id ?? '')?.skills.medicine).toBeGreaterThanOrEqual(250);
  });
  it('civilization missions follow settlement growth and bring Doran', () => {
    const t = makeWorld({}, { capacity: 30 });
    crew(t, 6); t.w.advanceDay();
    expect(state(t, 'become_hamlet')?.status).toBe('completed');
    expect(t.w.civ.villagers.list().some((v) => v.storyId === 'doran')).toBe(true);
  });
  it('science missions react to signals from the technology system', () => {
    const t = makeWorld(); crew(t); t.w.quests.refresh();
    t.w.acceptQuest('science_spark');
    t.w.signal('science:discovered', { id: 'fire_hardening' });
    expect(state(t, 'science_spark')?.status).toBe('completed');
    t.w.quests.refresh();
    expect(state(t, 'science_study')?.status).toBe('available');
  });
  it('exploration missions respond to the player’s movement', () => {
    const t = makeWorld();
    for (const id of ['sunken_plains', 'verdant_expanse', 'silverflow_basin', 'endless_coast']) {
      const c = t.w.regions.center(id as 'sunken_plains');
      t.player.pos = { x: c.x, y: 0, z: c.z };
      t.w.update(1.1);
    }
    expect(t.w.story.regionsVisited()).toBe(4);
    expect(state(t, 'chart_lands')?.status).toBe('completed');
    const p = t.w.story.sitePosition('hearthstone_verdant');
    t.player.pos = { x: (p?.x ?? 0) + 5, y: 0, z: p?.z ?? 0 };
    t.w.update(1.1);
    expect(t.w.story.siteFound('hearthstone_verdant')).toBe(true);
    expect(t.w.story.hasLore('hearthstones')).toBe(true);
    const hidden = t.w.story.sitePosition('sunken_hall');
    t.player.pos = { x: hidden?.x ?? 0, y: 0, z: hidden?.z ?? 0 };
    t.w.update(1.1);
    expect(t.w.story.siteFound('sunken_hall')).toBe(false);
  });
  it('wildlife quests: taming completes the beast of burden mission', () => {
    const t = makeWorld(); crew(t); t.stockpile.add('food', 60); t.w.quests.refresh(); t.w.acceptQuest('tame_beast');
    const [h] = t.w.wildlife.spawn('jungle_fowl', 'sunken_plains', 1, { adult: true });
    let r = t.w.tameAnimal(h?.id ?? ''); for (let i = 0; i < 8 && !r.domesticated; i++) r = t.w.tameAnimal(h?.id ?? '');
    expect(state(t, 'tame_beast')?.status).toBe('completed');
    expect(t.w.events.milestoneList()).toContain('first_domestication');
  });
});

describe('quest persistence', () => {
  it('round-trips mid-quest state, including pending choices and embedded generated quests', () => {
    const a = makeWorld({ seed: 5 }); crew(a); a.stockpile.add('food', 30); a.w.quests.evaluate();
    a.w.civ.diplomacy.contact('stoneveil'); a.w.civ.diplomacy.createAidRequest('stoneveil', 'food', 9, 6); a.w.advanceDay();
    a.w.civ.diplomacy.adjust('stoneveil', 15, 5); reach(a, 'hearthstone_verdant'); a.w.quests.refresh(); a.w.acceptQuest('tribe_stoneveil_keystone');
    a.stockpile.add('stone', 25); a.w.quests.evaluate(); reach(a, 'keystone_quarry');
    expect(state(a, 'tribe_stoneveil_keystone')?.awaitingChoice).toBe(true);
    const saved = JSON.parse(JSON.stringify(a.w.serialize()));
    const b = makeWorld({ seed: 77 });
    b.w.deserialize(saved);
    expect(b.w.lastLoadReport.quests).toEqual({ loaded: a.w.quests.list().length, dropped: 0 });
    expect(JSON.parse(JSON.stringify(b.w.quests.serialize()))).toEqual(saved.quests);
    expect(b.w.chooseQuest('tribe_stoneveil_keystone', 'trial').ok).toBe(true);
    expect(b.w.quests.list().some((i) => i.def && i.id.startsWith('gen_aid_'))).toBe(true);
  });
  it('drops instances of unknown quests and validates versions', () => {
    const a = makeWorld(); const s = JSON.parse(JSON.stringify(a.w.quests.serialize()));
    s.instances.push({ id: 'ghost', defId: 'ghost', status: 'active', stageId: 'x', progress: {}, startedDay: 0, stageStartDay: 0, awaitingChoice: false, choices: [], outcome: null, endedDay: null, availableDay: 0 });
    s.instances[0].stageId = 'no_such_stage'; s.instances[0].status = 'active';
    const b = makeWorld();
    const rep = b.w.quests.deserialize(s);
    expect(rep.dropped).toBe(2);
    expect(() => b.w.quests.deserialize({ ...s, version: 4 })).toThrow();
    expect(() => b.w.quests.deserialize({ ...s, instances: null as never })).toThrow();
  });
});

describe('the Ember Road with a save and reload at every stage', () => {
  /** Save, then carry on in a brand new world loaded from that save. */
  const reload = (t: World): World => {
    const next = makeWorld();
    next.tech.era = t.tech.era;
    next.stockpile.items = new Map(t.stockpile.items);
    next.w.deserialize(JSON.parse(JSON.stringify(t.w.serialize())));
    const road = state(t, 'main_ember_road')!;
    expect(state(next, 'main_ember_road')).toMatchObject({ status: road.status, stageId: road.stageId, awaitingChoice: road.awaitingChoice });
    return next;
  };
  it.each([['rekindle', 'rekindling'], ['concord', 'concord'], ['seal', null], ['claim', null]] as const)('reaches the "%s" ending', (choice, endingId) => {
    let t = makeWorld();
    t = reload(t);
    crew(t); t.stockpile.add('food', 20); t.w.quests.evaluate();
    expect(state(t, 'main_ember_road')?.stageId).toBe('wake_stone');
    t = reload(t);
    reach(t, 'hearthstone_verdant');
    expect(state(t, 'main_ember_road')?.stageId).toBe('fragments');
    t = reload(t);
    for (const f of ['sylvan', 'rivermark', 'greenhollow', 'windward']) t.w.story.setFlag(`frag_${f}`);
    t.w.quests.evaluate();
    expect(state(t, 'main_ember_road')?.stageId).toBe('reach');
    t = reload(t);
    reach(t, 'lattice_vault_reach');
    t = reload(t);
    expect(t.w.excavate('lattice_vault_reach', 100).complete).toBe(true);
    t.w.quests.evaluate();
    expect(state(t, 'main_ember_road')).toMatchObject({ stageId: 'choice', awaitingChoice: true });
    t = reload(t);
    if (choice === 'rekindle') t.tech.era = 4;
    if (choice === 'concord') {
      for (const id of ['sylvan', 'rivermark', 'windward'] as const) friendWith(t.w.civ, id);
      for (const v of t.w.civ.villagers.list()) t.w.civ.villagers.relationships.adjust('player', v.id, 0, 60);
    }
    expect(t.w.chooseQuest('main_ember_road', choice).ok).toBe(true);
    const ending = t.w.ending();
    expect(ending).toBeTruthy();
    if (endingId) expect(ending!.id).toBe(endingId);
    t = reload(t);
    expect(state(t, 'main_ember_road')).toMatchObject({ status: 'completed', outcome: choice });
    expect(t.w.ending()?.id).toBe(ending!.id);
  });
});
