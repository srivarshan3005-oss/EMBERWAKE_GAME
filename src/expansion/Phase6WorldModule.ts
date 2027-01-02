import { E_TIER } from '@/interaction/priority';
import * as THREE from 'three';
import { createToken } from '@/core/ServiceRegistry';
import type { FrameInfo, GameContext, GameModule } from '@/shared/contracts/module';
import type { Saveable } from '@/shared/contracts/save';
import { Tokens } from '@/shared/tokens';
import type { IPlayerService } from '@/shared/contracts/player';
import type { WorldService } from '@/world/WorldService';
import { createIslandGeometry } from '@/world/IslandTerrain';
import type { IslandTerrainPatch } from '@/world/IslandTerrainMath';
import { ExpeditionToken } from '@/exploration/ExplorationModule';
import type { ExpeditionSystem, IslandRecord } from '@/exploration/ExpeditionSystem';
import { stepBoatMotion } from '@/expansion/Phase6Traversal';
import { ropeReleaseVelocity, stepRopeSwing, type RopeSwingState } from '@/expansion/Phase7Traversal';
import { GameplayApiToken } from '@/gameplay/FoundationGameplayModule';
import type { GameplayApi } from '@/gameplay/GameplayModule';
import { buildIslandPatches } from '@/expansion/Phase6Archipelago';
import { skiffAccess } from '@/expansion/transport';

interface GrappleAnchor { readonly id: string; readonly x: number; readonly z: number; readonly y: number; readonly islandId: string }
interface GrappleFlight { readonly anchor: GrappleAnchor; state: RopeSwingState }
interface IslandPort { readonly id: string; readonly islandId: string; readonly name: string; readonly x: number; readonly z: number; readonly shoreX: number; readonly shoreZ: number; readonly angle: number; readonly pierLength: number }
interface Phase6Save { version: 1; boat: { x: number; z: number; yaw: number }; dockedPortId?: string | null; aboard?: boolean }

export interface Phase6WorldService {
  readonly boatPosition: Readonly<{ x: number; z: number }>;
  readonly isAboard: boolean;
  readonly isGrappling: boolean;
  readonly dockedIslandId: string | null;
  getDockedPort(): { id: string; name: string } | null;
  transferCargoToBackpack(): { moved: number; skipped: number };
}
export const Phase6WorldToken = createToken<Phase6WorldService>('phase6-world');

const BIOME_COLOURS: Record<IslandRecord['biome'], number> = {
  tropical: 0x4c9856, volcanic: 0x625b58, temperate: 0x668d4d,
  mangrove: 0x4e8061, arid: 0xb49a5c, alpine: 0x89918a,
};
const BOAT_DECK_Y = 1.12;
const BOAT_INTERACT_RANGE = 7.5;

/** What E offers for the skiff, or null when it is out of reach. Aboard, leaving outranks anything on the shore. */
export function skiffOffer(s: { aboard: boolean; boatDistance: number; nearPort: boolean; unlocked: boolean; facing: boolean }): { prompt: string; priority: number } | null {
  if (s.aboard) return { prompt: 'Leave the skiff', priority: E_TIER.leaveSkiff };
  if (s.boatDistance > BOAT_INTERACT_RANGE && !s.nearPort) return null;
  const aimed = s.facing && s.boatDistance <= BOAT_INTERACT_RANGE;
  return { prompt: s.unlocked ? 'Board the skiff' : 'Board the skiff (needs Woodworking)', priority: aimed ? E_TIER.aimedBoat : E_TIER.nearBoat };
}
const GRAPPLE_RANGE = 38;

