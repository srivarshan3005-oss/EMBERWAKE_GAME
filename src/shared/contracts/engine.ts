import type * as THREE from 'three';
import type { FlowState } from './flow';
import type { Vec3 } from '../types';

// ───────────────────────────── Assets ─────────────────────────────

export type BuiltInAssetKind = 'json' | 'text' | 'arrayBuffer' | 'texture';
export type AssetKind = BuiltInAssetKind | (string & Record<never, never>);

export interface AssetRequest {
  readonly kind: AssetKind;
  readonly url: string;
  /** Human readable label for loading screens. */
  readonly label?: string;
}

export interface AssetLoadOptions {
  /** Attempts after the first one. Default 2. */
  readonly retries?: number;
  /** Per attempt timeout in ms. Default 15000. */
  readonly timeoutMs?: number;
  /** Optional abort. Aborting rejects with an AbortError and does not retry. */
  readonly signal?: AbortSignal;
}

export interface AssetLoader<T = unknown> {
  load(url: string, signal: AbortSignal): Promise<T>;
  /** Called when the last reference to the asset is released. */
  dispose?(value: T): void;
}

export interface AssetStats {
  readonly cached: number;
  readonly inFlight: number;
  readonly failed: number;
  readonly loaded: number;
  readonly retried: number;
}

/** Reference-counted, de-duplicated, retrying asset cache. Works offline for bundled/same-origin files. */
export interface IAssetService {
  registerLoader<T>(kind: AssetKind, loader: AssetLoader<T>): void;
  /** Loads (or reuses) an asset and takes a reference. Pair every successful load with `release`. */
  load<T = unknown>(kind: AssetKind, url: string, options?: AssetLoadOptions): Promise<T>;
  /** Loads many assets, reporting progress. Failures are collected instead of thrown. */
  preload(
    requests: readonly AssetRequest[],
    onProgress?: (done: number, total: number, request: AssetRequest) => void,
    options?: AssetLoadOptions,
  ): Promise<{ failed: readonly { request: AssetRequest; error: string }[] }>;
  has(kind: AssetKind, url: string): boolean;
  peek<T = unknown>(kind: AssetKind, url: string): T | undefined;
  release(kind: AssetKind, url: string): void;
  readonly stats: AssetStats;
}

// ───────────────────────────── Scenes ─────────────────────────────

/** Lifetime of a scene root: 'persistent' lives for the whole run, 'session' ends with the exploration
 *  session or match, 'match' only with a battle royale match. */
export type SceneScope = 'persistent' | 'session' | 'match';

export interface SceneRootOptions {
  readonly scope?: SceneScope;
  /** Only visible while the flow is in one of these states. Always visible when omitted. */
  readonly visibleIn?: readonly FlowState[];
}

/** Owns named scene-graph roots so every system adds and *removes* its objects in one place. */
export interface ISceneManager {
  /** Creates (or returns the existing) root group for `owner`, attached to the main scene. */
  createRoot(owner: string, options?: SceneRootOptions): THREE.Group;
  getRoot(owner: string): THREE.Group | undefined;
  /** Registers a disposable resource (geometry, material, texture, render target, ...) so the root's disposal frees it. */
  track<T extends { dispose(): void }>(owner: string, resource: T): T;
  /** Removes the root from the scene and disposes every geometry, material and texture beneath it. */
  disposeRoot(owner: string): boolean;
  /** Disposes every root of the given scope. */
  disposeScope(scope: SceneScope): number;
  readonly rootCount: number;
}

// ───────────────────────────── Performance ─────────────────────────────

export interface PerfSnapshot {
  readonly fps: number;
  readonly frameMs: number;
  readonly frameMsP95: number;
  readonly longFrames: number;
  readonly drawCalls: number;
  readonly triangles: number;
  readonly geometries: number;
  readonly textures: number;
  readonly heapMb: number | null;
}

export type PerfAdvice = 'lower' | 'raise' | 'hold';

export interface IPerformanceService {
  readonly snapshot: PerfSnapshot;
  /** Hysteresis-based quality advice computed from recent frames while the game is simulating. */
  advice(): PerfAdvice;
  /** Call after acting on advice: restarts the observation window and starts a cooldown. */
  acknowledge(): void;
  /** Frame rate the advice measures against (the frame cap, or 60). */
  setTargetFps(fps: number): void;
}

