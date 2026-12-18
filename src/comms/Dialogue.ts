/**
 * NPC dialogue composed from the real state of the villager and the settlement. No canned global script:
 * what an NPC says depends on their needs, job, traits, relationship with the player, the hour, the weather,
 * and what is happening in the settlement. Pure and deterministic given (inputs, pick index).
 */

export interface DialogueVillager {
  id: string;
  name: string;
  job: string;
  traits: readonly string[];
  needs: { hunger: number; rest: number; social: number; health: number };
  storyId?: string | undefined;
}
export interface DialogueWorld {
  hour: number;
  raining: boolean;
  season?: string | undefined;
  population: number;
  tier?: string | undefined;
  /** relationship label between the player and this villager */
  bond: 'stranger' | 'acquaintance' | 'friend' | 'close' | 'rival';
  openQuestTitles: readonly string[];
  /** Another player is nearby (co-op). */
  companions: number;
  recentResearch?: string | undefined;
}

export interface DialogueLine { text: string; topic: string }

const pretty = (s: string): string => s.replace(/[_-]+/g, ' ');

const JOB_LINES: Record<string, string[]> = {
  gatherer: ['The forest gives what it gives. I just carry it home.', 'Every basket I fill is one less empty stomach tonight.'],
  farmer: ['Soil remembers how you treated it. Be gentle and it feeds you.', 'The fields do not care about our worries; they care about water.'],
  builder: ['A good frame sings when the wind hits it. Mine are singing more every week.', 'Give me stone and timber and a few helpers and I will give you a street.'],
  healer: ['Most illness is tiredness wearing a mask. Make sure everyone rests.', 'Clean water and clean hands. That is half of medicine.'],
  merchant: ['Everything has a price, but friendships are cheaper to keep than to rebuy.', 'Caravans bring more than goods; they bring news.'],
  hunter: ['Patience beats speed in the tall grass.', 'I only take what the settlement will actually eat.'],
  herder: ['Animals trust you if you are boring and predictable. I am very boring.', 'A calm herd is a fed settlement.'],
  craftsman: ['The bench never lies. Either the joint holds or it does not.', 'Give me a good recipe and I will give you a good tool.'],
  unemployed: ['I am between tasks. Point me at something that needs doing.', 'I would rather be useful than rested, but I am a little of both.'],
};
const TRAIT_LINES: Record<string, string[]> = {
  diligent: ['Rest is for after the work is done. Is the work done?'],
  sociable: ['It is good to see a familiar face. Tell me about your day!'],
  hardy: ['Cold? Rain? These are just weather. Walk it off.'],
  curious: ['Have you ever wondered how the old world made light without fire? I think about it constantly.'],
  gruff: ['Speak plainly. I will answer plainly.'],
};

export function composeDialogue(v: DialogueVillager, w: DialogueWorld, pick: number): DialogueLine[] {
  const lines: DialogueLine[] = [];
  const rotate = <T>(arr: readonly T[]): T => arr[Math.abs(pick) % arr.length] as T;

  // 1. Urgent needs always come first.
  if (v.needs.health < 30) lines.push({ topic: 'health', text: 'I am hurt. I could use someone who knows medicine.' });
  else if (v.needs.hunger < 25) lines.push({ topic: 'hunger', text: 'My stomach has been loud all day. If you have spare food, I would not refuse it.' });
  else if (v.needs.rest < 25) lines.push({ topic: 'rest', text: 'I can barely stand. A bed, even a bad one, would be wonderful.' });
  else if (v.needs.social < 25) lines.push({ topic: 'social', text: 'It has been quiet. Thank you for stopping to talk.' });

  // 2. Greeting depends on the bond.
  const greet: Record<DialogueWorld['bond'], string[]> = {
    stranger: [`I do not think we have properly met. I am ${v.name}.`, `${v.name}. I do not know you yet, but you are welcome here.`],
    acquaintance: [`Back again. Good. I am glad of familiar faces.`, `Hello again. I am still ${v.name}, in case you forgot.`],
    friend: [`There you are! I was hoping you would come by.`, `A friend at my door. This is a good day.`],
    close: [`You always know when I need company. Sit with me a moment.`, `I trust you with this: I would follow you anywhere in this settlement.`],
    rival: [`You again. Say what you came to say.`, `We have not agreed on much, have we?`],
  };
  lines.push({ topic: 'greeting', text: rotate(greet[w.bond]) });

  // 3. Time and weather.
  if (w.raining) lines.push({ topic: 'weather', text: 'Rain makes the paths slow and the fires precious. Keep dry.' });
  else if (w.hour >= 21 || w.hour < 5) lines.push({ topic: 'time', text: 'It is late. Anything that can wait until morning probably should.' });
  else if (w.hour >= 5 && w.hour < 8) lines.push({ topic: 'time', text: 'Early light is the best light for work. Before the day argues with you.' });

  // 4. Job and trait flavour.
  lines.push({ topic: 'job', text: rotate(JOB_LINES[v.job] ?? JOB_LINES.unemployed as string[]) });
  const t = v.traits[Math.abs(pick) % Math.max(1, v.traits.length)];
  if (t && TRAIT_LINES[t]) lines.push({ topic: 'trait', text: rotate(TRAIT_LINES[t] as string[]) });

  // 5. Settlement and mission talk.
  if (w.openQuestTitles.length) lines.push({ topic: 'mission', text: `Folk are talking about "${rotate(w.openQuestTitles)}". Someone has to see it through.` });
  if (w.recentResearch) lines.push({ topic: 'research', text: `I heard you worked out ${pretty(w.recentResearch)}. People are already arguing about what to build with it.` });
  lines.push({ topic: 'settlement', text: w.population <= 3
    ? 'There are so few of us. Every person who wakes up changes what is possible.'
    : `${w.population} of us now. It is starting to feel like a place rather than a camp.` });
  if (w.companions > 0) lines.push({ topic: 'company', text: w.companions === 1 ? 'You travel with a companion. That is wise. The frontier is kinder to pairs.' : 'You travel with a whole party! The frontier is kinder to groups.' });
  return lines;
}

/** How many lines one conversation reveals (urgent need + greeting + 2 more). */
export function conversation(v: DialogueVillager, w: DialogueWorld, pick: number, max = 3): DialogueLine[] {
  const all = composeDialogue(v, w, pick);
  const first = all.filter((l) => l.topic === 'health' || l.topic === 'hunger' || l.topic === 'rest' || l.topic === 'social' || l.topic === 'greeting');
  const rest = all.filter((l) => !first.includes(l));
  const out = [...first.slice(0, 2)];
  for (let i = 0; i < rest.length && out.length < max; i++) out.push(rest[(Math.abs(pick) + i) % rest.length] as DialogueLine);
  return out.filter((l, i, a) => a.findIndex((x) => x.text === l.text) === i);
}
