import type { IInteractionService, Interactable, InteractableProvider } from '@/shared/contracts/interaction';
import type { Vec3 } from '@/shared/types';

export interface InteractionHooks {
  onFocusChanged?(focus: Interactable | null): void;
  onPerformed?(focus: Interactable): void;
}

/** Pure interaction targeting: nearest enabled interactable in range, weighted toward where the player looks. */
export class InteractionSystem implements IInteractionService {
  readonly searchRadius = 4;
  private readonly items = new Map<string, Interactable>();
  private readonly providers = new Map<string, InteractableProvider>();
  private readonly scratch: Interactable[] = [];
  private focused: Interactable | null = null;
  private shownPrompt: string | undefined;

  constructor(private readonly hooks: InteractionHooks = {}) {}

  register(i: Interactable): () => void {
    if (this.items.has(i.id)) throw new Error(`Interactable "${i.id}" already registered`);
    this.items.set(i.id, i);
    return () => {
      if (this.items.get(i.id) === i) this.items.delete(i.id);
    };
  }

  registerProvider(p: InteractableProvider): () => void {
    if (this.providers.has(p.id)) throw new Error(`Interactable provider "${p.id}" already registered`);
    this.providers.set(p.id, p);
    return () => {
      if (this.providers.get(p.id) === p) this.providers.delete(p.id);
    };
  }

  getFocused(): Interactable | null {
    return this.focused;
  }

  /** Recompute focus. `lookYaw`: 0 faces -Z. */
  update(origin: Readonly<Vec3>, lookYaw: number): void {
    const list = this.scratch;
    list.length = 0;
    for (const i of this.items.values()) list.push(i);
    for (const p of this.providers.values()) p.collect(origin, this.searchRadius, list);

    const fx = -Math.sin(lookYaw);
    const fz = -Math.cos(lookYaw);
    let best: Interactable | null = null;
    let bestScore = -Infinity;
    for (const i of list) {
      if (i.isEnabled && !i.isEnabled()) continue;
      const dx = i.position.x - origin.x;
      const dz = i.position.z - origin.z;
      const dy = i.position.y - origin.y;
      if (Math.abs(dy) > 3) continue;
      const dist = Math.hypot(dx, dz);
      if (dist > i.radius) continue;
      const dot = dist < 0.01 ? 1 : (dx * fx + dz * fz) / dist;
      if (dot < -0.25 && dist > 1.2) continue; // behind the player
      const score = (i.priority ?? 0) * 10 - dist + dot * 1.5;
      if (score > bestScore) {
        bestScore = score;
        best = i;
      }
    }
    // The same target can change what it offers (Build → Repair), so the prompt text counts as a change too.
    const changed = best?.id !== this.focused?.id || best?.prompt !== this.shownPrompt;
    this.focused = best;
    this.shownPrompt = best?.prompt;
    if (changed) this.hooks.onFocusChanged?.(best);
  }

  interact(): boolean {
    const f = this.focused;
    if (!f) return false;
    f.onInteract();
    this.hooks.onPerformed?.(f);
    return true;
  }
}
