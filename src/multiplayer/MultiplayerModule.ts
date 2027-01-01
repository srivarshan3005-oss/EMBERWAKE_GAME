import { roomFromSearch } from './inviteLink';
import { parseSeed } from '@/game/FlowModule';
import { GameplayActorToken, GameplayApiToken } from '@/gameplay/FoundationGameplayModule';
import type { GameplayAction, GameplayApi } from '@/gameplay/GameplayModule';
import { CivilizationWorldToken, SettlementStockpileToken } from '@/civilization';
import { FrontierBuildToken, type VoxelKind } from '@/expansion/FrontierBuildModule';
import { WorldStreamingToken } from '@/world/WorldModule';
import type { WorldService } from '@/world/WorldService';
import { PlayerAvatarToken } from '@/player/PlayerModule';
import type { PlayerController } from '@/player/PlayerModule';
import { expressionToLegacyWire, expressionToWire } from '@/character/face';
import { CharacterApiToken } from '@/character/CharacterModule';
import { encodeLook, lookKey } from '@/character/appearanceWire';
import type { LookWire } from '@/character/appearanceWire';
import { REGIONS } from '@/shared/regions';
import type { FrameInfo, GameContext, GameModule } from '@/shared/contracts/module';
import type { GamePhase, Vec3 } from '@/shared/types';
import { Tokens } from '@/shared/tokens';
import { PlayerPresenceToken } from '@/revival/presence';
import { CoopAudioToken, type CoopAudioService, type CueName } from './coop/CoopAudio';
import { CommsToken, type CommsService } from '@/comms/CommsModule';
import { NarrativeToken } from '@/narrative/token';
import type { DialogueViewWire } from './DuoProtocol';
import { cleanText, type CommsMessage } from '@/comms/types';
import { RemotePlayerAvatar } from './RemotePlayerAvatar';
import { MultiplayerToken } from './MultiplayerContract';
import {
  LEGACY_MAX_EXPRESSION_CODE, MAX_CHAT_TEXT, MAX_SHARED_STATE_CHUNKS, isActionPositionNearSnapshot,
  type DuoConnectionState, type DuoPacket, type DuoRole, type MarkerKind, type MarkerWire, type RemoteSnapshot,
  type RosterEntry, type SharedAction, type VoiceChannel, type VoiceMic,
} from './DuoProtocol';
import { CoopNetwork, type NetPeer } from './net/CoopNetwork';
import {
  DEFAULT_STUN, loadCustomIceServers, mergeIceServers, normalizeServerUrl, resolveServerUrl, saveCustomIceServers, saveServerUrl,
} from './net/ServerConfig';
import { SignalingClient } from './net/SignalingClient';
import { VoiceChat, type VoiceSignal } from './net/VoiceChat';
import type { ChatLine, CoopApi, PlayerRow } from './coop/CoopApi';
import { CoopMissionBoard, type CoopMission, type MissionMetric, type MissionWire } from './coop/CoopMissions';
import { installGuestProxies } from './coop/GuestProxies';
import { isInventoryAction, runInventoryAction } from './coop/InventoryActions';
import { ScienceProgressToken } from '@/science/ScienceProgressModule';
import { RevivalToken } from '@/revival/RevivalModule';
import { MARKER_LABEL, MarkerRenderer, MarkerStore, isMarkerKind } from './coop/Markers';
import { CoopUi } from './coop/CoopUi';

declare module '@/shared/events' {
  interface GameEvents {
    'coop:peerJoined': { id: string; name: string };
    'coop:peerLeft': { id: string; name: string; reason: string };
    'coop:status': { status: DuoConnectionState; detail: string };
    'coop:chat': { id: string; name: string; text: string };
    'coop:marker': { kind: MarkerKind; owner: string };
    'coop:missionCompleted': { id: string; title: string };
    'audio:cue': { cue: CueName };
  }
}

const SNAPSHOT_INTERVAL = 1 / 20;
const SHARED_STATE_INTERVAL = 0.2;
const SHARED_CHUNK_CHARS = 11_500;
const MAX_SHARED_STATE_CHARS = SHARED_CHUNK_CHARS * MAX_SHARED_STATE_CHUNKS;
const MAX_REMOTE_ACTIONS_PER_SECOND = 8;
const ROSTER_INTERVAL_MS = 4000;
const MAX_PLAYERS = 4;
const PLACE_REACH = 22;
const MAX_CHAT_LINES = 60;

interface SharedWorldSnapshot {
  schema: 1;
  world: unknown;
  gameplay: unknown;
  civilization: unknown;
  stockpile: unknown;
  blocks?: unknown;
  /** Host-owned progression sections from other workstreams (science/industry, humanity revival). */
  sections?: Record<string, { version: number; data: unknown }>;
}

/**
 * Save sections the host shares with guests so Claude 4's science/industry progress and Claude 5's humanity revival
 * are one shared world. Per-player sections (vitals, appearance, settings) are deliberately never replicated, and a
 * guest only ever applies ids from this whitelist.
 */
const SHARED_SECTION_IDS = ['science-progress', 'revival', 'narrative'] as const;

interface PendingTransfer {
  readonly revision: number;
  readonly total: number;
  readonly transferId: string;
  readonly chunks: Map<number, string>;
  bytes: number;
}

interface Remote {
  id: string;
  name: string;
  color: number;
  /** Customised look announced by this player (null for older peers: default look in their outfit colour). */
  look: LookWire | null;
  avatar: RemotePlayerAvatar | null;
  snapshot: RemoteSnapshot | null;
  snapshotAt: number;
  lastSeq: number;
  mic: VoiceMic;
  speaking: boolean;
  channel: VoiceChannel;
  actionWindow: number[];
  chatWindow: number[];
  markerWindow: number[];
}

/**
 * Cooperative sessions for up to four players: rooms via the optional self-hosted server or a direct copy/paste link,
 * host-authoritative shared world, player/world sync, shared missions and pings, chat, real WebRTC voice,
 * reconnection and an always-available offline fallback. Never owns or mutates the local player controller.
 */
export class MultiplayerModule implements GameModule, CoopApi {
  readonly id = 'multiplayer';
  readonly dependsOn = ['flow', 'ui', 'world', 'player', 'save', 'gameplay', 'civilization', 'input', 'comms', 'coop-audio', 'frontier-build'] as const;
  readonly optional = true;

  private ctx!: GameContext;
  net!: CoopNetwork;
  voice!: VoiceChat;
  private signaling: SignalingClient | null = null;
  private ui!: CoopUi;
  private linkRoom: string | null = null;
  private statusValue: DuoConnectionState = 'offline';
  private detailValue = 'No peer connected.';
  private readonly remotes = new Map<string, Remote>();
  private roster: RosterEntry[] = [];
  private lastRosterAt = 0;
  private rosterKey = '';
  private readonly missionBoard = new CoopMissionBoard();
  private missionRevSent = -1;
  private missionSentAt = 0;
  private remoteMissions: MissionWire[] = [];
  private readonly markerStore = new MarkerStore();
  private markerRenderer: MarkerRenderer | null = null;
  private markerCounter = 0;
  private markerKindValue: MarkerKind = 'point';
  private readonly chatLog: ChatLine[] = [];
  private chatCounter = 0;
  private forceRelayValue = false;
  private readonly listeners = new Set<() => void>();
  private readonly locks = new Set<string>();
  private currentActor: string | null = null;
  private readonly lastActor: Partial<Record<MissionMetric, string>> = {};
  private uninstallHost: (() => void) | null = null;
  private uninstallGuest: (() => void) | null = null;
  private sequence = 0;
  private snapshotAccumulator = 0;
  private lastLookCheck = 0;
  private announcedLook = '';
  private sharedAccumulator = 0;
  private sharedDirty = false;
  private sharedRevision = 0;
  private lastAppliedRevision = -1;
  private pendingTransfer: PendingTransfer | null = null;
  private applyingRemote = false;
  private readonly pendingActions = new Map<string, { cost: number; sentAt: number }>();
  private previousSaveSlot: string | null = null;
  private duoSaveSlot: string | null = null;
  private serverUrlValue: string | null = null;
  private customIce = '';
  private readonly offs: Array<() => void> = [];
  profileName = 'Wayfarer';
  seedText = '';

  // ---------- CoopApi surface ----------
  get audio(): CoopAudioService | undefined { return this.ctx.services.tryGet(CoopAudioToken); }
  get phase(): GamePhase { return this.ctx.services.get(Tokens.Game).phase; }
  get status(): DuoConnectionState { return this.statusValue; }
  get statusDetail(): string { return this.detailValue; }
  get role(): DuoRole | null { return this.net.role; }
  get connected(): boolean { return this.statusValue === 'connected'; }
  get state(): DuoConnectionState { return this.statusValue; }
  get sessionActive(): boolean { return this.net.role !== null; }
  get inSession(): boolean { return this.net.role !== null; }
  get localId(): string { return this.net.localId; }
  get chat(): readonly ChatLine[] { return this.chatLog; }
  get markerKind(): MarkerKind { return this.markerKindValue; }
  get forceRelay(): boolean { return this.forceRelayValue; }
  get serverUrl(): string | null { return this.serverUrlValue; }
  get customIceJson(): string { return this.customIce; }
  getSignaling(): SignalingClient | null { return this.signaling; }
  onChange(listener: () => void): () => void { this.listeners.add(listener); return () => { this.listeners.delete(listener); }; }
  private changed(): void { for (const l of [...this.listeners]) { try { l(); } catch (e) { console.error(e); } } }
  toast(message: string, kind: 'info' | 'success' | 'warning' = 'info'): void { this.ctx.events.emit('ui:toast', { message, kind }); }

