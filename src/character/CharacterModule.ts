import { createToken } from '@/core/ServiceRegistry';
import type { GameContext, GameModule, FrameInfo } from '@/shared/contracts/module';
import type { Saveable } from '@/shared/contracts/save';
import type { Interactable } from '@/shared/contracts/interaction';
import { Tokens } from '@/shared/tokens';
import type { Vec3 } from '@/shared/types';
import { GameplayApiToken } from '@/gameplay/FoundationGameplayModule';
import { CivilizationWorldToken, SettlementStockpileToken } from '@/civilization/FoundationCivilizationModule';
import { PLAYER_ID } from '@/civilization/villagers';
import type { Trait, JobId, SkillId } from '@/civilization/types';
import { MultiplayerToken } from '@/multiplayer/MultiplayerContract';
import { PlayerAvatarToken } from '@/player/PlayerModule';
import type { PlayerController } from '@/player/PlayerModule';
import type { HeldItem } from '@/player/PlayerAvatar';
import { Rng as CivRng } from '@/civilization/rng';
import { BLUEPRINT_DEFS } from '@/gameplay/data/blueprints';
import { footprintAabb } from '@/gameplay/construction/construction';
import type { SolidBox } from '@/player/collision';
import { DEFAULT_APPEARANCE, sanitizeAppearance } from './appearance';
import { expressionForAction, expressionForDialogueTopic } from './face';
import type { CharacterAppearance } from './appearance';
import { DEFAULT_ACTION_SECONDS } from './animation';
import type { ActionState } from './animation';
import { ExplorationSystem, generateExploration, regionLabel } from './exploration';
import type { ExplorationSave } from './exploration';
import { PetrifiedSystem, REVIVAL_REQUIREMENTS, ROLES, generatePetrified, linkClues } from './petrified';
import type { PetrifiedDef, PetrifiedSave } from './petrified';
import { stableHash } from './placement';
import type { PlaceWorld } from './placement';
import { BurstFx, SiteField, StatueField } from './CharacterVisuals';
import { examinePath, fallenPath, orbitPath, revivalPath, sampleShot } from './cameraDirector';
import type { CinematicPath } from './cameraDirector';
import { CharacterPanel } from './CharacterPanel';
import type { CameraSettings, ExplorationSummary, PanelHost, SurvivorRow } from './CharacterPanel';

export interface CharacterEventMap {
  'exploration:siteDiscovered': { id: string; kind: string; name: string };
  'exploration:looted': { id: string; kind: string };
  'exploration:crateDelivered': { id: string };
  'petrified:discovered': { id: string; name: string };
  'petrified:examined': { id: string; grade: number };
  'petrified:revived': { id: string; name: string; villagerId: string; role: string };
}
declare module '@/shared/events' {
  // Declaration merging adds the character system's events to the shared bus.
  // eslint-disable-next-line @typescript-eslint/no-empty-object-type
  interface GameEvents extends CharacterEventMap {}
}

export interface CharacterApi {
  readonly appearance: Readonly<CharacterAppearance>;
  setAppearance(patch: Partial<CharacterAppearance>): void;
  /** Plays a one-shot animation on the player (gather, craft, build, examine, celebrate...). */
  playAction(state: ActionState, seconds?: number, variant?: string): boolean;
  readonly carrying: boolean;
  readonly petrified: PetrifiedSystem;
  readonly exploration: ExplorationSystem;
  openPanel(tab?: string): void;
}
export const CharacterApiToken = createToken<CharacterApi>('CharacterApi');

const APPEARANCE_KEY = 'emberwake.appearance.v1';
const CAMERA_KEY = 'emberwake.camera.v1';
const SEQ_LOCK = 'character-sequence';
const DEATH_LOCK = 'character-death';
const PANEL_LOCK = 'character-panel';

/** Buildings the player cannot walk through, with their height in world units. */
const SOLID_HEIGHT: Readonly<Record<string, number>> = {
  thatch_hut: 3, wooden_house: 3.6, storehouse: 3, watchtower: 7, stone_wall: 2.4, granary: 3.6, market_hall: 4, greenhouse: 3.4, smokehouse: 3, field_hospital: 3.8,
  watermill: 4, windmill: 6, generator_shed: 3, observatory: 5, clocktower: 8, rail_depot: 4, machine_workshop: 4, archive_library: 4.4, laboratory: 3.4, kiln: 2, furnace: 2.4,
  forge: 2.2, civic_monument: 4, well: 1.1,
};
const FOOTPRINTS = new Map(BLUEPRINT_DEFS.map((b) => [b.id, b.footprint] as const));
/** Landing speed (units/s) above which a fall hurts: about 4.7 world units of drop at gravity 24. */
export const FALL_SAFE_SPEED = 15;
export const FALL_DAMAGE_PER_SPEED = 4;

const TOOL_BY_NODE: Readonly<Record<string, { held: HeldItem; variant: string }>> = {
  broadleaf_tree: { held: 'axe', variant: 'chop' }, stone_outcrop: { held: 'pickaxe', variant: 'mine' },
  copper_vein: { held: 'pickaxe', variant: 'mine' }, iron_vein: { held: 'pickaxe', variant: 'mine' },
  fish_spot: { held: 'spear', variant: 'fish' }, loose_stones: { held: 'none', variant: 'forage' },
};

interface Cinematic { path: CinematicPath; t: number; lock: boolean; skippable: boolean; onTick?: (t: number) => void; onEnd?: () => void }
interface CharacterSave { appearance: CharacterAppearance; exploration: ExplorationSave | null; petrified: PetrifiedSave | null; talked: string[] }

