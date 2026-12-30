import {
  decodeManualSignal, encodeManualSignal, parseDuoPacket,
  type DuoConnectionState, type DuoPacket, type DuoRole,
} from '../DuoProtocol';
import { PeerLink, type LinkSignal, type LinkState } from './PeerLink';
import { DEFAULT_STUN, loadCustomIceServers, mergeIceServers } from './ServerConfig';
import type { RoomView, SignalingClient } from './SignalingClient';
import type { LookWire } from '@/character/appearanceWire';

export type PeerState = 'connecting' | 'ready' | 'reconnecting';
export type PeerTransport = 'webrtc' | 'relay' | 'none';

export interface NetPeer {
  /** Remote player id (the server profile id in room mode, the hello peer id in manual mode). */
  id: string;
  key: string;
  name: string;
  color: number;
  role: DuoRole;
  state: PeerState;
  transport: PeerTransport;
  rttMs: number | null;
  helloed: boolean;
  voiceCapable: boolean;
  /** Customised character look announced in the peer's hello (absent for older peers). */
  look?: LookWire | undefined;
  detail: string;
  lastRx: number;
  link: PeerLink | null;
  relay: boolean;
  fallbackTimer: ReturnType<typeof setTimeout> | null;
  lastPingAt: number;
  sentPingStamp: number;
  inboundWindowStart: number;
  inboundCount: number;
  invalidCount: number;
}

export interface CoopNetworkHandlers {
  onStatus?(status: DuoConnectionState, detail: string): void;
  onPeerReady?(peer: NetPeer): void;
  onPeerUpdate?(peer: NetPeer): void;
  onPeerGone?(peer: NetPeer, reason: string): void;
  onPacket?(peer: NetPeer, packet: DuoPacket): void;
  onRoom?(room: RoomView | null): void;
}

export interface CoopNetworkOptions {
  getIdentity(): { name: string; color: number; look?: LookWire | null };
  getSeed(): number;
  getSignaling(): SignalingClient | null;
  voiceSupported?: boolean;
  forceRelay?: () => boolean;
  PeerConnectionImpl?: typeof RTCPeerConnection;
  now?: () => number;
}

const HEARTBEAT_MS = 3000;
const SOFT_TIMEOUT_MS = 12_000;
const HARD_TIMEOUT_MS = 45_000;
const FALLBACK_MS = 10_000;
const MAX_INBOUND_PER_SECOND = 240;
const MAX_RAW = 15_800;

function randomId(): string {
  if (globalThis.crypto?.randomUUID) return globalThis.crypto.randomUUID();
  return `peer-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 14)}`;
}

/**
 * Multi-peer session layer: WebRTC data links (manual or via the cooperative server), a room-relay fallback when
 * WebRTC cannot connect, hello/heartbeat/rate-limit handling, reconnection and role/status aggregation.
 * Star topology: guests connect to the host. It knows nothing about game state.
 */
export class CoopNetwork {
  handlers: CoopNetworkHandlers = {};
  role: DuoRole | null = null;
  mode: 'manual' | 'room' | null = null;
  localId = randomId();
  room: RoomView | null = null;
  status: DuoConnectionState = 'offline';
  detail = 'No peer connected.';
  private readonly peers = new Map<string, NetPeer>();
  private manualCounter = 0;
  private lastTick = 0;
  private lastReconcile = 0;
  private readonly retryAt = new Map<string, number>();
  private offs: Array<() => void> = [];
  private boundSignaling: SignalingClient | null = null;

  constructor(private readonly o: CoopNetworkOptions) {}

  private now(): number { return this.o.now ? this.o.now() : performance.now(); }

  // ---------- Queries ----------
  list(): NetPeer[] { return [...this.peers.values()]; }
  ready(): NetPeer[] { return this.list().filter((p) => p.state === 'ready' || p.state === 'reconnecting'); }
  byId(id: string): NetPeer | undefined { return this.list().find((p) => p.id === id); }
  hostPeer(): NetPeer | undefined { return this.role === 'guest' ? this.list().find((p) => p.role === 'host') : undefined; }
  get connected(): boolean { return this.status === 'connected'; }

