import {
  loadStoredProfile, saveStoredProfile, type KeyValueStore, browserStorage,
} from './ServerConfig';

export type SignalingState = 'idle' | 'connecting' | 'online' | 'reconnecting' | 'error';

export interface ServerProfile { profileId: string; name: string; color: number; friendCode: string }
export interface RoomMemberView { profileId: string; name: string; color: number; connected: boolean; isHost: boolean }
export interface RoomView {
  code: string; name: string; hostId: string; maxPlayers: number; public: boolean; locked: boolean;
  state: 'lobby' | 'playing'; seed: number | null; members: RoomMemberView[];
}
export interface FriendView { profileId: string; name: string; color: number; online: boolean; roomCode: string | null }
export interface PersonView { profileId: string; name: string; color: number }
export interface FriendsView { friendCode: string; friends: FriendView[]; incoming: PersonView[]; outgoing: PersonView[] }
export interface PublicRoomView { code: string; name: string; players: number; maxPlayers: number; state: string; host: string }
export interface InviteView { from: PersonView; code: string; roomName: string }

export interface SignalingEvents {
  state: { state: SignalingState; detail: string };
  welcome: { profile: ServerProfile; iceServers: RTCIceServer[]; created: boolean };
  room: { room: RoomView; resumed: boolean; fresh: boolean };
  roomLeft: { reason: string; code: string };
  roomClosed: { reason: string; code: string };
  sig: { from: string; link: string; kind: 'offer' | 'answer' | 'ice' | 'restart' | 'bye'; data: unknown };
  relay: { from: string; data: string };
  friends: FriendsView;
  invite: InviteView;
  notice: { kind: string; from?: PersonView };
  error: { code: string; message: string; ref?: string };
  rooms: PublicRoomView[];
}

type Listener<T> = (payload: T) => void;

/** Tiny typed emitter. */
export class Emitter<E extends object> {
  private readonly map = new Map<keyof E, Set<Listener<never>>>();
  on<K extends keyof E>(type: K, fn: Listener<E[K]>): () => void {
    let set = this.map.get(type);
    if (!set) { set = new Set(); this.map.set(type, set); }
    set.add(fn as Listener<never>);
    return () => { set?.delete(fn as Listener<never>); };
  }
  protected emit<K extends keyof E>(type: K, payload: E[K]): void {
    for (const fn of [...(this.map.get(type) ?? [])]) {
      try { (fn as Listener<E[K]>)(payload); } catch (err) { console.error('[coop] listener failed', err); }
    }
  }
}

export interface SignalingOptions {
  url: string;
  getProfile: () => { name: string; color: number };
  storage?: KeyValueStore | null;
  WebSocketImpl?: typeof WebSocket;
  connectTimeoutMs?: number;
  keepaliveMs?: number;
}

const RESERVED_ERRORS = new Set(['bad_credentials', 'unknown_profile']);
const MAX_INITIAL_ATTEMPTS = 3;

/** Maintains one authenticated WebSocket to the cooperative server, with automatic reconnect. */
export class SignalingClient extends Emitter<SignalingEvents> {
  state: SignalingState = 'idle';
  detail = '';
  profile: ServerProfile | null = null;
  iceServers: RTCIceServer[] = [];
  room: RoomView | null = null;
  friends: FriendsView | null = null;
  invites: InviteView[] = [];
  private socket: WebSocket | null = null;
  private wanted = false;
  private attempts = 0;
  private retryTimer: ReturnType<typeof setTimeout> | null = null;
  private connectTimer: ReturnType<typeof setTimeout> | null = null;
  private keepTimer: ReturnType<typeof setInterval> | null = null;
  private lastRx = 0;
  private readonly storage: KeyValueStore | null;
  private readonly WS: typeof WebSocket;

  constructor(private readonly options: SignalingOptions) {
    super();
    this.storage = options.storage === undefined ? browserStorage() : options.storage;
    this.WS = options.WebSocketImpl ?? WebSocket;
  }

  get url(): string { return this.options.url; }
  get isOnline(): boolean { return this.state === 'online' && this.socket?.readyState === 1; }

  connect(): void {
    this.wanted = true;
    if (this.socket && (this.socket.readyState === 0 || this.socket.readyState === 1)) return;
    this.open();
  }

  disconnect(): void {
    this.wanted = false;
    this.clearTimers();
    const socket = this.socket;
    this.socket = null;
    try { socket?.close(1000, 'client disconnect'); } catch { /* ignore */ }
    this.room = null;
    this.setState('idle', 'Disconnected from the cooperative server.');
  }