const readJson = (key: string): unknown => { try { const raw = globalThis.localStorage?.getItem(key); return raw ? JSON.parse(raw) : null; } catch { return null; } };
const writeJson = (key: string, value: unknown): void => { try { globalThis.localStorage?.setItem(key, JSON.stringify(value)); } catch { /* storage unavailable */ } };

/**
 * Player character systems: appearance, animation triggers, carrying, camera direction,
 * petrified humans and revival, exploration discovery, death/recovery, and the survivor panel.
 */
export class CharacterModule implements GameModule, Saveable, CharacterApi {
  readonly id = 'character';
  readonly dependsOn = ['player', 'input', 'interaction', 'gameplay', 'civilization', 'save', 'ui', 'world'] as const;
  readonly saveId = 'character';
  readonly saveVersion = 1;

  private ctx!: GameContext;
  private controller!: PlayerController;
  private offs: Array<() => void> = [];
  private panel!: CharacterPanel;
  private statues!: StatueField;
  private sites!: SiteField;
  private fx!: BurstFx;
  petrified!: PetrifiedSystem;
  exploration!: ExplorationSystem;
  private appearanceState: CharacterAppearance = { ...DEFAULT_APPEARANCE };
  private cameraSettings: CameraSettings = { sensitivity: 1, invertY: false, zoom: 5 };
  private pendingSave: CharacterSave | null = null;
  private talked = new Set<string>();
  private cine: Cinematic | null = null;
  private heldItem: HeldItem = 'none';
  private heldUntil = 0;
  private time = 0;
  private dead = false;
  private deathClock = 0;
  private lastHealth = 100;
  private breathWarned = false;
  private seqBusy = false;
  private overlay!: HTMLElement;
  private bars!: HTMLElement;
  private scanClock = 0;
  private buildDebounce = 0;
  private panelLocked = false;
  private seed = 0;
  private water!: HTMLElement;
  private breathBar!: HTMLElement;
  private breathFill!: HTMLElement;
  private solidClock = 0;
  private zoomClock = 0;
  private lowBreathWarned = false;

  get appearance(): Readonly<CharacterAppearance> { return this.appearanceState; }
  get carrying(): boolean { return this.exploration?.carriedCrate() != null; }

  init(ctx: GameContext): void {
    this.ctx = ctx;
    this.controller = ctx.services.get(Tokens.Player) as unknown as PlayerController;
    const ui = ctx.services.get(Tokens.Ui);

    // Persisted local profile: appearance and camera preferences survive new games.
    this.appearanceState = sanitizeAppearance(readJson(APPEARANCE_KEY));
    const cam = (readJson(CAMERA_KEY) ?? {}) as Partial<CameraSettings>;
    this.cameraSettings = {
      sensitivity: typeof cam.sensitivity === 'number' && Number.isFinite(cam.sensitivity) ? Math.min(2.5, Math.max(0.25, cam.sensitivity)) : 1,
      invertY: cam.invertY === true,
      zoom: typeof cam.zoom === 'number' && Number.isFinite(cam.zoom) ? Math.min(9, Math.max(2.2, cam.zoom)) : 5,
    };
    this.applyCamera();
    this.avatar.setAppearance(this.appearanceState);

    this.overlay = document.createElement('div');
    this.overlay.style.cssText = 'position:absolute;inset:0;background:#000;opacity:0;pointer-events:none;transition:opacity .9s ease;z-index:25';
    this.bars = document.createElement('div');
    this.bars.style.cssText = 'position:absolute;inset:0;pointer-events:none;z-index:24;opacity:0;transition:opacity .5s;background:linear-gradient(#000 0 9%,transparent 9% 91%,#000 91% 100%)';
    this.water = document.createElement('div');
    this.water.style.cssText = 'position:absolute;inset:0;background:radial-gradient(ellipse at center,rgba(30,110,130,.35),rgba(8,46,70,.62));opacity:0;pointer-events:none;transition:opacity .25s;z-index:6';
    this.breathBar = document.createElement('div');
    this.breathBar.style.cssText = 'position:absolute;left:50%;bottom:22%;width:min(220px,50vw);height:9px;margin-left:calc(min(220px,50vw) / -2);border:1px solid rgba(255,255,255,.55);border-radius:6px;background:rgba(0,0,0,.4);opacity:0;pointer-events:none;transition:opacity .25s;z-index:7;overflow:hidden';
    this.breathFill = document.createElement('div');
    this.breathFill.style.cssText = 'height:100%;width:100%;background:#7fd6ff;transition:background .2s';
    this.breathBar.appendChild(this.breathFill);
    ui.root.append(this.water, this.breathBar, this.overlay, this.bars);
    this.panel = new CharacterPanel(ui.root, this.panelHost());

    ctx.services.register(CharacterApiToken, this);
    ctx.services.get(Tokens.Save).register(this);
    ctx.services.get(Tokens.Interaction).registerProvider({ id: 'character', collect: (o, r, out) => this.collect(o, r, out) });

    this.rebuild(ctx.services.get(Tokens.World).seed);
    this.hookEvents();
  }

  private get avatar() { return this.ctx.services.get(PlayerAvatarToken); }
  private get gameplay() { return this.ctx.services.get(GameplayApiToken); }
  private get civ() { return this.ctx.services.get(CivilizationWorldToken); }

