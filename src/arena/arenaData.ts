/** Pure arena data and rules: maps, heroes, bundles, HUD layouts, grid/compass helpers and the stone-to-human state machine. */

export type MapId = 'verdant_crown' | 'cinder_expanse' | 'riverbend_reach' | 'frostline_ridge';

export interface MapTheme {
  readonly id: MapId;
  readonly name: string;
  readonly tagline: string;
  /** Fixed world seed: the same generator, a curated island. */
  readonly seed: number;
  /** Scene fog / horizon colour (0xRRGGBB). */
  readonly fog: number;
  /** CSS colour grade laid over the 3D view. */
  readonly grade: string;
  readonly accent: string;
  readonly landmarks: readonly string[];
}

export const MAP_THEMES: readonly MapTheme[] = [
  { id: 'verdant_crown', name: 'Verdant Crown', tagline: 'Lush island, harbours and towns', seed: 20260615, fog: 0x9fc9d8, grade: 'rgba(120,200,160,.06)', accent: '#6fd3a0', landmarks: ['Saltgate Harbor', 'Halcyon Reach', 'Skyreach Airfield', 'Beacon Point'] },
  { id: 'cinder_expanse', name: 'Cinder Expanse', tagline: 'Scorched canyons and old refineries', seed: 31415926, fog: 0xd9a066, grade: 'rgba(255,140,60,.12)', accent: '#ff9a4d', landmarks: ['Kiln Row', 'Dune Rest', 'Ironworks Yard', 'Smelter Flats'] },
  { id: 'riverbend_reach', name: 'Riverbend Reach', tagline: 'A winding river valley and farms', seed: 27182818, fog: 0xa8c8b0, grade: 'rgba(90,170,200,.08)', accent: '#59c2e6', landmarks: ['Sunfield Farm', 'Millbrook', 'Longfurrow', 'Stillwater'] },
  { id: 'frostline_ridge', name: 'Frostline Ridge', tagline: 'High ridges, bunkers and cold wind', seed: 16180339, fog: 0xc8d6e4, grade: 'rgba(170,200,255,.12)', accent: '#a9c9ff', landmarks: ['Cold Bunker', 'Skyline Relay Tower', 'Helix Institute', 'Aegis Station'] },
];

export const MAP_BY_ID: Readonly<Record<MapId, MapTheme>> = Object.fromEntries(MAP_THEMES.map((m) => [m.id, m])) as Record<MapId, MapTheme>;

export type StoneGradeId = 'stone';

export interface HeroPerk {
  /** Walk/sprint speed multiplier. */
  readonly speed?: number;
  /** Healing item multiplier. */
  readonly healing?: number;
  /** Extra seconds you have to be revived after turning to stone. */
  readonly stoneSeconds?: number;
  /** Extra seconds shaved from the thaw (stone-to-human) animation, 0..2. */
  readonly thawFaster?: number;
  /** Items granted at match start. */
  readonly items?: Readonly<Record<string, number>>;
}

export interface Hero {
  readonly id: string;
  readonly name: string;
  readonly title: string;
  readonly perkName: string;
  readonly perkText: string;
  readonly perk: HeroPerk;
  /** Gold to revive this hero from stone. 0 = free from the start. */
  readonly cost: number;
  readonly skin: string;
  readonly hair: string;
  readonly outfit: string;
  readonly accent: string;
  readonly hairStyle: 'short' | 'long' | 'spiky' | 'bun' | 'hood';
}

