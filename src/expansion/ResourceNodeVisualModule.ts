import * as THREE from 'three';
import type { FrameInfo, GameContext, GameModule } from '@/shared/contracts/module';
import { Tokens } from '@/shared/tokens';
import { GameplayApiToken } from '@/gameplay/FoundationGameplayModule';
import type { ResourceNode } from '@/gameplay';

/**
 * Renders the same deterministic resource nodes used by the gameplay API.
 * Depleted nodes disappear from the scene and return when the resource manager respawns them.
 * Instanced meshes keep draw calls low; no separate decorative-only resource state is created.
 */
export class ResourceNodeVisualModule implements GameModule {
  readonly id = 'resource-node-visuals';
  readonly dependsOn = ['gameplay', 'player', 'world'] as const;
  readonly optional = true;

  private ctx!: GameContext;
  private readonly root = new THREE.Group();
  private readonly geometries = new Map<string, THREE.BufferGeometry>();
  private readonly materials = new Map<string, THREE.MeshStandardMaterial>();
  private readonly dummy = new THREE.Object3D();
  private lastX = Number.NaN;
  private lastZ = Number.NaN;
  private refreshIn = 0;
  private readonly offs: Array<() => void> = [];

  init(ctx: GameContext): void {
    this.ctx = ctx;
    this.root.name = 'gameplay-resource-nodes';
    ctx.render.scene.add(this.root);
    this.createSharedAssets();
    this.offs.push(ctx.events.on('resource:depleted', () => this.rebuild()));
    this.rebuild();
  }

  update(frame: FrameInfo): void {
    if (this.ctx.services.get(Tokens.Game).phase !== 'playing') return;
    const p = this.ctx.services.get(Tokens.Player).position;
    this.refreshIn -= frame.realDt;
    const moved = Math.hypot(p.x - this.lastX, p.z - this.lastZ) > 12;
    if (moved || this.refreshIn <= 0) this.rebuild();
  }

  dispose(): void {
    for (const off of this.offs) off();
    this.offs.length = 0;
    this.ctx.render.scene.remove(this.root);
    this.clearInstances();
    for (const geometry of this.geometries.values()) geometry.dispose();
    for (const material of this.materials.values()) material.dispose();
    this.geometries.clear();
    this.materials.clear();
  }

  private createSharedAssets(): void {
    const ico = new THREE.IcosahedronGeometry(0.72, 0);
    const rock = new THREE.DodecahedronGeometry(0.62, 0);
    const trunk = new THREE.CylinderGeometry(0.18, 0.27, 2.25, 6);
    trunk.translate(0, 1.12, 0);
    const crown = new THREE.IcosahedronGeometry(1.35, 1);
    crown.translate(0, 3.0, 0);
    const plant = new THREE.ConeGeometry(0.42, 1.05, 5);
    plant.translate(0, 0.52, 0);
    const log = new THREE.CylinderGeometry(0.18, 0.2, 1.4, 6);
    log.rotateZ(Math.PI / 2);
    log.translate(0, 0.18, 0);
    const fish = new THREE.TorusGeometry(0.45, 0.055, 5, 12);
    fish.rotateX(Math.PI / 2);

    this.geometries.set('rock', rock);
    this.geometries.set('ico', ico);
    this.geometries.set('tree-trunk', trunk);
    this.geometries.set('tree-crown', crown);
    this.geometries.set('plant', plant);
    this.geometries.set('log', log);
    this.geometries.set('fish', fish);

    const colors: Record<string, number> = {
      rock: 0x85877e, copper: 0xa76b43, iron: 0x626d73, clay: 0x9b7054,
      sand: 0xc9b98b, tree: 0x3f7540, plant: 0x628a48, berry: 0x5b8545,
      herb: 0x739b53, reed: 0x9a9b58, grain: 0xb4a35b, flax: 0x8c9b68,
      wood: 0x8a6545, fish: 0x79b9c5,
      coal: 0x26282b, tin: 0xb9bfc4, salt: 0xe8e6dc, limestone: 0xcfcab8, ember: 0xe8844a, willow: 0x7b9d6a,
    };
    for (const [key, color] of Object.entries(colors)) {
      this.materials.set(key, new THREE.MeshStandardMaterial({ color, roughness: 0.94, metalness: key === 'copper' || key === 'iron' || key === 'tin' ? 0.12 : 0 }));
    }
  }

  private rebuild(): void {
    const player = this.ctx.services.get(Tokens.Player).position;
    const api = this.ctx.services.get(GameplayApiToken);
    const nodes = api.resources.getNodesNear(player, 58, true).filter((n) => n.respawnAt === null);
    this.clearInstances();
    const grouped = new Map<string, ResourceNode[]>();
    for (const node of nodes) {
      const list = grouped.get(node.defId) ?? [];
      list.push(node);
      grouped.set(node.defId, list);
    }

    for (const [defId, list] of grouped) this.addInstances(defId, list);
    this.lastX = player.x;
    this.lastZ = player.z;
    this.refreshIn = 1.25;
  }

