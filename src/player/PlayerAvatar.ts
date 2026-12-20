import * as THREE from 'three';
import { AnimationController, IDLE_INPUT } from '@/character/animation';
import type { AnimInput, Pose } from '@/character/animation';
import { DEFAULT_APPEARANCE, EYE_COLORS, HAIR_COLORS, SKIN_TONES } from '@/character/appearance';
import type { CharacterAppearance } from '@/character/appearance';
import { FACE_EXPRESSION_POSES, sanitizeFaceExpression } from '@/character/face';
import type { FaceExpression } from '@/character/face';

export type HeldItem = 'none' | 'axe' | 'pickaxe' | 'spear' | 'hammer' | 'torch' | 'flask' | 'notebook';

/**
 * Original, asset-free survivor character with an articulated skeleton
 * (hips, knees, waist, shoulders, elbows, neck), customisable appearance,
 * held equipment and a procedural animation controller.
 */
export class PlayerAvatar {
  readonly group = new THREE.Group();
  readonly anim = new AnimationController();
  private readonly materials: THREE.Material[] = [];
  private readonly geometries: THREE.BufferGeometry[] = [];
  private readonly pivot = new THREE.Group();
  private readonly upper = new THREE.Group();
  private readonly upperInner = new THREE.Group();
  private readonly legL = new THREE.Group();
  private readonly legR = new THREE.Group();
  private readonly shinL = new THREE.Group();
  private readonly shinR = new THREE.Group();
  private readonly armL = new THREE.Group();
  private readonly armR = new THREE.Group();
  private readonly foreL = new THREE.Group();
  private readonly foreR = new THREE.Group();
  private readonly torso = new THREE.Group();
  private readonly head = new THREE.Group();
  private readonly hand = new THREE.Group();
  private readonly carryCrate = new THREE.Group();
  private readonly outfitMaterials: THREE.MeshStandardMaterial[] = [];
  private readonly skinMats: THREE.MeshStandardMaterial[] = [];
  private readonly hairMats: THREE.MeshStandardMaterial[] = [];
  private irisMat!: THREE.MeshStandardMaterial;
  private readonly eyeGroups: THREE.Group[] = [];
  private readonly browMeshes: THREE.Mesh[] = [];
  private mouthLine!: THREE.Mesh;
  private mouthOpen!: THREE.Mesh;
  private expression: FaceExpression | null = null;
  private expressionRemaining = 0;
  private faceEyeOpen = 1;
  private faceClock = 0;
  private nextBlinkAt = 2.6 + Math.random() * 1.1;
  private blinkRemaining = 0;
  private readonly hairExtras: Record<string, THREE.Group> = {};
  private hairBase = new THREE.Group();
  private readonly facial: Record<string, THREE.Group> = {};
  private readonly headwear: Record<string, THREE.Group> = {};
  private readonly outfitExtras: Record<string, THREE.Group> = {};
  private readonly pack = new THREE.Group();
  private readonly held: Record<string, THREE.Group> = {};
  private appearance: CharacterAppearance = { ...DEFAULT_APPEARANCE };
  private legacy: AnimInput = { ...IDLE_INPUT };

