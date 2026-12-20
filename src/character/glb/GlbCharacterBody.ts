import * as THREE from 'three';
import { PlayerAvatar, type PlayerAvatarOptions, type HeldItem } from '@/player/PlayerAvatar';
import type { AnimInput, ActionState, LocomotionState, Pose } from '@/character/animation';
import type { CharacterAppearance } from '@/character/appearance';
import { instantiateGlbCharacter, loadGlbCharacterAssets, type GlbCharacterAssets } from './GlbAssets';

/** Locomotion state -> clip name in the CC0 KayKit animation set. Swim, dive and climb have no clip in the pack. */
const LOCOMOTION_CLIPS: Record<LocomotionState, { clip: string; loop: boolean }> = {
  idle: { clip: 'Idle_A', loop: true },
  walk: { clip: 'Walking_A', loop: true },
  run: { clip: 'Running_A', loop: true },
  sprint: { clip: 'Running_B', loop: true },
  jump: { clip: 'Jump_Idle', loop: true },
  fall: { clip: 'Jump_Idle', loop: true },
  crouch: { clip: 'Crouching', loop: true },
  crouchWalk: { clip: 'Sneaking', loop: true },
  climb: { clip: 'Crawling', loop: true },
  swim: { clip: 'Crawling', loop: true },
  dive: { clip: 'Crawling', loop: true },
  vault: { clip: 'Jump_Start', loop: false },
};

const ACTION_CLIPS: Record<ActionState, { clip: string; loop: boolean }> = {
  gather: { clip: 'PickUp', loop: false },
  craft: { clip: 'Working_A', loop: true },
  build: { clip: 'Hammering', loop: true },
  interact: { clip: 'Interact', loop: false },
  examine: { clip: 'Holding_A', loop: true },
  revive: { clip: 'Use_Item', loop: false },
  reaction: { clip: 'Hit_A', loop: false },
  death: { clip: 'Death_A', loop: false },
  recover: { clip: 'Lie_StandUp', loop: false },
  celebrate: { clip: 'Cheering', loop: true },
};

const TARGET_HEIGHT = 1.75;
const WALK_REF_SPEED = 1.6;
const RUN_REF_SPEED = 4.2;

type Loader = () => Promise<GlbCharacterAssets>;

/**
 * Rigged, skinned humanoid behind the same surface as {@link PlayerAvatar}. The procedural body keeps working as the
 * instant placeholder and as the permanent fallback if the model fails to load (offline cache miss, decode error, timeout).
 */
export class GlbCharacterBody extends PlayerAvatar {
  /** 'pending' while loading, 'ready' once the skinned body is shown, 'failed' when the procedural body stays. */
  glbState: 'pending' | 'ready' | 'failed' = 'pending';
  private assets: GlbCharacterAssets | null = null;
  private skinned: THREE.Object3D | null = null;
  private mixer: THREE.AnimationMixer | null = null;
  private readonly actions = new Map<string, THREE.AnimationAction>();
  private currentClip = '';
  private glbMaterials: { skin: THREE.MeshStandardMaterial; outfit: THREE.MeshStandardMaterial; trousers: THREE.MeshStandardMaterial } | null = null;
  private heldItem: HeldItem = 'none';
  private farAccum = 0;

  constructor(options: PlayerAvatarOptions = {}, loader: Loader = () => loadGlbCharacterAssets()) {
    super(options);
    void this.attach(loader);
  }

  private async attach(loader: Loader): Promise<void> {
    try {
      const assets = await loader();
      if (this.disposed) return;
      this.assets = assets;
      this.show(assets);
      this.glbState = 'ready';
    } catch {
      this.glbState = 'failed'; // the procedural avatar simply stays
    }
  }

