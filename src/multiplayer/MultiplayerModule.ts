import { parseSeed } from '@/game/FlowModule';
import { GameplayApiToken } from '@/gameplay/FoundationGameplayModule';
import type { GameplayAction } from '@/gameplay/GameplayModule';
import { CivilizationWorldToken, SettlementStockpileToken } from '@/civilization';
import { WorldStreamingToken } from '@/world/WorldModule';
import type { WorldService } from '@/world/WorldService';
import type { PlayerController } from '@/player/PlayerModule';
import type { FrameInfo, GameContext, GameModule } from '@/shared/contracts/module';
import type { Vec3 } from '@/shared/types';
import { Tokens } from '@/shared/tokens';
import { RemotePlayerAvatar } from './RemotePlayerAvatar';
import { MultiplayerToken } from './MultiplayerContract';
import {
  MAX_SHARED_STATE_CHUNKS, decodeManualSignal, encodeManualSignal, isActionPositionNearSnapshot, parseDuoPacket,
  type DuoConnectionState, type DuoPacket, type DuoRole, type RemoteSnapshot, type SharedAction,
} from './DuoProtocol';

const SIGNALING_STUN = [{ urls: 'stun:stun.l.google.com:19302' }];
const SNAPSHOT_INTERVAL = 1 / 20;
const SHARED_STATE_INTERVAL = 0.2;
const SHARED_CHUNK_CHARS = 11_500;
const MAX_SHARED_STATE_CHARS = SHARED_CHUNK_CHARS * MAX_SHARED_STATE_CHUNKS;
const MAX_REMOTE_ACTIONS_PER_SECOND = 8;

interface SharedWorldSnapshot {
  schema: 1;
  world: unknown;
  gameplay: unknown;
  civilization: unknown;
  stockpile: unknown;
}

interface PendingTransfer {
  readonly revision: number;
  readonly total: number;
  readonly transferId: string;
  readonly chunks: Map<number, string>;
  bytes: number;
}

/**
 * Two-player peer-to-peer co-op. Manual offer/answer exchange avoids a mandatory
 * signaling backend; the host is authoritative for shared E-key interaction actions.
 * This is cooperative networking, not an anti-cheat or competitive-server architecture.
 */
export class MultiplayerModule implements GameModule {
  readonly id = 'multiplayer';
  readonly dependsOn = ['flow', 'ui', 'world', 'player', 'save', 'gameplay', 'civilization'] as const;
  readonly optional = true;

  private ctx!: GameContext;
  private screen!: HTMLElement;
  private sessionPill!: HTMLButtonElement;
  private statusText!: HTMLElement;
  private detailText!: HTMLElement;
  private peerList!: HTMLElement;
  private profileName!: HTMLInputElement;
  private seedInput!: HTMLInputElement;
  private hostOfferOutput!: HTMLTextAreaElement;
  private guestOfferInput!: HTMLTextAreaElement;
  private guestAnswerOutput!: HTMLTextAreaElement;
  private hostAnswerInput!: HTMLTextAreaElement;
  private hostCreateButton!: HTMLButtonElement;
  private guestJoinButton!: HTMLButtonElement;
  private applyAnswerButton!: HTMLButtonElement;
  private startWorldButton!: HTMLButtonElement;
  private connectionState: DuoConnectionState = 'offline';
  private roleValue: DuoRole | null = null;
  private pc: RTCPeerConnection | null = null;
  private channel: RTCDataChannel | null = null;
  private peerId = '';
  private localPeerId = createPeerId();
  private remoteName = '';
  private remoteOutfitColor = 0x46534d;
  private remoteAvatar: RemotePlayerAvatar | null = null;
  private latestRemoteSnapshot: RemoteSnapshot | null = null;
  private latestRemoteSnapshotAt = 0;
  private lastRemoteSequence = -1;
  private sequence = 0;
  private snapshotAccumulator = 0;
  private sharedAccumulator = 0;
  private lastPingAt = 0;
  private lastPongAt = 0;
  private rttMs: number | null = null;
  private sentPingStamp = 0;
  private sharedDirty = false;
  private sharedRevision = 0;
  private lastAppliedRevision = -1;
  private pendingTransfer: PendingTransfer | null = null;
  private applyingRemote = false;
  private inboundWindowStart = 0;
  private inboundCount = 0;
  private readonly actionWindow: number[] = [];
  private readonly pendingActions = new Map<string, { cost: number; sentAt: number }>();
  private previousSaveSlot: string | null = null;
  private duoSaveSlot: string | null = null;
  private readonly offs: Array<() => void> = [];

  get role(): DuoRole | null { return this.roleValue; }
  get connected(): boolean { return this.connectionState === 'connected' && this.channel?.readyState === 'open'; }
  get state(): DuoConnectionState { return this.connectionState; }

