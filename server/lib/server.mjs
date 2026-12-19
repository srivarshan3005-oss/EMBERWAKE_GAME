// EMBERWAKE cooperative backend: rooms, WebRTC signaling relay, data-relay fallback,
// player profiles, friends, presence and invitations. Zero dependencies; Node >= 20.
// The frontend stays a static site (GitHub Pages compatible) and talks to this server over wss://.
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import https from 'node:https';
import path from 'node:path';
import { handleUpgrade } from './ws.mjs';
import { ProfileStore, sanitizeColor, sanitizeName } from './profiles.mjs';

export const SERVER_VERSION = '1.0.0';
export const PROTOCOL = 1;
const ROOM_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const DEFAULT_ICE = [{ urls: 'stun:stun.l.google.com:19302' }, { urls: 'stun:stun1.l.google.com:19302' }];
const DEFAULT_ALLOWED_ORIGINS = Object.freeze([
  'https://srivarshan3005-oss.github.io',
  'http://localhost:5173', 'http://127.0.0.1:5173',
  'http://localhost:4173', 'http://127.0.0.1:4173',
]);

export const LIMITS = Object.freeze({
  maxFrame: 64 * 1024,
  relayChars: 16_000,
  sigChars: 60_000,
  messagesPerSecond: 300,
  bytesPerSecond: 3 * 1024 * 1024,
  newProfilesPerIpPerHour: 20,
  maxProfiles: 50_000,
  maxRooms: 500,
  minPlayers: 2,
  maxPlayers: 4,
});

function parseList(value) {
  return String(value ?? '').split(',').map((s) => s.trim()).filter(Boolean);
}

export function readOptionsFromEnv(env = process.env) {
  let iceServers = DEFAULT_ICE;
  if (env.EMBERWAKE_ICE_SERVERS) {
    try {
      const parsed = JSON.parse(env.EMBERWAKE_ICE_SERVERS);
      if (Array.isArray(parsed)) iceServers = parsed;
    } catch { console.warn('[emberwake-server] EMBERWAKE_ICE_SERVERS is not valid JSON; using default STUN servers.'); }
  }
  return {
    port: Number(env.PORT ?? env.EMBERWAKE_PORT ?? 8787),
    host: env.EMBERWAKE_HOST ?? '0.0.0.0',
    dataDir: env.EMBERWAKE_DATA_DIR ?? path.resolve(process.cwd(), 'server', 'data'),
    allowedOrigins: env.EMBERWAKE_ALLOWED_ORIGINS === undefined ? [...DEFAULT_ALLOWED_ORIGINS] : parseList(env.EMBERWAKE_ALLOWED_ORIGINS),
    maxConnectionsPerIp: Number(env.EMBERWAKE_MAX_CONN_PER_IP ?? 30),
    trustProxy: env.EMBERWAKE_TRUST_PROXY === '1',
    tlsCert: env.EMBERWAKE_TLS_CERT, tlsKey: env.EMBERWAKE_TLS_KEY,
    iceServers,
  };
}

function roomCode(existing) {
  for (let attempt = 0; attempt < 50; attempt++) {
    const bytes = crypto.randomBytes(6);
    let code = '';
    for (let i = 0; i < 6; i++) code += ROOM_ALPHABET[bytes[i] % ROOM_ALPHABET.length];
    if (!existing.has(code)) return code;
  }
  throw new Error('could not allocate a room code');
}
function normalizeRoomCode(value) {
  return String(value ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6);
}
const isRecord = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
const isId = (v) => typeof v === 'string' && /^[a-f0-9]{8,64}$/.test(v);

/**
 * @param {object} options
 * @returns {{ server: http.Server, listen: () => Promise<number>, close: () => Promise<void>, stats: () => object, profiles: ProfileStore, rooms: Map<string, any> }}
 */