/** Original roster. Nine heroes; all but the first start as stone statues until revived. */
export const HEROES: readonly Hero[] = [
  { id: 'kairo', name: 'Kairo', title: 'Frontier Scout', perkName: 'Swift Start', perkText: '+5% move speed.', perk: { speed: 1.05 }, cost: 0, skin: '#e2b48f', hair: '#2b2118', outfit: '#46534d', accent: '#ffb347', hairStyle: 'short' },
  { id: 'mira', name: 'Mira', title: 'Field Herbalist', perkName: 'Green Hands', perkText: 'Healing items restore 30% more.', perk: { healing: 1.3 }, cost: 1500, skin: '#f0c9a6', hair: '#7a3b2a', outfit: '#5c7a5a', accent: '#8be28b', hairStyle: 'long' },
  { id: 'doran', name: 'Doran', title: 'Forge Engineer', perkName: 'Spare Parts', perkText: 'Start with 2 Bandages.', perk: { items: { bandage: 2 } }, cost: 2500, skin: '#c58f66', hair: '#1f1a17', outfit: '#765044', accent: '#ff7a3d', hairStyle: 'spiky' },
  { id: 'sena', name: 'Sena', title: 'Coast Navigator', perkName: 'Tide Runner', perkText: '+8% move speed.', perk: { speed: 1.08 }, cost: 3500, skin: '#d9a47c', hair: '#14233a', outfit: '#46576f', accent: '#59c2e6', hairStyle: 'bun' },
  { id: 'taven', name: 'Taven', title: 'Ridge Warden', perkName: 'Deep Roots', perkText: '+20 s before the stone takes you.', perk: { stoneSeconds: 20 }, cost: 4500, skin: '#b98258', hair: '#3a2a1a', outfit: '#55606a', accent: '#a9c9ff', hairStyle: 'hood' },
  { id: 'veyra', name: 'Veyra', title: 'Thaw Chemist', perkName: 'Quick Thaw', perkText: 'Stone-to-human revival is 1.5 s faster.', perk: { thawFaster: 1.5 }, cost: 6000, skin: '#f4d6b8', hair: '#c9d6e8', outfit: '#3b4f6b', accent: '#9be7f2', hairStyle: 'long' },
  { id: 'brann', name: 'Brann', title: 'Quarry Guard', perkName: 'Stone Heart', perkText: '+30 s before the stone takes you.', perk: { stoneSeconds: 30 }, cost: 8000, skin: '#a8734f', hair: '#101010', outfit: '#6b6b6b', accent: '#d0d0d0', hairStyle: 'short' },
  { id: 'isolde', name: 'Isolde', title: 'Field Medic', perkName: 'Steady Hands', perkText: 'Healing +20%, start with 1 Thaw Tonic extra.', perk: { healing: 1.2, items: { thaw_tonic: 1 } }, cost: 10000, skin: '#efc3a0', hair: '#5a2a3a', outfit: '#8a3b4a', accent: '#ff8fa3', hairStyle: 'bun' },
  { id: 'ulric', name: 'Ulric', title: 'Ash Wanderer', perkName: 'Ember Stride', perkText: '+6% speed and +10 s stone timer.', perk: { speed: 1.06, stoneSeconds: 10 }, cost: 12000, skin: '#c99a76', hair: '#6a4a2a', outfit: '#8a5a2a', accent: '#ffd27a', hairStyle: 'hood' },
];

export const HERO_BY_ID: Readonly<Record<string, Hero>> = Object.fromEntries(HEROES.map((h) => [h.id, h]));

export interface Bundle {
  readonly id: string;
  readonly name: string;
  readonly blurb: string;
  readonly gold: number;
  readonly gems: number;
  /** Jacket colour applied to the 3D survivor. */
  readonly outfitColor: number;
  readonly css: string;
}

export const BUNDLES: readonly Bundle[] = [
  { id: 'field_default', name: 'Moss Field Kit', blurb: 'Starter jacket.', gold: 0, gems: 0, outfitColor: 0x46534d, css: 'linear-gradient(135deg,#46534d,#2b332f)' },
  { id: 'rust_runner', name: 'Rust Runner', blurb: 'Warm expedition set.', gold: 2000, gems: 0, outfitColor: 0x8a4b2d, css: 'linear-gradient(135deg,#c2662f,#5a2c14)' },
  { id: 'slate_pioneer', name: 'Slate Pioneer', blurb: 'Cool grey-blue survey set.', gold: 3000, gems: 0, outfitColor: 0x46576f, css: 'linear-gradient(135deg,#5d7aa0,#26364d)' },
  { id: 'crimson_vanguard', name: 'Crimson Vanguard', blurb: 'Bold red frontier bundle.', gold: 6000, gems: 5, outfitColor: 0xa3262e, css: 'linear-gradient(135deg,#e24a55,#5e1218)' },
  { id: 'aurora_thaw', name: 'Aurora Thaw', blurb: 'Teal revival-lab bundle.', gold: 9000, gems: 10, outfitColor: 0x1f8a8a, css: 'linear-gradient(135deg,#34d1c9,#0d4a55)' },
  { id: 'golden_dawn', name: 'Golden Dawn', blurb: 'Gilded celebration bundle.', gold: 15000, gems: 20, outfitColor: 0xc9a227, css: 'linear-gradient(135deg,#ffd75e,#8a6a0a)' },
];