  // ---------- Session control ----------
  /** Manual host: returns the invitation text. Can be called repeatedly to invite more players (max 3). */
  async hostManual(): Promise<string> {
    if (this.mode === 'room') this.leave(false);
    if (this.role === 'guest') this.leave(false);
    if (this.role === null) this.beginSession('host', 'manual');
    if (this.list().filter((p) => p.state !== 'connecting' || p.link).length >= 3) throw new Error('A session supports at most 4 players.');
    const peer = this.createPeer(`manual-${++this.manualCounter}`, 'guest');
    const link = this.makeLink(peer, `manual-${this.manualCounter}`, true, false);
    this.setStatus('connecting', 'Creating a private invitation…');
    const sdp = await link.createManualOffer();
    this.setStatus('connecting', 'Invitation ready · waiting for the guest answer.');
    return encodeManualSignal('offer', sdp);
  }

  async completeManualHost(answerText: string): Promise<void> {
    const peer = [...this.peers.values()].reverse().find((p) => p.key.startsWith('manual-') && p.link && !p.link.open && !p.helloed);
    if (!peer?.link) throw new Error('Create a host invitation first.');
    const answer = decodeManualSignal(answerText.trim(), 'answer');
    await peer.link.applyManualAnswer(answer.sdp);
    this.setStatus('connecting', 'Answer applied · waiting for the peer-to-peer data channel…');
  }

  async joinManual(offerText: string): Promise<string> {
    const offer = decodeManualSignal(offerText.trim(), 'offer');
    this.leave(false);
    this.beginSession('guest', 'manual');
    const peer = this.createPeer(`manual-${++this.manualCounter}`, 'host');
    const link = this.makeLink(peer, 'manual-guest', false, false);
    this.setStatus('connecting', 'Reading host invitation and gathering connection candidates…');
    const sdp = await link.acceptManualOffer(offer.sdp);
    this.setStatus('connecting', 'Guest answer ready · send it back to the host.');
    return encodeManualSignal('answer', sdp);
  }

  hostRoom(opts: { name?: string; maxPlayers?: number; public?: boolean; seed?: number | null } = {}): boolean {
    const sig = this.o.getSignaling();
    if (!sig?.isOnline || !sig.profile) return false;
    this.leave(false);
    this.beginSession('host', 'room');
    this.setStatus('connecting', 'Creating a cooperative room…');
    return sig.createRoom(opts);
  }

  joinRoom(code: string): boolean {
    const sig = this.o.getSignaling();
    if (!sig?.isOnline || !sig.profile) return false;
    this.leave(false);
    this.beginSession('guest', 'room');
    this.setStatus('connecting', `Joining room ${code.toUpperCase()}…`);
    return sig.joinRoom(code);
  }

  /** Leave the session. Signaling (friends/presence) stays connected. */
  leave(notifyPeers = true): void {
    const hadSession = this.role !== null;
    if (notifyPeers) for (const p of this.peers.values()) this.send(p, { v: 1, t: 'bye' });
    for (const p of [...this.peers.values()]) this.disposePeer(p, 'left');
    this.peers.clear();
    if (this.mode === 'room' && this.room) this.o.getSignaling()?.leaveRoom();
    this.role = null; this.mode = null; this.room = null;
    this.retryAt.clear();
    this.localId = randomId();
    if (hadSession) { this.handlers.onRoom?.(null); this.setStatus('offline', 'No peer connected.'); }
  }

  private beginSession(role: DuoRole, mode: 'manual' | 'room'): void {
    this.role = role; this.mode = mode;
    const sig = this.o.getSignaling();
    this.localId = mode === 'room' && sig?.profile ? sig.profile.profileId : randomId();
    this.bindSignaling();
  }

  // ---------- Signaling wiring ----------
  /** Subscribe to the signaling client (idempotent). Called when a session starts and when the server connects. */
  attachSignaling(): void { this.bindSignaling(); }

