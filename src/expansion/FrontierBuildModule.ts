import * as THREE from 'three';
import { createToken } from '@/core/ServiceRegistry';
import type { FrameInfo, GameContext, GameModule } from '@/shared/contracts/module';
import type { Saveable } from '@/shared/contracts/save';
import { Tokens } from '@/shared/tokens';
import { GameplayApiToken } from '@/gameplay/FoundationGameplayModule';
import type { WorldService } from '@/world/WorldService';

export type VoxelKind = 'wood' | 'stone' | 'brick' | 'glass' | 'metal';
export interface VoxelBlock { id: number; kind: VoxelKind; x: number; y: number; z: number }
export interface FrontierBuildService {
  readonly selected: VoxelKind;
  readonly blockCount: number;
  select(kind: VoxelKind): void;
  place(stack: boolean): { ok: boolean; reason?: string };
  removeNearest(): { ok: boolean; reason?: string };
  /** Co-op: place a block on behalf of another player standing at `actor` and facing `actor.yaw`. */
  placeAs(actor: { x: number; y: number; z: number; yaw: number }, kind: VoxelKind, stack: boolean): { ok: boolean; reason?: string };
  /** Co-op: remove the block nearest to `actor`. */
  removeNearestTo(actor: { x: number; y: number; z: number }): { ok: boolean; reason?: string };
  /** Co-op: host-owned block state for replication. */
  serializeBlocks(): unknown;
  restoreBlocks(data: unknown): void;
}
export const FrontierBuildToken = createToken<FrontierBuildService>('frontier-build');

const BLOCKS: Record<VoxelKind, { label: string; item: string; colour: number }> = {
  wood: { label: 'Timber', item: 'wood', colour: 0x9a6338 },
  stone: { label: 'Stone', item: 'stone', colour: 0x858b8d },
  brick: { label: 'Fired Brick', item: 'fired_brick', colour: 0xb65d43 },
  glass: { label: 'Glass', item: 'glass', colour: 0x82c9d8 },
  metal: { label: 'Iron', item: 'iron_ingot', colour: 0x9eabb7 },
};
const BLOCK_SIZE = 2;
const MAX_BLOCKS = 600;

/** Adds an actual grid-snapped block-building layer; blocks consume materials and persist in saves. */
export class FrontierBuildModule implements GameModule, Saveable {
  readonly id = 'frontier-build';
  readonly dependsOn = ['gameplay', 'world', 'player', 'save', 'game'] as const;
  readonly saveId = 'frontier-blocks';
  readonly saveVersion = 1;
  private ctx!: GameContext;
  private selected: VoxelKind = 'wood';
  private blocks: VoxelBlock[] = [];
  private nextId = 1;
  private readonly voxelMeshes = new Map<number, THREE.Mesh>();
  private readonly visualGroups = new Map<string, { signature: string; group: THREE.Group }>();
  private readonly voxelRoot = new THREE.Group();
  private readonly structureRoot = new THREE.Group();
  private readonly blockGeometry = new THREE.BoxGeometry(BLOCK_SIZE, BLOCK_SIZE, BLOCK_SIZE);
  private readonly materials = new Map<VoxelKind, THREE.MeshStandardMaterial>();
  private refreshTimer = 0;