  init(ctx: GameContext): void {
    this.ctx = ctx;
    const root = ctx.services.get(Tokens.Ui).root;
    this.screen = this.buildScreen();
    root.append(this.screen);
    this.sessionPill = button('DUO · SESSION', () => this.open());
    this.sessionPill.style.cssText = 'display:none;position:absolute;z-index:49;top:12px;right:12px;min-width:0;min-height:34px;padding:7px 11px;border-radius:999px;font-size:11px;letter-spacing:.08em;background:rgba(12,18,18,.88)';
    root.append(this.sessionPill);
    const getRole = () => this.role;
    const getConnected = () => this.connected;
    const getState = () => this.state;
    const requestAction = (targetId: string, action: SharedAction, position: Vec3) =>
      this.requestAction(targetId, action, position);
    ctx.services.register(MultiplayerToken, {
      get role() { return getRole(); },
      get connected() { return getConnected(); },
      get state() { return getState(); },
      requestAction,
      remotePeer: () => {
        const snap = this.latestRemoteSnapshot;
        if (!snap || !this.connected || performance.now() - this.latestRemoteSnapshotAt > 4_000) return null;
        return { name: this.remoteName || 'Partner', x: snap.x, z: snap.z };
      },
    });
    this.offs.push(ctx.events.on('multiplayer:open', () => this.open()));
    this.offs.push(ctx.events.on('game:phaseChanged', ({ to }) => {
      if (to === 'menu' && !this.connected && this.connectionState !== 'connecting') this.screen.style.display = 'none';
      if (to === 'menu' && this.roleValue === null) this.restorePreviousSaveSlot();
    }));
    this.offs.push(ctx.events.on('game:started', ({ seed }) => {
      if (this.roleValue === 'host' && this.connected) {
        this.send({ v: 1, t: 'world-start', seed });
        this.sharedDirty = true;
      }
    }));

    // Only the host publishes authoritative shared snapshots. The snapshot includes
    // gameplay, world discoveries, NPC/civilization simulation, quests and stockpile.
    const shareEvents = [
      'inventory:changed', 'item:consumed', 'resource:gathered', 'resource:depleted',
      'craft:completed', 'structure:placed', 'structure:workProgress', 'structure:completed', 'structure:demolished',
      'structure:damaged', 'station:lit', 'crop:planted', 'crop:harvested', 'crop:withered',
      'research:started', 'research:completed', 'discovery:made', 'experiment:completed',
      'era:advanced', 'settlement:leveled', 'villager:spawned', 'villager:jobChanged',
      'villager:skillLevelUp', 'villager:delivered', 'villager:gifted', 'relationship:changed',
      'diplomacy:contact', 'diplomacy:statusChanged', 'diplomacy:pactSigned', 'diplomacy:pactCancelled',
      'diplomacy:aidRequested', 'diplomacy:aidFulfilled', 'diplomacy:allianceBroken', 'diplomacy:allianceFormed',
      'diplomacy:rivalryEnded', 'diplomacy:rivalryFormed',
      'trade:completed', 'trade:offerAccepted', 'trade:orderPlaced', 'trade:orderCancelled', 'trade:caravanDeparted', 'trade:caravanArrived',
      'settlement:populationGrew', 'settlement:tierChanged', 'world:eventStarted', 'world:eventEnded', 'world:disaster', 'world:regionEntered',
      'world:discovery', 'world:milestone', 'story:siteDiscovered', 'story:loreUnlocked',
      'story:flag', 'story:ending', 'quest:available', 'quest:started', 'quest:stageAdvanced',
      'quest:completed', 'quest:failed', 'quest:reward', 'wildlife:born', 'wildlife:died',
      'wildlife:domesticated', 'wildlife:killed', 'wildlife:predation', 'wildlife:migrationStarted',
      'wildlife:statusChanged', 'wildlife:playerAttack', 'wildlife:productReady', 'wildlife:sacredKilled', 'world:seasonStarted',
    ] as const;
    const eventPort = ctx.events as unknown as { on: (type: string, handler: (payload: unknown) => void) => () => void };
    for (const type of shareEvents) this.offs.push(eventPort.on(type, () => this.markSharedStateDirty()));
  }