  private open(): void {
    this.clearTimers();
    this.setState(this.attempts === 0 ? 'connecting' : 'reconnecting', this.attempts === 0 ? 'Connecting to the cooperative server…' : `Reconnecting (attempt ${this.attempts + 1})…`);
    let socket: WebSocket;
    try { socket = new this.WS(this.options.url); } catch (err) {
      this.fail(`Invalid server address: ${err instanceof Error ? err.message : String(err)}`, false);
      return;
    }
    this.socket = socket;
    this.connectTimer = setTimeout(() => {
      if (this.socket === socket && socket.readyState !== 1) { try { socket.close(); } catch { /* ignore */ } this.onClosed(socket, 'timeout'); }
    }, this.options.connectTimeoutMs ?? 8000);
    socket.onopen = () => {
      if (this.socket !== socket) return;
      if (this.connectTimer) clearTimeout(this.connectTimer);
      this.lastRx = Date.now();
      this.sendHello();
      this.keepTimer = setInterval(() => {
        if (Date.now() - this.lastRx > (this.options.keepaliveMs ?? 20_000) * 2.5) { try { socket.close(); } catch { /* ignore */ } this.onClosed(socket, 'silent'); return; }
        this.send({ t: 'ping', stamp: Date.now() });
      }, this.options.keepaliveMs ?? 20_000);
    };
    socket.onmessage = (event) => { if (this.socket === socket) this.onMessage(event.data); };
    socket.onclose = () => this.onClosed(socket, 'closed');
    socket.onerror = () => { /* onclose follows */ };
  }

  private sendHello(): void {
    const stored = loadStoredProfile(this.storage);
    const profile = this.options.getProfile();
    this.send({ t: 'hello', name: profile.name, color: profile.color, ...(stored ?? {}) });
  }

  private onClosed(socket: WebSocket, why: string): void {
    if (this.socket !== socket) return;
    this.socket = null;
    this.clearTimers();
    if (!this.wanted) return;
    this.attempts++;
    const wasOnline = this.profile !== null;
    if (!wasOnline && this.attempts >= MAX_INITIAL_ATTEMPTS) {
      // Never reached the server: stop retrying in the background (e.g. a localhost default with no server running).
      this.wanted = false;
      this.setState('error', `Could not reach the cooperative server (${why}). Check the address and press “Save & connect” to retry; direct links and offline play are unaffected.`);
      return;
    }
    const delay = Math.min(10_000, 500 * 2 ** Math.min(this.attempts, 5)) + Math.random() * 300;
    this.setState(wasOnline || this.attempts > 1 ? 'reconnecting' : 'error',
      wasOnline ? 'Connection to the cooperative server was lost; retrying…' : `Could not reach the cooperative server (${why}); retrying…`);
    this.retryTimer = setTimeout(() => { if (this.wanted) this.open(); }, delay);
  }