export const BUNDLE_BY_ID: Readonly<Record<string, Bundle>> = Object.fromEntries(BUNDLES.map((b) => [b.id, b]));

export const TEAM_MODES: readonly { size: number; label: string }[] = [
  { size: 1, label: 'SOLO' },
  { size: 2, label: 'DUO' },
  { size: 4, label: 'SQUAD' },
];

// ───────────── HUD layout ─────────────

export interface HudLayout {
  /** Fire button size 30..80 (%). */
  fireSize: number;
  /** Opacity 20..100 (%). */
  fireOpacity: number;
  /** Size of the other action icons 30..80 (%). */
  iconSize: number;
  iconOpacity: number;
}

export const HUD_PRESET_COUNT = 3;
export const DEFAULT_HUD: Readonly<HudLayout> = Object.freeze({ fireSize: 45, fireOpacity: 100, iconSize: 45, iconOpacity: 90 });

const clampN = (v: unknown, lo: number, hi: number, fallback: number): number => (typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, Math.round(v))) : fallback);

export function sanitizeHud(raw: unknown): HudLayout {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Partial<Record<keyof HudLayout, unknown>>;
  return {
    fireSize: clampN(r.fireSize, 30, 80, DEFAULT_HUD.fireSize),
    fireOpacity: clampN(r.fireOpacity, 20, 100, DEFAULT_HUD.fireOpacity),
    iconSize: clampN(r.iconSize, 30, 80, DEFAULT_HUD.iconSize),
    iconOpacity: clampN(r.iconOpacity, 20, 100, DEFAULT_HUD.iconOpacity),
  };
}

/** CSS custom properties for a layout. Size 45% is the design default (~1x). */
export function hudCssVars(h: HudLayout): Record<string, string> {
  return {
    '--ar-fire-scale': (h.fireSize / 45).toFixed(3),
    '--ar-fire-alpha': (h.fireOpacity / 100).toFixed(2),
    '--ar-icon-scale': (h.iconSize / 45).toFixed(3),
    '--ar-icon-alpha': (h.iconOpacity / 100).toFixed(2),
  };
}

// ───────────── Compass and grid ─────────────

const CARDINALS = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'] as const;

/** Heading in degrees clockwise from north for a Three.js-style yaw (0 faces -Z, counter-clockwise positive). */
export function headingDegrees(yaw: number): number {
  const d = (-yaw * 180) / Math.PI;
  return ((d % 360) + 360) % 360;
}

export function cardinalFor(deg: number): string {
  return CARDINALS[Math.round((((deg % 360) + 360) % 360) / 45) % 8] as string;
}

/** Map-grid label such as "F5" for a world position (A-H across, 1-8 down; north is up). */
export function gridCell(x: number, z: number, half: number, cells = 8): string {
  const u = Math.min(cells - 1, Math.max(0, Math.floor(((x + half) / (2 * half)) * cells)));
  const v = Math.min(cells - 1, Math.max(0, Math.floor(((z + half) / (2 * half)) * cells)));
  return `${String.fromCharCode(65 + u)}${v + 1}`;
}

// ───────────── Rewards ─────────────

/** Gold earned for a finished match. Winners earn the most; every match earns something. */
export function matchReward(placement: number, totalTeams: number, kills: number, victory: boolean): { gold: number; gems: number } {
  const total = Math.max(1, totalTeams);
  const rank = Math.min(total, Math.max(1, placement));
  const placeGold = Math.round(((total - rank) / Math.max(1, total - 1)) * 400);
  const gold = 100 + placeGold + Math.max(0, kills) * 60 + (victory ? 500 : 0);
  return { gold, gems: victory ? 2 : 0 };
}

// ───────────── Stone → human ─────────────

export type StonePhase = 'human' | 'stone' | 'thawing';
export type StoneTick = 'expired' | 'revived' | null;

export const STONE_TUNING = Object.freeze({
  baseSeconds: 45,
  /** Seconds the body takes to harden once the fatal blow lands. */
  hardenSeconds: 0.9,
  thawSeconds: 3,
  /** Health restored (percent of max) once back to normal human form. */
  reviveHealthPct: 40,
  reviveItem: 'thaw_tonic',
});