/** Phase 6/7 world-space archipelago, skiff, generated harbors and constrained grapple traversal. */
export class Phase6WorldModule implements GameModule, Saveable, Phase6WorldService {
  readonly id = 'phase6-world';
  readonly dependsOn = ['world', 'player', 'input', 'game', 'save', 'exploration', 'phase5-adventure', 'gameplay', 'interaction'] as const;
  readonly saveId = 'phase6-world';
  readonly saveVersion = 1;
  private ctx!: GameContext;
  private world!: WorldService;
  private player!: IPlayerService;
  private expedition!: ExpeditionSystem;
  private gameplay!: GameplayApi;
  private islands: IslandRecord[] = [];
  private patches: IslandTerrainPatch[] = [];
  private readonly islandVisuals = new Map<string, THREE.Group>();
  private readonly anchors: GrappleAnchor[] = [];
  private ports: IslandPort[] = [];
  private readonly islandRoot = new THREE.Group();
  private readonly boatRoot = new THREE.Group();
  private readonly boatHullMaterial = new THREE.MeshStandardMaterial({ color: 0x70472d, roughness: 0.76 });
  private readonly boatDeckMaterial = new THREE.MeshStandardMaterial({ color: 0xb58a57, roughness: 0.88 });
  private readonly sailMaterial = new THREE.MeshStandardMaterial({ color: 0xe4dfc9, roughness: 0.92, side: THREE.DoubleSide });
  private readonly ropeGeometry = new THREE.BufferGeometry();
  private readonly ropeMaterial = new THREE.LineBasicMaterial({ color: 0xffd27b, transparent: true, opacity: 0.9 });
  private readonly rope = new THREE.Line(this.ropeGeometry, this.ropeMaterial);
  private boatX = 0;
  private boatZ = 0;
  private boatYaw = 0;
  private boatSpeed = 0;
  private aboard = false;
  private grapple: GrappleFlight | null = null;
  private dockedId: string | null = null;
  private lastHint = false;
  private lastGrappleFailure = 0;
  private readonly offs: Array<() => void> = [];

  get boatPosition(): Readonly<{ x: number; z: number }> { return { x: this.boatX, z: this.boatZ }; }
  get isAboard(): boolean { return this.aboard; }
  get isGrappling(): boolean { return this.grapple !== null; }
  get dockedIslandId(): string | null { return this.ports.find((port) => port.id === this.dockedId)?.islandId ?? null; }
  getDockedPort(): { id: string; name: string } | null {
    const port = this.ports.find((item) => item.id === this.dockedId);
    return port ? { id: port.id, name: port.name } : null;
  }
  transferCargoToBackpack(): { moved: number; skipped: number } {
    if (!this.dockedId) return { moved: 0, skipped: 0 };
    let moved = 0; let skipped = 0;
    for (const [item, count] of Object.entries(this.expedition.getShip().cargo)) {
      if (!this.gameplay.items.has(item)) { skipped += count; continue; }
      const remainder = this.gameplay.inventory.add(item, count);
      const accepted = count - remainder;
      if (accepted > 0) { this.expedition.removeMaterials(item, accepted); moved += accepted; }
      skipped += remainder;
    }
    return { moved, skipped };
  }

  init(ctx: GameContext): void {
    this.ctx = ctx;
    this.world = ctx.services.get(Tokens.World) as WorldService;
    this.player = ctx.services.get(Tokens.Player);
    this.expedition = ctx.services.get(ExpeditionToken);
    this.gameplay = ctx.services.get(GameplayApiToken);
    this.rebuildArchipelago(this.world.seed);
    this.createBoat();
    ctx.render.scene.add(this.islandRoot, this.boatRoot, this.rope);
    this.rope.visible = false;
    ctx.services.register(Phase6WorldToken, this);
    // Boarding goes through the interaction system so one E press does exactly one thing: the one the prompt names.
    this.offs.push(ctx.services.get(Tokens.Interaction).registerProvider({
      id: 'skiff',
      collect: (origin, _radius, out) => {
        const offer = skiffOffer({
          aboard: this.aboard, boatDistance: Math.hypot(origin.x - this.boatX, origin.z - this.boatZ),
          // Same heading convention as the interaction system: yaw 0 looks toward -Z.
          facing: (-(this.boatX - origin.x) * Math.sin(this.player.lookYaw) - (this.boatZ - origin.z) * Math.cos(this.player.lookYaw)) > 0.6 * Math.hypot(origin.x - this.boatX, origin.z - this.boatZ),
          nearPort: !!this.findPortNear(origin.x, origin.z, 28), unlocked: skiffAccess((id) => this.gameplay.science.isResearched(id)).ok,
        });
        // Placed on the player: boarding does not depend on which way you face.
        if (offer) out.push({ id: 'skiff', position: { x: origin.x, y: origin.y, z: origin.z }, radius: 1, prompt: offer.prompt, priority: offer.priority, onInteract: () => this.toggleBoarding() });
      },
    }));
    ctx.services.get(Tokens.Save).register(this);
    this.offs.push(ctx.events.on('world:seedChanged', ({ seed }) => this.rebuildArchipelago(seed)));
    this.offs.push(ctx.events.on('game:phaseChanged', ({ to }) => {
      if (to === 'playing' && !this.lastHint) {
        this.lastHint = true;
        ctx.events.emit('ui:toast', { message: 'Phase 6: E boards or leaves the skiff near shore · WASD steers · F/HOOK grapples to glowing anchors · Q keeps the creature tether.', kind: 'info' });
      }
    }));
  }