  private bindSignaling(): void {
    const sig = this.o.getSignaling();
    if (!sig || sig === this.boundSignaling) return;
    for (const off of this.offs) off();
    this.offs = [];
    this.boundSignaling = sig;
    this.offs.push(sig.on('room', ({ room, resumed }) => this.onRoom(room, resumed)));
    this.offs.push(sig.on('roomLeft', ({ reason, code }) => { if (this.mode === 'room' && this.room?.code === code) { this.leave(false); this.setStatus('disconnected', reason === 'kicked' ? 'The host removed you from the room.' : 'You left the room.'); } }));
    this.offs.push(sig.on('roomClosed', ({ reason, code }) => {
      if (this.mode !== 'room' || this.room?.code !== code) return;
      const msg = reason === 'host_left' ? 'The host left; the room is closed. Your local world stays available offline.' : 'The room was closed.';
      this.leave(false);
      this.setStatus('disconnected', msg);
    }));
    this.offs.push(sig.on('sig', (s) => this.onSignal(s.from, s.link, s.kind, s.data)));
    this.offs.push(sig.on('relay', (r) => { const p = this.peers.get(r.from); if (p) this.handleRaw(p, r.data, 'relay'); }));
    this.offs.push(sig.on('state', ({ state }) => {
      if (this.mode !== 'room') return;
      if (state === 'reconnecting' || state === 'error') this.setStatus(this.ready().length ? 'connected' : 'reconnecting', 'Cooperative server connection lost; direct links stay up while it reconnects.');
    }));
    this.offs.push(sig.on('welcome', () => { if (this.mode === 'room') this.updateStatus(); }));
  }

  private onRoom(room: RoomView, resumed = false): void {
    if (this.mode !== 'room') {
      // The server kept a slot for this profile from an earlier page/session. Nothing here is playing in it: release it so
      // the player can join or host cleanly instead of being refused with "already in a room".
      if (resumed) this.o.getSignaling()?.leaveRoom();
      return;
    }
    const me = this.o.getSignaling()?.profile?.profileId;
    if (!me) return;
    this.room = room;
    this.localId = me;
    this.role = room.hostId === me ? 'host' : 'guest';
   
    this.handlers.onRoom?.(room);
    this.reconcile();
    this.updateStatus();
  }

  /** Make the set of peers match the room membership (host creates links; guest tracks the host). */
  private reconcile(): void {
    const room = this.room;
    const me = this.localId;
    if (!room || this.mode !== 'room') return;
    const memberIds = new Set(room.members.map((m) => m.profileId));
    for (const peer of [...this.peers.values()]) {
      if (!memberIds.has(peer.id)) this.removePeer(peer, 'left the room');
    }
    for (const m of room.members) {
      if (m.profileId === me) continue;
      let peer = this.peers.get(m.profileId);
      if (this.role === 'guest') {
        if (m.isHost && !peer) peer = this.createPeer(m.profileId, 'host', m.profileId);
        if (peer && !peer.fallbackTimer && !peer.relay && !peer.link?.open) this.armFallback(peer);
        continue;
      }
      if (!m.connected) continue;
      if (!peer) {
        if ((this.retryAt.get(m.profileId) ?? 0) > this.now()) continue;
        peer = this.createPeer(m.profileId, 'guest', m.profileId);
      }
      if (!peer.link && !peer.helloed) this.startRoomLink(peer);
      else if (!peer.link && peer.relay === false && peer.state !== 'ready') this.startRoomLink(peer);
    }
  }

