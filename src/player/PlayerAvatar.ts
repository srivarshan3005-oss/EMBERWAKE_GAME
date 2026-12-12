import * as THREE from 'three';

/**
 * Original, asset-free survivor character.
 *
 * The silhouette uses human proportions, layered field clothing, articulated limbs,
 * a weathered utility harness and a compact expedition pack. Materials are PBR-ready
 * so the figure reacts naturally to the game's sun, fog and shadows without external
 * paid assets or copied character designs.
 */
export class PlayerAvatar {
  readonly group = new THREE.Group();
  private readonly materials: THREE.Material[] = [];
  private readonly geometries: THREE.BufferGeometry[] = [];
  private readonly legL = new THREE.Group();
  private readonly legR = new THREE.Group();
  private readonly armL = new THREE.Group();
  private readonly armR = new THREE.Group();
  private readonly torso = new THREE.Group();
  private readonly head = new THREE.Group();
  private phase = 0;
  private readonly outfitMaterials: THREE.MeshStandardMaterial[] = [];

  constructor() {
    this.group.name = 'emberwake-player-avatar';
    this.group.add(this.torso, this.head, this.legL, this.legR, this.armL, this.armR);

    const cloth = this.material(0x46534d, 0.93);
    const clothLight = this.material(0x68766b, 0.95);
    this.outfitMaterials.push(cloth, clothLight);
    const leather = this.material(0x392d24, 0.88);
    const leatherLight = this.material(0x72543a, 0.9);
    const skin = this.material(0xb98262, 0.92);
    const skinShade = this.material(0x956348, 0.96);
    const hair = this.material(0x211d1a, 0.98);
    const hairLight = this.material(0x403128, 0.97);
    const boot = this.material(0x292721, 0.9);
    const metal = this.material(0x858276, 0.58, 0.52);
    const eyeWhite = this.material(0xe8e0d4, 0.45);
    const eyeDark = this.material(0x25211e, 0.35);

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
    // Shoulder panels and worn seam strips.
    this.ellipsoid(this.torso, 0.13, 0.075, 0.16, -0.245, 0.235, 0, leatherLight, 14, 10);
    this.ellipsoid(this.torso, 0.13, 0.075, 0.16, 0.245, 0.235, 0, leatherLight, 14, 10);
    this.box(this.torso, 0.028, 0.27, 0.014, -0.205, 0.015, -0.171, leatherLight);
    this.box(this.torso, 0.028, 0.27, 0.014, 0.205, 0.015, -0.171, leatherLight);

    // Expedition pack and harness, carried on the back (+Z).
    this.box(this.torso, 0.34, 0.39, 0.17, 0, 0.025, 0.235, leather);
    this.box(this.torso, 0.27, 0.19, 0.19, 0, 0.155, 0.255, leatherLight);
    this.box(this.torso, 0.25, 0.075, 0.2, 0, -0.11, 0.245, leather);
    this.box(this.torso, 0.045, 0.42, 0.035, -0.19, 0.015, 0.08, leatherLight);
    this.box(this.torso, 0.045, 0.42, 0.035, 0.19, 0.015, 0.08, leatherLight);
    this.box(this.torso, 0.04, 0.16, 0.03, -0.205, -0.105, 0.02, metal);
    this.box(this.torso, 0.04, 0.16, 0.03, 0.205, -0.105, 0.02, metal);
    // A bedroll and a small utility pouch make the silhouette readable at a distance.
    this.ellipsoid(this.torso, 0.22, 0.07, 0.075, 0, 0.265, 0.285, clothLight, 16, 10);
    this.box(this.torso, 0.13, 0.16, 0.085, -0.32, -0.12, 0.02, leather);
    this.box(this.torso, 0.14, 0.035, 0.09, -0.32, -0.045, 0.02, leatherLight);

    // Head and face. Forward is -Z, matching the default player heading.
    this.head.position.y = 1.61;
    this.ellipsoid(this.head, 0.17, 0.205, 0.155, 0, 0, 0, skin, 22, 16);
    this.ellipsoid(this.head, 0.132, 0.09, 0.13, 0, -0.105, -0.012, skinShade, 18, 12);
    this.ellipsoid(this.head, 0.185, 0.09, 0.17, 0, 0.145, 0.005, hair, 20, 12);
    this.ellipsoid(this.head, 0.175, 0.065, 0.12, 0, 0.19, -0.045, hairLight, 18, 10);
    this.ellipsoid(this.head, 0.045, 0.12, 0.09, -0.145, 0.015, 0.015, hair, 12, 10);
    this.ellipsoid(this.head, 0.045, 0.12, 0.09, 0.145, 0.015, 0.015, hair, 12, 10);
    this.ellipsoid(this.head, 0.028, 0.05, 0.035, 0, -0.018, -0.158, skinShade, 12, 8); // nose
    for (const side of [-1, 1]) {
      this.ellipsoid(this.head, 0.036, 0.025, 0.012, side * 0.071, 0.035, -0.145, eyeWhite, 12, 8);
      this.ellipsoid(this.head, 0.014, 0.019, 0.008, side * 0.071, 0.035, -0.156, eyeDark, 10, 8);
      const brow = this.box(this.head, 0.074, 0.016, 0.025, side * 0.071, 0.071, -0.146, hair);
      brow.rotation.z = side * -0.08;
      this.ellipsoid(this.head, 0.03, 0.055, 0.035, side * 0.17, -0.01, 0, skin, 10, 8);
    }
    this.ellipsoid(this.head, 0.115, 0.035, 0.09, 0, -0.13, -0.055, hairLight, 14, 8); // subtle stubble
    this.box(this.head, 0.16, 0.025, 0.018, 0, -0.082, -0.139, skinShade);

    // Neck and a folded scarf at the collar.
    this.capsule(this.torso, 0.075, 0.12, 0, 0.37, 0, skin);
    this.ellipsoid(this.torso, 0.19, 0.075, 0.16, 0, 0.315, -0.01, leatherLight, 16, 10);

    // Articulated legs: layered trousers, knee guards, cuffs and boots.
    this.legL.position.set(-0.135, 0.82, 0);
    this.legR.position.set(0.135, 0.82, 0);
    for (const leg of [this.legL, this.legR]) {
      this.capsule(leg, 0.105, 0.32, 0, -0.19, 0, cloth);
      this.capsule(leg, 0.082, 0.31, 0, -0.49, 0, clothLight);
      this.ellipsoid(leg, 0.09, 0.075, 0.045, 0, -0.34, -0.05, leather, 12, 8);
      this.box(leg, 0.18, 0.065, 0.12, 0, -0.61, -0.006, leather);
      this.box(leg, 0.16, 0.13, 0.28, 0, -0.735, -0.065, boot);
      this.box(leg, 0.17, 0.035, 0.29, 0, -0.8, -0.065, leather);
      this.box(leg, 0.11, 0.035, 0.025, 0, -0.65, -0.15, metal);
    }

    // Articulated arms with jacket sleeves, forearms and gloves.
    this.armL.position.set(-0.325, 1.36, 0);
    this.armR.position.set(0.325, 1.36, 0);
    for (const arm of [this.armL, this.armR]) {
      this.capsule(arm, 0.09, 0.31, 0, -0.19, 0, cloth);
      this.capsule(arm, 0.071, 0.27, 0, -0.47, -0.006, clothLight);
      this.ellipsoid(arm, 0.072, 0.085, 0.075, 0, -0.64, -0.018, leather, 12, 8);
      this.ellipsoid(arm, 0.064, 0.085, 0.065, 0, -0.73, -0.02, skinShade, 12, 8);
      this.box(arm, 0.15, 0.055, 0.15, 0, -0.54, 0, leather);
    }
    this.armL.rotation.z = -0.035;
    this.armR.rotation.z = 0.035;

    // Small metal fasteners catch the changing light.
    for (const x of [-0.205, 0.205]) {
      this.ellipsoid(this.torso, 0.018, 0.018, 0.012, x, 0.12, -0.184, metal, 8, 6);
      this.ellipsoid(this.torso, 0.018, 0.018, 0.012, x, -0.02, -0.184, metal, 8, 6);
    }
  }

