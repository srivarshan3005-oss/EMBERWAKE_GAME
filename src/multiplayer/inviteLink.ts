/** Join-by-link: `?room=CODE` on the game URL. */
export function roomFromSearch(search: string): string | null {
  const code = (new URLSearchParams(search).get('room') ?? '').trim().toUpperCase();
  return /^[A-Z0-9]{6}$/.test(code) ? code : null;
}

/** The current game URL with the room added; other options (such as a custom server) are kept. */
export function inviteLink(href: string, code: string): string {
  const url = new URL(href);
  url.searchParams.set('room', code);
  url.hash = '';
  return url.toString();
}
