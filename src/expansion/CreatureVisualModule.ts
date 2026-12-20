import * as THREE from 'three';
import type { FrameInfo, GameContext, GameModule } from '@/shared/contracts/module';
import { Tokens } from '@/shared/tokens';
import { CivilizationWorldToken } from '@/civilization/FoundationCivilizationModule';
import type { WorldSystem } from '@/civilization/world';
import type { Villager } from '@/civilization/types';
import { lookFor } from '@/revival/look';
import { PlayerAvatar } from '@/player/PlayerAvatar';
import { appearanceFromSeed, EYE_COLORS, HAIR_COLORS, SKIN_TONES } from '@/character/appearance';
import type { CharacterAppearance, OutfitStyle } from '@/character/appearance';
import type { AnimalView } from '@/civilization/wildlife';

interface ActorVisual {
  group: THREE.Group;
  target: THREE.Vector3;
  heading: number;
  phase: number;
  legs: THREE.Object3D[];
  last: THREE.Vector3;
  speed: number;
  animate?: (dt: number, speed: number) => void;
  dispose?: () => void;
}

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

  init(ctx: GameContext): void { this.ctx = ctx; ctx.render.scene.add(this.root); }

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
      if (visual.animate) visual.animate(dt, visual.speed);
      else visual.legs.forEach((leg, i) => { leg.rotation.x = i % 2 === 0 ? swing : -swing; });
    }
  }

  private syncVillagers(world: WorldSystem, x: number, z: number, dt: number): void {
    const live = new Set<string>();
    for (const villager of world.civ.villagers.list()) {
      if (Math.hypot(villager.position.x - x, villager.position.z - z) > 92) continue;
      live.add(villager.id);
      let visual = this.villagers.get(villager.id);
      if (!visual) {
        visual = makeHumanoid(villager);
        this.villagers.set(villager.id, visual);
        this.root.add(visual.group);
      }
      this.setTarget(visual, villager.position, dt);
      const target = villager.activity?.target;
      if (target) visual.speed = Math.min(2.5, Math.hypot(target.x - villager.position.x, target.z - villager.position.z) > 0.8 ? 1.3 : 0.15);
      else visual.speed = villager.activity?.type === 'idle' ? 0.05 : 0.18;
    }
    for (const [id, visual] of this.villagers) if (!live.has(id)) { this.root.remove(visual.group); disposeActor(visual); this.villagers.delete(id); }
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
    for (const [id, visual] of this.animals) if (!live.has(id)) { this.root.remove(visual.group); disposeActor(visual); this.animals.delete(id); }
  }

  private setTarget(visual: ActorVisual, pos: { x: number; y: number; z: number }, dt: number): void {
    const next = new THREE.Vector3(pos.x, pos.y, pos.z);
    const distance = visual.last.distanceTo(next);
    visual.speed = Math.min(3, distance / Math.max(0.05, dt));
    visual.last.copy(next);
    visual.target.copy(next);
  }

  dispose(): void {
    this.ctx.render.scene.remove(this.root);
    for (const visual of [...this.villagers.values(), ...this.animals.values()]) disposeActor(visual);
    this.villagers.clear(); this.animals.clear();
  }
}

function makeHumanoid(v: Villager): ActorVisual {
  const seed = hash(v.id);
  const look = lookFor(v.storyId);
  if (look) return makeNamedHumanoid(v, look, seed);
  const group = new THREE.Group();
  const tunic = new THREE.MeshStandardMaterial({ color: [0x9a5434, 0x557b78, 0x887044, 0x6b638f, 0x8a5d6c][seed % 5] ?? 0x9a5434, roughness: 0.92 });
  const skin = new THREE.MeshStandardMaterial({ color: 0xc9906a, roughness: 0.95 });
  const hair = new THREE.MeshStandardMaterial({ color: [0x33261f, 0x5b4030, 0x1d2429][(seed >>> 3) % 3] ?? 0x33261f, roughness: 1 });
  const trim = new THREE.MeshStandardMaterial({ color: 0x887044, roughness: 0.9 });
  addMesh(group, new THREE.BoxGeometry(0.5, 0.67, 0.3), tunic, 0, 1.0, 0);
  addMesh(group, new THREE.BoxGeometry(0.52, 0.08, 0.32), trim, 0, 0.72, 0);
  addMesh(group, new THREE.IcosahedronGeometry(0.19, 1), skin, 0, 1.55, 0);
  const style = (['short', 'long', 'tied', 'cropped', 'curly', 'bald'] as const)[(seed >>> 7) % 6] ?? 'short';
  if (style !== 'bald') addMesh(group, new THREE.BoxGeometry(0.38, style === 'cropped' ? 0.08 : 0.13, 0.36), hair, 0, 1.71, 0);
  if (style === 'long' || style === 'tied') addMesh(group, new THREE.BoxGeometry(0.3, 0.3, 0.1), hair, 0, 1.5, 0.17);
  if (style === 'curly') addMesh(group, new THREE.IcosahedronGeometry(0.24, 0), hair, 0, 1.68, 0);
  const legs: THREE.Object3D[] = [];
  for (const side of [-1, 1]) {
    const leg = addMesh(group, new THREE.BoxGeometry(0.19, 0.62, 0.2), trim, side * 0.13, 0.48, 0);
    leg.geometry.translate(0, -0.31, 0); leg.position.y = 0.78; legs.push(leg);
    const arm = addMesh(group, new THREE.BoxGeometry(0.14, 0.58, 0.15), skin, side * 0.34, 1.05, 0);
    arm.rotation.z = side * -0.08;
  }
  return actor(group, v.position, legs);
}


