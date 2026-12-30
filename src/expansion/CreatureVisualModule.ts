import * as THREE from 'three';
import type { FrameInfo, GameContext, GameModule } from '@/shared/contracts/module';
import { Tokens } from '@/shared/tokens';
import { CivilizationWorldToken } from '@/civilization/FoundationCivilizationModule';
import type { WorldSystem } from '@/civilization/world';
import type { Villager } from '@/civilization/types';
import { lookFor } from '@/revival/look';
import type { PlayerAvatar } from '@/player/PlayerAvatar';
import { faceProfileFor, isPresetId } from '@/character/presets';
import { villagerAppearance, villagerExpression } from '@/character/villagerLook';
import { DIALOGUE_CHARS_PER_SECOND, expressionForDialogue, speechDuration } from '@/character/dialogueFace';
import type { AnimalView } from '@/civilization/wildlife';
import { createAvatar } from '@/character/avatarFactory';
import { buildFarProxy, type FarProxy } from '@/character/farProxy';
import { GlbCharacterBody } from '@/character/glb/GlbCharacterBody';

interface ActorVisual {
  group: THREE.Group;
  target: THREE.Vector3;
  heading: number;
  phase: number;
  legs: THREE.Object3D[];
  last: THREE.Vector3;
  speed: number;
  /** Present for villagers drawn with the character system (otherwise the simple fallback figure is used). */
  avatar?: PlayerAvatar;
  /** Baked stand-in drawn instead of the avatar at the far level of detail. */
  far?: FarProxy;
  /** Measured movement speed in units per second (the animation follows this, `speed` is the legacy gait driver). */
  moveSpeed: number;
  animSpeed: number;
  /** Time until which a gift reaction overrides the need-driven expression. */
  happyUntil: number;
  /** Time until which a spoken dialogue line keeps its own expression (the need-driven face waits). */
  speakUntil: number;
}

/** Above this many character-system villagers in range the rest use the cheap fallback figure (draw-call guard). */
export const MAX_AVATAR_VILLAGERS = 40;

/** Procedural in-world villagers and wildlife; the simulation remains authoritative and saveable. */
export class CreatureVisualModule implements GameModule {
  readonly id = 'creature-visuals';
  readonly dependsOn = ['civilization', 'world', 'player', 'game'] as const;
  readonly optional = true;
  private ctx!: GameContext;
  private readonly root = new THREE.Group();
  private readonly villagers = new Map<string, ActorVisual>();
  private readonly animals = new Map<string, ActorVisual>();
  private refresh = 0;
  private clock = 0;
  private off: (() => void) | undefined;
  private offSpoke: (() => void) | undefined;

  init(ctx: GameContext): void {
    this.ctx = ctx;
    ctx.render.scene.add(this.root);
    // A gift makes the villager smile for a few seconds. Cosmetic only: simulation and quests are untouched.
    const bus = ctx.events as unknown as { on: (t: string, h: (p: { id?: string }) => void) => () => void };
    this.off = bus.on('villager:gifted', ({ id }) => {
      const visual = id ? this.villagers.get(id) : undefined;
      if (!visual?.avatar) return;
      visual.happyUntil = this.clock + 3;
      visual.avatar.setExpression('happy', 1, 3);
    });
    // Dialogue drives the mouth (lip-sync) and a matching expression for the length of the spoken line.
    this.offSpoke = ctx.events.on('npc:spoke', ({ id, text, topic, bond }) => {
      const visual = this.villagers.get(id);
      if (!visual?.avatar || !visual.avatar.group.visible) return;
      const seconds = speechDuration(text);
      if (seconds <= 0) return;
      visual.avatar.face.speak(text, DIALOGUE_CHARS_PER_SECOND);
      visual.speakUntil = this.clock + seconds + 0.4;
      const ex = expressionForDialogue(topic, bond);
      if (ex) visual.avatar.setExpression(ex.name, ex.intensity, seconds + 0.4);
    });
  }

