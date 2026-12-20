import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import http from 'node:http';
import net from 'node:net';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createEmberwakeServer, readOptionsFromEnv } from '../lib/server.mjs';
import { acceptKey, connectClient, encodeFrame } from '../lib/ws.mjs';
import { ProfileStore, normalizeFriendCode } from '../lib/profiles.mjs';

class TestClient {
  constructor(conn) {
    this.conn = conn; this.queue = []; this.waiters = []; this.closed = null;
    conn.on('message', (text) => {
      const msg = JSON.parse(text);
      const i = this.waiters.findIndex((w) => w.match(msg));
      if (i >= 0) this.waiters.splice(i, 1)[0].resolve(msg); else this.queue.push(msg);
    });
    conn.on('close', (code) => { this.closed = code; for (const w of this.waiters) w.reject(new Error(`closed ${code}`)); this.waiters = []; });
  }
  static async open(url, opts) { return new TestClient(await connectClient(url, opts)); }
  send(obj) { this.conn.sendText(JSON.stringify(obj)); }
  next(type, timeout = 2000) {
    const match = typeof type === 'function' ? type : (m) => m.t === type;
    const i = this.queue.findIndex(match);
    if (i >= 0) return Promise.resolve(this.queue.splice(i, 1)[0]);
    return new Promise((resolve, reject) => {
      const w = { match, resolve: (m) => { clearTimeout(timer); resolve(m); }, reject };
      const timer = setTimeout(() => { this.waiters = this.waiters.filter((x) => x !== w); reject(new Error(`timeout waiting for ${typeof type === 'string' ? type : 'predicate'}`)); }, timeout);
      this.waiters.push(w);
    });
  }
  async hello(name, extra = {}) {
    this.send({ t: 'hello', name, color: 0x765044, ...extra });
    const welcome = await this.next((m) => m.t === 'welcome' || m.t === 'error');
    return welcome;
  }
  close() { this.conn.terminate(); }
}

describe('ProfileStore persistence hardening', () => {
  it('ignores malformed persisted credentials without crashing authentication', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'emberwake-profiles-'));
    const file = path.join(dir, 'profiles.json');
    try {
      fs.writeFileSync(file, JSON.stringify({ schema: 1, profiles: [
        { id: '0123456789abcdef', secretHash: 'short-hash', friendCode: 'ABCD-EFGH', name: 'Broken' },
        { id: 'fedcba9876543210', secretHash: 'a'.repeat(64), friendCode: 'WXYZ-2345', name: 'Valid' },
      ] }));
      const store = new ProfileStore({ file });
      assert.equal(store.profiles.size, 1);
      assert.equal(store.get('0123456789abcdef'), null);
      assert.equal(store.get('fedcba9876543210').name, 'Valid');
      assert.deepEqual(store.authenticate({ profileId: 'fedcba9876543210', secret: 'wrong' }), { ok: false, code: 'bad_credentials' });
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('rejects an invalid in-memory credential hash safely', () => {
    const store = new ProfileStore();
    store.profiles.set('0123456789abcdef', { id: '0123456789abcdef', secretHash: 'bad', friendCode: 'ABCD-EFGH' });
    assert.deepEqual(store.authenticate({ profileId: '0123456789abcdef', secret: 'anything' }), { ok: false, code: 'bad_credentials' });
  });
});

