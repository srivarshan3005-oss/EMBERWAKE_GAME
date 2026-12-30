import * as THREE from 'three';
import { AnimationController, IDLE_INPUT } from '@/character/animation';
import type { AnimInput, Pose } from '@/character/animation';
import { DEFAULT_APPEARANCE, EYE_COLORS, HAIR_COLORS, SKIN_TONES } from '@/character/appearance';
import type { BrowStyle, CharacterAppearance, FaceShape } from '@/character/appearance';
import { FaceController } from '@/character/face';
import type { ExpressionName, FacePose, FaceProfile } from '@/character/face';
import { geoKey, specForLod, triangleCount } from '@/character/geometrySpec';
import type { GeoSpec } from '@/character/geometrySpec';
import { CHARACTER_QUALITY_PROFILES, LOD_ANIM_INTERVAL, getCharacterQuality, onCharacterQualityChange, selectCharacterLod } from '@/character/lod';
import type { CharacterLod, LodSelection, MaterialDetail } from '@/character/lod';
import { acquireBumpTexture, acquireGeometry, acquireStaticMaterial, createStaticMaterial, sharedGeometries, sharedMaterials, sharedTextures } from '@/character/materials';
import type { StaticMaterialSpec } from '@/character/materials';
import { faceProfileFor, presetAppearance } from '@/character/presets';
import type { CharacterId } from '@/shared/types';

export type HeldItem = 'none' | 'axe' | 'pickaxe' | 'spear' | 'hammer' | 'torch' | 'flask' | 'notebook';

export interface PlayerAvatarOptions {
  /**
   * Gives this avatar its own copies of the normally shared static materials. Required for any avatar whose
   * material colours are tinted at runtime (the local player during the stone effect), so the tint never
   * leaks onto other characters that share the same leather, metal or boot material.
   */
  privateMaterials?: boolean;
}

/** Detail tiers: the highest LOD level at which a part is still drawn. */
const FINE: CharacterLod = 0; // LOD 0 only
const MID: CharacterLod = 1; // LOD 0 and 1
const BASE: CharacterLod = 2; // always

/** Uniform shrink of the head group; brings the head to roughly 1/5.5 of body height instead of 1/4.4. */
const HEAD_BASE = 0.84;
const FACE_SHAPES: Readonly<Record<FaceShape, { x: number; y: number; z: number; jaw: number }>> = {
  classic: { x: 1, y: 1, z: 1, jaw: 1 },
  round: { x: 1.08, y: 0.96, z: 1.02, jaw: 1.1 },
  angular: { x: 0.95, y: 1.04, z: 1, jaw: 0.9 },
  broad: { x: 1.1, y: 0.98, z: 1.04, jaw: 1.18 },
  narrow: { x: 0.92, y: 1.05, z: 0.98, jaw: 0.92 },
};
const BROW_STYLES: Readonly<Record<BrowStyle, { angle: number; thick: number; wide: number }>> = {
  straight: { angle: -0.06, thick: 1, wide: 1 },
  arched: { angle: -0.14, thick: 0.85, wide: 1 },
  heavy: { angle: -0.05, thick: 1.7, wide: 1.1 },
  soft: { angle: -0.03, thick: 0.8, wide: 0.95 },
};
const EYE_X = 0.071;
const EYE_Y = 0.035;
const BROW_Y = 0.071;
const LIP_Y = -0.077;

interface Part { mesh: THREE.Mesh; spec: GeoSpec; key: string; tier: CharacterLod }
interface FaceRig {
  lidL: THREE.Group; lidR: THREE.Group;
  browL: THREE.Mesh; browR: THREE.Mesh;
  irisL: THREE.Mesh; irisR: THREE.Mesh; pupilL: THREE.Mesh; pupilR: THREE.Mesh; catchL: THREE.Mesh; catchR: THREE.Mesh;
  lipUpper: THREE.Mesh; lipLower: THREE.Mesh; cavity: THREE.Mesh; cornerL: THREE.Mesh; cornerR: THREE.Mesh;
  cheekL: THREE.Mesh; cheekR: THREE.Mesh; jaw: THREE.Mesh;
}

let avatarSerial = 0;
const SKIN_SHEEN = 0.4;
const FABRIC_SHEEN = 0.55;
/** Every avatar that has not been disposed, so a quality change can reach characters that already exist. */
const liveAvatars = new Set<PlayerAvatar>();
onCharacterQualityChange((q) => {
  const detail = CHARACTER_QUALITY_PROFILES[q].materialDetail;
  for (const a of liveAvatars) a.setMaterialDetail(detail);
});

/**
 * Original, asset-free survivor character with an articulated skeleton
 * (hips, knees, waist, shoulders, elbows, neck), customisable appearance,
 * held equipment, a facial rig (eyelids, brows, mouth, eyes, blinking) and a procedural
 * animation controller. Geometry and static materials are shared between characters and
 * re-tessellated across three levels of detail.
 *
 * This is stylised procedural geometry, not a photoreal or scanned human.
 */
export class PlayerAvatar {
  readonly group = new THREE.Group();
  readonly anim = new AnimationController();
  /** Expression, blink, gaze and speech state for this character. */
  readonly face: FaceController;
  private readonly parts: Part[] = [];
  private readonly ownedMaterials: THREE.Material[] = [];
  private readonly sharedMaterialKeys: string[] = [];
  private readonly textureKeys: string[] = [];
  private stoneMaterials: THREE.Material[] = [];
  private readonly privateMaterials: boolean;
  private readonly skinPhys: THREE.MeshPhysicalMaterial[] = [];
  private readonly fabricPhys: THREE.MeshPhysicalMaterial[] = [];
  private bumpTextures: { skin: THREE.Texture; weave: THREE.Texture } | null = null;
  private detail: MaterialDetail | null = null;
  private petrified = false;
  protected disposed = false;
  protected lodLevel: CharacterLod = 0;
  protected lodCulled = false;
  private animAccum = 0;
  private clock = 0;
  private hairLag = 0;
  private faceShape: FaceShape = 'classic';
  protected readonly pivot = new THREE.Group();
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
  protected readonly torso = new THREE.Group();
  protected readonly head = new THREE.Group();
  protected readonly hand = new THREE.Group();
  protected readonly carryCrate = new THREE.Group();
  protected readonly outfitMaterials: THREE.MeshStandardMaterial[] = [];
  protected readonly skinMats: THREE.MeshStandardMaterial[] = [];
  private readonly hairMats: THREE.MeshStandardMaterial[] = [];
  private irisMat!: THREE.MeshStandardMaterial;
  private lipMat!: THREE.MeshStandardMaterial;
  private readonly hairExtras: Record<string, THREE.Group> = {};
  private hairBase = new THREE.Group();
  private readonly facial: Record<string, THREE.Group> = {};
  private readonly headwear: Record<string, THREE.Group> = {};
  private readonly outfitExtras: Record<string, THREE.Group> = {};
  protected readonly pack = new THREE.Group();
  private readonly held: Record<string, THREE.Group> = {};
  private rig!: FaceRig;
  private browStyle: BrowStyle = 'straight';
  private appearance: CharacterAppearance = { ...DEFAULT_APPEARANCE };
  private legacy: AnimInput = { ...IDLE_INPUT };