  /** `speed` is horizontal speed in units/s. */
  setOutfitColor(color: number): void {
    const base = new THREE.Color(color);
    this.outfitMaterials[0]?.color.copy(base);
    this.outfitMaterials[1]?.color.copy(base).multiplyScalar(1.28);
  }

  /** `speed` is horizontal speed in units/s. */
  animate(dt: number, speed: number, grounded: boolean): void {
    const moving = Math.min(speed / 5.6, 1);
    this.phase += dt * (2.8 + speed * 1.15);
    const swing = Math.sin(this.phase) * (grounded ? moving * 0.58 : 0.16);
    this.legL.rotation.x = swing;
    this.legR.rotation.x = -swing;
    this.armL.rotation.x = -swing * 0.72;
    this.armR.rotation.x = swing * 0.72;
    const breath = Math.sin(this.phase * 0.42) * 0.008;
    this.torso.scale.y = 1 + breath;
    this.head.rotation.z = Math.sin(this.phase * 0.35) * 0.012;
    if (!grounded) {
      this.armL.rotation.z = -0.18;
      this.armR.rotation.z = 0.18;
    } else {
      this.armL.rotation.z = -0.035;
      this.armR.rotation.z = 0.035;
    }
  }

  dispose(): void {
    this.group.removeFromParent();
    for (const geometry of this.geometries) geometry.dispose();
    for (const material of this.materials) material.dispose();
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
