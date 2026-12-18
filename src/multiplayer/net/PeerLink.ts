/**
 * One WebRTC peer connection carrying a single ordered RTCDataChannel.
 *
 * Two signaling styles are supported:
 *  - manual (copy/paste): no `sendSignal`; the offer/answer include all gathered ICE candidates.
 *  - trickle (cooperative server): offer/answer/ICE are exchanged through `sendSignal`, which also enables
 *    automatic ICE restart when the network path changes or drops.
 */

export type LinkState = 'new' | 'connecting' | 'connected' | 'disconnected' | 'failed' | 'closed';
export type LinkSignalKind = 'offer' | 'answer' | 'ice' | 'restart' | 'bye';
export interface LinkSignal { kind: LinkSignalKind; data: unknown }

export interface PeerLinkOptions {
  id: string;
  initiator: boolean;
  iceServers: RTCIceServer[];
  channelLabel?: string;
  sendSignal?: (signal: LinkSignal) => void;
  onOpen: () => void;
  onMessage: (raw: unknown) => void;
  onClose: (reason: string) => void;
  onState: (state: LinkState, detail: string) => void;
  /** Milliseconds a 'disconnected' connection may self-heal before an ICE restart is attempted. */
  disconnectGraceMs?: number;
  maxRestarts?: number;
  PeerConnectionImpl?: typeof RTCPeerConnection;
}

const GATHER_TIMEOUT_MS = 22_000;

export class PeerLink {
  readonly id: string;
  readonly pc: RTCPeerConnection;
  channel: RTCDataChannel | null = null;
  state: LinkState = 'new';
  private closed = false;
  private restarts = 0;
  private restartTimer: ReturnType<typeof setTimeout> | null = null;
  private pendingIce: RTCIceCandidateInit[] = [];
  private remoteSet = false;
  private makingOffer = false;
  private openedOnce = false;
  get hasOpened(): boolean { return this.openedOnce; }

  constructor(private readonly o: PeerLinkOptions) {
    this.id = o.id;
    const Impl = o.PeerConnectionImpl ?? RTCPeerConnection;
    this.pc = new Impl({ iceServers: o.iceServers });
    this.pc.onconnectionstatechange = () => this.onConnectionState();
    this.pc.oniceconnectionstatechange = () => {
      if (this.pc.iceConnectionState === 'failed') this.onTrouble('ICE connectivity failed.');
    };
    if (o.sendSignal) {
      this.pc.onicecandidate = (event) => {
        if (event.candidate) o.sendSignal?.({ kind: 'ice', data: event.candidate.toJSON() });
      };
    }
    if (o.initiator) this.attach(this.pc.createDataChannel(o.channelLabel ?? 'emberwake-duo-v1', { ordered: true }));
    else this.pc.ondatachannel = (event) => this.attach(event.channel);
  }

  get open(): boolean { return !this.closed && this.channel?.readyState === 'open'; }
  get bufferedAmount(): number { return this.channel?.bufferedAmount ?? 0; }

  private attach(channel: RTCDataChannel): void {
    if (this.channel && this.channel !== channel) { try { this.channel.close(); } catch { /* ignore */ } }
    this.channel = channel;
    channel.bufferedAmountLowThreshold = 128_000;
    channel.onopen = () => {
      this.restarts = 0;
      this.set('connected', 'Data channel open.');
      this.openedOnce = true;
      this.o.onOpen();
    };
    channel.onclose = () => { if (!this.closed) this.finish('Data channel closed.'); };
    channel.onerror = () => { /* surfaced through connection state */ };
    channel.onmessage = (event) => this.o.onMessage(event.data);
    if (channel.readyState === 'open') channel.onopen?.(new Event('open'));
  }

  private onConnectionState(): void {
    if (this.closed) return;
    const s = this.pc.connectionState;
    if (s === 'connected') { this.clearRestartTimer(); this.set('connected', 'Peer connection established.'); }
    else if (s === 'connecting') this.set('connecting', 'Negotiating peer connection…');
    else if (s === 'disconnected') {
      this.set('disconnected', 'Network path interrupted.');
      this.scheduleRestart(this.o.disconnectGraceMs ?? 3500);
    } else if (s === 'failed') this.onTrouble('Peer connection failed.');
    else if (s === 'closed') this.finish('Peer connection closed.');
  }

  private onTrouble(detail: string): void {
    if (this.closed) return;
    if (this.o.sendSignal && this.restarts < (this.o.maxRestarts ?? 4)) {
      this.set('disconnected', `${detail} Trying to recover…`);
      this.scheduleRestart(600);
    } else {
      this.set('failed', `${detail} A TURN relay or the room data relay may be required on this network.`);
    }
  }

  private scheduleRestart(delay: number): void {
    if (!this.o.sendSignal || this.closed || this.restartTimer) return;
    this.restartTimer = setTimeout(() => {
      this.restartTimer = null;
      if (this.closed || this.pc.connectionState === 'connected') return;
      this.restarts++;
      if (this.restarts > (this.o.maxRestarts ?? 4)) { this.set('failed', 'Could not recover the peer connection.'); return; }
      if (this.o.initiator) void this.restartIce();
      else this.o.sendSignal?.({ kind: 'restart', data: null });
    }, delay);
  }
  private clearRestartTimer(): void {
    if (this.restartTimer) clearTimeout(this.restartTimer);
    this.restartTimer = null;
  }