  constructor(options: PlayerAvatarOptions = {}) {
    this.privateMaterials = options.privateMaterials === true;
    this.face = new FaceController(++avatarSerial * 7919 + 17);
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

    const cloth = this.fabric(0x46534d);
    const clothLight = this.fabric(0x68766b);
    this.outfitMaterials.push(cloth, clothLight);
    const leather = this.fixed('leather', { color: 0x392d24, roughness: 0.88 });
    const leatherLight = this.fixed('leatherLight', { color: 0x72543a, roughness: 0.9 });
    const skin = this.skinMaterial(0xb98262, 0.66);
    const skinShade = this.skinMaterial(0x956348, 0.72);
    this.skinMats.push(skin, skinShade);
    const hair = this.own(new THREE.MeshStandardMaterial({ color: 0x211d1a, roughness: 0.78 }));
    const hairLight = this.own(new THREE.MeshStandardMaterial({ color: 0x403128, roughness: 0.74 }));
    this.hairMats.push(hair, hairLight);
    const boot = this.fixed('boot', { color: 0x292721, roughness: 0.9 });
    const metal = this.fixed('metal', { color: 0x858276, roughness: 0.58, metalness: 0.52 });
    const eyeWhite = this.fixed('eyeWhite', { color: 0xe8e0d4, roughness: 0.35 });
    const pupilMat = this.fixed('pupil', { color: 0x050505, roughness: 0.3 });
    const catchMat = this.fixed('catchlight', { color: 0xffffff, roughness: 0.1, emissive: 0xffffff, emissiveIntensity: 0.7 });
    const mouthMat = this.fixed('mouth', { color: 0x2a0f10, roughness: 0.8 });
    this.irisMat = this.own(new THREE.MeshStandardMaterial({ color: 0x25211e, roughness: 0.22 }));
    this.lipMat = this.own(new THREE.MeshStandardMaterial({ color: 0x9b5a50, roughness: 0.55 }));

    // Pelvis joins the torso and both legs so the hips read as one mass.
    this.ellipsoid(body, 0.215, 0.105, 0.135, 0, 0.84, 0, cloth, 16, 10);

    // Torso: shaped core, field jacket, collar and layered front panels.
    this.torso.position.y = 1.12;
    this.ellipsoid(this.torso, 0.245, 0.34, 0.145, 0, 0, 0, cloth, 20, 14);
    this.ellipsoid(this.torso, 0.278, 0.32, 0.16, 0, 0.015, 0.012, clothLight, 20, 14);
    this.ellipsoid(this.torso, 0.262, 0.07, 0.165, 0, -0.3, 0.005, cloth, 16, 10, MID); // jacket hem over the hips
    this.box(this.torso, 0.095, 0.31, 0.018, -0.105, -0.005, -0.153, leather, MID);
    this.box(this.torso, 0.095, 0.31, 0.018, 0.105, -0.005, -0.153, leather, MID);
    this.box(this.torso, 0.12, 0.075, 0.025, -0.145, -0.115, -0.17, leatherLight, MID);
    this.box(this.torso, 0.12, 0.075, 0.025, 0.145, -0.115, -0.17, leatherLight, MID);
    this.box(this.torso, 0.23, 0.055, 0.035, 0, -0.245, -0.005, leather);
    this.box(this.torso, 0.075, 0.065, 0.035, 0, -0.245, -0.028, metal, MID);
    this.box(this.torso, 0.24, 0.12, 0.03, 0, 0.265, -0.018, cloth, MID);
    this.ellipsoid(this.torso, 0.09, 0.055, 0.045, 0, 0.305, -0.03, leatherLight, 14, 10, MID);
    this.ellipsoid(this.torso, 0.13, 0.075, 0.16, -0.245, 0.235, 0, leatherLight, 14, 10, MID);
    this.ellipsoid(this.torso, 0.13, 0.075, 0.16, 0.245, 0.235, 0, leatherLight, 14, 10, MID);
    this.box(this.torso, 0.028, 0.27, 0.014, -0.205, 0.015, -0.171, leatherLight, FINE);
    this.box(this.torso, 0.028, 0.27, 0.014, 0.205, 0.015, -0.171, leatherLight, FINE);
    this.box(this.torso, 0.13, 0.16, 0.085, -0.32, -0.12, 0.02, leather, MID);
    this.box(this.torso, 0.14, 0.035, 0.09, -0.32, -0.045, 0.02, leatherLight, MID);
    for (const x of [-0.205, 0.205]) {
      this.ellipsoid(this.torso, 0.018, 0.018, 0.012, x, 0.12, -0.184, metal, 8, 6, FINE);
      this.ellipsoid(this.torso, 0.018, 0.018, 0.012, x, -0.02, -0.184, metal, 8, 6, FINE);
    }
    this.capsule(this.torso, 0.075, 0.12, 0, 0.37, 0, skin);
    this.ellipsoid(this.torso, 0.19, 0.075, 0.16, 0, 0.315, -0.01, leatherLight, 16, 10, MID);

    // Expedition pack and harness, carried on the back (+Z); toggleable.
    this.torso.add(this.pack);
    this.box(this.pack, 0.34, 0.39, 0.17, 0, 0.025, 0.235, leather);
    this.box(this.pack, 0.27, 0.19, 0.19, 0, 0.155, 0.255, leatherLight, MID);
    this.box(this.pack, 0.25, 0.075, 0.2, 0, -0.11, 0.245, leather, MID);
    this.box(this.pack, 0.045, 0.42, 0.035, -0.19, 0.015, 0.08, leatherLight, MID);
    this.box(this.pack, 0.045, 0.42, 0.035, 0.19, 0.015, 0.08, leatherLight, MID);
    this.box(this.pack, 0.04, 0.16, 0.03, -0.205, -0.105, 0.02, metal, FINE);
    this.box(this.pack, 0.04, 0.16, 0.03, 0.205, -0.105, 0.02, metal, FINE);
    this.ellipsoid(this.pack, 0.22, 0.07, 0.075, 0, 0.265, 0.285, clothLight, 16, 10, MID);

    // Outfit extras.
    const scholar = this.extra(this.torso, this.outfitExtras, 'scholar');
    this.box(scholar, 0.05, 0.62, 0.025, 0.02, 0.0, -0.18, leather, MID).rotation.z = 0.55;
    this.box(scholar, 0.26, 0.2, 0.1, 0.24, -0.2, -0.1, leatherLight, MID);
    this.box(scholar, 0.2, 0.025, 0.12, 0.24, -0.1, -0.1, metal, FINE);
    const ranger = this.extra(this.torso, this.outfitExtras, 'ranger');
    this.ellipsoid(ranger, 0.33, 0.2, 0.2, 0, 0.22, 0.05, clothLight, 16, 10);
    this.box(ranger, 0.46, 0.5, 0.03, 0, -0.1, 0.19, cloth, MID);
    const smith = this.extra(this.torso, this.outfitExtras, 'smith');
    this.box(smith, 0.34, 0.5, 0.03, 0, -0.1, -0.185, leather, MID);
    this.box(smith, 0.08, 0.08, 0.04, -0.1, -0.12, -0.21, metal, FINE);
    this.box(smith, 0.34, 0.04, 0.04, 0, 0.13, -0.19, leatherLight, MID);

    // Head and face. Forward is -Z, matching the default player heading. The whole head group is
    // scaled by HEAD_BASE (and the face shape) so details keep their relative layout.
    this.head.position.y = 1.615;
    this.ellipsoid(this.head, 0.17, 0.205, 0.155, 0, 0, 0, skin, 22, 16);
    const jaw = this.ellipsoid(this.head, 0.132, 0.09, 0.13, 0, -0.105, -0.012, skinShade, 18, 12);
    this.ellipsoid(this.head, 0.028, 0.05, 0.035, 0, -0.018, -0.158, skinShade, 12, 8); // nose
    this.ellipsoid(this.head, 0.014, 0.04, 0.02, 0, 0.012, -0.153, skin, 8, 6, MID); // nose bridge
    for (const side of [-1, 1]) this.ellipsoid(this.head, 0.018, 0.014, 0.02, side * 0.022, -0.046, -0.146, skinShade, 8, 6, FINE); // nostril wings
    this.ellipsoid(this.head, 0.03, 0.055, 0.035, -0.17, -0.01, 0, skin, 10, 8, MID); // ears
    this.ellipsoid(this.head, 0.03, 0.055, 0.035, 0.17, -0.01, 0, skin, 10, 8, MID);
    const cheeks: THREE.Mesh[] = [];
    const lids: THREE.Group[] = [];
    const brows: THREE.Mesh[] = [];
    const irises: THREE.Mesh[] = [];
    const pupils: THREE.Mesh[] = [];
    const catches: THREE.Mesh[] = [];
    for (const side of [-1, 1]) {
      const x = side * EYE_X;
      cheeks.push(this.ellipsoid(this.head, 0.05, 0.032, 0.03, side * 0.088, -0.025, -0.115, skin, 12, 8, MID));
      this.ellipsoid(this.head, 0.047, 0.034, 0.02, x, EYE_Y, -0.132, skinShade, 10, 8, MID); // eye socket
      this.ellipsoid(this.head, 0.036, 0.025, 0.012, x, EYE_Y, -0.145, eyeWhite, 12, 8, MID);
      irises.push(this.ellipsoid(this.head, 0.014, 0.019, 0.008, x, EYE_Y, -0.156, this.irisMat, 10, 8, MID));
      pupils.push(this.ellipsoid(this.head, 0.0065, 0.009, 0.006, x, EYE_Y, -0.16, pupilMat, 8, 6, MID));
      catches.push(this.ellipsoid(this.head, 0.0042, 0.0042, 0.003, x - side * 0.004, EYE_Y + 0.008, -0.1668, catchMat, 6, 4, FINE));
      const lid = new THREE.Group();
      lid.position.set(x, EYE_Y + 0.026, -0.146);
      lid.scale.y = 0.001;
      this.head.add(lid);
      this.ellipsoid(lid, 0.04, 0.028, 0.022, 0, -0.026, 0, skin, 12, 8, MID);
      lids.push(lid);
      const brow = this.box(this.head, 0.074, 0.016, 0.025, x, BROW_Y, -0.146, hair, MID);
      brow.rotation.z = side * -0.08;
      brows.push(brow);
    }
    // Lips and mouth. The cavity shows between the lips as the mouth opens.
    const lipUpper = this.ellipsoid(this.head, 0.034, 0.0075, 0.012, 0, LIP_Y, -0.138, this.lipMat, 12, 6, MID);
    const lipLower = this.ellipsoid(this.head, 0.03, 0.009, 0.013, 0, -0.092, -0.138, this.lipMat, 12, 6, MID);
    const cavity = this.ellipsoid(this.head, 0.028, 0.0005, 0.01, 0, -0.0845, -0.14, mouthMat, 10, 6, FINE);
    const cornerL = this.ellipsoid(this.head, 0.008, 0.008, 0.01, -0.034, -0.085, -0.136, this.lipMat, 6, 4, FINE);
    const cornerR = this.ellipsoid(this.head, 0.008, 0.008, 0.01, 0.034, -0.085, -0.136, this.lipMat, 6, 4, FINE);
    this.rig = {
      lidL: lids[0] as THREE.Group, lidR: lids[1] as THREE.Group, browL: brows[0] as THREE.Mesh, browR: brows[1] as THREE.Mesh,
      irisL: irises[0] as THREE.Mesh, irisR: irises[1] as THREE.Mesh, pupilL: pupils[0] as THREE.Mesh, pupilR: pupils[1] as THREE.Mesh,
      catchL: catches[0] as THREE.Mesh, catchR: catches[1] as THREE.Mesh, lipUpper, lipLower, cavity, cornerL, cornerR,
      cheekL: cheeks[0] as THREE.Mesh, cheekR: cheeks[1] as THREE.Mesh, jaw,
    };

    // Hair: shared base plus style extras.
    this.head.add(this.hairBase);
    this.ellipsoid(this.hairBase, 0.185, 0.09, 0.17, 0, 0.145, 0.005, hair, 20, 12);
    this.ellipsoid(this.hairBase, 0.175, 0.065, 0.12, 0, 0.19, -0.045, hairLight, 18, 10);
    this.ellipsoid(this.hairBase, 0.045, 0.12, 0.09, -0.145, 0.015, 0.015, hair, 12, 10);
    this.ellipsoid(this.hairBase, 0.045, 0.12, 0.09, 0.145, 0.015, 0.015, hair, 12, 10);
    this.ellipsoid(this.hairBase, 0.15, 0.03, 0.05, 0, 0.12, -0.13, hairLight, 14, 6, MID); // fringe along the hairline
    const swept = this.extra(this.head, this.hairExtras, 'swept');
    this.ellipsoid(swept, 0.15, 0.05, 0.1, 0.03, 0.205, -0.1, hairLight, 14, 8).rotation.z = -0.25;
    const long = this.extra(this.head, this.hairExtras, 'long');
    this.ellipsoid(long, 0.18, 0.3, 0.07, 0, -0.1, 0.13, hair, 16, 10);
    this.ellipsoid(long, 0.04, 0.22, 0.08, -0.16, -0.12, 0.03, hair, 10, 8);
    this.ellipsoid(long, 0.04, 0.22, 0.08, 0.16, -0.12, 0.03, hair, 10, 8);
    const tied = this.extra(this.head, this.hairExtras, 'tied');
    this.capsule(tied, 0.05, 0.22, 0, -0.08, 0.2, hair).rotation.x = 0.35;
    this.ellipsoid(tied, 0.06, 0.04, 0.05, 0, 0.1, 0.17, leatherLight, 8, 6, MID);
    const bun = this.extra(this.head, this.hairExtras, 'bun');
    this.ellipsoid(bun, 0.075, 0.075, 0.07, 0, 0.17, 0.115, hair, 14, 10);
    this.ellipsoid(bun, 0.082, 0.022, 0.076, 0, 0.125, 0.115, leatherLight, 12, 6, MID);
    const braid = this.extra(this.head, this.hairExtras, 'braid');
    for (let i = 0; i < 8; i++) this.ellipsoid(braid, 0.036 - i * 0.0015, 0.035, 0.034 - i * 0.001, 0.17 + (i % 2 ? 0.009 : -0.009), 0.0 - i * 0.05, 0.02 - i * 0.006, i % 2 ? hairLight : hair, 10, 8, MID); // plait over the right shoulder
    this.ellipsoid(braid, 0.04, 0.02, 0.04, 0.17, -0.41, -0.025, leatherLight, 8, 6, FINE);
    const mohawk = this.extra(this.head, this.hairExtras, 'mohawk');
    for (let i = 0; i < 7; i++) this.ellipsoid(mohawk, 0.03, 0.11 - Math.abs(i - 3) * 0.012, 0.05, 0, 0.215 - Math.abs(i - 3) * 0.02, -0.16 + i * 0.052, i % 2 ? hairLight : hair, 8, 8, MID);
    const spiky = this.extra(this.head, this.hairExtras, 'spiky');
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      const tall = i === 0;
      const cone = this.prim(spiky, { t: 'cone', r: 0.045, h: tall ? 0.2 : 0.15, seg: 6 }, i % 2 ? hairLight : hair, Math.cos(a) * 0.085, 0.235, Math.sin(a) * 0.085, MID);
      cone.rotation.set(Math.sin(a) * 0.55, 0, -Math.cos(a) * 0.55);
    }
    const curly = this.extra(this.head, this.hairExtras, 'curly');
    for (let i = 0; i < 9; i++) {
      const a = (i / 9) * Math.PI * 2;
      const ring = i < 6;
      this.ellipsoid(curly, 0.062, 0.058, 0.062, Math.cos(a) * (ring ? 0.135 : 0.06), ring ? 0.15 : 0.225, Math.sin(a) * (ring ? 0.125 : 0.06), i % 2 ? hairLight : hair, 10, 8, MID);
    }
    const stubble = this.extra(this.head, this.facial, 'stubble');
    this.ellipsoid(stubble, 0.115, 0.035, 0.09, 0, -0.13, -0.055, hairLight, 14, 8, MID);
    const beard = this.extra(this.head, this.facial, 'beard');
    this.ellipsoid(beard, 0.125, 0.11, 0.1, 0, -0.17, -0.05, hair, 16, 10);
    this.ellipsoid(beard, 0.04, 0.02, 0.02, 0, -0.1, -0.15, hair, 8, 6, MID); // moustache
    // Headwear.
    const band = this.extra(this.head, this.headwear, 'headband');
    this.box(band, 0.35, 0.05, 0.33, 0, 0.1, 0, leatherLight);
    const goggles = this.extra(this.head, this.headwear, 'goggles');
    this.box(goggles, 0.36, 0.035, 0.34, 0, 0.13, 0, leather);
    for (const x of [-0.07, 0.07]) this.prim(goggles, { t: 'cyl', rt: 0.052, rb: 0.052, h: 0.04, seg: 14 }, metal, x, 0.14, -0.17, MID).rotation.x = Math.PI / 2;
    const hat = this.extra(this.head, this.headwear, 'hat');
    this.prim(hat, { t: 'cyl', rt: 0.3, rb: 0.3, h: 0.025, seg: 20 }, leather, 0, 0.17, 0);
    this.prim(hat, { t: 'cyl', rt: 0.15, rb: 0.18, h: 0.15, seg: 16 }, leatherLight, 0, 0.25, 0);
    const hood = this.extra(this.head, this.headwear, 'hood');
    this.ellipsoid(hood, 0.225, 0.245, 0.205, 0, 0.02, 0.07, clothLight, 18, 12);
    this.ellipsoid(hood, 0.2, 0.06, 0.17, 0, -0.205, 0.02, cloth, 14, 8, MID); // draped collar

