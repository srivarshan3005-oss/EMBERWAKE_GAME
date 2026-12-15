import * as THREE from 'three';
import type { FrameInfo, GameContext, GameModule } from '@/shared/contracts/module';
import type { IWorldService } from '@/shared/contracts/world';
import { Tokens } from '@/shared/tokens';

interface GrassBlade {
  x: number;
  y: number;
  z: number;
  height: number;
  width: number;
  yaw: number;
  phase: number;
}

/**
 * Adds lightweight, original environmental detail around the active player:
 * overgrown pre-collapse landmarks, animated ground cover and drifting seed/pollen.
 * The core terrain and feature generator remain authoritative and untouched.
 */
export class WorldAtmosphereModule implements GameModule {
  readonly id = 'world-atmosphere';
  readonly dependsOn = ['world', 'player', 'flow'] as const;
  readonly optional = true;
  private ctx!: GameContext;
  private readonly root = new THREE.Group();
  private readonly ruins = new THREE.Group();
  private readonly grassRoot = new THREE.Group();
  private readonly moteRoot = new THREE.Group();
  private grassGeometry!: THREE.BufferGeometry;
  private grassMaterial!: THREE.MeshStandardMaterial;
  private grassMesh?: THREE.InstancedMesh;
  private grass: GrassBlade[] = [];
  private grassCenter = new THREE.Vector2(Number.NaN, Number.NaN);
  private moteGeometry!: THREE.BufferGeometry;
  private moteMaterial!: THREE.PointsMaterial;
  private motePoints!: THREE.Points;
  private moteBase: Float32Array = new Float32Array(0);
  private motePhase: Float32Array = new Float32Array(0);
  private readonly dummy = new THREE.Object3D();
  private readonly grassTint = new THREE.Color();

  init(ctx: GameContext): void {
    this.ctx = ctx;
    this.root.name = 'emberwake-world-atmosphere';
    this.ruins.name = 'forgotten-human-landmarks';
    this.grassRoot.name = 'wind-swept-ground-cover';
    this.moteRoot.name = 'floating-seed-dust';
    this.root.add(this.ruins, this.grassRoot, this.moteRoot);
    ctx.render.scene.add(this.root);

    this.grassGeometry = new THREE.ConeGeometry(0.042, 0.58, 4);
    this.grassGeometry.translate(0, 0.29, 0);
    this.grassMaterial = new THREE.MeshStandardMaterial({
      color: 0x6c8650, roughness: 1, vertexColors: true, side: THREE.DoubleSide,
    });
    this.createMotes();
    this.rebuildSceneDetail();

    ctx.events.on('game:started', () => this.rebuildSceneDetail());
  }

  update(frame: FrameInfo): void {
    const world = this.ctx.services.get(Tokens.World);
    const player = this.ctx.services.get(Tokens.Player).position;
    const phase = this.ctx.services.get(Tokens.Game).phase;
    const centerDistance = Math.hypot(player.x - this.grassCenter.x, player.z - this.grassCenter.y);
    if (!Number.isFinite(centerDistance) || centerDistance > 28) this.rebuildGrass(world, player.x, player.z);

    this.grassRoot.position.set(this.grassCenter.x, 0, this.grassCenter.y);
    this.animateGrass(frame.time);
    this.moteRoot.position.set(player.x, 0, player.z);
    this.moteRoot.visible = phase === 'playing';
    this.animateMotes(frame.time, world.clock.daylight);
  }

  dispose(): void {
    this.ctx.render.scene.remove(this.root);
    disposeTree(this.ruins);
    this.grassMesh?.removeFromParent();
    this.grassGeometry?.dispose();
    this.grassMaterial?.dispose();
    this.moteGeometry?.dispose();
    this.moteMaterial?.dispose();
  }