  // ---------------------------------------------------------------------------------------
  // Content (re)generation
  // ---------------------------------------------------------------------------------------
  private rebuild(seed: number): void {
    this.seed = seed;
    this.statues?.dispose(); this.sites?.dispose(); this.fx?.dispose();
    const world = this.ctx.services.get(Tokens.World);
    const place: PlaceWorld = {
      seed, halfSize: world.halfSize, waterLevel: world.waterLevel, spawn: { x: world.spawnPoint.x, z: world.spawnPoint.z },
      getHeightAt: (x, z) => world.getHeightAt(x, z), getSlopeAt: (x, z) => world.getSlopeAt(x, z), getRegionAt: (x, z) => world.getRegionAt(x, z),
    };
    const gen = generateExploration(place);
    const pet = generatePetrified(place, gen.sites);
    linkClues(gen.sites, pet.defs, seed);
    const api = this.gameplay;
    this.exploration = new ExplorationSystem(seed, gen.sites, gen.crates, {
      addItem: (id, n) => api.inventory.add(id, n),
      grantKnowledge: (n) => api.science.grantKnowledge(n),
      awardDiscovery: (id, kind, k) => api.science.awardDiscovery(id, kind, k),
      emit: (type, payload) => this.ctx.events.emit(type as keyof CharacterEventMap, payload as never),
    });
    this.petrified = new PetrifiedSystem(seed, pet.defs, {
      isResearched: (t) => api.science.isResearched(t),
      count: (i) => api.inventory.count(i),
      remove: (i, n) => api.inventory.remove(i, n),
      spawnVillager: (d, x, z) => this.spawnRevived(d, x, z),
      addKnowledge: (n, id) => { api.science.awardDiscovery(id, 'revival', n); },
      emit: (type, payload) => this.ctx.events.emit(type as keyof CharacterEventMap, payload as never),
    });
    const ground = (x: number, z: number): number => world.getHeightAt(x, z);
    this.statues = new StatueField(this.ctx.render.scene, ground);
    this.sites = new SiteField(this.ctx.render.scene, ground);
    this.fx = new BurstFx(this.ctx.render.scene);
    this.applySave();
  }

  private spawnRevived(def: PetrifiedDef, x: number, z: number): string {
    const info = ROLES[def.role];
    const y = this.ctx.services.get(Tokens.World).getHeightAt(x, z);
    const v = this.civ.civ.villagers.spawnVillager({
      name: def.name, position: { x: x + 0.8, y, z: z + 0.8 }, traits: [info.trait as Trait], job: info.job as JobId, storyId: `revived:${def.id}`,
    });
    v.skills[info.skill as SkillId] += 75 + def.grade * 25;
    this.civ.civ.villagers.relationships.adjust(PLAYER_ID, v.id, 24, 18);
    return v.id;
  }

  private hookEvents(): void {
    const ev = this.ctx.events;
    const on = <K extends Parameters<typeof ev.on>[0]>(type: K, h: Parameters<typeof ev.on<K>>[1]): void => { this.offs.push(ev.on(type, h)); };
    on('world:seedChanged', ({ seed }) => this.rebuild(seed));
    on('player:outfitChanged', ({ color }) => { if (color !== this.appearanceState.outfitColor) { this.appearanceState.outfitColor = color; this.persistAppearance(); this.avatar.setAppearance(this.appearanceState); } });
    on('comms:npcDialogue', ({ topic }) => { const expression = expressionForDialogueTopic(topic); if (expression) this.avatar.setExpression(expression, 1.8); });
    on('resource:gathered', ({ nodeDefId }) => {
      const t = TOOL_BY_NODE[nodeDefId] ?? { held: 'none' as HeldItem, variant: 'forage' };
      this.hold(t.held, 2.2);
      this.playAction('gather', 1.1, t.variant);
    });
    on('craft:completed', () => { this.hold('hammer', 2); this.playAction('craft', 1.8, 'bench'); });
    on('structure:placed', () => { this.hold('hammer', 2.5); this.playAction('build', 1.4); });
    on('structure:workProgress', () => { if (this.time - this.buildDebounce > 0.9) { this.buildDebounce = this.time; this.hold('hammer', 1.6); this.playAction('build', 1.0); } });
    on('structure:completed', () => this.playAction('celebrate', 1.6));
    on('research:started', () => { this.hold('notebook', 2.6); this.playAction('examine', 2.4); });
    on('experiment:completed', () => { this.hold('flask', 2.6); this.playAction('examine', 2.4); });
    on('discovery:made', () => this.playAction('examine', 1.6));
    on('research:completed', () => this.playAction('celebrate', 2));
    on('settlement:leveled', () => this.playAction('celebrate', 2.4));
    on('era:advanced', () => {
      this.playAction('celebrate', 2.6);
      const p = this.controller.position;
      this.cinematic(orbitPath(p.x, p.y, p.z, 7, 2.6, this.controller.rig.yaw, 1.6, 3.6), { lock: true, skippable: true });
      this.ctx.events.emit('ui:toast', { message: 'A new era dawns.', kind: 'success' });
    });
    on('interaction:performed', () => { this.playAction('interact', 0.8); });
    on('player:died', () => this.onDeath());
  }

  // ---------------------------------------------------------------------------------------
  // API
  // ---------------------------------------------------------------------------------------
  setAppearance(patch: Partial<CharacterAppearance>): void {
    this.appearanceState = sanitizeAppearance({ ...this.appearanceState, ...patch }, this.appearanceState);
    this.avatar.setAppearance(this.appearanceState);
    this.persistAppearance();
    if (patch.outfitColor !== undefined) this.ctx.events.emit('player:outfitChanged', { color: this.appearanceState.outfitColor });
  }
  private persistAppearance(): void { writeJson(APPEARANCE_KEY, this.appearanceState); }