    // Articulated legs: thigh -> knee joint -> shin and boot.
    this.legL.position.set(-0.135, 0.82, 0);
    this.legR.position.set(0.135, 0.82, 0);
    for (const [leg, shin] of [[this.legL, this.shinL], [this.legR, this.shinR]] as const) {
      this.capsule(leg, 0.105, 0.32, 0, -0.19, 0, cloth);
      this.ellipsoid(leg, 0.09, 0.075, 0.045, 0, -0.34, -0.05, leather, 12, 8, MID);
      shin.position.y = -0.36;
      leg.add(shin);
      this.capsule(shin, 0.082, 0.31, 0, -0.13, 0, clothLight);
      this.ellipsoid(shin, 0.088, 0.11, 0.085, 0, -0.07, 0.025, clothLight, 14, 10, MID); // calf
      this.ellipsoid(shin, 0.088, 0.05, 0.085, 0, 0.02, 0.01, clothLight, 10, 6, FINE); // knee fold
      this.box(shin, 0.18, 0.065, 0.12, 0, -0.25, -0.006, leather, MID);
      this.box(shin, 0.16, 0.13, 0.28, 0, -0.375, -0.065, boot);
      this.box(shin, 0.17, 0.035, 0.29, 0, -0.44, -0.065, leather, MID);
      this.box(shin, 0.11, 0.035, 0.025, 0, -0.29, -0.15, metal, FINE);
    }

