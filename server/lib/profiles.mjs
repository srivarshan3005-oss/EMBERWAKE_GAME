// Persistent player profiles + friend graph. No passwords: a profile is claimed by a random
// secret generated on the client; only its SHA-256 hash is stored. Presence is in-memory only.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const FRIEND_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export const MAX_FRIENDS = 100;
export const MAX_PENDING_REQUESTS = 50;

export function sanitizeName(value, fallback = 'Wayfarer') {
  // eslint-disable-next-line no-control-regex
  const text = typeof value === 'string' ? value.replace(/[\u0000-\u001f\u007f<>]/g, '').replace(/\s+/g, ' ').trim() : '';
  return text.slice(0, 18) || fallback;
}
export function sanitizeColor(value) {
  return Number.isInteger(value) && value >= 0 && value <= 0xffffff ? value : 0x46534d;
}
export function hashSecret(secret) {
  return crypto.createHash('sha256').update(String(secret)).digest('hex');
}
function randomId(bytes) { return crypto.randomBytes(bytes).toString('hex'); }
function randomFriendCode() {
  let out = '';
  const bytes = crypto.randomBytes(8);
  for (let i = 0; i < 8; i++) out += FRIEND_CODE_ALPHABET[bytes[i] % FRIEND_CODE_ALPHABET.length];
  return `${out.slice(0, 4)}-${out.slice(4)}`;
}
export function normalizeFriendCode(value) {
  const raw = String(value ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  return raw.length === 8 ? `${raw.slice(0, 4)}-${raw.slice(4)}` : '';
}

export class ProfileStore {
  /** @param {{ file?: string|null, saveDelayMs?: number }} options  file=null keeps everything in memory. */
  constructor({ file = null, saveDelayMs = 400 } = {}) {
    this.file = file;
    this.saveDelayMs = saveDelayMs;
    /** @type {Map<string, any>} */
    this.profiles = new Map();
    this.byCode = new Map();
    this.timer = null;
    this.dirty = false;
    this.load();
  }

  load() {
    if (!this.file) return;
    try {
      const raw = JSON.parse(fs.readFileSync(this.file, 'utf8'));
      if (!raw || raw.schema !== 1 || !Array.isArray(raw.profiles)) return;
      for (const p of raw.profiles) {
        // Treat the on-disk profile file as untrusted input: a truncated or manually
        // edited hash must not make timingSafeEqual throw during a later login.
        if (typeof p?.id !== 'string' || !/^[a-f0-9]{16}$/.test(p.id)
          || typeof p.secretHash !== 'string' || !/^[a-f0-9]{64}$/.test(p.secretHash)
          || typeof p.friendCode !== 'string' || !/^[A-Z0-9]{4}-[A-Z0-9]{4}$/.test(p.friendCode)
          || this.profiles.has(p.id) || this.byCode.has(p.friendCode)) continue;
        const profile = {
          id: p.id, secretHash: p.secretHash, friendCode: p.friendCode, name: sanitizeName(p.name), color: sanitizeColor(p.color),
          friends: new Set(Array.isArray(p.friends) ? p.friends.filter((x) => typeof x === 'string') : []),
          incoming: new Set(Array.isArray(p.incoming) ? p.incoming.filter((x) => typeof x === 'string') : []),
          outgoing: new Set(Array.isArray(p.outgoing) ? p.outgoing.filter((x) => typeof x === 'string') : []),
          createdAt: Number(p.createdAt) || Date.now(), lastSeen: Number(p.lastSeen) || 0,
        };
        this.profiles.set(profile.id, profile);
        this.byCode.set(profile.friendCode, profile.id);
      }
    } catch (err) {
      if (err?.code !== 'ENOENT') console.warn(`[emberwake-server] could not read profile store: ${err.message}`);
    }
  }

  markDirty() {
    if (!this.file) return;
    this.dirty = true;
    if (this.timer) return;
    this.timer = setTimeout(() => { this.timer = null; this.flush(); }, this.saveDelayMs);
    this.timer.unref?.();
  }

  flush() {
    if (!this.file || !this.dirty) return;
    this.dirty = false;
    const data = {
      schema: 1,
      profiles: [...this.profiles.values()].map((p) => ({
        id: p.id, secretHash: p.secretHash, friendCode: p.friendCode, name: p.name, color: p.color,
        friends: [...p.friends], incoming: [...p.incoming], outgoing: [...p.outgoing], createdAt: p.createdAt, lastSeen: p.lastSeen,
      })),
    };
    try {
      fs.mkdirSync(path.dirname(this.file), { recursive: true });
      const tmp = `${this.file}.${process.pid}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify(data));
      fs.renameSync(tmp, this.file);
    } catch (err) {
      console.warn(`[emberwake-server] could not save profile store: ${err.message}`);
    }
  }

  /**
   * Claim or create a profile.
   * Returns { ok:true, profile, secret? } (secret only when a new profile was minted) or { ok:false, code }.
   */
  authenticate({ profileId, secret, name, color }) {
    if (typeof profileId === 'string' && profileId) {
      const profile = this.profiles.get(profileId);
      if (!profile) return { ok: false, code: 'unknown_profile' };
      // The load path validates persisted hashes, but keep authentication defensive
      // if a ProfileStore is populated or modified by an embedding application.
      if (typeof secret !== 'string' || !/^[a-f0-9]{64}$/.test(profile.secretHash)
        || !crypto.timingSafeEqual(Buffer.from(hashSecret(secret), 'hex'), Buffer.from(profile.secretHash, 'hex'))) {
        return { ok: false, code: 'bad_credentials' };
      }
      if (name !== undefined) profile.name = sanitizeName(name, profile.name);
      if (color !== undefined) profile.color = sanitizeColor(color);
      profile.lastSeen = Date.now();
      this.markDirty();
      return { ok: true, profile };
    }
    const newSecret = randomId(24);
    let friendCode = randomFriendCode();
    while (this.byCode.has(friendCode)) friendCode = randomFriendCode();
    const profile = {
      id: randomId(8), secretHash: hashSecret(newSecret), friendCode, name: sanitizeName(name), color: sanitizeColor(color),
      friends: new Set(), incoming: new Set(), outgoing: new Set(), createdAt: Date.now(), lastSeen: Date.now(),
    };
    this.profiles.set(profile.id, profile);
    this.byCode.set(friendCode, profile.id);
    this.markDirty();
    return { ok: true, profile, secret: newSecret };
  }

  get(id) { return this.profiles.get(id) ?? null; }
  findByCode(code) { const id = this.byCode.get(normalizeFriendCode(code)); return id ? this.profiles.get(id) ?? null : null; }

  update(id, { name, color }) {
    const p = this.profiles.get(id);
    if (!p) return null;
    if (name !== undefined) p.name = sanitizeName(name, p.name);
    if (color !== undefined) p.color = sanitizeColor(color);
    this.markDirty();
    return p;
  }

  touch(id) { const p = this.profiles.get(id); if (p) { p.lastSeen = Date.now(); this.markDirty(); } }

  /** Send a friend request by friend code. Auto-accepts when the other side already asked. */
  request(fromId, code) {
    const from = this.profiles.get(fromId);
    const to = this.findByCode(code);
    if (!from) return { ok: false, code: 'unknown_profile' };
    if (!to) return { ok: false, code: 'friend_code_not_found' };
    if (to.id === from.id) return { ok: false, code: 'cannot_friend_self' };
    if (from.friends.has(to.id)) return { ok: false, code: 'already_friends' };
    if (from.friends.size >= MAX_FRIENDS || to.friends.size >= MAX_FRIENDS) return { ok: false, code: 'friend_list_full' };
    if (from.incoming.has(to.id)) return this.accept(from.id, to.id);
    if (from.outgoing.has(to.id)) return { ok: false, code: 'request_pending' };
    if (to.incoming.size >= MAX_PENDING_REQUESTS) return { ok: false, code: 'recipient_busy' };
    from.outgoing.add(to.id);
    to.incoming.add(from.id);
    this.markDirty();
    return { ok: true, state: 'requested', other: to.id };
  }

  accept(id, otherId) {
    const me = this.profiles.get(id);
    const other = this.profiles.get(otherId);
    if (!me || !other || !me.incoming.has(otherId)) return { ok: false, code: 'no_such_request' };
    me.incoming.delete(otherId);
    other.outgoing.delete(id);
    me.friends.add(otherId);
    other.friends.add(id);
    this.markDirty();
    return { ok: true, state: 'friends', other: otherId };
  }

  decline(id, otherId) {
    const me = this.profiles.get(id);
    const other = this.profiles.get(otherId);
    if (!me || !other) return { ok: false, code: 'unknown_profile' };
    me.incoming.delete(otherId);
    other.outgoing.delete(id);
    this.markDirty();
    return { ok: true, state: 'declined', other: otherId };
  }

  remove(id, otherId) {
    const me = this.profiles.get(id);
    const other = this.profiles.get(otherId);
    if (!me || !other) return { ok: false, code: 'unknown_profile' };
    me.friends.delete(otherId); other.friends.delete(id);
    me.outgoing.delete(otherId); other.incoming.delete(id);
    me.incoming.delete(otherId); other.outgoing.delete(id);
    this.markDirty();
    return { ok: true, state: 'removed', other: otherId };
  }

  areFriends(a, b) { return this.profiles.get(a)?.friends.has(b) ?? false; }

  /** Public view of another profile (never includes secrets). */
  publicView(id) {
    const p = this.profiles.get(id);
    return p ? { profileId: p.id, name: p.name, color: p.color } : null;
  }
}
