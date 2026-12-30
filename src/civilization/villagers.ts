import type { CivContext, CivDeps } from './context';
import { autoAssign } from './jobboard';
import { SKILL_IDS } from './skills';
import { JOB_HANDLERS, deliverActivity } from './jobs';
import { CRITICAL_THRESHOLD, adjustNeed, newNeeds, tickNeeds } from './needs';
import type { SaveContributor } from './ports';
import { PLAYER_ID, RelationshipBook, type BondSave } from './relationships';
import { Rng } from './rng';
import { newSkills } from './skills';
import type { Activity, JobId, SpawnOptions, Trait, Vec3, Villager } from './types';

export const SAVE_KEY = 'civilization.villagers';
export const SAVE_VERSION = 3;
const WALK_SPEED = 2.2;
const REACH = 1.5;
const BLOCKED_ABANDON_SECONDS = 3;
const AUTO_ASSIGN_INTERVAL = 10;
const SOCIAL_RANGE = 40;
const SOCIAL_COOLDOWN = 30;
const NAMES = ['Tolu', 'Veska', 'Orrin', 'Lysa', 'Bram', 'Neris', 'Kesh', 'Ilyra', 'Joren', 'Maelis', 'Odan', 'Perrin', 'Quill', 'Rhosa', 'Suvi', 'Thane'];
const TRAITS: readonly Trait[] = ['diligent', 'sociable', 'hardy', 'curious', 'gruff'];

export interface VillagerSave {
  version: number;
  nextId: number;
  rngState: number;
  assignTimer: number;
  villagers: Villager[];
  bonds: BondSave[];
}

export class VillagerManager implements SaveContributor<VillagerSave> {
  readonly key = SAVE_KEY;
  readonly version = SAVE_VERSION;
  readonly relationships = new RelationshipBook();
  private readonly ctx: CivContext;
  private nextId = 1;
  private assignTimer = 0;

  constructor(deps: CivDeps, seed = 1) {
    this.ctx = { ...deps, rng: new Rng(seed), relationships: this.relationships, villagers: new Map(), workSpeed: 1, needDecay: {} };
  }

  /** Reinitializes future villager/relationship randomness for a newly created world. */
  reseed(seed: number): void {
    this.ctx.rng.state = seed >>> 0;
  }

  // ---- Phase 8 integration ------------------------------------------
  /** Attaches the wildlife system so hunter/herder jobs can act on the ecosystem. */
  attachWildlife(hooks: CivContext['wildlife']): void { this.ctx.wildlife = hooks; }
  /** Attaches settlement workshop production to the craftsman job. */
  attachWorkshop(hooks: CivContext['workshop']): void { this.ctx.workshop = hooks; }

  /** World-event environment: work slowdown divisor and need-decay multipliers. */
  setEnvironment(env: { workSpeed?: number; needDecay?: CivContext['needDecay'] }): void {
    if (env.workSpeed !== undefined) this.ctx.workSpeed = Math.max(0.2, env.workSpeed);
    if (env.needDecay) this.ctx.needDecay = { ...env.needDecay };
  }
  get environment(): { workSpeed: number; needDecay: CivContext['needDecay'] } { return { workSpeed: this.ctx.workSpeed, needDecay: { ...this.ctx.needDecay } }; }

  /**
   * Community-wide effect (festival, disaster). `social`/`health` are need deltas for everyone;
   * `bonds` makes N random pairs interact (cooperate on shared hardship, argue when scarce).
   */
  communityEvent(opts: { social?: number; health?: number; rest?: number; bonds?: { kind: 'cooperate' | 'argue' | 'talk'; pairs: number } }): void {
    const list = this.list().sort((a, b) => (a.id < b.id ? -1 : 1));
    for (const v of list) {
      if (opts.social) adjustNeed(v, 'social', opts.social);
      if (opts.health) adjustNeed(v, 'health', opts.health);
      if (opts.rest) adjustNeed(v, 'rest', opts.rest);
    }
    if (!opts.bonds || list.length < 2) return;
    for (let i = 0; i < opts.bonds.pairs; i++) {
      const a = this.ctx.rng.pick(list), b = this.ctx.rng.pick(list);
      if (a.id === b.id) continue;
      const bond = this.relationships.interact(a.id, b.id, opts.bonds.kind, this.ctx.rng, a.traits, b.traits);
      this.ctx.events.emit('relationship:changed', { a: a.id, b: b.id, affinity: bond.affinity, trust: bond.trust });
    }
  }

