/**
 * TEST DOUBLES ONLY. These stand in for Claude 1's world/player/event/save systems so the gameplay
 * module can be tested in isolation. They are not part of the shipped game and prove nothing about
 * the real foundation's behaviour; see docs/GAMEPLAY_INTEGRATION.md for the adapter checklist.
 */
import type { GameplayEventMap } from '../../src/gameplay/contracts/events';
import type {
  EnvironmentPort, EventBusPort, GameplayPorts, PlayerPort, SaveContributor, SaveRegistryPort, WorldQueryPort,
} from '../../src/gameplay/contracts/ports';
import type { BiomeId, Vec3, WaterKind } from '../../src/gameplay/contracts/types';

export class TestBus implements EventBusPort {
  private handlers = new Map<string, Set<(p: never) => void>>();
  readonly log: { type: keyof GameplayEventMap; payload: unknown }[] = [];

  emit<K extends keyof GameplayEventMap>(type: K, payload: GameplayEventMap[K]): void {
    this.log.push({ type, payload });
    for (const h of [...(this.handlers.get(type) ?? [])]) (h as (p: GameplayEventMap[K]) => void)(payload);
  }
  on<K extends keyof GameplayEventMap>(type: K, handler: (p: GameplayEventMap[K]) => void): () => void {
    let set = this.handlers.get(type);
    if (!set) this.handlers.set(type, (set = new Set()));
    set.add(handler as (p: never) => void);
    return () => set.delete(handler as (p: never) => void);
  }
  events<K extends keyof GameplayEventMap>(type: K): GameplayEventMap[K][] {
    return this.log.filter((e) => e.type === type).map((e) => e.payload as GameplayEventMap[K]);
  }
  count(type: keyof GameplayEventMap): number {
    return this.log.filter((e) => e.type === type).length;
  }
}

export class TestWorld implements WorldQueryPort {
  biome: BiomeId | ((x: number, z: number) => BiomeId) = 'verdant_expanse';
  height: (x: number, z: number) => number = () => 0;
  buildable: (x: number, z: number) => boolean = () => true;
  water: (x: number, z: number) => WaterKind = () => 'none';
  getBiomeAt(x: number, z: number): BiomeId { return typeof this.biome === 'function' ? this.biome(x, z) : this.biome; }
  getHeightAt(x: number, z: number): number { return this.height(x, z); }
  isBuildable(x: number, z: number): boolean { return this.buildable(x, z); }
  getWaterKindAt(x: number, z: number): WaterKind { return this.water(x, z); }
}

export class TestEnvironment implements EnvironmentPort {
  temperatureC = 18;
  raining = false;
  getAmbientTemperatureC(): number { return this.temperatureC; }
  isRainingAt(): boolean { return this.raining; }
  getHourOfDay(): number { return 12; }
  getDayIndex(): number { return 0; }
}

export class TestPlayer implements PlayerPort {
  pos: Vec3 = { x: 0, y: 0, z: 0 };
  getPosition(): Vec3 { return this.pos; }
  moveTo(x: number, z: number): void { this.pos = { x, y: 0, z }; }
}

export class TestSaves implements SaveRegistryPort {
  readonly contributors = new Map<string, SaveContributor>();
  register(c: SaveContributor): void { this.contributors.set(c.id, c); }
  /** Round-trips through JSON like a real persistence layer (IndexedDB structured clone / JSON). */
  snapshot(): Record<string, { version: number; data: string }> {
    const out: Record<string, { version: number; data: string }> = {};
    for (const [id, c] of this.contributors) out[id] = { version: c.version, data: JSON.stringify(c.serialize()) };
    return out;
  }
  load(snap: Record<string, { version: number; data: string }>): void {
    for (const [id, c] of this.contributors) {
      const entry = snap[id];
      if (entry) c.deserialize(JSON.parse(entry.data), entry.version);
    }
  }
}

export function makePorts(): { ports: GameplayPorts; bus: TestBus; world: TestWorld; env: TestEnvironment; player: TestPlayer; saves: TestSaves } {
  const bus = new TestBus();
  const world = new TestWorld();
  const env = new TestEnvironment();
  const player = new TestPlayer();
  const saves = new TestSaves();
  return { ports: { events: bus, world, environment: env, player, saves }, bus, world, env, player, saves };
}