  private show(assets: GlbCharacterAssets): void {
    const body = instantiateGlbCharacter(assets);
    const box = new THREE.Box3().setFromObject(body);
    const height = Math.max(0.01, box.max.y - box.min.y);
    body.scale.setScalar(TARGET_HEIGHT / height);
    body.position.y = -box.min.y * body.scale.y;

    const skin = new THREE.MeshStandardMaterial({ roughness: 0.62, metalness: 0 });
    const outfit = new THREE.MeshStandardMaterial({ roughness: 0.85, metalness: 0 });
    const trousers = new THREE.MeshStandardMaterial({ roughness: 0.9, metalness: 0 });
    body.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (!mesh.isMesh) return;
      mesh.castShadow = true;
      mesh.frustumCulled = false; // skinned bounds are not tracked per frame
      mesh.material = /Body$/.test(mesh.name) ? outfit : /Leg/.test(mesh.name) ? trousers : skin;
    });
    this.glbMaterials = { skin, outfit, trousers };
    this.syncColors();

    this.pivot.visible = false; // hides the procedural body, head and face
    this.group.add(body);
    this.skinned = body;
    this.mixer = new THREE.AnimationMixer(body);
    this.attachSockets(body);
    this.play('Idle_A', true, 0);
  }

  /** Held items, carried crate and backpack follow bones instead of the hidden procedural rig. */
  private attachSockets(body: THREE.Object3D): void {
    const bone = (name: string): THREE.Object3D | null => body.getObjectByName(name) ?? null;
    const hand = bone('hand.r');
    if (hand) { hand.add(this.hand); this.hand.position.set(0, 0.05, 0); this.hand.rotation.set(0, 0, 0); this.hand.scale.setScalar(1 / body.scale.y); }
    const chest = bone('chest');
    if (chest) {
      chest.add(this.carryCrate); this.carryCrate.position.set(0, 0.15, 0.35); this.carryCrate.rotation.set(0, 0, 0); this.carryCrate.scale.setScalar(1 / body.scale.y);
      chest.add(this.pack); this.pack.position.set(0, 0.1, -0.3); this.pack.rotation.set(0, 0, 0); this.pack.scale.setScalar(1 / body.scale.y);
    }
  }

  private syncColors(): void {
    const m = this.glbMaterials; if (!m) return;
    const skin = this.skinMats[0]?.color; const outfit = this.outfitMaterials[0]?.color;
    if (skin) m.skin.color.copy(skin);
    if (outfit) { m.outfit.color.copy(outfit); m.trousers.color.copy(outfit).multiplyScalar(0.55); }
  }

  override setAppearance(a: CharacterAppearance): void;
  override setAppearance(skin: number, hair: number): void;
  override setAppearance(a: CharacterAppearance | number, hair?: number): void {
    if (typeof a === 'number') super.setAppearance(a, hair ?? 0); else super.setAppearance(a);
    this.syncColors();
  }

  override setOutfitColor(color: number): void { super.setOutfitColor(color); this.syncColors(); }

  override setHeld(item: HeldItem): void { this.heldItem = item; super.setHeld(item); }

  override applyPose(p: Readonly<Pose>): void { if (this.glbState !== 'ready') super.applyPose(p); }

  override step(dt: number, input: AnimInput): void {
    if (this.glbState !== 'ready' || !this.mixer) { super.step(dt, input); return; }
    if (this.disposed) return;
    let d = dt;
    if (this.lodLevel >= 2) { this.farAccum += dt; if (this.farAccum < 0.1) return; d = this.farAccum; this.farAccum = 0; }
    this.anim.update(d, input); // keeps the shared locomotion/action state machine authoritative
    this.selectClip(input);
    this.mixer.update(d);
    if (this.lodLevel < 2) this.applyFace(this.face.update(d, { action: this.anim.action?.state ?? null, submerged: input.diving }));
  }

  private selectClip(input: AnimInput): void {
    const action = this.anim.action?.state;
    if (action) {
      let entry = ACTION_CLIPS[action];
      if (action === 'gather') entry = this.heldItem === 'axe' ? { clip: 'Chop', loop: false } : this.heldItem === 'pickaxe' ? { clip: 'Pickaxing', loop: false } : entry;
      this.play(entry.clip, entry.loop, 0.15);
      return;
    }
    const loco = this.anim.locomotion;
    const entry = LOCOMOTION_CLIPS[loco];
    const refSpeed = loco === 'walk' || loco === 'crouchWalk' ? WALK_REF_SPEED : RUN_REF_SPEED;
    const scale = loco === 'walk' || loco === 'crouchWalk' || loco === 'run' || loco === 'sprint' ? THREE.MathUtils.clamp(input.speed / refSpeed, 0.6, 1.7) : 1;
    this.play(entry.clip, entry.loop, 0.2, scale);
  }

  private play(name: string, loop: boolean, fade: number, timeScale = 1): void {
    if (!this.mixer || !this.assets) return;
    let action = this.actions.get(name);
    if (!action) {
      const clip = this.assets.clips.get(name) ?? this.assets.clips.get('Idle_A');
      if (!clip) return;
      action = this.mixer.clipAction(clip);
      this.actions.set(name, action);
    }
    action.setLoop(loop ? THREE.LoopRepeat : THREE.LoopOnce, Infinity);
    action.clampWhenFinished = !loop;
    action.timeScale = timeScale;
    if (this.currentClip === name) return;
    const prev = this.actions.get(this.currentClip);
    action.reset().enabled = true;
    action.setEffectiveWeight(1).play();
    if (prev && fade > 0) prev.crossFadeTo(action, fade, false); else prev?.stop();
    this.currentClip = name;
  }

  override petrify(tint: number, moss = 0): THREE.MeshStandardMaterial {
    const stone = super.petrify(tint, moss); // swaps every mesh under `group`, including the skinned body
    this.mixer?.stopAllAction(); // a statue holds still
    return stone;
  }

  override dispose(): void {
    this.mixer?.stopAllAction();
    if (this.skinned) this.mixer?.uncacheRoot(this.skinned);
    if (this.glbMaterials) { this.glbMaterials.skin.dispose(); this.glbMaterials.outfit.dispose(); this.glbMaterials.trousers.dispose(); }
    super.dispose();
  }
}
