import type { Trait } from './types';
import type { Rng } from './rng';

export const PLAYER_ID = 'player';
export type InteractionKind = 'talk' | 'gift' | 'cooperate' | 'argue' | 'heal' | 'quest';
export type BondLabel = 'rival' | 'stranger' | 'acquaintance' | 'friend' | 'close';

export interface Bond { affinity: number; trust: number }
export interface BondSave { a: string; b: string; affinity: number; trust: number }

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
const key = (a: string, b: string) => (a < b ? `${a}|${b}` : `${b}|${a}`);

const TRAIT_AFFINITY: Partial<Record<Trait, Partial<Record<Trait, number>>>> = {
  sociable: { sociable: 1, gruff: -1, curious: 1 },
  gruff: { gruff: 0, hardy: 1, sociable: -1 },
  diligent: { diligent: 1, curious: 0 },
  curious: { curious: 1, diligent: 1 },
};

/** Positive = likely to get along, negative = likely to clash. */
export function compatibility(a: readonly Trait[], b: readonly Trait[]): number {
  let score = 0;
  for (const x of a) for (const y of b) score += TRAIT_AFFINITY[x]?.[y] ?? TRAIT_AFFINITY[y]?.[x] ?? 0;
  return score;
}

export class RelationshipBook {
  private bonds = new Map<string, Bond>();

  get(a: string, b: string): Bond { return { ...(this.bonds.get(key(a, b)) ?? { affinity: 0, trust: 0 }) }; }

  label(a: string, b: string): BondLabel {
    const { affinity } = this.get(a, b);
    if (affinity <= -30) return 'rival';
    if (affinity >= 60) return 'close';
    if (affinity >= 25) return 'friend';
    if (affinity >= 5) return 'acquaintance';
    return 'stranger';
  }

  /** Applies an interaction and returns the resulting bond. */
  interact(a: string, b: string, kind: InteractionKind, rng: Rng, traitsA: readonly Trait[] = [], traitsB: readonly Trait[] = []): Bond {
    const k = key(a, b);
    const bond = this.bonds.get(k) ?? { affinity: 0, trust: 0 };
    let dA = 0, dT = 0;
    switch (kind) {
      case 'talk': {
        const compat = compatibility(traitsA, traitsB);
        if (compat < 0 && rng.next() < 0.3) { dA = -3; dT = -1; }
        else { dA = 2 + Math.max(0, compat) + rng.next() * 2; dT = 1; }
        break;
      }
      case 'gift': dA = 6; dT = 3; break;
      case 'cooperate': dA = 1.5; dT = 2; break;
      case 'heal': dA = 5; dT = 5; break;
      case 'quest': dA = 4; dT = 6; break;
      case 'argue': dA = -6; dT = -4; break;
    }
    bond.affinity = clamp(bond.affinity + dA, -100, 100);
    bond.trust = clamp(bond.trust + dT, 0, 100);
    this.bonds.set(k, bond);
    return { ...bond };
  }

  /** Direct, clamped adjustment (used by diplomacy/trade, which compute their own deltas). */
  adjust(a: string, b: string, dAffinity: number, dTrust: number): Bond {
    const k = key(a, b);
    const bond = this.bonds.get(k) ?? { affinity: 0, trust: 0 };
    bond.affinity = clamp(bond.affinity + dAffinity, -100, 100);
    bond.trust = clamp(bond.trust + dTrust, 0, 100);
    this.bonds.set(k, bond);
    return { ...bond };
  }

  /** Mean trust of the given villagers toward the player (0 if none). */
  communityTrust(villagerIds: readonly string[]): number {
    if (villagerIds.length === 0) return 0;
    let sum = 0;
    for (const id of villagerIds) sum += this.get(PLAYER_ID, id).trust;
    return sum / villagerIds.length;
  }

  friendsOf(id: string, minAffinity = 25): string[] {
    const out: string[] = [];
    for (const [k, b] of this.bonds) {
      if (b.affinity < minAffinity) continue;
      const [x, y] = k.split('|') as [string, string];
      if (x === id) out.push(y); else if (y === id) out.push(x);
    }
    return out.sort();
  }

  forget(id: string): void {
    for (const k of [...this.bonds.keys()]) { const [x, y] = k.split('|'); if (x === id || y === id) this.bonds.delete(k); }
  }

  serialize(): BondSave[] {
    return [...this.bonds.entries()].sort(([p], [q]) => (p < q ? -1 : 1)).map(([k, b]) => {
      const [a, c] = k.split('|') as [string, string];
      return { a, b: c, affinity: b.affinity, trust: b.trust };
    });
  }
  deserialize(list: readonly BondSave[]): void {
    this.bonds.clear();
    for (const s of list) this.bonds.set(key(s.a, s.b), { affinity: s.affinity, trust: s.trust });
  }
}