  private buildScreen(): HTMLElement {
    const screen = document.createElement('div');
    screen.className = 'ew-screen';
    screen.style.cssText = 'display:none;z-index:50;position:absolute;inset:0;overflow:auto;background:linear-gradient(135deg,rgba(5,9,13,.97),rgba(20,26,28,.95));pointer-events:auto;align-items:center;justify-content:center;padding:18px;box-sizing:border-box';
    const panel = document.createElement('section');
    panel.className = 'ew-panel ew-duo-panel';
    panel.style.cssText = 'width:min(940px,100%);max-height:100%;overflow:auto;padding:clamp(16px,3vw,30px);box-sizing:border-box;text-align:left;display:flex;flex-direction:column;gap:12px;border-color:rgba(220,157,107,.56)';
    const title = element('h1', 'ew-duo-title', 'DUO CO-OP · TWO SURVIVORS');
    title.style.cssText = 'margin:0;color:#f2c49d;font:800 clamp(24px,5vw,38px) system-ui;letter-spacing:.07em';
    const intro = element('p', 'ew-duo-copy', 'Direct peer-to-peer connection. The host creates an invitation; the guest returns an answer. No account or game server is used. Share invitation text only with the person you intend to play with.');
    intro.style.cssText = 'margin:0;color:rgba(243,233,216,.83);line-height:1.6;font-size:14px';
    this.statusText = element('div', 'ew-duo-status', 'OFFLINE · No peer connected');
    this.statusText.style.cssText = 'padding:10px 12px;border:1px solid rgba(255,255,255,.16);border-radius:8px;color:#f0c39c;font:700 13px system-ui;letter-spacing:.08em';
    this.detailText = element('p', 'ew-duo-detail', 'Maximum session size: 2 players. Connection is best-effort; some NAT/firewall combinations require a relay service that this zero-cost build does not provide.');
    this.detailText.style.cssText = 'margin:0;font-size:12px;line-height:1.55;color:rgba(243,233,216,.68)';
    this.profileName = element('input', 'ew-input', '');
    this.profileName.maxLength = 18;
    this.profileName.value = safeLocalStorage('emberwake.profile.name') || 'Wayfarer';
    this.profileName.placeholder = 'Player display name';
    this.seedInput = element('input', 'ew-input', '');
    this.seedInput.placeholder = 'Shared world seed (optional)';
    this.seedInput.maxLength = 32;
    const fields = document.createElement('div');
    fields.style.cssText = 'display:flex;flex-wrap:wrap;gap:8px;align-items:center';
    this.profileName.style.width = 'min(260px,100%)';
    this.seedInput.style.width = 'min(260px,100%)';
    fields.append(this.profileName, this.seedInput);

    this.hostCreateButton = button('Create host invitation', () => void this.createHostOffer());
    this.guestJoinButton = button('Join using host invitation', () => void this.joinWithOffer());
    this.applyAnswerButton = button('Apply guest answer (host)', () => void this.applyGuestAnswer());
    this.startWorldButton = button('Start shared journey (host)', () => this.startSharedJourney());
    this.startWorldButton.disabled = true;
    const actions = document.createElement('div');
    actions.style.cssText = 'display:flex;flex-wrap:wrap;gap:8px';
    actions.append(this.hostCreateButton, this.guestJoinButton, this.applyAnswerButton, this.startWorldButton);

    this.hostOfferOutput = textarea('Host invitation appears here');
    this.guestOfferInput = textarea('Paste the host invitation here');
    this.guestAnswerOutput = textarea('Guest answer appears here');
    this.hostAnswerInput = textarea('Paste the guest answer here');
    const sections = document.createElement('div');
    sections.style.cssText = 'display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,380px),1fr));gap:12px';
    sections.append(
      labelled('HOST · COPY THIS INVITATION TO THE GUEST', this.hostOfferOutput, this.copyButton('Copy host invitation', () => this.hostOfferOutput.value)),
      labelled('GUEST · PASTE HOST INVITATION', this.guestOfferInput),
      labelled('GUEST · SEND THIS ANSWER BACK TO HOST', this.guestAnswerOutput, this.copyButton('Copy guest answer', () => this.guestAnswerOutput.value)),
      labelled('HOST · PASTE GUEST ANSWER', this.hostAnswerInput),
    );
    this.peerList = element('div', 'ew-duo-peer', 'Players: you only');
    this.peerList.style.cssText = 'padding:10px 12px;background:rgba(0,0,0,.24);border-radius:8px;font-size:13px;color:rgba(243,233,216,.82)';
    const lower = document.createElement('div');
    lower.style.cssText = 'display:flex;gap:8px;flex-wrap:wrap';
    lower.append(
      button('Leave Duo session', () => this.leaveSession(true)),
      button('Close', () => { this.screen.style.display = 'none'; }),
    );
    const caution = element('p', 'ew-duo-copy', 'Limitations: manual invitations contain connection metadata; WebRTC uses encrypted data channels, but there is no authoritative anti-cheat server. STUN is best-effort and does not guarantee that two networks can connect. Duo actions routed through the world interaction key are host-authoritative; both clients keep their own local player position and save.');
    caution.style.cssText = 'margin:0;color:rgba(243,233,216,.56);font-size:11px;line-height:1.55';
    panel.append(title, intro, this.statusText, this.detailText, fields, actions, sections, this.peerList, lower, caution);
    screen.append(panel);
    const style = document.createElement('style');
    style.textContent = '.ew-duo-panel .ew-btn{min-width:0;min-height:40px;padding:9px 13px;font-size:13px}.ew-duo-panel textarea{width:100%;min-height:104px;resize:vertical;box-sizing:border-box;background:rgba(0,0,0,.4);color:#f3e9d8;border:1px solid rgba(255,255,255,.2);border-radius:8px;padding:9px;font:11px/1.45 ui-monospace,monospace;pointer-events:auto}.ew-duo-label{display:flex;flex-direction:column;gap:6px;color:rgba(243,233,216,.72);font:700 10px/1.45 system-ui;letter-spacing:.1em}.ew-duo-label .ew-btn{align-self:flex-start}';
    document.head.append(style);
    return screen;
  }

  private open(): void {
    this.screen.style.display = 'flex';
    this.updatePanel();
    this.profileName.focus();
  }

  private async createHostOffer(): Promise<void> {
    if (!this.ensureWebRtc()) return;
    if (this.ctx.services.get(Tokens.Game).phase !== 'menu') {
      this.toast('Return to the title menu before creating a new Duo session.', 'warning');
      return;
    }
    try {
      this.leaveSession(false);
      this.roleValue = 'host';
      this.setState('connecting', 'Creating a private two-player session…');
      const pc = this.createPeerConnection();
      const channel = pc.createDataChannel('emberwake-duo-v1', { ordered: true });
      this.attachChannel(channel);
      const offer = await pc.createOffer();
      await pc.setLocalDescription(offer);
      await waitForIceGathering(pc, 22_000);
      const sdp = pc.localDescription?.sdp;
      if (!sdp) throw new Error('The browser did not produce a complete WebRTC offer.');
      this.hostOfferOutput.value = encodeManualSignal('offer', sdp);
      this.setState('connecting', 'Host invitation ready · waiting for the guest to return an answer.');
      this.detailText.textContent = 'Send the complete host invitation to one guest. After they create an answer, paste it in the HOST field and apply it.';
      this.updatePanel();
    } catch (error) {
      this.setState('failed', errorMessage(error));
      this.toast(errorMessage(error), 'warning');
    }
  }