  playAction(state: ActionState, seconds?: number, variant?: string): boolean {
    if (this.dead && state !== 'death' && state !== 'recover') return false;
    const accepted = this.avatar.anim.playAction(state, seconds, variant ?? '');
    if (accepted) {
      const expression = expressionForAction(state);
      if (expression) this.avatar.setExpression(expression, seconds ?? DEFAULT_ACTION_SECONDS[state]);
    }
    return accepted;
  }
  private hold(item: HeldItem, seconds: number): void { this.heldItem = item; this.heldUntil = this.time + seconds; }
  openPanel(tab?: string): void { this.panel.open(tab); }

  private applyCamera(): void {
    this.controller.rig.sensitivity = this.cameraSettings.sensitivity;
    this.controller.rig.invertY = this.cameraSettings.invertY;
    this.controller.rig.setDistance(this.cameraSettings.zoom);
  }

  private panelHost(): PanelHost {
    return {
      appearance: () => this.appearanceState,
      setAppearance: (p) => this.setAppearance(p),
      survivors: () => this.survivorRows(),
      unknownSurvivors: () => this.petrified.count('hidden') - this.petrified.defs.filter((d) => this.petrified.statusOf(d.id) === 'hidden' && this.exploration.isRevealed(d.id)).length,
      exploration: () => this.explorationSummary(),
      cameraSettings: () => this.cameraSettings,
      setCameraSettings: (s) => { this.cameraSettings = s; writeJson(CAMERA_KEY, s); this.applyCamera(); },
      onVisibility: (open, tab) => this.onPanelVisibility(open, tab),
    };
  }

  private onPanelVisibility(open: boolean, tab: string): void {
    const p = this.controller;
    if (open && !this.panelLocked) { p.lockControls(PANEL_LOCK); this.panelLocked = true; }
    if (!open && this.panelLocked) { p.unlockControls(PANEL_LOCK); this.panelLocked = false; }
    if (!open || tab !== 'appearance') { this.controller.rig.setShot(null, 3); return; }
    this.portraitShot();
  }

  private portraitShot(): void {
    const p = this.controller.position;
    const yaw = this.controller.motor.yaw;
    const fx = -Math.sin(yaw); const fz = -Math.cos(yaw);
    this.controller.rig.setShot({ x: p.x + fx * 3.3 + fz * 0.4, y: p.y + 1.45, z: p.z + fz * 3.3 - fx * 0.4, lx: p.x, ly: p.y + 1.15, lz: p.z, fov: 42 }, 5);
  }

  private survivorRows(): SurvivorRow[] {
    const rows: SurvivorRow[] = [];
    for (const d of this.petrified.defs) {
      const status = this.petrified.statusOf(d.id);
      if (status === 'hidden' && !this.exploration.isRevealed(d.id)) continue;
      const req = REVIVAL_REQUIREMENTS[d.grade];
      const check = this.petrified.check(d.id);
      const vid = this.petrified.villagerFor(d.id);
      const villager = vid ? this.civ.civ.villagers.list().find((v) => v.id === vid) : undefined;
      rows.push({
        id: d.id, name: d.name, role: d.role, roleLabel: ROLES[d.role].label, grade: d.grade, status, missing: check.missing, requirement: `${req.itemLabel} + ${req.techLabel}`,
        location: status === 'hidden' ? regionLabel(d.region) : `${d.location}, ${regionLabel(d.region)}`, story: d.story, ...(villager ? { revivedAs: villager.job } : {}),
      });
    }
    return rows;
  }

  private explorationSummary(): ExplorationSummary {
    const labels: Array<[string, string]> = [['ruin', 'Ancient ruins'], ['city', 'Abandoned cities'], ['research', 'Research sites'], ['cache', 'Hidden caches'], ['clue', 'Environmental clues'], ['resource', 'Resource discoveries']];
    const sites = this.exploration.sites.filter((s) => this.exploration.isDiscovered(s.id));
    const rumours: string[] = [];
    for (const d of this.petrified.defs) if (this.petrified.statusOf(d.id) === 'hidden' && this.exploration.isRevealed(d.id)) rumours.push(`A clue points toward a petrified survivor in the ${regionLabel(d.region)}.`);
    return {
      kinds: labels.map(([kind, label]) => ({ kind, label, ...this.exploration.countByKind(kind as 'ruin') })),
      sites: sites.map((s) => ({ id: s.id, name: s.name, kind: s.kind, region: regionLabel(s.region), looted: this.exploration.isSearched(s.id) })),
      crates: this.exploration.deliveredCount, rumours,
    };
  }