  init(ctx: GameContext): void {
    this.ctx = ctx;
    this.profileName = normalizeName(safeLocalStorage('emberwake.profile.name') || 'Wayfarer');
    this.serverUrlValue = resolveServerUrl();
    try { this.customIce = localStorage.getItem('emberwake.coop.ice') ?? ''; } catch { this.customIce = ''; }
    this.forceRelayValue = safeLocalStorage('emberwake.coop.forceRelay') === '1';

    this.net = new CoopNetwork({
      getIdentity: () => ({ name: this.profileName, color: this.localOutfitColor(), look: this.localLook() }),
      getSeed: () => (ctx.services.get(Tokens.World) as WorldService).seed,
      getSignaling: () => this.signaling,
      voiceSupported: typeof RTCPeerConnection !== 'undefined' && Boolean(navigator.mediaDevices?.getUserMedia),
      forceRelay: () => this.forceRelayValue,
    });
    this.net.handlers = {
      onStatus: (status, detail) => this.onNetStatus(status, detail),
      onPeerReady: (peer) => this.onPeerReady(peer),
      onPeerUpdate: (peer) => this.onPeerUpdate(peer),
      onPeerGone: (peer, reason) => this.onPeerGone(peer, reason),
      onPacket: (peer, packet) => this.onPacket(peer, packet),
      onRoom: () => this.changed(),
    };

    this.voice = new VoiceChat({
      localId: () => this.net.localId,
      iceServers: () => this.iceServers(),
      sendSignal: (to, signal) => this.sendVoiceSignal(to, signal),
      getPeerPosition: (id) => { const s = this.remotes.get(id)?.snapshot; return s ? { x: s.x, z: s.z } : null; },
      getLocalPosition: () => { const p = ctx.services.get(Tokens.Player).position; return { x: p.x, z: p.z }; },
      onLocalState: (mic, speaking, channel) => this.onLocalVoiceState(mic, speaking, channel),
      getAudioContext: () => this.audio?.engine.ctx ?? null,
    });
    this.offs.push(this.voice.on('change', () => this.changed()));
    this.offs.push(this.voice.on('error', ({ message }) => this.toast(message, 'warning')));

    const input = ctx.services.get(Tokens.Input);
    input.bind('coopPanel', ['Period']);
    input.bind('coopChat', ['Enter']);
    input.bind('coopTalk', ['Quote']);
    input.bind('coopPing', ['Slash']);

    this.markerRenderer = new MarkerRenderer(ctx.render.scene, this.markerStore);
    const renderSync = this.markerStore.onChange;
    this.markerStore.onChange = () => { renderSync?.(); this.changed(); };

    // Lets shared systems (revival ceremonies) see which connected players are present, without knowing about networking.
    ctx.services.register(PlayerPresenceToken, {
      remotePositions: () => {
        const now = performance.now(); const out: Array<{ x: number; y: number; z: number }> = [];
        for (const r of this.remotes.values()) if (r.snapshot && now - r.snapshotAt <= 5_000) out.push({ x: r.snapshot.x, y: r.snapshot.y, z: r.snapshot.z });
        return out;
      },
    });
    // eslint-disable-next-line @typescript-eslint/no-this-alias
    const self = this;
    ctx.services.register(MultiplayerToken, {
      get role() { return self.role; },
      get connected() { return self.connected; },
      get state() { return self.state; },
      get localId() { return self.localId; },
      get inSession() { return self.inSession; },
      requestAction: (targetId, action, position) => this.requestAction(targetId, action, position),
      players: () => this.players().map((p) => ({ id: p.id, name: p.name, self: p.self, role: p.role })),
      sendChat: (text) => this.sendChat(text),
      remotePeer: () => this.remotePeers()[0] ?? null,
      remotePeers: () => this.remotePeers(),
    });

    this.ui = new CoopUi(this, ctx.services.get(Tokens.Ui).root);
    this.offs.push(() => this.ui.dispose());
    // Opened from an invite link: show the co-op screen now and join once the server answers.
    this.linkRoom = typeof location === 'undefined' ? null : roomFromSearch(location.search);
    if (this.linkRoom) this.ui.open();

    this.offs.push(ctx.events.on('multiplayer:open', () => this.ui.open()));
    this.offs.push(ctx.events.on('game:phaseChanged', ({ to }) => {
      if (to === 'menu' && this.net.role === null) this.restorePreviousSaveSlot();
      this.changed();
    }));
    this.offs.push(ctx.events.on('game:started', ({ seed }) => {
      if (this.net.role === 'host') { this.net.broadcast({ v: 1, t: 'world-start', seed }); this.sharedDirty = true; }
      this.ui.close();
    }));

    // Closing the tab should release the room slot immediately instead of waiting for timeouts.
    const onPageHide = (e: PageTransitionEvent): void => { if (!e.persisted && this.net.role !== null) this.net.leave(true); };
    window.addEventListener('pagehide', onPageHide);
    this.offs.push(() => window.removeEventListener('pagehide', onPageHide));
    this.wireSharedStateEvents();
    this.wireMissionEvents();
    this.wireCommsBridge();
  }

  // ---------- Shared-state dirtiness ----------
  private wireSharedStateEvents(): void {
    // Only the host publishes authoritative shared snapshots: gameplay, world discoveries, villagers/civilization,
    // quests, stockpile and voxel blocks.
    const shareEvents = [
      'inventory:changed', 'item:consumed', 'resource:gathered', 'resource:depleted',
      'craft:completed', 'structure:placed', 'structure:workProgress', 'structure:completed', 'structure:demolished',
      'structure:damaged', 'structure:repaired', 'structure:upgraded', 'station:lit', 'crop:planted', 'crop:harvested', 'crop:withered',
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
      'humanity:revived',
    ] as const;
    const bus = this.ctx.events as unknown as { on: (type: string, handler: (payload: unknown) => void) => () => void };
    for (const type of shareEvents) this.offs.push(bus.on(type, () => this.markSharedStateDirty()));
  }

  private markSharedStateDirty(): void {
    if (this.net.role === 'host' && this.net.ready().length > 0 && !this.applyingRemote) this.sharedDirty = true;
  }

  // ---------- Cooperative mission tracking (host) ----------
  private wireMissionEvents(): void {
    const bus = this.ctx.events as unknown as { on: (type: string, handler: (payload: never) => void) => () => void };
    const on = <T,>(type: string, h: (p: T) => void): void => { this.offs.push(bus.on(type, h as (p: never) => void)); };
    on<{ itemId: string; amount: number }>('resource:gathered', (p) => this.recordMission('gather', p.amount, p.itemId, true));
    on('craft:completed', () => this.recordMission('craft', 1));
    on('structure:completed', () => this.recordMission('build', 1, '', true));
    on('crop:harvested', () => this.recordMission('harvest', 1, '', true));
    on('research:completed', () => this.recordMission('research', 1));
    on('discovery:made', () => this.recordMission('discover', 1));
    on<{ source?: string }>('settlement:populationGrew', (p) => { if (p.source !== 'birth') this.recordMission('revive', 1); });
    on('humanity:revived', () => this.recordMission('revive', 1));
    on<{ from: string | null; to: string; isNewDiscovery: boolean }>('player:regionChanged', (p) => {
      // `from === null` is the spawn region at the start of a journey, not an act of exploration.
      if (!p.isNewDiscovery || p.from === null || !this.sessionActive) return;
      if (this.net.role === 'host') this.onRegionDiscovered(this.net.localId, this.profileName, p.to);
      else this.net.sendToHost({ v: 1, t: 'discover', region: p.to });
    });
    this.missionBoard.onChange = () => { this.changed(); };
    this.missionBoard.onComplete = (m) => this.onMissionCompleted(m);
  }

  /** `requireActor`: only count while a player action is executing (ignores villagers working in the background). */
  private recordMission(metric: MissionMetric, amount: number, key = '', requireActor = false): void {
    if (this.net.role !== 'host') return;
    const actor = this.currentActor ?? (requireActor ? null : this.lastActor[metric] ?? this.net.localId);
    if (!actor) return;
    this.lastActor[metric] = actor;
    this.missionBoard.record(metric, actor, amount, key);
  }

  private onMissionCompleted(m: CoopMission): void {
    const gameplay = this.ctx.services.tryGet(GameplayApiToken);
    const rewards: string[] = [];
    for (const r of m.reward) {
      const added = gameplay?.inventory.add(r.itemId, r.count) ?? 0;
      if (added > 0) rewards.push(`${added} ${r.itemId.replace(/_/g, ' ')}`);
    }
    const top = this.missionBoard.topContributor(m);
    const text = `${m.completion}${top ? ` Most helpful: ${this.nameOf(top)}.` : ''}${rewards.length ? ` Reward: ${rewards.join(', ')}.` : ''}`;
    this.comms()?.post({ kind: 'mission', title: `Mission complete: ${m.title}`, text: text.slice(0, 278), priority: 'high' });
    this.ctx.events.emit('coop:missionCompleted', { id: m.id, title: m.title });
    setTimeout(() => { if (this.net.role === 'host') this.missionBoard.fill(); }, 3500);
    this.markSharedStateDirty();
  }