describe('EMBERWAKE cooperative server', () => {
  let app; let url; let port; const clients = [];
  const open = async (opts) => { const c = await TestClient.open(url, opts); clients.push(c); return c; };

  before(async () => {
    app = createEmberwakeServer({ port: 0, host: '127.0.0.1', dataDir: null, resumeGraceMs: 400, hostGraceMs: 400, heartbeatMs: 60_000, newProfilesPerIpPerHour: 1000 });
    port = await app.listen();
    url = `ws://127.0.0.1:${port}/ws`;
  });
  after(async () => { for (const c of clients) c.close(); await app.close(); });

  it('serves a health document', async () => {
    const body = await new Promise((resolve, reject) => {
      http.get({ host: '127.0.0.1', port, path: '/health' }, (res) => { let d = ''; res.on('data', (c) => (d += c)); res.on('end', () => resolve(JSON.parse(d))); }).on('error', reject);
    });
    assert.equal(body.ok, true);
    assert.equal(body.service, 'emberwake-server');
  });

  it('uses a fail-closed browser-origin allow-list by default', async () => {
    const defaults = readOptionsFromEnv({});
    assert.ok(defaults.allowedOrigins.includes('https://srivarshan3005-oss.github.io'));
    assert.ok(defaults.allowedOrigins.includes('http://localhost:5173'));
    const guarded = createEmberwakeServer({ port: 0, host: '127.0.0.1', dataDir: null });
    const p = await guarded.listen();
    await assert.rejects(connectClient(`ws://127.0.0.1:${p}/ws`, { origin: 'https://untrusted.example' }), /403/);
    const allowed = await connectClient(`ws://127.0.0.1:${p}/ws`, { origin: 'https://srivarshan3005-oss.github.io' });
    allowed.terminate();
    const noOrigin = await connectClient(`ws://127.0.0.1:${p}/ws`);
    noOrigin.terminate();
    await guarded.close();
  });

  it('rejects a bad websocket handshake and honors the origin allow-list', async () => {
    const status = await new Promise((resolve) => {
      const socket = net.connect(port, '127.0.0.1', () => socket.write(`GET /ws HTTP/1.1\r\nHost: x\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Key: short\r\nSec-WebSocket-Version: 13\r\n\r\n`));
      socket.on('data', (d) => { resolve(String(d).split('\r\n')[0]); socket.destroy(); });
    });
    assert.match(status, /400/);
    const restricted = createEmberwakeServer({ port: 0, host: '127.0.0.1', dataDir: null, allowedOrigins: ['https://example.github.io'] });
    const p = await restricted.listen();
    await assert.rejects(connectClient(`ws://127.0.0.1:${p}/ws`, { origin: 'https://evil.example' }), /403/);
    const ok = await connectClient(`ws://127.0.0.1:${p}/ws`, { origin: 'https://example.github.io' });
    ok.terminate();
    await restricted.close();
  });

  it('creates a profile once and re-authenticates it with the stored secret', async () => {
    const a = await open();
    const w = await a.hello('  Mira   <b>Stone</b> ');
    assert.equal(w.t, 'welcome');
    assert.ok(w.secret && w.profile.profileId && /^[A-Z0-9]{4}-[A-Z0-9]{4}$/.test(w.profile.friendCode));
    assert.equal(w.profile.name, 'Mira bStone/b');
    assert.ok(Array.isArray(w.iceServers) && w.iceServers.length > 0);
    a.close();
    const b = await open();
    const again = await b.hello('Mira', { profileId: w.profile.profileId, secret: w.secret });
    assert.equal(again.t, 'welcome');
    assert.equal(again.secret, undefined);
    assert.equal(again.profile.profileId, w.profile.profileId);
    const c = await open();
    const bad = await c.hello('Mallory', { profileId: w.profile.profileId, secret: 'wrong' });
    assert.equal(bad.t, 'error');
    assert.equal(bad.code, 'bad_credentials');
  });

  it('runs room lifecycle: create, list, join, full, leave and host-close', async () => {
    const host = await open(); const g1 = await open(); const g2 = await open();
    const hw = await host.hello('Host'); const w1 = await g1.hello('One'); await g2.hello('Two');
    host.send({ t: 'room.create', public: true, maxPlayers: 2, seed: 1234 });
    const joined = await host.next('room.joined');
    assert.equal(joined.room.members.length, 1);
    assert.equal(joined.room.seed, 1234);
    assert.equal(joined.room.hostId, hw.profile.profileId);
    g1.send({ t: 'room.list' });
    const list = await g1.next('room.list');
    assert.ok(list.rooms.some((r) => r.code === joined.room.code && r.players === 1));
    g1.send({ t: 'room.join', code: joined.room.code.toLowerCase() });
    const j1 = await g1.next('room.joined');
    assert.equal(j1.room.members.length, 2);
    const hostView = await host.next((m) => m.t === 'room' && m.room.members.length === 2);
    assert.ok(hostView.room.members.some((m) => m.profileId === w1.profile.profileId && m.connected));
    g2.send({ t: 'room.join', code: joined.room.code });
    assert.equal((await g2.next('error')).code, 'room_full');
    g2.send({ t: 'room.join', code: 'ZZZZZZ' });
    assert.equal((await g2.next('error')).code, 'room_not_found');
    g1.send({ t: 'room.leave' });
    await g1.next('room.left');
    await host.next((m) => m.t === 'room' && m.room.members.length === 1);
    g1.send({ t: 'room.join', code: joined.room.code });
    await g1.next('room.joined');
    host.send({ t: 'room.leave' });
    const closed = await g1.next('room.closed');
    assert.equal(closed.reason, 'host_left');
  });

  it('relays signaling and fallback data only between members of the same room', async () => {
    const host = await open(); const guest = await open(); const outsider = await open();
    const hw = await host.hello('Host'); const gw = await guest.hello('Guest'); const ow = await outsider.hello('Out');
    host.send({ t: 'room.create' });
    const { room } = await host.next('room.joined');
    guest.send({ t: 'room.join', code: room.code });
    await guest.next('room.joined');
    host.send({ t: 'sig', to: gw.profile.profileId, link: 'L1', kind: 'offer', data: { sdp: 'v=0' } });
    const sig = await guest.next('sig');
    assert.deepEqual([sig.from, sig.link, sig.kind, sig.data.sdp], [hw.profile.profileId, 'L1', 'offer', 'v=0']);
    guest.send({ t: 'relay', to: hw.profile.profileId, data: '{"v":1}' });
    assert.equal((await host.next('relay')).data, '{"v":1}');
    outsider.send({ t: 'sig', to: hw.profile.profileId, link: 'x', kind: 'offer', data: {} });
    assert.equal((await outsider.next('error')).code, 'not_in_room');
    host.send({ t: 'sig', to: ow.profile.profileId, link: 'x', kind: 'offer', data: {} });
    assert.equal((await host.next('error')).code, 'bad_target');
    host.send({ t: 'relay', to: gw.profile.profileId, data: 'x'.repeat(16_001) });
    assert.equal((await host.next('error')).code, 'bad_relay');
    host.send({ t: 'sig', to: gw.profile.profileId, link: 'x', kind: 'nuke', data: {} });
    assert.equal((await host.next('error')).code, 'bad_signal');
  });

  it('keeps a disconnected member slot during the grace period and resumes it', async () => {
    const host = await open(); const guest = await open();
    await host.hello('Host'); const gw = await guest.hello('Guest');
    host.send({ t: 'room.create' });
    const { room } = await host.next('room.joined');
    guest.send({ t: 'room.join', code: room.code });
    await guest.next('room.joined');
    guest.close();
    const dropped = await host.next((m) => m.t === 'room' && m.room.members.some((x) => x.profileId === gw.profile.profileId && !x.connected));
    assert.equal(dropped.room.members.length, 2);
    const back = await open();
    await back.hello('Guest', { profileId: gw.profile.profileId, secret: gw.secret });
    const resumed = await back.next('room.joined');
    assert.equal(resumed.resumed, true);
    assert.equal(resumed.room.code, room.code);
    await host.next((m) => m.t === 'room' && m.room.members.every((x) => x.connected));
    // Without a resume the slot is released after the grace period.
    back.close();
    await host.next((m) => m.t === 'room' && m.room.members.length === 1, 3000);
  });

  it('implements real friend requests, presence and invitations', async () => {
    const a = await open(); const b = await open();
    const aw = await a.hello('Alice'); const bw = await b.hello('Bob');
    a.send({ t: 'friend.request', code: 'AAAA-AAAA' });
    assert.equal((await a.next('error')).code, 'friend_code_not_found');
    a.send({ t: 'friend.request', code: aw.profile.friendCode });
    assert.equal((await a.next('error')).code, 'cannot_friend_self');
    a.send({ t: 'friend.request', code: bw.profile.friendCode.toLowerCase().replace('-', ' ') });
    const bNotice = await b.next('notice');
    assert.equal(bNotice.kind, 'friend.request');
    const bFriends = await b.next((m) => m.t === 'friends' && m.incoming.length === 1);
    assert.equal(bFriends.incoming[0].profileId, aw.profile.profileId);
    b.send({ t: 'friend.accept', profileId: aw.profile.profileId });
    const aFriends = await a.next((m) => m.t === 'friends' && m.friends.length === 1);
    assert.equal(aFriends.friends[0].online, true);
    assert.equal(aFriends.friends[0].name, 'Bob');
    // Invitations require a room and a real, online friend.
    a.send({ t: 'invite', to: bw.profile.profileId });
    assert.equal((await a.next('error')).code, 'not_in_room');
    a.send({ t: 'room.create' });
    const { room } = await a.next('room.joined');
    a.send({ t: 'invite', to: bw.profile.profileId });
    const invite = await b.next('invite');
    assert.equal(invite.code, room.code);
    assert.equal(invite.from.profileId, aw.profile.profileId);
    // Presence is real: offline friends cannot be invited and show offline.
    b.close();
    const offline = await a.next((m) => m.t === 'friends' && m.friends[0]?.online === false);
    assert.equal(offline.friends[0].online, false);
    a.send({ t: 'invite', to: bw.profile.profileId });
    assert.equal((await a.next('error')).code, 'recipient_offline');
  });

  it('closes connections that send oversized frames or exceed the message rate', async () => {
    const c = await open();
    await c.hello('Big');
    c.conn.socket.write(encodeFrame(0x1, 'x'.repeat(70_000), true));
    await new Promise((resolve) => c.conn.on('close', resolve));
    const d = await open();
    await d.hello('Spam');
    for (let i = 0; i < 400; i++) d.send({ t: 'ping', stamp: i });
    await new Promise((resolve) => d.conn.on('close', resolve));
    assert.ok(d.closed === 1008 || d.closed === 1006 || d.closed === 1000);
  });

  it('answers a ping with the same stamp before authentication', async () => {
    const c = await open();
    c.send({ t: 'ping', stamp: 42 });
    assert.equal((await c.next('pong')).stamp, 42);
  });
});

