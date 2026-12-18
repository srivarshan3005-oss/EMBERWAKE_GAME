import * as THREE from 'three';
import { createToken } from '@/core/ServiceRegistry';
import { Rng, hash2 } from '@/core/Rng';
import { GameplayApiToken } from '@/gameplay/FoundationGameplayModule';
import { Tokens } from '@/shared/tokens';
import { MultiplayerToken } from '@/multiplayer/MultiplayerContract';
import type { FrameInfo, GameContext, GameModule } from '@/shared/contracts/module';
import type { Saveable } from '@/shared/contracts/save';
import type { IWorldService } from '@/shared/contracts/world';
import type { TerrainSampler } from '@/world/TerrainSampler';
import type { StructureLayer } from '@/world/StructureLayer';
import { ContenderSim, type Contender } from './contenders';
import { getBattleWorld } from './layout';
import { rollLoot, LOOT_TIER_NAME } from './loot';
import { SettlementRenderer, type SiteView } from './SettlementRenderer';
import type { BattleLayout, BuildingSpec, LootPoint, Site } from './types';
import { SafeZone, ZONE_PHASES, type ZonePhase } from './zone';

export interface Airdrop {
  readonly id: string;
  readonly x: number;
  readonly z: number;
  y: number;
  altitude: number;
  landed: boolean;
  opened: boolean;
}

export interface TeamMarker {
  readonly id: string;
  readonly name: string;
  readonly x: number;
  readonly z: number;
}

export type MatchPhase = 'idle' | 'flight' | 'skydive' | 'glide' | 'ground' | 'ended';
export type MatchResult = 'victory' | 'defeated' | 'left';

export interface Objective {
  readonly text: string;
  readonly done: boolean;
}

export interface BattleWorldService {
  readonly layout: BattleLayout;
  readonly sites: readonly Site[];
  siteAt(x: number, z: number, margin?: number): Site | null;
  nearestSite(x: number, z: number): Site | null;
  /** Hidden sites are revealed once the player has found them. */
  isRevealed(site: Site): boolean;
  readonly discovered: ReadonlySet<string>;
  readonly waypoint: Readonly<{ x: number; z: number }> | null;
  setWaypoint(x: number, z: number): void;
  clearWaypoint(): void;
  /** Register a source of teammate markers (co-op peers, squads). Returns an unsubscribe function. */
  registerTeamSource(source: () => readonly TeamMarker[]): () => void;
  teamMarkers(): TeamMarker[];
  readonly matchPhase: MatchPhase;
  readonly matchActive: boolean;
  readonly zone: SafeZone | null;
  readonly airdrops: readonly Airdrop[];
  readonly contenders: readonly Contender[];
  readonly kills: number;
  readonly objectives: readonly Objective[];
  /** Plane drop (default) or a ground start at a random settlement. */
  startMatch(mode?: 'plane' | 'ground'): boolean;
  leaveMatch(): void;
  openMatchPanel(): void;
  /** Ground height used for map and drop logic (includes structures). */
  readonly spawnPoints: BattleLayout['spawnPoints'];
}

export const BattleWorldToken = createToken<BattleWorldService>('BattleWorldService');

declare module '@/shared/events' {
  interface GameEvents {
    'battle:poiEntered': { siteId: string; name: string; discovered: boolean };
    'battle:matchStarted': { mode: 'plane' | 'ground' };
    'battle:phaseChanged': { phase: MatchPhase };
    'battle:zoneChanged': { phase: number; status: string };
    'battle:airdropLanded': { id: string; x: number; z: number };
    'battle:matchEnded': { result: MatchResult; placement: number; kills: number };
  }
}

interface WorldInternals {
  layout?: BattleLayout;
  terrain?: TerrainSampler;
}

interface SiteState {
  mode: 'none' | 'proxy' | 'full';
  group: THREE.Group | null;
  view: SiteView | null;
}

const FULL_IN = 210;
const FULL_OUT = 250;
const CELL = 32;
const cellKey = (ix: number, iz: number): number => (ix + 256) * 1024 + (iz + 256);
const TIER_COLOR = [0xffffff, 0xcfe8cf, 0x6fb4ff, 0xffd166];
const KIND_LABEL: Record<string, string> = { floor: 'pile', shelf: 'shelf', crate: 'supply crate', locker: 'locker', roof: 'rooftop cache', hidden: 'hidden cache' };

function fnv(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}

/** Owns settlements, roads/bridges streaming, loot, discovery, the safe zone, airdrops and the match loop. */
export class BattleWorldModule implements GameModule, BattleWorldService {
  readonly id = 'battleworld';
  readonly dependsOn = ['world', 'player', 'save', 'game', 'input', 'interaction', 'ui', 'gameplay'] as const;

  private ctx!: GameContext;
  private world!: IWorldService;
  private renderer!: SettlementRenderer;
  private readonly root = new THREE.Group();
  private layoutRef!: BattleLayout;
  private layer: StructureLayer | null = null;
  private states = new Map<string, SiteState>();
  private bridgeGroups = new Map<string, THREE.Group>();
  private jobs: Array<{ id: string; mode: 'none' | 'proxy' | 'full' }> = [];
  private streamTimer = 0;
  private slowTimer = 0;
  private lootGrid = new Map<number, LootPoint[]>();
  private readonly lootUi = new Map<string, { id: string; position: { x: number; y: number; z: number }; radius: number; prompt: string; priority: number; isEnabled(): boolean; onInteract(): void }>();
  private looted = new Map<string, number>();
  private matchLooted = new Set<string>();
  discovered = new Set<string>();
  waypoint: { x: number; z: number } | null = null;
  private teamSources: Array<() => readonly TeamMarker[]> = [];
  private readonly offs: Array<() => void> = [];
  private markers!: THREE.InstancedMesh;
  private markerGeo!: THREE.BufferGeometry;
  private markerMat!: THREE.MeshBasicMaterial;
  private currentSiteId: string | null = null;
  private insideBuilding: { siteId: string; building: BuildingSpec } | null = null;
  private autoFirstPerson = false;

