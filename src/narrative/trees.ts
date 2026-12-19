import type { DialogueChoice, DialogueNode, DialogueTree, NarrativeCond, NarrativeEffect } from './types';

const flag = (f: string): NarrativeEffect => ({ t: 'flag', flag: f, value: true });
const bond = (story: string, affinity: number, trust: number): NarrativeEffect => ({ t: 'bond', story, affinity, trust });
const f = (name: string): NarrativeCond => ({ t: 'flag', flag: name });
const bondAtLeast = (story: string, min: number): NarrativeCond => ({ t: 'bond', story, min });
const bye = (text = 'That is all for now.'): DialogueChoice => ({ id: 'bye', text, next: null });
const back = (to: string, text = 'Let me ask about something else.'): DialogueChoice => ({ id: 'back', text, next: to });
const nope = (story: string): NarrativeCond => ({ t: 'nany', of: [{ t: 'companion', story, on: true }] });
const hasNoCompanion = (story: string): NarrativeCond => ({ t: 'companion', story, on: false });

/** Companion invitation / dismissal choices shared by every companion-capable character. */
function companionChoices(story: string, minBond: number, joinText: string, leaveText: string, hub: string): DialogueChoice[] {
  return [
    { id: 'join', text: joinText, requires: { t: 'nall', of: [hasNoCompanion(story), bondAtLeast(story, minBond)] }, next: hub, effects: [{ t: 'companion', story, on: true }, bond(story, 3, 2)], hint: 'They travel with you and keep close until you send them home.' },
    { id: 'leave', text: leaveText, requires: nope(story), next: hub, effects: [{ t: 'companion', story, on: false }] },
  ];
}