describe('websocket framing', () => {
  it('derives the RFC 6455 accept key', () => {
    assert.equal(acceptKey('dGhlIHNhbXBsZSBub25jZQ=='), 's3pPLMBiTxaQ9kYGzzhZRbK+xOo=');
  });
  it('reassembles fragmented messages and handles split chunks', async () => {
    const received = [];
    const { WebSocketConnection } = await import('../lib/ws.mjs');
    const { PassThrough } = await import('node:stream');
    const socket = new PassThrough();
    socket.setNoDelay = () => {};
    const conn = new WebSocketConnection(socket, { maxPayload: 1000 });
    conn.on('message', (m) => received.push(m));
    const first = Buffer.from(encodeFrame(0x1, 'hel', true)); first[0] &= 0x7f; // clear FIN
    const second = encodeFrame(0x0, 'lo', true);
    const joined = Buffer.concat([first, second]);
    socket.emit('data', joined.subarray(0, 5));
    socket.emit('data', joined.subarray(5));
    assert.deepEqual(received, ['hello']);
    assert.equal(crypto.randomBytes(1).length, 1);
  });
});

describe('profile store', () => {
  it('normalizes friend codes and persists to disk atomically', async () => {
    assert.equal(normalizeFriendCode('abcd efgh'), 'ABCD-EFGH');
    assert.equal(normalizeFriendCode('short'), '');
    const fs = await import('node:fs'); const os = await import('node:os'); const path = await import('node:path');
    const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'ew-')), 'p.json');
    const store = new ProfileStore({ file, saveDelayMs: 5 });
    const { profile, secret } = store.authenticate({ name: 'Persist' });
    const other = store.authenticate({ name: 'Other' }).profile;
    assert.equal(store.request(profile.id, other.friendCode).ok, true);
    store.flush();
    const reloaded = new ProfileStore({ file });
    assert.equal(reloaded.authenticate({ profileId: profile.id, secret }).ok, true);
    assert.equal(reloaded.get(other.id).incoming.has(profile.id), true);
    assert.equal(reloaded.authenticate({ profileId: profile.id, secret: 'nope' }).ok, false);
  });
});

