import type { Logger } from './Logger';
import type { FrameInfo, GameContext, GameModule } from '@/shared/contracts/module';

const MAX_ERRORS_PER_MODULE = 20;

export class ModuleManager {
  private readonly registered: GameModule[] = [];
  private ordered: GameModule[] = [];
  private readonly errorCounts = new Map<string, number>();
  private initialized = false;

  constructor(private readonly log: Logger) {}

  add(module: GameModule): void {
    if (this.initialized) throw new Error(`Cannot add module "${module.id}" after initialization`);
    if (this.registered.some((m) => m.id === module.id)) {
      throw new Error(`Duplicate module id "${module.id}"`);
    }
    this.registered.push(module);
  }

  /** Dependency order (stable relative to registration order). Throws on missing deps or cycles. */
  resolveOrder(): GameModule[] {
    const byId = new Map(this.registered.map((m) => [m.id, m]));
    const result: GameModule[] = [];
    const state = new Map<string, 'visiting' | 'done'>();
    const visit = (m: GameModule, chain: string[]): void => {
      const s = state.get(m.id);
      if (s === 'done') return;
      if (s === 'visiting') throw new Error(`Circular module dependency: ${[...chain, m.id].join(' -> ')}`);
      state.set(m.id, 'visiting');
      for (const dep of m.dependsOn ?? []) {
        const d = byId.get(dep);
        if (!d) throw new Error(`Module "${m.id}" depends on missing module "${dep}"`);
        visit(d, [...chain, m.id]);
      }
      state.set(m.id, 'done');
      result.push(m);
    };
    for (const m of this.registered) visit(m, []);
    return result;
  }

  async initAll(ctx: GameContext): Promise<void> {
    this.ordered = this.resolveOrder();
    for (const m of this.ordered) {
      await m.init(ctx);
      this.log.debug(`module initialized: ${m.id}`);
    }
    this.initialized = true;
  }

  fixedUpdate(dt: number): void {
    for (const m of this.ordered) if (m.fixedUpdate) this.guard(m, () => m.fixedUpdate?.(dt));
  }

  update(frame: FrameInfo): void {
    for (const m of this.ordered) if (m.update) this.guard(m, () => m.update?.(frame));
  }

  lateUpdate(frame: FrameInfo): void {
    for (const m of this.ordered) if (m.lateUpdate) this.guard(m, () => m.lateUpdate?.(frame));
  }

  disposeAll(): void {
    for (const m of [...this.ordered].reverse()) {
      try {
        m.dispose?.();
      } catch (err) {
        this.log.error(`dispose failed for module ${m.id}`, err);
      }
    }
    this.ordered = [];
  }

  get order(): readonly string[] {
    return this.ordered.map((m) => m.id);
  }

  private guard(m: GameModule, fn: () => void): void {
    const count = this.errorCounts.get(m.id) ?? 0;
    if (count >= MAX_ERRORS_PER_MODULE) return; // module is quarantined, stop spamming
    try {
      fn();
    } catch (err) {
      this.errorCounts.set(m.id, count + 1);
      this.log.error(`module "${m.id}" threw in update (${count + 1}/${MAX_ERRORS_PER_MODULE})`, err);
    }
  }
}