    // Articulated arms: shoulder -> elbow joint -> forearm and glove.
    this.armL.position.set(-0.325, 1.36, 0);
    this.armR.position.set(0.325, 1.36, 0);
    for (const [arm, fore, inner] of [[this.armL, this.foreL, 1], [this.armR, this.foreR, -1]] as const) {
      this.ellipsoid(arm, 0.108, 0.1, 0.1, 0, -0.01, 0, cloth, 16, 12, MID); // deltoid blends arm into torso
      this.capsule(arm, 0.09, 0.31, 0, -0.19, 0, cloth);
      fore.position.y = -0.34;
      arm.add(fore);
      this.ellipsoid(fore, 0.075, 0.05, 0.075, 0, 0.0, 0.01, cloth, 10, 6, FINE); // elbow fold
      this.capsule(fore, 0.071, 0.27, 0, -0.13, -0.006, clothLight);
      this.ellipsoid(fore, 0.072, 0.085, 0.075, 0, -0.3, -0.018, leather, 12, 8, MID);
      this.ellipsoid(fore, 0.056, 0.05, 0.035, 0, -0.395, -0.02, skinShade, 14, 10); // wrist-to-palm blend
      this.ellipsoid(fore, 0.052, 0.045, 0.027, 0, -0.438, -0.026, skinShade, 14, 10); // palm
      // Four fingers (two phalanges, slightly curled) and a two-part thumb.
      const finger = [0.9, 1.0, 0.95, 0.78]; // length factors; one shared geometry, scaled per finger
      for (let i = 0; i < 4; i++) {
        const k = new THREE.Group();
        k.position.set((i - 1.5) * 0.0215, -0.472, -0.03);
        k.rotation.x = 0.28 + i * 0.04;
        fore.add(k);
        const f = finger[i]!;
        this.capsule(k, 0.0092, 0.036, 0, -0.018 * f, 0, skinShade, FINE).scale.y = f;
        const j = new THREE.Group();
        j.position.y = -0.036 * f;
        j.rotation.x = 0.5;
        k.add(j);
        this.capsule(j, 0.0082, 0.03, 0, -0.015 * f, 0, skinShade, FINE).scale.y = f;
      }
      const th = new THREE.Group();
      th.position.set(inner * 0.047, -0.425, -0.04);
      th.rotation.set(0.35, 0, inner * 0.55);
      fore.add(th);
      this.capsule(th, 0.0115, 0.03, 0, -0.015, 0, skinShade, FINE);
      const th2 = new THREE.Group();
      th2.position.y = -0.03; th2.rotation.x = 0.35;
      th.add(th2);
      this.capsule(th2, 0.0105, 0.026, 0, -0.013, 0, skinShade, FINE);
      this.box(fore, 0.15, 0.055, 0.15, 0, -0.2, 0, leather, MID);
    }
    this.skinMats.push(skinShade);