describe('security and reliability', () => {
  let app; let url; const clients = [];
  const open = async () => { const c = await TestClient.open(url); clients.push(c); return c; };
  before(async () => {
    app = createEmberwakeServer({ port: 0, host: '127.0.0.1', dataDir: null, resumeGraceMs: 300, hostGraceMs: 300, heartbeatMs: 60_000, newProfilesPerIpPerHour: 1000 });
    url = `ws://127.0.0.1:${await app.listen()}/ws`;
  });
  after(async () => { for (const c of clients) c.close(); await app.close(); });

  async function room(n = 2) {
    const host = await open(); const hw = await host.hello('Host');
    host.send({ t: 'room.create', maxPlayers: 4 });
    const { room: r } = await host.next('room.joined');
    const guests = [];
    for (let i = 1; i < n; i++) { const g = await open(); const w = await g.hello(`G${i}`); g.send({ t: 'room.join', code: r.code }); await g.next('room.joined'); guests.push({ g, w }); }
    return { host, hw, guests, code: r.code };
  }

  it('enforces host-only room controls: guests cannot update, lock, kick or rename', async () => {
    const { host, hw, guests, code } = await room(3);
    const [a, b] = guests;
    for (const msg of [{ t: 'room.update', locked: true }, { t: 'room.update', state: 'playing' }, { t: 'room.update', name: 'hijack' }, { t: 'room.update', public: true }]) {
      a.g.send(msg);
      assert.equal((await a.g.next('error')).code, 'not_host');
    }
    a.g.send({ t: 'room.kick', profileId: b.w.profile.profileId });
    assert.equal((await a.g.next('error')).code, 'not_host');
    a.g.send({ t: 'room.kick', profileId: hw.profile.profileId });
    assert.equal((await a.g.next('error')).code, 'not_host');
    assert.equal(app.rooms.get(code).members.size, 3);
    assert.equal(app.rooms.get(code).locked, false);
    host.send({ t: 'room.kick', profileId: hw.profile.profileId });
    assert.equal((await host.next('error')).code, 'bad_target');
    host.send({ t: 'room.kick', profileId: 'abcdef0123456789' });
    assert.equal((await host.next('error')).code, 'bad_target');
  });

  it('a kicked player cannot rejoin the same room; a locked room refuses newcomers', async () => {
    const { host, guests, code } = await room(2);
    const [a] = guests;
    host.send({ t: 'room.kick', profileId: a.w.profile.profileId });
    await a.g.next('room.left');
    a.g.send({ t: 'room.join', code });
    assert.equal((await a.g.next('error')).code, 'room_banned');
    const c = await open(); await c.hello('Late');
    host.send({ t: 'room.update', locked: true });
    await host.next((m) => m.t === 'room' && m.room.locked);
    c.send({ t: 'room.join', code });
    assert.equal((await c.next('error')).code, 'room_locked');
  });

  it('closes a room whose host disappears (stale room cleanup) and notifies guests', async () => {
    const { host, guests, code } = await room(2);
    host.close();
    const closed = await guests[0].g.next('room.closed', 3000);
    assert.equal(closed.code, code);
    assert.equal(app.rooms.has(code), false);
  });

  it('removes rooms when the last member leaves and never leaks empty rooms', async () => {
    const before = app.rooms.size;
    const { host, guests } = await room(2);
    guests[0].g.send({ t: 'room.leave' }); await guests[0].g.next('room.left');
    host.send({ t: 'room.leave' }); await host.next('room.left');
    await new Promise((r) => setTimeout(r, 50));
    assert.equal(app.rooms.size, before);
  });

  it('rejects malformed, mistyped and abusive messages without crashing', async () => {
    const c = await open();
    await c.hello('Fuzz');
    const bad = [null, 5, 'x', [], {}, { t: 5 }, { t: 'room.create', maxPlayers: 'many', public: 'yes', name: { a: 1 }, seed: -5 }, { t: 'room.join', code: { x: 1 } },
      { t: 'sig', to: 5, link: {}, kind: [] }, { t: 'relay', to: 'abcdef0123456789', data: 5 }, { t: 'friend.request', code: [] }, { t: 'friend.accept', profileId: '../../etc' },
      { t: 'invite', to: {} }, { t: 'profile', name: { toString: 1 }, color: 'red' }, { t: '__proto__' }, { t: 'room.kick' }, { t: 'room.update', seed: 1e99 }];
    for (const msg of bad) c.conn.sendText(JSON.stringify(msg));
    c.conn.sendText('{not json'); c.conn.sendText('[' .repeat(5000));
    await new Promise((r) => setTimeout(r, 200));
    c.send({ t: 'ping', stamp: 7 });
    assert.equal((await c.next('pong')).stamp, 7);
  });

  it('survives abrupt socket destruction mid-frame and half-open handshakes', async () => {
    const c = await open(); await c.hello('Cut');
    c.conn.socket.write(Buffer.from([0x81, 0xfe, 0x10]));
    c.conn.socket.destroy();
    await new Promise((resolve) => net.connect(app.server.address().port, '127.0.0.1', function () { this.write('GET /ws HTTP/1.1\r\nUpgrade: websocket\r\n'); setTimeout(() => { this.destroy(); resolve(); }, 50); }));
    const probe = await open();
    probe.send({ t: 'ping', stamp: 1 });
    assert.equal((await probe.next('pong')).stamp, 1);
  });

  it('throttles anonymous profile creation per address', async () => {
    const limited = createEmberwakeServer({ port: 0, host: '127.0.0.1', dataDir: null, newProfilesPerIpPerHour: 3 });
    const lurl = `ws://127.0.0.1:${await limited.listen()}/ws`;
    const results = [];
    for (let i = 0; i < 5; i++) { const c = new TestClient(await connectClient(lurl)); results.push((await c.hello(`P${i}`)).t); c.close(); }
    assert.deepEqual(results, ['welcome', 'welcome', 'welcome', 'error', 'error']);
    await limited.close();
  });

  it('closes connections that exceed the byte budget', async () => {
    const c = await open(); await c.hello('Flood');
    const big = JSON.stringify({ t: 'relay', to: 'abcdef0123456789', data: 'x'.repeat(15_000) });
    for (let i = 0; i < 260; i++) c.conn.sendText(big);
    await new Promise((resolve) => c.conn.on('close', resolve));
    assert.ok([1008, 1006, 1000].includes(c.closed));
  });

  it('does not let a client impersonate another profile or reuse a stolen id without its secret', async () => {
    const a = await open(); const w = await a.hello('Owner');
    const b = await open();
    const stolen = await b.hello('Thief', { profileId: w.profile.profileId, secret: 'guess' });
    assert.equal(stolen.code, 'bad_credentials');
    const c = await open();
    c.send({ t: 'room.create' });
    assert.equal((await c.next('error')).code, 'not_authenticated');
  });
});