/** Named revived survivors use the same articulated, customisable avatar system as the player. */
function makeNamedHumanoid(v: Villager, look: NonNullable<ReturnType<typeof lookFor>>, seed: number): ActorVisual {
  const avatar = new PlayerAvatar();
  const generated = appearanceFromSeed(seed, v.name);
  const appearance: CharacterAppearance = {
    ...generated,
    skinTone: nearestPaletteIndex(look.skin, SKIN_TONES),
    hairColor: nearestPaletteIndex(look.hair, HAIR_COLORS),
    eyeColor: seed % EYE_COLORS.length,
    hairStyle: look.hairStyle === 'curly' ? 'short' : look.hairStyle,
    height: look.height,
    build: look.build,
    outfitColor: look.outfit,
    outfit: outfitForJob(v.job),
    backpack: seed % 3 !== 0,
  };
  avatar.setAppearance(appearance);
  avatar.setFacePreset(seed % 3 === 0 ? 'round' : seed % 3 === 1 ? 'classic' : 'angular');
  const visual = actor(avatar.group, v.position, []);
  visual.animate = (dt, speed) => avatar.animate(dt, speed, true, false);
  visual.dispose = () => avatar.dispose();
  visual.group.userData.villagerName = v.name;
  visual.group.userData.villagerJob = v.job;
  return visual;
}

function nearestPaletteIndex(color: number, palette: readonly number[]): number {
  const r = (color >> 16) & 255;
  const g = (color >> 8) & 255;
  const b = color & 255;
  let best = 0;
  let bestDistance = Number.POSITIVE_INFINITY;
  for (let i = 0; i < palette.length; i++) {
    const candidate = palette[i] ?? 0;
    const dr = r - ((candidate >> 16) & 255);
    const dg = g - ((candidate >> 8) & 255);
    const db = b - (candidate & 255);
    const distance = dr * dr + dg * dg + db * db;
    if (distance < bestDistance) { bestDistance = distance; best = i; }
  }
  return best;
}

function outfitForJob(job: Villager['job']): OutfitStyle {
  if (job === 'builder' || job === 'craftsman') return 'smith';
  if (job === 'healer') return 'scholar';
  if (job === 'hunter') return 'ranger';
  return 'field';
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
  return { group, target: p.clone(), last: p.clone(), heading: 0, phase: 0, legs, speed: 0 };
}
function addMesh(group: THREE.Group, geometry: THREE.BufferGeometry, material: THREE.Material, x: number, y: number, z: number): THREE.Mesh {
  const mesh = new THREE.Mesh(geometry, material); mesh.position.set(x, y, z); mesh.castShadow = true; mesh.receiveShadow = true; group.add(mesh); return mesh;
}
function disposeActor(visual: ActorVisual): void {
  if (visual.dispose) { visual.dispose(); return; }
  visual.group.traverse((node: THREE.Object3D) => { if (node instanceof THREE.Mesh) { node.geometry.dispose(); const mats = Array.isArray(node.material) ? node.material : [node.material]; for (const m of mats) m.dispose(); } });
}
function hash(value: string): number { let h = 2166136261; for (let i = 0; i < value.length; i++) h = Math.imul(h ^ value.charCodeAt(i), 16777619); return h >>> 0; }
function lerpAngle(a: number, b: number, t: number): number { let d = (b - a + Math.PI) % (Math.PI * 2) - Math.PI; if (d < -Math.PI) d += Math.PI * 2; return a + d * t; }
