export type SiegePhase = 'idle' | 'assault' | 'intermission' | 'defended' | 'breached';
export type SiegeEnemyKind = 'scout' | 'raider' | 'breaker';
export interface SiegeEnemy {
  id: string; kind: SiegeEnemyKind; x: number; z: number; health: number; maxHealth: number;
  speed: number; attackCooldown: number; targetId: string | null;
}
export interface SiegeTarget { id: string; x: number; z: number; radius: number; complete: boolean }
export interface SiegeSnapshot {
  version: 1; phase: SiegePhase; day: number; strength: number; wave: number; wavesTotal: number; elapsed: number;
  center: { x: number; z: number }; integrity: number; enemies: SiegeEnemy[]; defeated: number; nextEnemyId: number; intermissionRemaining: number;
}
export interface SiegeActionResult { ok: boolean; reason?: string }
export interface SiegeDamageEvent { structureId: string | null; amount: number; baseIntegrity: number }

const clamp = (v: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, v));
const copyEnemy = (e: SiegeEnemy): SiegeEnemy => ({ ...e });

/** Deterministic, non-graphic settlement siege simulation. */
export class Phase7SiegeSystem {
  private state: SiegeSnapshot = {
    version: 1, phase: 'idle', day: 0, strength: 1, wave: 0, wavesTotal: 3, elapsed: 0,
    center: { x: 0, z: 0 }, integrity: 100, enemies: [], defeated: 0, nextEnemyId: 1, intermissionRemaining: 0,
  };
  private intermission = 0;
  readonly saveId = 'phase7-siege';
  readonly saveVersion = 1;

  getSnapshot(): SiegeSnapshot { return { ...this.state, center: { ...this.state.center }, enemies: this.state.enemies.map(copyEnemy) }; }
  getEnemies(): SiegeEnemy[] { return this.state.enemies.map(copyEnemy); }

  begin(day: number, center: { x: number; z: number }, strength = 1): SiegeActionResult {
    if (this.state.phase === 'assault' || this.state.phase === 'intermission') return { ok: false, reason: 'A siege is already underway.' };
    if (!Number.isFinite(day) || day < 1 || !Number.isFinite(center.x) || !Number.isFinite(center.z)) return { ok: false, reason: 'Invalid settlement location or world day.' };
    const safeStrength = clamp(Number.isFinite(strength) ? strength : 1, 0.7, 2);
    this.state = {
      version: 1, phase: 'assault', day: Math.floor(day), strength: safeStrength, wave: 1, wavesTotal: 3, elapsed: 0,
      center: { x: center.x, z: center.z }, integrity: 100, enemies: [], defeated: 0, nextEnemyId: 1, intermissionRemaining: 0,
    };
    this.intermission = 0;
    this.spawnWave(this.state.strength);
    return { ok: true };
  }

  private spawnWave(strength: number): void {
    const wave = this.state.wave;
    const count = 2 + wave + Math.floor((strength - 1) * 2);
    const r = 54 + wave * 3;
    const enemies: SiegeEnemy[] = [];
    for (let i = 0; i < count; i++) {
      const angle = ((i * 2.399963229728653) + wave * 0.71) % (Math.PI * 2);
      const kind: SiegeEnemyKind = wave >= 3 && i % 3 === 0 ? 'breaker' : i % 2 === 0 ? 'raider' : 'scout';
      const hp = kind === 'breaker' ? 100 + wave * 12 : kind === 'raider' ? 66 + wave * 8 : 44 + wave * 6;
      enemies.push({
        id: `siege-${this.state.day}-${wave}-${this.state.nextEnemyId++}`, kind,
        x: this.state.center.x + Math.cos(angle) * r, z: this.state.center.z + Math.sin(angle) * r,
        health: hp, maxHealth: hp, speed: kind === 'breaker' ? 2.2 : kind === 'raider' ? 3.1 : 4.2,
        attackCooldown: 0.6 + (i % 3) * 0.35, targetId: null,
      });
    }
    this.state.enemies = enemies;
    this.state.phase = 'assault';
    this.state.elapsed = 0;
    this.state.intermissionRemaining = 0;
  }