  init(ctx: GameContext): void {
    this.ctx = ctx;
    ctx.render.scene.add(this.voxelRoot, this.structureRoot);
    for (const [kind, def] of Object.entries(BLOCKS) as Array<[VoxelKind, (typeof BLOCKS)[VoxelKind]]>) {
      this.materials.set(kind, new THREE.MeshStandardMaterial({ color: def.colour, roughness: kind === 'glass' ? 0.18 : 0.86, metalness: kind === 'metal' ? 0.65 : 0, transparent: kind === 'glass', opacity: kind === 'glass' ? 0.55 : 1 }));
    }
    const getSelected = () => this.selected;
    const getBlockCount = () => this.blocks.length;
    const select = (kind: VoxelKind) => { if (kind in BLOCKS) this.selected = kind; };
    const place = (stack: boolean) => this.placeBlock(stack);
    const removeNearest = () => this.removeNearest();
    const service: FrontierBuildService = {
      get selected() { return getSelected(); },
      get blockCount() { return getBlockCount(); },
      select,
      place,
      removeNearest,
      placeAs: (actor, kind, stack) => {
        if (!(kind in BLOCKS)) return { ok: false, reason: 'Unknown block kind.' };
        return this.placeBlock(stack, { x: actor.x, z: actor.z, yaw: actor.yaw }, kind);
      },
      removeNearestTo: (actor) => this.removeNearest(actor),
      serializeBlocks: () => this.serialize(),
      restoreBlocks: (data) => this.deserialize(data),
    };
    ctx.services.register(FrontierBuildToken, service);
    ctx.services.get(Tokens.Save).register(this);
  }

  private placeBlock(stack: boolean, actor?: { x: number; z: number; yaw: number }, kindOverride?: VoxelKind): { ok: boolean; reason?: string } {
    const api = this.ctx.services.get(GameplayApiToken);
    const localPlayer = this.ctx.services.get(Tokens.Player);
    const player = { position: actor ? { x: actor.x, z: actor.z } : localPlayer.position, lookYaw: actor ? actor.yaw : localPlayer.lookYaw };
    const selected = kindOverride ?? this.selected;
    const world = this.ctx.services.get(Tokens.World) as WorldService;
    if (this.blocks.length >= MAX_BLOCKS) return { ok: false, reason: `Build limit reached (${MAX_BLOCKS} blocks).` };
    const def = BLOCKS[selected];
    if (!api.inventory.has(def.item, 1)) return { ok: false, reason: `You need 1 ${def.label.toLowerCase()} material (${def.item}).` };
    const yaw = player.lookYaw;
    const targetX = player.position.x - Math.sin(yaw) * 4.5;
    const targetZ = player.position.z - Math.cos(yaw) * 4.5;
    const x = Math.round(targetX / BLOCK_SIZE) * BLOCK_SIZE;
    const z = Math.round(targetZ / BLOCK_SIZE) * BLOCK_SIZE;
    const top = this.blocks.filter((b) => b.x === x && b.z === z).reduce((highest, b) => Math.max(highest, b.y), -Infinity);
    const ground = world.getHeightAt(x, z);
    const y = stack && Number.isFinite(top) ? top + BLOCK_SIZE : ground + BLOCK_SIZE / 2;
    if (y > ground + 40) return { ok: false, reason: 'The stack is too high. Build upward in smaller steps.' };
    if (this.blocks.some((b) => b.x === x && b.y === y && b.z === z)) return { ok: false, reason: 'That grid cell is already occupied.' };
    api.inventory.remove(def.item, 1);
    const block: VoxelBlock = { id: this.nextId++, kind: selected, x, y, z };
    this.blocks.push(block);
    this.addVoxel(block);
    this.ctx.events.emit('ui:toast', { message: `${def.label} block placed.`, kind: 'success' });
    return { ok: true };
  }

  private removeNearest(actor?: { x: number; y: number; z: number }): { ok: boolean; reason?: string } {
    const player = { position: actor ?? this.ctx.services.get(Tokens.Player).position };
    let bestIndex = -1;
    let bestDistance = 16;
    for (let i = 0; i < this.blocks.length; i++) {
      const b = this.blocks[i] as VoxelBlock;
      const d = Math.hypot(player.position.x - b.x, player.position.z - b.z, (player.position.y + 1) - b.y);
      if (d < bestDistance) { bestDistance = d; bestIndex = i; }
    }
    if (bestIndex < 0) return { ok: false, reason: 'No placed block is close enough to remove.' };
    const [block] = this.blocks.splice(bestIndex, 1);
    if (!block) return { ok: false, reason: 'Block not found.' };
    this.removeVoxel(block.id);
    const item = BLOCKS[block.kind].item;
    this.ctx.services.get(GameplayApiToken).inventory.add(item, 1);
    this.ctx.events.emit('ui:toast', { message: `${BLOCKS[block.kind].label} block removed; material returned.`, kind: 'info' });
    return { ok: true };
  }

