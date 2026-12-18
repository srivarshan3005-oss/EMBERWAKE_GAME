import type { CommsKind, CommsMessage, CommsPriority } from './types';

/** Lookups the rules need to turn raw ids into human text. Every lookup may return undefined. */
export interface CommsLookup {
  villagerName(id: string): string | undefined;
  techName(id: string): string | undefined;
  blueprintName(id: string): string | undefined;
  tribeName(id: string): string | undefined;
}

export interface CommsDraft {
  kind: CommsKind;
  title: string;
  text: string;
  priority?: CommsPriority;
  source?: string;
}

/** Event names the Comms module listens to. */
export const COMMS_EVENTS = [
  'research:completed', 'discovery:made', 'experiment:completed', 'era:advanced', 'settlement:leveled', 'settlement:tierChanged',
  'settlement:populationGrew', 'humanity:revived', 'structure:completed', 'quest:available', 'quest:started', 'quest:completed',
  'quest:failed', 'quest:stageAdvanced', 'diplomacy:contact', 'diplomacy:pactSigned', 'diplomacy:pactCancelled',
  'diplomacy:allianceFormed', 'diplomacy:allianceBroken', 'diplomacy:aidRequested', 'trade:caravanArrived', 'trade:offerAccepted',
  'world:eventStarted', 'world:eventEnded', 'world:disaster', 'world:milestone', 'world:seasonStarted', 'story:loreUnlocked',
  'story:siteDiscovered', 'villager:needCritical', 'economy:famine', 'economy:shortage', 'player:regionChanged',
  'player:died', 'vitals:critical', 'wildlife:sacredKilled',
] as const;
export type CommsEventName = (typeof COMMS_EVENTS)[number];

