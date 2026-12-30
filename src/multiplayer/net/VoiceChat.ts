import type { VoiceChannel, VoiceMic } from '../DuoProtocol';
import { Emitter } from './SignalingClient';

/**
 * Real peer-to-peer voice over WebRTC audio. Each pair of players has a dedicated RTCPeerConnection; its signaling
 * travels over the existing game data link (host-relayed), so no extra server is needed and a voice failure never
 * disturbs the game connection. Nothing here claims to work when it cannot: permission, support and per-peer
 * connection states are all reported.
 */

export type MicPermission = 'unknown' | 'prompt' | 'granted' | 'denied' | 'unsupported' | 'error';
export type VoiceLinkState = 'connecting' | 'connected' | 'failed' | 'closed';

export interface VoiceSignal { link: string; kind: 'offer' | 'answer' | 'ice' | 'bye'; data: unknown }

export interface VoicePeerState {
  id: string;
  link: VoiceLinkState;
  /** Remote speaker's own mic state (reported by them). */
  mic: VoiceMic;
  /** Remote speaker's transmit channel. */
  channel: VoiceChannel;
  speaking: boolean;
  /** Whether remote audio is currently flowing into the player's speakers (after proximity). */
  volume: number;
}

export interface VoiceSupport { webrtc: boolean; getUserMedia: boolean; setSinkId: boolean; audioContext: boolean; secure: boolean }

export interface VoiceEvents { change: null; speaking: { id: string; speaking: boolean }; error: { message: string } }

export interface VoiceOptions {
  localId: () => string;
  iceServers: () => RTCIceServer[];
  sendSignal: (to: string, signal: VoiceSignal) => void;
  /** World-space XZ of a remote player, or null if unknown. */
  getPeerPosition: (id: string) => { x: number; z: number } | null;
  getLocalPosition: () => { x: number; z: number } | null;
  /** Called on local mic/speaking/channel changes so the session can tell everyone. */
  onLocalState: (mic: VoiceMic, speaking: boolean, channel: VoiceChannel) => void;
  getAudioContext?: () => AudioContext | null;
  PeerConnectionImpl?: typeof RTCPeerConnection;
}

interface VoicePeer {
  id: string;
  pc: RTCPeerConnection;
  linkId: string;
  initiator: boolean;
  sender: RTCRtpSender | null;
  audio: HTMLAudioElement | null;
  analyser: AnalyserNode | null;
  analyserData: Uint8Array<ArrayBuffer> | null;
  source: MediaStreamAudioSourceNode | null;
  state: VoiceLinkState;
  mic: VoiceMic;
  channel: VoiceChannel;
  speaking: boolean;
  speakingUntil: number;
  volume: number;
  pendingIce: RTCIceCandidateInit[];
  remoteSet: boolean;
  retryTimer: ReturnType<typeof setTimeout> | null;
  retries: number;
}

const NEAR_FULL = 10;
const NEAR_MAX = 45;
const SPEAK_THRESHOLD = 14;

/** Linear proximity falloff: full volume inside NEAR_FULL, silent beyond NEAR_MAX. */
export function proximityGain(distance: number): number {
  if (!Number.isFinite(distance)) return 0;
  if (distance <= NEAR_FULL) return 1;
  if (distance >= NEAR_MAX) return 0;
  return 1 - (distance - NEAR_FULL) / (NEAR_MAX - NEAR_FULL);
}

export class VoiceChat extends Emitter<VoiceEvents> {
  permission: MicPermission = 'unknown';
  error = '';
  channel: VoiceChannel = 'party';
  pushToTalk = false;
  /** Desired mute state when push-to-talk is off. */
  muted = false;
  inputDeviceId = '';
  outputDeviceId = '';
  outputVolume = 1;
  inputDevices: MediaDeviceInfo[] = [];
  outputDevices: MediaDeviceInfo[] = [];
  localSpeaking = false;
  private stream: MediaStream | null = null;
  private track: MediaStreamTrack | null = null;
  private pttHeld = false;
  private localAnalyser: AnalyserNode | null = null;
  private localData: Uint8Array<ArrayBuffer> | null = null;
  private localSource: MediaStreamAudioSourceNode | null = null;
  private localSpeakingUntil = 0;
  private lastReported = '';
  private readonly peers = new Map<string, VoicePeer>();
  /** Last self-reported state per remote player; survives peer re-creation and packets that arrive before the peer exists. */
  private readonly remoteStates = new Map<string, { mic: VoiceMic; channel: VoiceChannel }>();
  private lastHeartbeat = 0;
  private disposed = false;