  private startRoomLink(peer: NetPeer): void {
    const sig = this.o.getSignaling();
    if (!sig?.isOnline || this.role !== 'host' || peer.link) return;
    const linkId = `${this.localId.slice(0, 6)}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
    const link = this.makeLink(peer, linkId, true, true);
    this.armFallback(peer);
    void link.startTrickle().catch((err) => this.linkFailed(peer, link, err));
  }

  private onSignal(from: string, linkId: string, kind: LinkSignal['kind'], data: unknown): void {
    if (this.mode !== 'room') return;
    const peer = this.peers.get(from);
    if (!peer) return;
    if (kind === 'offer' && this.role === 'guest') {
      if (!peer.link || peer.link.id !== linkId) {
        peer.link?.close(false);
        peer.link = null;
        this.makeLink(peer, linkId, false, true);
        this.armFallback(peer);
      }
    }
    const link = peer.link;
    if (!link || link.id !== linkId) return;
    link.handleSignal({ kind, data }).catch((err) => this.linkFailed(peer, link, err));
  }

  private linkFailed(peer: NetPeer, link: PeerLink, err: unknown): void {
    peer.detail = `Link error: ${err instanceof Error ? err.message : String(err)}`;
    if (peer.link === link && !link.open) this.activateRelay(peer);
    this.updateStatus();
  }

  // ---------- Peers & links ----------
  private createPeer(key: string, role: DuoRole, id = ''): NetPeer {
    const peer: NetPeer = {
      id, key, name: 'Wayfarer', color: 0x46534d, role, state: 'connecting', transport: 'none', rttMs: null, helloed: false,
      voiceCapable: false, detail: 'Connecting…', lastRx: this.now(), link: null, relay: false, fallbackTimer: null, lastPingAt: 0,
      sentPingStamp: 0, inboundWindowStart: 0, inboundCount: 0, invalidCount: 0,
    };
    this.peers.set(key, peer);
    return peer;
  }

  private iceServers(): RTCIceServer[] {
    return mergeIceServers(loadCustomIceServers(), this.o.getSignaling()?.iceServers, DEFAULT_STUN);
  }

  private makeLink(peer: NetPeer, linkId: string, initiator: boolean, trickle: boolean): PeerLink {
    const sig = this.o.getSignaling();
    const link: PeerLink = new PeerLink({
      id: linkId, initiator, iceServers: this.iceServers(),
      ...(this.o.PeerConnectionImpl ? { PeerConnectionImpl: this.o.PeerConnectionImpl } : {}),
      ...(trickle && sig ? { sendSignal: (s: LinkSignal) => { sig.sendSignal(peer.id, linkId, s.kind, s.data); } } : {}),
      onOpen: () => {
        if (peer.link !== link) return;
        peer.transport = 'webrtc';
        if (peer.fallbackTimer) { clearTimeout(peer.fallbackTimer); peer.fallbackTimer = null; }
        peer.detail = 'Encrypted WebRTC data channel open.';
        this.sendHello(peer);
        this.updateStatus();
      },
      onMessage: (raw) => { if (peer.link === link) this.handleRaw(peer, raw, 'webrtc'); },
      onClose: (reason) => {
        if (peer.link !== link) return;
        peer.link = null;
        peer.detail = reason;
        if (peer.relay) { peer.transport = 'relay'; this.updateStatus(); return; }
        this.peerLost(peer, reason);
      },
      onState: (state: LinkState, detail: string) => {
        if (peer.link !== link) return;
        peer.detail = detail;
        if (state === 'disconnected' && peer.state === 'ready') { peer.state = 'reconnecting'; this.handlers.onPeerUpdate?.(peer); }
        if (state === 'connected' && peer.state === 'reconnecting' && peer.helloed) { peer.state = 'ready'; this.handlers.onPeerUpdate?.(peer); }
        if (state === 'failed') this.activateRelay(peer);
        this.updateStatus();
      },
    });
    peer.link = link;
    return link;
  }

  private armFallback(peer: NetPeer): void {
    if (peer.fallbackTimer) clearTimeout(peer.fallbackTimer);
    const delay = this.o.forceRelay?.() ? 0 : FALLBACK_MS;
    peer.fallbackTimer = setTimeout(() => {
      peer.fallbackTimer = null;
      if (!peer.link?.open) this.activateRelay(peer);
    }, delay);
  }

  /** Switch to the cooperative-server data relay when direct WebRTC cannot be established. */
  private activateRelay(peer: NetPeer): void {
    const sig = this.o.getSignaling();
    if (this.mode !== 'room' || !sig?.isOnline || !peer.id) { this.updateStatus(); return; }
    if (!peer.relay) {
      peer.relay = true;
      if (!peer.link?.open) peer.transport = 'relay';
      peer.detail = 'Direct WebRTC is unavailable; using the room data relay (voice needs a direct link).';
    }
    this.sendHello(peer);
    this.updateStatus();
  }

  private sendHello(peer: NetPeer): void {
    const id = this.o.getIdentity();
    this.send(peer, {
      v: 1, t: 'hello', peerId: this.localId, name: id.name.slice(0, 18) || 'Wayfarer', outfitColor: id.color,
      seed: this.o.getSeed(), coop: 1, voice: this.o.voiceSupported === true,
      ...(id.look ? { look: id.look } : {}),
    });
  }

  /** Announces the current identity (name, colour, look) again to every connected peer, e.g. after the look changes. */
  refreshIdentity(): void {
    for (const peer of this.list()) if (peer.helloed && (peer.state === 'ready' || peer.state === 'reconnecting')) this.sendHello(peer);
  }

  // ---------- Inbound ----------
  private handleRaw(peer: NetPeer, raw: unknown, via: 'webrtc' | 'relay'): void {
    const t = this.now();
    if (t - peer.inboundWindowStart >= 1000) { peer.inboundWindowStart = t; peer.inboundCount = 0; }
    if (++peer.inboundCount > MAX_INBOUND_PER_SECOND) {
      this.removePeer(peer, 'Peer exceeded the inbound message-rate limit.');
      return;
    }
    const packet = parseDuoPacket(raw);
    if (!packet) { if (++peer.invalidCount > 50) this.removePeer(peer, 'Peer sent too many invalid messages.'); return; }
    peer.lastRx = t;
    switch (packet.t) {
      case 'hello': {
        if (packet.peerId === this.localId) return;
        if (this.mode === 'room') {
          if (packet.peerId !== peer.id) { this.removePeer(peer, 'Peer identity did not match the room member.'); return; }
        } else {
          const clash = this.list().find((p) => p !== peer && p.id === packet.peerId);
          if (clash) { this.removePeer(peer, 'Duplicate peer id.'); return; }
          peer.id = packet.peerId;
        }
        peer.name = packet.name; peer.color = packet.outfitColor; peer.voiceCapable = packet.voice === true; peer.look = packet.look;
        if (via === 'relay' && !peer.relay) this.activateRelay(peer);
        const first = !peer.helloed;
        peer.helloed = true;
        peer.state = 'ready';
        if (first) { peer.lastPingAt = 0; this.updateStatus(); this.handlers.onPeerReady?.(peer); }
        else { this.updateStatus(); this.handlers.onPeerUpdate?.(peer); }
        return;
      }
      case 'ping': this.send(peer, { v: 1, t: 'pong', stamp: packet.stamp }); return;
      case 'pong':
        if (peer.state === 'reconnecting' && (peer.link?.open || peer.relay)) { peer.state = 'ready'; this.updateStatus(); this.handlers.onPeerUpdate?.(peer); }
        if (packet.stamp === peer.sentPingStamp) { peer.rttMs = Math.max(0, Math.round(this.now() - packet.stamp)); this.handlers.onPeerUpdate?.(peer); }
        return;
      case 'bye': this.removePeer(peer, 'The other player left the session.'); return;
      default:
        if (!peer.helloed) return;
        this.handlers.onPacket?.(peer, packet);
    }
  }

  // ---------- Outbound ----------
  send(peer: NetPeer, packet: DuoPacket): boolean {
    let raw: string;
    try { raw = JSON.stringify(packet); } catch { return false; }
    if (raw.length > MAX_RAW) return false;
    return this.sendRaw(peer, raw);
  }

  private sendRaw(peer: NetPeer, raw: string): boolean {
    if (peer.link?.open) return peer.link.send(raw);
    if (peer.relay) return this.o.getSignaling()?.sendRelay(peer.id, raw) ?? false;
    return false;
  }

  /** Send to one player by id. */
  sendTo(id: string, packet: DuoPacket): boolean {
    const peer = this.byId(id);
    return peer?.helloed ? this.send(peer, packet) : false;
  }

  /** Send to every ready peer. Returns how many accepted the packet. */
  broadcast(packet: DuoPacket, exceptId?: string): number {
    let raw: string;
    try { raw = JSON.stringify(packet); } catch { return 0; }
    if (raw.length > MAX_RAW) return 0;
    let n = 0;
    for (const p of this.peers.values()) {
      if (!p.helloed || p.id === exceptId) continue;
      if (this.sendRaw(p, raw)) n++;
    }
    return n;
  }

  sendToHost(packet: DuoPacket): boolean {
    const h = this.hostPeer();
    return h?.helloed ? this.send(h, packet) : false;
  }

  /** Called once per frame; cheap. Drives heartbeats, timeouts and room reconciliation. */
  tick(): void {
    const t = this.now();
    if (t - this.lastTick < 500) return;
    this.lastTick = t;
    for (const p of [...this.peers.values()]) {
      if (!p.helloed) continue;
      if (t - p.lastPingAt >= HEARTBEAT_MS) { p.lastPingAt = t; p.sentPingStamp = t; this.send(p, { v: 1, t: 'ping', stamp: t }); }
      const silent = t - p.lastRx;
      const serverGone = this.mode === 'room' && this.room?.members.find((m) => m.profileId === p.id)?.connected === false;
      if (serverGone && silent > 4000 && p.state === 'ready') { p.state = 'reconnecting'; p.detail = 'The player lost their connection to the room.'; this.updateStatus(); this.handlers.onPeerUpdate?.(p); }
      if (silent > HARD_TIMEOUT_MS || (serverGone && silent > 20_000)) { this.removePeer(p, 'No response from the other player.'); continue; }
      if (silent > SOFT_TIMEOUT_MS && p.state === 'ready') { p.state = 'reconnecting'; p.detail = 'No heartbeat for 12 seconds.'; this.updateStatus(); this.handlers.onPeerUpdate?.(p); }
    }
    if (this.mode === 'room' && t - this.lastReconcile > 4000) { this.lastReconcile = t; this.reconcile(); }
  }

  // ---------- Removal ----------
  private peerLost(peer: NetPeer, reason: string): void {
    if (this.mode === 'room' && this.o.getSignaling()?.isOnline) {
      // Keep the slot: the host re-offers, the guest waits for a new offer. Fall back to the relay meanwhile.
      this.activateRelay(peer);
      if (peer.state === 'ready') { peer.state = 'reconnecting'; this.handlers.onPeerUpdate?.(peer); }
      if (this.role === 'host' && !peer.link) { peer.helloed = peer.helloed && peer.relay; this.startRoomLink(peer); }
      this.updateStatus();
      return;
    }
    this.removePeer(peer, reason);
  }

  private removePeer(peer: NetPeer, reason: string): void {
    if (!this.peers.has(peer.key)) return;
    const wasHelloed = peer.helloed;
    const keepHostSlot = this.mode === 'room' && this.role === 'guest' && peer.role === 'host' && this.room !== null;
    this.disposePeer(peer, reason);
    if (keepHostSlot) {
      this.createPeer(peer.key, 'host', peer.id);
    } else {
      this.peers.delete(peer.key);
      if (peer.id) this.retryAt.set(peer.id, this.now() + 3000);
    }
    this.updateStatus();
    if (wasHelloed) this.handlers.onPeerGone?.(peer, reason);
  }

  private disposePeer(peer: NetPeer, reason: string): void {
    if (peer.fallbackTimer) clearTimeout(peer.fallbackTimer);
    peer.fallbackTimer = null;
    const link = peer.link;
    peer.link = null;
    link?.close(this.mode === 'room');
    peer.detail = reason;
    peer.relay = false;
  }

  // ---------- Status ----------
  private updateStatus(): void {
    if (this.role === null) return;
    const peers = this.list();
    const ready = peers.filter((p) => p.state === 'ready');
    const reconnecting = peers.filter((p) => p.state === 'reconnecting');
    const p0 = peers[0];
    const via = (p: NetPeer): string => p.transport === 'webrtc' ? 'encrypted WebRTC link' : p.transport === 'relay' ? 'room data relay (WebRTC unavailable)' : 'link';
    if (this.role === 'host') {
      if (ready.length) this.setStatus('connected', `${ready.length + 1} players · ${ready.map((p) => `${p.name} via ${via(p)}`).join(', ')}.`);
      else if (reconnecting.length) this.setStatus('reconnecting', 'A player is reconnecting…');
      else this.setStatus('connecting', this.mode === 'room' ? `Room ${this.room?.code ?? ''} open · waiting for players.` : (p0?.detail ?? 'Waiting for a guest.'));
    } else {
      const host = this.hostPeer();
      if (host?.state === 'ready') this.setStatus('connected', `Connected to ${host.name} via ${via(host)}.`);
      else if (host?.state === 'reconnecting') this.setStatus('reconnecting', host.detail || 'Reconnecting to the host…');
      else if (host?.link?.state === 'failed') this.setStatus('failed', host.detail);
      else this.setStatus('connecting', host?.detail ?? 'Connecting to the host…');
    }
  }

  private setStatus(status: DuoConnectionState, detail: string): void {
    if (this.status === status && this.detail === detail) return;
    this.status = status;
    this.detail = detail;
    this.handlers.onStatus?.(status, detail);
  }

  dispose(): void {
    this.leave(false);
    for (const off of this.offs) off();
    this.offs = [];
    this.boundSignaling = null;
  }
}