  update(frame: FrameInfo): void {
    if (this.ctx.services.get(Tokens.Game).phase !== 'playing') {
      this.root.visible = false;
      return;
    }
    this.root.visible = true;
    const world = this.ctx.services.get(CivilizationWorldToken) as WorldSystem;
    const player = this.ctx.services.get(Tokens.Player).position;
    this.refresh += frame.realDt;
    if (this.refresh >= 0.3) {
      const interval = this.refresh;
      this.refresh = 0;
      this.syncVillagers(world, player.x, player.z, interval);
      this.syncAnimals(world, world.wildlife.viewsNear(player, 105), player.x, player.z, interval);
    }
    const dt = Math.min(frame.realDt, 0.05);
    this.clock += frame.realDt;
    for (const visual of [...this.villagers.values(), ...this.animals.values()]) {
      const delta = visual.target.clone().sub(visual.group.position);
      const distance = delta.length();
      if (distance > 0.001) {
        const direction = Math.atan2(delta.x, delta.z);
        visual.heading = lerpAngle(visual.heading, direction, Math.min(1, dt * 5));
        visual.group.rotation.y = visual.heading;
        visual.group.position.addScaledVector(delta, Math.min(1, dt * 4.5));
      }
      visual.phase += dt * (2.2 + visual.speed * 3.6);
      const swing = Math.sin(visual.phase) * Math.min(0.55, visual.speed * 0.32);
      visual.legs.forEach((leg, i) => { leg.rotation.x = i % 2 === 0 ? swing : -swing; });
    }
    const camera = this.ctx.render.camera.position;
    for (const visual of this.villagers.values()) if (visual.avatar) this.animateAvatar(visual, dt, camera);
  }

  /** Level of detail, culling and animation for a character-system villager. */
  private animateAvatar(visual: ActorVisual, dt: number, camera: THREE.Vector3): void {
    const avatar = visual.avatar;
    if (!avatar) return;
    const selection = avatar.updateLod(visual.group.position.distanceTo(camera));
    visual.animSpeed += (visual.moveSpeed - visual.animSpeed) * Math.min(1, dt * 6);
    // GLB bodies are skinned meshes that cannot be baked this way, so they keep their own rendering.
    const distant = selection.lod === 2 && !(avatar instanceof GlbCharacterBody);
    if (distant && !visual.far && !selection.culled) {
      visual.far = buildFarProxy(avatar.group, avatar.legPivots);
      visual.group.add(visual.far.group);
    }
    avatar.group.visible = !selection.culled && !distant;
    if (visual.far) visual.far.group.visible = !selection.culled && distant;
    if (selection.culled) return;
    if (distant && visual.far) {
      const swing = Math.sin(visual.phase) * Math.min(0.55, visual.animSpeed * 0.32);
      visual.far.legs[0].rotation.x = swing;
      visual.far.legs[1].rotation.x = -swing;
      return;
    }
    avatar.animate(dt, visual.animSpeed, true, false);
  }

  private syncVillagers(world: WorldSystem, x: number, z: number, dt: number): void {
    const live = new Set<string>();
    for (const villager of world.civ.villagers.list()) {
      if (Math.hypot(villager.position.x - x, villager.position.z - z) > 92) continue;
      live.add(villager.id);
      let visual = this.villagers.get(villager.id);
      if (!visual) {
        visual = makeHumanoid(villager, [...this.villagers.values()].filter((v) => v.avatar).length < MAX_AVATAR_VILLAGERS);
        this.villagers.set(villager.id, visual);
        this.root.add(visual.group);
      }
      this.setTarget(visual, villager.position, dt);
      if (visual.avatar && this.clock >= visual.happyUntil && this.clock >= visual.speakUntil) {
        const ex = villagerExpression(villager.needs, villager.activity?.type);
        if (ex) visual.avatar.setExpression(ex.name, ex.intensity, 0.7);
      }
      const target = villager.activity?.target;
      if (target) visual.speed = Math.min(2.5, Math.hypot(target.x - villager.position.x, target.z - villager.position.z) > 0.8 ? 1.3 : 0.15);
      else visual.speed = villager.activity?.type === 'idle' ? 0.05 : 0.18;
    }
    for (const [id, visual] of this.villagers) if (!live.has(id)) { this.root.remove(visual.group); visual.far?.dispose(); disposeActor(visual.group, visual.avatar); this.villagers.delete(id); }
  }