  advance(dt: number, targets: readonly SiegeTarget[], damageStructure: (id: string, amount: number) => void): SiegeDamageEvent[] {
    const delta = clamp(Number.isFinite(dt) ? dt : 0, 0, 0.1);
    if (this.state.phase === 'intermission') {
      this.intermission = Math.max(0, this.intermission - delta);
      this.state.intermissionRemaining = this.intermission;
      if (this.intermission <= 0.001) {
        if (this.state.wave >= this.state.wavesTotal) this.state.phase = 'defended';
        else { this.state.wave++; this.spawnWave(this.state.strength); }
      }
      return [];
    }
    if (this.state.phase !== 'assault') return [];
    this.state.elapsed += delta;
    const events: SiegeDamageEvent[] = [];
    const viableTargets = targets.filter((t) => t.complete);

    for (const enemy of this.state.enemies) {
      enemy.attackCooldown = Math.max(0, enemy.attackCooldown - delta);
      let target: SiegeTarget | undefined;
      if (enemy.targetId) target = viableTargets.find((candidate) => candidate.id === enemy.targetId);
      if (!target || !target.complete) {
        target = viableTargets.reduce<SiegeTarget | undefined>((best, candidate) => {
          const d = Math.hypot(candidate.x - enemy.x, candidate.z - enemy.z);
          const bestD = best ? Math.hypot(best.x - enemy.x, best.z - enemy.z) : Infinity;
          return d < bestD ? candidate : best;
        }, undefined);
        enemy.targetId = target?.id ?? null;
      }
      const tx = target?.x ?? this.state.center.x;
      const tz = target?.z ?? this.state.center.z;
      const dx = tx - enemy.x; const dz = tz - enemy.z;
      const distance = Math.hypot(dx, dz);
      const reach = target ? Math.max(2.4, target.radius) : 5;
      if (distance > reach) {
        const travel = Math.min(distance - reach, enemy.speed * delta);
        enemy.x += dx / Math.max(0.001, distance) * travel;
        enemy.z += dz / Math.max(0.001, distance) * travel;
      } else if (enemy.attackCooldown <= 0) {
        const damage = enemy.kind === 'breaker' ? 22 : enemy.kind === 'raider' ? 13 : 8;
        if (target) damageStructure(target.id, damage);
        else this.state.integrity = Math.max(0, this.state.integrity - damage);
        events.push({ structureId: target?.id ?? null, amount: damage, baseIntegrity: this.state.integrity });
        enemy.attackCooldown = enemy.kind === 'breaker' ? 1.35 : 1.8;
      }
    }
    if (this.state.integrity <= 0) {
      this.state.phase = 'breached'; this.state.enemies = [];
    } else if (this.state.enemies.length === 0) {
      this.state.phase = 'intermission'; this.intermission = 6; this.state.intermissionRemaining = 6;
    }
    return events;
  }

  damageEnemy(id: string, amount: number): boolean {
    if (this.state.phase !== 'assault' || !Number.isFinite(amount) || amount <= 0) return false;
    const enemy = this.state.enemies.find((item) => item.id === id);
    if (!enemy) return false;
    enemy.health = Math.max(0, enemy.health - amount);
    if (enemy.health <= 0) {
      this.state.enemies = this.state.enemies.filter((item) => item.id !== id);
      this.state.defeated++;
    }
    return true;
  }

  serialize(): SiegeSnapshot { return this.getSnapshot(); }
  deserialize(raw: unknown, version = 1): void {
    if (!raw || typeof raw !== 'object' || version !== 1) throw new Error('Unsupported Phase 7 siege save.');
    const data = raw as Partial<SiegeSnapshot>;
    if (data.version !== 1 || !['idle', 'assault', 'intermission', 'defended', 'breached'].includes(data.phase ?? '') ||
      !Number.isFinite(data.day) || !Number.isFinite(data.wave) || !Number.isFinite(data.wavesTotal) || !Number.isFinite(data.integrity) ||
      !data.center || !Number.isFinite(data.center.x) || !Number.isFinite(data.center.z) || !Array.isArray(data.enemies)) {
      throw new Error('Malformed Phase 7 siege save.');
    }
    const enemies: SiegeEnemy[] = [];
    for (const rawEnemy of data.enemies.slice(0, 40)) {
      if (!rawEnemy || typeof rawEnemy !== 'object') continue;
      const e = rawEnemy as SiegeEnemy;
      if (typeof e.id !== 'string' || !['scout', 'raider', 'breaker'].includes(e.kind) ||
        ![e.x, e.z, e.health, e.maxHealth, e.speed, e.attackCooldown].every(Number.isFinite)) continue;
      const maxHealth = clamp(e.maxHealth, 1, 1000);
      enemies.push({ ...e, health: clamp(e.health, 0, maxHealth), maxHealth, speed: clamp(e.speed, 0.1, 12), attackCooldown: clamp(e.attackCooldown, 0, 10), targetId: typeof e.targetId === 'string' ? e.targetId.slice(0, 128) : null });
    }
    this.state = {
      version: 1, phase: data.phase as SiegePhase, day: Math.max(0, Math.floor(data.day!)), strength: clamp(Number.isFinite(data.strength) ? data.strength! : 1, 0.7, 2), wave: clamp(Math.floor(data.wave!), 0, 3),
      wavesTotal: 3, elapsed: clamp(Number.isFinite(data.elapsed) ? data.elapsed! : 0, 0, 1e7),
      center: { x: data.center.x!, z: data.center.z! }, integrity: clamp(data.integrity!, 0, 100), enemies,
      defeated: clamp(Number.isFinite(data.defeated) ? Math.floor(data.defeated!) : 0, 0, 1e6),
      nextEnemyId: clamp(Number.isFinite(data.nextEnemyId) ? Math.floor(data.nextEnemyId!) : 1, 1, 1e7),
      intermissionRemaining: data.phase === 'intermission' ? clamp(Number.isFinite(data.intermissionRemaining) ? data.intermissionRemaining! : 3, 0, 6) : 0,
    };
    this.intermission = this.state.intermissionRemaining;
  }
  reset(): void {
    this.state = { version: 1, phase: 'idle', day: 0, strength: 1, wave: 0, wavesTotal: 3, elapsed: 0, center: { x: 0, z: 0 }, integrity: 100, enemies: [], defeated: 0, nextEnemyId: 1, intermissionRemaining: 0 };
    this.intermission = 0;
  }
}