  private onRegionDiscovered(actorId: string, actorName: string, region: string): void {
    if (!REGIONS.some((r) => r.id === region)) return;
    const world = this.ctx.services.get(Tokens.World) as WorldService;
    const isNew = actorId === this.net.localId ? true : world.discoverRegion(region as Parameters<WorldService['discoverRegion']>[0]);
    if (!isNew) return;
    if (actorId !== this.net.localId) this.markSharedStateDirty();
    const label = REGIONS.find((r) => r.id === region)?.name ?? region;
    this.comms()?.post({ kind: 'discovery', title: 'Shared exploration', text: `${actorName} found a new region: ${label}. The map fills in for everyone.`, priority: 'normal' });
    this.missionBoard.record('explore', actorId, 1);
  }

  // ---------- Comms bridge ----------
  private comms(): CommsService | undefined { return this.ctx.services.tryGet(CommsToken); }

  private wireCommsBridge(): void {
    const comms = this.comms() as (CommsService & { talkRouter: ((id: string) => boolean) | null; companionCount: (() => number) | null }) | undefined;
    if (!comms) return;
    // Treated as host-broadcast: world announcements reach every guest; guests receive them as 'comm' packets.
    comms.setBroadcaster((m) => { if (this.net.role === 'host') this.net.broadcast({ v: 1, t: 'comm', msg: m }); });
    comms.talkRouter = (npcId) => {
      if (this.net.role !== 'guest' || !this.connected) return false;
      return this.requestAction(npcId, { type: 'talk', npcId }, this.ctx.services.get(Tokens.Player).position);
    };
    comms.companionCount = () => (this.net.role === 'host' ? this.net.ready().length : this.net.role === 'guest' ? Math.max(0, this.roster.length - 1) : 0);
    this.offs.push(() => { comms.setBroadcaster(null); comms.talkRouter = null; comms.companionCount = null; });
  }

  // ---------- Server & settings ----------
  setServerUrl(text: string): string | null {
    const url = normalizeServerUrl(text);
    if (text.trim() && !url) return null;
    this.serverUrlValue = url;
    saveServerUrl(url);
    this.disconnectServer();
    this.changed();
    return url;
  }

  setCustomIce(json: string): string | null {
    try {
      const parsed = saveCustomIceServers(json);
      this.customIce = json.trim() ? JSON.stringify(parsed) : '';
      this.changed();
      return null;
    } catch (e) {
      return errorMessage(e);
    }
  }

  setForceRelay(value: boolean): void {
    this.forceRelayValue = value;
    try { localStorage.setItem('emberwake.coop.forceRelay', value ? '1' : '0'); } catch { /* ignore */ }
    this.changed();
  }

  connectServer(): void {
    if (!this.serverUrlValue) { this.toast('No cooperative server is configured. Enter its address first, or use a direct link.', 'warning'); return; }
    if (!this.signaling || this.signaling.url !== this.serverUrlValue) {
      this.signaling?.disconnect();
      this.signaling = new SignalingClient({ url: this.serverUrlValue, getProfile: () => ({ name: this.profileName, color: readOutfitColor() }) });
      const s = this.signaling;
      s.on('state', () => this.changed());
      this.net.attachSignaling();
      s.on('welcome', () => this.changed());
      s.on('friends', () => this.changed());
      s.on('rooms', (list) => { this.ui.setRooms(list); this.changed(); });
      s.on('error', ({ code, message }) => { this.toast(message, 'warning'); if (code === 'room_not_found' || code === 'room_full' || code === 'room_locked') this.net.leave(false); });
      s.on('invite', (inv) => { this.toast(`${inv.from.name} invited you to ${inv.roomName || 'a room'} (code ${inv.code}).`, 'info'); this.audio?.cue('ping'); this.changed(); });
      s.on('notice', (n) => { if (n.kind === 'friend.request') this.toast(`${n.from?.name ?? 'Someone'} sent you a friend request.`, 'info'); });
    }
    this.signaling.connect();
    this.changed();
  }

  disconnectServer(): void {
    if (this.net.mode === 'room') this.leave();
    this.signaling?.disconnect();
    this.signaling = null;
    this.changed();
  }

  private iceServers(): RTCIceServer[] {
    return mergeIceServers(loadCustomIceServers(), this.signaling?.iceServers, DEFAULT_STUN);
  }

  // ---------- Session control ----------
  private ensureWebRtc(): boolean {
    if (typeof RTCPeerConnection === 'undefined') { this.toast('This browser does not support WebRTC peer connections.', 'warning'); return false; }
    if (!window.isSecureContext && location.hostname !== 'localhost' && location.hostname !== '127.0.0.1') {
      this.toast('WebRTC requires a secure context (HTTPS) or localhost.', 'warning');
      return false;
    }
    return true;
  }

  hostRoom(opts: { maxPlayers: number; public: boolean }): boolean {
    if (!this.signaling?.isOnline) { this.toast('Connect to the cooperative server first.', 'warning'); return false; }
    const world = this.ctx.services.get(Tokens.World) as WorldService;
    const ok = this.net.hostRoom({ name: `${this.profileName}'s world`, maxPlayers: Math.min(MAX_PLAYERS, opts.maxPlayers), public: opts.public, ...(this.phase === 'playing' ? { seed: world.seed } : {}) });
    if (!ok) this.toast('Could not create a room right now.', 'warning');
    this.changed();
    return ok;
  }

  joinRoom(code: string): boolean {
    if (this.phase !== 'menu') { this.toast('Return to the title menu before joining a shared world; this protects your local journey.', 'warning'); return false; }
    if (!this.signaling?.isOnline) { this.toast('Connect to the cooperative server first.', 'warning'); return false; }
    const ok = this.net.joinRoom(code);
    if (!ok) this.toast('Could not join the room right now.', 'warning');
    this.changed();
    return ok;
  }

  async hostManual(): Promise<string> {
    if (!this.ensureWebRtc()) throw new Error('WebRTC unavailable.');
    return this.net.hostManual();
  }
  applyManualAnswer(text: string): Promise<void> { return this.net.completeManualHost(text); }
  async joinManual(text: string): Promise<string> {
    if (!this.ensureWebRtc()) throw new Error('WebRTC unavailable.');
    if (this.phase !== 'menu') throw new Error('Return to the title menu before joining a shared world; this protects your local journey.');
    return this.net.joinManual(text);
  }

  leave(): void {
    const wasGuest = this.net.role === 'guest';
    if (wasGuest && this.duoSaveSlot) void this.ctx.services.get(Tokens.Save).save(this.duoSaveSlot, 'auto');
    for (const id of [...this.pendingActions.keys()]) this.settlePendingAction(id, false);
    this.net.leave(true);
    this.teardownSession();
    if (this.phase === 'menu') this.restorePreviousSaveSlot();
    this.changed();
  }

  /** Reset everything that only makes sense inside a session. Offline single-player state is left untouched. */
  private teardownSession(): void {
    this.voice.disconnectAll();
    for (const r of this.remotes.values()) this.disposeAvatar(r);
    this.remotes.clear();
    this.roster = [];
    this.rosterKey = '';
    this.markerStore.clear();
    this.remoteMissions = [];
    this.missionBoard.reset();
    this.missionRevSent = -1;
    this.pendingTransfer = null;
    this.sharedDirty = false;
    this.pendingActions.clear();
    this.syncProxies();
    this.statusValue = 'offline';
    this.detailValue = 'No peer connected.';
  }

  kick(id: string): void {
    if (this.net.role !== 'host') return;
    this.net.sendTo(id, { v: 1, t: 'kick', reason: 'The host removed you from the session.' });
    if (this.net.mode === 'room') this.signaling?.kick(id);
  }

  startSharedJourney(): void {
    if (this.net.role !== 'host') { this.toast('Create a room or invitation first.', 'warning'); return; }
    if (this.phase !== 'menu') { this.toast('Start a new shared journey from the title menu. Already playing? Your guests can join right now.', 'warning'); return; }
    const seed = parseSeed(this.seedText);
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
  }

  private acceptSharedJourney(seed: number, hostId: string): void {
    const world = this.ctx.services.get(Tokens.World) as WorldService;
    if (this.phase === 'playing' && world.seed === seed) return;
    if (this.phase !== 'menu') {
      this.toast('Join rejected: return to the title menu before joining a shared world.', 'warning');
      this.leave();
      return;
    }
    const saves = this.ctx.services.get(Tokens.Save);
    if (this.previousSaveSlot === null) this.previousSaveSlot = saves.activeSlot;
    const safePeer = hostId.replace(/[^a-z0-9-]/gi, '').slice(0, 12) || 'host';
    this.duoSaveSlot = `duo-${seed.toString(16)}-${safePeer}`;
    saves.setActiveSlot(this.duoSaveSlot);
    this.beginWorld(seed);
    this.toast(`Joined the host's shared world · seed ${seed}. Your offline save remains untouched.`, 'success');
  }

