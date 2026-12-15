import { Rng, hash2 } from '@/core/Rng';
import type { SafeZone } from './zone';

export interface Contender {
  readonly id: number;
  readonly name: string;
  x: number;
  y: number;
  z: number;
  hp: number;
  /** 'inbound' contenders are still in the aircraft / parachuting and are neither visible nor targetable. */
  state: 'inbound' | 'alive' | 'dead';
  heading: number;
  landAt: number;
  wait: number;
  target: { x: number; z: number } | null;
  atk: number;
  duel: number;
}

export interface ContenderWorld {
  heightAt(x: number, z: number): number;
}

const NAMES = ['Rook', 'Vesper', 'Kestrel', 'Ash', 'Marlow', 'Juno', 'Sable', 'Thorn', 'Wick', 'Ember', 'Quill', 'Drift', 'Flint', 'Nova', 'Bram', 'Lark'];

/**
 * Lightweight computer-controlled rivals that parachute onto settlements, scavenge, run from the storm,
 * fight each other and melee the player when close. They only use world queries and the safe zone.
 */
export class ContenderSim {
  readonly list: Contender[] = [];
  private readonly rng: Rng;
  private clock = 0;

  constructor(seed: number, count: number, spots: ReadonlyArray<{ x: number; z: number }>, private readonly world: ContenderWorld, private readonly zone: SafeZone) {
    this.rng = new Rng(hash2(seed ^ 0xc0de, count, spots.length));
    for (let i = 0; i < count; i++) {
      const s = spots.length ? (spots[this.rng.int(0, spots.length)] as { x: number; z: number }) : { x: 0, z: 0 };
      const x = s.x + (this.rng.next() - 0.5) * 30;
      const z = s.z + (this.rng.next() - 0.5) * 30;
      this.list.push({
        id: i, name: NAMES[i % NAMES.length] as string, x, z, y: world.heightAt(x, z), hp: 100, state: 'inbound',
        heading: this.rng.next() * Math.PI * 2, landAt: 18 + this.rng.next() * 40, wait: 6 + this.rng.next() * 14,
        target: null, atk: 0, duel: 0,
      });
    }
  }

  get aliveCount(): number {
    return this.list.filter((c) => c.state !== 'dead').length;
  }

  /** Deals damage to the nearest contender in front of the player. Returns the contender hit, if any. */
  strike(px: number, pz: number, facingYaw: number, range: number, damage: number): Contender | null {
    const fx = -Math.sin(facingYaw);
    const fz = -Math.cos(facingYaw);
    let best: Contender | null = null;
    let bd = range;
    for (const c of this.list) {
      if (c.state !== 'alive') continue;
      const dx = c.x - px;
      const dz = c.z - pz;
      const d = Math.hypot(dx, dz);
      if (d > bd || (d > 0.8 && (dx * fx + dz * fz) / d < 0.2)) continue;
      best = c;
      bd = d;
    }
    if (best) {
      best.hp -= damage;
      best.target = { x: px, z: pz };
      if (best.hp <= 0) best.state = 'dead';
    }
    return best;
  }

  update(dt: number, player: { x: number; z: number } | null, onPlayerHit: (damage: number) => void, onEliminated: (c: Contender, byPlayer: boolean) => void): void {
    this.clock += dt;
    const dps = this.zone.dps;
    for (const c of this.list) {
      if (c.state === 'dead') continue;
      if (c.state === 'inbound') {
        if (this.clock >= c.landAt) {
          c.state = 'alive';
          c.y = this.world.heightAt(c.x, c.z);
        }
        continue;
      }
      c.atk -= dt;
      c.duel -= dt;
      if (this.zone.outsideBy(c.x, c.z) > 0) {
        c.hp -= dps * dt * 0.6;
        c.target = { x: this.zone.current.x, z: this.zone.current.z };
        c.wait = 0;
      }
      if (c.hp <= 0) {
        c.state = 'dead';
        onEliminated(c, false);
        continue;
      }
      // Rival fights.
      for (const o of this.list) {
        if (o.id <= c.id || o.state !== 'alive') continue;
        if (Math.hypot(o.x - c.x, o.z - c.z) < 6 && c.duel <= 0) {
          c.duel = 1.4;
          if (this.rng.chance(0.5)) o.hp -= 8 + this.rng.next() * 12;
          else c.hp -= 8 + this.rng.next() * 12;
          if (o.hp <= 0) {
            o.state = 'dead';
            onEliminated(o, false);
          }
          if (c.hp <= 0) {
            c.state = 'dead';
            onEliminated(c, false);
          }
        }
      }
      if (c.state !== 'alive') continue;
      // Player pressure.
      if (player) {
        const d = Math.hypot(player.x - c.x, player.z - c.z);
        if (d < 26 && d > 1.8 && c.hp > 35) c.target = { x: player.x, z: player.z };
        if (d <= 2.2 && c.atk <= 0) {
          c.atk = 1.15;
          onPlayerHit(5 + this.rng.next() * 4);
        }
      }
      if (c.wait > 0) {
        c.wait -= dt;
        continue;
      }
      if (!c.target || Math.hypot(c.target.x - c.x, c.target.z - c.z) < 3) {
        const z = this.zone.current;
        const a = this.rng.next() * Math.PI * 2;
        const r = Math.sqrt(this.rng.next()) * z.r * 0.8;
        c.target = { x: z.x + Math.cos(a) * r, z: z.z + Math.sin(a) * r };
        c.wait = 2 + this.rng.next() * 8;
      }
      const want = Math.atan2(c.target.z - c.z, c.target.x - c.x);
      c.heading = want;
      const speed = 4.1;
      for (const turn of [0, 0.9, -0.9, 1.8, -1.8]) {
        const nx = c.x + Math.cos(want + turn) * speed * dt;
        const nz = c.z + Math.sin(want + turn) * speed * dt;
        const h = this.world.heightAt(nx, nz);
        if (h > c.y + 0.5 || h < -0.7) continue;
        c.x = nx;
        c.z = nz;
        c.y = h;
        c.heading = want + turn;
        break;
      }
    }
  }
}