  /** The player gives a villager an item from the settlement stockpile. */
  giftVillager(id: string, item: string, qty = 1): boolean {
    const v = this.get(id);
    if (!v || qty <= 0 || !this.ctx.stockpile.remove(item, qty)) return false;
    const bond = this.relationships.interact(PLAYER_ID, id, 'gift', this.ctx.rng, [], v.traits);
    if (item === 'food' || item === 'meat') adjustNeed(v, 'hunger', 15 * qty);
    this.ctx.events.emit('villager:gifted', { id, item, qty });
    this.ctx.events.emit('relationship:changed', { a: PLAYER_ID, b: id, affinity: bond.affinity, trust: bond.trust });
    return true;
  }

  /** Attaches the trade system so the merchant job can prepare caravans. */
  attachTrade(hooks: CivContext['trade']): void { this.ctx.trade = hooks; }
  /** Shared RNG-free read access for sibling systems. */
  get dependencies(): Readonly<CivDeps> { return this.ctx; }

  // ---- queries -------------------------------------------------------
  get(id: string): Villager | undefined { return this.ctx.villagers.get(id); }
  list(): Villager[] { return [...this.ctx.villagers.values()]; }
  get population(): number { return this.ctx.villagers.size; }
  communityTrust(): number { return this.relationships.communityTrust([...this.ctx.villagers.keys()]); }

  // ---- mutation ------------------------------------------------------
  spawnVillager(opts: SpawnOptions): Villager {
    const { rng } = this.ctx;
    const id = `villager_${this.nextId++}`;
    const skills = newSkills();
    for (const k of Object.keys(skills) as Array<keyof typeof skills>) skills[k] = Math.floor(rng.range(0, 40));
    const traits = opts.traits ?? [rng.pick(TRAITS)];
    const v: Villager = {
      id, name: opts.name ?? `${rng.pick(NAMES)}-${this.nextId - 1}`,
      position: { ...opts.position }, needs: newNeeds(), skills, traits,
      job: opts.job ?? 'unemployed', jobLocked: opts.job !== undefined,
      activity: null, carry: null, socialCooldown: 0, blockedTime: 0,
      ...(opts.community ? { community: opts.community } : {}),
      ...(opts.storyId ? { storyId: opts.storyId } : {}),
    };
    this.ctx.villagers.set(id, v);
    this.ctx.events.emit('villager:spawned', { id });
    return v;
  }

  removeVillager(id: string): boolean {
    this.ctx.workshop?.releaseWorker(id);
    this.relationships.forget(id);
    return this.ctx.villagers.delete(id);
  }

  /** Player-directed assignment; locks the villager against automatic changes. */
  assignJob(id: string, job: JobId): boolean {
    const v = this.get(id);
    if (!v) return false;
    this.setJob(v, job);
    v.jobLocked = job !== 'unemployed';
    return true;
  }

  /** Hands the villager back to automatic assignment. */
  releaseJob(id: string): boolean {
    const v = this.get(id);
    if (!v) return false;
    v.jobLocked = false;
    return true;
  }

  private setJob(v: Villager, job: JobId): void {
    if (v.job === job) return;
    if (v.job === 'craftsman') this.ctx.workshop?.releaseWorker(v.id);
    const from = v.job;
    v.job = job;
    if (v.activity?.type === 'work') v.activity = null;
    this.ctx.events.emit('villager:jobChanged', { id: v.id, from, to: job });
  }

  // ---- simulation ----------------------------------------------------
  update(dt: number): void {
    if (dt <= 0) return;
    this.assignTimer += dt;
    if (this.assignTimer >= AUTO_ASSIGN_INTERVAL) {
      this.assignTimer = 0;
      for (const [id, from, to] of autoAssign(this.ctx)) {
        const v = this.get(id);
        if (v?.activity?.type === 'work') v.activity = null;
        this.ctx.events.emit('villager:jobChanged', { id, from, to });
      }
    }
    for (const v of this.list()) this.updateVillager(v, dt);
  }

  /**
   * Optional narrative override (companions following the player, daily schedules). Returns a place to be, or null for
   * normal behaviour. Survival always wins: a starving or exhausted villager ignores it and looks after themselves.
   */
  setDirective(fn: ((v: Villager) => { target: Vec3; reach: number; ignoreSleep?: boolean } | null) | undefined): void { this.directive = fn; }
  private directive: ((v: Villager) => { target: Vec3; reach: number; ignoreSleep?: boolean } | null) | undefined;