  private restorePreviousSaveSlot(): void {
    if (this.previousSaveSlot === null) return;
    this.ctx.services.get(Tokens.Save).setActiveSlot(this.previousSaveSlot);
    this.previousSaveSlot = null;
    this.duoSaveSlot = null;
  }

  // ---------- Network callbacks ----------
  private onNetStatus(status: DuoConnectionState, detail: string): void {
    const prev = this.statusValue;
    this.statusValue = status;
    this.detailValue = detail;
    this.ctx.events.emit('coop:status', { status, detail });
    if (status === 'connected' && prev === 'reconnecting') {
      this.toast('Connection restored.', 'success');
      if (this.net.role === 'guest') this.net.sendToHost({ v: 1, t: 'sync-request' });
    }
    if (status === 'reconnecting' && prev === 'connected') this.toast('Connection interrupted · trying to recover. Gameplay continues locally.', 'warning');
    if ((status === 'disconnected' || status === 'failed') && this.phase === 'playing') {
      this.toast('Session ended. You can keep playing offline; your progress still saves.', 'warning');
    }
    this.syncProxies();
    this.changed();
  }

  private remoteFor(peer: { id: string; name: string; color: number; look?: LookWire | undefined }): Remote {
    let r = this.remotes.get(peer.id);
    if (!r) {
      r = { id: peer.id, name: peer.name, color: peer.color, look: peer.look ?? null, avatar: null, snapshot: null, snapshotAt: 0, lastSeq: -1, mic: 'off', speaking: false, channel: 'party', actionWindow: [], chatWindow: [], markerWindow: [] };
      this.remotes.set(peer.id, r);
    } else {
      r.name = peer.name; r.color = peer.color;
      // A peer that never announced a look keeps whatever it had; an announced look replaces it and reaches a live avatar.
      if (peer.look && lookKey(peer.look) !== lookKey(r.look)) { r.look = peer.look; r.avatar?.setLook(r.look, r.name, r.color); }
    }
    return r;
  }

  private onPeerReady(peer: NetPeer): void {
    const remote = this.remoteFor(peer);
    remote.lastSeq = -1;
    this.ctx.events.emit('coop:peerJoined', { id: peer.id, name: peer.name });
    this.comms()?.post({ kind: 'system', title: 'Player joined', text: `${peer.name} joined the session.`, priority: 'normal' }, { broadcast: false });
    if (this.net.role === 'host') {
      if (this.missionBoard.list().length === 0) this.missionBoard.fill();
      if (this.phase === 'playing') this.net.sendTo(peer.id, { v: 1, t: 'world-start', seed: (this.ctx.services.get(Tokens.World) as WorldService).seed });
      this.sharedDirty = this.phase === 'playing';
      this.missionRevSent = -1;
      this.net.sendTo(peer.id, { v: 1, t: 'markers-sync', markers: this.markerStore.list() });
      this.sendEquipmentTo(peer.id);
      this.rosterKey = '';
      this.syncProxies();
      if (peer.voiceCapable) this.voice.connectPeer(peer.id);
      this.net.broadcast({ v: 1, t: 'comm', msg: this.systemMessage(`${peer.name} joined the session.`) }, peer.id);
      this.announceVoice();
    } else if (peer.role === 'host') {
      this.voice.connectPeer(peer.id);
      this.announceVoice();
    }
    this.changed();
  }

  private systemMessage(text: string): CommsMessage {
    return { id: `sys-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`, kind: 'system', title: 'Session', text, ts: Date.now(), priority: 'normal' };
  }

  private onPeerGone(peer: NetPeer, reason: string): void {
    const r = this.remotes.get(peer.id);
    if (r) { this.disposeAvatar(r); }
    this.voice.disconnectPeer(peer.id);
    this.ctx.events.emit('coop:peerLeft', { id: peer.id, name: peer.name, reason });
    this.comms()?.post({ kind: 'system', title: 'Player left', text: `${peer.name} left the session.`, priority: 'normal' }, { broadcast: false });
    if (this.net.role === 'host') {
      // Clothing a guest was wearing goes back to the shared pack (anything that does not fit stays held in trust).
      this.ctx.services.get(GameplayApiToken).peerEquipment.release(peer.id);
      this.markSharedStateDirty();
      this.remotes.delete(peer.id);
      this.net.broadcast({ v: 1, t: 'comm', msg: this.systemMessage(`${peer.name} left the session.`) }, peer.id);
      this.rosterKey = '';
    } else if (peer.role === 'host') {
      // The host is gone: stay in the world with the last synced state (offline fallback).
      this.toast(`Lost the host (${reason}). You can keep playing offline with the last shared state.`, 'warning');
      if (this.net.mode === 'manual') { this.net.leave(false); this.teardownSession(); }
    }
    this.changed();
  }

  private onPacket(peer: NetPeer, packet: DuoPacket): void {
    const host = this.net.role === 'host';
    switch (packet.t) {
      case 'world-start':
        if (!host && peer.role === 'host') this.acceptSharedJourney(packet.seed, peer.id);
        break;
      case 'snapshot': {
        const r = this.remoteFor(peer);
        if (packet.seq <= r.lastSeq) return;
        r.lastSeq = packet.seq;
        r.snapshot = packet;
        r.snapshotAt = performance.now();
        this.showAvatar(r)?.setSnapshot(packet);
        if (host) {
          const { seq, x, y, z, yaw, speed, grounded, sprinting, crouched, ex, ex2 } = packet;
          this.net.broadcast({ v: 1, t: 'psnap', pid: peer.id, seq, x, y, z, yaw, speed, grounded, sprinting, crouched, ...(ex ? { ex } : {}), ...(ex2 ? { ex2 } : {}) }, peer.id);
        }
        break;
      }
      case 'psnap': {
        if (host || packet.pid === this.net.localId) return;
        const known = this.roster.find((e) => e.id === packet.pid);
        const r = this.remoteFor({ id: packet.pid, name: known?.name ?? 'Wayfarer', color: known?.color ?? 0x46534d, look: known?.look });
        if (packet.seq <= r.lastSeq) return;
        r.lastSeq = packet.seq;
        const snap: RemoteSnapshot = { x: packet.x, y: packet.y, z: packet.z, yaw: packet.yaw, speed: packet.speed, grounded: packet.grounded, sprinting: packet.sprinting, crouched: packet.crouched, ...(packet.ex ? { ex: packet.ex } : {}), ...(packet.ex2 ? { ex2: packet.ex2 } : {}) };
        r.snapshot = snap;
        r.snapshotAt = performance.now();
        this.showAvatar(r)?.setSnapshot(snap);
        break;
      }
      case 'action-request': if (host) this.handleActionRequest(peer, packet); break;
      case 'action-result':
        if (!host) {
          this.settlePendingAction(packet.requestId, packet.ok);
          this.toast(packet.ok ? `Host completed action: ${packet.detail}` : `Host rejected action: ${packet.detail}`, packet.ok ? 'success' : 'warning');
        }
        break;
      case 'shared-state-chunk': if (!host) this.receiveSharedChunk(packet); break;
      case 'consumed':
        if (!host && peer.role === 'host') this.ctx.services.get(GameplayApiToken).applyConsumedEffect(packet.itemId);
        break;
      case 'equipment':
        // Only the host may tell a guest what it is wearing.
        if (!host && peer.role === 'host') this.ctx.services.get(GameplayApiToken).equipment.restore({ worn: packet.worn });
        break;
      case 'roster': if (!host && peer.role === 'host') this.applyRoster(packet.players); break;
      case 'chat': this.onChatPacket(peer, packet); break;
      case 'comm': if (!host && peer.role === 'host') this.comms()?.receive(packet.msg); break;
      case 'dialogue-view': if (!host && peer.role === 'host') this.ctx.services.tryGet(NarrativeToken)?.showRemoteView(packet.view); break;
      case 'marker': this.onMarkerPacket(peer, packet); break;
      case 'markers-sync': if (!host && peer.role === 'host') this.markerStore.replaceAll(packet.markers); break;
      case 'missions': if (!host && peer.role === 'host') { this.remoteMissions = packet.missions; this.changed(); } break;
      case 'discover': if (host) this.onRegionDiscovered(peer.id, peer.name, packet.region); break;
      case 'vsig': this.onVoiceSignal(peer, packet); break;
      case 'vstate': this.onVoiceState(peer, packet); break;
      case 'sync-request':
        if (host) { this.sharedDirty = true; this.missionRevSent = -1; this.rosterKey = ''; this.net.sendTo(peer.id, { v: 1, t: 'markers-sync', markers: this.markerStore.list() }); this.announceVoice(); }
        break;
      case 'kick':
        if (!host && peer.role === 'host') { this.toast(packet.reason, 'warning'); this.leave(); }
        break;
      default: break;
    }
  }

  // ---------- Roster ----------
  private selfRow(): RosterEntry {
    const look = this.localLook();
    return { id: this.net.localId, name: this.profileName, color: this.localOutfitColor(), role: this.net.role ?? 'host', rtt: null, mic: this.voice.mic, speaking: this.voice.localSpeaking && this.voice.transmitting, link: 'local', ...(look ? { look } : {}) };
  }

