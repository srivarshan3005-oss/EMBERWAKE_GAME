import { describe, expect, it } from 'vitest';
import { CueDirector, GAMEPLAY_SYNTHS, MUSIC_MODES, musicId, type WorldAudioState } from '@/audio/cueDirector';
import { GameplayAudioModule } from '@/audio/GameplayAudioModule';
import { EventBus } from '@/core/EventBus';
import { ServiceRegistry } from '@/core/ServiceRegistry';
import { Tokens } from '@/shared/tokens';

function fakeAudio(unlocked = true) {
  const played: Array<{ id: string; bus?: string }> = [];
  const registered = new Set<string>();
  return {
    played, registered, unlocked,
    registerSynth: (id: string) => { registered.add(id); }, has: (id: string) => registered.has(id),
    play: (id: string, o?: { bus?: string }) => { played.push({ id, bus: o?.bus }); return null; },
  };
}
const idle: WorldAudioState = { playing: true, moving: false, grounded: true, sprinting: false, weather: 'clear', waterNear: false, missionActive: false };

describe('CueDirector', () => {
  it('registers every original synth once, including all music notes', () => {
    const a = fakeAudio(); new CueDirector(a as never); new CueDirector(a as never);
    for (const id of Object.keys(GAMEPLAY_SYNTHS)) expect(a.registered.has(id)).toBe(true);
    for (const mode of Object.keys(MUSIC_MODES) as Array<keyof typeof MUSIC_MODES>) for (let i = 0; i < MUSIC_MODES[mode].scale.length; i++) expect(a.registered.has(musicId(mode, i))).toBe(true);
  });
  it('is silent while audio is still locked behind the autoplay policy', () => {
    const a = fakeAudio(false); const d = new CueDirector(a as never);
    expect(d.cue('sfx.craft')).toBe(false); d.tick(0.5, idle);
    expect(a.played).toHaveLength(0);
  });
  it('collapses a burst of the same cue into one playback, then allows it again after the gap', () => {
    const a = fakeAudio(); const d = new CueDirector(a as never);
    expect([d.cue('sfx.revive', 1.5), d.cue('sfx.revive', 1.5), d.cue('sfx.revive', 1.5)]).toEqual([true, false, false]);
    d.tick(0.9, { ...idle, playing: false }); d.tick(0.9, { ...idle, playing: false });
    expect(d.cue('sfx.revive', 1.5)).toBe(true);
  });
  it('chooses mining versus gathering by resource', () => {
    const a = fakeAudio(); const d = new CueDirector(a as never);
    d.gathered({ itemId: 'iron_ore', amount: 2 }); d.tick(0.2, { ...idle, playing: false }); d.gathered({ itemId: 'wood', amount: 1 });
    expect(a.played.filter((p) => p.id.startsWith('sfx.')).map((p) => p.id)).toEqual(['sfx.mine', 'sfx.gather']);
  });
  it('tolerates unserialisable payloads', () => {
    const a = fakeAudio(); const d = new CueDirector(a as never); const c: Record<string, unknown> = {}; c['self'] = c;
    expect(() => d.gathered(c)).not.toThrow(); expect(a.played[0]?.id).toBe('sfx.gather');
  });
  it('plays footsteps only while moving on the ground, faster when sprinting', () => {
    const walk = fakeAudio(); const dw = new CueDirector(walk as never, () => 0.99);
    for (let i = 0; i < 20; i++) dw.tick(0.1, { ...idle, moving: true });
    const run = fakeAudio(); const dr = new CueDirector(run as never, () => 0.99);
    for (let i = 0; i < 20; i++) dr.tick(0.1, { ...idle, moving: true, sprinting: true });
    const still = fakeAudio(); const ds = new CueDirector(still as never, () => 0.99);
    for (let i = 0; i < 20; i++) ds.tick(0.1, { ...idle, moving: true, grounded: false });
    const steps = (a: ReturnType<typeof fakeAudio>, id: string) => a.played.filter((p) => p.id === id).length;
    expect(steps(walk, 'sfx.step.walk')).toBeGreaterThanOrEqual(4); expect(steps(run, 'sfx.step.run')).toBeGreaterThan(steps(walk, 'sfx.step.walk'));
    expect(steps(still, 'sfx.step.walk') + steps(still, 'sfx.step.run')).toBe(0);
  });
  it('plays weather and water ambience only in the matching conditions', () => {
    const a = fakeAudio(); const d = new CueDirector(a as never, () => 0.5);
    for (let i = 0; i < 40; i++) d.tick(0.1, idle);
    expect(a.played.some((p) => p.id === 'amb.rain' || p.id === 'amb.water')).toBe(false);
    for (let i = 0; i < 40; i++) d.tick(0.1, { ...idle, weather: 'rain', waterNear: true });
    expect(a.played.some((p) => p.id === 'amb.rain')).toBe(true); expect(a.played.some((p) => p.id === 'amb.water')).toBe(true);
  });
  it('switches score mode between lobby, exploration and mission, always on the music bus', () => {
    const a = fakeAudio(); const d = new CueDirector(a as never);
    const run = (n: number, st: WorldAudioState): void => { for (let i = 0; i < n; i++) d.tick(0.5, st); };
    run(1, { ...idle, playing: false }); run(7, idle); run(7, { ...idle, missionActive: true });
    const ids = a.played.filter((p) => p.id.startsWith('mus.')).map((p) => p.id.split('.')[1]);
    expect(new Set(ids)).toEqual(new Set(['lobby', 'explore', 'mission']));
    expect(ids[0]).toBe('lobby'); expect(ids[ids.length - 1]).toBe('mission');
    expect(a.played.filter((p) => p.id.startsWith('mus.')).every((p) => p.bus === 'music')).toBe(true);
  });
  it('ignores nonsense frame times', () => {
    const a = fakeAudio(); const d = new CueDirector(a as never);
    d.tick(Number.NaN, idle); d.tick(-1, idle); d.tick(5, idle);
    expect(a.played).toHaveLength(0);
  });
});