  private async joinWithOffer(): Promise<void> {
    if (!this.ensureWebRtc()) return;
    if (this.ctx.services.get(Tokens.Game).phase !== 'menu') {
      this.toast('Return to the title menu before joining a shared world; this prevents overwriting a local journey.', 'warning');
      return;
    }
    try {
      const invitation = decodeManualSignal(this.guestOfferInput.value.trim(), 'offer');
      this.leaveSession(false);
      this.roleValue = 'guest';
      this.setState('connecting', 'Reading host invitation and gathering connection candidates…');
      const pc = this.createPeerConnection();
      pc.ondatachannel = (event) => this.attachChannel(event.channel);
      await pc.setRemoteDescription({ type: 'offer', sdp: invitation.sdp });
      const answer = await pc.createAnswer();
      await pc.setLocalDescription(answer);
      await waitForIceGathering(pc, 22_000);
      const sdp = pc.localDescription?.sdp;
      if (!sdp) throw new Error('The browser did not produce a complete WebRTC answer.');
      this.guestAnswerOutput.value = encodeManualSignal('answer', sdp);
      this.setState('connecting', 'Guest answer ready · send it back to the host.');
      this.detailText.textContent = 'Copy the guest answer and send it to the host. The host must paste it and select Apply guest answer.';
      this.updatePanel();
    } catch (error) {
      this.setState('failed', errorMessage(error));
      this.toast(errorMessage(error), 'warning');
      this.leavePeerOnly();
    }
  }

  private async applyGuestAnswer(): Promise<void> {
    if (this.roleValue !== 'host' || !this.pc) {
      this.toast('Create the host invitation first.', 'warning');
      return;
    }
    try {
      const answer = decodeManualSignal(this.hostAnswerInput.value.trim(), 'answer');
      await this.pc.setRemoteDescription({ type: 'answer', sdp: answer.sdp });
      this.setState('connecting', 'Answer applied · waiting for the peer-to-peer data channel…');
    } catch (error) {
      this.setState('failed', errorMessage(error));
      this.toast(errorMessage(error), 'warning');
    }
  }

  private createPeerConnection(): RTCPeerConnection {
    const pc = new RTCPeerConnection({ iceServers: SIGNALING_STUN });
    this.pc = pc;
    pc.onconnectionstatechange = () => {
      const state = pc.connectionState;
      if (state === 'connected' && this.channel?.readyState === 'open') this.onConnected();
      else if (state === 'disconnected') this.setState('reconnecting', 'Network interrupted · waiting for WebRTC to recover.');
      else if (state === 'failed') this.setState('failed', 'Peer connection failed. Create a fresh invitation and try again; this build has no TURN relay.');
      else if (state === 'closed') this.setState('disconnected', 'Peer connection closed.');
    };
    pc.oniceconnectionstatechange = () => {
      if (pc.iceConnectionState === 'failed') this.setState('failed', 'ICE connectivity failed. Your network may require a TURN relay.');
      else if (pc.iceConnectionState === 'disconnected') this.setState('reconnecting', 'ICE connection interrupted.');
    };
    return pc;
  }

  private attachChannel(channel: RTCDataChannel): void {
    if (this.channel && this.channel !== channel && this.channel.readyState !== 'closed') {
      channel.close();
      return;
    }
    this.channel = channel;
    channel.bufferedAmountLowThreshold = 128_000;
    channel.onopen = () => this.onConnected();
    channel.onclose = () => {
      if (this.connectionState !== 'failed') this.setState('disconnected', 'Peer data channel closed. A new invitation is required to reconnect.');
      this.hideRemoteAvatar();
    };
    channel.onerror = () => this.setState('failed', 'Peer data channel reported a transport error.');
    channel.onmessage = (event) => this.onMessage(event.data);
  }

  private onConnected(): void {
    if (!this.connected && this.channel?.readyState !== 'open') return;
    this.lastPongAt = performance.now();
    this.lastPingAt = 0;
    this.setState('connected', 'Peer connected · encrypted WebRTC data channel open.');
    this.send({
      v: 1, t: 'hello', peerId: this.localPeerId,
      name: normalizeName(this.profileName.value), outfitColor: readOutfitColor(),
      seed: (this.ctx.services.get(Tokens.World) as WorldService).seed,
    });
    this.startWorldButton.disabled = this.roleValue !== 'host';
    this.updatePanel();
  }

  private onMessage(raw: unknown): void {
    const now = performance.now();
    if (now - this.inboundWindowStart >= 1000) {
      this.inboundWindowStart = now;
      this.inboundCount = 0;
    }
    this.inboundCount++;
    if (this.inboundCount > 120) {
      this.leaveSession(false);
      this.setState('failed', 'Peer exceeded the inbound message-rate limit; session closed.');
      return;
    }
    const packet = parseDuoPacket(raw);
    if (!packet) {
      this.toast('Ignored an invalid or unsupported peer message.', 'warning');
      return;
    }
    switch (packet.t) {
      case 'hello':
        if (packet.peerId === this.localPeerId) return;
        this.peerId = packet.peerId;
        this.remoteName = packet.name;
        this.remoteOutfitColor = packet.outfitColor;
        this.createRemoteAvatar();
        this.updatePanel();
        if (this.roleValue === 'host' && this.ctx.services.get(Tokens.Game).phase === 'playing') {
          this.send({ v: 1, t: 'world-start', seed: (this.ctx.services.get(Tokens.World) as WorldService).seed });
          this.sharedDirty = true;
        }
        break;
      case 'world-start':
        if (this.roleValue === 'guest') this.acceptSharedJourney(packet.seed);
        break;
      case 'snapshot':
        if (packet.seq <= this.lastRemoteSequence) return;
        this.lastRemoteSequence = packet.seq;
        this.latestRemoteSnapshot = packet;
        this.latestRemoteSnapshotAt = performance.now();
        this.remoteAvatar?.setSnapshot(packet);
        break;
      case 'ping':
        this.send({ v: 1, t: 'pong', stamp: packet.stamp });
        break;
      case 'pong':
        this.lastPongAt = performance.now();
        if (this.connectionState === 'reconnecting' && this.pc?.connectionState === 'connected' && this.channel?.readyState === 'open') {
          this.setState('connected', 'Peer heartbeat restored.');
        }
        if (packet.stamp === this.sentPingStamp) {
          this.rttMs = Math.max(0, Math.round(performance.now() - packet.stamp));
          this.updatePanel();
        }
        break;
      case 'bye':
        this.setState('disconnected', 'The other player left the Duo session.');
        this.hideRemoteAvatar();
        break;
      case 'action-request':
        if (this.roleValue === 'host') this.handleActionRequest(packet);
        break;
      case 'action-result':
        if (this.roleValue === 'guest') {
          this.settlePendingAction(packet.requestId, packet.ok);
          this.toast(packet.ok ? `Host completed action: ${packet.detail}` : `Host rejected action: ${packet.detail}`, packet.ok ? 'success' : 'warning');
        }
        break;
      case 'shared-state-chunk':
        if (this.roleValue === 'guest') this.receiveSharedChunk(packet);
        break;
    }
  }