  private updateVillager(v: Villager, dt: number): void {
    const sleeping = v.activity?.type === 'sleep' && v.activity.elapsed > 0;
    for (const need of tickNeeds(v, dt, sleeping, this.ctx.needDecay)) this.ctx.events.emit('villager:needCritical', { id: v.id, need });
    v.socialCooldown = Math.max(0, v.socialCooldown - dt);

    const dir = this.directive?.(v);
    if (dir && v.needs.hunger > CRITICAL_THRESHOLD && v.needs.rest > CRITICAL_THRESHOLD && (!sleeping || dir.ignoreSleep)) {
      if (v.activity?.data?.directive !== 1) v.activity = null;
      const near = Math.hypot(dir.target.x - v.position.x, dir.target.z - v.position.z) <= dir.reach;
      if (!near) this.moveToward(v, dir.target, dt);
      v.activity = { type: 'idle', target: { ...dir.target }, duration: 1, elapsed: 0, data: { directive: 1 } };
      return;
    }
    if (v.activity?.data?.directive === 1) v.activity = null;

    if (v.activity && this.shouldInterrupt(v, v.activity)) v.activity = null;
    if (!v.activity) v.activity = this.chooseActivity(v);
    if (v.activity) this.stepActivity(v, v.activity, dt);
  }

  /** Villagers eat settlement food first, then hunted meat. */
  private edible(): 'food' | 'meat' | null {
    if (this.ctx.stockpile.count('food') > 0) return 'food';
    return this.ctx.stockpile.count('meat') > 0 ? 'meat' : null;
  }

  private shouldInterrupt(v: Villager, a: Activity): boolean {
    if (a.type !== 'work' && a.type !== 'idle') return false;
    const starving = v.needs.hunger <= CRITICAL_THRESHOLD && this.edible() !== null;
    return starving || v.needs.rest <= CRITICAL_THRESHOLD - 2;
  }

  private chooseActivity(v: Villager): Activity {
    const { ctx } = this;
    const hour = ctx.clock.hourOfDay();
    const night = hour >= 21 || hour < 5;
    const storage = ctx.settlement.storageLocation();

    const scored: Array<[number, Activity]> = [];
    if (v.needs.hunger < 45 && this.edible() !== null) {
      scored.push([1 + ((45 - v.needs.hunger) / 45) * 2, { type: 'eat', target: storage, duration: 2, elapsed: 0 }]);
    }
    const tired = v.needs.rest < 30 ? ((30 - v.needs.rest) / 30) * 3 : 0;
    const sleepScore = (night && v.needs.rest < 70 ? 1.5 : 0) + tired;
    if (sleepScore > 0) {
      const bed = ctx.settlement.bedLocation(v.id) ?? storage;
      scored.push([sleepScore, { type: 'sleep', target: bed, duration: 1e9, elapsed: 0 }]);
    }
    if (v.needs.social < 40 && v.socialCooldown <= 0) {
      const partner = this.nearestOther(v, SOCIAL_RANGE);
      if (partner) {
        scored.push([((40 - v.needs.social) / 40) * 1.5 + 0.2, {
          type: 'socialize', target: { ...partner.position }, duration: 5, elapsed: 0, data: { partner: partner.id },
        }]);
      }
    }
    if (!night && v.job !== 'unemployed') {
      const planned = v.carry && !['gatherer', 'farmer'].includes(v.job)
        ? deliverActivity(ctx) : JOB_HANDLERS[v.job].plan(ctx, v);
      if (planned) scored.push([1, planned]);
    } else if (v.carry) {
      scored.push([0.9, deliverActivity(ctx)]);
    }
    scored.sort((x, y) => y[0] - x[0]);
    if (scored[0]) return scored[0][1];

    const home = ctx.settlement.gatheringPlace();
    const target = { x: home.x + ctx.rng.range(-3, 3), y: home.y, z: home.z + ctx.rng.range(-3, 3) };
    return { type: 'idle', target, duration: 3, elapsed: 0 };
  }

  private nearestOther(v: Villager, range: number): Villager | null {
    let best: Villager | null = null, bd = range * range;
    for (const o of this.ctx.villagers.values()) {
      if (o.id === v.id) continue;
      const d = (o.position.x - v.position.x) ** 2 + (o.position.z - v.position.z) ** 2;
      if (d < bd) { bd = d; best = o; }
    }
    return best;
  }

  private stepActivity(v: Villager, a: Activity, dt: number): void {
    if (a.type === 'socialize') {
      const partner = this.get(String(a.data?.partner ?? ''));
      if (!partner) { v.activity = null; return; }
      a.target = { ...partner.position };
    }
    if (a.target && !this.moveToward(v, a.target, dt)) {
      if (v.blockedTime >= BLOCKED_ABANDON_SECONDS) { v.activity = null; v.blockedTime = 0; }
      return;
    }
    if (a.type === 'sleep') {
      a.elapsed += dt;
      const hour = this.ctx.clock.hourOfDay();
      const morning = hour >= 6 && hour < 21;
      if (v.needs.rest >= 95 || (morning && v.needs.rest >= 50)) v.activity = null;
      return;
    }
    a.elapsed += dt;
    if (a.elapsed >= a.duration) { this.complete(v, a); v.activity = null; }
  }