// ───────────────────────────── Graphics ─────────────────────────────

export type QualityTier = 'low' | 'medium' | 'high';

export interface QualityProfile {
  readonly viewDistanceChunks: number;
  readonly maxPixelRatio: number;
  readonly shadows: boolean;
  readonly antialias: boolean;
}

export interface IGraphicsService {
  /** Currently applied tier (after adaptive adjustments). */
  readonly tier: QualityTier;
  /** Tier the player's setting resolves to (the adaptive ceiling). */
  readonly baseTier: QualityTier;
  readonly profile: Readonly<QualityProfile>;
  /** Render resolution multiplier in (0, 1], lowered first when the framerate drops. */
  readonly resolutionScale: number;
  setTier(tier: QualityTier | 'auto'): void;
}

// ───────────────────────────── Audio ─────────────────────────────

export type AudioBus = 'master' | 'music' | 'sfx' | 'ui' | 'voice';

export interface SoundPlayOptions {
  readonly bus?: Exclude<AudioBus, 'master'>;
  readonly volume?: number;
  /** Playback speed multiplier (pitch). */
  readonly rate?: number;
  readonly loop?: boolean;
  /** Fade-in time in seconds (used for music). */
  readonly fadeIn?: number;
  /** World position for spatial sound. Omit for non-positional playback. */
  readonly position?: Vec3;
}

export interface SoundHandle {
  stop(fadeSeconds?: number): void;
}

/** Procedural synth recipe so original sound effects need no asset files. */
export interface SynthSpec {
  readonly wave: 'sine' | 'square' | 'sawtooth' | 'triangle' | 'noise';
  readonly frequency: number;
  readonly endFrequency?: number;
  readonly duration: number;
  readonly attack?: number;
  readonly gain?: number;
}

export interface IAudioService {
  /** False when the browser has no Web Audio support; every call is then a safe no-op. */
  readonly available: boolean;
  /** True once a user gesture resumed the context. */
  readonly unlocked: boolean;
  /** Resumes the context from a user gesture. Optional so test doubles need not implement it. */
  unlock?(): Promise<boolean>;
  registerSynth(id: string, spec: SynthSpec | readonly SynthSpec[]): void;
  /** Registers an encoded audio file (loaded through the asset service) or a decoded buffer. */
  registerBuffer(id: string, source: string | AudioBuffer, bus?: Exclude<AudioBus, 'master'>): Promise<boolean>;
  has(id: string): boolean;
  play(id: string, options?: SoundPlayOptions): SoundHandle | null;
  playMusic(id: string, fadeSeconds?: number): SoundHandle | null;
  stopMusic(fadeSeconds?: number): void;
  setBusVolume(bus: AudioBus, volume: number): void;
  getBusVolume(bus: AudioBus): number;
  setMuted(muted: boolean): void;
  readonly muted: boolean;
  /** Keeps spatial sounds oriented to the camera. */
  setListener(position: Vec3, yaw: number): void;
  stopAll(): void;
}

// ───────────────────────────── Settings & profile ─────────────────────────────

export interface EngineSettings {
  /** 0 = uncapped (display refresh rate). */
  fpsCap: 0 | 30 | 45 | 60;
  adaptiveQuality: boolean;
  audio: { master: number; music: number; sfx: number; ui: number; voice: number; muted: boolean };
}

export type QualityPreference = 'auto' | QualityTier;
export type UiScale = 'small' | 'normal' | 'large';

export interface PlayerSettings {
  quality: QualityPreference;
  reducedMotion: boolean;
  uiScale: UiScale;
}

export type GameSettings = PlayerSettings & EngineSettings;

export interface SettingsPatch extends Partial<PlayerSettings> {
  fpsCap?: EngineSettings['fpsCap'];
  adaptiveQuality?: boolean;
  audio?: Partial<EngineSettings['audio']>;
}

/** The single owner of player-facing settings. Applies graphics/audio changes live and persists them locally. */
export interface ISettingsService {
  readonly values: Readonly<GameSettings>;
  update(patch: SettingsPatch): void;
  /** Persists the current values to this device. Returns false when browser storage is unavailable. */
  persist(): boolean;
}
