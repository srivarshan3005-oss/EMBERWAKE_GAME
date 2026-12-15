import * as THREE from 'three';
import { createToken } from '@/core/ServiceRegistry';
import type { GameContext, GameModule } from '@/shared/contracts/module';
import type { Saveable } from '@/shared/contracts/save';
import { Tokens } from '@/shared/tokens';
import type { WorldService } from '@/world/WorldService';
import { GameplayApiToken } from '@/gameplay/FoundationGameplayModule';
import type { GameplayApi } from '@/gameplay/GameplayModule';
import { Phase7SiegeSystem } from './Phase7SiegeSystem';
import type { SiegeEnemy, SiegeTarget } from './Phase7SiegeSystem';

export interface Phase7SiegeService {
  getSnapshot: () => ReturnType<Phase7SiegeSystem['getSnapshot']>;
  begin: (day: number, center: { x: number; z: number }) => { ok: boolean; reason?: string };
}
export const Phase7SiegeToken = createToken<Phase7SiegeService>('phase7-siege');

/** Live settlement defense: enemy waves, watchtower fire, traps, structure damage and persistent outcomes. */
export class Phase7SiegeModule implements GameModule, Saveable, Phase7SiegeService {
  readonly id = 'phase7-siege';
  readonly dependsOn = ['gameplay', 'player', 'input', 'world', 'save', 'game'] as const;
  readonly saveId = 'phase7-siege';
  readonly saveVersion = 1;
  private ctx!: GameContext;
  private world!: WorldService;
  private api!: GameplayApi;
  private system = new Phase7SiegeSystem();
  private root = new THREE.Group();
  private readonly visuals = new Map<string, THREE.Group>();
  private readonly towerTimers = new Map<string, number>();
  private readonly trapTimers = new Map<string, number>();
  private attackCooldown = 0;
  private lastPhase = 'idle';

  getSnapshot(): ReturnType<Phase7SiegeSystem['getSnapshot']> { return this.system.getSnapshot(); }
  begin(day: number, center: { x: number; z: number }): { ok: boolean; reason?: string } {
    const strength = Math.min(1.85, 1 + Math.max(0, day - 1) * 0.012);
    const result = this.system.begin(day, center, strength);
    if (result.ok) this.ctx.events.emit('ui:toast', { message: 'Settlement siege started · three waves are approaching. Watchtowers and spike traps will defend automatically.', kind: 'warning' });
    return result;
  }

  init(ctx: GameContext): void {
    this.ctx = ctx;
    this.world = ctx.services.get(Tokens.World) as WorldService;
    this.api = ctx.services.get(GameplayApiToken);
    ctx.services.register(Phase7SiegeToken, this);
    ctx.services.get(Tokens.Save).register(this);
    ctx.render.scene.add(this.root);
  }

  fixedUpdate(dt: number): void {
    if (this.ctx.services.get(Tokens.Game).phase !== 'playing') return;
    const structures = this.api.construction.getAll();
    const center = this.system.getSnapshot().center;
    const targets: SiegeTarget[] = structures.map((s) => {
      const bp = this.api.construction.getBlueprint(s.blueprintId);
      const withinSettlement = Math.hypot(s.position.x - center.x, s.position.z - center.z) <= 125;
      return { id: s.id, x: s.position.x, z: s.position.z, radius: bp ? Math.max(bp.footprint.w, bp.footprint.d) * 0.42 + 1.1 : 2.5, complete: s.complete && withinSettlement };
    });
    const damageEvents = this.system.advance(dt, targets, (id, amount) => this.api.construction.damage(id, amount));
    for (const event of damageEvents) {
      if (event.structureId) this.ctx.events.emit('ui:toast', { message: `Siege attackers are damaging structure ${event.structureId} (${event.amount} impact).`, kind: 'warning' });
      else this.ctx.events.emit('ui:toast', { message: `Settlement core integrity ${event.baseIntegrity}%.`, kind: 'warning' });
    }

    this.attackCooldown = Math.max(0, this.attackCooldown - dt);
    const input = this.ctx.services.get(Tokens.Input);
    if (input.wasPressed('attack') && this.attackCooldown <= 0) {
      const p = this.ctx.services.get(Tokens.Player).position;
      const enemy = this.system.getEnemies().map((e) => ({ e, d: Math.hypot(e.x - p.x, e.z - p.z) })).filter((v) => v.d <= 9).sort((a, b) => a.d - b.d)[0];
      if (enemy) {
        this.system.damageEnemy(enemy.e.id, 32);
        this.attackCooldown = 0.55;
        this.ctx.events.emit('ui:toast', { message: `Frontier strike · ${enemy.e.kind} repelled.`, kind: 'success' });
      }
    }

    this.updateDefenses(dt, structures);
  }