  private buildRoster(): RosterEntry[] {
    const rows: RosterEntry[] = [this.selfRow()];
    for (const p of this.net.ready()) {
      const r = this.remotes.get(p.id);
      rows.push({ id: p.id, name: p.name, color: p.color, role: p.role, rtt: p.rttMs, mic: r?.mic ?? 'off', speaking: r?.speaking ?? false, link: p.transport === 'none' ? 'none' : p.transport, ...(p.look ? { look: p.look } : {}) });
    }
    return rows.slice(0, 8);
  }

  private applyRoster(players: RosterEntry[]): void {
    this.roster = players;
    const ids = new Set(players.map((p) => p.id));
    for (const e of players) {
      if (e.id === this.net.localId) continue;
      const r = this.remoteFor(e);
      r.mic = e.mic; r.speaking = e.speaking;
      if (this.net.role === 'guest' && this.net.hostPeer()?.state === 'ready') this.voice.connectPeer(e.id);
    }
    for (const [id, r] of [...this.remotes]) {
      if (!ids.has(id)) { this.disposeAvatar(r); this.remotes.delete(id); this.voice.disconnectPeer(id); }
    }
    this.changed();
  }

  players(): PlayerRow[] {
    const rows = this.net.role === 'host' ? this.buildRoster() : (this.roster.length ? this.roster : this.guestFallbackRoster());
    return rows.map((e) => {
      const self = e.id === this.net.localId;
      const peer = self ? undefined : this.net.byId(e.id);
      const vs = self ? undefined : this.voice.peerState(e.id);
      return {
        id: e.id, name: self ? this.profileName : e.name, color: e.color, role: e.role, self, rtt: self ? null : peer?.rttMs ?? e.rtt,
        link: self ? 'local' : peer ? (peer.transport === 'none' ? 'none' : peer.transport) : e.link,
        mic: self ? this.voice.mic : this.remotes.get(e.id)?.mic ?? e.mic, speaking: self ? this.voice.localSpeaking && this.voice.transmitting : vs?.speaking ?? e.speaking,
        state: self ? 'you' : peer ? peer.state : 'via host', voiceLink: self ? (this.voice.mic === 'off' ? 'off' : 'on') : vs?.link ?? 'none',
      };
    });
  }

  private guestFallbackRoster(): RosterEntry[] {
    const rows: RosterEntry[] = [this.selfRow()];
    const h = this.net.hostPeer();
    if (h?.helloed) rows.push({ id: h.id, name: h.name, color: h.color, role: 'host', rtt: h.rttMs, mic: 'off', speaking: false, link: h.transport === 'none' ? 'none' : h.transport, ...(h.look ? { look: h.look } : {}) });
    return rows;
  }

  nameOf(id: string): string {
    if (id === this.net.localId) return this.profileName;
    return this.roster.find((e) => e.id === id)?.name ?? this.remotes.get(id)?.name ?? this.net.byId(id)?.name ?? 'A player';
  }

  // ---------- Chat ----------
  sendChat(raw: string): boolean {
    const text = cleanText(raw, MAX_CHAT_TEXT);
    if (!text) return false;
    if (!this.sessionActive) { this.toast('Chat is available inside a co-op session.', 'info'); return false; }
    if (this.net.role === 'host') { this.deliverChat(this.net.localId, this.profileName, text); return true; }
    return this.net.sendToHost({ v: 1, t: 'chat', text });
  }

  private deliverChat(fromId: string, name: string, text: string): void {
    const ts = Date.now();
    this.net.broadcast({ v: 1, t: 'chat', text, from: fromId, name, ts });
    this.addChat(fromId, name, text, ts);
  }

  private addChat(from: string, name: string, text: string, ts: number): void {
    this.chatLog.push({ id: ++this.chatCounter, from, name, text, ts, self: from === this.net.localId });
    if (this.chatLog.length > MAX_CHAT_LINES) this.chatLog.shift();
    this.ctx.events.emit('coop:chat', { id: from, name, text });
    this.changed();
  }

  private onChatPacket(peer: NetPeer, packet: Extract<DuoPacket, { t: 'chat' }>): void {
    if (this.net.role === 'host') {
      const r = this.remoteFor(peer);
      const now = Date.now();
      while (r.chatWindow.length && now - (r.chatWindow[0] ?? now) > 5000) r.chatWindow.shift();
      if (r.chatWindow.length >= 6) return;
      r.chatWindow.push(now);
      const text = cleanText(packet.text, MAX_CHAT_TEXT);
      if (text) this.deliverChat(peer.id, peer.name, text);
    } else if (peer.role === 'host' && packet.from && packet.name) {
      this.addChat(packet.from, cleanText(packet.name, 18) || 'Wayfarer', cleanText(packet.text, MAX_CHAT_TEXT), packet.ts ?? Date.now());
    }
  }

  // ---------- Markers (shared pings) ----------
  markers(): MarkerWire[] { return this.markerStore.list(); }
  setMarkerKind(kind: MarkerKind): void { if (isMarkerKind(kind)) { this.markerKindValue = kind; this.changed(); } }

  placePing(): void {
    if (!this.sessionActive) { this.toast('Pings are shared with your party. Start or join a co-op session first.', 'info'); return; }
    if (this.phase !== 'playing') return;
    const player = this.ctx.services.get(Tokens.Player);
    const world = this.ctx.services.get(Tokens.World);
    const yaw = player.lookYaw;
    const fx = -Math.sin(yaw);
    const fz = -Math.cos(yaw);
    let x = player.position.x + fx * 14;
    let z = player.position.z + fz * 14;
    let kind = this.markerKindValue;
    let label = MARKER_LABEL[kind];
    // Prefer a real resource node in front of the player: that makes a ping a shared resource discovery.
    const gameplay = this.ctx.services.tryGet(GameplayApiToken);
    if (gameplay) {
      let best: { d: number; x: number; z: number; name: string } | null = null;
      for (const n of gameplay.resources.getNodesNear({ x: player.position.x, y: player.position.y, z: player.position.z }, 50)) {
        const dx = n.position.x - player.position.x; const dz = n.position.z - player.position.z;
        const d = Math.hypot(dx, dz);
        if (d < 2 || d > 50) continue;
        if ((dx * fx + dz * fz) / d < 0.9) continue;
        if (!best || d < best.d) best = { d, x: n.position.x, z: n.position.z, name: gameplay.resources.getDef(n.defId).name };
      }
      if (best) { x = best.x; z = best.z; label = best.name; if (kind === 'point') kind = 'resource'; }
    }
    const marker: MarkerWire = {
      id: `${this.net.localId.slice(0, 8)}-${(++this.markerCounter).toString(36)}`, kind, x, y: world.getHeightAt(x, z), z,
      label: label.slice(0, 40), owner: this.net.localId, ownerName: this.profileName,
    };
    this.applyMarkerAdd(marker);
  }

  /** Host: store and broadcast. Guest: ask the host (it echoes to everyone). */
  private applyMarkerAdd(marker: MarkerWire): void {
    if (this.net.role === 'host') {
      this.markerStore.add(marker);
      this.net.broadcast({ v: 1, t: 'marker', op: 'add', marker });
      this.ctx.events.emit('coop:marker', { kind: marker.kind, owner: marker.owner });
    } else {
      this.net.sendToHost({ v: 1, t: 'marker', op: 'add', marker });
    }
  }

  removeMarker(id: string): void {
    if (this.net.role === 'host') {
      if (this.markerStore.remove(id)) this.net.broadcast({ v: 1, t: 'marker', op: 'remove', id });
    } else this.net.sendToHost({ v: 1, t: 'marker', op: 'remove', id });
  }

  private onMarkerPacket(peer: NetPeer, packet: Extract<DuoPacket, { t: 'marker' }>): void {
    if (this.net.role === 'host') {
      const r = this.remoteFor(peer);
      const now = Date.now();
      while (r.markerWindow.length && now - (r.markerWindow[0] ?? now) > 5000) r.markerWindow.shift();
      if (r.markerWindow.length >= 5) return;
      r.markerWindow.push(now);
      if (packet.op === 'add') {
        const m: MarkerWire = { ...packet.marker, owner: peer.id, ownerName: peer.name, label: cleanText(packet.marker.label, 40), id: `${peer.id.slice(0, 8)}-${cleanText(packet.marker.id, 24)}` };
        this.markerStore.add(m);
        this.net.broadcast({ v: 1, t: 'marker', op: 'add', marker: m });
        this.ctx.events.emit('coop:marker', { kind: m.kind, owner: m.owner });
      } else {
        const existing = this.markerStore.get(packet.id);
        if (existing && existing.owner === peer.id && this.markerStore.remove(packet.id)) this.net.broadcast({ v: 1, t: 'marker', op: 'remove', id: packet.id });
      }
    } else if (peer.role === 'host') {
      if (packet.op === 'add') { this.markerStore.add(packet.marker); this.ctx.events.emit('coop:marker', { kind: packet.marker.kind, owner: packet.marker.owner }); }
      else this.markerStore.remove(packet.id);
    }
  }

  // ---------- Missions ----------
  missions(): MissionWire[] { return this.net.role === 'host' ? this.missionBoard.toWire() : this.remoteMissions; }