const MIRA: DialogueTree = {
  id: 'mira', character: 'mira', name: 'Mira',
  entries: [
    { when: f('path_claim'), node: 'react_claim' }, { when: f('path_concord'), node: 'react_concord' }, { when: f('path_seal'), node: 'react_seal' }, { when: f('path_rekindle'), node: 'react_rekindle' },
    { when: f('mira_trained'), node: 'trained' }, { when: bondAtLeast('mira', 30), node: 'close' }, { when: bondAtLeast('mira', 12), node: 'warm' }, { node: 'first' },
  ],
  nodes: [
    { id: 'first', text: 'Mira looks up from a bundle of marsh mint, hands green to the wrist. “You’re the one who walked out to the humming stone. People say the ground there is warm. Is it true?”',
      variants: [{ when: f('found_hearthstone'), text: 'Mira looks up from a bundle of marsh mint. “You found the humming stone. I felt it that night, you know. A kind of hum in the soles of my feet.”' }],
      choices: [
        { id: 'marsh', text: 'Tell me about the marsh road.', next: 'marsh', once: true, effects: [bond('mira', 2, 1)] },
        { id: 'stones', text: 'What do you make of the stirring stones?', next: 'stones' },
        { id: 'needs', text: 'Does the camp need anything?', next: 'needs' },
        bye(),
      ] },
    { id: 'hub', text: 'Mira wipes her hands. “Ask. I would rather talk while I work than sit and think.”',
      choices: [
        { id: 'marsh', text: 'Tell me about the marsh road.', next: 'marsh', once: true, effects: [bond('mira', 2, 1)] },
        { id: 'stones', text: 'What do you make of the stirring stones?', next: 'stones' },
        { id: 'needs', text: 'Does the camp need anything?', next: 'needs' },
        { id: 'teach', text: 'Would you teach me what you know?', next: 'teach', requires: bondAtLeast('mira', 12), once: true },
        ...companionChoices('mira', 15, 'Walk with me for a while, Mira.', 'Thank you, Mira. Head back to camp.', 'hub'),
        bye(),
      ] },
    { id: 'warm', text: 'Mira grins before you reach her. “Back again. I saved you the good tea. Don’t tell the others.”', choices: [back('hub', 'Sit with her a moment.'), bye()] },
    { id: 'close', text: 'Mira sets her work down entirely. “I have been wanting to ask how you carry it. All of it. Nobody ever asks the ones who ask everyone else.”',
      choices: [
        { id: 'honest', text: 'Honestly? Not well. But better with people like you around.', next: 'hub', once: true, effects: [bond('mira', 8, 6), flag('mira_confided')], hint: 'Mira will remember that you were honest with her.' },
        { id: 'fine', text: 'I’m managing.', next: 'hub', once: true, effects: [bond('mira', -2, 0)] },
        back('hub', 'Ask her something else.'),
      ] },
    { id: 'trained', text: 'Mira is arranging rows of dried leaves by season. “The herbarium is real now. Every leaf in this room is here because you walked into the marsh for it.”', choices: [back('hub', 'Talk about the herbarium.'), bye()] },
    { id: 'marsh', text: '“I was a herbwife’s apprentice on the marsh road. The fevers came the winter the ash fell. By spring I was the only one left who knew what grew where. So I walked. Eventually I walked here.”',
      choices: [
        { id: 'sorry', text: 'I’m sorry. That’s a lot to carry alone.', next: 'hub', effects: [bond('mira', 3, 2)] },
        { id: 'knowledge', text: 'Then you hold knowledge nobody else does. We should protect that.', next: 'hub', effects: [bond('mira', 1, 3), flag('mira_valued')], hint: 'Mira feels respected for her knowledge.' },
      ] },
    { id: 'stones', text: '“The old songs say the world wakes when warmth returns to the deep stones. I never believed songs. But my herbs have started flowering in the wrong season, and I trust my herbs.”',
      choices: [
        { id: 'danger', text: 'Could waking the stones be dangerous?', next: 'stones_danger', once: true },
        { id: 'heal', text: 'Could the warmth heal people?', next: 'stones_heal', once: true },
        back('hub'),
      ] },
    { id: 'stones_danger', text: '“The Vael took too much and the ground went cold for nine hundred winters. Warmth is a loan, not a gift. I would want to know who is lending.”', effects: [flag('mira_wary_of_lattice')], choices: [back('hub'), bye()] },
    { id: 'stones_heal', text: '“If it could… I have sat with enough fevers to want that very badly. Maybe too badly. Promise you will stop me if I start to hope too hard.”', effects: [flag('mira_hopes_lattice')], choices: [back('hub'), bye()] },
    { id: 'needs', text: 'Mira counts on her fingers. “Herbs. There are never enough herbs. And somebody should take Taven’s cough seriously before he tells me it is only the mountain.”',
      variants: [{ when: { t: 'stock', item: 'herbs', min: 12 }, text: '“The herb store is full. You’ve been generous. If you are heading to the Remedy Garden, I would give a great deal to see it.”' }],
      choices: [
        { id: 'gift', text: 'Give her a gift of herbs (2).', next: 'hub', once: true, requires: { t: 'stock', item: 'herbs', min: 2 }, effects: [{ t: 'consume', item: 'herbs', qty: 2 }, bond('mira', 5, 3)], hint: 'Costs 2 herbs.' },
        back('hub'),
      ] },
    { id: 'teach', text: 'Mira thinks for a breath. “Fine. First lesson: everything that heals can also hurt. Learn the dose before the plant.”', effects: [{ t: 'item', item: 'herbs', qty: 3 }, { t: 'skillxp', storyId: 'mira', skill: 'medicine', xp: 60 }], choices: [back('hub'), bye()] },
    { id: 'react_claim', text: 'Mira will not look at you. “I told you warmth was a loan. You took the whole ledger. I will keep treating the sick here, but I will not call you friend.”', choices: [bye()] },
    { id: 'react_concord', text: '“Six peoples at one table,” Mira says, almost smiling. “I did not think I would live to see it. Whatever comes, nobody will face it alone.”', choices: [back('hub'), bye()] },
    { id: 'react_seal', text: 'Mira scatters seed on the cool earth by the door. “The stone sleeps and the marsh blooms. I think the Vael would have understood.”', choices: [back('hub'), bye()] },
    { id: 'react_rekindle', text: 'Mira breathes in the warm air. “The fevers are already breaking. I hope that is the whole of it.” She does not sound sure.',
      variants: [{ when: f('mira_wary_of_lattice'), text: '“The fevers are breaking. I keep telling myself that is enough. I told you warmth was a loan. I hope we can pay.”' }], choices: [back('hub'), bye()] },
  ],
};