  fixedUpdate(dt: number): void {
    if (this.ctx.services.get(Tokens.Game).phase !== 'playing') return;
    // Key edges (interact/grapple/jump) are handled once per rendered frame in update(): wasPressed() stays true for the
    // whole frame and fixedUpdate can run several ticks per frame on slow devices, which would toggle boarding repeatedly.
    if (this.grapple) this.advanceGrapple(dt);
    if (this.aboard) this.advanceBoat(dt);
  }

  update(frame: FrameInfo): void {
    if (this.ctx.services.get(Tokens.Game).phase === 'playing') {
      const input = this.ctx.services.get(Tokens.Input);
      if (input.wasPressed('grapple') && !this.aboard) { if (this.grapple) this.releaseGrapple(); else this.beginGrapple(); }
      if (this.grapple && input.wasPressed('jump')) this.releaseGrapple();
    }
    if (this.ctx.services.get(Tokens.Game).phase !== 'playing') {
      this.rope.visible = false;
      return;
    }
    this.lastGrappleFailure = Math.max(0, this.lastGrappleFailure - frame.realDt);
    this.updateIslandStreaming();
    this.updateDockState();
    this.updateBoatVisual(frame.time);
    this.updateRope();
  }

  private rebuildArchipelago(seed: number): void {
    for (const group of this.islandVisuals.values()) {
      this.islandRoot.remove(group);
      disposeObject(group);
    }
    this.islandVisuals.clear();
    this.anchors.length = 0;
    this.islands = this.expedition.listIslands();
    this.patches = buildIslandPatches(this.islands, seed);
    this.world.setIslandPatches(this.patches);
    this.ports = this.buildPorts();
    this.createAnchors();
    const start = this.findWaterNear(this.world.spawnPoint.x, this.world.spawnPoint.z);
    this.boatX = start.x; this.boatZ = start.z; this.boatYaw = 0; this.boatSpeed = 0;
    this.aboard = false; this.grapple = null; this.dockedId = null;
  }

  private updateIslandStreaming(): void {
    const p = this.player.position;
    const loadDistance = Math.max(300, (this.ctx.config.viewDistanceChunks + 2) * 64);
    const unloadDistance = loadDistance + 120;
    for (let i = 0; i < this.islands.length; i++) {
      const island = this.islands[i]!;
      const patch = this.patches[i]!;
      const distance = Math.hypot(island.x - p.x, island.z - p.z);
      const existing = this.islandVisuals.get(island.id);
      if (distance <= loadDistance && !existing) {
        const group = this.createIslandVisual(island, patch);
        this.islandRoot.add(group);
        this.islandVisuals.set(island.id, group);
      } else if (distance > unloadDistance && existing) {
        this.islandRoot.remove(existing);
        disposeObject(existing);
        this.islandVisuals.delete(island.id);
      }
    }
  }