  private syncAnimals(world: WorldSystem, views: AnimalView[], x: number, z: number, dt: number): void {
    const live = new Set<string>();
    for (const animal of views) {
      if (Math.hypot(animal.position.x - x, animal.position.z - z) > 105) continue;
      live.add(animal.id);
      let visual = this.animals.get(animal.id);
      if (!visual) {
        const species = world.wildlife.sp(animal.species);
        visual = makeAnimal(animal, species.name, species.diet);
        this.animals.set(animal.id, visual);
        this.root.add(visual.group);
      }
      this.setTarget(visual, animal.position, dt);
      visual.heading = lerpAngle(visual.heading, animal.heading, 0.32);
      visual.speed = animal.state === 'flee' || animal.state === 'hunt' || animal.state === 'migrate' ? 2.1 : animal.state === 'graze' || animal.state === 'drink' ? 0.35 : 0.08;
      visual.group.scale.setScalar(animal.scale);
    }
    for (const [id, visual] of this.animals) if (!live.has(id)) { this.root.remove(visual.group); disposeActor(visual.group); this.animals.delete(id); }
  }

  private setTarget(visual: ActorVisual, pos: { x: number; y: number; z: number }, dt: number): void {
    const next = new THREE.Vector3(pos.x, pos.y, pos.z);
    const distance = visual.last.distanceTo(next);
    visual.speed = Math.min(3, distance / Math.max(0.05, dt));
    visual.moveSpeed = Math.min(8, distance / Math.max(0.05, dt));
    visual.last.copy(next);
    visual.target.copy(next);
  }

  dispose(): void {
    this.off?.(); this.offSpoke?.();
    this.ctx.render.scene.remove(this.root);
    for (const visual of [...this.villagers.values(), ...this.animals.values()]) { visual.far?.dispose(); disposeActor(visual.group, visual.avatar); }
    this.villagers.clear(); this.animals.clear();
  }
}

/** Villager figure: the character system when allowed and available, the simple procedural figure otherwise. */
function makeHumanoid(v: Villager, allowAvatar = true): ActorVisual {
  if (allowAvatar) {
    try {
      const avatar = createAvatar();
      avatar.setAppearance(villagerAppearance({ id: v.id, name: v.name, storyId: v.storyId, look: lookFor(v.storyId) }));
      if (v.storyId && isPresetId(v.storyId)) avatar.setFaceProfile(faceProfileFor(v.storyId));
      const group = new THREE.Group();
      // The character system faces -Z, this module drives rotation.y towards +Z.
      avatar.group.rotation.y = Math.PI;
      group.add(avatar.group);
      const visual = actor(group, v.position, []);
      visual.avatar = avatar;
      return visual;
    } catch {
      /* fall through to the simple figure */
    }
  }
  return makeSimpleHumanoid(v);
}

function makeSimpleHumanoid(v: Villager): ActorVisual {
  const group = new THREE.Group();
  const seed = hash(v.id);
  const look = lookFor(v.storyId);
  const tunic = new THREE.MeshStandardMaterial({ color: look ? look.outfit : [0x9a5434, 0x557b78, 0x887044, 0x6b638f, 0x8a5d6c][seed % 5], roughness: 0.92 });
  const skin = new THREE.MeshStandardMaterial({ color: look ? look.skin : 0xc9906a, roughness: 0.95 });
  const hair = new THREE.MeshStandardMaterial({ color: look ? look.hair : [0x33261f, 0x5b4030, 0x1d2429][(seed >>> 3) % 3], roughness: 1 });
  const trim = new THREE.MeshStandardMaterial({ color: look ? look.accent : 0x887044, roughness: 0.9 });
  const b = look?.build ?? 1;
  addMesh(group, new THREE.BoxGeometry(0.5 * b, 0.67, 0.3 * b), tunic, 0, 1.0, 0);
  if (look) addMesh(group, new THREE.BoxGeometry(0.52 * b, 0.08, 0.32 * b), trim, 0, 0.72, 0);
  addMesh(group, new THREE.IcosahedronGeometry(0.19, 1), skin, 0, 1.55, 0);
  const style = look?.hairStyle ?? 'short';
  if (style !== 'bald') addMesh(group, new THREE.BoxGeometry(0.38, style === 'cropped' ? 0.08 : 0.13, 0.36), hair, 0, 1.71, 0);
  if (style === 'long' || style === 'tied') addMesh(group, new THREE.BoxGeometry(0.3, 0.3, 0.1), hair, 0, 1.5, 0.17);
  if (style === 'curly') addMesh(group, new THREE.IcosahedronGeometry(0.24, 0), hair, 0, 1.68, 0);
  const legs: THREE.Object3D[] = [];
  for (const side of [-1, 1]) {
    const leg = addMesh(group, new THREE.BoxGeometry(0.19, 0.62, 0.2), look ? trim : hair, side * 0.13, 0.48, 0);
    leg.geometry.translate(0, -0.31, 0); leg.position.y = 0.78; legs.push(leg);
    const arm = addMesh(group, new THREE.BoxGeometry(0.14, 0.58, 0.15), skin, side * 0.34, 1.05, 0);
    arm.rotation.z = side * -0.08;
  }
  if (look) group.scale.setScalar(look.height);
  return actor(group, v.position, legs);
}