export function createEmberwakeServer(options = {}) {
  const cfg = {
    port: 8787, host: '127.0.0.1', dataDir: null, allowedOrigins: [...DEFAULT_ALLOWED_ORIGINS], maxConnectionsPerIp: 30, trustProxy: false,
    iceServers: DEFAULT_ICE, newProfilesPerIpPerHour: LIMITS.newProfilesPerIpPerHour, resumeGraceMs: 60_000, hostGraceMs: 60_000, heartbeatMs: 25_000, silentMs: 70_000,
    ...options,
  };
  const profiles = new ProfileStore({ file: cfg.dataDir ? path.join(cfg.dataDir, 'profiles.json') : null });
  /** @type {Map<string, any>} */ const rooms = new Map();
  /** @type {Map<string, Client>} */ const online = new Map();
  /** @type {Map<string, number>} */ const perIp = new Map();
  /** @type {Map<string, number[]>} */ const newProfileLog = new Map();
  const allClients = new Set();

  const httpHandler = (req, res) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
    if (req.method === 'OPTIONS') { res.writeHead(204).end(); return; }
    const url = new URL(req.url ?? '/', 'http://localhost');
    if (url.pathname === '/health') {
      res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
      res.end(JSON.stringify({ ok: true, service: 'emberwake-server', version: SERVER_VERSION, protocol: PROTOCOL, online: online.size, rooms: rooms.size }));
      return;
    }
    res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('EMBERWAKE cooperative server. Connect with a WebSocket client at /ws. Health: /health\n');
  };

  const tlsReady = cfg.tlsCert && cfg.tlsKey;
  const server = tlsReady
    ? https.createServer({ cert: fs.readFileSync(cfg.tlsCert), key: fs.readFileSync(cfg.tlsKey) }, httpHandler)
    : http.createServer(httpHandler);

  const originAllowed = (origin) => {
    // Origin is a browser boundary, not authentication. Non-browser clients may
    // omit it, but browser origins fail closed unless explicitly allow-listed.
    if (!origin) return true;
    if (cfg.allowedOrigins.includes('*')) return true;
    return cfg.allowedOrigins.includes(origin);
  };

  class Client {
    constructor(conn, ip) {
      this.conn = conn; this.ip = ip; this.profileId = null; this.roomCode = null;
      this.alive = true; this.lastSeen = Date.now(); this.windowStart = Date.now(); this.windowCount = 0; this.closed = false;
    }
    send(obj) {
      if (this.closed || this.conn.readyState !== 1) return false;
      if (this.conn.bufferedAmount > 4 * 1024 * 1024) { this.conn.close(1013, 'slow consumer'); return false; }
      try { return this.conn.sendText(JSON.stringify(obj)); } catch { return false; }
    }
    error(code, message, ref) { this.send({ t: 'error', code, message: message ?? code, ...(ref ? { ref } : {}) }); }
  }

  // ---------- Rooms ----------
  function roomView(room) {
    return {
      code: room.code, name: room.name, hostId: room.hostId, maxPlayers: room.maxPlayers, public: room.isPublic,
      locked: room.locked, state: room.state, seed: room.seed,
      members: [...room.members.values()].map((m) => {
        const p = profiles.get(m.profileId);
        return { profileId: m.profileId, name: p?.name ?? 'Wayfarer', color: p?.color ?? 0x46534d, connected: m.connected, isHost: m.profileId === room.hostId };
      }),
    };
  }
  function broadcastRoom(room, exceptId = null) {
    const view = { t: 'room', room: roomView(room) };
    for (const m of room.members.values()) {
      if (m.profileId === exceptId) continue;
      online.get(m.profileId)?.send(view);
    }
  }
  function closeRoom(room, reason) {
    if (!rooms.delete(room.code)) return;
    clearTimeout(room.hostTimer);
    for (const m of room.members.values()) {
      clearTimeout(m.timer);
      const c = online.get(m.profileId);
      if (c && c.roomCode === room.code) { c.roomCode = null; c.send({ t: 'room.closed', code: room.code, reason }); }
    }
    notifyAllFriendsOfRoom(room);
  }
  function removeMember(room, profileId, reason) {
    const m = room.members.get(profileId);
    if (!m) return;
    clearTimeout(m.timer);
    room.members.delete(profileId);
    const c = online.get(profileId);
    if (c && c.roomCode === room.code) { c.roomCode = null; c.send({ t: 'room.left', code: room.code, reason }); }
    if (profileId === room.hostId || room.members.size === 0) { closeRoom(room, profileId === room.hostId ? 'host_left' : 'empty'); return; }
    broadcastRoom(room);
    pushFriendsOf(profileId);
  }
  function notifyAllFriendsOfRoom(room) {
    for (const m of room.members.values()) pushFriendsOf(m.profileId);
  }

  function memberDisconnected(client) {
    const room = client.roomCode ? rooms.get(client.roomCode) : null;
    if (!room) return;
    const m = room.members.get(client.profileId);
    if (!m) return;
    m.connected = false;
    clearTimeout(m.timer);
    m.timer = setTimeout(() => {
      if (!room.members.get(client.profileId)?.connected) removeMember(room, client.profileId, 'timeout');
    }, client.profileId === room.hostId ? cfg.hostGraceMs : cfg.resumeGraceMs);
    m.timer.unref?.();
    broadcastRoom(room);
  }

  // ---------- Friends ----------
  function friendsPayload(profileId) {
    const p = profiles.get(profileId);
    if (!p) return null;
    const view = (id) => profiles.publicView(id);
    const friends = [...p.friends].map((id) => {
      const v = view(id);
      if (!v) return null;
      const c = online.get(id);
      const room = c?.roomCode ? rooms.get(c.roomCode) : null;
      return {
        ...v, online: Boolean(c),
        roomCode: room && !room.locked && room.members.size < room.maxPlayers ? room.code : null,
      };
    }).filter(Boolean);
    return {
      t: 'friends', friendCode: p.friendCode, friends,
      incoming: [...p.incoming].map(view).filter(Boolean), outgoing: [...p.outgoing].map(view).filter(Boolean),
    };
  }
  function pushFriends(profileId) {
    const c = online.get(profileId);
    if (!c) return;
    const payload = friendsPayload(profileId);
    if (payload) c.send(payload);
  }
  function pushFriendsOf(profileId) {
    pushFriends(profileId);
    const p = profiles.get(profileId);
    if (!p) return;
    for (const id of p.friends) pushFriends(id);
  }

  // ---------- Message handling ----------
  function onHello(client, msg) {
    if (client.profileId) return client.error('already_authenticated');
    const creating = !(typeof msg.profileId === 'string' && msg.profileId);
    if (creating) {
      const now = Date.now();
      const log = (newProfileLog.get(client.ip) ?? []).filter((t) => now - t < 3_600_000);
      if (log.length >= cfg.newProfilesPerIpPerHour) return client.error('too_many_profiles', 'Too many new profiles were created from this address. Try again later.');
      if (profiles.profiles.size >= LIMITS.maxProfiles) return client.error('server_full', 'This server is not accepting new profiles.');
      log.push(now);
      newProfileLog.set(client.ip, log);
    }
    const result = profiles.authenticate({
      profileId: typeof msg.profileId === 'string' ? msg.profileId : undefined,
      secret: msg.secret, name: msg.name, color: msg.color,
    });
    if (!result.ok) return client.error(result.code, 'Profile credentials were rejected. Clear the stored profile to create a new one.');
    const profile = result.profile;
    const previous = online.get(profile.id);
    if (previous && previous !== client) { previous.send({ t: 'replaced' }); previous.profileId = null; previous.conn.close(4000, 'replaced by a newer connection'); }
    client.profileId = profile.id;
    online.set(profile.id, client);
    client.send({
      t: 'welcome', protocol: PROTOCOL, serverVersion: SERVER_VERSION,
      profile: { profileId: profile.id, name: profile.name, color: profile.color, friendCode: profile.friendCode },
      ...(result.secret ? { secret: result.secret } : {}),
      iceServers: cfg.iceServers, limits: { maxPlayers: LIMITS.maxPlayers, relayChars: LIMITS.relayChars },
    });
    // Resume a room slot held during the grace period.
    for (const room of rooms.values()) {
      const m = room.members.get(profile.id);
      if (!m) continue;
      m.connected = true; clearTimeout(m.timer);
      client.roomCode = room.code;
      client.send({ t: 'room.joined', resumed: true, room: roomView(room), you: profile.id });
      broadcastRoom(room, profile.id);
      break;
    }
    pushFriends(profile.id);
    const p = profiles.get(profile.id);
    for (const id of p?.friends ?? []) pushFriends(id);
  }

  function requireAuth(client) {
    if (!client.profileId) { client.error('not_authenticated', 'Send hello first.'); return false; }
    return true;
  }
  function requireRoom(client) {
    const room = client.roomCode ? rooms.get(client.roomCode) : null;
    if (!room) { client.error('not_in_room'); return null; }
    return room;
  }

  function handle(client, msg) {
    if (!isRecord(msg) || typeof msg.t !== 'string') return client.error('bad_message');
    client.lastSeen = Date.now();
    switch (msg.t) {
      case 'hello': return onHello(client, msg);
      case 'ping': return void client.send({ t: 'pong', stamp: msg.stamp ?? 0 });
    }
    if (!requireAuth(client)) return;
    const me = client.profileId;
    switch (msg.t) {
      case 'profile': {
        const p = profiles.update(me, { name: msg.name, color: msg.color === undefined ? undefined : sanitizeColor(msg.color) });
        if (!p) return;
        client.send({ t: 'profile', profile: { profileId: p.id, name: p.name, color: p.color, friendCode: p.friendCode } });
        const room = client.roomCode ? rooms.get(client.roomCode) : null;
        if (room) broadcastRoom(room);
        pushFriendsOf(me);
        return;
      }
      case 'room.create': {
        if (client.roomCode) return client.error('already_in_room', 'Leave your current room first.');
        if (rooms.size >= LIMITS.maxRooms) return client.error('server_full');
        const code = roomCode(rooms);
        const maxPlayers = Number.isInteger(msg.maxPlayers) ? Math.min(LIMITS.maxPlayers, Math.max(LIMITS.minPlayers, msg.maxPlayers)) : 4;
        const room = {
          code, name: sanitizeName(msg.name, `${profiles.get(me)?.name ?? 'Wayfarer'}'s world`), hostId: me, maxPlayers,
          isPublic: msg.public === true, locked: false, state: 'lobby',
          seed: Number.isInteger(msg.seed) && msg.seed >= 0 && msg.seed <= 0xffffffff ? msg.seed : null,
          members: new Map([[me, { profileId: me, connected: true, timer: null }]]), banned: new Set(), hostTimer: null, createdAt: Date.now(),
        };
        rooms.set(code, room);
        client.roomCode = code;
        client.send({ t: 'room.joined', room: roomView(room), you: me });
        pushFriendsOf(me);
        return;
      }
      case 'room.join': {
        if (client.roomCode) return client.error('already_in_room', 'Leave your current room first.');
        const room = rooms.get(normalizeRoomCode(msg.code));
        if (!room) return client.error('room_not_found', 'No room with that code. Codes are 6 characters.');
        if (room.locked) return client.error('room_locked', 'The host has locked this room.');
        if (room.banned.has(me)) return client.error('room_banned', 'The host removed you from this room.');
        if (room.members.size >= room.maxPlayers) return client.error('room_full', 'This room is full.');
        room.members.set(me, { profileId: me, connected: true, timer: null });
        client.roomCode = room.code;
        client.send({ t: 'room.joined', room: roomView(room), you: me });
        broadcastRoom(room, me);
        pushFriendsOf(me);
        return;
      }
      case 'room.leave': {
        const room = requireRoom(client);
        if (room) removeMember(room, me, 'left');
        return;
      }
      case 'room.update': {
        const room = requireRoom(client);
        if (!room) return;
        if (room.hostId !== me) return client.error('not_host');
        if (msg.state === 'lobby' || msg.state === 'playing') room.state = msg.state;
        if (typeof msg.locked === 'boolean') room.locked = msg.locked;
        if (typeof msg.public === 'boolean') room.isPublic = msg.public;
        if (typeof msg.name === 'string') room.name = sanitizeName(msg.name, room.name);
        if (Number.isInteger(msg.seed) && msg.seed >= 0 && msg.seed <= 0xffffffff) room.seed = msg.seed;
        broadcastRoom(room);
        notifyAllFriendsOfRoom(room);
        return;
      }
      case 'room.kick': {
        const room = requireRoom(client);
        if (!room) return;
        if (room.hostId !== me) return client.error('not_host');
        if (!isId(msg.profileId) || msg.profileId === me || !room.members.has(msg.profileId)) return client.error('bad_target');
        room.banned.add(msg.profileId);
        removeMember(room, msg.profileId, 'kicked');
        return;
      }
      case 'room.list': {
        const list = [...rooms.values()].filter((r) => r.isPublic && !r.locked && r.members.size < r.maxPlayers).slice(0, 50)
          .map((r) => ({ code: r.code, name: r.name, players: r.members.size, maxPlayers: r.maxPlayers, state: r.state, host: profiles.get(r.hostId)?.name ?? 'Wayfarer' }));
        client.send({ t: 'room.list', rooms: list });
        return;
      }
      case 'sig': case 'relay': {
        const room = requireRoom(client);
        if (!room) return;
        if (!isId(msg.to) || !room.members.has(msg.to) || msg.to === me) return client.error('bad_target');
        const target = online.get(msg.to);
        if (!target || target.roomCode !== room.code) return client.error('peer_offline', 'That player is not connected.', msg.t);
        if (msg.t === 'relay') {
          if (typeof msg.data !== 'string' || msg.data.length === 0 || msg.data.length > LIMITS.relayChars) return client.error('bad_relay');
          target.send({ t: 'relay', from: me, data: msg.data });
        } else {
          const kind = msg.kind;
          if (!['offer', 'answer', 'ice', 'restart', 'bye'].includes(kind) || typeof msg.link !== 'string' || msg.link.length > 64) return client.error('bad_signal');
          const encoded = JSON.stringify(msg.data ?? null);
          if (encoded.length > LIMITS.sigChars) return client.error('bad_signal', 'Signal too large.');
          target.send({ t: 'sig', from: me, link: msg.link, kind, data: msg.data ?? null });
        }
        return;
      }
      case 'friend.request': {
        const r = profiles.request(me, msg.code);
        if (!r.ok) return client.error(r.code, friendErrorText(r.code), 'friend.request');
        pushFriends(me); pushFriends(r.other);
        const other = online.get(r.other);
        if (other && r.state === 'requested') other.send({ t: 'notice', kind: 'friend.request', from: profiles.publicView(me) });
        return;
      }
      case 'friend.accept': case 'friend.decline': case 'friend.remove': {
        if (!isId(msg.profileId)) return client.error('bad_target');
        const r = msg.t === 'friend.accept' ? profiles.accept(me, msg.profileId)
          : msg.t === 'friend.decline' ? profiles.decline(me, msg.profileId) : profiles.remove(me, msg.profileId);
        if (!r.ok) return client.error(r.code, friendErrorText(r.code), msg.t);
        pushFriends(me); pushFriends(msg.profileId);
        return;
      }
      case 'friend.list': return pushFriends(me);
      case 'invite': {
        const room = requireRoom(client);
        if (!room) return;
        if (!isId(msg.to) || !profiles.areFriends(me, msg.to)) return client.error('not_friends', 'You can only invite friends.');
        if (room.members.size >= room.maxPlayers || room.locked) return client.error('room_full');
        const target = online.get(msg.to);
        if (!target) return client.error('recipient_offline', 'That friend is offline.');
        target.send({ t: 'invite', from: profiles.publicView(me), code: room.code, roomName: room.name });
        client.send({ t: 'invite.sent', to: msg.to });
        return;
      }
      default:
        client.error('unknown_message', `Unknown message type ${msg.t.slice(0, 24)}`);
    }
  }

  function friendErrorText(code) {
    return {
      friend_code_not_found: 'No player has that friend code.', cannot_friend_self: 'That is your own friend code.',
      already_friends: 'You are already friends.', request_pending: 'A request is already pending.',
      friend_list_full: 'A friend list is full.', recipient_busy: 'That player has too many pending requests.',
      no_such_request: 'There is no such friend request.',
    }[code] ?? code;
  }

  function onDisconnect(client) {
    if (client.closed) return;
    client.closed = true;
    allClients.delete(client);
    const n = (perIp.get(client.ip) ?? 1) - 1;
    if (n <= 0) perIp.delete(client.ip); else perIp.set(client.ip, n);
    if (client.profileId && online.get(client.profileId) === client) {
      online.delete(client.profileId);
      memberDisconnected(client);
      profiles.touch(client.profileId);
      pushFriendsOf(client.profileId);
    }
  }

  server.on('upgrade', (req, socket, head) => {
    const url = new URL(req.url ?? '/', 'http://localhost');
    if (url.pathname !== '/ws' && url.pathname !== '/') { socket.destroy(); return; }
    const forwarded = cfg.trustProxy ? String(req.headers['x-forwarded-for'] ?? '').split(',')[0].trim() : '';
    const ip = forwarded || req.socket.remoteAddress || 'unknown';
    if ((perIp.get(ip) ?? 0) >= cfg.maxConnectionsPerIp) {
      socket.write('HTTP/1.1 429 Too Many Requests\r\nConnection: close\r\nContent-Length: 0\r\n\r\n'); socket.destroy(); return;
    }
    const conn = handleUpgrade(req, socket, head, { maxPayload: LIMITS.maxFrame, verifyOrigin: originAllowed });
    if (!conn) return;
    perIp.set(ip, (perIp.get(ip) ?? 0) + 1);
    const client = new Client(conn, ip);
    allClients.add(client);
    conn.on('pong', () => { client.alive = true; });
    conn.on('error', () => { /* connection teardown is handled by 'close' */ });
    conn.on('close', () => onDisconnect(client));
    conn.on('message', (data, isBinary) => {
      if (isBinary) return client.error('binary_unsupported');
      const now = Date.now();
      if (now - client.windowStart >= 1000) { client.windowStart = now; client.windowCount = 0; client.windowBytes = 0; }
      client.windowBytes = (client.windowBytes ?? 0) + data.length;
      if (++client.windowCount > LIMITS.messagesPerSecond || client.windowBytes > LIMITS.bytesPerSecond) { conn.close(1008, 'rate limit'); return; }
      let msg;
      try { msg = JSON.parse(data); } catch { return client.error('bad_json'); }
      try { handle(client, msg); } catch (err) { console.warn('[emberwake-server] handler error:', err); client.error('server_error'); }
    });
  });

  const heartbeat = setInterval(() => {
    const now = Date.now();
    for (const c of allClients) {
      if (!c.alive && now - c.lastSeen > cfg.silentMs) { c.conn.terminate(); continue; }
      c.alive = false;
      c.conn.ping();
    }
  }, cfg.heartbeatMs);
  heartbeat.unref?.();

  return {
    server, profiles, rooms,
    stats: () => ({ online: online.size, rooms: rooms.size, connections: allClients.size }),
    listen: () => new Promise((resolve, reject) => {
      server.once('error', reject);
      server.listen(cfg.port, cfg.host, () => { server.off('error', reject); resolve(server.address().port); });
    }),
    close: () => new Promise((resolve) => {
      clearInterval(heartbeat);
      for (const room of rooms.values()) { clearTimeout(room.hostTimer); for (const m of room.members.values()) clearTimeout(m.timer); }
      for (const c of [...allClients]) c.conn.terminate();
      profiles.flush();
      server.close(() => resolve());
      server.closeAllConnections?.();
    }),
  };
}
