import { describe, expect, it } from 'vitest';
import { MarkerStore, MAX_MARKERS_PER_OWNER } from '@/multiplayer/coop/MarkerStore';
import { mergeIceServers, normalizeServerUrl, resolveServerUrl, sanitizeIceServers } from '@/multiplayer/net/ServerConfig';
import { proximityGain } from '@/multiplayer/net/VoiceChat';
import type { MarkerWire } from '@/multiplayer/DuoProtocol';

const m = (id: string, owner = 'a'): MarkerWire => ({ id, kind: 'point', x: 0, y: 0, z: 0, label: 'x', owner, ownerName: owner });
const memory = (init: Record<string, string> = {}) => { const d = { ...init }; return { getItem: (k: string) => d[k] ?? null, setItem: (k: string, v: string) => { d[k] = v; }, removeItem: (k: string) => { delete d[k]; } }; };

describe('markers', () => {
  it('limits markers per owner by evicting the oldest', () => {
    const s = new MarkerStore();
    for (let i = 0; i < MAX_MARKERS_PER_OWNER + 2; i++) s.add(m(`m${i}`));
    expect(s.list()).toHaveLength(MAX_MARKERS_PER_OWNER);
    expect(s.get('m0')).toBeUndefined();
    expect(s.get(`m${MAX_MARKERS_PER_OWNER + 1}`)).toBeDefined();
    s.add(m('other', 'b'));
    s.removeByOwner('a');
    expect(s.list().map((x) => x.id)).toEqual(['other']);
  });
});

describe('server configuration', () => {
  it('normalizes server addresses', () => {
    expect(normalizeServerUrl('localhost:8787')).toBe('ws://localhost:8787/ws');
    expect(normalizeServerUrl('https://play.example.org')).toBe('wss://play.example.org/ws');
    expect(normalizeServerUrl('wss://play.example.org/custom')).toBe('wss://play.example.org/custom');
    expect(normalizeServerUrl('javascript:alert(1)')).toBeNull();
    expect(normalizeServerUrl('')).toBeNull();
  });
  it('resolves query > saved > build-time > localhost default, and never invents a remote server', () => {
    expect(resolveServerUrl({ search: '?server=wss://q.example/ws', storage: memory({ 'emberwake.coop.server': 'wss://s.example/ws' }), hostname: 'x.github.io' })).toBe('wss://q.example/ws');
    expect(resolveServerUrl({ search: '', storage: memory({ 'emberwake.coop.server': 'wss://s.example/ws' }), hostname: 'x.github.io' })).toBe('wss://s.example/ws');
    expect(resolveServerUrl({ search: '', storage: memory(), buildTime: 'wss://b.example', hostname: 'x.github.io' })).toBe('wss://b.example/ws');
    expect(resolveServerUrl({ search: '', storage: memory(), hostname: 'localhost' })).toBe('ws://localhost:8787/ws');
    expect(resolveServerUrl({ search: '', storage: memory(), hostname: 'someone.github.io' })).toBeNull();
  });
  it('sanitizes and merges ICE servers', () => {
    const clean = sanitizeIceServers([{ urls: 'turn:t.example:3478', username: 'u', credential: 'c' }, { urls: 'http://evil' }, 'x', { urls: ['stun:a', 'file:b'] }]);
    expect(clean).toHaveLength(2);
    expect(clean[1]?.urls).toBe('stun:a');
    expect(mergeIceServers([{ urls: 'stun:a' }], [{ urls: 'stun:a' }, { urls: 'stun:b' }])).toHaveLength(2);
  });
});

describe('proximity voice', () => {
  it('is full inside the near radius, silent beyond the far radius and monotonic between', () => {
    expect(proximityGain(0)).toBe(1);
    expect(proximityGain(10)).toBe(1);
    expect(proximityGain(60)).toBe(0);
    expect(proximityGain(Number.NaN)).toBe(0);
    expect(proximityGain(20)).toBeGreaterThan(proximityGain(30));
    expect(proximityGain(27.5)).toBeCloseTo(0.5, 5);
  });
});