  // ---------------------------------------------------------------------------------------
  // Interactions
  // ---------------------------------------------------------------------------------------
  private collect(origin: Readonly<Vec3>, radius: number, out: Interactable[]): void {
    if (this.dead || this.seqBusy || this.cine) return;
    const px = origin.x; const pz = origin.z;
    const pos = (x: number, z: number): Vec3 => ({ x, y: this.ctx.services.get(Tokens.World).getHeightAt(x, z), z });
    const carrying = this.exploration.carriedCrate();

    if (carrying) {
      out.push({ id: 'character:putdown', position: { x: origin.x, y: origin.y, z: origin.z }, radius: 3, prompt: 'Set down crate', priority: 4, onInteract: () => this.putDown() });
      const near = this.gameplay.construction.getStructuresNear(origin, 7).some((s) => s.complete);
      if (near) out.push({ id: 'character:deliver', position: { x: origin.x, y: origin.y, z: origin.z }, radius: 3, prompt: 'Deliver crate to settlement stockpile', priority: 6, onInteract: () => this.deliver() });
    } else {
      for (const c of this.exploration.crateStates()) {
        if (c.state !== 'ground' || Math.hypot(c.x - px, c.z - pz) > Math.max(radius, 3.4)) continue;
        out.push({ id: `character:${c.def.id}`, position: pos(c.x, c.z), radius: 2.6, prompt: 'Lift supply crate', priority: 3, onInteract: () => this.pickUp(c.def.id) });
      }
    }

    const stone = this.petrified.nearest(px, pz, 4.6);
    if (stone) {
      const st = this.petrified.statusOf(stone.id);
      const prompt = st === 'examined' ? `Revive ${stone.name}` : `Examine petrified ${st === 'hidden' ? 'human' : stone.name}`;
      out.push({ id: `character:${stone.id}`, position: pos(stone.x, stone.z), radius: 4.6, prompt, priority: 8, onInteract: () => (st === 'examined' ? this.tryRevive(stone) : this.startExamine(stone)) });
    }

    const cache = this.exploration.searchableNear(px, pz);
    if (cache) out.push({ id: `character:${cache.id}`, position: pos(cache.x, cache.z), radius: cache.radius + 2.4, prompt: 'Search the buried cache', priority: 5, onInteract: () => this.loot(cache.id) });
    for (const s of this.exploration.sites) {
      if (s.kind === 'cache' || !this.exploration.isDiscovered(s.id) || !this.exploration.canLoot(s)) continue;
      if (Math.hypot(s.x - px, s.z - pz) > (s.kind === 'research' ? 7 : 4)) continue;
      out.push({ id: `character:${s.id}`, position: pos(s.x, s.z), radius: s.kind === 'research' ? 7 : 4, prompt: s.kind === 'research' ? `Study the notes at ${s.name}` : `Collect from ${s.name}`, priority: 5, onInteract: () => this.loot(s.id) });
    }

    for (const v of this.civ.civ.villagers.list()) {
      if (!v.storyId?.startsWith('revived:') || Math.hypot(v.position.x - px, v.position.z - pz) > 3.4) continue;
      out.push({ id: `character:talk:${v.id}`, position: { x: v.position.x, y: v.position.y, z: v.position.z }, radius: 3.4, prompt: `Talk to ${v.name}`, priority: 2, onInteract: () => this.talk(v.id, v.storyId as string) });
    }
  }

  private toast(message: string, kind: 'info' | 'success' | 'warning' = 'info'): void { this.ctx.events.emit('ui:toast', { message, kind }); }

  private loot(id: string): void {
    const r = this.exploration.loot(id);
    const site = this.exploration.getSite(id);
    if (!r.ok) { this.toast('There is nothing more to find here.'); return; }
    this.playAction('gather', 1.2, 'forage');
    const list = r.items.map((i) => `${i.count}× ${i.itemId.replace(/_/g, ' ')}`).join(', ');
    this.toast(`${site?.name ?? 'Found'}: ${list || 'notes recovered'}${r.knowledge ? ` · +${r.knowledge} knowledge` : ''}`, 'success');
  }

  private pickUp(id: string): void {
    if (!this.exploration.pickUp(id)) return;
    this.controller.carrying = true;
    this.avatar.setCarrying(true);
    this.toast('You lift the crate. Carry it to a settlement structure to stockpile it.');
  }
  private putDown(): void {
    const f = { x: this.controller.position.x - Math.sin(this.controller.motor.yaw) * 1.1, z: this.controller.position.z - Math.cos(this.controller.motor.yaw) * 1.1 };
    if (this.exploration.putDown(f.x, f.z)) this.setCarrying(false);
  }
  private deliver(): void {
    const stock = this.ctx.services.get(SettlementStockpileToken);
    const got = this.exploration.deliver((item, n) => stock.add(item, n));
    if (!got) return;
    this.setCarrying(false);
    this.playAction('celebrate', 1.4);
    this.toast(`Delivered supplies: ${got.map((s) => `${s.count}× ${s.itemId.replace(/_/g, ' ')}`).join(', ')}`, 'success');
  }
  private setCarrying(on: boolean): void { this.controller.carrying = on; this.avatar.setCarrying(on); }

  private talk(villagerId: string, storyId: string): void {
    const defId = storyId.slice('revived:'.length);
    const def = this.petrified.get(defId);
    if (!def) return;
    const rng = new CivRng(stableHash(`${this.seed}:talk:${villagerId}`));
    this.civ.civ.villagers.relationships.interact(PLAYER_ID, villagerId, 'talk', rng, [], []);
    this.toast(`${def.name}: “${ROLES[def.role].line}”`);
    if (this.talked.has(defId)) return;
    this.talked.add(defId);
    const api = this.gameplay;
    const gifts: Record<string, [string, number]> = {
      forager: ['healing_herb', 4], builder: ['stone', 5], healer: ['bandage', 2], smith: ['flint', 3], scholar: ['plant_fiber', 3], hunter: ['dried_meat', 2], farmer: ['plant_fiber', 4], navigator: ['rope', 1],
    };
    const gift = gifts[def.role];
    if (gift) { const n = api.inventory.add(gift[0], gift[1]); if (n > 0) this.toast(`${def.name} gives you ${n}× ${gift[0].replace(/_/g, ' ')}.`, 'success'); }
    // Revived survivors remember where they saw others: reveal the nearest unknown statue.
    const hidden = this.petrified.defs.filter((d) => this.petrified.statusOf(d.id) === 'hidden' && !this.exploration.isRevealed(d.id));
    const p = this.controller.position;
    hidden.sort((a, b) => Math.hypot(a.x - p.x, a.z - p.z) - Math.hypot(b.x - p.x, b.z - p.z));
    const lead = hidden[0];
    if (lead) { this.exploration.reveal(lead.id); this.toast(`${def.name} remembers someone turned to stone in the ${regionLabel(lead.region)}.`, 'info'); }
    this.panel.refresh();
  }