  // ---------- Voice plumbing ----------
  private sendVoiceSignal(to: string, signal: VoiceSignal): void {
    const packet: DuoPacket = { v: 1, t: 'vsig', to, link: signal.link, kind: signal.kind, data: signal.data };
    if (this.net.role === 'host') this.net.sendTo(to, { ...packet, from: this.net.localId });
    else this.net.sendToHost(packet);
  }

  private onVoiceSignal(peer: NetPeer, packet: Extract<DuoPacket, { t: 'vsig' }>): void {
    const signal: VoiceSignal = { link: packet.link, kind: packet.kind, data: packet.data };
    if (this.net.role === 'host') {
      if (!packet.to || packet.to === this.net.localId) void this.voice.handleSignal(peer.id, signal);
      else this.net.sendTo(packet.to, { ...packet, from: peer.id });
    } else if (peer.role === 'host' && packet.from) void this.voice.handleSignal(packet.from, signal);
  }

  private onLocalVoiceState(mic: VoiceMic, speaking: boolean, channel: VoiceChannel): void {
    if (!this.sessionActive) return;
    if (this.net.role === 'host') this.net.broadcast({ v: 1, t: 'vstate', from: this.net.localId, mic, speaking, channel });
    else this.net.sendToHost({ v: 1, t: 'vstate', mic, speaking, channel });
  }

  private announceVoice(): void { this.voice.announceAgain(); this.onLocalVoiceState(this.voice.mic, false, this.voice.channel); }

  private onVoiceState(peer: NetPeer, packet: Extract<DuoPacket, { t: 'vstate' }>): void {
    const id = this.net.role === 'host' ? peer.id : packet.from;
    if (!id || id === this.net.localId) return;
    const r = this.remotes.get(id) ?? this.remoteFor({ id, name: this.nameOf(id), color: 0x46534d });
    r.mic = packet.mic; r.speaking = packet.speaking; r.channel = packet.channel;
    this.voice.setRemoteState(id, packet.mic, packet.channel, packet.speaking);
    if (this.net.role === 'host') this.net.broadcast({ v: 1, t: 'vstate', from: id, mic: packet.mic, speaking: packet.speaking, channel: packet.channel }, id);
    this.changed();
  }

  // ---------- Avatars ----------
  private showAvatar(r: Remote): RemotePlayerAvatar | null {
    if (this.phase !== 'playing') return null;
    if (!r.avatar) {
      r.avatar = new RemotePlayerAvatar(r.name, r.color);
      if (r.look) r.avatar.setLook(r.look, r.name, r.color);
      this.ctx.render.scene.add(r.avatar.group);
      if (r.snapshot) r.avatar.setSnapshot(r.snapshot);
    }
    return r.avatar;
  }

  private disposeAvatar(r: Remote): void {
    r.avatar?.dispose();
    r.avatar = null;
    r.snapshot = null;
    r.snapshotAt = 0;
    r.lastSeq = -1;
  }

  // ---------- Host-authoritative actions ----------
  private handleActionRequest(peer: NetPeer, packet: Extract<DuoPacket, { t: 'action-request' }>): void {
    const reply = (ok: boolean, detail: string): void => { this.net.sendTo(peer.id, { v: 1, t: 'action-result', requestId: packet.requestId, ok, detail }); };
    const remote = this.remoteFor(peer);
    const now = Date.now();
    while (remote.actionWindow.length && now - (remote.actionWindow[0] ?? now) > 1000) remote.actionWindow.shift();
    if (remote.actionWindow.length >= MAX_REMOTE_ACTIONS_PER_SECOND) { reply(false, 'Action rate limit reached'); return; }
    remote.actionWindow.push(now);
    const world = this.ctx.services.get(Tokens.World) as WorldService;
    const snap = remote.snapshot;
    if (!snap || performance.now() - remote.snapshotAt > 3000) { reply(false, 'No recent player movement snapshot; retry after movement sync'); return; }
    // Never trust a guest-supplied position alone: it must match the latest replicated avatar position, and the
    // real gameplay range checks then run against that replicated position (cooperative integrity, not anti-cheat).
    if (!isActionPositionNearSnapshot(packet.x, packet.z, snap) || Math.abs(snap.x) > world.halfSize || Math.abs(snap.z) > world.halfSize) { reply(false, 'Action position does not match the recent player snapshot'); return; }
    world.loadAround(snap.x, snap.z, 1, 16);
    const gameplay = this.ctx.services.get(GameplayApiToken);
    const at: Vec3 = { x: snap.x, y: snap.y, z: snap.z };
    const action = packet.action;
    const previousActor = this.currentActor;
    this.currentActor = peer.id;
    try {
      const outcome = this.runAction(packet.targetId, action, at, gameplay, snap.yaw);
      reply(outcome.ok, outcome.detail);
      if (outcome.view !== undefined) this.net.sendTo(peer.id, { v: 1, t: 'dialogue-view', requestId: packet.requestId, view: outcome.view });
      if (outcome.ok) this.markSharedStateDirty();
    } catch (error) {
      reply(false, errorMessage(error));
    } finally {
      this.currentActor = previousActor;
    }
  }

  private runAction(targetId: string, action: SharedAction, at: Vec3, gameplay: GameplayApi, yaw: number): { ok: boolean; detail: string; view?: DialogueViewWire | null } {
    const actor = this.ctx.services.tryGet(GameplayActorToken);
    const as = <T,>(fn: () => T): T => (actor ? actor.run(at, fn) : fn());
    if (isInventoryAction(action)) {
      const peerId = this.currentActor;
      if (!peerId) return { ok: false, detail: 'unknown requester' };
      const out = runInventoryAction(gameplay, peerId, targetId, action, as);
      if (out.equipmentChanged) this.sendEquipmentTo(peerId);
      if (out.consumedItemId) this.net.sendTo(peerId, { v: 1, t: 'consumed', itemId: out.consumedItemId });
      return { ok: out.ok, detail: out.detail };
    }
    switch (action.type) {
      case 'craft': {
        const r = as(() => gameplay.crafting.enqueue(action.recipeId));
        return r.ok ? { ok: true, detail: `${action.recipeId.replace(/_/g, ' ')} queued` } : { ok: false, detail: String(r.reason).replace(/_/g, ' ') };
      }
      case 'research': {
        const r = as(() => gameplay.science.startResearch(action.techId));
        return r.ok ? { ok: true, detail: `research started: ${action.techId.replace(/_/g, ' ')}` } : { ok: false, detail: String((r as { reason?: string }).reason ?? 'blocked').replace(/_/g, ' ') };
      }
      case 'experiment': {
        const r = as(() => gameplay.science.runExperiment(action.experimentId));
        return r.ok ? { ok: true, detail: `experiment recorded (+${r.knowledge.toFixed(1)} knowledge${r.firstTime ? ', new discovery' : ''})` } : { ok: false, detail: String(r.reason).replace(/_/g, ' ') };
      }
      case 'place': {
        if (Math.hypot(action.px - at.x, action.pz - at.z) > PLACE_REACH) return { ok: false, detail: 'too far from that spot' };
        const r = as(() => gameplay.construction.place(action.blueprintId, action.px, action.pz, action.rot, gameplay.inventory));
        return r.ok ? { ok: true, detail: `${action.blueprintId.replace(/_/g, ' ')} placed` } : { ok: false, detail: String(r.reason).replace(/_/g, ' ') };
      }
      case 'block-place': {
        const build = this.ctx.services.tryGet(FrontierBuildToken);
        if (!build) return { ok: false, detail: 'block building is unavailable' };
        const r = build.placeAs({ x: at.x, y: at.y, z: at.z, yaw }, action.kind as VoxelKind, action.stack);
        return { ok: r.ok, detail: r.ok ? 'block placed' : r.reason ?? 'blocked' };
      }
      case 'block-remove': {
        const build = this.ctx.services.tryGet(FrontierBuildToken);
        if (!build) return { ok: false, detail: 'block building is unavailable' };
        const r = build.removeNearestTo(at);
        return { ok: r.ok, detail: r.ok ? 'block removed' : r.reason ?? 'nothing nearby' };
      }
      case 'progress': {
        const target: object | undefined = action.system === 'science' ? this.ctx.services.tryGet(ScienceProgressToken) : this.ctx.services.tryGet(RevivalToken);
        const fn = target ? (target as unknown as Record<string, unknown>)[action.method] : undefined;
        if (!target || typeof fn !== 'function') return { ok: false, detail: `${action.system} is unavailable on the host` };
        const result = as(() => (fn as (...a: unknown[]) => unknown).apply(target, action.args));
        const rec = typeof result === 'object' && result !== null ? (result as { ok?: unknown; reason?: unknown; text?: unknown }) : null;
        if (result === true || rec?.ok === true) return { ok: true, detail: `${action.method.replace(/([A-Z])/g, ' $1').toLowerCase()} done` };
        return { ok: false, detail: String(rec?.reason ?? rec?.text ?? 'blocked').replace(/_/g, ' ') };
      }
      case 'narrative': {
        const narrative = this.ctx.services.tryGet(NarrativeToken);
        if (!narrative) return { ok: false, detail: 'story systems are unavailable on the host' };
        const r = narrative.system.handleRemote(this.currentActor ?? this.net.localId, { op: action.op, id: action.id, arg: action.arg }, at);
        return r.view !== undefined ? { ok: r.ok, detail: r.detail.slice(0, 150), view: r.view } : { ok: r.ok, detail: r.detail.slice(0, 150) };
      }
      case 'talk': {
        const applied = this.comms()?.applyTalk(action.npcId) ?? false;
        return { ok: true, detail: applied ? 'friendship grew' : 'they remember you' };
      }
      default: {
        const result = gameplay.perform(targetId, action as GameplayAction, at, { bypassVitals: true });
        return result.ok ? { ok: true, detail: result.detail ?? 'completed' } : { ok: false, detail: result.reason };
      }
    }
  }