/**
 * A lethal blow turns the survivor to stone. While stone, a countdown runs; using a revival item (or a helper) starts the
 * thaw and the body turns back into a normal human. If the countdown ends first, the player is eliminated.
 */
export class StoneRevive {
  phase: StonePhase = 'human';
  remaining = 0;
  total = 0;
  private hardenT = 0;
  private thawT = 0;
  private thawLen: number = STONE_TUNING.thawSeconds;

  get active(): boolean {
    return this.phase !== 'human';
  }

  /** 1 = solid stone, 0 = normal human. */
  get stoneAmount(): number {
    if (this.phase === 'human') return 0;
    if (this.phase === 'thawing') return Math.max(0, 1 - this.thawT / this.thawLen);
    return Math.min(1, this.hardenT / STONE_TUNING.hardenSeconds);
  }

  petrify(seconds: number = STONE_TUNING.baseSeconds): boolean {
    if (this.phase !== 'human') return false;
    this.phase = 'stone';
    this.total = this.remaining = Math.max(1, seconds);
    this.hardenT = 0;
    return true;
  }

  /** Starts the stone-to-human thaw. `faster` seconds are shaved off the animation (never below 1 s). */
  beginThaw(faster = 0): boolean {
    if (this.phase !== 'stone') return false;
    this.phase = 'thawing';
    this.thawT = 0;
    this.thawLen = Math.max(1, STONE_TUNING.thawSeconds - Math.min(2, Math.max(0, faster)));
    return true;
  }

  tick(dt: number): StoneTick {
    if (dt <= 0) return null;
    if (this.phase === 'stone') {
      this.hardenT = Math.min(STONE_TUNING.hardenSeconds, this.hardenT + dt);
      this.remaining = Math.max(0, this.remaining - dt);
      if (this.remaining <= 0) {
        this.phase = 'human';
        return 'expired';
      }
    } else if (this.phase === 'thawing') {
      this.thawT += dt;
      if (this.thawT >= this.thawLen) {
        this.phase = 'human';
        this.remaining = 0;
        return 'revived';
      }
    }
    return null;
  }

  reset(): void {
    this.phase = 'human';
    this.remaining = this.total = this.hardenT = this.thawT = 0;
  }
}

// ───────────── Persistent arena profile ─────────────

export interface ArenaSave {
  version: 1;
  gold: number;
  gems: number;
  heroes: string[];
  bundles: string[];
  heroId: string;
  bundleId: string;
  mapId: MapId;
  teamSize: number;
  hudPreset: number;
  hud: HudLayout[];
}

export interface KeyValueStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

export const ARENA_KEY = 'emberwake.arena.v1';
export const START_GOLD = 5000;
export const START_GEMS = 20;

export type PurchaseResult = { ok: true } | { ok: false; reason: 'unknown' | 'owned' | 'funds' };

export class ArenaStore {
  private data: ArenaSave;

  constructor(private readonly storage: KeyValueStorage | null) {
    this.data = ArenaStore.parse(storage?.getItem(ARENA_KEY) ?? null);
  }

  static fresh(): ArenaSave {
    return {
      version: 1, gold: START_GOLD, gems: START_GEMS, heroes: ['kairo'], bundles: ['field_default'], heroId: 'kairo', bundleId: 'field_default',
      mapId: 'verdant_crown', teamSize: 1, hudPreset: 0, hud: Array.from({ length: HUD_PRESET_COUNT }, () => ({ ...DEFAULT_HUD })),
    };
  }