const pretty = (id: string): string => id.replace(/[_-]+/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
const str = (v: unknown, fallback = ''): string => (typeof v === 'string' ? v : fallback);
const num = (v: unknown, fallback = 0): number => (typeof v === 'number' && Number.isFinite(v) ? v : fallback);

/**
 * Pure mapping from a real game event to a message for the people of the settlement.
 * Returns null for events that should stay silent. Wording is original and written to read as communication
 * between survivors (a settlement crier, a field report), never as a debug log.
 */
export function draftForEvent(type: string, payload: unknown, look: CommsLookup): CommsDraft | null {
  const p = (typeof payload === 'object' && payload !== null ? payload : {}) as Record<string, unknown>;
  switch (type) {
    case 'research:completed': {
      const name = look.techName(str(p.techId)) ?? pretty(str(p.techId, 'a new idea'));
      return { kind: 'research', title: 'Research complete', text: `${name} is understood. Written down, it can be taught to everyone.`, priority: 'high' };
    }
    case 'discovery:made':
      return { kind: 'discovery', title: 'New discovery', text: `${pretty(str(p.discoveryId, 'Something new'))} has been recorded in the field notes.`, priority: 'low' };
    case 'experiment:completed':
      return { kind: 'research', title: 'Experiment recorded', text: `The ${pretty(str(p.experimentId, 'trial'))} trial is written into the lab notes.`, priority: 'low' };
    case 'era:advanced':
      return { kind: 'settlement', title: 'A new age', text: `The settlement has entered the ${pretty(str(p.era, 'next'))} era. What was impossible yesterday is now ordinary.`, priority: 'high' };
    case 'settlement:leveled':
      return { kind: 'settlement', title: 'Settlement grows', text: `${str(p.name, 'The settlement')} has reached level ${num(p.level, 1)}. More hands, more roofs, more fires.`, priority: 'high' };
    case 'settlement:tierChanged':
      return { kind: 'settlement', title: 'Settlement announcement', text: `Our community is now recognised as a ${pretty(str(p.to, 'larger settlement'))}.`, priority: 'high' };
    case 'settlement:populationGrew': {
      const name = look.villagerName(str(p.id)) ?? 'A new villager';
      return str(p.source) === 'birth'
        ? { kind: 'community', title: 'A child is born', text: `${name} has been born into the settlement. The future just got louder.`, priority: 'normal' }
        : { kind: 'revival', title: 'Another survivor joins', text: `${name} has come to the settlement and asks to stay. Humanity is a little less alone.`, priority: 'high' };
    }
    case 'humanity:revived': {
      const name = str(p.name) || look.villagerName(str(p.npcId)) || 'Someone';
      return { kind: 'revival', title: 'Humanity restored', text: `${name} has been revived from the long stillness and is waking up among friends.`, priority: 'high' };
    }
    case 'structure:completed': {
      const name = look.blueprintName(str(p.blueprintId)) ?? pretty(str(p.blueprintId, 'a structure'));
      return { kind: 'settlement', title: 'Construction complete', text: `${name} is finished and open for use.`, priority: 'normal' };
    }
    case 'quest:available': return { kind: 'mission', title: 'New mission', text: `${str(p.title, 'A request')} — someone needs help. Check the journal.`, priority: 'normal' };
    case 'quest:started': return { kind: 'mission', title: 'Mission begun', text: `${str(p.title, 'A mission')} is under way.`, priority: 'low' };
    case 'quest:completed': return { kind: 'mission', title: 'Mission complete', text: `${str(p.title, 'A mission')} is done. Word spreads quickly.`, priority: 'high' };
    case 'quest:failed': return { kind: 'mission', title: 'Mission failed', text: `${str(p.title, 'A mission')} did not work out. There will be other chances.`, priority: 'normal' };
    case 'quest:stageAdvanced': return null;
    case 'diplomacy:contact': {
      const t = look.tribeName(str(p.tribeId)) ?? pretty(str(p.tribeId, 'a neighbouring people'));
      return { kind: 'diplomacy', title: 'First contact', text: `Scouts report the ${t} people nearby. They are watching to see how we greet them.`, priority: 'high' };
    }
    case 'diplomacy:pactSigned': return { kind: 'diplomacy', title: 'Trade pact signed', text: `The ${look.tribeName(str(p.tribeId)) ?? 'neighbouring'} people have agreed to trade with us.`, priority: 'high' };
    case 'diplomacy:pactCancelled': return { kind: 'diplomacy', title: 'Trade pact ended', text: `The trade pact with the ${look.tribeName(str(p.tribeId)) ?? 'neighbouring'} people has ended.`, priority: 'normal' };
    case 'diplomacy:allianceFormed':
      return str(p.a) === 'player' || str(p.b) === 'player'
        ? { kind: 'diplomacy', title: 'Alliance formed', text: `We now stand with the ${look.tribeName(str(p.a) === 'player' ? str(p.b) : str(p.a)) ?? 'allied'} people.`, priority: 'high' } : null;
    case 'diplomacy:allianceBroken':
      return str(p.a) === 'player' || str(p.b) === 'player'
        ? { kind: 'diplomacy', title: 'Alliance broken', text: `The alliance with the ${look.tribeName(str(p.a) === 'player' ? str(p.b) : str(p.a)) ?? 'allied'} people has fallen apart.`, priority: 'high' } : null;
    case 'diplomacy:aidRequested': return { kind: 'diplomacy', title: 'A plea for aid', text: `The ${look.tribeName(str(p.tribeId)) ?? 'neighbouring'} people ask for ${num(p.qty, 1)} ${pretty(str(p.good, 'supplies'))}.`, priority: 'normal' };
    case 'trade:caravanArrived': return { kind: 'trade', title: 'Caravan arrived', text: `A caravan from the ${look.tribeName(str(p.tribeId)) ?? 'neighbouring'} people has reached the settlement.`, priority: 'low' };
    case 'trade:offerAccepted': return { kind: 'trade', title: 'Trade accepted', text: `A visiting trader has accepted the deal.`, priority: 'low' };
    case 'world:eventStarted': return { kind: 'event', title: pretty(str(p.kind, 'Event')), text: `${pretty(str(p.kind, 'An event'))} has begun${str(p.region) ? ` in ${pretty(str(p.region))}` : ''}. Look after one another.`, priority: num(p.severity, 1) >= 2 ? 'high' : 'normal' };
    case 'world:eventEnded': return { kind: 'event', title: `${pretty(str(p.kind, 'Event'))} over`, text: `The ${pretty(str(p.kind, 'event')).toLowerCase()} has passed.`, priority: 'low' };
    case 'world:disaster': return { kind: 'event', title: 'Disaster', text: `${pretty(str(p.kind, 'Disaster'))} strikes${str(p.region) ? ` ${pretty(str(p.region))}` : ''}. Take shelter and check on your neighbours.`, priority: 'high' };
    case 'world:milestone': return { kind: 'community', title: 'Milestone', text: str(p.text, 'The settlement reached a milestone.').slice(0, 260), priority: 'normal' };
    case 'world:seasonStarted': return { kind: 'community', title: 'Season change', text: `${pretty(str(p.season, 'A new season'))} begins. Plan the work accordingly.`, priority: 'low' };
    case 'story:loreUnlocked': return { kind: 'discovery', title: 'Lore recovered', text: `A new record has been added to the codex.`, priority: 'normal' };
    case 'story:siteDiscovered': return { kind: 'discovery', title: 'Site discovered', text: `A significant place was found in ${pretty(str(p.region, 'the frontier'))}.`, priority: 'high' };
    case 'villager:needCritical': {
      const n = look.villagerName(str(p.id)) ?? 'A villager';
      return { kind: 'community', title: 'Someone needs help', text: `${n} is in urgent need of ${str(p.need) === 'hunger' ? 'food' : str(p.need) === 'rest' ? 'rest' : str(p.need) === 'health' ? 'care' : 'company'}.`, priority: 'high' };
    }
    case 'economy:famine': return { kind: 'community', title: 'Famine report', text: `The ${look.tribeName(str(p.tribeId)) ?? 'neighbouring'} people are going hungry.`, priority: 'normal' };
    case 'economy:shortage': return { kind: 'trade', title: 'Shortage', text: `${look.tribeName(str(p.tribeId)) ?? 'A neighbouring tribe'} is short of ${pretty(str(p.good, 'goods'))}.`, priority: 'low' };
    case 'player:regionChanged':
      return p.isNewDiscovery === true ? { kind: 'discovery', title: 'New region', text: `You have entered ${pretty(str(p.to, 'unknown land'))} for the first time.`, priority: 'normal' } : null;
    case 'player:died': return { kind: 'system', title: 'Collapsed', text: `You were lost to ${str(p.cause, 'the wilds')}. The settlement will remember.`, priority: 'high' };
    case 'vitals:critical': return { kind: 'system', title: 'Warning', text: `Your ${str(p.stat, 'vitals')} is critical.`, priority: 'high' };
    case 'wildlife:sacredKilled': return { kind: 'diplomacy', title: 'Sacred animal slain', text: `A sacred animal was killed. Word of it will travel.`, priority: 'high' };
    default: return null;
  }
}

export function toMessage(draft: CommsDraft, id: string, ts: number): CommsMessage {
  return {
    id, kind: draft.kind, title: draft.title.slice(0, 60), text: draft.text.slice(0, 280), ts, priority: draft.priority ?? 'normal',
    ...(draft.source ? { source: draft.source.slice(0, 40) } : {}),
  };
}

/** Messages with the same kind+title+text within `windowMs` are dropped (events often fire in bursts). */
export class Deduper {
  private readonly seen = new Map<string, number>();
  constructor(private readonly windowMs = 4000) {}
  allow(key: string, now: number): boolean {
    for (const [k, t] of this.seen) if (now - t > this.windowMs) this.seen.delete(k);
    if (this.seen.has(key)) return false;
    this.seen.set(key, now);
    return true;
  }
}
