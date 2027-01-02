import { describe, expect, it } from 'vitest';
import { inviteLink, roomFromSearch } from '@/multiplayer/inviteLink';

describe('join by link', () => {
  it('reads only a well formed room code', () => {
    expect(roomFromSearch('?room=ab12cd')).toBe('AB12CD');
    for (const bad of ['', '?room=', '?room=ABC', '?room=ABCDEFG', '?room=<b>ab</b>']) expect(roomFromSearch(bad)).toBeNull();
  });
  it('builds a link that keeps the game path and server option', () => {
    const link = inviteLink('https://x.test/EMBERWAKE_GAME/?server=wss%3A%2F%2Fs.test#a', 'AB12CD');
    expect(link).toBe('https://x.test/EMBERWAKE_GAME/?server=wss%3A%2F%2Fs.test&room=AB12CD');
    expect(roomFromSearch(new URL(link).search)).toBe('AB12CD');
  });
});