  private handleActionRequest(packet: Extract<DuoPacket, { t: 'action-request' }>): void {
    const now = Date.now();
    while (this.actionWindow.length && now - (this.actionWindow[0] ?? now) > 1000) this.actionWindow.shift();
    if (this.actionWindow.length >= MAX_REMOTE_ACTIONS_PER_SECOND) {
      this.send({ v: 1, t: 'action-result', requestId: packet.requestId, ok: false, detail: 'Action rate limit reached' });
      return;
    }
    this.actionWindow.push(now);
    const world = this.ctx.services.get(Tokens.World) as WorldService;
    const remote = this.latestRemoteSnapshot;
    const snapshotAge = performance.now() - this.latestRemoteSnapshotAt;
    if (!remote || snapshotAge > 3_000) {
      this.send({ v: 1, t: 'action-result', requestId: packet.requestId, ok: false, detail: 'No recent player movement snapshot; retry after movement sync' });
      return;
    }
    // Do not trust a guest-supplied action position by itself. Require it to be close
    // to the latest replicated avatar position, then run the real gameplay range check
    // against that replicated position. This is a cooperative integrity check, not
    // cryptographic anti-cheat; the peer still controls its own movement snapshots.
    if (!isActionPositionNearSnapshot(packet.x, packet.z, remote) || Math.abs(remote.x) > world.halfSize || Math.abs(remote.z) > world.halfSize) {
      this.send({ v: 1, t: 'action-result', requestId: packet.requestId, ok: false, detail: 'Action position does not match the recent player snapshot' });
      return;
    }
    // Ensure resource/structure queries exist around the remote actor even when the host
    // is exploring elsewhere. The resource manager is populated by world:chunkLoaded.
    world.loadAround(remote.x, remote.z, 1, 16);
    const gameplay = this.ctx.services.get(GameplayApiToken);
    const action = packet.action as GameplayAction;
    // Guest stamina is accounted for on the guest device. Do not spend the host's
    // personal stamina or reject remote actions because the host is tired/dead.
    const result = gameplay.perform(packet.targetId, action, { x: remote.x, y: remote.y, z: remote.z }, { bypassVitals: true });
    this.send({ v: 1, t: 'action-result', requestId: packet.requestId, ok: result.ok, detail: result.ok ? (result.detail ?? 'completed') : result.reason });
    if (result.ok) this.markSharedStateDirty();
  }

  private requestAction(targetId: string, action: SharedAction, actorPosition: Vec3): boolean {
    if (this.roleValue !== 'guest' || !this.connected || !targetId || targetId.length > 128) return false;
    const gameplay = this.ctx.services.get(GameplayApiToken);
    if (gameplay.vitals.state.dead) return false;
    const cost = action.type === 'gather' ? 2 : action.type === 'build' ? 3 : 0;
    if (cost > gameplay.vitals.state.stamina) return false;
    const requestId = `${Date.now().toString(36)}-${(++this.sequence).toString(36)}`;
    if (cost > 0 && !gameplay.vitals.spendStamina(cost)) return false;
    const sent = this.send({
      v: 1, t: 'action-request', requestId,
      targetId, action, x: actorPosition.x, y: actorPosition.y, z: actorPosition.z,
    });
    if (!sent) {
      if (cost > 0) this.refundStamina(cost);
      return false;
    }
    if (cost > 0) this.pendingActions.set(requestId, { cost, sentAt: performance.now() });
    return true;
  }

  private refundStamina(amount: number): void {
    const vitals = this.ctx.services.get(GameplayApiToken).vitals;
    const state = vitals.serialize();
    vitals.restore({ ...state, stamina: Math.min(100, state.stamina + amount) });
  }

  private settlePendingAction(requestId: string, accepted: boolean): void {
    const pending = this.pendingActions.get(requestId);
    if (!pending) return;
    this.pendingActions.delete(requestId);
    if (accepted || pending.cost <= 0) return;
    this.refundStamina(pending.cost);
  }

  private enterGuestSaveSlot(seed: number): void {
    const saves = this.ctx.services.get(Tokens.Save);
    if (this.previousSaveSlot === null) this.previousSaveSlot = saves.activeSlot;
    const safePeer = (this.peerId || 'host').replace(/[^a-z0-9-]/gi, '').slice(0, 12) || 'host';
    this.duoSaveSlot = `duo-${seed.toString(16)}-${safePeer}`;
    saves.setActiveSlot(this.duoSaveSlot);
  }