  constructor() {
    this.group.name = 'emberwake-player-avatar';
    this.group.add(this.pivot);
    this.pivot.position.y = 0.82;
    const body = new THREE.Group();
    body.position.y = -0.82;
    this.pivot.add(body);
    this.upper.position.y = 0.95;
    this.upperInner.position.y = -0.95;
    this.upper.add(this.upperInner);
    body.add(this.upper, this.legL, this.legR);
    this.upperInner.add(this.torso, this.head, this.armL, this.armR);

    const cloth = this.material(0x46534d, 0.93);
    const clothLight = this.material(0x68766b, 0.95);
    this.outfitMaterials.push(cloth, clothLight);
    const leather = this.material(0x392d24, 0.88);
    const leatherLight = this.material(0x72543a, 0.9);
    const skin = this.material(0xb98262, 0.92);
    const skinShade = this.material(0x956348, 0.96);
    this.skinMats.push(skin, skinShade);
    const hair = this.material(0x211d1a, 0.98);
    const hairLight = this.material(0x403128, 0.97);
    this.hairMats.push(hair, hairLight);
    const boot = this.material(0x292721, 0.9);
    const metal = this.material(0x858276, 0.58, 0.52);
    const eyeWhite = this.material(0xe8e0d4, 0.45);
    this.irisMat = this.material(0x25211e, 0.35);

    // Torso: shaped core, field jacket, collar and layered front panels.
    this.torso.position.y = 1.12;
    this.ellipsoid(this.torso, 0.245, 0.34, 0.145, 0, 0, 0, cloth, 20, 14);
    this.ellipsoid(this.torso, 0.278, 0.32, 0.16, 0, 0.015, 0.012, clothLight, 20, 14);
    this.box(this.torso, 0.095, 0.31, 0.018, -0.105, -0.005, -0.153, leather);
    this.box(this.torso, 0.095, 0.31, 0.018, 0.105, -0.005, -0.153, leather);
    this.box(this.torso, 0.12, 0.075, 0.025, -0.145, -0.115, -0.17, leatherLight);
    this.box(this.torso, 0.12, 0.075, 0.025, 0.145, -0.115, -0.17, leatherLight);
    this.box(this.torso, 0.23, 0.055, 0.035, 0, -0.245, -0.005, leather);
    this.box(this.torso, 0.075, 0.065, 0.035, 0, -0.245, -0.028, metal);
    this.box(this.torso, 0.24, 0.12, 0.03, 0, 0.265, -0.018, cloth);
    this.ellipsoid(this.torso, 0.09, 0.055, 0.045, 0, 0.305, -0.03, leatherLight, 14, 10);
    this.ellipsoid(this.torso, 0.13, 0.075, 0.16, -0.245, 0.235, 0, leatherLight, 14, 10);
    this.ellipsoid(this.torso, 0.13, 0.075, 0.16, 0.245, 0.235, 0, leatherLight, 14, 10);
    this.box(this.torso, 0.028, 0.27, 0.014, -0.205, 0.015, -0.171, leatherLight);
    this.box(this.torso, 0.028, 0.27, 0.014, 0.205, 0.015, -0.171, leatherLight);
    this.box(this.torso, 0.13, 0.16, 0.085, -0.32, -0.12, 0.02, leather);
    this.box(this.torso, 0.14, 0.035, 0.09, -0.32, -0.045, 0.02, leatherLight);
    for (const x of [-0.205, 0.205]) {
      this.ellipsoid(this.torso, 0.018, 0.018, 0.012, x, 0.12, -0.184, metal, 8, 6);
      this.ellipsoid(this.torso, 0.018, 0.018, 0.012, x, -0.02, -0.184, metal, 8, 6);
    }
    this.capsule(this.torso, 0.075, 0.12, 0, 0.37, 0, skin);
    this.ellipsoid(this.torso, 0.19, 0.075, 0.16, 0, 0.315, -0.01, leatherLight, 16, 10);

    // Expedition pack and harness, carried on the back (+Z); toggleable.
    this.torso.add(this.pack);
    this.box(this.pack, 0.34, 0.39, 0.17, 0, 0.025, 0.235, leather);
    this.box(this.pack, 0.27, 0.19, 0.19, 0, 0.155, 0.255, leatherLight);
    this.box(this.pack, 0.25, 0.075, 0.2, 0, -0.11, 0.245, leather);
    this.box(this.pack, 0.045, 0.42, 0.035, -0.19, 0.015, 0.08, leatherLight);
    this.box(this.pack, 0.045, 0.42, 0.035, 0.19, 0.015, 0.08, leatherLight);
    this.box(this.pack, 0.04, 0.16, 0.03, -0.205, -0.105, 0.02, metal);
    this.box(this.pack, 0.04, 0.16, 0.03, 0.205, -0.105, 0.02, metal);
    this.ellipsoid(this.pack, 0.22, 0.07, 0.075, 0, 0.265, 0.285, clothLight, 16, 10);

    // Outfit extras.
    const scholar = this.extra(this.torso, this.outfitExtras, 'scholar');
    this.box(scholar, 0.05, 0.62, 0.025, 0.02, 0.0, -0.18, leather).rotation.z = 0.55;
    this.box(scholar, 0.26, 0.2, 0.1, 0.24, -0.2, -0.1, leatherLight);
    this.box(scholar, 0.2, 0.025, 0.12, 0.24, -0.1, -0.1, metal);
    const ranger = this.extra(this.torso, this.outfitExtras, 'ranger');
    this.ellipsoid(ranger, 0.33, 0.2, 0.2, 0, 0.22, 0.05, clothLight, 16, 10);
    this.box(ranger, 0.46, 0.5, 0.03, 0, -0.1, 0.19, cloth);
    const smith = this.extra(this.torso, this.outfitExtras, 'smith');
    this.box(smith, 0.34, 0.5, 0.03, 0, -0.1, -0.185, leather);
    this.box(smith, 0.08, 0.08, 0.04, -0.1, -0.12, -0.21, metal);
    this.box(smith, 0.34, 0.04, 0.04, 0, 0.13, -0.19, leatherLight);

    // Head and face. Forward is -Z, matching the default player heading.
    this.head.position.y = 1.61;
    this.ellipsoid(this.head, 0.17, 0.205, 0.155, 0, 0, 0, skin, 22, 16);
    this.ellipsoid(this.head, 0.132, 0.09, 0.13, 0, -0.105, -0.012, skinShade, 18, 12);
    this.ellipsoid(this.head, 0.028, 0.05, 0.035, 0, -0.018, -0.158, skinShade, 12, 8);
    this.box(this.head, 0.16, 0.025, 0.018, 0, -0.082, -0.139, skinShade);
    const eyeGlint = this.material(0xffffff, 0.22);
    for (const side of [-1, 1]) {
      const eye = new THREE.Group();
      eye.position.set(side * 0.071, 0.035, -0.145);
      this.head.add(eye);
      this.eyeGroups.push(eye);
      this.ellipsoid(eye, 0.036, 0.025, 0.012, 0, 0, 0, eyeWhite, 12, 8);
      this.ellipsoid(eye, 0.014, 0.019, 0.008, 0, 0, -0.011, this.irisMat, 10, 8);
      this.ellipsoid(eye, 0.0045, 0.006, 0.003, -0.004, 0.007, -0.019, eyeGlint, 8, 6);
      const brow = this.box(this.head, 0.074, 0.016, 0.025, side * 0.071, 0.071, -0.146, hair);
      brow.rotation.z = side * -0.08;
      this.browMeshes.push(brow);
      this.ellipsoid(this.head, 0.03, 0.055, 0.035, side * 0.17, -0.01, 0, skin, 10, 8);
    }
    // Mouth line and open-mouth shape are separate so expressions can switch without rebuilding the face.
    const mouthMat = this.material(0x402724, 0.88);
    this.mouthLine = this.mesh(this.head, new THREE.BufferGeometry(), mouthMat, 0, 0, 0);
    this.mouthOpen = this.ellipsoid(this.head, 0.014, 0.02, 0.004, 0, -0.084, -0.158, mouthMat, 12, 8);
    this.mouthOpen.visible = false;
    // Hair: shared base plus style extras.
    this.head.add(this.hairBase);
    this.ellipsoid(this.hairBase, 0.185, 0.09, 0.17, 0, 0.145, 0.005, hair, 20, 12);
    this.ellipsoid(this.hairBase, 0.175, 0.065, 0.12, 0, 0.19, -0.045, hairLight, 18, 10);
    this.ellipsoid(this.hairBase, 0.045, 0.12, 0.09, -0.145, 0.015, 0.015, hair, 12, 10);
    this.ellipsoid(this.hairBase, 0.045, 0.12, 0.09, 0.145, 0.015, 0.015, hair, 12, 10);
    const swept = this.extra(this.head, this.hairExtras, 'swept');
    this.ellipsoid(swept, 0.15, 0.05, 0.1, 0.03, 0.205, -0.1, hairLight, 14, 8).rotation.z = -0.25;
    const long = this.extra(this.head, this.hairExtras, 'long');
    this.ellipsoid(long, 0.18, 0.3, 0.07, 0, -0.1, 0.13, hair, 16, 10);
    this.ellipsoid(long, 0.04, 0.22, 0.08, -0.16, -0.12, 0.03, hair, 10, 8);
    this.ellipsoid(long, 0.04, 0.22, 0.08, 0.16, -0.12, 0.03, hair, 10, 8);
    const tied = this.extra(this.head, this.hairExtras, 'tied');
    this.capsule(tied, 0.05, 0.22, 0, -0.08, 0.2, hair).rotation.x = 0.35;
    this.ellipsoid(tied, 0.06, 0.04, 0.05, 0, 0.1, 0.17, leatherLight, 8, 6);
    const stubble = this.extra(this.head, this.facial, 'stubble');
    this.ellipsoid(stubble, 0.115, 0.035, 0.09, 0, -0.13, -0.055, hairLight, 14, 8);
    const beard = this.extra(this.head, this.facial, 'beard');
    this.ellipsoid(beard, 0.125, 0.11, 0.1, 0, -0.17, -0.05, hair, 16, 10);
    // Headwear.
    const band = this.extra(this.head, this.headwear, 'headband');
    this.box(band, 0.35, 0.05, 0.33, 0, 0.1, 0, leatherLight);
    const goggles = this.extra(this.head, this.headwear, 'goggles');
    this.box(goggles, 0.36, 0.035, 0.34, 0, 0.13, 0, leather);
    for (const x of [-0.07, 0.07]) this.mesh(goggles, new THREE.CylinderGeometry(0.052, 0.052, 0.04, 14), metal, x, 0.14, -0.17).rotation.x = Math.PI / 2;
    const hat = this.extra(this.head, this.headwear, 'hat');
    this.mesh(hat, new THREE.CylinderGeometry(0.3, 0.3, 0.025, 20), leather, 0, 0.17, 0);
    this.mesh(hat, new THREE.CylinderGeometry(0.15, 0.18, 0.15, 16), leatherLight, 0, 0.25, 0);

    // Articulated legs: thigh -> knee joint -> shin and boot.
    this.legL.position.set(-0.135, 0.82, 0);
    this.legR.position.set(0.135, 0.82, 0);
    for (const [leg, shin] of [[this.legL, this.shinL], [this.legR, this.shinR]] as const) {
      this.capsule(leg, 0.105, 0.32, 0, -0.19, 0, cloth);
      this.ellipsoid(leg, 0.09, 0.075, 0.045, 0, -0.34, -0.05, leather, 12, 8);
      shin.position.y = -0.36;
      leg.add(shin);
      this.capsule(shin, 0.082, 0.31, 0, -0.13, 0, clothLight);
      this.box(shin, 0.18, 0.065, 0.12, 0, -0.25, -0.006, leather);
      this.box(shin, 0.16, 0.13, 0.28, 0, -0.375, -0.065, boot);
      this.box(shin, 0.17, 0.035, 0.29, 0, -0.44, -0.065, leather);
      this.box(shin, 0.11, 0.035, 0.025, 0, -0.29, -0.15, metal);
    }

    // Articulated arms: shoulder -> elbow joint -> forearm and glove.
    this.armL.position.set(-0.325, 1.36, 0);
    this.armR.position.set(0.325, 1.36, 0);
    for (const [arm, fore] of [[this.armL, this.foreL], [this.armR, this.foreR]] as const) {
      this.capsule(arm, 0.09, 0.31, 0, -0.19, 0, cloth);
      fore.position.y = -0.34;
      arm.add(fore);
      this.capsule(fore, 0.071, 0.27, 0, -0.13, -0.006, clothLight);
      this.ellipsoid(fore, 0.072, 0.085, 0.075, 0, -0.3, -0.018, leather, 12, 8);
      this.ellipsoid(fore, 0.064, 0.085, 0.065, 0, -0.39, -0.02, skinShade, 12, 8);
      this.box(fore, 0.15, 0.055, 0.15, 0, -0.2, 0, leather);
    }
    this.skinMats.push(skinShade);

    // Held equipment attaches to the right hand.
    this.hand.position.set(0, -0.4, -0.04);
    this.foreR.add(this.hand);
    const wood = this.material(0x6b4a2c, 0.9);
    const stone = this.material(0x8a877e, 0.85);
    const axe = this.extra(this.hand, this.held, 'axe');
    this.box(axe, 0.045, 0.7, 0.045, 0, -0.05, -0.1, wood).rotation.x = 1.2;
    this.box(axe, 0.05, 0.16, 0.2, 0, 0.1, -0.5, stone);
    const pick = this.extra(this.hand, this.held, 'pickaxe');
    this.box(pick, 0.045, 0.75, 0.045, 0, -0.05, -0.1, wood).rotation.x = 1.2;
    this.box(pick, 0.05, 0.07, 0.5, 0, 0.1, -0.52, metal);
    const spear = this.extra(this.hand, this.held, 'spear');
    this.box(spear, 0.04, 1.5, 0.04, 0, 0, -0.1, wood).rotation.x = 1.45;
    this.mesh(spear, new THREE.ConeGeometry(0.05, 0.22, 6), stone, 0, 0.12, -0.9).rotation.x = -Math.PI / 2;
    const hammer = this.extra(this.hand, this.held, 'hammer');
    this.box(hammer, 0.04, 0.4, 0.04, 0, -0.02, -0.1, wood).rotation.x = 1.2;
    this.box(hammer, 0.09, 0.09, 0.2, 0, 0.05, -0.3, stone);
    const torch = this.extra(this.hand, this.held, 'torch');
    this.box(torch, 0.04, 0.5, 0.04, 0, 0.1, -0.05, wood);
    this.mesh(torch, new THREE.SphereGeometry(0.07, 8, 6), this.emissive(0xff8a3d), 0, 0.4, -0.05);
    const flask = this.extra(this.hand, this.held, 'flask');
    this.mesh(flask, new THREE.SphereGeometry(0.07, 10, 8), this.emissive(0x7fd6c2), 0, 0.02, -0.12);
    this.mesh(flask, new THREE.CylinderGeometry(0.02, 0.02, 0.09, 8), metal, 0, 0.1, -0.12);
    const book = this.extra(this.hand, this.held, 'notebook');
    this.box(book, 0.17, 0.02, 0.22, 0, 0.0, -0.14, leatherLight);

    // Carried crate (held at the chest).
    this.torso.add(this.carryCrate);
    this.box(this.carryCrate, 0.5, 0.34, 0.34, 0, -0.08, -0.42, wood);
    this.box(this.carryCrate, 0.52, 0.04, 0.36, 0, 0.1, -0.42, leather);
    this.carryCrate.visible = false;

    this.setAppearance(DEFAULT_APPEARANCE);
    this.setExpression('neutral');
    this.setHeld('none');
  }