  private addVoxel(block: VoxelBlock): void {
    const material = this.materials.get(block.kind);
    if (!material) return;
    const mesh = new THREE.Mesh(this.blockGeometry, material);
    mesh.position.set(block.x, block.y, block.z);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.userData.voxelId = block.id;
    this.voxelRoot.add(mesh);
    this.voxelMeshes.set(block.id, mesh);
  }

  private removeVoxel(id: number): void {
    const mesh = this.voxelMeshes.get(id);
    if (!mesh) return;
    this.voxelRoot.remove(mesh);
    this.voxelMeshes.delete(id);
  }

  update(frame: FrameInfo): void {
    this.refreshTimer += frame.realDt;
    if (this.refreshTimer < 0.35) return;
    this.refreshTimer = 0;
    const api = this.ctx.services.get(GameplayApiToken);
    const structures = api.construction.getAll();
    const alive = new Set(structures.map((s) => s.id));
    for (const [id, visual] of this.visualGroups) {
      if (!alive.has(id)) {
        this.structureRoot.remove(visual.group);
        disposeGroup(visual.group);
        this.visualGroups.delete(id);
      }
    }
    for (const structure of structures) {
      const bp = api.construction.getBlueprint(structure.blueprintId);
      if (!bp) continue;
      const signature = `${structure.blueprintId}:${structure.complete ? 'built' : 'site'}:${structure.hp}`;
      const existing = this.visualGroups.get(structure.id);
      if (existing?.signature === signature) continue;
      if (existing) {
        this.structureRoot.remove(existing.group);
        disposeGroup(existing.group);
      }
      const group = createStructureVisual(structure.blueprintId, bp.footprint.w, bp.footprint.d, structure.complete);
      group.position.set(structure.position.x, structure.position.y, structure.position.z);
      group.rotation.y = structure.rotationY;
      this.structureRoot.add(group);
      this.visualGroups.set(structure.id, { signature, group });
    }
  }

  serialize(): unknown { return { nextId: this.nextId, blocks: this.blocks.map((b) => ({ ...b })) }; }
  deserialize(data: unknown): void {
    const d = (data ?? {}) as Record<string, unknown>;
    const raw = Array.isArray(d.blocks) ? d.blocks : [];
    const restored: VoxelBlock[] = [];
    for (const entry of raw.slice(0, MAX_BLOCKS)) {
      if (!entry || typeof entry !== 'object') continue;
      const b = entry as Partial<VoxelBlock>;
      if (!Number.isInteger(b.id) || !Number.isFinite(b.x) || !Number.isFinite(b.y) || !Number.isFinite(b.z) || !b.kind || !(b.kind in BLOCKS)) continue;
      restored.push({ id: b.id as number, kind: b.kind as VoxelKind, x: b.x as number, y: b.y as number, z: b.z as number });
    }
    this.clearVoxels();
    this.blocks = restored;
    this.nextId = typeof d.nextId === 'number' && Number.isInteger(d.nextId) ? Math.max(1, d.nextId) : (Math.max(0, ...restored.map((b) => b.id)) + 1);
    for (const b of this.blocks) this.addVoxel(b);
  }
  reset(): void {
    this.blocks = [];
    this.nextId = 1;
    this.clearVoxels();
  }
  dispose(): void {
    this.ctx.render.scene.remove(this.voxelRoot, this.structureRoot);
    this.clearVoxels();
    for (const m of this.materials.values()) m.dispose();
    this.blockGeometry.dispose();
    for (const item of this.visualGroups.values()) disposeGroup(item.group);
    this.visualGroups.clear();
    this.ctx.services.unregister(FrontierBuildToken);
  }
  private clearVoxels(): void {
    for (const id of this.voxelMeshes.keys()) this.removeVoxel(id);
  }
}