  private rebuildSceneDetail(): void {
    const world = this.ctx.services.get(Tokens.World);
    const player = this.ctx.services.get(Tokens.Player).position;
    disposeTree(this.ruins);
    this.ruins.clear();

    const seed = world.seed >>> 0;
    const stone = new THREE.MeshStandardMaterial({ color: 0x77776d, roughness: 0.96 });
    const paleStone = new THREE.MeshStandardMaterial({ color: 0xaaa28b, roughness: 0.94 });
    const darkMetal = new THREE.MeshStandardMaterial({ color: 0x3f4c4a, roughness: 0.68, metalness: 0.38 });
    const moss = new THREE.MeshStandardMaterial({ color: 0x536f48, roughness: 1 });
    const rust = new THREE.MeshStandardMaterial({ color: 0x754a35, roughness: 0.9, metalness: 0.12 });
    const start = { x: player.x, z: player.z };

    const sites = [
      this.findLand(world, start.x - 34, start.z - 50),
      this.findLand(world, start.x + 58, start.z - 30),
      this.findLand(world, start.x + 38, start.z + 58),
    ];
    if (sites[0]) this.buildBrokenObservatory(sites[0].x, sites[0].z, sites[0].y, stone, paleStone, moss, hash32(seed ^ 0x1a2b));
    if (sites[1]) this.buildCollapsedTransitGate(sites[1].x, sites[1].z, sites[1].y, stone, darkMetal, rust, hash32(seed ^ 0x3c4d));
    if (sites[2]) this.buildOvergrownSignalTower(sites[2].x, sites[2].z, sites[2].y, stone, paleStone, moss, hash32(seed ^ 0x5e6f));
    this.rebuildGrass(world, player.x, player.z);
  }

  private findLand(world: IWorldService, x: number, z: number): { x: number; y: number; z: number } | undefined {
    for (let ring = 0; ring < 9; ring++) {
      const r = ring * 4;
      for (let i = 0; i < 12; i++) {
        const a = i * Math.PI / 6;
        const px = x + Math.cos(a) * r;
        const pz = z + Math.sin(a) * r;
        const y = world.getHeightAt(px, pz);
        if (!world.isWater(px, pz) && world.getSlopeAt(px, pz) < 0.34 && y > world.waterLevel + 1) return { x: px, y, z: pz };
      }
    }
    return undefined;
  }