  private complete(v: Villager, a: Activity): void {
    const { ctx } = this;
    switch (a.type) {
      case 'work': {
        JOB_HANDLERS[v.job].complete(ctx, v, a);
        this.cooperate(v);
        break;
      }
      case 'eat':
        { const item = this.edible(); if (item && ctx.stockpile.remove(item, 1)) adjustNeed(v, 'hunger', item === 'meat' ? 55 : 45); }
        break;
      case 'deliver':
        if (v.carry) {
          ctx.stockpile.add(v.carry.item, v.carry.qty);
          ctx.events.emit('villager:delivered', { id: v.id, item: v.carry.item, qty: v.carry.qty });
          v.carry = null;
        }
        break;
      case 'socialize': {
        const partner = this.get(String(a.data?.partner ?? ''));
        if (partner) {
          adjustNeed(v, 'social', 25);
          adjustNeed(partner, 'social', 25);
          const bond = ctx.relationships.interact(v.id, partner.id, 'talk', ctx.rng, v.traits, partner.traits);
          ctx.events.emit('relationship:changed', { a: v.id, b: partner.id, affinity: bond.affinity, trust: bond.trust });
        }
        v.socialCooldown = SOCIAL_COOLDOWN;
        break;
      }
      default: break;
    }
  }

  /** Coworkers nearby occasionally build rapport. */
  private cooperate(v: Villager): void {
    for (const o of this.ctx.villagers.values()) {
      if (o.id === v.id || o.job !== v.job || o.activity?.type !== 'work') continue;
      const d2 = (o.position.x - v.position.x) ** 2 + (o.position.z - v.position.z) ** 2;
      if (d2 <= 36 && this.ctx.rng.next() < 0.25) {
        const bond = this.ctx.relationships.interact(v.id, o.id, 'cooperate', this.ctx.rng, v.traits, o.traits);
        this.ctx.events.emit('relationship:changed', { a: v.id, b: o.id, affinity: bond.affinity, trust: bond.trust });
      }
    }
  }

  /** Moves toward target. Returns true when within reach. */
  private moveToward(v: Villager, target: Vec3, dt: number): boolean {
    const { world } = this.ctx;
    const dx = target.x - v.position.x, dz = target.z - v.position.z;
    const dist = Math.hypot(dx, dz);
    if (dist <= REACH) { v.blockedTime = 0; return true; }
    const speed = WALK_SPEED * (v.traits.includes('hardy') ? 1.1 : 1) * (v.needs.rest < 20 ? 0.7 : 1);
    const step = Math.min(speed * dt, dist - REACH * 0.5);
    const ux = dx / dist, uz = dz / dist;
    for (const [mx, mz] of [[ux, uz], [-uz, ux], [uz, -ux]] as const) {
      const nx = v.position.x + mx * step, nz = v.position.z + mz * step;
      const next = { x: nx, y: world.groundHeightAt(nx, nz), z: nz };
      if (world.isWalkable(next)) { v.position = next; v.blockedTime = 0; return Math.hypot(target.x - nx, target.z - nz) <= REACH; }
    }
    v.blockedTime += dt;
    return false;
  }

  // ---- persistence ---------------------------------------------------
  serialize(): VillagerSave {
    return {
      version: SAVE_VERSION, nextId: this.nextId, rngState: this.ctx.rng.state, assignTimer: this.assignTimer,
      villagers: JSON.parse(JSON.stringify(this.list())) as Villager[],
      bonds: this.relationships.serialize(),
    };
  }

  deserialize(data: VillagerSave): void {
    if (data.version !== SAVE_VERSION && data.version !== 1 && data.version !== 2) throw new Error(`Unsupported civilization save version ${data.version}`);
    this.ctx.villagers.clear();
    for (const raw of data.villagers) {
      const v = JSON.parse(JSON.stringify(raw)) as Villager;
      for (const k of SKILL_IDS) v.skills[k] ??= 0; // migrations: 'trading' (v2, Phase 8), 'hunting'/'husbandry' (v3, Phase 9)
      this.ctx.villagers.set(v.id, v);
    }
    this.nextId = data.nextId;
    this.ctx.rng.state = data.rngState;
    this.assignTimer = data.assignTimer;
    this.relationships.deserialize(data.bonds);
  }
}

export { PLAYER_ID };
