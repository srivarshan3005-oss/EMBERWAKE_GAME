import * as THREE from 'three';
import { afterEach, describe, expect, it } from 'vitest';
import { EventBus } from '@/core/EventBus';
import { ServiceRegistry } from '@/core/ServiceRegistry';
import { Tokens } from '@/shared/tokens';
import { CivilizationWorldToken } from '@/civilization/FoundationCivilizationModule';
import { CreatureVisualModule } from '@/expansion/CreatureVisualModule';
import { PlayerAvatar } from '@/player/PlayerAvatar';
import { expressionForDialogue, speechDuration } from '@/character/dialogueFace';
import { setCharacterQuality } from '@/character/lod';

afterEach(() => { setCharacterQuality('high'); });

describe('dialogue face mapping (pure)', () => {
  it('maps topics and bonds to expressions, and leaves unknown input alone', () => {
    expect(expressionForDialogue('health', 'friend')?.name).toBe('pain');
    expect(expressionForDialogue('rest', 'stranger')?.name).toBe('tired');
    expect(expressionForDialogue('greeting', 'close')?.name).toBe('happy');
    expect(expressionForDialogue('greeting', 'rival')?.name).toBe('angry');
    expect(expressionForDialogue('greeting', 'stranger')).toBeNull();
    for (const t of [undefined, null, 5, 'weather', {}]) expect(expressionForDialogue(t, 'friend')).toBeNull();
    for (const t of ['health', 'hunger', 'rest', 'social', 'time', 'mission', 'research', 'company'] as const) { const e = expressionForDialogue(t, 'friend')!; expect(e.intensity).toBeGreaterThan(0); expect(e.intensity).toBeLessThanOrEqual(1); }
  });
  it('speech duration grows with text and is zero for empty text', () => {
    expect(speechDuration('')).toBe(0); expect(speechDuration('Hello there, traveller.')).toBeGreaterThan(0.5);
    expect(speechDuration('Hello there, traveller. The harvest looks good this year.')).toBeGreaterThan(speechDuration('Hello there, traveller.'));
  });
});

function boot() {
  const services = new ServiceRegistry(); const events = new EventBus<never>() as unknown as EventBus<Record<string, unknown>>;
  const scene = new THREE.Scene(); const camera = new THREE.PerspectiveCamera();
  const list: Array<Record<string, unknown>> = [];
  services.register(Tokens.Game, { phase: 'playing' } as never);
  services.register(Tokens.Player, { position: new THREE.Vector3() } as never);
  services.register(CivilizationWorldToken, { civ: { villagers: { list: () => list } }, wildlife: { viewsNear: () => [], sp: () => ({ name: 'x', diet: 'herbivore' }) } } as never);
  const mod = new CreatureVisualModule(); mod.init({ services, events, render: { scene, camera } } as never);
  const frame = (s: number): void => { for (let t = 0; t < s; t += 1 / 30) mod.update({ dt: 1 / 30, realDt: 1 / 30, time: t, alpha: 0 }); };
  const add = (id: string, x = 5): void => { list.push({ id, name: id, position: { x, y: 0, z: 0 }, needs: { hunger: 80, rest: 80, social: 80, health: 100 }, activity: null }); };
  const av = (id: string) => (mod as unknown as { villagers: Map<string, { avatar?: PlayerAvatar }> }).villagers.get(id)?.avatar;
  const say = (p: unknown) => (events as unknown as { emit: (t: string, p: unknown) => void }).emit('npc:spoke', p);
  return { mod, frame, add, av, say, camera };
}

describe('villagers lip-sync and emote when they speak', () => {
  it('opens the mouth and shows the dialogue expression for the line, then returns to its resting face', () => {
    const g = boot(); g.add('v1'); g.frame(0.5);
    const a = g.av('v1')!; expect(a.face.isSpeaking).toBe(false);
    g.say({ id: 'v1', text: 'I am so tired and my head hurts today.', topic: 'rest', bond: 'friend' });
    expect(a.face.isSpeaking).toBe(true); expect(a.face.currentExpression).toBe('tired');
    let maxOpen = 0; for (let i = 0; i < 60; i++) { g.frame(1 / 30); maxOpen = Math.max(maxOpen, a.face.pose.mouthOpen); }
    expect(maxOpen).toBeGreaterThan(0.2);
    g.frame(6); expect(a.face.isSpeaking).toBe(false);
    g.mod.dispose();
  });
  it('ignores unknown villagers, empty text and distant (culled) villagers; stops listening after dispose', () => {
    const g = boot(); g.add('v1'); g.add('far', 5 + 400); g.camera.position.set(5, 0, 3); g.frame(0.5);
    g.say({ id: 'nobody', text: 'Hello', topic: 'greeting', bond: 'close' });
    g.say({ id: 'v1', text: '', topic: 'rest', bond: 'friend' }); expect(g.av('v1')!.face.isSpeaking).toBe(false);
    expect(g.av('far')?.group.visible ?? false).toBe(false);
    g.say({ id: 'far', text: 'Can you hear me?', topic: 'greeting', bond: 'close' }); expect(g.av('far')?.face.isSpeaking ?? false).toBe(false);
    const a = g.av('v1')!; g.mod.dispose();
    g.say({ id: 'v1', text: 'After dispose', topic: 'rest', bond: 'friend' }); expect(a.face.isSpeaking).toBe(false);
    expect(PlayerAvatar.liveCount).toBe(0);
  });
});