  private updateDefenses(dt: number, structures: readonly { id: string; blueprintId: string; position: { x: number; z: number }; complete: boolean }[]): void {
    const enemies = this.system.getEnemies();
    if (!enemies.length) return;
    const center = this.system.getSnapshot().center;
    for (const structure of structures) {
      if (!structure.complete || Math.hypot(structure.position.x - center.x, structure.position.z - center.z) > 125) continue;
      if (structure.blueprintId === 'watchtower') {
        const timer = Math.max(0, (this.towerTimers.get(structure.id) ?? 0) - dt);
        if (timer > 0) { this.towerTimers.set(structure.id, timer); continue; }
        const target = enemies.map((e) => ({ e, d: Math.hypot(e.x - structure.position.x, e.z - structure.position.z) }))
          .filter((v) => v.d <= 42).sort((a, b) => a.d - b.d)[0];
        if (target) {
          this.system.damageEnemy(target.e.id, 18);
          this.towerTimers.set(structure.id, 1.1);
        } else this.towerTimers.set(structure.id, 0.25);
      }
      if (structure.blueprintId === 'spike_trap') {
        const timer = Math.max(0, (this.trapTimers.get(structure.id) ?? 0) - dt);
        this.trapTimers.set(structure.id, timer);
        if (timer > 0) continue;
        const target = enemies.find((e) => Math.hypot(e.x - structure.position.x, e.z - structure.position.z) <= 5.2);
        if (target && this.system.damageEnemy(target.id, 72)) {
          this.trapTimers.set(structure.id, 5.5);
          this.ctx.events.emit('ui:toast', { message: 'Spike trap triggered against a siege attacker.', kind: 'success' });
        }
      }
    }
  }

  update(): void {
    if (this.ctx.services.get(Tokens.Game).phase !== 'playing') {
      this.root.visible = false;
      return;
    }
    this.root.visible = true;
    const snapshot = this.system.getSnapshot();
    const enemies = snapshot.enemies;
    const alive = new Set(enemies.map((enemy) => enemy.id));
    for (const [id, group] of this.visuals) {
      if (!alive.has(id)) { this.root.remove(group); disposeGroup(group); this.visuals.delete(id); }
    }
    for (const enemy of enemies) {
      let group = this.visuals.get(enemy.id);
      if (!group) { group = createEnemyVisual(enemy); this.visuals.set(enemy.id, group); this.root.add(group); }
      group.position.set(enemy.x, this.world.getHeightAt(enemy.x, enemy.z), enemy.z);
      group.rotation.y = Math.atan2(snapshot.center.x - enemy.x, snapshot.center.z - enemy.z);
    }
    if (snapshot.phase !== this.lastPhase) {
      this.lastPhase = snapshot.phase;
      if (snapshot.phase === 'intermission') this.ctx.events.emit('ui:toast', { message: `Wave ${snapshot.wave} cleared · next wave approaching.`, kind: 'success' });
      else if (snapshot.phase === 'defended') this.ctx.events.emit('ui:toast', { message: 'Settlement defended · all three siege waves repelled.', kind: 'success' });
      else if (snapshot.phase === 'breached') this.ctx.events.emit('ui:toast', { message: 'The settlement core was breached. Repair and reinforce before the next siege.', kind: 'warning' });
    }
    // Trim timers for structures removed during the siege.
    const structureIds = new Set(this.api.construction.getAll().map((s) => s.id));
    for (const id of this.towerTimers.keys()) if (!structureIds.has(id)) this.towerTimers.delete(id);
    for (const id of this.trapTimers.keys()) if (!structureIds.has(id)) this.trapTimers.delete(id);
  }

  serialize(): unknown { return this.system.serialize(); }
  deserialize(data: unknown, version: number): void { this.system.deserialize(data, version); this.lastPhase = this.system.getSnapshot().phase; }
  reset(): void { this.system.reset(); this.lastPhase = 'idle'; this.towerTimers.clear(); this.trapTimers.clear(); }
  dispose(): void {
    this.ctx.render.scene.remove(this.root);
    for (const group of this.visuals.values()) disposeGroup(group);
    this.visuals.clear();
    this.ctx.services.unregister(Phase7SiegeToken);
  }
}

function createEnemyVisual(enemy: SiegeEnemy): THREE.Group {
  const group = new THREE.Group();
  const palette = enemy.kind === 'breaker' ? 0x785f47 : enemy.kind === 'raider' ? 0x8a5140 : 0x57757a;
  const bodyMaterial = new THREE.MeshStandardMaterial({ color: palette, roughness: 0.9 });
  const trimMaterial = new THREE.MeshStandardMaterial({ color: 0xc3a16b, roughness: 0.72, metalness: 0.15 });
  const body = new THREE.Mesh(new THREE.BoxGeometry(enemy.kind === 'breaker' ? 1.9 : 1.35, enemy.kind === 'breaker' ? 2.1 : 1.7, 1.0), bodyMaterial);
  body.position.y = enemy.kind === 'breaker' ? 1.05 : 0.85; body.castShadow = true; body.receiveShadow = true; group.add(body);
  const head = new THREE.Mesh(new THREE.IcosahedronGeometry(0.52, 0), trimMaterial);
  head.position.set(0, enemy.kind === 'breaker' ? 2.25 : 1.8, -0.05); group.add(head);
  const shield = new THREE.Mesh(new THREE.BoxGeometry(0.8, 1.25, 0.18), trimMaterial);
  shield.position.set(enemy.kind === 'scout' ? -0.78 : 0.85, 1.05, 0.18); group.add(shield);
  return group;
}
function disposeGroup(group: THREE.Group): void {
  group.traverse((node) => {
    if (!(node instanceof THREE.Mesh)) return;
    node.geometry.dispose();
    const materials = Array.isArray(node.material) ? node.material : [node.material];
    for (const material of materials) material.dispose();
  });
}