  // ---------------------------------------------------------------------------------------
  // Examine + revival sequences
  // ---------------------------------------------------------------------------------------
  private faceAndStand(x: number, z: number, standOff: number): void {
    const p = this.controller.position;
    const dx = x - p.x; const dz = z - p.z; const len = Math.max(0.01, Math.hypot(dx, dz));
    if (len > standOff + 0.5) this.controller.teleportTo(x - (dx / len) * standOff, z - (dz / len) * standOff);
    const q = this.controller.position;
    this.controller.motor.yaw = Math.atan2(-(x - q.x), -(z - q.z));
  }

  private startExamine(def: PetrifiedDef): void {
    if (this.seqBusy) return;
    this.seqBusy = true;
    this.faceAndStand(def.x, def.z, 1.8);
    this.controller.lockControls(SEQ_LOCK);
    this.hold('notebook', 2.8);
    this.playAction('examine', 2.4);
    const p = this.controller.position;
    const y = this.ctx.services.get(Tokens.World).getHeightAt(def.x, def.z);
    this.cinematic(examinePath(p.x, p.y, p.z, def.x, y, def.z, 2.4), {
      lock: false, skippable: false,
      onEnd: () => {
        const r = this.petrified.examine(def.id);
        const req = REVIVAL_REQUIREMENTS[def.grade];
        const check = this.petrified.check(def.id);
        this.toast(`${def.name}, ${ROLES[def.role].label}. ${def.story}`, 'info');
        this.toast(check.ok ? 'Everything needed to revive them is in hand. Interact again.' : `Revival needs ${req.itemLabel} and ${req.techLabel}.`, check.ok ? 'success' : 'warning');
        if (r.firstTime) this.toast('Examining the stone yields new knowledge.', 'success');
        this.controller.unlockControls(SEQ_LOCK);
        this.seqBusy = false;
        this.panel.refresh();
      },
    });
  }

  private tryRevive(def: PetrifiedDef): void {
    if (this.seqBusy) return;
    const check = this.petrified.check(def.id);
    if (!check.ok) { this.toast(`Cannot revive ${def.name} yet. Needs: ${check.missing.join(', ')}`, 'warning'); return; }
    const view = this.statues.get(def.id);
    this.seqBusy = true;
    this.faceAndStand(def.x, def.z, 1.9);
    this.controller.lockControls(SEQ_LOCK);
    const p = this.controller.position;
    const gy = this.ctx.services.get(Tokens.World).getHeightAt(def.x, def.z);
    const facing = Math.atan2(p.x - def.x, p.z - def.z);
    const total = 7.4;
    let phase = 0;
    this.playAction('revive', total - 0.6);
    this.cinematic(revivalPath(def.x, gy, def.z, facing, total), {
      lock: false, skippable: false,
      onTick: (t) => {
        if (t > 1.2 && phase === 0) { phase = 1; this.fx.start(def.x, gy, def.z, 4.6); }
        if (t >= 1.2 && t <= 5.2) view?.setThaw((t - 1.2) / 4);
        if (t > 5.2 && phase === 1) { phase = 2; view?.setThaw(1); this.fx.start(def.x, gy + 0.2, def.z, 2.2, 0xffe6a8); }
        if (t > 5.2) view?.wake((t - 5.2) / 1.6);
      },
      onEnd: () => {
        const r = this.petrified.revive(def.id, def.x, def.z);
        this.controller.unlockControls(SEQ_LOCK);
        this.seqBusy = false;
        if (r.ok) {
          this.playAction('celebrate', 2);
          this.toast(`${def.name} lives again. The ${ROLES[def.role].label.toLowerCase()} joins your settlement.`, 'success');
        } else {
          view?.setThaw(0);
          this.toast(`The revival failed: ${r.reason ?? 'unknown'}`, 'warning');
        }
        this.panel.refresh();
      },
    });
  }

  // ---------------------------------------------------------------------------------------
  // Death and recovery
  // ---------------------------------------------------------------------------------------
  private onDeath(): void {
    if (this.dead) return;
    this.dead = true;
    this.deathClock = 0;
    this.cine = null; this.seqBusy = false;
    this.controller.rig.setShot(null, 3);
    if (this.carrying) { const p = this.controller.position; this.exploration.putDown(p.x, p.z); this.setCarrying(false); }
    this.controller.lockControls(DEATH_LOCK);
    this.avatar.anim.playAction('death', Infinity);
    this.avatar.setExpression('fearful');
    const p = this.controller.position;
    this.cinematic(fallenPath(p.x, p.y, p.z, this.controller.motor.yaw, 4.6), { lock: false, skippable: false });
    this.bars.style.opacity = '1';
  }

  private updateDeath(dt: number): void {
    this.deathClock += dt;
    if (this.deathClock > 2.8) this.overlay.style.opacity = '1';
    if (this.deathClock > 4.6 && this.avatar.anim.isDead) {
      const spawn = this.ctx.services.get(Tokens.World).spawnPoint;
      this.controller.teleportTo(spawn.x, spawn.z);
      this.controller.breath = 1; this.controller.pendingStamina = 0;
      this.gameplay.vitals.respawn();
      this.lastHealth = this.gameplay.vitals.state.health;
      this.avatar.anim.clearAction('death');
      this.avatar.anim.playAction('recover', 2.4);
      this.avatar.setExpression('relief', 2.4);
      this.overlay.style.opacity = '0';
      this.cine = null;
      this.controller.rig.setShot(null, 3);
      this.toast('You wake near the landing site, weak but alive.', 'info');
    }
    if (this.deathClock > 7.2) {
      this.dead = false;
      this.controller.unlockControls(DEATH_LOCK);
      this.bars.style.opacity = '0';
    }
  }