    // Held equipment attaches to the right hand.
    this.hand.position.set(0, -0.4, -0.04);
    this.foreR.add(this.hand);
    const wood = this.fixed('wood', { color: 0x6b4a2c, roughness: 0.9 });
    const stone = this.fixed('stone', { color: 0x8a877e, roughness: 0.85 });
    const axe = this.extra(this.hand, this.held, 'axe');
    this.box(axe, 0.045, 0.7, 0.045, 0, -0.05, -0.1, wood).rotation.x = 1.2;
    this.box(axe, 0.05, 0.16, 0.2, 0, 0.1, -0.5, stone);
    const pick = this.extra(this.hand, this.held, 'pickaxe');
    this.box(pick, 0.045, 0.75, 0.045, 0, -0.05, -0.1, wood).rotation.x = 1.2;
    this.box(pick, 0.05, 0.07, 0.5, 0, 0.1, -0.52, metal);
    const spear = this.extra(this.hand, this.held, 'spear');
    this.box(spear, 0.04, 1.5, 0.04, 0, 0, -0.1, wood).rotation.x = 1.45;
    this.prim(spear, { t: 'cone', r: 0.05, h: 0.22, seg: 6 }, stone, 0, 0.12, -0.9).rotation.x = -Math.PI / 2;
    const hammer = this.extra(this.hand, this.held, 'hammer');
    this.box(hammer, 0.04, 0.4, 0.04, 0, -0.02, -0.1, wood).rotation.x = 1.2;
    this.box(hammer, 0.09, 0.09, 0.2, 0, 0.05, -0.3, stone);
    const torch = this.extra(this.hand, this.held, 'torch');
    this.box(torch, 0.04, 0.5, 0.04, 0, 0.1, -0.05, wood);
    this.ellipsoid(torch, 0.07, 0.07, 0.07, 0, 0.4, -0.05, this.fixed('flame', { color: 0xff8a3d, roughness: 0.5, emissive: 0xff8a3d, emissiveIntensity: 0.9 }), 8, 6);
    const flask = this.extra(this.hand, this.held, 'flask');
    this.ellipsoid(flask, 0.07, 0.07, 0.07, 0, 0.02, -0.12, this.fixed('flaskGlass', { color: 0x7fd6c2, roughness: 0.5, emissive: 0x7fd6c2, emissiveIntensity: 0.9 }), 10, 8);
    this.prim(flask, { t: 'cyl', rt: 0.02, rb: 0.02, h: 0.09, seg: 8 }, metal, 0, 0.1, -0.12);
    const book = this.extra(this.hand, this.held, 'notebook');
    this.box(book, 0.17, 0.02, 0.22, 0, 0.0, -0.14, leatherLight);

    // Carried crate (held at the chest).
    this.torso.add(this.carryCrate);
    this.box(this.carryCrate, 0.5, 0.34, 0.34, 0, -0.08, -0.42, wood);
    this.box(this.carryCrate, 0.52, 0.04, 0.36, 0, 0.1, -0.42, leather);
    this.carryCrate.visible = false;