  /** Sends a guest only their own worn clothing (never broadcast; other players never see it). */
  private sendEquipmentTo(peerId: string): void {
    const gameplay = this.ctx.services.get(GameplayApiToken);
    this.net.sendTo(peerId, { v: 1, t: 'equipment', worn: { ...gameplay.peerEquipment.worn(peerId) } });
  }

  private requestAction(targetId: string, action: SharedAction, actorPosition: Vec3): boolean {
    if (this.net.role !== 'guest' || !this.connected || !targetId || targetId.length > 128) return false;
    const gameplay = this.ctx.services.get(GameplayApiToken);
    if (gameplay.vitals.state.dead) return false;
    const cost = action.type === 'gather' ? 2 : action.type === 'build' ? 3 : 0;
    if (cost > gameplay.vitals.state.stamina) return false;
    const requestId = `${Date.now().toString(36)}-${(++this.sequence).toString(36)}`;
    if (cost > 0 && !gameplay.vitals.spendStamina(cost)) return false;
    const sent = this.net.sendToHost({ v: 1, t: 'action-request', requestId, targetId, action, x: actorPosition.x, y: actorPosition.y, z: actorPosition.z });
    if (!sent) { if (cost > 0) this.refundStamina(cost); return false; }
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

  /** Install/remove the wrappers that make host and guest UIs act on the shared world. */
  private syncProxies(): void {
    const gameplay = this.ctx.services.tryGet(GameplayApiToken);
    if (!gameplay) return;
    const wantGuest = this.net.role === 'guest' && this.connected;
    if (wantGuest && !this.uninstallGuest) {
      const player = this.ctx.services.get(Tokens.Player);
      this.uninstallGuest = installGuestProxies(gameplay, this.ctx.services.tryGet(FrontierBuildToken),
        (targetId, action) => this.requestAction(targetId, action, player.position), () => player.lookYaw,
        { science: this.ctx.services.tryGet(ScienceProgressToken), revival: this.ctx.services.tryGet(RevivalToken) });
    } else if (!wantGuest && this.uninstallGuest) { this.uninstallGuest(); this.uninstallGuest = null; }

    const wantHost = this.net.role === 'host';
    if (wantHost && !this.uninstallHost) {
      // Attribute everything the host's own hands do (gather/build/harvest) to the host for cooperative missions.
      const api = gameplay as unknown as { perform: typeof gameplay.perform };
      const original = api.perform;
      api.perform = ((...args: Parameters<typeof gameplay.perform>) => {
        const previous = this.currentActor;
        if (!previous) this.currentActor = this.net.localId;
        try { return original(...args); } finally { this.currentActor = previous; }
      }) as typeof gameplay.perform;
      // Crafting and research finish later on a timer, so remember who queued them for mission attribution.
      const undo: Array<() => void> = [() => { api.perform = original; }];
      const wrapActor = (target: object, key: string, metric: MissionMetric | null): void => {
        const t = target as Record<string, unknown>;
        const hadOwn = Object.prototype.hasOwnProperty.call(t, key);
        const orig = t[key] as (...a: unknown[]) => { ok: boolean };
        t[key] = (...args: unknown[]) => {
          const previous = this.currentActor;
          if (!previous) this.currentActor = this.net.localId;
          try {
            const result = orig.apply(target, args);
            if (metric && result?.ok) this.lastActor[metric] = this.currentActor ?? this.net.localId;
            return result;
          } finally { this.currentActor = previous; }
        };
        undo.push(() => { if (hadOwn) t[key] = orig; else delete t[key]; });
      };
      wrapActor(gameplay.crafting, 'enqueue', 'craft');
      wrapActor(gameplay.science, 'startResearch', 'research');
      wrapActor(gameplay.science, 'runExperiment', null);
      this.uninstallHost = () => { for (const u of undo.reverse()) u(); };
    } else if (!wantHost && this.uninstallHost) { this.uninstallHost(); this.uninstallHost = null; }
  }

  // ---------- Shared world state ----------
  private sendSharedState(): void {
    if (this.net.role !== 'host' || this.net.ready().length === 0) return;
    const world = this.ctx.services.get(Tokens.World) as WorldService;
    const gameplay = this.ctx.services.get(GameplayApiToken);
    const civilization = this.ctx.services.get(CivilizationWorldToken);
    const stockpile = this.ctx.services.get(SettlementStockpileToken);
    const snapshot: SharedWorldSnapshot = {
      schema: 1, world: world.serialize(), gameplay: gameplay.serializeSharedState(), civilization: civilization.serialize(), stockpile: stockpile.serialize(),
      blocks: this.ctx.services.tryGet(FrontierBuildToken)?.serializeBlocks(),
    };
    const save = this.ctx.services.get(Tokens.Save);
    for (const id of SHARED_SECTION_IDS) {
      const section = save.readSection?.(id);
      if (section) (snapshot.sections ??= {})[id] = section;
    }
    const raw = JSON.stringify(snapshot);
    if (raw.length > MAX_SHARED_STATE_CHARS) {
      this.detailValue = `Connected · shared snapshot too large (${Math.ceil(raw.length / 1024)} KB); world changes are not syncing.`;
      this.changed();
      return;
    }
    const total = Math.max(1, Math.ceil(raw.length / SHARED_CHUNK_CHARS));
    const revision = ++this.sharedRevision;
    const transferId = `${revision}-${Math.random().toString(36).slice(2, 10)}`;
    const targets = this.net.ready().length;
    for (let index = 0; index < total; index++) {
      const data = raw.slice(index * SHARED_CHUNK_CHARS, (index + 1) * SHARED_CHUNK_CHARS);
      const sent = this.net.broadcast({ v: 1, t: 'shared-state-chunk', transferId, revision, index, total, data });
      if (sent < targets) { this.sharedDirty = true; return; }
    }
  }

  private receiveSharedChunk(packet: Extract<DuoPacket, { t: 'shared-state-chunk' }>): void {
    if (this.phase !== 'playing' || packet.revision <= this.lastAppliedRevision) return;
    if (!this.pendingTransfer || this.pendingTransfer.revision !== packet.revision || this.pendingTransfer.total !== packet.total) {
      this.pendingTransfer = { revision: packet.revision, total: packet.total, transferId: packet.transferId, chunks: new Map(), bytes: 0 };
    }
    const transfer = this.pendingTransfer;
    if (transfer.transferId !== packet.transferId) return;
    if (!transfer.chunks.has(packet.index)) { transfer.chunks.set(packet.index, packet.data); transfer.bytes += packet.data.length; }
    if (transfer.bytes > MAX_SHARED_STATE_CHARS) { this.pendingTransfer = null; this.toast('Rejected shared world snapshot: transfer size limit exceeded.', 'warning'); return; }
    if (transfer.chunks.size !== transfer.total) return;
    let raw = '';
    for (let i = 0; i < transfer.total; i++) raw += transfer.chunks.get(i) ?? '';
    this.pendingTransfer = null;
    try {
      const parsed = JSON.parse(raw) as Partial<SharedWorldSnapshot>;
      if (!parsed || parsed.schema !== 1 || parsed.world === undefined || parsed.gameplay === undefined || parsed.civilization === undefined || parsed.stockpile === undefined) throw new Error('Shared state schema mismatch.');
      this.applyingRemote = true;
      const world = this.ctx.services.get(Tokens.World) as WorldService;
      const player = this.ctx.services.get(Tokens.Player);
      world.deserialize(parsed.world as Parameters<WorldService['deserialize']>[0]);
      this.ctx.services.get(GameplayApiToken).restoreSharedState(parsed.gameplay);
      const civilization = this.ctx.services.get(CivilizationWorldToken);
      civilization.deserialize(parsed.civilization as Parameters<typeof civilization.deserialize>[0]);
      this.ctx.services.get(SettlementStockpileToken).deserialize(parsed.stockpile);
      if (parsed.blocks !== undefined) this.ctx.services.tryGet(FrontierBuildToken)?.restoreBlocks(parsed.blocks);
      const save = this.ctx.services.get(Tokens.Save);
      for (const id of SHARED_SECTION_IDS) {
        const section = parsed.sections?.[id];
        if (section && typeof section.version === 'number') save.applySection?.(id, section.data, section.version);
      }
      this.ctx.services.get(WorldStreamingToken).prepare(player.position.x, player.position.z);
      this.lastAppliedRevision = packet.revision;
      void this.ctx.services.get(Tokens.Save).save(this.duoSaveSlot ?? undefined, 'auto');
    } catch (error) {
      this.toast(`Shared state rejected: ${errorMessage(error)}`, 'warning');
    } finally {
      this.applyingRemote = false;
    }
  }

  // ---------- Frame update ----------
  update(frame: FrameInfo): void {
    if (this.linkRoom && this.phase === 'menu' && this.signaling?.isOnline) {
      const code = this.linkRoom;
      this.linkRoom = null; // one attempt: a bad or full code is reported and not retried
      this.joinRoom(code);
    }
    const input = this.ctx.services.get(Tokens.Input);
    const playing = this.phase === 'playing';
    this.net.tick();
    const now = performance.now();

    this.pollLocalLook(now);
    if (this.sessionActive) {
      if (playing && this.connectedPeers() > 0) {
        this.snapshotAccumulator += frame.realDt;
        if (this.snapshotAccumulator >= SNAPSHOT_INTERVAL) { this.snapshotAccumulator %= SNAPSHOT_INTERVAL; this.sendLocalSnapshot(); }
      }
      if (this.net.role === 'host') {
        this.sharedAccumulator += frame.realDt;
        if (this.sharedDirty && playing && this.sharedAccumulator >= SHARED_STATE_INTERVAL && this.net.ready().length > 0) {
          this.sharedAccumulator = 0; this.sharedDirty = false; this.sendSharedState();
        }
        if (this.missionBoard.rev !== this.missionRevSent && now - this.missionSentAt > 300 && this.net.ready().length > 0) {
          this.missionRevSent = this.missionBoard.rev; this.missionSentAt = now;
          this.net.broadcast({ v: 1, t: 'missions', rev: this.missionBoard.rev, missions: this.missionBoard.toWire() });
        }
        const key = this.buildRoster().map((r) => `${r.id}|${r.mic}|${r.speaking}|${r.link}|${Math.round((r.rtt ?? 0) / 25)}|${lookKey(r.look)}`).join(';');
        if ((key !== this.rosterKey && now - this.lastRosterAt > 250) || now - this.lastRosterAt > ROSTER_INTERVAL_MS) {
          this.rosterKey = key; this.lastRosterAt = now;
          if (this.net.ready().length > 0) this.net.broadcast({ v: 1, t: 'roster', hostId: this.net.localId, players: this.buildRoster() });
          this.changed();
        }
      }
      for (const [id, pending] of this.pendingActions) if (now - pending.sentAt > 10_000) this.settlePendingAction(id, false);
    }

    // Voice & key controls (work in or out of a session; the mic is optional).
    this.voice.update(now);
    this.audio?.setDuck(this.voice.localSpeaking || [...this.remotes.values()].some((r) => r.speaking));
    if (playing && this.locks.size === 0) {
      if (this.voice.pushToTalk) {
        if (input.wasPressed('coopTalk')) { void this.ensureMicThen(() => this.voice.pttDown()); this.audio?.cue('pttOn'); }
        if (!input.isDown('coopTalk') && this.voice.transmitting) { this.voice.pttUp(); this.audio?.cue('pttOff'); }
      } else if (input.wasPressed('coopTalk')) {
        this.audio?.unlock();
        if (this.voice.mic === 'off') void this.voice.enableMic().then((ok) => { if (ok) this.audio?.cue('unmute'); });
        else { this.voice.toggleMute(); this.audio?.cue(this.voice.muted ? 'mute' : 'unmute'); }
      }
      if (input.wasPressed('coopPing')) this.placePing();
      if (input.wasPressed('coopChat')) this.ui.openChat();
    }
    if (playing && input.wasPressed('coopPanel') && !this.ui.chatOpen) this.ui.toggle();
    if (input.wasPressed('pause') && this.ui.isOpen && !this.ui.chatOpen && playing) this.ui.close();

    const camera = this.ctx.render.camera;
    this.markerRenderer?.update(camera.position, frame.time);
    for (const r of this.remotes.values()) {
      if (r.avatar) r.avatar.group.visible = playing && r.avatar.placed;
      r.avatar?.update(frame.realDt, camera.position);
    }
    this.ui.update();
  }

  private async ensureMicThen(fn: () => void): Promise<void> {
    this.audio?.unlock();
    if (this.voice.mic === 'off' && !(await this.voice.enableMic())) return;
    fn();
  }

  private connectedPeers(): number { return this.net.ready().length; }

  /** The local player's customised look on the wire, or null when the character system is not running. */
  private localLook(): LookWire | null {
    const appearance = this.ctx.services.tryGet(CharacterApiToken)?.appearance;
    return appearance ? encodeLook(appearance) : null;
  }

  /** Outfit colour announced to peers: the customised one when available, otherwise the lobby selection. */
  private localOutfitColor(): number {
    return this.ctx.services.tryGet(CharacterApiToken)?.appearance.outfitColor ?? readOutfitColor();
  }

  /** A peer re-announced itself (hello): refresh its name, colour and look, on the host also for the other guests. */
  private onPeerUpdate(peer: NetPeer): void {
    const r = this.remotes.get(peer.id);
    if (r && peer.helloed) {
      const changed = lookKey(peer.look) !== lookKey(r.look) || peer.color !== r.color || peer.name !== r.name;
      this.remoteFor(peer);
      if (changed) this.rosterKey = '';
    }
    this.changed();
  }

  /** Sends the local look again when the player customises the character during a session (checked a few times a second). */
  private pollLocalLook(now: number): void {
    if (now - this.lastLookCheck < 400) return;
    this.lastLookCheck = now;
    const key = lookKey(this.localLook());
    if (key === this.announcedLook) return;
    this.announcedLook = key;
    if (this.sessionActive) { this.net.refreshIdentity(); this.rosterKey = ''; }
  }

  private sendLocalSnapshot(): void {
    const player = this.ctx.services.get(Tokens.Player) as PlayerController;
    const s = player.getSnapshot();
    const active = this.ctx.services.tryGet(PlayerAvatarToken)?.activeExpression ?? 'neutral';
    const expression = expressionToLegacyWire(active); // always within the original codes, so older peers never drop the snapshot
    const exact = expressionToWire(active);
    const packet: DuoPacket = {
      v: 1, t: 'snapshot', seq: ++this.sequence, x: s.position.x, y: s.position.y, z: s.position.z, yaw: s.yaw,
      speed: Math.hypot(s.velocity.x, s.velocity.z), grounded: s.grounded, sprinting: s.sprinting, crouched: player.motor.crouched,
      // Only a non-neutral expression is sent (neutral costs zero bytes); receivers fall back to neutral on their own.
      ...(expression ? { ex: expression } : {}),
      // Expressions added after the first release also carry their exact code for peers that understand it.
      ...(exact > LEGACY_MAX_EXPRESSION_CODE ? { ex2: exact } : {}),
    };
    if (this.net.role === 'host') this.net.broadcast(packet); else this.net.sendToHost(packet);
  }

  // ---------- Friends ----------
  inviteFriend(profileId: string): void {
    if (!this.signaling?.invite(profileId)) this.toast('Could not send the invitation.', 'warning');
    else this.toast('Invitation sent.', 'success');
  }

  // ---------- UI focus ----------
  lockUi(owner: string): void {
    if (this.phase !== 'playing') return;
    if (this.locks.size === 0) {
      this.ctx.services.get(Tokens.Player).lockControls('coop');
      this.ctx.services.get(Tokens.Input).setGameplayEnabled(false);
      if (document.pointerLockElement) document.exitPointerLock();
    }
    this.locks.add(owner);
  }
  unlockUi(owner: string): void {
    if (!this.locks.delete(owner)) return;
    if (this.locks.size === 0) {
      this.ctx.services.get(Tokens.Player).unlockControls('coop');
      this.ctx.services.get(Tokens.Input).setGameplayEnabled(true);
    }
  }

  /** Recently replicated teammates (id, name, x, z) for map team markers. Stale snapshots (>4 s) are dropped. */
  private remotePeers(): Array<{ id: string; name: string; x: number; z: number }> {
    const now = performance.now();
    const out: Array<{ id: string; name: string; x: number; z: number }> = [];
    for (const r of this.remotes.values()) {
      if (r.snapshot && now - r.snapshotAt <= 4_000) out.push({ id: r.id, name: r.name || 'Partner', x: r.snapshot.x, z: r.snapshot.z });
    }
    return out;
  }

  dispose(): void {
    this.leave();
    this.voice.dispose();
    this.signaling?.disconnect();
    this.net.dispose();
    this.uninstallGuest?.(); this.uninstallHost?.();
    this.markerRenderer?.destroy();
    for (const off of this.offs) off();
    this.offs.length = 0;
    this.ctx.services.unregister(MultiplayerToken);
  }
}

function normalizeName(value: string): string { return value.trim().replace(/\s+/g, ' ').slice(0, 18) || 'Wayfarer'; }
function safeLocalStorage(key: string): string { try { return localStorage.getItem(key) ?? ''; } catch { return ''; } }
function readOutfitColor(): number {
  const saved = safeLocalStorage('emberwake.profile.outfit');
  return saved === '0x765044' || saved === '0x46576f' ? Number(saved) : 0x46534d;
}
function errorMessage(error: unknown): string { return error instanceof Error ? error.message : String(error); }

