import { describe, expect, it } from 'vitest';
import { Deduper, draftForEvent, toMessage, COMMS_EVENTS, type CommsLookup } from '@/comms/CommsRules';
import { conversation, composeDialogue, type DialogueVillager, type DialogueWorld } from '@/comms/Dialogue';
import { cleanText, parseCommsMessage } from '@/comms/types';

const look: CommsLookup = { villagerName: (id) => (id === 'v1' ? 'Mara' : undefined), techName: (id) => (id === 'fire' ? 'Controlled Fire' : undefined), blueprintName: () => undefined, tribeName: (id) => (id === 't1' ? 'Riverfolk' : undefined) };

describe('comms rules', () => {
  it('turns real events into settlement communication', () => {
    expect(draftForEvent('research:completed', { techId: 'fire' }, look)?.text).toContain('Controlled Fire');
    expect(draftForEvent('settlement:populationGrew', { id: 'v1', source: 'immigration' }, look)).toMatchObject({ kind: 'revival', priority: 'high' });
    expect(draftForEvent('settlement:populationGrew', { id: 'v1', source: 'birth' }, look)?.kind).toBe('community');
    expect(draftForEvent('humanity:revived', { name: 'Ken' }, look)?.text).toContain('Ken');
    expect(draftForEvent('diplomacy:contact', { tribeId: 't1' }, look)?.text).toContain('Riverfolk');
    expect(draftForEvent('quest:completed', { title: 'First Fire' }, look)?.kind).toBe('mission');
  });
  it('stays silent for unknown or personal-only noise and tolerates bad payloads', () => {
    expect(draftForEvent('nothing:happened', {}, look)).toBeNull();
    expect(draftForEvent('player:regionChanged', { isNewDiscovery: false }, look)).toBeNull();
    expect(draftForEvent('research:completed', null, look)).not.toBeNull();
    expect(draftForEvent('diplomacy:allianceFormed', { a: 't1', b: 't2' }, look)).toBeNull();
  });
  it('every listened event produces valid bounded messages', () => {
    for (const type of COMMS_EVENTS) {
      const d = draftForEvent(type, { isNewDiscovery: true, text: 'x'.repeat(500), title: 'y'.repeat(500), a: 'player', b: 't1' }, look);
      if (!d) continue;
      const msg = toMessage(d, 'id1', 1);
      expect(parseCommsMessage(msg)).not.toBeNull();
    }
  });
  it('dedupes bursts within the window only', () => {
    const d = new Deduper(1000);
    expect(d.allow('a', 0)).toBe(true);
    expect(d.allow('a', 500)).toBe(false);
    expect(d.allow('a', 1500)).toBe(true);
  });
  it('sanitizes and validates network messages', () => {
    expect(cleanText('<b>hi</b>\n  there', 50)).toBe('b hi /b there');
    expect(parseCommsMessage({ id: 'x', kind: 'npc', title: 't', text: 'hi', ts: 1 })?.priority).toBe('normal');
    expect(parseCommsMessage({ id: 'x', kind: 'npc', title: 't', text: '', ts: 1 })).toBeNull();
    expect(parseCommsMessage('str')).toBeNull();
  });
});

const villager = (over: Partial<DialogueVillager> = {}): DialogueVillager => ({ id: 'v1', name: 'Mara', job: 'farmer', traits: ['sociable'], needs: { hunger: 80, rest: 80, social: 80, health: 90 }, ...over });
const world = (over: Partial<DialogueWorld> = {}): DialogueWorld => ({ hour: 12, raining: false, population: 5, bond: 'friend', openQuestTitles: [], companions: 0, ...over });

describe('NPC dialogue', () => {
  it('reflects the villager state and settlement', () => {
    expect(conversation(villager({ needs: { hunger: 10, rest: 80, social: 80, health: 90 } }), world(), 1)[0]?.topic).toBe('hunger');
    expect(conversation(villager({ needs: { hunger: 80, rest: 80, social: 80, health: 10 } }), world(), 1)[0]?.topic).toBe('health');
    expect(composeDialogue(villager(), world({ raining: true }), 0).some((l) => l.topic === 'weather')).toBe(true);
    expect(composeDialogue(villager(), world({ openQuestTitles: ['Bring Water'] }), 0).some((l) => l.text.includes('Bring Water'))).toBe(true);
    expect(composeDialogue(villager(), world({ companions: 2 }), 0).some((l) => l.topic === 'company')).toBe(true);
    expect(composeDialogue(villager(), world({ population: 2 }), 0).find((l) => l.topic === 'settlement')?.text).toContain('few of us');
  });
  it('depends on the bond, varies with the pick and never repeats a line in one conversation', () => {
    expect(composeDialogue(villager(), world({ bond: 'stranger' }), 0)[0]?.text).toContain('Mara');
    const a = conversation(villager(), world(), 1).map((l) => l.text);
    const b = conversation(villager(), world(), 2).map((l) => l.text);
    expect(a).not.toEqual(b);
    expect(new Set(a).size).toBe(a.length);
    expect(conversation(villager({ job: 'mystery', traits: [] }), world(), 3).length).toBeGreaterThan(1);
  });
});