  private onMessage(raw: unknown): void {
    this.lastRx = Date.now();
    if (typeof raw !== 'string' || raw.length > 400_000) return;
    let msg: Record<string, unknown>;
    try { msg = JSON.parse(raw) as Record<string, unknown>; } catch { return; }
    if (typeof msg !== 'object' || msg === null || typeof msg.t !== 'string') return;
    switch (msg.t) {
      case 'welcome': {
        const p = msg.profile as ServerProfile | undefined;
        if (!p || typeof p.profileId !== 'string') return;
        if (typeof msg.secret === 'string') saveStoredProfile({ profileId: p.profileId, secret: msg.secret }, this.storage);
        this.profile = p;
        this.attempts = 0;
        this.iceServers = Array.isArray(msg.iceServers) ? (msg.iceServers as RTCIceServer[]) : [];
        this.setState('online', 'Connected to the cooperative server.');
        this.emit('welcome', { profile: p, iceServers: this.iceServers, created: typeof msg.secret === 'string' });
        break;
      }
      case 'room.joined': {
        const room = msg.room as RoomView;
        this.room = room;
        this.emit('room', { room, resumed: msg.resumed === true, fresh: true });
        break;
      }
      case 'room': {
        const room = msg.room as RoomView;
        this.room = room;
        this.emit('room', { room, resumed: false, fresh: false });
        break;
      }
      case 'room.left': if (this.room && this.room.code === msg.code) this.room = null; this.emit('roomLeft', { reason: String(msg.reason ?? 'left'), code: String(msg.code ?? '') }); break;
      case 'room.closed': if (this.room && this.room.code === msg.code) this.room = null; this.emit('roomClosed', { reason: String(msg.reason ?? 'closed'), code: String(msg.code ?? '') }); break;
      case 'sig':
        if (typeof msg.from === 'string' && typeof msg.link === 'string' && typeof msg.kind === 'string') {
          this.emit('sig', { from: msg.from, link: msg.link, kind: msg.kind as SignalingEvents['sig']['kind'], data: msg.data });
        }
        break;
      case 'relay':
        if (typeof msg.from === 'string' && typeof msg.data === 'string') this.emit('relay', { from: msg.from, data: msg.data });
        break;
      case 'friends': this.friends = msg as unknown as FriendsView; this.emit('friends', this.friends); break;
      case 'invite': {
        const invite = { from: msg.from as PersonView, code: String(msg.code), roomName: String(msg.roomName ?? '') };
        this.invites = [invite, ...this.invites.filter((i) => i.code !== invite.code)].slice(0, 5);
        this.emit('invite', invite);
        break;
      }
      case 'notice': this.emit('notice', { kind: String(msg.kind), ...(msg.from ? { from: msg.from as PersonView } : {}) }); break;
      case 'room.list': this.emit('rooms', (msg.rooms as PublicRoomView[]) ?? []); break;
      case 'replaced': this.wanted = false; this.setState('error', 'Another tab or device took over this profile connection.'); break;
      case 'error': {
        const code = String(msg.code);
        const message = String(msg.message ?? code);
        if (RESERVED_ERRORS.has(code)) {
          // Stored credentials are no longer valid on this server: mint a fresh anonymous profile.
          saveStoredProfile(null, this.storage);
          this.sendHello();
          return;
        }
        this.emit('error', { code, message, ...(typeof msg.ref === 'string' ? { ref: msg.ref } : {}) });
        break;
      }
      default: break;
    }
  }

  send(msg: Record<string, unknown>): boolean {
    const socket = this.socket;
    if (!socket || socket.readyState !== 1) return false;
    try { socket.send(JSON.stringify(msg)); return true; } catch { return false; }
  }

  // ---- High level operations ----
  updateProfile(name: string, color: number): void { this.send({ t: 'profile', name, color }); }
  createRoom(opts: { name?: string; maxPlayers?: number; public?: boolean; seed?: number | null } = {}): boolean {
    return this.send({ t: 'room.create', ...opts, ...(opts.seed === null ? { seed: undefined } : {}) });
  }
  joinRoom(code: string): boolean { return this.send({ t: 'room.join', code }); }
  leaveRoom(): boolean { return this.send({ t: 'room.leave' }); }
  updateRoom(patch: { state?: 'lobby' | 'playing'; locked?: boolean; public?: boolean; name?: string; seed?: number }): boolean { return this.send({ t: 'room.update', ...patch }); }
  kick(profileId: string): boolean { return this.send({ t: 'room.kick', profileId }); }
  listRooms(): boolean { return this.send({ t: 'room.list' }); }
  sendSignal(to: string, link: string, kind: SignalingEvents['sig']['kind'], data: unknown): boolean { return this.send({ t: 'sig', to, link, kind, data }); }
  sendRelay(to: string, data: string): boolean { return this.send({ t: 'relay', to, data }); }
  requestFriend(code: string): boolean { return this.send({ t: 'friend.request', code }); }
  acceptFriend(profileId: string): boolean { return this.send({ t: 'friend.accept', profileId }); }
  declineFriend(profileId: string): boolean { return this.send({ t: 'friend.decline', profileId }); }
  removeFriend(profileId: string): boolean { return this.send({ t: 'friend.remove', profileId }); }
  invite(profileId: string): boolean { return this.send({ t: 'invite', to: profileId }); }
  dismissInvite(code: string): void { this.invites = this.invites.filter((i) => i.code !== code); }

  private setState(state: SignalingState, detail: string): void {
    this.state = state;
    this.detail = detail;
    this.emit('state', { state, detail });
  }
  private fail(detail: string, retry: boolean): void {
    this.wanted = retry;
    this.setState('error', detail);
  }
  private clearTimers(): void {
    if (this.retryTimer) clearTimeout(this.retryTimer);
    if (this.connectTimer) clearTimeout(this.connectTimer);
    if (this.keepTimer) clearInterval(this.keepTimer);
    this.retryTimer = this.connectTimer = null;
    this.keepTimer = null;
  }
}