  get currentAppearance(): Readonly<CharacterAppearance> { return this.appearance; }
  get currentExpression(): FaceExpression { return this.expression ?? 'neutral'; }

  /** Applies a validated appearance: skin, hair, eyes, outfit, headwear, proportions. */
  /**
   * Character appearance. Claude 3's CharacterAppearance model is authoritative; the (skin, hair)
   * hex-colour form is the Claude 6 lobby/panel bridge and only recolours the existing materials.
   */
  setAppearance(a: CharacterAppearance): void;
  setAppearance(skin: number, hair: number): void;
  setAppearance(a: CharacterAppearance | number, hair?: number): void {
    if (typeof a === 'number') {
      const skin = new THREE.Color(a);
      this.skinMats[0]?.color.copy(skin);
      this.skinMats[1]?.color.copy(skin).multiplyScalar(0.82);
      const hc = new THREE.Color(hair ?? 0x211d1a);
      this.hairMats[0]?.color.copy(hc);
      this.hairMats[1]?.color.copy(hc).multiplyScalar(1.5);
      return;
    }
    this.appearance = { ...a };
    const skin = new THREE.Color(SKIN_TONES[a.skinTone] ?? SKIN_TONES[2] ?? 0xb98262);
    this.skinMats[0]?.color.copy(skin);
    this.skinMats[1]?.color.copy(skin).multiplyScalar(0.82);
    const hc = new THREE.Color(HAIR_COLORS[a.hairColor] ?? 0x211d1a);
    this.hairMats[0]?.color.copy(hc);
    this.hairMats[1]?.color.copy(hc).multiplyScalar(1.5);
    this.irisMat.color.set(EYE_COLORS[a.eyeColor] ?? 0x25211e);
    this.setOutfitColor(a.outfitColor);
    this.hairBase.visible = a.hairStyle !== 'bald';
    this.hairBase.scale.set(1, a.hairStyle === 'cropped' ? 0.8 : 1, 1);
    for (const [k, g] of Object.entries(this.hairExtras)) g.visible = a.hairStyle === k;
    for (const [k, g] of Object.entries(this.facial)) g.visible = a.facialHair === k;
    for (const [k, g] of Object.entries(this.headwear)) g.visible = a.headwear === k;
    for (const [k, g] of Object.entries(this.outfitExtras)) g.visible = a.outfit === k;
    this.pack.visible = a.backpack;
    this.group.scale.set(a.build, a.height, a.build);
  }

