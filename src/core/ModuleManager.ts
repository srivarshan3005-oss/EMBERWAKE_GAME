import type { Logger } from './Logger';
import type { FrameInfo, GameContext, GameModule } from '@/shared/contracts/module';

const MAX_ERRORS_PER_MODULE = 20;
/** One recorded error is forgiven per this many milliseconds without a new one. */
const ERROR_FORGIVENESS_MS = 5000;

export type ModuleState = 'pending' | 'ready' | 'failed' | 'skipped' | 'quarantined';

export interface ModuleFailure {
  id: string;
  optional: boolean;
  /** `init`: the module itself threw. `dependency`: it was skipped because a dependency failed. */
  reason: 'init' | 'dependency';
  message: string;
}

export interface InitReport {
  readonly initialized: readonly string[];
  readonly failed: readonly ModuleFailure[];
}

export interface ModuleManagerHooks {
  onFailed?(failure: ModuleFailure): void;
  onQuarantined?(id: string): void;
  now?(): number;
}

export class ModuleInitError extends Error {
  constructor(
    readonly moduleId: string,
    readonly detail: string,
    options?: { cause?: unknown },
  ) {
    super(`Required module "${moduleId}" failed to initialize: ${detail}`, options);
    this.name = 'ModuleInitError';
  }
}

interface ErrorRecord {
  count: number;
  lastAt: number;
}

export class ModuleManager {
  private readonly registered: GameModule[] = [];
  private ordered: GameModule[] = [];
  private readonly errors = new Map<string, ErrorRecord>();
  private readonly states = new Map<string, ModuleState>();
  private initialized = false;
  private readonly now: () => number;

  constructor(
    private readonly log: Logger,
    private readonly hooks: ModuleManagerHooks = {},
  ) {
    this.now = hooks.now ?? (() => (typeof performance !== 'undefined' ? performance.now() : Date.now()));
  }

  add(module: GameModule): void {
    if (this.initialized) throw new Error(`Cannot add module "${module.id}" after initialization`);
    if (this.registered.some((m) => m.id === module.id)) {
      throw new Error(`Duplicate module id "${module.id}"`);
    }
    this.registered.push(module);
    this.states.set(module.id, 'pending');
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

  /**
   * Initializes modules in dependency order. A failing *optional* module (or an optional module whose
   * dependency failed) is skipped so offline play still launches. A failing *required* module disposes
   * everything initialized so far and throws `ModuleInitError`.
   */
  async initAll(ctx: GameContext): Promise<InitReport> {
    const order = this.resolveOrder();
    const initialized: GameModule[] = [];
    const failures: ModuleFailure[] = [];
    const unavailable = new Set<string>();
    const fail = (failure: ModuleFailure): void => {
      failures.push(failure);
      this.log.error(`module "${failure.id}" unavailable (${failure.reason}): ${failure.message}`);
      this.hooks.onFailed?.(failure);
    };
    try {
      for (const m of order) {
        const brokenDependency = (m.dependsOn ?? []).find((dep) => unavailable.has(dep));
        if (brokenDependency) {
          const message = `dependency "${brokenDependency}" is unavailable`;
          if (!m.optional) throw new ModuleInitError(m.id, message);
          unavailable.add(m.id);
          this.states.set(m.id, 'skipped');
          fail({ id: m.id, optional: true, reason: 'dependency', message });
          continue;
        }
        try {
          await m.init(ctx);
          initialized.push(m);
          this.states.set(m.id, 'ready');
          this.log.debug(`module initialized: ${m.id}`);
        } catch (error) {
          const message = error instanceof Error ? error.message : String(error);
          this.safeDispose(m); // it may have registered listeners or scene objects before throwing
          if (!m.optional) throw new ModuleInitError(m.id, message, { cause: error });
          unavailable.add(m.id);
          this.states.set(m.id, 'failed');
          fail({ id: m.id, optional: true, reason: 'init', message });
        }
      }
    } catch (error) {
      for (const m of [...initialized].reverse()) this.safeDispose(m);
      this.ordered = [];
      throw error;
    }
    this.ordered = initialized;
    this.initialized = true;
    return { initialized: initialized.map((m) => m.id), failed: failures };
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
    for (const m of [...this.ordered].reverse()) this.safeDispose(m);
    this.ordered = [];
  }

  get order(): readonly string[] {
    return this.ordered.map((m) => m.id);
  }

  status(): ReadonlyMap<string, ModuleState> {
    return this.states;
  }

  private safeDispose(m: GameModule): void {
    try {
      m.dispose?.();
    } catch (err) {
      this.log.error(`dispose failed for module ${m.id}`, err);
    }
  }

  private guard(m: GameModule, fn: () => void): void {
    const record = this.errors.get(m.id) ?? { count: 0, lastAt: this.now() };
    if (record.count >= MAX_ERRORS_PER_MODULE) return; // quarantined: stop spamming and stop running it
    try {
      fn();
    } catch (err) {
      const now = this.now();
      const forgiven = Math.floor((now - record.lastAt) / ERROR_FORGIVENESS_MS);
      record.count = Math.max(0, record.count - forgiven) + 1;
      record.lastAt = now;
      this.errors.set(m.id, record);
      this.log.error(`module "${m.id}" threw in update (${record.count}/${MAX_ERRORS_PER_MODULE})`, err);
      if (record.count >= MAX_ERRORS_PER_MODULE) {
        this.states.set(m.id, 'quarantined');
        this.hooks.onQuarantined?.(m.id);
      }
    }
  }
}