const DORAN: DialogueTree = {
  id: 'doran', character: 'doran', name: 'Doran',
  entries: [
    { when: f('path_rekindle'), node: 'react_rekindle' }, { when: f('path_seal'), node: 'react_seal' }, { when: f('doran_forge'), node: 'forge_done' },
    { when: bondAtLeast('doran', 12), node: 'warm' }, { node: 'first' },
  ],
  nodes: [
    { id: 'first', text: 'Doran barely turns from a half-built frame. “Don’t stand in the light. I am measuring.” A moment later: “Fine. Fine. I can talk and measure.”',
      choices: [{ id: 'work', text: 'What are you building?', next: 'work', once: true, effects: [bond('doran', 2, 1)] }, { id: 'help', text: 'Can I help?', next: 'help' }, bye()] },
    { id: 'hub', text: 'Doran taps a joint with his knuckle. “Go on.”',
      choices: [
        { id: 'work', text: 'What are you building?', next: 'work', once: true, effects: [bond('doran', 2, 1)] },
        { id: 'help', text: 'Can I help?', next: 'help' },
        { id: 'metal', text: 'Tell me about the warm-metal trick.', next: 'metal', requires: bondAtLeast('doran', 8), once: true },
        ...companionChoices('doran', 18, 'I could use a craftsman on the road. Come along?', 'Thanks, Doran. Back to the bench.', 'hub'),
        bye(),
      ] },
    { id: 'warm', text: 'Doran slides over a stool without looking up. “Sit. You hover. It makes the joints nervous.”', choices: [back('hub', 'Sit and talk.'), bye()] },
    { id: 'work', text: '“A frame. Frames hold houses, houses hold people, people hold a settlement together. I don’t say it out loud. It sounds soft.”', choices: [back('hub'), bye()] },
    { id: 'help', text: 'Doran considers you for a long moment. “Stone. Two pieces of good stone. A joint needs weight and I am sick of borrowing.”',
      choices: [
        { id: 'stone', text: 'Give him two stone.', requires: { t: 'stock', item: 'stone', min: 2 }, once: true, next: 'hub', effects: [{ t: 'consume', item: 'stone', qty: 2 }, bond('doran', 6, 4), flag('doran_trusts_you')], hint: 'Costs 2 stone.' },
        back('hub'),
      ] },
    { id: 'metal', text: '“The Vael worked metal without fire, drawing heat down glass threads. I have a theory. It needs stone, ore and an afternoon you can spare. Come back when you have them and I will show you.”', effects: [flag('doran_forge_open')], choices: [back('hub'), bye()] },
    { id: 'forge_done', text: 'Doran holds up a bar still glowing at one end. “Warm metal. Not fire, not quite. I am not saying it changes everything. I am saying it changes everything.”', choices: [back('hub'), bye()] },
    { id: 'react_rekindle', text: '“The forges run on warm stone now,” Doran says, almost reverently. “Every joint I make is stronger. I hope somebody remembers to ask what it costs.”', choices: [back('hub'), bye()] },
    { id: 'react_seal', text: 'Doran shrugs, but his hands are gentler on the wood. “I would have liked to see it wake. But a thing that sleeps cannot fail. I understand that.”', choices: [back('hub'), bye()] },
  ],
};

