import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { KTX2Loader } from 'three/examples/jsm/loaders/KTX2Loader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js';

/**
 * Lazy, cached loader for the rigged humanoid base (KayKit Mannequin_Medium + Character Animations, CC0).
 * Every failure (network, decode, timeout) rejects once and the rejection is cached, so callers fall back to the
 * procedural avatar and nobody retries in a loop. See ASSET_LICENSES.md for the source and license.
 */
export interface GlbCharacterAssets {
  /** Template skinned model; never added to a scene. Use {@link instantiateGlbCharacter}. */
  readonly model: THREE.Object3D;
  /** Animation clips by name, already stripped of tracks that target bones the mannequin does not have. */
  readonly clips: ReadonlyMap<string, THREE.AnimationClip>;
}

export interface GlbLoadOptions {
  baseUrl?: string;
  timeoutMs?: number;
  /** Test seam: replaces the network loader. Must resolve a parsed glTF for the given URL. */
  loadGltf?: (url: string) => Promise<{ scene: THREE.Object3D; animations: THREE.AnimationClip[] }>;
}

export const GLB_MODEL_FILE = 'mannequin_medium.glb';
export const GLB_ANIMATION_FILES = ['anim_general.glb', 'anim_movement_basic.glb', 'anim_movement_advanced.glb', 'anim_tools.glb', 'anim_simulation.glb'] as const;

let cache: Promise<GlbCharacterAssets> | null = null;
let assetRenderer: THREE.WebGLRenderer | null = null;

/** KTX2 textures need the renderer to pick a GPU texture format. Called once by the game when the renderer exists. */
export function setGlbAssetRenderer(renderer: THREE.WebGLRenderer | null): void { assetRenderer = renderer; }

function defaultBase(): string {
  const base = (import.meta as { env?: { BASE_URL?: string } }).env?.BASE_URL ?? '/';
  return `${base}models/characters/`;
}

function withTimeout<T>(p: Promise<T>, ms: number, what: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const t = setTimeout(() => reject(new Error(`${what} timed out after ${ms} ms`)), ms);
    p.then((v) => { clearTimeout(t); resolve(v); }, (e) => { clearTimeout(t); reject(e instanceof Error ? e : new Error(String(e))); });
  });
}

export function loadGlbCharacterAssets(options: GlbLoadOptions = {}): Promise<GlbCharacterAssets> {
  if (cache) return cache;
  const base = options.baseUrl ?? defaultBase();
  const timeoutMs = options.timeoutMs ?? 12_000;
  cache = (async () => {
    try {
      return await loadFrom(base, options, timeoutMs, true); // Meshopt + KTX2 files
    } catch (compressedError) {
      // Fall back to the untouched originals (plain PNG textures, no decoders needed) before giving up.
      try { return await loadFrom(`${base}original/`, options, timeoutMs, false); } catch { throw compressedError; }
    }
  })();
  cache.catch(() => undefined); // the rejection is handled by callers; avoid an unhandled-rejection warning here
  return cache;
}

async function loadFrom(base: string, options: GlbLoadOptions, timeoutMs: number, compressed: boolean): Promise<GlbCharacterAssets> {
  const loader = new GLTFLoader();
  let ktx2: KTX2Loader | null = null;
  if (compressed) loader.setMeshoptDecoder(MeshoptDecoder); // geometry and animation are EXT_meshopt_compression
  if (compressed && !options.loadGltf && assetRenderer) {
    ktx2 = new KTX2Loader().setTranscoderPath(`${base.replace(/models\/characters\/$/, '')}basis/`).detectSupport(assetRenderer);
    loader.setKTX2Loader(ktx2); // textures are KHR_texture_basisu (KTX2); the transcoder loads only when a model needs it
  }
  const load = options.loadGltf ?? ((url: string) => loader.loadAsync(url));
  try {
    const [body, ...packs] = await withTimeout(Promise.all([GLB_MODEL_FILE, ...GLB_ANIMATION_FILES].map((f) => load(base + f))), timeoutMs, 'character assets');
    if (!body) throw new Error('character model missing');
    const bones = new Set<string>();
    body.scene.traverse((o) => { if ((o as THREE.Bone).isBone) bones.add(o.name); });
    if (bones.size < 10) throw new Error('character model has no usable skeleton');
    const clips = new Map<string, THREE.AnimationClip>();
    for (const pack of packs) {
      for (const clip of pack.animations) {
        if (clips.has(clip.name)) continue;
        const tracks = clip.tracks.filter((t) => bones.has(THREE.PropertyBinding.parseTrackName(t.name).nodeName));
        if (tracks.length === 0) continue;
        clips.set(clip.name, new THREE.AnimationClip(clip.name, clip.duration, tracks));
      }
    }
    if (!clips.has('Idle_A') || !clips.has('Walking_A')) throw new Error('character animation set incomplete');
    return { model: body.scene, clips } satisfies GlbCharacterAssets;
  } finally {
    ktx2?.dispose(); // transcoder workers are only needed while decoding
  }
}

/** Independent skinned copy that shares geometry and textures with the template. */
export function instantiateGlbCharacter(assets: GlbCharacterAssets): THREE.Object3D {
  return cloneSkinned(assets.model);
}

/** Test helper. */
export function resetGlbCharacterAssetCache(): void { cache = null; }