  /** Claude 6 lobby/panel bridge: maps the legacy hair-style names onto Claude 3 styles. */
  setHairStyle(style: 'short' | 'swept' | 'tied' | 'curly' | 'long'): void {
    this.setAppearance({ ...this.appearance, hairStyle: style === 'curly' ? 'short' : style });
  }

  /** Claude 6 bridge: accessories that exist in Claude 3's headwear set are applied, the rest are ignored. */
  setAccessory(accessory: 'none' | 'goggles' | 'headband' | 'scarf' | 'respirator' | 'helmet' | 'pauldron' | 'radio'): void {
    const headwear = accessory === 'goggles' ? 'goggles' : accessory === 'headband' ? 'headband' : accessory === 'helmet' ? 'hat' : 'none';
    this.setAppearance({ ...this.appearance, headwear });
  }

  setFacePreset(preset: 'classic' | 'round' | 'angular'): void {
    this.head.scale.set(preset === 'round' ? 1.08 : preset === 'angular' ? 0.94 : 1, preset === 'round' ? 0.96 : preset === 'angular' ? 1.05 : 1, 1);
  }

  /** Applies a validated facial expression; an optional duration returns the face to neutral. */
  setExpression(value: unknown, durationSeconds = 0): void {
    const next = sanitizeFaceExpression(value);
    this.expressionRemaining = Number.isFinite(durationSeconds) ? Math.max(0, durationSeconds) : 0;
    if (next === this.expression) return;
    this.expression = next;
    const pose = FACE_EXPRESSION_POSES[next];
    this.faceEyeOpen = pose.eyeOpen;
    for (const eye of this.eyeGroups) eye.scale.y = this.faceEyeOpen;
    for (let i = 0; i < this.browMeshes.length; i++) {
      const brow = this.browMeshes[i];
      if (!brow) continue;
      const side = i === 0 ? -1 : 1;
      brow.position.y = 0.071 + pose.browLift;
      brow.rotation.z = side * (-0.08 + pose.browTilt);
    }
    this.mouthOpen.visible = pose.mouthOpen > 0.08;
    this.mouthOpen.scale.set(0.014 * pose.mouthWidth, 0.02 * pose.mouthOpen, 0.004);
    this.mouthLine.visible = !this.mouthOpen.visible;
    if (!this.mouthOpen.visible) {
      const half = 0.042 * pose.mouthWidth;
      const curve = pose.mouthCurve * 0.012;
      const points = [
        new THREE.Vector3(-half, -0.085, -0.158),
        new THREE.Vector3(-half * 0.5, -0.085 + curve * 0.5, -0.159),
        new THREE.Vector3(0, -0.085 + curve, -0.16),
        new THREE.Vector3(half * 0.5, -0.085 + curve * 0.5, -0.159),
        new THREE.Vector3(half, -0.085, -0.158),
      ];
      const old = this.mouthLine.geometry;
      const oldIndex = this.geometries.indexOf(old);
      if (oldIndex >= 0) this.geometries.splice(oldIndex, 1);
      old.dispose();
      const geometry = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points), 12, 0.004, 5, false);
      this.geometries.push(geometry);
      this.mouthLine.geometry = geometry;
    }
  }

  /** `color` is 0xRRGGBB. */
  setOutfitColor(color: number): void {
    const base = new THREE.Color(color);
    this.appearance.outfitColor = color;
    this.outfitMaterials[0]?.color.copy(base);
    this.outfitMaterials[1]?.color.copy(base).multiplyScalar(1.28);
  }

  /** Turns the whole figure to weathered stone (translucent so a living twin can show through). */
  petrify(tint: number, moss = 0): THREE.MeshStandardMaterial {
    const stone = new THREE.MeshStandardMaterial({ color: tint, roughness: 0.96, metalness: 0, transparent: true });
    const mossy = moss > 0 ? new THREE.MeshStandardMaterial({ color: 0x59694a, roughness: 1, transparent: true }) : null;
    let i = 0;
    this.group.traverse((o) => { if (o instanceof THREE.Mesh) { o.material = mossy && (i++ % 7 === 0) ? mossy : stone; o.castShadow = true; } });
    for (const m of this.materials) m.dispose();
    this.materials.length = 0;
    this.materials.push(stone);
    if (mossy) this.materials.push(mossy);
    return stone;
  }

  /** Fades a petrified figure (1 = full stone, 0 = invisible). */
  setStoneOpacity(o: number): void { for (const m of this.materials) m.opacity = o; }

  setHeld(item: HeldItem): void {
    for (const [k, g] of Object.entries(this.held)) g.visible = k === item;
  }
  setCarrying(on: boolean): void { this.carryCrate.visible = on; }

  /** Applies a procedural pose to the skeleton. */
  applyPose(p: Readonly<Pose>): void {
    this.pivot.position.y = 0.82 + p.rootY;
    this.pivot.rotation.set(-p.rootPitch, 0, p.rootRoll);
    this.upper.rotation.set(-p.spine, p.spineTwist, p.spineRoll);
    this.head.rotation.set(-p.head, p.headYaw, 0);
    this.legL.rotation.set(p.hipL, 0, -p.hipSpreadL);
    this.legR.rotation.set(p.hipR, 0, p.hipSpreadR);
    this.shinL.rotation.x = -p.kneeL;
    this.shinR.rotation.x = -p.kneeR;
    this.armL.rotation.set(p.shoulderL, 0, -p.shoulderSpreadL);
    this.armR.rotation.set(p.shoulderR, 0, p.shoulderSpreadR);
    this.foreL.rotation.x = p.elbowL;
    this.foreR.rotation.x = p.elbowR;
  }

  /** Full animation step used by the local player. */
  step(dt: number, input: AnimInput): void {
    const step = Math.max(0, dt);
    if (this.expressionRemaining > 0) {
      this.expressionRemaining = Math.max(0, this.expressionRemaining - step);
      if (this.expressionRemaining === 0) this.setExpression('neutral');
    }
    this.faceClock += step;
    if (this.blinkRemaining <= 0 && this.faceClock >= this.nextBlinkAt) {
      this.blinkRemaining = 0.14;
      this.nextBlinkAt = this.faceClock + 3.2 + Math.random() * 2.0;
    }
    let blinkScale = 1;
    if (this.blinkRemaining > 0) {
      this.blinkRemaining = Math.max(0, this.blinkRemaining - step);
      const progress = 1 - this.blinkRemaining / 0.14;
      blinkScale = Math.max(0.08, Math.abs(progress - 0.5) * 2);
    }
    for (const eye of this.eyeGroups) eye.scale.y = this.faceEyeOpen * blinkScale;
    this.applyPose(this.anim.update(dt, input));
  }

  /** Legacy simple path (remote peers and the title lobby). `speed` is horizontal units/s. */
  animate(dt: number, speed: number, grounded: boolean, crouched = false): void {
    this.legacy.speed = speed; this.legacy.grounded = grounded; this.legacy.crouched = crouched; this.legacy.vy = grounded ? 0 : -1;
    this.step(dt, this.legacy);
  }

  dispose(): void {
    this.group.removeFromParent();
    for (const geometry of this.geometries) geometry.dispose();
    for (const material of this.materials) material.dispose();
  }

  private extra(parent: THREE.Object3D, store: Record<string, THREE.Group>, key: string): THREE.Group {
    const g = new THREE.Group();
    parent.add(g);
    store[key] = g;
    return g;
  }

  private emissive(color: number): THREE.MeshStandardMaterial {
    const m = this.material(color, 0.5);
    m.emissive.set(color);
    m.emissiveIntensity = 0.9;
    return m;
  }

  private material(color: number, roughness: number, metalness = 0): THREE.MeshStandardMaterial {
    const value = new THREE.MeshStandardMaterial({ color, roughness, metalness });
    this.materials.push(value);
    return value;
  }

  private box(parent: THREE.Object3D, w: number, h: number, d: number, x: number, y: number, z: number, material: THREE.Material): THREE.Mesh {
    return this.mesh(parent, new THREE.BoxGeometry(w, h, d), material, x, y, z);
  }

  private capsule(parent: THREE.Object3D, radius: number, length: number, x: number, y: number, z: number, material: THREE.Material): THREE.Mesh {
    return this.mesh(parent, new THREE.CapsuleGeometry(radius, length, 4, 10), material, x, y, z);
  }

  private ellipsoid(
    parent: THREE.Object3D, rx: number, ry: number, rz: number,
    x: number, y: number, z: number, material: THREE.Material, widthSegments = 16, heightSegments = 12,
  ): THREE.Mesh {
    const geometry = new THREE.SphereGeometry(1, widthSegments, heightSegments);
    const mesh = this.mesh(parent, geometry, material, x, y, z);
    mesh.scale.set(rx, ry, rz);
    return mesh;
  }

  private mesh(parent: THREE.Object3D, geometry: THREE.BufferGeometry, material: THREE.Material, x: number, y: number, z: number): THREE.Mesh {
    this.geometries.push(geometry);
    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.set(x, y, z);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    parent.add(mesh);
    return mesh;
  }
}