const SENA: DialogueTree = {
  id: 'sena', character: 'sena', name: 'Sena',
  entries: [
    { when: f('path_concord'), node: 'react_concord' }, { when: f('sena_shared_charts'), node: 'shared' }, { when: f('sena_kept_charts'), node: 'kept' },
    { when: bondAtLeast('sena', 12), node: 'warm' }, { node: 'first' },
  ],
  nodes: [
    { id: 'first', text: 'Sena is tracing a line in the dirt with a stick. “Windward sails by the cold stars. Here there is nothing to sail on, and I cannot stop looking at the sky anyway.”',
      choices: [{ id: 'stars', text: 'What do the cold stars tell you?', next: 'stars', once: true, effects: [bond('sena', 2, 1)] }, { id: 'coast', text: 'Tell me about the coast.', next: 'coast' }, bye()] },
    { id: 'hub', text: 'Sena rubs out her line. “Ask me anything. Out here, nothing bothers me except silence.”',
      choices: [
        { id: 'stars', text: 'What do the cold stars tell you?', next: 'stars', once: true, effects: [bond('sena', 2, 1)] },
        { id: 'coast', text: 'Tell me about the coast.', next: 'coast' },
        { id: 'reef', text: 'What happened at the reef?', next: 'reef', requires: bondAtLeast('sena', 12), once: true },
        ...companionChoices('sena', 15, 'Come exploring with me.', 'Thank you, Sena. Head home and keep an eye on the sky.', 'hub'),
        bye(),
      ] },
    { id: 'warm', text: 'Sena lifts a hand from across the camp. “There you are! I found a star that was moving the wrong way. Come see. It’s probably a bug on the lens.”', choices: [back('hub', 'Join her.'), bye()] },
    { id: 'stars', text: '“Every cold star on the coast sits over a buried hearthstone. Windward never wrote that down; we only sang it. You’ve been at the humming stone, so you already know the song is true.”',
      variants: [{ when: f('found_hearthstone'), text: '“You stood at the humming stone. So the song is true. Every cold star on the coast marks a hearthstone, and I have been following the wrong map my whole life.”' }], choices: [back('hub'), bye()] },
    { id: 'coast', text: '“Glass tide in spring, when warmth leaks into the sea and the water glows. Wind from the west for three days, then the reef sings. Out there it is never quiet, which is why I do not trust it here.”', choices: [back('hub'), bye()] },
    { id: 'reef', text: 'Sena’s hands go still. “My brother’s boat. We were past the reef when the light fell. I was the one on watch. I have drawn the star road a hundred times because it is the only thing I can do about it.”',
      choices: [
        { id: 'listen', text: 'Stay quiet and let her talk.', next: 'hub', effects: [bond('sena', 6, 6), flag('sena_confided')], hint: 'Sena will remember that you listened.' },
        { id: 'fix', text: 'Maybe there’s something we can still do about the star road.', next: 'hub', effects: [bond('sena', 3, 3), { t: 'accept', quest: 'arc_sena_star_road' }], hint: 'Opens Sena’s mission if you are close enough.' },
      ] },
    { id: 'shared', text: 'Sena is teaching two fishers to read the star road. “Windward sailors are using it already. Somewhere a boat is making it home because of a line I drew.”', choices: [back('hub'), bye()] },
    { id: 'kept', text: '“We keep the star road for ourselves,” Sena says. “I told myself it was only prudence. Some nights the pier lantern looks very far away.”', choices: [back('hub'), bye()] },
    { id: 'react_concord', text: 'Sena laughs, startled. “Six peoples at one table. My brother would have said that is impossible. I am going to tell the sea as soon as I can.”', choices: [back('hub'), bye()] },
  ],
};

