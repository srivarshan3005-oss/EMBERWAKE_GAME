import * as THREE from 'three';
import { createToken } from '@/core/ServiceRegistry';
import type { FrameInfo, GameContext, GameModule } from '@/shared/contracts/module';
import type { Saveable } from '@/shared/contracts/save';
import { Tokens } from '@/shared/tokens';
import { Phase5AdventureSystem } from './Phase5AdventureSystem';

export const Phase5AdventureToken = createToken<Phase5AdventureSystem>('phase5-adventure');

/** Adds a readable giant-creature encounter visual and wires non-graphic weak-point actions. */
export class Phase5AdventureModule implements GameModule, Saveable {
  readonly id = 'phase5-adventure';
  readonly dependsOn = ['world', 'player', 'game', 'save'] as const;
  readonly saveId = 'phase5-adventure';
  readonly saveVersion = 1;
  private ctx!: GameContext;
  private system!: Phase5AdventureSystem;
  private root = new THREE.Group();
  private crest!: THREE.Mesh;
  private body!: THREE.Group;
  private lastPhase = '';

  init(ctx: GameContext): void {
    this.ctx = ctx;
    const world = ctx.services.get(Tokens.World);
    this.system = new Phase5AdventureSystem(world.spawnPoint.x + 42, world.spawnPoint.z);
    ctx.services.register(Phase5AdventureToken, this.system);
    ctx.services.get(Tokens.Save).register(this);
    this.createVisual();
    ctx.render.scene.add(this.root);
  }

  update(frame: FrameInfo): void {
    const playing = this.ctx.services.get(Tokens.Game).phase === 'playing';
    this.root.visible = playing && !this.system.getCreature().defeated;
    if (!playing) return;
    this.system.update(frame.dt);
    const creature = this.system.getCreature();
    this.root.position.set(creature.x, this.ctx.services.get(Tokens.World).getHeightAt(creature.x, creature.z), creature.z);
    const phase = creature.phase;
    if (phase !== this.lastPhase) {
      this.lastPhase = phase;
      const material = this.crest.material as THREE.MeshStandardMaterial;
      material.emissive.set(phase === 'exposed' ? 0xffa52e : 0x000000);
      material.emissiveIntensity = phase === 'exposed' ? 1.7 : 0;
    }
    this.body.rotation.y = Math.sin(frame.time * 0.45) * 0.08;
    this.root.position.y += Math.sin(frame.time * 1.2) * 0.12;
    const input = this.ctx.services.get(Tokens.Input);
    const player = this.ctx.services.get(Tokens.Player);
    if (input.wasPressed('tether') && Math.hypot(player.position.x - creature.x, player.position.z - creature.z) <= 42) {
      const result = this.system.grappleApproach(player.position.x, player.position.z);
      if (result.ok && result.x !== undefined && result.z !== undefined) {
        player.teleportTo(result.x, result.z);
        this.ctx.events.emit('ui:toast', { message: 'Creature tether pull completed.', kind: 'info' });
      } else this.ctx.events.emit('ui:toast', { message: result.reason ?? 'Creature tether unavailable.', kind: 'info' });
    }
    if (input.wasPressed('attack') && Math.hypot(player.position.x - creature.x, player.position.z - creature.z) <= 16) {
      const result = this.system.strike(player.position.x, player.position.z);
      this.ctx.events.emit('ui:toast', { message: result.ok ? `Weak point hit · ${result.damage} impact.` : result.reason ?? 'No opening.', kind: result.ok ? 'success' : 'info' });
      if (this.system.getCreature().defeated) this.ctx.events.emit('ui:toast', { message: 'The Tidewarden retreats. Claim its discovery reward in Expeditions.', kind: 'success' });
    }
  }

  private createVisual(): void {
    const hide = new THREE.MeshStandardMaterial({ color: 0x35484b, roughness: 0.95 });
    const plate = new THREE.MeshStandardMaterial({ color: 0x617c7c, roughness: 0.82 });
    const crestMat = new THREE.MeshStandardMaterial({ color: 0xd18b36, emissive: 0x000000, roughness: 0.48 });
    this.body = new THREE.Group();
    const add = (geo: THREE.BufferGeometry, mat: THREE.Material, x: number, y: number, z: number, sx = 1, sy = 1, sz = 1): THREE.Mesh => {
      const mesh = new THREE.Mesh(geo, mat); mesh.position.set(x, y, z); mesh.scale.set(sx, sy, sz); mesh.castShadow = true; mesh.receiveShadow = true; this.body.add(mesh); return mesh;
    };
    add(new THREE.SphereGeometry(1, 16, 12), hide, 0, 4.1, 0, 4.8, 2.7, 2.7);
    add(new THREE.SphereGeometry(1, 14, 10), plate, 0, 5.4, -2.5, 2.5, 2.1, 2.4);
    add(new THREE.SphereGeometry(1, 12, 8), hide, 0, 3.4, 3.1, 2.8, 1.4, 3.6);
    for (const side of [-1, 1]) {
      const fin = add(new THREE.ConeGeometry(1, 4, 5), plate, side * 4.1, 4.0, -0.4, 1, 1, 0.55); fin.rotation.z = side * -0.8; fin.rotation.x = 0.4;
      const horn = add(new THREE.ConeGeometry(0.55, 2.4, 6), plate, side * 1.5, 7.2, -3.2); horn.rotation.x = -0.45;
      add(new THREE.SphereGeometry(0.16, 8, 6), new THREE.MeshBasicMaterial({ color: 0xffd7a0 }), side * 1.1, 5.9, -4.45);
    }
    this.crest = add(new THREE.IcosahedronGeometry(0.7, 1), crestMat, 0, 7.1, -2.8);
    this.root.add(this.body);
    const shadow = new THREE.Mesh(new THREE.CircleGeometry(6.2, 24), new THREE.MeshBasicMaterial({ color: 0x0b1718, transparent: true, opacity: 0.28 })); shadow.rotation.x = -Math.PI / 2; shadow.position.y = 0.12; this.root.add(shadow);
  }

  serialize(): unknown { return this.system.serialize(); }
  deserialize(data: unknown, version: number): void { this.system.deserialize(data, version); }
  reset(): void { this.system.reset(); }
  dispose(): void { this.ctx.render.scene.remove(this.root); this.root.traverse((node) => { if (node instanceof THREE.Mesh) { node.geometry.dispose(); const materials = Array.isArray(node.material) ? node.material : [node.material]; materials.forEach((m) => m.dispose()); } }); this.ctx.services.unregister(Phase5AdventureToken); }
}
