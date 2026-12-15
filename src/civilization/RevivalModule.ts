import * as THREE from 'three';
import { AudioToken } from '@/audio/AudioModule';
import { createToken } from '@/core/ServiceRegistry';
import { GameplayApiToken } from '@/gameplay/FoundationGameplayModule';
import type { GameContext, GameModule } from '@/shared/contracts/module';
import type { Saveable } from '@/shared/contracts/save';
import { Tokens } from '@/shared/tokens';
import { CivilizationWorldToken } from './FoundationCivilizationModule';

export const RevivalToken = createToken<RevivalModule>('Revival');

const PEOPLE = [
  { id: 'asha', name: 'Asha', about: 'A field nurse, caught mid-stride.', tech: 'foraging_lore', cost: { bandage: 2, charcoal: 3 } },
  { id: 'tomas', name: 'Tomas', about: 'A carpenter still gripping a folding rule.', tech: 'fire_control', cost: { healing_herb: 6, charcoal: 6 } },
  { id: 'ines', name: 'Ines', about: 'A schoolteacher sheltering a bundle of books.', tech: 'communal_hearth', cost: { herbal_tincture: 2, charcoal: 8 } },
];

/** Petrified people: find them in the world, then restore them with real research and materials. */
export class RevivalModule implements GameModule, Saveable {
  readonly id = 'revival';
  readonly saveId = 'revival';
  readonly saveVersion = 1;
  readonly dependsOn = ['save', 'game', 'world', 'player', 'gameplay', 'civilization'] as const;
  private ctx!: GameContext;
  private found = new Set<string>();
  private revived = new Set<string>();
  private readonly statues = new Map<string, THREE.Mesh>();
  private seed: number | null = null;
  private readonly geometry = new THREE.CapsuleGeometry(0.35, 1.1, 4, 8);
  private readonly material = new THREE.MeshStandardMaterial({ color: 0x8d8c86, roughness: 1 });

  init(ctx: GameContext): void {
    this.ctx = ctx;
    ctx.services.get(Tokens.Save).register(this);
    ctx.services.register(RevivalToken, this);
  }

  serialize(): unknown { return { found: [...this.found], revived: [...this.revived] }; }

  deserialize(data: unknown): void {
    const d = (data ?? {}) as { found?: string[]; revived?: string[] };
    this.found = new Set(d.found ?? []);
    this.revived = new Set(d.revived ?? []);
  }

  reset(): void { this.deserialize(null); }

  private site(index: number): { x: number; y: number; z: number } {
    const world = this.ctx.services.get(Tokens.World);
    const spawn = world.spawnPoint;
    const angle = (world.seed % 628) / 100 + index * 2.1;
    let distance = 35 + index * 30;
    let x = spawn.x + Math.cos(angle) * distance;
    let z = spawn.z + Math.sin(angle) * distance;
    // Walk back toward the spawn until the statue stands on dry land.
    while (world.isWater(x, z) && distance > 4) {
      distance -= 4;
      x = spawn.x + Math.cos(angle) * distance;
      z = spawn.z + Math.sin(angle) * distance;
    }
    return { x, y: world.getHeightAt(x, z), z };
  }

  update(): void {
    const { services, events, render } = this.ctx;
    const world = services.get(Tokens.World);
    if (services.get(Tokens.Game).phase !== 'playing' || !world.isReady) return;
    const moved = this.seed !== world.seed;
    this.seed = world.seed;
    const p = services.get(Tokens.Player).position;
    PEOPLE.forEach((person, i) => {
      let statue = this.statues.get(person.id);
      if (!statue || moved) {
        if (!statue) {
          statue = new THREE.Mesh(this.geometry, this.material);
          this.statues.set(person.id, statue);
          render.scene.add(statue);
        }
        const s = this.site(i);
        statue.position.set(s.x, s.y + 0.9, s.z);
      }
      statue.visible = !this.revived.has(person.id);
      if (!this.found.has(person.id) && Math.hypot(p.x - statue.position.x, p.z - statue.position.z) < 8) {
        this.found.add(person.id);
        events.emit('ui:toast', { message: `Petrified person found: ${person.name}. Open Revival to see what is needed.`, kind: 'success' });
      }
    });
  }

  /** Current facts for the Revival panel. Unfound people only reveal a direction and distance. */
  entries(): Array<{ id: string; title: string; detail: string; needs: string; ready: boolean; done: boolean }> {
    const api = this.ctx.services.get(GameplayApiToken);
    const p = this.ctx.services.get(Tokens.Player).position;
    return PEOPLE.map((person, i) => {
      const s = this.site(i);
      const dx = s.x - p.x, dz = s.z - p.z;
      const way = `${Math.round(Math.hypot(dx, dz))} m ${dz < 0 ? 'north' : 'south'}-${dx < 0 ? 'west' : 'east'}`;
      const found = this.found.has(person.id), done = this.revived.has(person.id);
      const researched = api.science.isResearched(person.tech);
      const items = Object.entries(person.cost);
      const needs = [`Research ${person.tech.replace(/_/g, ' ')}: ${researched ? 'done' : 'not yet'}`,
        ...items.map(([item, n]) => `${item.replace(/_/g, ' ')} ${api.inventory.count(item)}/${n}`)].join(', ');
      return {
        id: person.id, done,
        title: found ? person.name : 'Undiscovered figure',
        detail: done ? `${person.about} Restored and living in your settlement.` : found ? `${person.about} ${way}.` : `Search ${way}.`,
        needs: found && !done ? needs : '',
        ready: found && !done && researched && items.every(([item, n]) => api.inventory.count(item) >= n),
      };
    });
  }

  revive(id: string): boolean {
    const i = PEOPLE.findIndex((x) => x.id === id);
    const person = PEOPLE[i];
    if (!person || !this.entries()[i]?.ready) return false;
    const api = this.ctx.services.get(GameplayApiToken);
    if (!api.inventory.removeAll(Object.entries(person.cost).map(([itemId, count]) => ({ itemId, count })))) return false;
    this.revived.add(id);
    this.ctx.services.tryGet(AudioToken)?.tone([262, 392, 523, 784], 0.25);
    this.ctx.services.get(CivilizationWorldToken).civ.villagers.spawnVillager({ name: person.name, position: this.site(i) });
    this.ctx.events.emit('ui:toast', { message: `The stone cracks. ${person.name} is alive and has joined you.`, kind: 'success' });
    return true;
  }
}