  private restorePreviousSaveSlot(): void {
    if (this.previousSaveSlot === null) return;
    this.ctx.services.get(Tokens.Save).setActiveSlot(this.previousSaveSlot);
    this.previousSaveSlot = null;
    this.duoSaveSlot = null;
  }

  private acceptSharedJourney(seed: number): void {
    const game = this.ctx.services.get(Tokens.Game);
    const world = this.ctx.services.get(Tokens.World) as WorldService;
    if (game.phase === 'playing' && world.seed === seed) return;
    if (game.phase !== 'menu') {
      this.toast('Join rejected: return to the title menu before joining a shared world.', 'warning');
      this.leaveSession(true);
      return;
    }
    this.enterGuestSaveSlot(seed);
    this.beginWorld(seed);
    this.toast(`Joined the host's shared world · seed ${seed}. Your offline save remains untouched.`, 'success');
  }

  private startSharedJourney(): void {
    if (this.roleValue !== 'host' || !this.connected) return;
    if (this.ctx.services.get(Tokens.Game).phase !== 'menu') {
      this.toast('Start a new shared journey from the title menu.', 'warning');
      return;
    }
    const seed = parseSeed(this.seedInput.value);
    this.beginWorld(seed);
    void this.ctx.services.get(Tokens.Save).save(undefined, 'auto');
    this.toast(`Shared journey started · seed ${seed}.`, 'success');
  }

  private beginWorld(seed: number): void {
    const { services, events } = this.ctx;
    const world = services.get(Tokens.World) as WorldService;
    const player = services.get(Tokens.Player) as PlayerController;
    world.reseed(seed);
    services.get(Tokens.Save).resetAll();
    events.emit('world:seedChanged', { seed });
    player.respawn();
    services.get(WorldStreamingToken).prepare(player.position.x, player.position.z);
    services.get(Tokens.Game).setPhase('playing');
    events.emit('player:spawned', { position: { ...player.position } });
    events.emit('game:started', { seed, isNew: true });
    this.screen.style.display = 'none';
  }

  private markSharedStateDirty(): void {
    if (this.roleValue === 'host' && this.connected && !this.applyingRemote) this.sharedDirty = true;
  }

  private sendSharedState(): void {
    if (!this.connected || this.roleValue !== 'host') return;
    const world = this.ctx.services.get(Tokens.World) as WorldService;
    const gameplay = this.ctx.services.get(GameplayApiToken);
    const civilization = this.ctx.services.get(CivilizationWorldToken);
    const stockpile = this.ctx.services.get(SettlementStockpileToken);
    const snapshot: SharedWorldSnapshot = {
      schema: 1,
      world: world.serialize(),
      gameplay: gameplay.serializeSharedState(),
      civilization: civilization.serialize(),
      stockpile: stockpile.serialize(),
    };
    const raw = JSON.stringify(snapshot);
    if (raw.length > MAX_SHARED_STATE_CHARS) {
      this.setState('connected', `Connected · shared snapshot too large (${Math.ceil(raw.length / 1024)} KB); world changes are not syncing.`);
      return;
    }
    const total = Math.max(1, Math.ceil(raw.length / SHARED_CHUNK_CHARS));
    const revision = ++this.sharedRevision;
    const transferId = `${revision}-${Math.random().toString(36).slice(2, 10)}`;
    for (let index = 0; index < total; index++) {
      const data = raw.slice(index * SHARED_CHUNK_CHARS, (index + 1) * SHARED_CHUNK_CHARS);
      if (!this.send({ v: 1, t: 'shared-state-chunk', transferId, revision, index, total, data })) {
        // Retry from a fresh revision after the data channel drains; the guest will
        // discard incomplete chunks when the next transfer ID/revision arrives.
        this.sharedDirty = true;
        this.setState('connected', 'Shared state transfer paused because the connection buffer is full; retrying shortly.');
        return;
      }
    }
  }

  private receiveSharedChunk(packet: Extract<DuoPacket, { t: 'shared-state-chunk' }>): void {
    if (packet.revision <= this.lastAppliedRevision) return;
    if (!this.pendingTransfer || this.pendingTransfer.revision !== packet.revision || this.pendingTransfer.total !== packet.total) {
      this.pendingTransfer = { revision: packet.revision, total: packet.total, transferId: packet.transferId, chunks: new Map(), bytes: 0 };
    }
    const transfer = this.pendingTransfer;
    if (transfer.transferId !== packet.transferId) return;
    if (!transfer.chunks.has(packet.index)) {
      transfer.chunks.set(packet.index, packet.data);
      transfer.bytes += packet.data.length;
    }
    if (transfer.bytes > MAX_SHARED_STATE_CHARS) {
      this.pendingTransfer = null;
      this.toast('Rejected shared world snapshot: transfer size limit exceeded.', 'warning');
      return;
    }
    if (transfer.chunks.size !== transfer.total) return;
    let raw = '';
    for (let i = 0; i < transfer.total; i++) raw += transfer.chunks.get(i) ?? '';
    this.pendingTransfer = null;
    try {
      const parsed = JSON.parse(raw) as Partial<SharedWorldSnapshot>;
      if (!parsed || parsed.schema !== 1 || parsed.world === undefined || parsed.gameplay === undefined || parsed.civilization === undefined || parsed.stockpile === undefined) {
        throw new Error('Shared state schema mismatch.');
      }
      this.applyingRemote = true;
      const world = this.ctx.services.get(Tokens.World) as WorldService;
      const player = this.ctx.services.get(Tokens.Player);
      world.deserialize(parsed.world as Parameters<WorldService['deserialize']>[0]);
      this.ctx.services.get(GameplayApiToken).restoreSharedState(parsed.gameplay);
      const civilization = this.ctx.services.get(CivilizationWorldToken);
      civilization.deserialize(parsed.civilization as Parameters<typeof civilization.deserialize>[0]);
      this.ctx.services.get(SettlementStockpileToken).deserialize(parsed.stockpile);
      this.ctx.services.get(WorldStreamingToken).prepare(player.position.x, player.position.z);
      this.lastAppliedRevision = packet.revision;
      void this.ctx.services.get(Tokens.Save).save(this.duoSaveSlot ?? undefined, 'auto');
    } catch (error) {
      this.toast(`Shared state rejected: ${errorMessage(error)}`, 'warning');
    } finally {
      this.applyingRemote = false;
    }
  }