const TAVEN: DialogueTree = {
  id: 'taven', character: 'taven', name: 'Taven',
  entries: [
    { when: f('taven_returned_watch'), node: 'returned' }, { when: f('taven_settled'), node: 'settled' }, { when: f('path_claim'), node: 'react_claim' },
    { when: bondAtLeast('taven', 12), node: 'warm' }, { node: 'first' },
  ],
  nodes: [
    { id: 'first', text: 'Taven stands where he can see both the road and the camp. “You walk loud,” he says. “It is fine. Loud is honest.”',
      choices: [{ id: 'mountain', text: 'Tell me about the mountains.', next: 'mountain', once: true, effects: [bond('taven', 2, 1)] }, { id: 'watch', text: 'Do you always stand like that?', next: 'watch' }, bye()] },
    { id: 'hub', text: 'Taven keeps his eyes on the road. “I can talk and watch. I am used to it.”',
      choices: [
        { id: 'mountain', text: 'Tell me about the mountains.', next: 'mountain', once: true, effects: [bond('taven', 2, 1)] },
        { id: 'watch', text: 'Do you always stand like that?', next: 'watch' },
        { id: 'wolves', text: 'What do the tracks say tonight?', next: 'wolves' },
        { id: 'tower', text: 'You keep looking up at the pass. What is up there?', next: 'tower', requires: bondAtLeast('taven', 12), once: true },
        ...companionChoices('taven', 18, 'I could use a scout. Walk with me?', 'Thank you, Taven. Take the watch.', 'hub'),
        bye(),
      ] },
    { id: 'warm', text: 'Taven nods when you arrive, which for him is a speech. “Wind’s from the north. Nothing on the road. Sit if you like.”', choices: [back('hub', 'Sit with him.'), bye()] },
    { id: 'mountain', text: '“Stoneveil keeps the old creed: a stone must carry more than its own weight. I thought I understood. Then the signals failed and I discovered I had never carried anything but a duty.”', choices: [back('hub'), bye()] },
    { id: 'watch', text: '“Habit. A watcher who sits is a watcher who sleeps. In the pass, that gets people killed.”', choices: [back('hub'), bye()] },
    { id: 'wolves', text: 'Taven crouches, fingertips on the dirt. “Two sets. One hunting, one following. The follower is the young one. They will not come close tonight. Tomorrow I would not walk the east path alone.”', choices: [back('hub'), bye()] },
    { id: 'tower', text: '“A watchtower. Mine, once. The beacon went cold and no one answered the signal. I told myself I would go back when I was sure it mattered. I have been sure for months.”',
      effects: [flag('taven_arc_open')], choices: [
        { id: 'offer', text: 'Then let’s go and see it. Together.', next: 'hub', effects: [{ t: 'accept', quest: 'arc_taven_watch' }, bond('taven', 4, 4)], hint: 'Opens The Long Watch.' },
        back('hub', 'Give him time.'),
      ] },
    { id: 'returned', text: 'Taven’s pack is already by the door. “Stoneveil needs a watcher. You gave me back my nerve. I am not good at saying so, so I am saying it badly.”', choices: [back('hub'), bye()] },
    { id: 'settled', text: 'Taven stands on the hill beside the new beacon. “I used to belong to a pass. I think I belong to a place now. It is a smaller thing and a bigger one.”', choices: [back('hub'), bye()] },
    { id: 'react_claim', text: 'Taven is silent for a long time. “A watch protects people. You took the Heart for yourself. I am still on duty, but not for you.”', choices: [bye()] },
  ],
};

const qs = (quest: string, extra: { status?: 'available' | 'active' | 'completed'; stage?: string; awaiting?: boolean }): NarrativeCond => ({ t: 'questStage', quest, ...extra });

/**
 * Kairo's own thread: a reflection conversation (opened from the Reflect button or by talking to a villager whose
 * story id is `kairo`). It reads and drives `arc_kairo_cairn`, so it always reflects the real quest state.
 */