  static parse(text: string | null): ArenaSave {
    const base = ArenaStore.fresh();
    if (!text) return base;
    try {
      const r = JSON.parse(text) as Partial<Record<keyof ArenaSave, unknown>>;
      if (!r || typeof r !== 'object') return base;
      const num = (v: unknown, fb: number): number => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? Math.floor(v) : fb);
      const ids = (v: unknown, valid: (id: string) => boolean, must: string): string[] => {
        const out = Array.isArray(v) ? [...new Set(v.filter((x): x is string => typeof x === 'string' && valid(x)))] : [];
        if (!out.includes(must)) out.unshift(must);
        return out;
      };
      const heroes = ids(r.heroes, (id) => id in HERO_BY_ID, 'kairo');
      const bundles = ids(r.bundles, (id) => id in BUNDLE_BY_ID, 'field_default');
      const hudRaw = Array.isArray(r.hud) ? r.hud : [];
      return {
        version: 1,
        gold: num(r.gold, base.gold),
        gems: num(r.gems, base.gems),
        heroes,
        bundles,
        heroId: typeof r.heroId === 'string' && heroes.includes(r.heroId) ? r.heroId : 'kairo',
        bundleId: typeof r.bundleId === 'string' && bundles.includes(r.bundleId) ? r.bundleId : 'field_default',
        mapId: typeof r.mapId === 'string' && r.mapId in MAP_BY_ID ? (r.mapId as MapId) : base.mapId,
        teamSize: TEAM_MODES.some((m) => m.size === r.teamSize) ? (r.teamSize as number) : 1,
        hudPreset: clampN(r.hudPreset, 0, HUD_PRESET_COUNT - 1, 0),
        hud: Array.from({ length: HUD_PRESET_COUNT }, (_, i) => sanitizeHud(hudRaw[i])),
      };
    } catch {
      return base;
    }
  }

  get state(): Readonly<ArenaSave> {
    return this.data;
  }
  get hero(): Hero {
    return HERO_BY_ID[this.data.heroId] ?? (HEROES[0] as Hero);
  }
  get map(): MapTheme {
    return MAP_BY_ID[this.data.mapId];
  }
  get hudLayout(): HudLayout {
    return this.data.hud[this.data.hudPreset] as HudLayout;
  }

  owns(kind: 'hero' | 'bundle', id: string): boolean {
    return (kind === 'hero' ? this.data.heroes : this.data.bundles).includes(id);
  }

  private commit(): void {
    try { this.storage?.setItem(ARENA_KEY, JSON.stringify(this.data)); } catch { /* Private browsing: the profile simply lasts for this session. */ }
  }

  reviveHero(id: string): PurchaseResult {
    const hero = HERO_BY_ID[id];
    if (!hero) return { ok: false, reason: 'unknown' };
    if (this.owns('hero', id)) return { ok: false, reason: 'owned' };
    if (this.data.gold < hero.cost) return { ok: false, reason: 'funds' };
    this.data.gold -= hero.cost;
    this.data.heroes.push(id);
    this.commit();
    return { ok: true };
  }

  buyBundle(id: string): PurchaseResult {
    const b = BUNDLE_BY_ID[id];
    if (!b) return { ok: false, reason: 'unknown' };
    if (this.owns('bundle', id)) return { ok: false, reason: 'owned' };
    if (this.data.gold < b.gold || this.data.gems < b.gems) return { ok: false, reason: 'funds' };
    this.data.gold -= b.gold;
    this.data.gems -= b.gems;
    this.data.bundles.push(id);
    this.commit();
    return { ok: true };
  }

  selectHero(id: string): boolean {
    if (!this.owns('hero', id)) return false;
    this.data.heroId = id;
    this.commit();
    return true;
  }
  equipBundle(id: string): boolean {
    if (!this.owns('bundle', id)) return false;
    this.data.bundleId = id;
    this.commit();
    return true;
  }
  selectMap(id: MapId): boolean {
    if (!(id in MAP_BY_ID)) return false;
    this.data.mapId = id;
    this.commit();
    return true;
  }
  setTeamSize(size: number): boolean {
    if (!TEAM_MODES.some((m) => m.size === size)) return false;
    this.data.teamSize = size;
    this.commit();
    return true;
  }
  setHudPreset(i: number): void {
    this.data.hudPreset = clampN(i, 0, HUD_PRESET_COUNT - 1, 0);
    this.commit();
  }
  updateHud(patch: Partial<HudLayout>): HudLayout {
    const next = sanitizeHud({ ...this.hudLayout, ...patch });
    this.data.hud[this.data.hudPreset] = next;
    this.commit();
    return next;
  }
  resetHud(): HudLayout {
    this.data.hud[this.data.hudPreset] = { ...DEFAULT_HUD };
    this.commit();
    return this.hudLayout;
  }
  award(gold: number, gems: number): void {
    this.data.gold += Math.max(0, Math.floor(gold));
    this.data.gems += Math.max(0, Math.floor(gems));
    this.commit();
  }
}