  private buildBrokenObservatory(x: number, z: number, y: number, stone: THREE.Material, pale: THREE.Material, moss: THREE.Material, seed: number): void {
    const group = new THREE.Group();
    group.position.set(x, y, z);
    group.rotation.y = (seed % 6283) / 1000;
    const add = (geo: THREE.BufferGeometry, material: THREE.Material, px: number, py: number, pz: number, rz = 0): THREE.Mesh => {
      const mesh = new THREE.Mesh(geo, material);
      mesh.position.set(px, py, pz);
      mesh.rotation.z = rz;
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      group.add(mesh);
      return mesh;
    };
    add(new THREE.BoxGeometry(1.7, 6.3, 1.65), stone, -4.1, 3.15, 0);
    add(new THREE.BoxGeometry(1.7, 5.5, 1.65), stone, 4.1, 2.75, 0, 0.025);
    add(new THREE.BoxGeometry(8.4, 1.1, 1.7), pale, -0.35, 6.0, 0, -0.025);
    add(new THREE.BoxGeometry(3.2, 0.82, 1.55), stone, 3.55, 6.6, 0.08, -0.54);
    add(new THREE.BoxGeometry(2.3, 0.48, 1.4), pale, -5.3, 0.35, 1.6, 0.18);
    add(new THREE.BoxGeometry(2.8, 0.38, 1.7), stone, 3.9, 0.22, -2.1, -0.12);
    add(new THREE.BoxGeometry(0.38, 3.2, 0.42), moss, -3.25, 1.8, -0.87, 0.08);
    add(new THREE.BoxGeometry(0.34, 2.1, 0.36), moss, 4.72, 1.15, 0.68, -0.11);
    const rootCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(-4.85, 0.18, -0.76), new THREE.Vector3(-4.25, 1.3, -0.58),
      new THREE.Vector3(-4.55, 2.7, -0.55), new THREE.Vector3(-4.05, 4.7, -0.7),
    ]);
    add(new THREE.TubeGeometry(rootCurve, 22, 0.075, 5, false), moss, 0, 0, 0);
    this.ruins.add(group);
  }

  private buildCollapsedTransitGate(x: number, z: number, y: number, stone: THREE.Material, metal: THREE.Material, rust: THREE.Material, seed: number): void {
    const group = new THREE.Group();
    group.position.set(x, y, z);
    group.rotation.y = (seed % 6283) / 1000;
    const pillarGeo = new THREE.BoxGeometry(1.2, 5.6, 1.15);
    const left = new THREE.Mesh(pillarGeo, stone);
    left.position.set(-3.6, 2.8, 0);
    left.castShadow = true; group.add(left);
    const right = new THREE.Mesh(pillarGeo, stone);
    right.position.set(3.6, 2.35, 0);
    right.rotation.z = 0.14;
    right.castShadow = true; group.add(right);
    const beam = new THREE.Mesh(new THREE.BoxGeometry(7.9, 0.75, 1.2), metal);
    beam.position.set(-0.2, 5.25, 0); beam.rotation.z = -0.08; beam.castShadow = true; group.add(beam);
    const panel = new THREE.Mesh(new THREE.BoxGeometry(2.3, 0.12, 2.7), rust);
    panel.position.set(0.2, 5.72, 0); panel.rotation.z = -0.4; group.add(panel);
    for (let i = 0; i < 5; i++) {
      const slab = new THREE.Mesh(new THREE.BoxGeometry(1.7, 0.3, 1.4), stone);
      slab.position.set(-4 + i * 1.9, 0.16 + (i % 2) * 0.08, (i % 2 ? -1.4 : 1.5));
      slab.rotation.y = (i - 2) * 0.18; slab.rotation.z = (i % 2 ? 0.08 : -0.06);
      slab.castShadow = true; group.add(slab);
    }
    this.ruins.add(group);
  }

  private buildOvergrownSignalTower(x: number, z: number, y: number, stone: THREE.Material, pale: THREE.Material, moss: THREE.Material, seed: number): void {
    const group = new THREE.Group();
    group.position.set(x, y, z);
    group.rotation.y = (seed % 6283) / 1000;
    const base = new THREE.Mesh(new THREE.BoxGeometry(4.6, 1.0, 4.2), stone);
    base.position.y = 0.5; base.castShadow = true; group.add(base);
    const shaft = new THREE.Mesh(new THREE.BoxGeometry(2.35, 6.3, 2.2), pale);
    shaft.position.set(0, 3.9, 0); shaft.castShadow = true; group.add(shaft);
    const brokenCap = new THREE.Mesh(new THREE.BoxGeometry(3.25, 0.7, 3.0), stone);
    brokenCap.position.set(0.4, 7.2, 0.1); brokenCap.rotation.z = 0.24; brokenCap.castShadow = true; group.add(brokenCap);
    const fallen = new THREE.Mesh(new THREE.BoxGeometry(2.3, 0.55, 1.8), stone);
    fallen.position.set(2.9, 0.28, 1.8); fallen.rotation.z = 0.18; group.add(fallen);
    for (let side = 0; side < 3; side++) {
      const xOff = side === 0 ? -0.8 : side === 1 ? 0.75 : 0.2;
      const curve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(xOff, 0.1, -1.13), new THREE.Vector3(xOff - 0.22, 1.7, -1.2),
        new THREE.Vector3(xOff + 0.18, 3.9, -1.16), new THREE.Vector3(xOff + 0.36, 5.8, -1.16),
      ]);
      const vine = new THREE.Mesh(new THREE.TubeGeometry(curve, 20, 0.065, 5, false), moss);
      group.add(vine);
    }
    this.ruins.add(group);
  }

  private rebuildGrass(world: IWorldService, centerX: number, centerZ: number): void {
    if (!this.grassMesh) {
      this.grassMesh = new THREE.InstancedMesh(this.grassGeometry, this.grassMaterial, 340);
      this.grassMesh.name = 'animated-grass-instances';
      this.grassMesh.castShadow = false;
      this.grassMesh.receiveShadow = true;
      this.grassRoot.add(this.grassMesh);
    }
    this.grassCenter.set(centerX, centerZ);
    this.grassRoot.position.set(centerX, 0, centerZ);
    let seed = (world.seed ^ Math.floor(centerX * 31) ^ Math.floor(centerZ * 73)) >>> 0;
    const rand = (): number => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 4294967296; };
    this.grass = [];
    const wanted = this.ctx.config.quality === 'low' ? 170 : this.ctx.config.quality === 'medium' ? 250 : 340;
    for (let i = 0; i < wanted; i++) {
      let x = 0; let z = 0; let y = 0;
      for (let attempt = 0; attempt < 6; attempt++) {
        x = (rand() - 0.5) * 84;
        z = (rand() - 0.5) * 84;
        y = world.getHeightAt(centerX + x, centerZ + z);
        if (!world.isWater(centerX + x, centerZ + z) && y > world.waterLevel + 0.2) break;
      }
      this.grass.push({
        x, y: y + 0.012, z,
        height: 0.65 + rand() * 0.72,
        width: 0.7 + rand() * 0.9,
        yaw: rand() * Math.PI * 2,
        phase: rand() * Math.PI * 2,
      });
    }
    this.animateGrass(0);
    this.grassMesh.computeBoundingSphere();
  }

  private animateGrass(time: number): void {
    if (!this.grassMesh) return;
    const q = new THREE.Quaternion();
    const pos = new THREE.Vector3();
    const scale = new THREE.Vector3();
    const e = new THREE.Euler();
    for (let i = 0; i < this.grass.length; i++) {
      const blade = this.grass[i]!;
      const gust = Math.sin(time * 0.82 + blade.phase) * 0.075 + Math.sin(time * 0.31 + blade.x * 0.12) * 0.055;
      e.set(gust, blade.yaw, gust * 0.8, 'YXZ');
      q.setFromEuler(e);
      pos.set(blade.x, blade.y, blade.z);
      scale.set(blade.width, blade.height, blade.width);
      this.dummy.position.copy(pos);
      this.dummy.quaternion.copy(q);
      this.dummy.scale.copy(scale);
      this.dummy.updateMatrix();
      this.grassMesh.setMatrixAt(i, this.dummy.matrix);
      const warmth = Math.max(0, Math.min(1, (Math.sin(blade.phase * 2.1) + 1) * 0.5));
      this.grassTint.setRGB(0.18 + warmth * 0.12, 0.31 + warmth * 0.16, 0.095 + warmth * 0.04);
      this.grassMesh.setColorAt(i, this.grassTint);
    }
    this.grassMesh.count = this.grass.length;
    this.grassMesh.instanceMatrix.needsUpdate = true;
    if (this.grassMesh.instanceColor) this.grassMesh.instanceColor.needsUpdate = true;
  }

  private createMotes(): void {
    const count = this.ctx.config.quality === 'low' ? 38 : this.ctx.config.quality === 'medium' ? 68 : 100;
    this.moteBase = new Float32Array(count * 3);
    this.motePhase = new Float32Array(count);
    let s = 0x61c88647;
    const rand = (): number => { s = (Math.imul(s ^ (s >>> 15), 1 | s) + 0x9e3779b9) >>> 0; return s / 4294967296; };
    const points = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      this.moteBase[i * 3] = (rand() - 0.5) * 56;
      this.moteBase[i * 3 + 1] = 1.4 + rand() * 12;
      this.moteBase[i * 3 + 2] = (rand() - 0.5) * 56;
      this.motePhase[i] = rand() * Math.PI * 2;
    }
    this.moteGeometry = new THREE.BufferGeometry();
    this.moteGeometry.setAttribute('position', new THREE.BufferAttribute(points, 3).setUsage(THREE.DynamicDrawUsage));
    this.moteMaterial = new THREE.PointsMaterial({
      color: 0xe6c98a, size: 0.075, sizeAttenuation: true, transparent: true,
      opacity: 0.28, depthWrite: false, blending: THREE.AdditiveBlending,
    });
    this.motePoints = new THREE.Points(this.moteGeometry, this.moteMaterial);
    this.motePoints.frustumCulled = false;
    this.moteRoot.add(this.motePoints);
  }

  private animateMotes(time: number, daylight: number): void {
    const attr = this.moteGeometry.getAttribute('position') as THREE.BufferAttribute;
    for (let i = 0; i < this.motePhase.length; i++) {
      const phase = this.motePhase[i]!;
      attr.setXYZ(
        i,
        this.moteBase[i * 3]! + Math.sin(time * 0.17 + phase) * 0.8,
        this.moteBase[i * 3 + 1]! + Math.sin(time * 0.32 + phase * 2) * 0.65,
        this.moteBase[i * 3 + 2]! + Math.cos(time * 0.13 + phase) * 0.7,
      );
    }
    attr.needsUpdate = true;
    this.moteMaterial.opacity = 0.12 + (1 - daylight) * 0.34;
    this.moteMaterial.color.set(daylight < 0.25 ? 0xe9d59d : 0xc8d9a2);
  }
}

function hash32(value: number): number {
  let x = value >>> 0;
  x ^= x >>> 16; x = Math.imul(x, 0x7feb352d);
  x ^= x >>> 15; x = Math.imul(x, 0x846ca68b);
  return (x ^ (x >>> 16)) >>> 0;
}

function disposeTree(root: THREE.Object3D): void {
  root.traverse((object) => {
    if (!(object instanceof THREE.Mesh)) return;
    object.geometry.dispose();
    const materials = Array.isArray(object.material) ? object.material : [object.material];
    for (const material of materials) material.dispose();
  });
}