const KAIRO: DialogueTree = {
  id: 'kairo', character: 'kairo', name: 'Kairo',
  entries: [
    { when: f('kairo_shared_memory'), node: 'after_shared' }, { when: f('kairo_kept_memory'), node: 'after_kept' },
    { when: qs('arc_kairo_cairn', { awaiting: true }), node: 'decide' },
    { when: qs('arc_kairo_cairn', { stage: 'ring', status: 'active' }), node: 'ring_hint' },
    { when: qs('arc_kairo_cairn', { stage: 'cairn', status: 'active' }), node: 'cairn_hint' },
    { node: 'quiet' },
  ],
  nodes: [
    { id: 'quiet', text: 'You sit with your thoughts. Nothing new surfaces yet. The humming stone, you suspect, has more to say once you have found it.',
      choices: [{ id: 'bye', text: 'Get back to work.', next: null }] },
    { id: 'cairn_hint', text: 'A knot, scratched into stone. Your fingers know its shape before your mind does: over, under, over, and a pull to lock it. Somewhere in the Verdant Expanse, a cairn wears that mark.',
      choices: [
        { id: 'recall', text: 'Try to remember who taught you the knot.', next: 'cairn_hint', once: true, effects: [flag('kairo_recalled_knot')], hint: 'A memory may come back.' },
        { id: 'sleepers', text: 'Think about the sleepers on the plains.', next: 'sleepers' },
        { id: 'bye', text: 'Set it aside for now.', next: null },
      ] },
    { id: 'ring_hint', text: 'The cairn pointed across the plains. A ring of figures, all facing in. You have the feeling you are expected there, and that nobody is left to expect you.',
      variants: [{ when: f('kairo_recalled_knot'), text: 'The knot came back to you at the cairn, and with it a voice saying “count the stones before you go in.” The ring on the plains will have exactly that many figures.' }],
      choices: [{ id: 'sleepers', text: 'Think about the sleepers on the plains.', next: 'sleepers' }, { id: 'bye', text: 'Set it aside for now.', next: null }] },
    { id: 'sleepers', text: 'Whoever stilled them did not leave them as they fell. Someone carried them, arranged them, and then stopped. Whoever it was is either gone, or is you.',
      choices: [{ id: 'bye', text: 'Close your eyes and breathe.', next: null }] },
    { id: 'decide', text: 'You remember standing in the ring before the Quenching ended. You remember being afraid, and then not being afraid. The settlement is waiting at the fire. Whatever you say will become part of them.',
      choices: [
        { id: 'share', text: 'Say it aloud, all of it.', next: null, effects: [{ t: 'questChoice', quest: 'arc_kairo_cairn', choice: 'share' }], requires: qs('arc_kairo_cairn', { awaiting: true }), hint: 'Everyone learns what you remember (trust grows; Mira is not the only one who knows).' },
        { id: 'keep', text: 'Keep it for now, and tell only Mira.', next: null, effects: [{ t: 'questChoice', quest: 'arc_kairo_cairn', choice: 'keep' }], requires: qs('arc_kairo_cairn', { awaiting: true }), hint: 'Mira’s bond grows; the settlement does not learn the memory.' },
        { id: 'bye', text: 'Not yet.', next: null },
      ] },
    { id: 'after_shared', text: 'You told them. Doran fell silent. Sena asked whether you were afraid, and you said yes, and that seemed to be the right answer. The memory is lighter for being shared, and the lattice lines on the plains feel less like a secret.',
      choices: [
        { id: 'think', text: 'Think about what the settlement does with it.', next: 'after_think', once: true, effects: [{ t: 'trust', amount: 1 }] },
        { id: 'bye', text: 'Rest.', next: null },
      ] },
    { id: 'after_kept', text: 'Only Mira knows. She has not asked you a single question since. That quiet is its own kind of loyalty, and its own kind of weight.',
      choices: [
        { id: 'tell', text: 'Consider telling the others after all.', next: 'after_kept_tell', once: true },
        { id: 'bye', text: 'Rest.', next: null },
      ] },
    { id: 'after_kept_tell', text: 'You rehearse the words. They sound true. They sound frightening. You decide to wait one more night, and notice that deciding to wait feels exactly like deciding.',
      effects: [flag('kairo_considered_telling')], choices: [{ id: 'bye', text: 'Rest.', next: null }] },
    { id: 'after_think', text: 'A community that knows its keystone has a past is a community that expects to keep one. Maybe that is what a settlement is: people who agree to remember the same things.', choices: [{ id: 'bye', text: 'Rest.', next: null }] },
  ],
};

export const DIALOGUE_TREES: readonly DialogueTree[] = [MIRA, DORAN, SENA, TAVEN, KAIRO];
export type { DialogueNode };