    this.setAppearance(DEFAULT_APPEARANCE);
    this.setHeld('none');
    this.setMaterialDetail(CHARACTER_QUALITY_PROFILES[getCharacterQuality()].materialDetail);
    liveAvatars.add(this);
  }

  /** Number of avatars that exist and have not been disposed (diagnostics and leak tests). */
  static get liveCount(): number { return liveAvatars.size; }

  /** The expression currently showing from an explicit call or the current action (null-safe for replication). */
  get activeExpression(): ExpressionName { return this.face.effectiveExpression; }

  /** Current material detail (null only while the constructor is running). */
  get materialDetail(): MaterialDetail | null { return this.detail; }
  /** True while procedural bump textures are attached to this avatar's skin and cloth. */
  get hasBumpTextures(): boolean { return this.bumpTextures !== null; }

  /**
   * lite: no sheen and no bump (cheapest fragment work, for phones and low-end GPUs); standard: sheen only;
   * full: sheen and micro-bump. Reversible at runtime; shared textures are acquired and released with reference counts.
   */
  setMaterialDetail(detail: MaterialDetail): void {
    if (this.disposed || this.petrified || detail === this.detail) return;
    this.detail = detail;
    const sheenOn = detail !== 'lite';
    const set = (list: THREE.MeshPhysicalMaterial[], base: number): void => {
      for (const m of list) { const goal = sheenOn ? base : 0; if (m.sheen !== goal) { m.sheen = goal; m.needsUpdate = true; } }
    };
    set(this.skinPhys, SKIN_SHEEN);
    set(this.fabricPhys, FABRIC_SHEEN);
    const wantBump = detail === 'full';
    if (wantBump && !this.bumpTextures) {
      const skin = acquireBumpTexture('skin'); const weave = acquireBumpTexture('weave');
      this.textureKeys.push(skin.key, weave.key);
      this.bumpTextures = { skin: skin.texture, weave: weave.texture };
      for (const m of this.skinPhys) { m.bumpMap = skin.texture; m.bumpScale = 0.35; m.needsUpdate = true; }
      for (const m of this.fabricPhys) { m.bumpMap = weave.texture; m.bumpScale = 0.4; m.needsUpdate = true; }
    } else if (!wantBump && this.bumpTextures) {
      for (const m of [...this.skinPhys, ...this.fabricPhys]) { m.bumpMap = null; m.needsUpdate = true; }
      for (const k of this.textureKeys) sharedTextures.release(k);
      this.textureKeys.length = 0;
      this.bumpTextures = null;
    }
  }

  get currentAppearance(): Readonly<CharacterAppearance> { return this.appearance; }

  /** Current level of detail (0 = full, 2 = far). */
  get lod(): CharacterLod { return this.lodLevel; }
  /** Hip pivots (left, right), used to build the distant stand-in. */
  get legPivots(): readonly [THREE.Object3D, THREE.Object3D] { return [this.legL, this.legR]; }
  /** True when the last `updateLod` distance was beyond the cull distance; callers may hide the avatar. */
  get isCulled(): boolean { return this.lodCulled; }
  /** True once `dispose` has run. */
  get isDisposed(): boolean { return this.disposed; }

  /** Triangles in the parts drawn at the current level (parts hidden by appearance toggles are included). */
  get triangleEstimate(): number {
    let total = 0;
    for (const p of this.parts) if (p.mesh.visible) total += triangleCount(specForLod(p.spec, this.lodLevel));
    return total;
  }
  /** Number of meshes drawn at the current level (parts hidden by appearance toggles are included). */
  get meshCount(): number { return this.parts.reduce((n, p) => n + (p.mesh.visible ? 1 : 0), 0); }

  /** Switches level of detail: re-tessellates shared geometry, hides fine parts and trims shadow casting. */
  setLod(level: CharacterLod): void {
    if (this.disposed || level === this.lodLevel) return;
    this.lodLevel = level;
    for (const p of this.parts) {
      const spec = specForLod(p.spec, level);
      if (geoKey(spec) !== p.key) {
        const next = acquireGeometry(spec);
        sharedGeometries.release(p.key);
        p.key = next.key;
        p.mesh.geometry = next.geometry;
      }
      p.mesh.visible = level <= p.tier;
      p.mesh.castShadow = level < 2 || p.tier === BASE;
      p.mesh.receiveShadow = level < 2;
    }
  }

  /** Picks the level for a camera distance (with hysteresis) and applies it. */
  updateLod(distance: number): LodSelection {
    const sel = selectCharacterLod(distance, getCharacterQuality(), this.lodLevel);
    this.lodCulled = sel.culled;
    this.setLod(sel.lod);
    return sel;
  }

  /**
   * Character appearance. Claude 3's CharacterAppearance model is authoritative; the (skin, hair)
   * hex-colour form is the Claude 6 lobby/panel bridge and only recolours the existing materials.
   */
  setAppearance(a: CharacterAppearance): void;
  setAppearance(skin: number, hair: number): void;
  setAppearance(a: CharacterAppearance | number, hair?: number): void {
    if (typeof a === 'number') {
      const skin = new THREE.Color(a);
      this.applySkin(skin);
      const hc = new THREE.Color(hair ?? 0x211d1a);
      this.hairMats[0]?.color.copy(hc);
      this.hairMats[1]?.color.copy(hc).multiplyScalar(1.5);
      return;
    }
    this.appearance = { ...a };
    this.applySkin(new THREE.Color(SKIN_TONES[a.skinTone] ?? SKIN_TONES[2] ?? 0xb98262));
    const hc = new THREE.Color(HAIR_COLORS[a.hairColor] ?? 0x211d1a);
    this.hairMats[0]?.color.copy(hc);
    this.hairMats[1]?.color.copy(hc).multiplyScalar(1.5);
    this.irisMat.color.set(EYE_COLORS[a.eyeColor] ?? 0x25211e);
    this.setOutfitColor(a.outfitColor);
    this.hairBase.visible = a.hairStyle !== 'bald' && a.hairStyle !== 'mohawk';
    this.hairBase.scale.set(1, a.hairStyle === 'cropped' ? 0.8 : 1, 1);
    for (const [k, g] of Object.entries(this.hairExtras)) g.visible = a.hairStyle === k;
    for (const [k, g] of Object.entries(this.facial)) g.visible = a.facialHair === k;
    for (const [k, g] of Object.entries(this.headwear)) g.visible = a.headwear === k;
    for (const [k, g] of Object.entries(this.outfitExtras)) g.visible = a.outfit === k;
    this.pack.visible = a.backpack;
    this.group.scale.set(a.build, a.height, a.build);
    this.faceShape = a.face;
    this.browStyle = a.brows;
    this.applyHeadShape();
    this.applyBrowStyle();
  }

  /** Applies one of the named survivor presets (appearance and face personality). */
  applyPreset(id: CharacterId): void {
    this.setAppearance(presetAppearance(id));
    this.face.profile = faceProfileFor(id);
  }

  setFaceProfile(profile: FaceProfile): void { this.face.profile = profile; }

  /** Sets a facial expression. `holdSeconds` > 0 returns to the resting look afterwards. */
  setExpression(name: ExpressionName, intensity = 1, holdSeconds = 0): void { this.face.setExpression(name, intensity, holdSeconds); }

  /** Claude 6 lobby/panel bridge: maps the legacy hair-style names onto Claude 3 styles. */
  setHairStyle(style: 'short' | 'swept' | 'tied' | 'curly' | 'long'): void {
    this.setAppearance({ ...this.appearance, hairStyle: style });
  }

  /** Claude 6 bridge: accessories that exist in Claude 3's headwear set are applied, the rest are ignored. */
  setAccessory(accessory: 'none' | 'goggles' | 'headband' | 'scarf' | 'respirator' | 'helmet' | 'pauldron' | 'radio'): void {
    const headwear = accessory === 'goggles' ? 'goggles' : accessory === 'headband' ? 'headband' : accessory === 'helmet' ? 'hat' : 'none';
    this.setAppearance({ ...this.appearance, headwear });
  }

  setFacePreset(preset: 'classic' | 'round' | 'angular'): void {
    this.faceShape = preset;
    this.applyHeadShape();
  }

  /** `color` is 0xRRGGBB. */
  setOutfitColor(color: number): void {
    const base = new THREE.Color(color);
    this.appearance.outfitColor = color;
    const main = this.outfitMaterials[0];
    const light = this.outfitMaterials[1];
    if (main) { main.color.copy(base); this.tintSheen(main, base); }
    if (light) { light.color.copy(base).multiplyScalar(1.28); this.tintSheen(light, base); }
  }

  /** Turns the whole figure to weathered stone (translucent so a living twin can show through). */
  petrify(tint: number, moss = 0): THREE.MeshStandardMaterial {
    const stone = new THREE.MeshStandardMaterial({ color: tint, roughness: 0.96, metalness: 0, transparent: true });
    const mossy = moss > 0 ? new THREE.MeshStandardMaterial({ color: 0x59694a, roughness: 1, transparent: true }) : null;
    let i = 0;
    this.group.traverse((o) => { if (o instanceof THREE.Mesh) { o.material = mossy && (i++ % 7 === 0) ? mossy : stone; o.castShadow = true; } });
    this.releaseMaterials();
    this.petrified = true;
    this.stoneMaterials = mossy ? [stone, mossy] : [stone];
    return stone;
  }

  /** Fades a petrified figure (1 = full stone, 0 = invisible). */
  setStoneOpacity(o: number): void { for (const m of this.stoneMaterials) m.opacity = o; }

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

  /** Maps a face pose onto the eyelids, brows, eyes, cheeks and mouth. Never changes mesh visibility. */
  applyFace(f: Readonly<FacePose>): void {
    const r = this.rig;
    r.lidL.scale.y = Math.max(0.001, Math.min(1, f.lidL));
    r.lidR.scale.y = Math.max(0.001, Math.min(1, f.lidR));
    const style = BROW_STYLES[this.browStyle];
    const brow = (m: THREE.Mesh, side: number, raise: number, angle: number): void => {
      m.position.y = BROW_Y + raise * 0.02;
      m.rotation.z = side * (style.angle - 0.02 + angle * 0.38);
    };
    brow(r.browL, -1, f.browRaiseL, f.browAngleL);
    brow(r.browR, 1, f.browRaiseR, f.browAngleR);
    // Eyes: irises, pupils and catchlights move together inside the eye white.
    const dx = f.lookX * 0.011; const dy = f.lookY * 0.008;
    const eye = (iris: THREE.Mesh, pupil: THREE.Mesh, glint: THREE.Mesh, side: number): void => {
      const x = side * EYE_X + dx;
      iris.position.x = x; iris.position.y = EYE_Y + dy;
      pupil.position.x = x; pupil.position.y = EYE_Y + dy;
      glint.position.x = x - side * 0.004; glint.position.y = EYE_Y + dy + 0.008;
    };
    eye(r.irisL, r.pupilL, r.catchL, -1);
    eye(r.irisR, r.pupilR, r.catchR, 1);
    // Mouth.
    const open = Math.max(0, Math.min(1, f.mouthOpen));
    const smile = Math.max(-1, Math.min(1, f.smile));
    r.lipLower.position.y = -0.092 - open * 0.02;
    r.lipUpper.position.y = LIP_Y + smile * 0.002;
    r.lipUpper.scale.x = 0.034 * (1 + smile * 0.12);
    r.lipLower.scale.x = 0.03 * (1 + smile * 0.12);
    r.cavity.position.y = -0.0845 - open * 0.0095;
    r.cavity.scale.y = 0.0005 + open * 0.0125;
    const corner = (m: THREE.Mesh, side: number): void => {
      m.position.x = side * 0.034 * (1 + smile * 0.1);
      m.position.y = -0.085 + smile * 0.012 - open * 0.006;
    };
    corner(r.cornerL, -1);
    corner(r.cornerR, 1);
    // Cheeks rise with a smile.
    const cheek = Math.max(0, Math.min(1, f.cheek));
    for (const m of [r.cheekL, r.cheekR]) { m.position.y = -0.025 + cheek * 0.012; m.scale.y = 0.032 * (1 + cheek * 0.25); }
  }

  /** Full animation step used by the local player. */
  step(dt: number, input: AnimInput): void {
    if (this.disposed) return;
    // Distant characters sample their animation at a reduced rate.
    const interval = LOD_ANIM_INTERVAL[this.lodLevel];
    this.animAccum += dt;
    if (interval > 0 && this.animAccum < interval) return;
    const d = this.animAccum;
    this.animAccum = 0;
    this.clock += d;
    this.applyPose(this.anim.update(d, input));
    if (this.lodLevel >= 2) return;
    // Face: automatic expression from the current action, blinking, gaze and speech.
    this.applyFace(this.face.update(d, { action: this.anim.action?.state ?? null, submerged: input.diving }));
    // Breathing and hair follow-through (cheap, skipped at the far level).
    const b = Math.sin(this.clock * 1.9) * 0.5 + 0.5;
    this.torso.scale.set(1 + b * 0.008, 1 + b * 0.012, 1 + b * 0.018);
    const lagGoal = -Math.min(input.speed * 0.03, 0.26) + Math.max(-0.12, Math.min(0.12, -input.vy * 0.01));
    this.hairLag += (lagGoal - this.hairLag) * Math.min(1, d * 8);
    for (const key of ['long', 'tied', 'bun']) { const g = this.hairExtras[key]; if (g) g.rotation.x = this.hairLag; }
  }

  /** Legacy simple path (remote peers and the title lobby). `speed` is horizontal units/s. */
  animate(dt: number, speed: number, grounded: boolean, crouched = false): void {
    this.legacy.speed = speed; this.legacy.grounded = grounded; this.legacy.crouched = crouched; this.legacy.vy = grounded ? 0 : -1;
    this.step(dt, this.legacy);
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    liveAvatars.delete(this);
    this.group.removeFromParent();
    for (const p of this.parts) sharedGeometries.release(p.key);
    this.parts.length = 0;
    this.releaseMaterials();
    for (const m of this.stoneMaterials) m.dispose();
    this.stoneMaterials = [];
  }

  // ---- internals ----------------------------------------------------------------------------

  private applyHeadShape(): void {
    const s = FACE_SHAPES[this.faceShape] ?? FACE_SHAPES.classic;
    this.head.scale.set(HEAD_BASE * s.x, HEAD_BASE * s.y, HEAD_BASE * s.z);
    this.rig.jaw.scale.set(0.132 * s.jaw, 0.09, 0.13);
  }

  private applyBrowStyle(): void {
    const s = BROW_STYLES[this.browStyle];
    for (const m of [this.rig.browL, this.rig.browR]) m.scale.set(s.wide, s.thick, 1);
  }

  private applySkin(skin: THREE.Color): void {
    this.skinMats[0]?.color.copy(skin);
    this.skinMats[1]?.color.copy(skin).multiplyScalar(0.82);
    // Lips: the skin colour pushed towards a warm red.
    this.lipMat.color.copy(skin).lerp(new THREE.Color(0x9b3f3a), 0.5).multiplyScalar(0.9);
    for (const m of this.skinMats) {
      const phys = m as THREE.MeshPhysicalMaterial;
      if (phys.isMeshPhysicalMaterial) phys.sheenColor.copy(skin).lerp(new THREE.Color(0xffffff), 0.5);
    }
  }

  private tintSheen(m: THREE.MeshStandardMaterial, base: THREE.Color): void {
    const phys = m as THREE.MeshPhysicalMaterial;
    if (phys.isMeshPhysicalMaterial) phys.sheenColor.copy(base).lerp(new THREE.Color(0xffffff), 0.45);
  }

  /** Disposes materials this avatar owns and releases its shared materials and textures. */
  private releaseMaterials(): void {
    for (const m of this.ownedMaterials) m.dispose();
    this.ownedMaterials.length = 0;
    for (const k of this.sharedMaterialKeys) sharedMaterials.release(k);
    this.sharedMaterialKeys.length = 0;
    for (const k of this.textureKeys) sharedTextures.release(k);
    this.textureKeys.length = 0;
    this.bumpTextures = null;
    this.skinPhys.length = 0;
    this.fabricPhys.length = 0;
  }

  private own<T extends THREE.Material>(m: T): T { this.ownedMaterials.push(m); return m; }

  /** Material for a part whose colour never changes per character: shared unless `privateMaterials`. */
  private fixed(id: string, spec: StaticMaterialSpec): THREE.MeshStandardMaterial {
    if (this.privateMaterials) return this.own(createStaticMaterial(spec));
    const r = acquireStaticMaterial(id, spec);
    this.sharedMaterialKeys.push(r.key);
    return r.material;
  }

  private skinMaterial(color: number, roughness: number): THREE.MeshPhysicalMaterial {
    const m = this.own(new THREE.MeshPhysicalMaterial({ color, roughness, metalness: 0 }));
    m.sheen = SKIN_SHEEN; m.sheenRoughness = 0.6; m.sheenColor.set(0xffd2b8);
    this.skinPhys.push(m);
    return m;
  }

  private fabric(color: number): THREE.MeshPhysicalMaterial {
    const m = this.own(new THREE.MeshPhysicalMaterial({ color, roughness: 0.92, metalness: 0 }));
    m.sheen = FABRIC_SHEEN; m.sheenRoughness = 0.7; m.sheenColor.set(0xffffff);
    this.fabricPhys.push(m);
    return m;
  }

  private extra(parent: THREE.Object3D, store: Record<string, THREE.Group>, key: string): THREE.Group {
    const g = new THREE.Group();
    parent.add(g);
    store[key] = g;
    return g;
  }

  private box(parent: THREE.Object3D, w: number, h: number, d: number, x: number, y: number, z: number, material: THREE.Material, tier: CharacterLod = BASE): THREE.Mesh {
    return this.part(parent, { t: 'box', w, h, d }, material, x, y, z, tier);
  }

  private capsule(parent: THREE.Object3D, radius: number, length: number, x: number, y: number, z: number, material: THREE.Material, tier: CharacterLod = BASE): THREE.Mesh {
    return this.part(parent, { t: 'capsule', r: radius, l: length, cap: 6, seg: 16 }, material, x, y, z, tier);
  }

  private ellipsoid(
    parent: THREE.Object3D, rx: number, ry: number, rz: number,
    x: number, y: number, z: number, material: THREE.Material, widthSegments = 16, heightSegments = 12, tier: CharacterLod = BASE,
  ): THREE.Mesh {
    const mesh = this.part(parent, { t: 'sphere', w: widthSegments, h: heightSegments }, material, x, y, z, tier);
    mesh.scale.set(rx, ry, rz);
    return mesh;
  }

  private prim(parent: THREE.Object3D, spec: GeoSpec, material: THREE.Material, x: number, y: number, z: number, tier: CharacterLod = BASE): THREE.Mesh {
    return this.part(parent, spec, material, x, y, z, tier);
  }

  private part(parent: THREE.Object3D, spec: GeoSpec, material: THREE.Material, x: number, y: number, z: number, tier: CharacterLod): THREE.Mesh {
    const g = acquireGeometry(specForLod(spec, this.lodLevel));
    const mesh = new THREE.Mesh(g.geometry, material);
    mesh.position.set(x, y, z);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.visible = this.lodLevel <= tier;
    parent.add(mesh);
    this.parts.push({ mesh, spec, key: g.key, tier });
    return mesh;
  }
}