  // ---------------------------------------------------------------------------------------
  // Cinematics
  // ---------------------------------------------------------------------------------------
  private cinematic(path: CinematicPath, o: { lock: boolean; skippable: boolean; onTick?: (t: number) => void; onEnd?: () => void }): void {
    if (this.cine && this.cine.lock) this.controller.unlockControls(SEQ_LOCK);
    if (o.lock) this.controller.lockControls(SEQ_LOCK);
    this.cine = { path, t: 0, lock: o.lock, skippable: o.skippable, ...(o.onTick ? { onTick: o.onTick } : {}), ...(o.onEnd ? { onEnd: o.onEnd } : {}) };
    this.controller.rig.setShot(sampleShot(path, 0), 3.2);
    this.bars.style.opacity = '1';
  }

  private updateCinematic(dt: number): void {
    const c = this.cine;
    if (!c) return;
    const input = this.ctx.services.get(Tokens.Input);
    const skip = c.skippable && (input.wasPressed('jump') || input.wasPressed('interact'));
    c.t += skip ? c.path.duration : dt;
    c.onTick?.(Math.min(c.t, c.path.duration));
    this.controller.rig.updateShot(sampleShot(c.path, c.t));
    if (c.t >= c.path.duration) {
      this.cine = null;
      this.controller.rig.setShot(null, 3);
      if (!this.dead) this.bars.style.opacity = '0';
      if (c.lock) this.controller.unlockControls(SEQ_LOCK);
      c.onEnd?.();
    }
  }

  // ---------------------------------------------------------------------------------------
  // Frame loops
  // ---------------------------------------------------------------------------------------
  fixedUpdate(dt: number): void {
    const vitals = this.gameplay.vitals;
    const c = this.controller;
    c.staminaOk = vitals.state.stamina > 12 && !vitals.state.dead;
    if (c.pendingStamina > 0) { vitals.spendStamina(c.pendingStamina); c.pendingStamina = 0; }
    if (c.tooHighNotice) { c.tooHighNotice = false; this.toast('This cliff is too high to climb.'); }
    if (c.submerged && c.breath <= 0) {
      if (!this.breathWarned) { this.breathWarned = true; this.toast('You are out of air!', 'warning'); }
      vitals.damage(9 * dt, 'drowning');
    } else if (c.breath > 0.5) this.breathWarned = false;
    // Fall damage from landing speed; water landings are safe (the controller ignores them).
    if (c.impactSpeed > 0) {
      const v = c.impactSpeed; c.impactSpeed = 0;
      if (v > FALL_SAFE_SPEED && !vitals.state.dead && !this.dead) {
        vitals.damage((v - FALL_SAFE_SPEED) * FALL_DAMAGE_PER_SPEED, 'fall');
        this.playAction('reaction', 0.6); c.rig.addShake(Math.min(0.8, (v - FALL_SAFE_SPEED) / 20));
        this.toast('You land hard.', 'warning');
      } else if (v > 9) c.rig.addShake(0.12);
    }
    // Crouching makes wildlife notice you later; sprinting makes it notice you sooner.
    this.civ.wildlife.stealth = c.motor.crouched ? 0.45 : c.motor.sprinting ? 1.3 : 1;
    // Climbing and vaulting are hard work, and a heavy crate slows you down.
    this.ctx.services.get(Tokens.Player).setSprintBlocked('carrying', this.carrying);
  }

  update(frame: FrameInfo): void {
    const dt = frame.dt;
    this.time += dt;
    const input = this.ctx.services.get(Tokens.Input);
    const player = this.controller;
    const p = player.position;

    if (input.wasPressed('character')) { if (!this.panel.isOpen && !player.controlsLocked) this.panel.open(); else if (this.panel.isOpen) this.panel.close(); }
    if (this.panel.isOpen && input.wasPressed('pause')) this.panel.close();
    if (this.panel.isOpen && this.dead) this.panel.close();

    if (dt > 0) {
      if (this.dead) this.updateDeath(dt);
      this.updateCinematic(dt);
      this.fx.update(dt);

      // Damage reaction.
      const health = this.gameplay.vitals.state.health;
      if (!this.dead && health < this.lastHealth - 2) { this.playAction('reaction', 0.55); player.rig.addShake(Math.min(0.7, (this.lastHealth - health) / 30)); }
      this.lastHealth = health;

      // Gather shortcut.
      if (input.wasPressed('gather') && !player.controlsLocked) this.gatherNearest();

      // Discovery scanning (cheap: a few dozen distance checks, throttled).
      this.scanClock += dt;
      if (this.scanClock > 0.25) {
        this.scanClock = 0;
        for (const d of this.petrified.scan(p.x, p.z)) {
          this.toast(`You notice a figure turned to stone: ${ROLES[d.role].label.toLowerCase()} near ${d.location}.`, 'info');
          this.panel.refresh();
        }
        for (const s of this.exploration.update(p.x, p.z)) {
          const kind = s.kind === 'city' ? 'Abandoned city' : s.kind === 'ruin' ? 'Ancient ruins' : s.kind === 'research' ? 'Research site' : s.kind === 'clue' ? 'Clue' : 'Discovery';
          this.toast(`${kind} discovered: ${s.name}${s.kind === 'clue' ? ' — it points toward a survivor.' : ''}`, 'success');
          if (s.kind === 'clue' && s.pointsTo) this.exploration.reveal(s.pointsTo);
          this.panel.refresh();
        }
      }
    }

    // Held equipment: transient tool, or a torch after dark.
    let held: HeldItem = this.time < this.heldUntil ? this.heldItem : 'none';
    if (held === 'none' && this.ctx.services.get(Tokens.World).clock.isNight && this.gameplay.inventory.has('torch')) held = 'torch';
    this.avatar.setHeld(held);

    this.solidClock += dt;
    if (this.solidClock > 0.2) { this.solidClock = 0; this.refreshSolids(p); }
    this.updateWater(player);
    this.zoomClock += dt;
    if (this.zoomClock > 2) {
      this.zoomClock = 0;
      const z = player.rig.targetDistance;
      if (Math.abs(z - this.cameraSettings.zoom) > 0.05) { this.cameraSettings = { ...this.cameraSettings, zoom: z }; writeJson(CAMERA_KEY, this.cameraSettings); }
    }

    this.statues.sync(p.x, p.z, this.petrified.defs, (id) => this.petrified.statusOf(id), this.time);
    this.sites.sync(p.x, p.z, this.exploration.sites, (id) => this.exploration.isDiscovered(id), (id) => this.exploration.isSearched(id), this.exploration.crateStates(), dt);
    if (this.panel.isOpen && this.cine === null) this.maintainPortrait();
  }

