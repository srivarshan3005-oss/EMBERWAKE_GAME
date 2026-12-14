import type { FlowSession, LoadContext, LoadStage, LoadStep } from '@/shared/contracts/flow';

const STAGE_ORDER: readonly LoadStage[] = ['prepare', 'world', 'entities', 'finalize'];

export interface LoadProgress {
  stepId: string;
  stage: LoadStage;
  label: string;
  /** 0..1 over the whole pipeline. */
  progress: number;
}

export interface LoadFailure {
  stepId: string;
  error: string;
  optional: boolean;
}

export interface LoadReport {
  ok: boolean;
  cancelled: boolean;
  failed: readonly LoadFailure[];
}

export interface LoadRunOptions {
  signal?: AbortSignal;
  onProgress?(progress: LoadProgress): void;
  /** Lets the browser paint the loading screen between steps. Defaults to a macrotask turn. */
  yieldFn?(): Promise<void>;
}

/**
 * Ordered, weighted loading steps. Systems register their own step instead of editing the flow, so a new
 * map or AI module hooks into world loading without touching anyone else's code. A failing required step
 * aborts the load; a failing optional step is reported and skipped.
 */
export class LoadPipeline {
  private readonly steps: Array<{ step: LoadStep; order: number }> = [];
  private counter = 0;

  register(step: LoadStep): () => void {
    if (this.steps.some((entry) => entry.step.id === step.id)) throw new Error(`Duplicate load step "${step.id}"`);
    const entry = { step, order: this.counter++ };
    this.steps.push(entry);
    return () => {
      const index = this.steps.indexOf(entry);
      if (index >= 0) this.steps.splice(index, 1);
    };
  }

  plan(session: Pick<FlowSession, 'mode'>): readonly LoadStep[] {
    return this.steps
      .filter(({ step }) => !step.modes || step.modes.includes(session.mode))
      .sort((a, b) => STAGE_ORDER.indexOf(a.step.stage ?? 'world') - STAGE_ORDER.indexOf(b.step.stage ?? 'world') || a.order - b.order)
      .map(({ step }) => step);
  }

  async run(session: FlowSession, options: LoadRunOptions = {}): Promise<LoadReport> {
    const steps = this.plan(session);
    const controller = new AbortController();
    const signal = options.signal ?? controller.signal;
    const total = steps.reduce((sum, step) => sum + Math.max(0.0001, step.weight ?? 1), 0);
    const yieldFn = options.yieldFn ?? (() => new Promise<void>((resolve) => setTimeout(resolve, 0)));
    const failed: LoadFailure[] = [];
    let done = 0;
    for (const step of steps) {
      if (signal.aborted) return { ok: false, cancelled: true, failed };
      const weight = Math.max(0.0001, step.weight ?? 1);
      const emit = (label: string, fraction: number): void =>
        options.onProgress?.({ stepId: step.id, stage: step.stage ?? 'world', label, progress: Math.min(1, (done + weight * Math.min(1, Math.max(0, fraction))) / total) });
      emit(step.label, 0);
      await yieldFn(); // paint the label before a potentially long synchronous step
      const ctx: LoadContext = { session, signal, report: (label, fraction = 0) => emit(label, fraction) };
      try {
        await step.run(ctx);
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        failed.push({ stepId: step.id, error: message, optional: step.optional === true });
        if (!step.optional) return { ok: false, cancelled: false, failed };
      }
      emit(step.label, 1);
      done += weight;
    }
    return { ok: true, cancelled: false, failed };
  }
}