  constructor(private readonly o: VoiceOptions) {
    super();
    this.permission = this.support().getUserMedia ? 'unknown' : 'unsupported';
  }

  support(): VoiceSupport {
    const nav = typeof navigator !== 'undefined' ? navigator : undefined;
    return {
      webrtc: typeof RTCPeerConnection !== 'undefined',
      getUserMedia: Boolean(nav?.mediaDevices?.getUserMedia),
      setSinkId: typeof HTMLMediaElement !== 'undefined' && 'setSinkId' in HTMLMediaElement.prototype,
      audioContext: typeof AudioContext !== 'undefined',
      secure: typeof window === 'undefined' ? true : window.isSecureContext || ['localhost', '127.0.0.1', '[::1]'].includes(location.hostname),
    };
  }

  /** What the local mic is doing right now. */
  get mic(): VoiceMic {
    if (!this.track) return 'off';
    return this.transmitting ? 'live' : 'muted';
  }
  get transmitting(): boolean {
    if (!this.track) return false;
    return this.pushToTalk ? this.pttHeld : !this.muted;
  }

  // ---------- Microphone ----------
  async enableMic(): Promise<boolean> {
    const s = this.support();
    if (!s.getUserMedia) { this.permission = 'unsupported'; this.error = 'This browser cannot capture a microphone.'; this.changed(); return false; }
    if (!s.secure) { this.permission = 'unsupported'; this.error = 'Microphone access requires HTTPS or localhost.'; this.changed(); return false; }
    if (this.track) return true;
    try {
      this.permission = 'prompt';
      this.changed();
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, ...(this.inputDeviceId ? { deviceId: { exact: this.inputDeviceId } } : {}) },
        video: false,
      });
      if (this.disposed) { stream.getTracks().forEach((t) => t.stop()); return false; }
      this.stream = stream;
      this.track = stream.getAudioTracks()[0] ?? null;
      if (!this.track) throw new Error('No audio track was provided by the microphone.');
      this.track.onended = () => { this.dropMic(); this.error = 'The microphone was disconnected.'; this.permission = 'error'; this.changed(); this.emit('error', { message: this.error }); };
      this.permission = 'granted';
      this.error = '';
      this.applyTrackEnabled();
      this.setupLocalAnalyser();
      for (const p of this.peers.values()) void p.sender?.replaceTrack(this.track);
      await this.refreshDevices();
      this.changed();
      return true;
    } catch (err) {
      const name = err instanceof DOMException ? err.name : '';
      this.permission = name === 'NotAllowedError' || name === 'SecurityError' ? 'denied' : 'error';
      this.error = name === 'NotAllowedError' ? 'Microphone permission was denied. You can still hear other players; allow the microphone in your browser to talk.'
        : name === 'NotFoundError' ? 'No microphone was found.'
        : name === 'NotReadableError' ? 'The microphone is in use by another application.'
        : `Microphone unavailable: ${err instanceof Error ? err.message : String(err)}`;
      this.dropMic();
      this.changed();
      this.emit('error', { message: this.error });
      return false;
    }
  }

  disableMic(): void {
    this.dropMic();
    this.changed();
  }

  private dropMic(): void {
    for (const p of this.peers.values()) void p.sender?.replaceTrack(null).catch(() => undefined);
    this.localSource?.disconnect();
    this.localSource = null; this.localAnalyser = null; this.localData = null;
    this.stream?.getTracks().forEach((t) => t.stop());
    this.stream = null; this.track = null;
    this.localSpeaking = false;
  }

  setMuted(muted: boolean): void { this.muted = muted; this.applyTrackEnabled(); this.changed(); }
  toggleMute(): void {
    if (!this.track) { void this.enableMic(); return; }
    this.setMuted(!this.muted);
  }
  setPushToTalk(enabled: boolean): void { this.pushToTalk = enabled; this.pttHeld = false; this.applyTrackEnabled(); this.changed(); }
  pttDown(): void { if (!this.pushToTalk || this.pttHeld) return; this.pttHeld = true; this.applyTrackEnabled(); this.changed(); }
  pttUp(): void { if (!this.pttHeld) return; this.pttHeld = false; this.applyTrackEnabled(); this.changed(); }
  setChannel(channel: VoiceChannel): void { this.channel = channel; this.changed(); }
  setOutputVolume(v: number): void { this.outputVolume = Math.min(1, Math.max(0, v)); this.applyVolumes(); this.changed(); }

  private applyTrackEnabled(): void { if (this.track) this.track.enabled = this.transmitting; }

  // ---------- Devices ----------
  async refreshDevices(): Promise<void> {
    if (!navigator.mediaDevices?.enumerateDevices) return;
    try {
      const list = await navigator.mediaDevices.enumerateDevices();
      this.inputDevices = list.filter((d) => d.kind === 'audioinput');
      this.outputDevices = list.filter((d) => d.kind === 'audiooutput');
    } catch { /* device listing is optional */ }
  }

  async setInputDevice(deviceId: string): Promise<boolean> {
    this.inputDeviceId = deviceId;
    if (!this.track) { this.changed(); return true; }
    this.dropMic();
    return this.enableMic();
  }

  async setOutputDevice(deviceId: string): Promise<boolean> {
    this.outputDeviceId = deviceId;
    if (!this.support().setSinkId) { this.error = 'This browser cannot choose an output device; the system default is used.'; this.changed(); return false; }
    try {
      for (const p of this.peers.values()) await (p.audio as HTMLAudioElement & { setSinkId?: (id: string) => Promise<void> }).setSinkId?.(deviceId);
      this.changed();
      return true;
    } catch (err) {
      this.error = `Could not switch output device: ${err instanceof Error ? err.message : String(err)}`;
      this.changed();
      return false;
    }
  }

  // ---------- Peers ----------
  /** Start (or restart) a voice link with a remote player. The lexicographically smaller id initiates. */
  connectPeer(id: string): void {
    if (this.disposed || !this.support().webrtc) return;
    const existing = this.peers.get(id);
    if (existing && (existing.state === 'connected' || existing.state === 'connecting')) return;
    if (existing) this.closePeer(id, false);
    const initiator = this.o.localId() < id;
    const peer = this.makePeer(id, initiator, `v${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`);
    if (initiator) void this.offer(peer);
    this.changed();
  }

  disconnectPeer(id: string): void { this.closePeer(id, true); this.remoteStates.delete(id); this.changed(); }
  disconnectAll(): void { for (const id of [...this.peers.keys()]) this.closePeer(id, true); this.remoteStates.clear(); this.changed(); }

  private makePeer(id: string, initiator: boolean, linkId: string): VoicePeer {
    const Impl = this.o.PeerConnectionImpl ?? RTCPeerConnection;
    const pc = new Impl({ iceServers: this.o.iceServers() });
    const audio = document.createElement('audio');
    audio.autoplay = true;
    audio.setAttribute('playsinline', 'true');
    audio.volume = 0;
    const peer: VoicePeer = {
      id, pc, linkId, initiator, sender: null, audio, analyser: null, analyserData: null, source: null, state: 'connecting',
      mic: 'off', channel: 'party', speaking: false, speakingUntil: 0, volume: 0, pendingIce: [], remoteSet: false, retryTimer: null, retries: 0,
    };
    // Always negotiate a sendrecv audio transceiver so enabling the mic later needs no renegotiation.
    // (The answering side adopts the transceiver created by the remote offer instead; see handleSignal.)
    if (initiator) {
      const transceiver = pc.addTransceiver('audio', { direction: 'sendrecv' });
      peer.sender = transceiver.sender;
      if (this.track) void transceiver.sender.replaceTrack(this.track);
    }
    const known = this.remoteStates.get(id);
    if (known) { peer.mic = known.mic; peer.channel = known.channel; }
    pc.ontrack = (event) => {
      const stream = event.streams[0] ?? new MediaStream([event.track]);
      audio.srcObject = stream;
      void audio.play().catch(() => undefined);
      if (this.outputDeviceId) void (audio as HTMLAudioElement & { setSinkId?: (id: string) => Promise<void> }).setSinkId?.(this.outputDeviceId).catch(() => undefined);
      this.attachRemoteAnalyser(peer, stream);
    };
    pc.onicecandidate = (e) => { if (e.candidate) this.o.sendSignal(id, { link: linkId, kind: 'ice', data: e.candidate.toJSON() }); };
    pc.onconnectionstatechange = () => {
      if (this.peers.get(id) !== peer) return;
      const s = pc.connectionState;
      if (s === 'connected') { peer.state = 'connected'; peer.retries = 0; this.changed(); }
      else if (s === 'failed') { peer.state = 'failed'; this.changed(); this.scheduleRetry(peer); }
      else if (s === 'disconnected') { this.scheduleRetry(peer, 4000); }
      else if (s === 'closed') { peer.state = 'closed'; this.changed(); }
    };
    this.peers.set(id, peer);
    return peer;
  }

  private scheduleRetry(peer: VoicePeer, delay = 1500): void {
    if (peer.retryTimer || this.disposed) return;
    peer.retryTimer = setTimeout(() => {
      peer.retryTimer = null;
      if (this.peers.get(peer.id) !== peer || peer.pc.connectionState === 'connected') return;
      if (peer.retries >= 4) { peer.state = 'failed'; this.changed(); return; }
      const retries = peer.retries + 1;
      this.closePeer(peer.id, true);
      const fresh = this.makePeer(peer.id, this.o.localId() < peer.id, `v${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`);
      fresh.retries = retries;
      fresh.mic = peer.mic; fresh.channel = peer.channel;
      if (fresh.initiator) void this.offer(fresh);
      this.changed();
    }, delay);
  }

  private async offer(peer: VoicePeer): Promise<void> {
    try {
      const offer = await peer.pc.createOffer();
      await peer.pc.setLocalDescription(offer);
      this.o.sendSignal(peer.id, { link: peer.linkId, kind: 'offer', data: { sdp: peer.pc.localDescription?.sdp ?? offer.sdp } });
    } catch (err) {
      peer.state = 'failed';
      this.error = `Voice link to a player failed: ${err instanceof Error ? err.message : String(err)}`;
      this.changed();
    }
  }

  async handleSignal(from: string, signal: VoiceSignal): Promise<void> {
    if (this.disposed || !this.support().webrtc) return;
    const data = (signal.data ?? {}) as { sdp?: unknown };
    let peer = this.peers.get(from);
    try {
      if (signal.kind === 'offer') {
        if (typeof data.sdp !== 'string' || data.sdp.length > 60_000) return;
        if (!peer || peer.linkId !== signal.link) {
          if (peer) this.closePeer(from, false);
          peer = this.makePeer(from, false, signal.link);
        }
        await peer.pc.setRemoteDescription({ type: 'offer', sdp: data.sdp });
        peer.remoteSet = true;
        const tr = peer.pc.getTransceivers().find((t) => t.receiver.track.kind === 'audio');
        if (tr) {
          tr.direction = 'sendrecv';
          peer.sender = tr.sender;
          if (this.track) await tr.sender.replaceTrack(this.track);
        }
        await this.flushIce(peer);
        const answer = await peer.pc.createAnswer();
        await peer.pc.setLocalDescription(answer);
        this.o.sendSignal(from, { link: signal.link, kind: 'answer', data: { sdp: peer.pc.localDescription?.sdp ?? answer.sdp } });
        this.changed();
      } else if (peer && peer.linkId === signal.link) {
        if (signal.kind === 'answer') {
          if (typeof data.sdp !== 'string' || peer.pc.signalingState !== 'have-local-offer') return;
          await peer.pc.setRemoteDescription({ type: 'answer', sdp: data.sdp });
          peer.remoteSet = true;
          await this.flushIce(peer);
        } else if (signal.kind === 'ice') {
          const cand = signal.data as RTCIceCandidateInit | null;
          if (!cand || typeof cand.candidate !== 'string') return;
          if (!peer.remoteSet) { if (peer.pendingIce.length < 64) peer.pendingIce.push(cand); return; }
          await peer.pc.addIceCandidate(cand).catch(() => undefined);
        } else if (signal.kind === 'bye') {
          this.closePeer(from, false);
          this.changed();
        }
      }
    } catch (err) {
      if (peer) peer.state = 'failed';
      this.error = `Voice negotiation failed: ${err instanceof Error ? err.message : String(err)}`;
      this.changed();
    }
  }

  private async flushIce(peer: VoicePeer): Promise<void> {
    for (const c of peer.pendingIce.splice(0)) await peer.pc.addIceCandidate(c).catch(() => undefined);
  }

  private closePeer(id: string, notify: boolean): void {
    const peer = this.peers.get(id);
    if (!peer) return;
    if (notify) this.o.sendSignal(id, { link: peer.linkId, kind: 'bye', data: null });
    if (peer.retryTimer) clearTimeout(peer.retryTimer);
    peer.source?.disconnect();
    peer.audio?.pause();
    if (peer.audio) peer.audio.srcObject = null;
    try { peer.pc.close(); } catch { /* ignore */ }
    this.peers.delete(id);
  }

  /** Remote player's self-reported voice state (via the session layer). */
  setRemoteState(id: string, mic: VoiceMic, channel: VoiceChannel, speaking: boolean): void {
    this.remoteStates.set(id, { mic, channel });
    const p = this.peers.get(id);
    if (!p) return;
    p.mic = mic; p.channel = channel;
    if (!speaking) p.speaking = false;
    this.changed();
  }

  peerStates(): VoicePeerState[] {
    return [...this.peers.values()].map((p) => ({ id: p.id, link: p.state, mic: p.mic, channel: p.channel, speaking: p.speaking, volume: p.volume }));
  }
  peerState(id: string): VoicePeerState | undefined { return this.peerStates().find((p) => p.id === id); }

  // ---------- Analysis (per frame) ----------
  private ctx(): AudioContext | null { return this.o.getAudioContext?.() ?? null; }

  private setupLocalAnalyser(): void {
    const ctx = this.ctx();
    if (!ctx || !this.stream) return;
    this.localSource?.disconnect();
    this.localSource = ctx.createMediaStreamSource(this.stream);
    this.localAnalyser = ctx.createAnalyser();
    this.localAnalyser.fftSize = 512;
    this.localData = new Uint8Array(new ArrayBuffer(this.localAnalyser.fftSize));
    this.localSource.connect(this.localAnalyser);
  }

  private attachRemoteAnalyser(peer: VoicePeer, stream: MediaStream): void {
    const ctx = this.ctx();
    if (!ctx) return;
    try {
      peer.source?.disconnect();
      peer.source = ctx.createMediaStreamSource(stream);
      peer.analyser = ctx.createAnalyser();
      peer.analyser.fftSize = 512;
      peer.analyserData = new Uint8Array(new ArrayBuffer(peer.analyser.fftSize));
      peer.source.connect(peer.analyser);
    } catch { /* analysis is cosmetic */ }
  }

  private level(analyser: AnalyserNode | null, data: Uint8Array<ArrayBuffer> | null): number {
    if (!analyser || !data) return 0;
    analyser.getByteTimeDomainData(data);
    let peak = 0;
    for (let i = 0; i < data.length; i++) peak = Math.max(peak, Math.abs((data[i] as number) - 128));
    return peak;
  }

  /** Call every frame with a real-time clock in ms. Updates proximity volume and speaking indicators. */
  update(nowMs: number): void {
    if (this.disposed) return;
    // Heartbeat: re-announce local state every 3 s so a dropped or early packet self-heals.
    if (nowMs - this.lastHeartbeat > 3000) { this.lastHeartbeat = nowMs; this.announceAgain(); this.reportLocal(false); }
    let dirty = false;
    // Local speaking (only while actually transmitting).
    if (this.localAnalyser) {
      const loud = this.level(this.localAnalyser, this.localData) > SPEAK_THRESHOLD;
      if (loud && this.transmitting) this.localSpeakingUntil = nowMs + 250;
    }
    const speaking = this.transmitting && nowMs < this.localSpeakingUntil;
    if (speaking !== this.localSpeaking) { this.localSpeaking = speaking; dirty = true; }
    const local = this.o.getLocalPosition();
    for (const p of this.peers.values()) {
      // The AudioContext may not exist yet when the remote track arrives; retry until it does so speaking indicators work on both sides.
      if (!p.analyser && p.audio?.srcObject instanceof MediaStream) this.attachRemoteAnalyser(p, p.audio.srcObject);
      if (p.analyser) {
        if (this.level(p.analyser, p.analyserData) > SPEAK_THRESHOLD) p.speakingUntil = nowMs + 250;
        const s = nowMs < p.speakingUntil && p.mic === 'live';
        if (s !== p.speaking) { p.speaking = s; dirty = true; this.emit('speaking', { id: p.id, speaking: s }); }
      }
      let gain = 1;
      if (p.channel === 'near') {
        const pos = this.o.getPeerPosition(p.id);
        gain = pos && local ? proximityGain(Math.hypot(pos.x - local.x, pos.z - local.z)) : 0;
      }
      const volume = gain * this.outputVolume;
      if (Math.abs(volume - p.volume) > 0.01) { p.volume = volume; if (p.audio) p.audio.volume = volume; }
    }
    this.reportLocal(dirty);
    if (dirty) this.changed(false);
  }

  private applyVolumes(): void {
    for (const p of this.peers.values()) if (p.audio && p.channel === 'party') { p.volume = this.outputVolume; p.audio.volume = this.outputVolume; }
  }

  private reportLocal(_force: boolean): void {
    const speaking = this.localSpeaking && this.transmitting;
    const key = `${this.mic}|${speaking}|${this.channel}`;
    if (key === this.lastReported) return;
    this.lastReported = key;
    this.o.onLocalState(this.mic, speaking, this.channel);
  }

  private changed(report = true): void {
    if (report) this.reportLocal(false);
    this.emit('change', null);
  }

  /** Forget the last reported state so the next update re-announces it (e.g. after a new player joins). */
  announceAgain(): void { this.lastReported = ''; }

  dispose(): void {
    this.disposed = true;
    this.disconnectAll();
    this.dropMic();
  }
}
