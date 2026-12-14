import type { IInputRouter, InputContextId } from '@/shared/contracts/input';

const GAMEPLAY_CONTEXTS: ReadonlySet<InputContextId> = new Set<InputContextId>(['gameplay', 'spectate']);

/**
 * Decides who owns the player's input. The game flow sets the *base* context for its state; panels,
 * cinematics and other overlays push themselves on top and pop when done, so two systems can never
 * leave input permanently disabled (or enabled) by restoring each other's stale value.
 */
export class InputRouter implements IInputRouter {
  private base: InputContextId = 'menu';
  private readonly stack: Array<{ owner: string; context: InputContextId }> = [];

  constructor(private readonly onChange: (active: InputContextId, gameplayActive: boolean) => void) {}

  get active(): InputContextId {
    return this.stack[this.stack.length - 1]?.context ?? this.base;
  }

  get gameplayActive(): boolean {
    return GAMEPLAY_CONTEXTS.has(this.active);
  }

  setBase(context: InputContextId): void {
    if (context === this.base) return;
    const before = this.active;
    this.base = context;
    this.notify(before);
  }

  push(owner: string, context: InputContextId): void {
    const before = this.active;
    const existing = this.stack.findIndex((entry) => entry.owner === owner);
    if (existing >= 0) this.stack.splice(existing, 1);
    this.stack.push({ owner, context });
    this.notify(before);
  }

  pop(owner: string): void {
    const before = this.active;
    const index = this.stack.findIndex((entry) => entry.owner === owner);
    if (index < 0) return;
    this.stack.splice(index, 1);
    this.notify(before);
  }

  private notify(before: InputContextId): void {
    const now = this.active;
    if (now !== before) this.onChange(now, GAMEPLAY_CONTEXTS.has(now));
  }
}