function disposeGroup(group: THREE.Group): void {
  group.traverse((node: THREE.Object3D) => {
    if (node instanceof THREE.Mesh) {
      node.geometry.dispose();
      const materials = Array.isArray(node.material) ? node.material : [node.material];
      for (const material of materials) material.dispose();
    }
  });
}

function createStructureVisual(id: string, width: number, depth: number, complete: boolean): THREE.Group {
  const g = new THREE.Group();
  const fade = complete ? 1 : 0.34;
  const mats = {
    wood: new THREE.MeshStandardMaterial({ color: 0x93613b, roughness: 0.9, transparent: !complete, opacity: fade }),
    stone: new THREE.MeshStandardMaterial({ color: 0x858b8e, roughness: 0.95, transparent: !complete, opacity: fade }),
    roof: new THREE.MeshStandardMaterial({ color: 0x754a34, roughness: 0.92, transparent: !complete, opacity: fade }),
    glass: new THREE.MeshStandardMaterial({ color: 0x8cc8d0, roughness: 0.2, metalness: 0.1, transparent: true, opacity: complete ? 0.42 : 0.22 }),
    metal: new THREE.MeshStandardMaterial({ color: 0x6e818b, roughness: 0.45, metalness: 0.55, transparent: !complete, opacity: fade }),
    green: new THREE.MeshStandardMaterial({ color: 0x477c4c, roughness: 0.9, transparent: !complete, opacity: fade }),
  };
  const addBox = (w: number, h: number, d: number, y: number, material: THREE.Material, x = 0, z = 0): THREE.Mesh => {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), material);
    mesh.position.set(x, y, z); mesh.castShadow = true; mesh.receiveShadow = true; g.add(mesh); return mesh;
  };
  const foundation = (material: THREE.Material = mats.stone): void => { addBox(Math.max(1, width), 0.28, Math.max(1, depth), 0.14, material); };
  const house = (material: THREE.Material = mats.wood): void => {
    foundation(); addBox(Math.max(1.5, width * 0.82), 2.1, Math.max(1.5, depth * 0.78), 1.25, material);
    const roof = new THREE.Mesh(new THREE.ConeGeometry(Math.max(width, depth) * 0.68, 1.7, 4), mats.roof);
    roof.position.y = 3.15; roof.rotation.y = Math.PI / 4; roof.castShadow = true; g.add(roof);
    addBox(0.8, 1.4, 0.12, 0.95, mats.roof, 0, -depth * 0.4);
  };

  if (id === 'campfire') {
    for (let i = 0; i < 8; i++) {
      const a = (Math.PI * 2 * i) / 8;
      addBox(0.55, 0.28, 0.35, 0.14, mats.stone, Math.cos(a) * 0.55, Math.sin(a) * 0.55);
    }
    const flame = new THREE.Mesh(new THREE.ConeGeometry(0.34, 0.9, 6), new THREE.MeshBasicMaterial({ color: complete ? 0xff8b35 : 0x8b7e70 }));
    flame.position.y = 0.72; g.add(flame);
  } else if (id === 'stone_wall' || id === 'fortified_gate' || id === 'watchtower') {
    foundation();
    if (id === 'watchtower') {
      addBox(width * 0.45, 5.2, depth * 0.45, 2.9, mats.stone);
      addBox(width * 0.9, 0.35, depth * 0.9, 5.6, mats.wood);
      const roof = new THREE.Mesh(new THREE.ConeGeometry(Math.max(width, depth) * 0.58, 1.5, 4), mats.roof); roof.position.y = 6.5; g.add(roof);
    } else if (id === 'fortified_gate') {
      addBox(width * 0.24, 3.1, 0.7, 1.7, mats.stone, -width * 0.34, 0);
      addBox(width * 0.24, 3.1, 0.7, 1.7, mats.stone, width * 0.34, 0);
      addBox(width * 0.9, 0.45, 0.8, 3.35, mats.metal);
      addBox(width * 0.58, 2, 0.25, 1.3, mats.wood);
    } else {
      addBox(width, 1.4, Math.max(0.7, depth), 0.98, mats.stone);
      for (let x = -width / 2 + 0.6; x < width / 2; x += 1.2) addBox(0.35, 0.5, depth, 1.85, mats.stone, x, 0);
    }
  } else if (id === 'spike_trap') {
    foundation(mats.wood);
    addBox(width * 0.9, 0.18, depth * 0.9, 0.42, mats.metal);
    for (let x = -width * 0.32; x <= width * 0.32; x += width * 0.32) {
      for (let z = -depth * 0.32; z <= depth * 0.32; z += depth * 0.32) {
        const spike = new THREE.Mesh(new THREE.ConeGeometry(0.22, 1.25, 5), mats.metal);
        spike.position.set(x, 1.05, z); spike.rotation.x = -0.08; spike.castShadow = true; g.add(spike);
      }
    }
  } else if (id === 'bridge_crossing') {
    addBox(width, 0.35, depth, 0.45, mats.wood);
    for (const z of [-depth * 0.42, depth * 0.42]) addBox(width, 0.25, 0.18, 1.1, mats.wood, 0, z);
    for (let x = -width / 2 + 0.4; x < width / 2; x += 1.5) addBox(0.2, 1.1, 0.2, 0.95, mats.stone, x, -depth * 0.4);
  } else if (id === 'greenhouse') {
    foundation(); addBox(width * 0.85, 2.2, depth * 0.82, 1.25, mats.glass);
    const roof = new THREE.Mesh(new THREE.ConeGeometry(Math.max(width, depth) * 0.62, 1.6, 4), mats.glass); roof.position.y = 3.15; roof.rotation.y = Math.PI / 4; g.add(roof);
    for (let x = -width * 0.3; x <= width * 0.3; x += 1.2) addBox(0.18, 0.5, depth * 0.58, 0.55, mats.green, x, 0);
  } else if (id === 'watermill' || id === 'windmill') {
    house(mats.wood);
    const wheel = new THREE.Mesh(new THREE.TorusGeometry(1.15, 0.12, 6, 12), mats.metal); wheel.position.set(width * 0.5, 1.5, 0); wheel.rotation.y = Math.PI / 2; g.add(wheel);
    for (let i = 0; i < 8; i++) { const a = (Math.PI * 2 * i) / 8; addBox(0.16, 2.25, 0.28, 1.5, mats.wood, width * 0.5 + Math.cos(a) * 0.1, Math.sin(a) * 1.05); }
  } else if (id === 'solar_array') {
    foundation(mats.stone);
    for (let x = -width * 0.34; x <= width * 0.34; x += 1.3) {
      const panel = addBox(1.1, 0.12, depth * 0.62, 1.25, mats.metal, x, 0); panel.rotation.x = -0.32;
      for (let z = -depth * 0.25; z <= depth * 0.25; z += depth * 0.5) addBox(0.12, 0.9, 0.12, 0.65, mats.wood, x, z);
    }
  } else if (id === 'observatory') {
    foundation(); addBox(width * 0.78, 2.4, depth * 0.78, 1.35, mats.stone);
    const dome = new THREE.Mesh(new THREE.SphereGeometry(Math.max(width, depth) * 0.38, 12, 8, 0, Math.PI * 2, 0, Math.PI / 2), mats.metal); dome.position.y = 2.55; g.add(dome);
    const scope = addBox(0.24, 2.6, 0.24, 3.4, mats.metal, 0, 0); scope.rotation.z = -0.45;
  } else if (id === 'clocktower') {
    foundation(); addBox(width * 0.62, 6.2, depth * 0.62, 3.25, mats.stone);
    addBox(width * 0.72, 0.25, 0.16, 4.2, mats.glass, 0, -depth * 0.33);
    const roof = new THREE.Mesh(new THREE.ConeGeometry(Math.max(width, depth) * 0.5, 1.5, 4), mats.roof); roof.position.y = 6.9; roof.rotation.y = Math.PI / 4; g.add(roof);
  } else if (id === 'power_pylon') {
    foundation(mats.metal); addBox(0.25, 5.2, 0.25, 2.8, mats.metal);
    addBox(width * 1.5, 0.18, 0.18, 4.4, mats.metal); addBox(width * 1.15, 0.18, 0.18, 3.5, mats.metal);
    for (let y = 1; y < 4.8; y += 0.8) addBox(0.16, 0.12, 0.16, y, mats.metal, width * 0.22, 0);
  } else if (id === 'street_lamp') {
    foundation(mats.stone); addBox(0.22, 3.5, 0.22, 1.9, mats.metal); addBox(0.8, 0.16, 0.16, 3.6, mats.metal, 0.28, 0);
    const lamp = new THREE.Mesh(new THREE.SphereGeometry(0.28, 8, 6), new THREE.MeshBasicMaterial({ color: complete ? 0xffd58b : 0x827967 })); lamp.position.set(0.6, 3.5, 0); g.add(lamp);
  } else if (id === 'generator_shed' || id === 'machine_workshop' || id === 'rail_depot' || id === 'field_hospital' || id === 'market_hall' || id === 'archive_library' || id === 'granary' || id === 'smokehouse' || id === 'civic_monument' || id === 'windmill') {
    house(id === 'civic_monument' ? mats.stone : id === 'generator_shed' || id === 'machine_workshop' ? mats.metal : mats.wood);
    if (id === 'generator_shed' || id === 'machine_workshop') { addBox(0.5, 2.8, 0.5, 2.0, mats.metal, width * 0.28, 0); addBox(0.8, 0.35, 0.8, 3.5, mats.metal, width * 0.28, 0); }
    if (id === 'civic_monument') { addBox(0.5, 3.6, 0.5, 3.0, mats.metal); const orb = new THREE.Mesh(new THREE.SphereGeometry(0.7, 10, 8), mats.glass); orb.position.y = 5.2; g.add(orb); }
  } else if (id === 'revival_basin') {
    foundation();
    const rim = new THREE.Mesh(new THREE.CylinderGeometry(Math.min(width, depth) * 0.46, Math.min(width, depth) * 0.5, 0.55, 14), mats.stone); rim.position.y = 0.55; rim.castShadow = true; g.add(rim);
    const water = new THREE.Mesh(new THREE.CylinderGeometry(Math.min(width, depth) * 0.37, Math.min(width, depth) * 0.37, 0.08, 14), new THREE.MeshBasicMaterial({ color: complete ? 0xbfe7c8 : 0x7d8a80, transparent: true, opacity: 0.85 })); water.position.y = 0.84; g.add(water);
    for (const s of [-1, 1]) { addBox(0.18, 1.6, 0.18, 1.0, mats.wood, s * width * 0.42, -depth * 0.35); }
    addBox(width * 0.9, 0.1, 0.22, 1.85, mats.wood, 0, -depth * 0.35);
  } else if (id === 'schoolhouse') {
    house(mats.wood);
    addBox(width * 0.5, 0.9, 0.1, 1.5, mats.green, 0, -depth * 0.41);
    addBox(0.1, 0.9, 0.1, 4.25, mats.wood, width * 0.28, 0);
    const bell = new THREE.Mesh(new THREE.ConeGeometry(0.22, 0.34, 8), mats.metal); bell.position.set(width * 0.28, 3.9, 0); g.add(bell);
  } else if (id === 'clinic') {
    house(mats.wood);
    const white = new THREE.MeshStandardMaterial({ color: 0xeeeeea, roughness: 0.9, transparent: !complete, opacity: fade });
    const red = new THREE.MeshBasicMaterial({ color: 0xc8483c });
    addBox(width * 0.84, 0.3, depth * 0.8, 2.35, white);
    addBox(0.9, 0.22, 0.05, 1.8, red, 0, -depth * 0.405); addBox(0.22, 0.9, 0.05, 1.8, red, 0, -depth * 0.405);
  } else if (id === 'paved_road') {
    const tiles = Math.max(2, Math.floor(width / 0.9));
    for (let i = 0; i < tiles; i++) addBox(width / tiles - 0.08, 0.14, depth - 0.1, 0.07, i % 2 ? mats.stone : new THREE.MeshStandardMaterial({ color: 0x9a9690, roughness: 0.95, transparent: !complete, opacity: fade }), -width / 2 + (i + 0.5) * (width / tiles), 0);
  } else if (id === 'community_hall') {
    foundation(); addBox(width * 0.9, 2.3, depth * 0.78, 1.4, mats.wood);
    const roof = new THREE.Mesh(new THREE.CylinderGeometry(depth * 0.55, depth * 0.55, width * 0.95, 3), mats.roof); roof.rotation.z = Math.PI / 2; roof.rotation.x = Math.PI; roof.position.y = 3.2; roof.castShadow = true; g.add(roof);
    addBox(1.1, 1.6, 0.12, 1.05, mats.roof, 0, -depth * 0.4);
    for (const s of [-1, 1]) { addBox(0.3, 2.4, 0.3, 1.4, mats.stone, s * width * 0.42, -depth * 0.4); }
    const lamp = new THREE.Mesh(new THREE.SphereGeometry(0.2, 8, 6), new THREE.MeshBasicMaterial({ color: complete ? 0xffd58b : 0x827967 })); lamp.position.set(0, 2.5, -depth * 0.45); g.add(lamp);
  } else if (id === 'water_cistern') {
    foundation();
    const tank = new THREE.Mesh(new THREE.CylinderGeometry(Math.min(width, depth) * 0.4, Math.min(width, depth) * 0.42, 1.8, 14), mats.stone); tank.position.y = 1.1; tank.castShadow = true; g.add(tank);
    const water = new THREE.Mesh(new THREE.CylinderGeometry(Math.min(width, depth) * 0.34, Math.min(width, depth) * 0.34, 0.06, 14), new THREE.MeshBasicMaterial({ color: complete ? 0x7fc4e0 : 0x7d8a90, transparent: true, opacity: 0.85 })); water.position.y = 2.0; g.add(water);
    addBox(0.3, 0.3, 0.9, 0.6, mats.metal, 0, -depth * 0.5);
  } else if (id === 'manufactory') {
    house(mats.metal);
    addBox(0.55, 3.2, 0.55, 2.4, mats.stone, width * 0.3, depth * 0.2);
    addBox(width * 0.5, 0.12, 0.5, 0.5, mats.metal, 0, depth * 0.55);
    for (const x of [-0.3, 0.3]) addBox(0.2, 0.2, 0.9, 0.5, mats.wood, width * 0.1 + x, depth * 0.55);
  } else if (id === 'restoration_lab') {
    foundation(); addBox(width * 0.8, 2.2, depth * 0.8, 1.35, mats.stone);
    addBox(width * 0.7, 1.0, depth * 0.7, 2.9, mats.glass);
    const orb = new THREE.Mesh(new THREE.SphereGeometry(0.42, 12, 8), new THREE.MeshBasicMaterial({ color: complete ? 0xbfe7c8 : 0x7d8a80, transparent: true, opacity: 0.8 })); orb.position.y = 3.9; g.add(orb);
    addBox(1.0, 1.5, 0.1, 1.0, mats.glass, 0, -depth * 0.41);
  } else {
    house(id.includes('stone') || id.includes('wall') ? mats.stone : mats.wood);
    if (id === 'field_hospital') addBox(0.7, 1.2, 0.14, 1.1, mats.glass, 0, -depth * 0.41);
    if (id === 'rail_depot') addBox(width * 0.86, 0.3, 0.55, 0.5, mats.metal, 0, depth * 0.3);
  }
  if (!complete) {
    const frame = new THREE.Mesh(new THREE.BoxGeometry(Math.max(1, width), 2.8, Math.max(1, depth)), new THREE.MeshBasicMaterial({ color: 0xffc36d, wireframe: true, transparent: true, opacity: 0.5 }));
    frame.position.y = 1.5; g.add(frame);
  }
  return g;
}
