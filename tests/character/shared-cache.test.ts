import { describe, expect, it } from 'vitest';
import { RefCountedCache } from '@/character/sharedCache';

describe('RefCountedCache', () => {
  it('creates once, reuses, and disposes exactly once when the last holder releases', () => {
    const disposed: string[] = [];
    const cache = new RefCountedCache<{ id: string }>((v) => disposed.push(v.id));
    let created = 0;
    const make = (): { id: string } => ({ id: `r${++created}` });
    const a = cache.acquire('k', make);
    const b = cache.acquire('k', make);
    expect(a).toBe(b);
    expect(created).toBe(1);
    expect(cache.refsOf('k')).toBe(2);
    cache.release('k');
    expect(disposed).toEqual([]);
    cache.release('k');
    expect(disposed).toEqual(['r1']);
    expect(cache.size).toBe(0);
  });
  it('ignores unknown or double releases and recreates after full release', () => {
    const disposed: number[] = [];
    const cache = new RefCountedCache<number>((v) => disposed.push(v));
    cache.release('missing');
    cache.acquire('x', () => 1);
    cache.release('x');
    cache.release('x');
    expect(disposed).toEqual([1]);
    expect(cache.acquire('x', () => 2)).toBe(2);
  });
  it('clear disposes everything', () => {
    const disposed: number[] = [];
    const cache = new RefCountedCache<number>((v) => disposed.push(v));
    cache.acquire('a', () => 1); cache.acquire('b', () => 2);
    cache.clear();
    expect(disposed.sort()).toEqual([1, 2]);
    expect(cache.size).toBe(0);
  });
});