  // ---- match state
  matchPhase: MatchPhase = 'idle';
  zone: SafeZone | null = null;
  airdrops: Airdrop[] = [];
  contenders: Contender[] = [];
  kills = 0;
  objectives: Objective[] = [];
  private sim: ContenderSim | null = null;
  private matchTime = 0;
  private matchSeed = 1;
  private lootedInMatch = 0;
  private dropsOpened = 0;
  private dropsScheduled = 0;
  private lastZonePhase = -1;
  private lastZoneStatus = '';
  private stormTick = 0;
  private plane = { x: 0, z: 0, dx: 0, dz: 0, t: 0 };
  private fall = { x: 0, z: 0, y: 0, vx: 0, vz: 0 };
  private visuals: { group: THREE.Group; zoneWall: THREE.Mesh; nextWall: THREE.Mesh; plane: THREE.Group; canopy: THREE.Mesh; rivals: THREE.InstancedMesh; drops: THREE.Group } | null = null;
  private hud!: HTMLDivElement;
  private storm!: HTMLDivElement;
  private panel!: HTMLDivElement;
  private panelOpen = false;
  private endInfo: { result: MatchResult; placement: number } | null = null;

  get layout(): BattleLayout {
    return this.layoutRef;
  }
  get sites(): readonly Site[] {
    return this.layoutRef.sites;
  }
  get spawnPoints(): BattleLayout['spawnPoints'] {
    return this.layoutRef.spawnPoints;
  }
  get matchActive(): boolean {
    return this.matchPhase !== 'idle' && this.matchPhase !== 'ended';
  }

  // ------------------------------------------------------------------ lifecycle

  init(ctx: GameContext): void {
    this.ctx = ctx;
    this.world = ctx.services.get(Tokens.World);
    this.refreshLayout();
    this.renderer = new SettlementRenderer(ctx.config.shadows);
    this.root.name = 'battleworld-settlements';
    ctx.render.scene.add(this.root);
    ctx.services.register(BattleWorldToken, this);

    this.markerGeo = new THREE.OctahedronGeometry(0.28, 0);
    this.markerMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
    this.markers = new THREE.InstancedMesh(this.markerGeo, this.markerMat, 96);
    this.markers.count = 0;
    this.markers.frustumCulled = false;
    this.markers.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(96 * 3), 3);
    ctx.render.scene.add(this.markers);

    const saveable: Saveable = {
      saveId: 'battleworld',
      saveVersion: 1,
      serialize: () => ({ looted: Object.fromEntries(this.looted), discovered: [...this.discovered], waypoint: this.waypoint }),
      deserialize: (data) => {
        const d = (data ?? {}) as { looted?: Record<string, number>; discovered?: string[]; waypoint?: { x: number; z: number } | null };
        this.looted = new Map(Object.entries(d.looted ?? {}).filter(([, v]) => typeof v === 'number'));
        this.discovered = new Set(Array.isArray(d.discovered) ? d.discovered.filter((s) => typeof s === 'string') : []);
        this.waypoint = d.waypoint && Number.isFinite(d.waypoint.x) && Number.isFinite(d.waypoint.z) ? { x: d.waypoint.x, z: d.waypoint.z } : null;
      },
      reset: () => {
        this.looted.clear();
        this.discovered.clear();
        this.waypoint = null;
      },
    };
    ctx.services.get(Tokens.Save).register(saveable);

    ctx.services.get(Tokens.Interaction).registerProvider({
      id: 'battleworld-loot',
      collect: (origin, radius, out) => {
        const list = this.lootNear(origin.x, origin.z, radius + 1);
        for (const p of list) if (this.lootAvailable(p)) out.push(this.lootInteractable(p));
        for (const d of this.airdrops) {
          if (!d.landed || d.opened) continue;
          if (Math.hypot(d.x - origin.x, d.z - origin.z) > radius + 2) continue;
          out.push({ id: `drop:${d.id}`, position: { x: d.x, y: d.y, z: d.z }, radius: 3.4, priority: 4, prompt: 'Open supply drop', onInteract: () => this.openDrop(d) });
        }
      },
    });