  /** Initiator-only: renegotiate with fresh ICE credentials over the signaling path. */
  async restartIce(): Promise<void> {
    if (!this.o.initiator || !this.o.sendSignal || this.closed) return;
    try {
      this.makingOffer = true;
      const offer = await this.pc.createOffer({ iceRestart: true });
      await this.pc.setLocalDescription(offer);
      this.o.sendSignal({ kind: 'offer', data: { sdp: this.pc.localDescription?.sdp ?? offer.sdp, restart: true } });
    } catch (err) {
      this.set('failed', `ICE restart failed: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      this.makingOffer = false;
    }
    // If the restart does not bring the connection back, try again later.
    this.restartTimer = setTimeout(() => { this.restartTimer = null; if (!this.closed && this.pc.connectionState !== 'connected') this.scheduleRestart(0); }, 8000);
  }

  // ---- Trickle signaling ----
  /** Initiator: create the offer and send it. */
  async startTrickle(): Promise<void> {
    if (!this.o.sendSignal) throw new Error('trickle signaling requires sendSignal');
    this.makingOffer = true;
    try {
      const offer = await this.pc.createOffer();
      await this.pc.setLocalDescription(offer);
      this.o.sendSignal({ kind: 'offer', data: { sdp: this.pc.localDescription?.sdp ?? offer.sdp } });
    } finally { this.makingOffer = false; }
  }

  async handleSignal(signal: LinkSignal): Promise<void> {
    if (this.closed) return;
    const data = (signal.data ?? {}) as { sdp?: unknown; candidate?: unknown };
    switch (signal.kind) {
      case 'offer': {
        if (this.o.initiator && this.makingOffer) return; // initiator wins glare
        if (typeof data.sdp !== 'string' || data.sdp.length > 60_000) throw new Error('Invalid offer.');
        await this.pc.setRemoteDescription({ type: 'offer', sdp: data.sdp });
        this.remoteSet = true;
        await this.flushIce();
        const answer = await this.pc.createAnswer();
        await this.pc.setLocalDescription(answer);
        this.o.sendSignal?.({ kind: 'answer', data: { sdp: this.pc.localDescription?.sdp ?? answer.sdp } });
        break;
      }
      case 'answer': {
        if (typeof data.sdp !== 'string' || data.sdp.length > 60_000) throw new Error('Invalid answer.');
        if (this.pc.signalingState !== 'have-local-offer') return;
        await this.pc.setRemoteDescription({ type: 'answer', sdp: data.sdp });
        this.remoteSet = true;
        await this.flushIce();
        break;
      }
      case 'ice': {
        const cand = signal.data as RTCIceCandidateInit | null;
        if (!cand || typeof cand.candidate !== 'string' || cand.candidate.length > 2000) return;
        if (!this.remoteSet) { if (this.pendingIce.length < 64) this.pendingIce.push(cand); return; }
        try { await this.pc.addIceCandidate(cand); } catch { /* stale candidate */ }
        break;
      }
      case 'restart':
        if (this.o.initiator) await this.restartIce();
        break;
      case 'bye':
        this.finish('Remote peer ended the link.');
        break;
    }
  }

  private async flushIce(): Promise<void> {
    const queued = this.pendingIce.splice(0);
    for (const c of queued) { try { await this.pc.addIceCandidate(c); } catch { /* ignore stale */ } }
  }

  // ---- Manual (copy/paste) signaling ----
  async createManualOffer(): Promise<string> {
    const offer = await this.pc.createOffer();
    await this.pc.setLocalDescription(offer);
    await this.waitForGathering();
    const sdp = this.pc.localDescription?.sdp;
    if (!sdp) throw new Error('The browser did not produce a complete WebRTC offer.');
    return sdp;
  }
  async acceptManualOffer(sdp: string): Promise<string> {
    await this.pc.setRemoteDescription({ type: 'offer', sdp });
    this.remoteSet = true;
    const answer = await this.pc.createAnswer();
    await this.pc.setLocalDescription(answer);
    await this.waitForGathering();
    const out = this.pc.localDescription?.sdp;
    if (!out) throw new Error('The browser did not produce a complete WebRTC answer.');
    return out;
  }
  async applyManualAnswer(sdp: string): Promise<void> {
    await this.pc.setRemoteDescription({ type: 'answer', sdp });
    this.remoteSet = true;
  }

  private waitForGathering(): Promise<void> {
    const pc = this.pc;
    if (pc.iceGatheringState === 'complete') return Promise.resolve();
    return new Promise((resolve, reject) => {
      const onState = (): void => {
        if (pc.iceGatheringState !== 'complete') return;
        clearTimeout(timer);
        pc.removeEventListener('icegatheringstatechange', onState);
        resolve();
      };
      const timer = setTimeout(() => {
        pc.removeEventListener('icegatheringstatechange', onState);
        reject(new Error('ICE candidate gathering timed out. Check network access and try again.'));
      }, GATHER_TIMEOUT_MS);
      pc.addEventListener('icegatheringstatechange', onState);
      onState();
    });
  }

  // ---- I/O ----
  send(raw: string): boolean {
    const ch = this.channel;
    if (!ch || ch.readyState !== 'open' || this.closed) return false;
    if (ch.bufferedAmount > 1_000_000) return false;
    try { ch.send(raw); return true; } catch { return false; }
  }

  close(notify = true): void {
    if (this.closed) return;
    if (notify) this.o.sendSignal?.({ kind: 'bye', data: null });
    this.closed = true;
    this.clearRestartTimer();
    try { this.channel?.close(); } catch { /* ignore */ }
    try { this.pc.close(); } catch { /* ignore */ }
    this.set('closed', 'Link closed locally.');
  }

  private finish(reason: string): void {
    if (this.closed) return;
    this.closed = true;
    this.clearRestartTimer();
    try { this.channel?.close(); } catch { /* ignore */ }
    try { this.pc.close(); } catch { /* ignore */ }
    this.set('closed', reason);
    this.o.onClose(reason);
  }

  private set(state: LinkState, detail: string): void {
    if (this.state === state && state !== 'failed') return;
    this.state = state;
    this.o.onState(state, detail);
  }
}