  update(frame: FrameInfo): void {
    const channelOpen = this.channel?.readyState === 'open';
    const transportConnected = channelOpen && this.pc?.connectionState === 'connected';
    if (!transportConnected || this.connectionState === 'offline' || this.connectionState === 'failed' || this.connectionState === 'disconnected') {
      this.remoteAvatar?.update(frame.realDt);
      return;
    }
    const game = this.ctx.services.get(Tokens.Game);
    if (this.connectionState === 'connected' && game.phase === 'playing') {
      this.snapshotAccumulator += frame.realDt;
      if (this.snapshotAccumulator >= SNAPSHOT_INTERVAL) {
        this.snapshotAccumulator %= SNAPSHOT_INTERVAL;
        this.sendLocalSnapshot();
      }
    }
    if (this.connectionState === 'connected') {
      this.sharedAccumulator += frame.realDt;
      if (this.sharedDirty && this.sharedAccumulator >= SHARED_STATE_INTERVAL && this.roleValue === 'host') {
        this.sharedAccumulator = 0;
        this.sharedDirty = false;
        this.sendSharedState();
      }
    }
    // Heartbeats run while the peer connection is transport-connected; ICE state events
    // trigger the reconnecting/connected transitions when the network path changes.
    if (performance.now() - this.lastPingAt >= 3000) {
      this.lastPingAt = performance.now();
      this.sentPingStamp = this.lastPingAt;
      this.send({ v: 1, t: 'ping', stamp: this.sentPingStamp });
    }
    if (this.lastPongAt > 0 && performance.now() - this.lastPongAt > 12_000 && this.connectionState === 'connected') {
      this.setState('reconnecting', 'No heartbeat response for 12 seconds.');
    }
    // Refund local stamina if the host never answers a request.
    const now = performance.now();
    for (const [id, pending] of this.pendingActions) {
      if (now - pending.sentAt > 10_000) this.settlePendingAction(id, false);
    }
    this.remoteAvatar?.update(frame.realDt);
  }

  private sendLocalSnapshot(): void {
    const player = this.ctx.services.get(Tokens.Player) as PlayerController;
    const snapshot = player.getSnapshot();
    this.send({
      v: 1, t: 'snapshot', seq: ++this.sequence,
      x: snapshot.position.x, y: snapshot.position.y, z: snapshot.position.z,
      yaw: snapshot.yaw, speed: Math.hypot(snapshot.velocity.x, snapshot.velocity.z),
      grounded: snapshot.grounded, sprinting: snapshot.sprinting, crouched: player.motor.crouched,
    });
  }

  private send(packet: DuoPacket): boolean {
    const channel = this.channel;
    if (!channel || channel.readyState !== 'open') return false;
    if (channel.bufferedAmount > 1_000_000) return false;
    try {
      const raw = JSON.stringify(packet);
      if (raw.length > 15_800) return false;
      channel.send(raw);
      return true;
    } catch {
      return false;
    }
  }

  private createRemoteAvatar(): void {
    this.hideRemoteAvatar();
    const avatar = new RemotePlayerAvatar(this.remoteName, this.remoteOutfitColor);
    this.remoteAvatar = avatar;
    this.ctx.render.scene.add(avatar.group);
    if (this.latestRemoteSnapshot) avatar.setSnapshot(this.latestRemoteSnapshot);
    avatar.group.visible = this.connected;
  }

  private hideRemoteAvatar(): void {
    if (!this.remoteAvatar) return;
    this.remoteAvatar.dispose();
    this.remoteAvatar = null;
    this.latestRemoteSnapshot = null;
    this.latestRemoteSnapshotAt = 0;
    this.lastRemoteSequence = -1;
  }

  private setState(state: DuoConnectionState, detail: string): void {
    this.connectionState = state;
    const labels: Record<DuoConnectionState, string> = {
      offline: 'OFFLINE', connecting: 'CONNECTING', connected: 'CONNECTED',
      reconnecting: 'RECONNECTING', disconnected: 'DISCONNECTED', failed: 'CONNECTION FAILED',
    };
    this.statusText.textContent = `${labels[state]} · ${detail}`;
    this.statusText.style.borderColor = state === 'connected' ? 'rgba(120,220,140,.65)' : state === 'failed' ? 'rgba(240,100,80,.75)' : 'rgba(255,255,255,.16)';
    this.startWorldButton.disabled = !(state === 'connected' && this.roleValue === 'host');
    this.updatePanel();
  }