    this.buildHud();
    this.offs.push(
      ctx.events.on('game:started', () => {
        this.refreshLayout();
        if (this.matchActive) this.endMatch('left', true);
      }),
    );
    ctx.services.get(Tokens.Input).bind('matchPanel', ['KeyY']);
    // Co-op partner appears as a team marker on both maps.
    this.registerTeamSource(() => {
      const mp = this.ctx.services.tryGet(MultiplayerToken);
      const peers = mp?.remotePeers?.();
      if (peers) return peers.map((p) => ({ id: `coop-${p.id}`, name: p.name, x: p.x, z: p.z }));
      const peer = mp?.remotePeer?.();
      return peer ? [{ id: 'duo-peer', name: peer.name, x: peer.x, z: peer.z }] : [];
    });
  }

  dispose(): void {
    for (const off of this.offs) off();
    this.clearStreaming();
    this.disposeMatchVisuals();
    this.markers.removeFromParent();
    this.markers.dispose();
    this.markerGeo.dispose();
    this.markerMat.dispose();
    this.renderer.dispose();
    this.root.removeFromParent();
    this.hud.remove();
    this.storm.remove();
    this.panel.remove();
    this.ctx.services.unregister(BattleWorldToken);
  }

  private refreshLayout(): void {
    const w = this.world as unknown as WorldInternals;
    const layout = w.layout ?? getBattleWorld(this.world.seed).layout;
    if (layout === this.layoutRef) return;
    this.layoutRef = layout;
    this.layer = w.terrain?.structureLayer ?? getBattleWorld(this.world.seed).layer;
    this.lootGrid.clear();
    for (const s of layout.sites) {
      for (const p of s.loot) {
        const k = cellKey(Math.floor(p.x / CELL), Math.floor(p.z / CELL));
        const l = this.lootGrid.get(k);
        if (l) l.push(p);
        else this.lootGrid.set(k, [p]);
      }
    }
    this.lootUi.clear();
    if (this.states.size) this.clearStreaming();
  }

  private clearStreaming(): void {
    for (const st of this.states.values()) this.dropState(st);
    this.states.clear();
    for (const g of this.bridgeGroups.values()) this.renderer.disposeView(g);
    this.bridgeGroups.clear();
    this.jobs = [];
    this.insideBuilding = null;
  }

  private dropState(st: SiteState): void {
    if (st.group) this.renderer.disposeView(st.group);
    st.group = null;
    st.view = null;
    st.mode = 'none';
  }

  // ------------------------------------------------------------------ queries

  siteAt(x: number, z: number, margin = 0): Site | null {
    for (const s of this.layoutRef.sites) if (Math.hypot(s.x - x, s.z - z) <= s.radius + margin) return s;
    return null;
  }
  nearestSite(x: number, z: number): Site | null {
    let best: Site | null = null;
    let bd = Infinity;
    for (const s of this.layoutRef.sites) {
      const d = Math.hypot(s.x - x, s.z - z);
      if (d < bd) {
        bd = d;
        best = s;
      }
    }
    return best;
  }
  isRevealed(site: Site): boolean {
    return !site.hidden || this.discovered.has(site.id);
  }
  setWaypoint(x: number, z: number): void {
    this.waypoint = { x, z };
  }
  clearWaypoint(): void {
    this.waypoint = null;
  }
  registerTeamSource(source: () => readonly TeamMarker[]): () => void {
    this.teamSources.push(source);
    return () => {
      this.teamSources = this.teamSources.filter((s) => s !== source);
    };
  }
  teamMarkers(): TeamMarker[] {
    const out: TeamMarker[] = [];
    for (const s of this.teamSources) out.push(...s());
    return out;
  }

  // ------------------------------------------------------------------ loot

  private lootNear(x: number, z: number, radius: number): LootPoint[] {
    const out: LootPoint[] = [];
    const r2 = radius * radius;
    for (let ix = Math.floor((x - radius) / CELL); ix <= Math.floor((x + radius) / CELL); ix++) {
      for (let iz = Math.floor((z - radius) / CELL); iz <= Math.floor((z + radius) / CELL); iz++) {
        const l = this.lootGrid.get(cellKey(ix, iz));
        if (!l) continue;
        for (const p of l) if ((p.x - x) ** 2 + (p.z - z) ** 2 <= r2) out.push(p);
      }
    }
    return out;
  }

  private lootAvailable(p: LootPoint): boolean {
    if (this.matchActive) return !this.matchLooted.has(p.id);
    const d = this.looted.get(p.id);
    return d === undefined || this.world.clock.day >= d + 2;
  }

  private lootInteractable(p: LootPoint): { id: string; position: { x: number; y: number; z: number }; radius: number; prompt: string; priority: number; isEnabled(): boolean; onInteract(): void } {
    let i = this.lootUi.get(p.id);
    if (!i) {
      i = {
        id: `loot:${p.id}`, position: { x: p.x, y: p.y, z: p.z }, radius: 2.7, priority: 2,
        prompt: `Search ${KIND_LABEL[p.kind] ?? 'cache'} · ${LOOT_TIER_NAME[p.tier]}`,
        isEnabled: () => this.lootAvailable(p), onInteract: () => this.openLoot(p),
      };
      this.lootUi.set(p.id, i);
    }
    return i;
  }

  private grant(rng: Rng, tier: 1 | 2 | 3, bonus: number, title: string): void {
    const api = this.ctx.services.tryGet(GameplayApiToken);
    const stacks = rollLoot(rng, tier, bonus);
    if (!api) return;
    const names: string[] = [];
    let full = false;
    for (const s of stacks) {
      const added = api.inventory.add(s.itemId, s.count);
      if (added < s.count) full = true;
      if (added > 0) {
        let label = s.itemId;
        try { label = api.items.get(s.itemId).name; } catch { /* unknown item id: show the id */ }
        names.push(`${label} ×${added}`);
      }
    }
    this.ctx.services.get(Tokens.Ui).toast(names.length ? `${title}: ${names.join(', ')}${full ? ' (pack full)' : ''}` : 'Inventory full: nothing could be carried.', names.length ? 'success' : 'warning');
  }

  private openLoot(p: LootPoint): void {
    if (!this.lootAvailable(p)) return;
    const day = this.world.clock.day;
    if (this.matchActive) {
      this.matchLooted.add(p.id);
      this.lootedInMatch++;
    } else {
      this.looted.set(p.id, day);
    }
    this.grant(new Rng(hash2(this.world.seed ^ fnv(p.id), day, this.matchActive ? this.matchSeed : 0)), p.tier, p.kind === 'hidden' || p.kind === 'roof' ? 0.25 : 0, 'Found');
  }

  private openDrop(d: Airdrop): void {
    if (d.opened) return;
    d.opened = true;
    this.dropsOpened++;
    this.grant(new Rng(hash2(this.matchSeed, fnv(d.id), 3)), 3, 0.7, 'Supply drop');
  }

  // ------------------------------------------------------------------ per frame

  update(frame: FrameInfo): void {
    const player = this.ctx.services.tryGet(Tokens.Player);
    if (!player) return;
    const pos = player.position;
    this.streamTimer -= frame.realDt;
    if (this.streamTimer <= 0) {
      this.streamTimer = 0.25;
      this.refreshLayout();
      this.stream(pos.x, pos.z);
    }
    this.processJob();
    const phase = this.ctx.services.get(Tokens.Game).phase;
    if (phase !== 'playing') return;
    this.renderer.setNight(1 - this.world.clock.daylight);
    this.slowTimer -= frame.realDt;
    if (this.slowTimer <= 0) {
      this.slowTimer = 0.2;
      this.trackLocation(pos.x, pos.z, pos.y);
    }
    this.updateMarkers(pos.x, pos.z, frame.time);
    if (this.panelOpen) this.syncPanelLock();
    if (frame.dt > 0) this.updateMatch(frame.dt, frame.time);
    else if (this.matchActive) this.updateHud();
    const input = this.ctx.services.get(Tokens.Input);
    if (input.wasPressed('matchPanel')) {
      if (this.panelOpen) this.closePanel();
      else this.openMatchPanel();
    }
  }

  // ------------------------------------------------------------------ streaming

  private stream(px: number, pz: number): void {
    const far = this.ctx.render.camera.far + 30;
    const wanted = new Map<string, 'none' | 'proxy' | 'full'>();
    for (const s of this.layoutRef.sites) {
      const d = Math.max(0, Math.hypot(s.x - px, s.z - pz) - s.radius);
      const st = this.states.get(s.id);
      const mode = st?.mode ?? 'none';
      let want: 'none' | 'proxy' | 'full';
      if (d < (mode === 'full' ? FULL_OUT : FULL_IN)) want = 'full';
      else if (d < far + (mode === 'none' ? 0 : 60)) want = 'proxy';
      else want = 'none';
      wanted.set(s.id, want);
      if (want !== mode && !this.jobs.some((j) => j.id === s.id && j.mode === want)) {
        this.jobs = this.jobs.filter((j) => j.id !== s.id);
        this.jobs.push({ id: s.id, mode: want });
      }
    }
    this.jobs.sort((a, b) => {
      const sa = this.layoutRef.sites.find((s) => s.id === a.id) as Site;
      const sb = this.layoutRef.sites.find((s) => s.id === b.id) as Site;
      return Math.hypot(sa.x - px, sa.z - pz) - Math.hypot(sb.x - px, sb.z - pz);
    });
    for (const br of this.layoutRef.bridges) {
      const d = Math.hypot((br.x0 + br.x1) / 2 - px, (br.z0 + br.z1) / 2 - pz);
      const has = this.bridgeGroups.has(br.id);
      if (d < 260 && !has) {
        const g = this.renderer.buildBridge(br);
        this.root.add(g);
        this.bridgeGroups.set(br.id, g);
      } else if (d > 320 && has) {
        this.renderer.disposeView(this.bridgeGroups.get(br.id) as THREE.Group);
        this.bridgeGroups.delete(br.id);
      }
    }
  }

  private processJob(): void {
    const job = this.jobs.shift();
    if (!job) return;
    const site = this.layoutRef.sites.find((s) => s.id === job.id);
    if (!site) return;
    let st = this.states.get(site.id);
    if (!st) {
      st = { mode: 'none', group: null, view: null };
      this.states.set(site.id, st);
    }
    if (st.mode === job.mode) return;
    this.dropState(st);
    if (job.mode === 'full') {
      const view = this.renderer.buildFull(site);
      st.view = view;
      st.group = view.group;
    } else if (job.mode === 'proxy') {
      st.group = this.renderer.buildProxy(site);
    }
    st.mode = job.mode;
    if (st.group) this.root.add(st.group);
    if (this.insideBuilding?.siteId === site.id && st.view) st.view.setRoofHidden(this.insideBuilding.building.id, true);
  }

  // ------------------------------------------------------------------ location tracking

  private trackLocation(x: number, z: number, y: number): void {
    const site = this.siteAt(x, z, site0Margin);
    const id = site?.id ?? null;
    if (id !== this.currentSiteId) {
      this.currentSiteId = id;
      if (site) {
        const newly = site.hidden && !this.discovered.has(site.id);
        if (site.hidden) this.discovered.add(site.id);
        this.ctx.events.emit('battle:poiEntered', { siteId: site.id, name: site.name, discovered: newly });
        this.ctx.services.get(Tokens.Ui).toast(newly ? `Hidden location discovered: ${site.name}` : site.hidden ? site.name : `${site.name} · ${site.blurb}`, newly ? 'success' : 'info');
      }
    }
    // Reveal hidden sites that are close even if not "entered".
    for (const s of this.layoutRef.sites) if (s.hidden && !this.discovered.has(s.id) && Math.hypot(s.x - x, s.z - z) < 36) this.discovered.add(s.id);

    // Interiors: hide the roof and switch to first person while inside a building.
    const shell = this.layer?.shellAt(x, z);
    let inside: { siteId: string; building: BuildingSpec } | null = null;
    if (shell && y < shell.wallTop + 0.6 && site) {
      const b = site.buildings.find((bb) => bb.enterable && Math.abs(bb.x0 - shell.x0) < 0.01 && Math.abs(bb.z0 - shell.z0) < 0.01);
      if (b) inside = { siteId: site.id, building: b };
    }
    if (inside?.building.id !== this.insideBuilding?.building.id) {
      if (this.insideBuilding) this.states.get(this.insideBuilding.siteId)?.view?.setRoofHidden(this.insideBuilding.building.id, false);
      this.insideBuilding = inside;
      if (inside) this.states.get(inside.siteId)?.view?.setRoofHidden(inside.building.id, true);
      this.adjustCamera(Boolean(inside));
    }
  }

  private adjustCamera(inside: boolean): void {
    const rig = (this.ctx.services.get(Tokens.Player) as unknown as { rig?: { mode: 'first' | 'third' } }).rig;
    if (!rig) return;
    if (inside && rig.mode === 'third') {
      rig.mode = 'first';
      this.autoFirstPerson = true;
    } else if (!inside && this.autoFirstPerson) {
      if (rig.mode === 'first') rig.mode = 'third';
      this.autoFirstPerson = false;
    }
  }

  private updateMarkers(px: number, pz: number, time: number): void {
    const near = this.lootNear(px, pz, 55);
    let n = 0;
    const m = new THREE.Matrix4();
    const c = new THREE.Color();
    for (const p of near) {
      if (n >= 96) break;
      if (!this.lootAvailable(p)) continue;
      m.makeRotationY(time * 1.6 + p.x);
      m.setPosition(p.x, p.y + 1.15 + Math.sin(time * 2 + p.z) * 0.12, p.z);
      this.markers.setMatrixAt(n, m);
      c.setHex(TIER_COLOR[p.tier] ?? 0xffffff);
      this.markers.setColorAt(n, c);
      n++;
    }
    for (const d of this.airdrops) {
      if (n >= 96 || !d.landed || d.opened || Math.hypot(d.x - px, d.z - pz) > 400) continue;
      m.makeRotationY(time);
      m.setPosition(d.x, d.y + 2.4, d.z);
      this.markers.setMatrixAt(n, m);
      c.setHex(0xff7a3d);
      this.markers.setColorAt(n, c);
      n++;
    }
    this.markers.count = n;
    this.markers.instanceMatrix.needsUpdate = true;
    if (this.markers.instanceColor) this.markers.instanceColor.needsUpdate = true;
  }

  // ------------------------------------------------------------------ match

  startMatch(mode: 'plane' | 'ground' = 'plane'): boolean {
    const player = this.ctx.services.get(Tokens.Player);
    const api = this.ctx.services.tryGet(GameplayApiToken);
    if (this.matchActive || this.ctx.services.get(Tokens.Game).phase !== 'playing') return false;
    if (api?.vitals.state.dead) return false;
    this.closePanel();
    this.matchSeed = (Math.floor(Math.random() * 0x7fffffff) ^ this.world.seed) >>> 0;
    this.matchTime = 0;
    this.kills = 0;
    this.lootedInMatch = 0;
    this.dropsOpened = 0;
    this.dropsScheduled = 0;
    this.matchLooted.clear();
    this.airdrops = [];
    this.lastZonePhase = -1;
    this.endInfo = null;
    api?.vitals.heal(100);
    const spots = this.layoutRef.sites.filter((s) => s.dropZone);
    const w = this.world;
    const phases: ZonePhase[] = ZONE_PHASES.map((p, i) => (i === 0 && mode === 'plane' ? { ...p, waitSec: p.waitSec + 55 } : p));
    this.zone = new SafeZone(this.matchSeed, { isLand: (x, z) => w.getHeightAt(x, z) > 1.5, anchors: spots.map((s) => ({ x: s.x, z: s.z })) }, phases);
    const count = this.ctx.config.quality === 'low' ? 9 : 14;
    this.sim = new ContenderSim(this.matchSeed, count, spots.map((s) => ({ x: s.x, z: s.z })), { heightAt: (x, z) => w.getHeightAt(x, z) }, this.zone);
    this.contenders = this.sim.list;
    this.buildMatchVisuals();
    if (mode === 'plane') {
      const rng = new Rng(this.matchSeed);
      const a = rng.next() * Math.PI * 2;
      const off = (rng.next() - 0.5) * 500;
      const R = 980;
      this.plane = { x: Math.cos(a) * R - Math.sin(a) * off, z: Math.sin(a) * R + Math.cos(a) * off, dx: -Math.cos(a), dz: -Math.sin(a), t: 0 };
      player.lockControls('battle-flight');
      this.setPhase('flight');
      this.ctx.services.get(Tokens.Ui).toast('Battle royale: press JUMP / USE to leave the plane. Land, loot, outlast the storm.', 'info');
    } else {
      const sp = this.layoutRef.spawnPoints;
      const pick = sp.length ? (sp[new Rng(this.matchSeed).int(0, sp.length)] as { x: number; z: number }) : { x: 0, z: 0 };
      player.teleportTo(pick.x, pick.z);
      this.setPhase('ground');
      this.ctx.services.get(Tokens.Ui).toast('Match started: scavenge, avoid the storm, outlast your rivals.', 'info');
    }
    this.ctx.events.emit('battle:matchStarted', { mode });
    return true;
  }

  leaveMatch(): void {
    if (this.matchActive) this.endMatch('left');
  }

  private setPhase(p: MatchPhase): void {
    this.matchPhase = p;
    this.ctx.events.emit('battle:phaseChanged', { phase: p });
  }

  private endMatch(result: MatchResult, silent = false): void {
    const player = this.ctx.services.get(Tokens.Player);
    player.unlockControls('battle-flight');
    const alive = this.sim?.aliveCount ?? 0;
    const placement = result === 'victory' ? 1 : alive + 1;
    this.setPhase('ended');
    this.endInfo = { result, placement };
    this.disposeMatchVisuals();
    this.ctx.events.emit('battle:matchEnded', { result, placement, kills: this.kills });
    if (!silent && result !== 'left') this.openMatchPanel();
    if (result === 'left') this.matchPhase = 'idle';
    this.hud.style.display = 'none';
    this.storm.style.opacity = '0';
  }

  private updateMatch(dt: number, time: number): void {
    if (!this.matchActive || !this.zone || !this.sim) return;
    const player = this.ctx.services.get(Tokens.Player);
    const input = this.ctx.services.get(Tokens.Input);
    const api = this.ctx.services.tryGet(GameplayApiToken);
    const pos = player.position;
    this.matchTime += dt;
    this.zone.update(dt);
    if (this.zone.phase !== this.lastZonePhase || this.zone.status !== this.lastZoneStatus) {
      this.lastZonePhase = this.zone.phase;
      this.lastZoneStatus = this.zone.status;
      this.ctx.events.emit('battle:zoneChanged', { phase: this.zone.phase + 1, status: this.zone.status });
      if (this.zone.status === 'shrinking') this.ctx.services.get(Tokens.Ui).toast('The storm is closing in. Move to the white circle!', 'warning');
    }
    this.scheduleDrops();
    this.updateDrops(dt);

    // flight / descent
    if (this.matchPhase === 'flight') {
      const p = this.plane;
      p.x += p.dx * 62 * dt;
      p.z += p.dz * 62 * dt;
      p.t += dt;
      player.teleportTo(p.x, p.z, 240);
      if (input.wasPressed('jump') || input.wasPressed('interact') || Math.hypot(p.x, p.z) > 1000 && p.t > 8) {
        this.fall = { x: p.x, z: p.z, y: 240, vx: p.dx * 30, vz: p.dz * 30 };
        this.setPhase('skydive');
      }
    } else if (this.matchPhase === 'skydive' || this.matchPhase === 'glide') {
      const f = this.fall;
      const yaw = player.lookYaw;
      const mv = input.move;
      const wx = Math.cos(yaw) * mv.x - Math.sin(yaw) * mv.y;
      const wz = -Math.sin(yaw) * mv.x - Math.cos(yaw) * mv.y;
      const speed = this.matchPhase === 'skydive' ? 24 : 13;
      const k = Math.min(1, dt * 2.2);
      f.vx += (wx * speed - f.vx) * k;
      f.vz += (wz * speed - f.vz) * k;
      f.x += f.vx * dt;
      f.z += f.vz * dt;
      f.y -= (this.matchPhase === 'skydive' ? 38 : 7) * dt;
      const ground = this.world.getHeightAt(f.x, f.z);
      const agl = f.y - Math.max(ground, 0);
      if (this.matchPhase === 'skydive' && (agl < 110 || input.wasPressed('jump')) && agl > 20) this.setPhase('glide');
      if (agl <= 1.1) {
        player.unlockControls('battle-flight');
        player.teleportTo(f.x, f.z);
        this.setPhase('ground');
        this.ctx.services.get(Tokens.Ui).toast('Landed. Search buildings for supplies and watch the zone.', 'success');
      } else {
        player.teleportTo(f.x, f.z, f.y);
      }
    }
    if (this.visuals) this.updateVisuals(time, pos.x, pos.y, pos.z);

    // ground play
    if (this.matchPhase === 'ground') {
      if (input.wasPressed('attack')) {
        const hit = this.sim.strike(pos.x, pos.z, player.lookYaw, 2.9, 18);
        if (hit) {
          if (hit.state === 'dead') {
            this.kills++;
            this.ctx.services.get(Tokens.Ui).toast(`${hit.name} eliminated`, 'success');
          }
        }
      }
      this.stormTick += dt;
      const outside = this.zone.outsideBy(pos.x, pos.z);
      this.storm.style.opacity = outside > 0 ? '1' : '0';
      if (this.stormTick >= 1) {
        this.stormTick = 0;
        if (outside > 0) api?.vitals.damage(this.zone.dps, 'the storm');
      }
    }
    if (this.matchPhase === 'ground' || this.matchPhase === 'glide' || this.matchPhase === 'skydive') {
      this.sim.update(
        dt,
        this.matchPhase === 'ground' ? { x: pos.x, z: pos.z } : null,
        (dmg) => api?.vitals.damage(dmg, 'a rival'),
        () => undefined,
      );
      if (api?.vitals.state.dead) this.endMatch('defeated');
      else if (this.sim.aliveCount === 0 && this.matchTime > 30) this.endMatch('victory');
    }
    this.updateObjectives();
    this.updateHud();
  }

  private scheduleDrops(): void {
    if (!this.zone) return;
    const due = (this.matchTime > 50 && this.dropsScheduled === 0) || (this.zone.phase >= 2 && this.dropsScheduled === 1) || (this.zone.phase >= 4 && this.dropsScheduled === 2);
    if (!due) return;
    const rng = new Rng(hash2(this.matchSeed, this.dropsScheduled, 77));
    const c = this.zone.next;
    for (let t = 0; t < 30; t++) {
      const a = rng.next() * Math.PI * 2;
      const r = Math.sqrt(rng.next()) * c.r * 0.8;
      const x = c.x + Math.cos(a) * r;
      const z = c.z + Math.sin(a) * r;
      const h = this.world.getHeightAt(x, z);
      if (h < 2 || this.world.getSlopeAt(x, z) > 0.25 || this.layer?.coversFootprint(x, z, 3)) continue;
      this.airdrops.push({ id: `drop-${this.dropsScheduled}`, x, z, y: h, altitude: 230, landed: false, opened: false });
      this.ctx.services.get(Tokens.Ui).toast('Supply drop incoming: check the map.', 'info');
      break;
    }
    this.dropsScheduled++;
  }

  private updateDrops(dt: number): void {
    for (const d of this.airdrops) {
      if (d.landed) continue;
      d.altitude -= 9 * dt;
      if (d.altitude <= 0) {
        d.altitude = 0;
        d.landed = true;
        d.y = this.world.getHeightAt(d.x, d.z);
        this.ctx.events.emit('battle:airdropLanded', { id: d.id, x: d.x, z: d.z });
      }
    }
  }

  private updateObjectives(): void {
    const alive = (this.sim?.aliveCount ?? 0);
    this.objectives = [
      { text: 'Land and reach solid ground', done: this.matchPhase === 'ground' },
      { text: `Search 3 caches (${Math.min(3, this.lootedInMatch)}/3)`, done: this.lootedInMatch >= 3 },
      { text: `Open a supply drop (${this.dropsOpened}/1)`, done: this.dropsOpened >= 1 },
      { text: 'Stay inside the safe zone', done: !!this.zone && this.zone.outsideBy(this.ctx.services.get(Tokens.Player).position.x, this.ctx.services.get(Tokens.Player).position.z) === 0 },
      { text: `Outlast ${alive} rival${alive === 1 ? '' : 's'}`, done: alive === 0 },
    ];
  }

  // ------------------------------------------------------------------ visuals

  private buildMatchVisuals(): void {
    this.disposeMatchVisuals();
    const group = new THREE.Group();
    group.name = 'battle-match';
    const cyl = new THREE.CylinderGeometry(1, 1, 320, 96, 1, true);
    const zoneWall = new THREE.Mesh(cyl, new THREE.MeshBasicMaterial({ color: 0x3f8cff, transparent: true, opacity: 0.2, side: THREE.DoubleSide, depthWrite: false, fog: false }));
    const nextWall = new THREE.Mesh(cyl, new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.1, side: THREE.DoubleSide, depthWrite: false, fog: false }));
    zoneWall.frustumCulled = false;
    nextWall.frustumCulled = false;
    const plane = new THREE.Group();
    const fm = new THREE.MeshLambertMaterial({ color: 0xcfd6dc });
    const fus = new THREE.Mesh(new THREE.BoxGeometry(3, 3, 16), fm);
    const wing = new THREE.Mesh(new THREE.BoxGeometry(18, 0.5, 3.4), fm);
    plane.add(fus, wing);
    const canopy = new THREE.Mesh(new THREE.SphereGeometry(2.6, 12, 6, 0, Math.PI * 2, 0, Math.PI / 2), new THREE.MeshLambertMaterial({ color: 0xff7a3d, side: THREE.DoubleSide }));
    canopy.visible = false;
    const rivals = new THREE.InstancedMesh(new THREE.CapsuleGeometry(0.34, 1.0, 2, 8), new THREE.MeshLambertMaterial({ color: 0xc94a4a }), 24);
    rivals.frustumCulled = false;
    rivals.count = 0;
    const drops = new THREE.Group();
    group.add(zoneWall, nextWall, plane, canopy, rivals, drops);
    this.ctx.render.scene.add(group);
    this.visuals = { group, zoneWall, nextWall, plane, canopy, rivals, drops };
  }

  private disposeMatchVisuals(): void {
    const v = this.visuals;
    if (!v) return;
    v.group.removeFromParent();
    v.group.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.geometry) m.geometry.dispose();
      const mat = m.material as THREE.Material | THREE.Material[] | undefined;
      if (Array.isArray(mat)) mat.forEach((x) => x.dispose());
      else mat?.dispose();
    });
    this.visuals = null;
  }

  private dropMeshes = new Map<string, THREE.Group>();

  private updateVisuals(time: number, px: number, py: number, pz: number): void {
    const v = this.visuals;
    if (!v || !this.zone) return;
    const c = this.zone.current;
    v.zoneWall.position.set(c.x, 60, c.z);
    v.zoneWall.scale.set(c.r, 1, c.r);
    const n = this.zone.next;
    v.nextWall.visible = this.zone.status !== 'final' && (n.r < c.r - 1);
    v.nextWall.position.set(n.x, 60, n.z);
    v.nextWall.scale.set(n.r, 1, n.r);
    (v.zoneWall.material as THREE.MeshBasicMaterial).opacity = 0.16 + 0.06 * Math.sin(time * 2);
    v.plane.visible = this.matchPhase === 'flight' || this.plane.t < 40;
    v.plane.position.set(this.plane.x, 244, this.plane.z);
    v.plane.rotation.y = Math.atan2(this.plane.dx, this.plane.dz);
    v.canopy.visible = this.matchPhase === 'glide';
    v.canopy.position.set(px, py + 3.4, pz);
    // rivals
    const m = new THREE.Matrix4();
    let k = 0;
    for (const r of this.contenders) {
      if (r.state !== 'alive' || k >= 24) continue;
      if (Math.hypot(r.x - px, r.z - pz) > 280) continue;
      m.makeRotationY(-r.heading + Math.PI / 2);
      m.setPosition(r.x, r.y + 0.9, r.z);
      v.rivals.setMatrixAt(k++, m);
    }
    v.rivals.count = k;
    v.rivals.instanceMatrix.needsUpdate = true;
    // supply drops
    for (const d of this.airdrops) {
      let g = this.dropMeshes.get(d.id);
      if (!g) {
        g = new THREE.Group();
        const crate = new THREE.Mesh(new THREE.BoxGeometry(1.5, 1.2, 1.5), new THREE.MeshLambertMaterial({ color: 0xc2721f }));
        const chute = new THREE.Mesh(new THREE.SphereGeometry(2.4, 10, 5, 0, Math.PI * 2, 0, Math.PI / 2), new THREE.MeshLambertMaterial({ color: 0xffd166, side: THREE.DoubleSide }));
        chute.position.y = 4.6;
        chute.name = 'chute';
        const smoke = new THREE.Mesh(new THREE.BoxGeometry(0.9, 140, 0.9), new THREE.MeshBasicMaterial({ color: 0xff7a3d, transparent: true, opacity: 0.35, fog: false, depthWrite: false }));
        smoke.position.y = 70;
        smoke.name = 'smoke';
        g.add(crate, chute, smoke);
        v.drops.add(g);
        this.dropMeshes.set(d.id, g);
      }
      g.position.set(d.x, d.y + d.altitude + 0.6, d.z);
      (g.getObjectByName('chute') as THREE.Object3D).visible = !d.landed;
      (g.getObjectByName('smoke') as THREE.Object3D).visible = d.landed && !d.opened;
    }
  }

  // ------------------------------------------------------------------ HUD / panel

  private buildHud(): void {
    const root = this.ctx.services.get(Tokens.Ui).root;
    this.hud = document.createElement('div');
    this.hud.className = 'ew-panel';
    this.hud.style.cssText = 'position:absolute;top:10px;left:50%;transform:translateX(-50%);z-index:31;padding:7px 14px;font:700 12px system-ui;letter-spacing:.06em;text-align:center;display:none;pointer-events:none;max-width:92vw';
    this.storm = document.createElement('div');
    this.storm.setAttribute('aria-hidden', 'true');
    this.storm.style.cssText = 'position:absolute;inset:0;z-index:2;pointer-events:none;opacity:0;transition:opacity .6s;background:radial-gradient(ellipse at center,rgba(60,120,255,0) 40%,rgba(80,60,200,.5) 100%)';
    this.panel = document.createElement('div');
    this.panel.className = 'ew-panel';
    this.panel.style.cssText = 'position:absolute;left:50%;top:50%;transform:translate(-50%,-50%);z-index:60;padding:20px 24px;min-width:min(86vw,360px);max-width:92vw;display:none;pointer-events:auto;text-align:center';
    root.append(this.storm, this.hud, this.panel);
  }

  private updateHud(): void {
    const z = this.zone;
    if (!z) return;
    this.hud.style.display = 'block';
    const mm = Math.floor(z.secondsLeft / 60);
    const ss = String(Math.floor(z.secondsLeft % 60)).padStart(2, '0');
    const status = z.status === 'final' ? 'FINAL CIRCLE' : z.status === 'waiting' ? `SHRINK IN ${mm}:${ss}` : `CLOSING ${mm}:${ss}`;
    const alive = (this.sim?.aliveCount ?? 0) + 1;
    const next = this.objectives.find((o) => !o.done);
    this.hud.textContent = `${this.matchPhase === 'flight' ? 'PLANE · JUMP/USE to drop' : this.matchPhase === 'skydive' ? 'SKYDIVE · JUMP opens the parachute' : this.matchPhase === 'glide' ? 'GLIDING' : 'ALIVE'} ${alive} · KILLS ${this.kills} · ZONE ${z.phase + 1}/${z.phaseCount} ${status}${next ? ` · ${next.text}` : ''}`;
  }

  private syncPanelLock(): void {
    // The panel owns control locks; ensure they stay applied if another system released them.
    const player = this.ctx.services.get(Tokens.Player);
    if (!player.controlsLocked) player.lockControls('battle-panel');
  }

  openMatchPanel(): void {
    if (this.ctx.services.get(Tokens.Game).phase !== 'playing') return;
    const player = this.ctx.services.get(Tokens.Player);
    const input = this.ctx.services.get(Tokens.Input);
    this.panelOpen = true;
    player.lockControls('battle-panel');
    input.setGameplayEnabled(false);
    this.panel.style.display = 'block';
    this.panel.textContent = '';
    const el = (tag: string, text: string, css = ''): HTMLElement => {
      const e = document.createElement(tag);
      e.textContent = text;
      if (css) e.style.cssText = css;
      return e;
    };
    const btn = (label: string, run: () => void): HTMLButtonElement => {
      const b = document.createElement('button');
      b.className = 'ew-btn';
      b.textContent = label;
      b.style.cssText += ';display:block;width:100%;margin:8px 0';
      b.addEventListener('click', run);
      return b;
    };
    if (this.endInfo && this.matchPhase === 'ended') {
      const e = this.endInfo;
      this.panel.append(
        el('h2', e.result === 'victory' ? 'VICTORY' : 'ELIMINATED', 'margin:0 0 6px;letter-spacing:.14em;color:#ffb27a'),
        el('p', e.result === 'victory' ? 'Last survivor standing.' : `You placed #${e.placement}.`, 'margin:4px 0'),
        el('p', `Eliminations: ${this.kills} · Caches searched: ${this.lootedInMatch}`, 'margin:4px 0 12px;opacity:.8;font-size:13px'),
        btn('Back to the world', () => { this.matchPhase = 'idle'; this.endInfo = null; this.closePanel(); }),
      );
      return;
    }
    if (this.matchActive) {
      this.panel.append(el('h2', 'MATCH IN PROGRESS', 'margin:0 0 8px;letter-spacing:.12em'), btn('Resume', () => this.closePanel()), btn('Leave match', () => { this.closePanel(); this.leaveMatch(); }));
      return;
    }
    this.panel.append(
      el('h2', 'BATTLE ROYALE', 'margin:0 0 6px;letter-spacing:.16em;color:#ffb27a'),
      el('p', 'Drop onto the island, search settlements for supplies, outlast rival survivors and stay ahead of the closing storm. Your survival world is untouched.', 'margin:4px 0 10px;font-size:13px;line-height:1.5;opacity:.85'),
      btn('Drop from the plane', () => { this.startMatch('plane'); }),
      btn('Quick start on the ground', () => { this.startMatch('ground'); }),
      btn('Cancel', () => this.closePanel()),
    );
  }

  private closePanel(): void {
    if (!this.panelOpen) return;
    this.panelOpen = false;
    this.panel.style.display = 'none';
    const player = this.ctx.services.get(Tokens.Player);
    player.unlockControls('battle-panel');
    this.ctx.services.get(Tokens.Input).setGameplayEnabled(true);
  }
}

const site0Margin = 4;