describe('GameplayAudioModule lifecycle', () => {
  function boot(withAudio = true) {
    const events = new EventBus();
    const services = new ServiceRegistry();
    const a = fakeAudio();
    if (withAudio) services.register(Tokens.Audio, a as never);
    const mod = new GameplayAudioModule();
    mod.init({ events, services } as never);
    return { events: events as unknown as { emit: (t: string, p: unknown) => void }, mod, a };
  }
  it('turns real game events into cues', () => {
    const { events, a } = boot();
    events.emit('craft:completed', {}); events.emit('structure:completed', {}); events.emit('petrified:revived', {});
    expect(a.played.map((p) => p.id)).toEqual(['sfx.craft', 'sfx.build.done', 'sfx.revive']);
  });
  it('does not stack revival cues emitted for the same moment', () => {
    const { events, a } = boot();
    events.emit('petrified:revived', {}); events.emit('revival:completed', {}); events.emit('revival:recruited', {});
    expect(a.played.filter((p) => p.id === 'sfx.revive')).toHaveLength(1);
  });
  it('does not subscribe twice if initialised again', () => {
    const { events, mod, a } = boot();
    mod.init({ events: events as never, services: new ServiceRegistry() } as never);
    events.emit('craft:completed', {});
    expect(a.played).toHaveLength(1);
  });
  it('is inert without a mixer', () => {
    const { events, mod } = boot(false);
    expect(() => events.emit('craft:completed', {})).not.toThrow();
    expect(() => mod.update({ realDt: 0.016 } as never)).not.toThrow();
  });
  it('removes every listener on dispose', () => {
    const { events, mod, a } = boot();
    mod.dispose(); events.emit('craft:completed', {}); events.emit('ui:toast', { kind: 'success' });
    expect(a.played).toHaveLength(0);
  });
});