function makeAnimal(view: AnimalView, speciesName: string, diet: string): ActorVisual {
  const group = new THREE.Group();
  const seed = hash(view.species);
  const base = diet === 'carnivore' ? 0x8b6651 : diet === 'aquatic' ? 0x769aa2 : [0x8e7954, 0x77785b, 0x9b8b70, 0x6f7773][seed % 4];
  const coat = new THREE.MeshStandardMaterial({ color: base, roughness: 0.98 });
  const dark = new THREE.MeshStandardMaterial({ color: 0x36302a, roughness: 0.96 });
  addMesh(group, new THREE.SphereGeometry(0.56, 10, 7), coat, 0, 0.78, 0);
  addMesh(group, new THREE.SphereGeometry(0.28, 8, 6), coat, 0, 1.04, -0.48);
  addMesh(group, new THREE.SphereGeometry(0.055, 6, 5), dark, -0.17, 1.09, -0.7);
  addMesh(group, new THREE.SphereGeometry(0.055, 6, 5), dark, 0.17, 1.09, -0.7);
  if (diet !== 'aquatic' && diet !== 'carnivore' && seed % 3 === 0) {
    for (const side of [-1, 1]) { const horn = addMesh(group, new THREE.ConeGeometry(0.07, 0.42, 5), dark, side * 0.2, 1.38, -0.42); horn.rotation.z = side * 0.22; }
  }
  const legs: THREE.Object3D[] = [];
  for (const x of [-0.3, 0.3]) for (const z of [-0.33, 0.33]) {
    const leg = addMesh(group, new THREE.CylinderGeometry(0.075, 0.09, 0.56, 6), dark, x, 0.36, z);
    leg.geometry.translate(0, -0.28, 0); leg.position.y = 0.58; legs.push(leg);
  }
  const tail = addMesh(group, new THREE.ConeGeometry(0.09, 0.42, 5), coat, 0, 0.9, 0.62); tail.rotation.x = Math.PI / 2;
  group.userData.speciesName = speciesName;
  return actor(group, view.position, legs);
}

function actor(group: THREE.Group, pos: { x: number; y: number; z: number }, legs: THREE.Object3D[]): ActorVisual {
  const p = new THREE.Vector3(pos.x, pos.y, pos.z); group.position.copy(p);
  return { group, target: p.clone(), last: p.clone(), heading: 0, phase: 0, legs, speed: 0, moveSpeed: 0, animSpeed: 0, happyUntil: 0, speakUntil: 0 };
}
function addMesh(group: THREE.Group, geometry: THREE.BufferGeometry, material: THREE.Material, x: number, y: number, z: number): THREE.Mesh {
  const mesh = new THREE.Mesh(geometry, material); mesh.position.set(x, y, z); mesh.castShadow = true; mesh.receiveShadow = true; group.add(mesh); return mesh;
}
function disposeActor(group: THREE.Group, avatar?: PlayerAvatar): void {
  if (avatar) { avatar.dispose(); return; } // shared geometry and materials are released by reference count
  group.traverse((node: THREE.Object3D) => { if (node instanceof THREE.Mesh) { node.geometry.dispose(); const mats = Array.isArray(node.material) ? node.material : [node.material]; for (const m of mats) m.dispose(); } });
}
function hash(value: string): number { let h = 2166136261; for (let i = 0; i < value.length; i++) h = Math.imul(h ^ value.charCodeAt(i), 16777619); return h >>> 0; }
function lerpAngle(a: number, b: number, t: number): number { let d = (b - a + Math.PI) % (Math.PI * 2) - Math.PI; if (d < -Math.PI) d += Math.PI * 2; return a + d * t; }