  private addInstances(defId: string, nodes: ResourceNode[]): void {
    const kind = visualKind(defId);
    if (kind === 'tree') {
      this.addMesh(`${defId}-trunks`, this.geometries.get('tree-trunk')!, this.materials.get('wood')!, nodes, 1, 0);
      this.addMesh(`${defId}-crowns`, this.geometries.get('tree-crown')!, this.materials.get('tree')!, nodes, 1, 0);
      return;
    }
    const geometry = this.geometries.get(kind.geometry)!;
    const material = this.materials.get(kind.material)!;
    this.addMesh(defId, geometry, material, nodes, kind.scale, kind.yOffset, defId === 'fish_spot');
  }

  private addMesh(name: string, geometry: THREE.BufferGeometry, material: THREE.Material, nodes: ResourceNode[], scale: number, yOffset: number, useWaterSurface = false): void {
    const mesh = new THREE.InstancedMesh(geometry, material, nodes.length);
    mesh.name = name;
    mesh.castShadow = this.ctx.config.shadows;
    mesh.receiveShadow = true;
    for (let i = 0; i < nodes.length; i++) {
      const node = nodes[i]!;
      const variation = 0.88 + ((hashString(node.id) % 25) / 100);
      const baseY = useWaterSurface ? this.ctx.services.get(Tokens.World).waterLevel + 0.18 : node.position.y;
      this.dummy.position.set(node.position.x, baseY + yOffset, node.position.z);
      this.dummy.rotation.set(0, (hashString(node.id + 'yaw') % 628) / 100, 0);
      this.dummy.scale.setScalar(scale * variation);
      this.dummy.updateMatrix();
      mesh.setMatrixAt(i, this.dummy.matrix);
    }
    mesh.instanceMatrix.needsUpdate = true;
    mesh.computeBoundingSphere();
    this.root.add(mesh);
  }

  private clearInstances(): void {
    for (const child of [...this.root.children]) {
      if (child instanceof THREE.InstancedMesh) child.dispose();
      this.root.remove(child);
    }
  }
}

function visualKind(id: string): { geometry: string; material: string; scale: number; yOffset: number } | 'tree' {
  if (id === 'broadleaf_tree') return 'tree';
  if (id === 'fallen_branches') return { geometry: 'log', material: 'wood', scale: 1, yOffset: 0.08 };
  if (id === 'fish_spot') return { geometry: 'fish', material: 'fish', scale: 1.2, yOffset: 0 };
  if (id.includes('coal')) return { geometry: 'rock', material: 'coal', scale: 1.05, yOffset: 0.76 };
  if (id.includes('tin_')) return { geometry: 'rock', material: 'tin', scale: 1.15, yOffset: 0.84 };
  if (id.includes('limestone')) return { geometry: 'rock', material: 'limestone', scale: 1.1, yOffset: 0.78 };
  if (id.includes('salt')) return { geometry: 'ico', material: 'salt', scale: 0.9, yOffset: 0.55 };
  if (id.includes('ember')) return { geometry: 'plant', material: 'ember', scale: 0.85, yOffset: 0 };
  if (id.includes('willow')) return { geometry: 'plant', material: 'willow', scale: 1.5, yOffset: 0 };
  if (id.includes('copper')) return { geometry: 'rock', material: 'copper', scale: 1.2, yOffset: 0.86 };
  if (id.includes('iron')) return { geometry: 'rock', material: 'iron', scale: 1.25, yOffset: 0.9 };
  if (id.includes('clay')) return { geometry: 'rock', material: 'clay', scale: 0.95, yOffset: 0.68 };
  if (id.includes('sand')) return { geometry: 'ico', material: 'sand', scale: 0.85, yOffset: 0.55 };
  if (id.includes('stone')) return { geometry: 'rock', material: 'rock', scale: 1, yOffset: 0.72 };
  if (id.includes('berry')) return { geometry: 'plant', material: 'berry', scale: 1.05, yOffset: 0 };
  if (id.includes('herb')) return { geometry: 'plant', material: 'herb', scale: 0.8, yOffset: 0 };
  if (id.includes('reed')) return { geometry: 'plant', material: 'reed', scale: 1.25, yOffset: 0 };
  if (id.includes('grain')) return { geometry: 'plant', material: 'grain', scale: 1.05, yOffset: 0 };
  if (id.includes('flax')) return { geometry: 'plant', material: 'flax', scale: 1, yOffset: 0 };
  return { geometry: 'plant', material: 'plant', scale: 0.9, yOffset: 0 };
}

function hashString(value: string): number {
  let hash = 2166136261;
  for (let i = 0; i < value.length; i++) hash = Math.imul(hash ^ value.charCodeAt(i), 16777619);
  return hash >>> 0;
}