  private refreshSolids(p: Readonly<Vec3>): void {
    const boxes: SolidBox[] = [];
    for (const st of this.gameplay.construction.getStructuresNear(p, 18)) {
      const h = SOLID_HEIGHT[st.blueprintId]; const fp = FOOTPRINTS.get(st.blueprintId);
      if (!st.complete || h === undefined || !fp) continue;
      const a = footprintAabb(st.position, st.rotationY, fp.w, fp.d);
      boxes.push({ minX: a.minX, maxX: a.maxX, minZ: a.minZ, maxZ: a.maxZ, top: st.position.y + h });
    }
    this.controller.solidBoxes = boxes;
  }

  /** Underwater tint and the breath bar. */
  private updateWater(player: PlayerController): void {
    const w = this.ctx.services.get(Tokens.World);
    const cam = this.ctx.render.camera.position;
    const under = cam.y < w.waterLevel - 0.03 && w.getHeightAt(cam.x, cam.z) < w.waterLevel;
    this.water.style.opacity = under ? '1' : '0';
    const show = player.submerged || player.breath < 0.98;
    this.breathBar.style.opacity = show ? '1' : '0';
    this.breathFill.style.width = `${Math.round(player.breath * 100)}%`;
    this.breathFill.style.background = player.breath < 0.25 ? '#ff6b5a' : '#7fd6ff';
    if (player.breath < 0.25 && player.submerged) { if (!this.lowBreathWarned) { this.lowBreathWarned = true; this.toast('Running out of air. Swim up!', 'warning'); } } else if (player.breath > 0.6) this.lowBreathWarned = false;
  }

  private maintainPortrait(): void { /* portrait shot is static; keep the avatar facing the camera */ }

  private gatherNearest(): void {
    const mp = this.ctx.services.tryGet(MultiplayerToken);
    if (mp?.role === 'guest') return;
    const origin = this.controller.position;
    const targets = this.gameplay.getInteractables(origin, 4.6).filter((t) => t.kind === 'resource');
    targets.sort((a, b) => Math.hypot(a.position.x - origin.x, a.position.z - origin.z) - Math.hypot(b.position.x - origin.x, b.position.z - origin.z));
    const t = targets[0];
    if (!t) { this.toast('Nothing to gather within reach.'); return; }
    const r = this.gameplay.perform(t.id, { type: 'gather' });
    if (!r.ok) this.toast(r.reason ? r.reason.replace(/_/g, ' ') : 'You cannot gather that yet.', 'warning');
    else if (r.detail) this.toast(r.detail);
  }

  // ---------------------------------------------------------------------------------------
  // Save
  // ---------------------------------------------------------------------------------------
  serialize(): CharacterSave {
    return { appearance: this.appearanceState, exploration: this.exploration.serialize(), petrified: this.petrified.serialize(), talked: [...this.talked] };
  }
  deserialize(data: unknown): void {
    const d = (data ?? {}) as Partial<CharacterSave>;
    this.pendingSave = {
      appearance: sanitizeAppearance(d.appearance, this.appearanceState), exploration: (d.exploration ?? null) as ExplorationSave | null,
      petrified: (d.petrified ?? null) as PetrifiedSave | null, talked: Array.isArray(d.talked) ? d.talked.filter((x): x is string => typeof x === 'string') : [],
    };
    this.applySave();
  }
  reset(): void {
    this.pendingSave = null;
    this.talked.clear();
    this.exploration?.reset(); this.petrified?.reset();
    if (this.carrying === false && this.controller) this.setCarrying(false);
  }
  private applySave(): void {
    const s = this.pendingSave;
    if (!s || !this.exploration || !this.petrified) return;
    this.appearanceState = s.appearance;
    this.avatar.setAppearance(this.appearanceState);
    this.persistAppearance();
    this.exploration.deserialize(s.exploration);
    this.petrified.deserialize(s.petrified);
    this.talked = new Set(s.talked);
    this.setCarrying(false);
  }

  dispose(): void {
    for (const off of this.offs) off();
    this.offs = [];
    this.statues?.dispose(); this.sites?.dispose(); this.fx?.dispose();
    this.panel?.dispose();
    this.overlay?.remove(); this.bars?.remove(); this.water?.remove(); this.breathBar?.remove();
    this.civ.wildlife.stealth = 1;
    this.controller.solidBoxes = [];
    if (this.panelLocked) this.controller.unlockControls(PANEL_LOCK);
  }
}