  private createIslandVisual(island: IslandRecord, patch: IslandTerrainPatch): THREE.Group {
    const group = new THREE.Group();
    group.position.set(island.x, 0, island.z);
    const geometry = createIslandGeometry(patch, (x, z) => this.world.getHeightAt(x, z), new THREE.Color(BIOME_COLOURS[island.biome]));
    // Geometry is expressed in island-local X/Z while heights are sampled in world space.
    const material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.96, metalness: 0.01, side: THREE.DoubleSide });
    const terrain = new THREE.Mesh(geometry, material);
    terrain.position.y = 0.035; // lift above the shared chunk mesh to avoid z-fighting
    terrain.receiveShadow = true;
    terrain.castShadow = false;
    group.add(terrain);
    for (const anchor of this.anchors) {
      if (anchor.islandId !== island.id) continue;
      const anchorGroup = new THREE.Group();
      anchorGroup.position.set(anchor.x - island.x, anchor.y, anchor.z - island.z);
      const hoop = new THREE.Mesh(new THREE.TorusGeometry(0.85, 0.14, 8, 20), new THREE.MeshStandardMaterial({ color: 0xffbd62, emissive: 0x8c4b12, emissiveIntensity: 1.1, roughness: 0.3 }));
      hoop.rotation.x = Math.PI / 2;
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.2, 2.6, 6), new THREE.MeshStandardMaterial({ color: 0x4d5554, metalness: 0.45, roughness: 0.6 }));
      post.position.y = -1.9;
      anchorGroup.add(hoop, post);
      group.add(anchorGroup);
    }
    const port = this.ports.find((item) => item.islandId === island.id);
    if (port) group.add(this.createPortVisual(port));
    return group;
  }

  private buildPorts(): IslandPort[] {
    return this.islands.map((island, index) => {
      const patch = this.patches[index]!;
      let angle = (index * 2.399963229728653 + 0.42) % (Math.PI * 2);
      let dx = Math.cos(angle); let dz = Math.sin(angle);
      const shoreDistance = patch.radius * 0.58;
      let dockDistance = patch.radius + 5;
      let dockX = island.x + dx * dockDistance; let dockZ = island.z + dz * dockDistance;
      let foundWater = false;
      for (; dockDistance <= patch.radius + 100; dockDistance += 2) {
        dockX = island.x + dx * dockDistance; dockZ = island.z + dz * dockDistance;
        if (this.world.isWater(dockX, dockZ)) { foundWater = true; break; }
      }
      if (!foundWater) {
        const safe = this.findWaterNear(island.x, island.z);
        dockX = safe.x; dockZ = safe.z;
        dockDistance = Math.hypot(dockX - island.x, dockZ - island.z);
        angle = Math.atan2(dockZ - island.z, dockX - island.x);
        dx = Math.cos(angle); dz = Math.sin(angle);
      }
      return {
        id: `port-${island.id}`, islandId: island.id, name: `${island.name} Harbor`,
        x: dockX, z: dockZ,
        shoreX: island.x + dx * shoreDistance, shoreZ: island.z + dz * shoreDistance,
        angle, pierLength: dockDistance - shoreDistance,
      };
    });
  }

  private createPortVisual(port: IslandPort): THREE.Group {
    const group = new THREE.Group();
    const direction = port.angle;
    const rotation = -direction;
    const wood = new THREE.MeshStandardMaterial({ color: 0x805637, roughness: 0.9 });
    const trim = new THREE.MeshStandardMaterial({ color: 0xb38a58, roughness: 0.82 });
    const boards = Math.max(4, Math.ceil(port.pierLength / 2.4));
    const portPatch = this.patches.find((p) => p.id === port.islandId);
    const start = port.pierLength > 0 ? (portPatch?.radius ?? 50) * 0.58 : 0;
    const shoreY = portPatch
      ? Math.max(this.world.waterLevel + 0.25, this.world.getHeightAt(portPatch.x + Math.cos(direction) * start, portPatch.z + Math.sin(direction) * start) + 0.28)
      : this.world.waterLevel + 0.25;
    const dockY = this.world.waterLevel + 0.25;
    for (let i = 0; i <= boards; i++) {
      const t = i / boards;
      const distance = start + port.pierLength * t;
      const deckY = shoreY + (dockY - shoreY) * t;
      const x = Math.cos(direction) * distance; const z = Math.sin(direction) * distance;
      const deck = new THREE.Mesh(new THREE.BoxGeometry(4.2, 0.38, 2.2), i === boards ? trim : wood);
      deck.position.set(x, deckY, z); deck.rotation.y = rotation; deck.receiveShadow = true; deck.castShadow = true;
      group.add(deck);
      for (const side of [-1, 1]) {
        const post = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.17, 1.6, 6), wood);
        const sx = x + Math.cos(direction + Math.PI / 2) * side * 1.7;
        const sz = z + Math.sin(direction + Math.PI / 2) * side * 1.7;
        post.position.set(sx, deckY - 0.45, sz); group.add(post);
      }
    }
    const beacon = new THREE.Mesh(new THREE.SphereGeometry(0.32, 8, 6), new THREE.MeshBasicMaterial({ color: 0xffc16d }));
    beacon.position.set(Math.cos(direction) * (start + port.pierLength), this.world.waterLevel + 2.1, Math.sin(direction) * (start + port.pierLength));
    group.add(beacon);
    return group;
  }

  private createAnchors(): void {
    for (let i = 0; i < this.islands.length; i++) {
      const island = this.islands[i]!;
      const radius = this.patches[i]!.radius * 0.56;
      for (let side = 0; side < 4; side++) {
        const angle = side * Math.PI / 2 + Math.PI / 4;
        const x = island.x + Math.cos(angle) * radius;
        const z = island.z + Math.sin(angle) * radius;
        const y = this.world.getHeightAt(x, z) + 7.2;
        this.anchors.push({ id: `${island.id}-anchor-${side}`, x, z, y, islandId: island.id });
      }
    }
  }

  private createBoat(): void {
    const start = this.findWaterNear(this.world.spawnPoint.x, this.world.spawnPoint.z);
    this.boatX = start.x;
    this.boatZ = start.z;
    const hull = new THREE.Mesh(new THREE.BoxGeometry(3.2, 0.72, 7.2), this.boatHullMaterial);
    hull.position.y = 0.18;
    hull.castShadow = true;
    hull.receiveShadow = true;
    this.boatRoot.add(hull);
    const bow = new THREE.Mesh(new THREE.ConeGeometry(1.6, 2.1, 4), this.boatHullMaterial);
    bow.rotation.x = -Math.PI / 2;
    bow.position.set(0, 0.15, -4.0);
    bow.scale.set(1, 1, 0.7);
    this.boatRoot.add(bow);
    const deck = new THREE.Mesh(new THREE.BoxGeometry(2.7, 0.18, 5.7), this.boatDeckMaterial);
    deck.position.y = 0.65;
    this.boatRoot.add(deck);
    const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.13, 5.8, 7), this.boatDeckMaterial);
    mast.position.set(0, 3.5, 0.1);
    this.boatRoot.add(mast);
    const sail = new THREE.Mesh(new THREE.PlaneGeometry(3.7, 4.2, 1, 1), this.sailMaterial);
    sail.position.set(0, 3.7, 0.12);
    sail.rotation.y = Math.PI;
    this.boatRoot.add(sail);
    const rudder = new THREE.Mesh(new THREE.BoxGeometry(0.22, 1.1, 0.7), this.boatHullMaterial);
    rudder.position.set(0, -0.15, 3.8);
    this.boatRoot.add(rudder);
    const lantern = new THREE.Mesh(new THREE.SphereGeometry(0.2, 8, 6), new THREE.MeshBasicMaterial({ color: 0xffc66e }));
    lantern.position.set(0, 1.05, 2.25);
    this.boatRoot.add(lantern);
    this.boatRoot.position.set(this.boatX, this.world.waterLevel, this.boatZ);
  }

  private findWaterNear(x: number, z: number): { x: number; z: number } {
    let best: { x: number; z: number; d: number } | null = null;
    for (let radius = 24; radius <= 180; radius += 3) {
      for (let i = 0; i < 48; i++) {
        const angle = i / 48 * Math.PI * 2;
        const px = x + Math.cos(angle) * radius;
        const pz = z + Math.sin(angle) * radius;
        if (this.world.isWater(px, pz)) {
          const d = Math.hypot(px - x, pz - z);
          if (!best || d < best.d) best = { x: px, z: pz, d };
        }
      }
      if (best) break;
    }
    return best ? { x: best.x, z: best.z } : { x: x + 100, z };
  }

  private toggleBoarding(): void {
    if (this.aboard) {
      const shore = this.findShoreLanding();
      if (!shore) {
        this.ctx.events.emit('ui:toast', { message: 'Sail closer to an island harbor before leaving the skiff.', kind: 'warning' });
        return;
      }
      this.aboard = false;
      this.boatSpeed = 0;
      this.player.teleportTo(shore.x, shore.z);
      const port = this.ports.find((item) => item.id === this.dockedId);
      this.ctx.events.emit('ui:toast', { message: port ? `Docked at ${port.name}. The harbor can transfer known cargo to your backpack.` : 'You stepped ashore. The skiff is ready when you return.', kind: 'success' });
      return;
    }
    const access = skiffAccess((id) => this.gameplay.science.isResearched(id));
    if (!access.ok) { this.ctx.events.emit('ui:toast', { message: access.message, kind: 'warning' }); return; }
    if (this.gameplay.inventory.overflow) { this.ctx.events.emit('ui:toast', { message: 'Unload and unhitch the handcart before boarding the skiff.', kind: 'warning' }); return; }
    const nearbyPort = this.findPortNear(this.player.position.x, this.player.position.z, 28);
    const boatDistance = Math.hypot(this.player.position.x - this.boatX, this.player.position.z - this.boatZ);
    if (boatDistance > BOAT_INTERACT_RANGE && !nearbyPort) {
      this.ctx.events.emit('ui:toast', { message: 'Move to the skiff or the harbor pier and press E to board.', kind: 'info' });
      return;
    }
    if (nearbyPort) {
      this.boatX = nearbyPort.x; this.boatZ = nearbyPort.z; this.boatYaw = nearbyPort.angle + Math.PI;
      this.boatSpeed = 0; this.dockedId = nearbyPort.id;
    }
    this.aboard = true;
    this.player.teleportTo(this.boatX, this.boatZ, this.world.waterLevel + BOAT_DECK_Y);
    this.ctx.events.emit('ui:toast', { message: nearbyPort ? `Boarded at ${nearbyPort.name}. Harbor services available while docked.` : 'Aboard the skiff · WASD to steer · E to leave near shore.', kind: 'success' });
  }

  private findShoreLanding(): { x: number; z: number } | null {
    const dock = this.ports.find((port) => port.id === this.dockedId);
    if (dock) {
      const height = this.world.getHeightAt(dock.shoreX, dock.shoreZ);
      if (height > this.world.waterLevel + 0.15 && this.world.getSlopeAt(dock.shoreX, dock.shoreZ) < 1.1) return { x: dock.shoreX, z: dock.shoreZ };
    }
    let best: { x: number; z: number; d: number } | null = null;
    for (let radius = 3; radius <= 18; radius += 1.5) {
      for (let i = 0; i < 32; i++) {
        const angle = i / 32 * Math.PI * 2;
        const x = this.boatX + Math.cos(angle) * radius;
        const z = this.boatZ + Math.sin(angle) * radius;
        const height = this.world.getHeightAt(x, z);
        if (height > this.world.waterLevel + 0.15 && this.world.getSlopeAt(x, z) < 1.1) {
          const d = Math.hypot(x - this.boatX, z - this.boatZ);
          if (!best || d < best.d) best = { x, z, d };
        }
      }
      if (best) break;
    }
    return best ? { x: best.x, z: best.z } : null;
  }

  private advanceBoat(dt: number): void {
    const input = this.ctx.services.get(Tokens.Input);
    const move = input.move;
    if (this.dockedId && Math.abs(move.y) < 0.05 && Math.abs(move.x) < 0.05) {
      this.boatSpeed = 0;
      this.player.teleportTo(this.boatX, this.boatZ, this.world.waterLevel + BOAT_DECK_Y);
      return;
    }
    if (this.dockedId && (Math.abs(move.y) >= 0.05 || Math.abs(move.x) >= 0.05)) this.dockedId = null;
    const ship = this.expedition.getShip();
    const sailFactor = ship.parts.sail && ship.parts.sail > 0 ? 1.18 : 1;
    const rudderFactor = ship.parts.rudder && ship.parts.rudder > 0 ? 1.25 : 1;
    const maxSpeed = (input.isDown('sprint') ? 10 : 7) * sailFactor;
    const motion = stepBoatMotion(
      { x: this.boatX, z: this.boatZ, yaw: this.boatYaw, speed: this.boatSpeed },
      move.x * rudderFactor, move.y, dt, maxSpeed,
      (x, z) => Math.abs(x) < this.world.halfSize - 12 && Math.abs(z) < this.world.halfSize - 12 && this.world.isWater(x, z),
    );
    this.boatX = motion.x; this.boatZ = motion.z; this.boatYaw = motion.yaw; this.boatSpeed = motion.speed;
    this.player.teleportTo(this.boatX, this.boatZ, this.world.waterLevel + BOAT_DECK_Y);
  }

  private findPortNear(x: number, z: number, range: number): IslandPort | null {
    let best: IslandPort | null = null; let distance = range;
    for (const port of this.ports) {
      const d = Math.hypot(port.shoreX - x, port.shoreZ - z);
      if (d < distance) { distance = d; best = port; }
    }
    return best;
  }

  private findPortAtWater(x: number, z: number, range: number): IslandPort | null {
    let best: IslandPort | null = null; let distance = range;
    for (const port of this.ports) {
      const d = Math.hypot(port.x - x, port.z - z);
      if (d < distance) { distance = d; best = port; }
    }
    return best;
  }

  private updateBoatVisual(time: number): void {
    const bob = this.aboard ? Math.sin(time * 2.2) * 0.06 : Math.sin(time * 1.1) * 0.04;
    this.boatRoot.position.set(this.boatX, this.world.waterLevel + bob, this.boatZ);
    this.boatRoot.rotation.y = this.boatYaw;
    this.boatRoot.rotation.z = this.aboard ? Math.sin(time * 1.7) * 0.012 : 0;
  }

  private updateDockState(): void {
    if (!this.aboard) return;
    const port = this.findPortAtWater(this.boatX, this.boatZ, 12);
    if (port && this.boatSpeed < 1.35 && this.world.isWater(port.x, port.z)) {
      if (this.dockedId !== port.id) {
        // Docking records the nearby harbour but must not teleport the vessel. In particular,
        // restoring a save while already inside the harbour radius must preserve the exact
        // saved boat position instead of snapping it several metres to the port marker.
        this.dockedId = port.id;
        this.boatSpeed = 0;
        this.ctx.events.emit('ui:toast', { message: `Docked at ${port.name}. Press E to disembark or open Expeditions to transfer cargo.`, kind: 'success' });
      }
    } else if (this.dockedId && (!port || port.id !== this.dockedId || this.boatSpeed > 1.6)) this.dockedId = null;
  }

  private beginGrapple(): void {
    const p = this.player.position;
    let target: GrappleAnchor | null = null;
    let best = GRAPPLE_RANGE;
    for (const anchor of this.anchors) {
      const d = Math.hypot(anchor.x - p.x, anchor.y - p.y, anchor.z - p.z);
      if (d < best) { best = d; target = anchor; }
    }
    if (!target) {
      if (this.ctx.services.get(Tokens.Input).gameplayEnabled && this.lastGrappleFailure <= 0) {
        this.ctx.events.emit('ui:toast', { message: 'No glowing grapple anchor is close enough.', kind: 'info' });
        this.lastGrappleFailure = 0.6;
      }
      return;
    }
    const velocity = this.player.getSnapshot().velocity;
    const anchor = { x: target.x, y: target.y, z: target.z };
    this.grapple = {
      anchor: target,
      state: {
        anchor, position: { x: p.x, y: p.y + 1.1, z: p.z },
        velocity: { x: velocity.x, y: velocity.y, z: velocity.z },
        ropeLength: THREE.MathUtils.clamp(best + 0.5, 4.5, 36),
      },
    };
    this.ctx.events.emit('ui:toast', { message: 'Rope attached · move to build momentum · press F or Space to release.', kind: 'success' });
  }

  private advanceGrapple(dt: number): void {
    const flight = this.grapple;
    if (!flight) return;
    const move = this.ctx.services.get(Tokens.Input).move;
    const yaw = this.player.lookYaw;
    const worldX = Math.cos(yaw) * move.x - Math.sin(yaw) * move.y;
    const worldZ = -Math.sin(yaw) * move.x - Math.cos(yaw) * move.y;
    const step = stepRopeSwing(flight.state, worldX, worldZ, dt, (x, z) => this.world.getHeightAt(x, z));
    flight.state = step.state;
    const p = step.state.position;
    this.player.teleportTo(p.x, p.z, p.y - 1.1);
    if (step.grounded) {
      this.grapple = null;
      this.ctx.events.emit('ui:toast', { message: 'You landed safely and the rope released.', kind: 'success' });
    }
  }

  private releaseGrapple(): void {
    const flight = this.grapple;
    if (!flight) return;
    const p = flight.state.position;
    const impulse = ropeReleaseVelocity(flight.state, 1.05);
    this.grapple = null;
    this.player.teleportTo(p.x, p.z, p.y - 1.1);
    this.player.applyImpulse(impulse.x, impulse.y, impulse.z);
    this.ctx.events.emit('ui:toast', { message: 'Rope released · carried momentum preserved.', kind: 'info' });
  }

  private updateRope(): void {
    const flight = this.grapple;
    if (!flight) { this.rope.visible = false; return; }
    const p = flight.state.position;
    const points = [new THREE.Vector3(p.x, p.y, p.z), new THREE.Vector3(flight.anchor.x, flight.anchor.y, flight.anchor.z)];
    this.ropeGeometry.setFromPoints(points);
    this.rope.visible = true;
  }

  serialize(): Phase6Save { return { version: 1, boat: { x: this.boatX, z: this.boatZ, yaw: this.boatYaw }, dockedPortId: this.dockedId, aboard: this.aboard }; }
  deserialize(raw: unknown, version = 1): void {
    if (!raw || typeof raw !== 'object' || version !== 1) throw new Error('Unsupported Phase 6 world save.');
    const data = raw as Partial<Phase6Save>;
    if (data.version !== 1 || !data.boat || !Number.isFinite(data.boat.x) || !Number.isFinite(data.boat.z) || !Number.isFinite(data.boat.yaw)) throw new Error('Malformed Phase 6 world save.');
    // SaveManager restores the Phase 4 exploration section before this section.
    this.rebuildArchipelago(this.world.seed);
    this.boatX = data.boat.x!;
    this.boatZ = data.boat.z!;
    this.boatYaw = data.boat.yaw!;
    if (Math.abs(this.boatX) >= this.world.halfSize - 12 || Math.abs(this.boatZ) >= this.world.halfSize - 12 || !this.world.isWater(this.boatX, this.boatZ)) {
      const safe = this.findWaterNear(this.boatX, this.boatZ);
      this.boatX = safe.x; this.boatZ = safe.z;
    }
    this.aboard = data.aboard === true; // advanceBoat re-seats the player on the deck every tick
    this.boatSpeed = 0;
    this.grapple = null;
    this.dockedId = typeof data.dockedPortId === 'string' && this.ports.some((port) => port.id === data.dockedPortId) &&
      Math.hypot(this.boatX - (this.ports.find((port) => port.id === data.dockedPortId)?.x ?? Infinity), this.boatZ - (this.ports.find((port) => port.id === data.dockedPortId)?.z ?? Infinity)) <= 14
      ? data.dockedPortId : null;
  }
  reset(): void {
    this.rebuildArchipelago(this.world.seed);
  }

  dispose(): void {
    for (const off of this.offs) off();
    this.offs.length = 0;
    this.ctx.render.scene.remove(this.islandRoot, this.boatRoot, this.rope);
    for (const group of this.islandVisuals.values()) disposeObject(group);
    this.islandVisuals.clear();
    disposeObject(this.boatRoot);
    this.boatHullMaterial.dispose(); this.boatDeckMaterial.dispose(); this.sailMaterial.dispose();
    this.ropeGeometry.dispose(); this.ropeMaterial.dispose();
    this.world.setIslandPatches([]);
    this.ctx.services.unregister(Phase6WorldToken);
  }
}

function disposeObject(root: THREE.Object3D): void {
  root.traverse((node) => {
    if (!(node instanceof THREE.Mesh)) return;
    node.geometry.dispose();
    const materials = Array.isArray(node.material) ? node.material : [node.material];
    for (const material of materials) material.dispose();
  });
}