  private updatePanel(): void {
    const local = normalizeName(this.profileName?.value ?? 'Wayfarer');
    this.sessionPill.style.display = this.roleValue ? 'block' : 'none';
    this.sessionPill.textContent = this.peerId ? `DUO · ${this.connectionState.toUpperCase()} · 2/2` : `DUO · ${this.connectionState.toUpperCase()} · 1/2`;
    this.peerList.textContent = this.peerId
      ? `Players (2/2): ${local} · ${this.roleValue ?? 'peer'} | ${this.remoteName} · remote${this.rttMs === null ? '' : ` | measured round trip ${this.rttMs} ms`}`
      : `Players (1/2): ${local} · ${this.roleValue ?? 'offline'}${this.rttMs === null ? '' : ` | ${this.rttMs} ms`}`;
  }

  private ensureWebRtc(): boolean {
    if (typeof RTCPeerConnection === 'undefined') {
      this.toast('This browser does not support WebRTC peer connections.', 'warning');
      return false;
    }
    if (!window.isSecureContext && location.hostname !== 'localhost' && location.hostname !== '127.0.0.1') {
      this.toast('WebRTC requires a secure context (HTTPS) or localhost.', 'warning');
      return false;
    }
    return true;
  }

  private leaveSession(notifyPeer: boolean): void {
    if (notifyPeer) this.send({ v: 1, t: 'bye' });
    if (this.roleValue === 'guest' && this.duoSaveSlot) {
      void this.ctx.services.get(Tokens.Save).save(this.duoSaveSlot, 'auto');
    }
    for (const id of this.pendingActions.keys()) this.settlePendingAction(id, false);
    this.leavePeerOnly();
    this.roleValue = null;
    if (this.ctx.services.get(Tokens.Game).phase === 'menu') this.restorePreviousSaveSlot();
    this.peerId = '';
    this.remoteName = '';
    this.rttMs = null;
    this.pendingTransfer = null;
    this.sharedDirty = false;
    this.pendingActions.clear();
    this.hostOfferOutput.value = '';
    this.guestOfferInput.value = '';
    this.guestAnswerOutput.value = '';
    this.hostAnswerInput.value = '';
    this.setState('offline', 'No peer connected.');
    this.updatePanel();
  }

  private leavePeerOnly(): void {
    try { this.channel?.close(); } catch { /* already closed */ }
    try { this.pc?.close(); } catch { /* already closed */ }
    this.channel = null;
    this.pc = null;
    this.hideRemoteAvatar();
  }

  private toast(message: string, kind: 'info' | 'success' | 'warning' = 'info'): void {
    this.ctx.events.emit('ui:toast', { message, kind });
  }

  private copyButton(label: string, getText: () => string): HTMLButtonElement {
    return button(label, () => void this.copyText(getText()));
  }

  private async copyText(value: string): Promise<void> {
    if (!value.trim()) {
      this.toast('There is no invitation text to copy yet.', 'warning');
      return;
    }
    try {
      if (navigator.clipboard?.writeText) await navigator.clipboard.writeText(value);
      else throw new Error('Clipboard API unavailable');
      this.toast('Invitation copied.', 'success');
    } catch {
      this.toast('Automatic copy is unavailable. Select the text area and copy it manually.', 'info');
    }
  }

  dispose(): void {
    this.leaveSession(false);
    for (const off of this.offs) off();
    this.offs.length = 0;
    this.ctx.services.unregister(MultiplayerToken);
    this.screen.remove();
    this.sessionPill.remove();
  }
}

function waitForIceGathering(pc: RTCPeerConnection, timeoutMs: number): Promise<void> {
  if (pc.iceGatheringState === 'complete') return Promise.resolve();
  return new Promise((resolve, reject) => {
    const onState = (): void => {
      if (pc.iceGatheringState !== 'complete') return;
      window.clearTimeout(timeout);
      pc.removeEventListener('icegatheringstatechange', onState);
      resolve();
    };
    const timeout = window.setTimeout(() => {
      pc.removeEventListener('icegatheringstatechange', onState);
      reject(new Error('ICE candidate gathering timed out. Check network access and try again.'));
    }, timeoutMs);
    pc.addEventListener('icegatheringstatechange', onState);
    // Recheck after subscribing to avoid missing a fast completion event between
    // the initial state read and listener registration.
    onState();
  });
}

function element<K extends keyof HTMLElementTagNameMap>(tag: K, cls: string, text: string): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  node.className = cls;
  node.textContent = text;
  return node;
}
function button(label: string, onClick: () => void): HTMLButtonElement {
  const node = element('button', 'ew-btn', label);
  node.type = 'button';
  node.addEventListener('click', onClick);
  return node;
}
function textarea(placeholder: string): HTMLTextAreaElement {
  const node = document.createElement('textarea');
  node.placeholder = placeholder;
  node.spellcheck = false;
  return node;
}
function labelled(label: string, input: HTMLTextAreaElement, action?: HTMLButtonElement): HTMLElement {
  const wrapper = element('label', 'ew-duo-label', label);
  wrapper.append(input);
  if (action) wrapper.append(action);
  return wrapper;
}
function normalizeName(value: string): string {
  return value.trim().replace(/\s+/g, ' ').slice(0, 18) || 'Wayfarer';
}
function safeLocalStorage(key: string): string {
  try { return localStorage.getItem(key) ?? ''; } catch { return ''; }
}
function readOutfitColor(): number {
  const saved = safeLocalStorage('emberwake.profile.outfit');
  return saved === '0x765044' || saved === '0x46576f' ? Number(saved) : 0x46534d;
}
function createPeerId(): string {
  if (globalThis.crypto?.randomUUID) return globalThis.crypto.randomUUID();
  return `peer-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 14)}`;
}
function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
