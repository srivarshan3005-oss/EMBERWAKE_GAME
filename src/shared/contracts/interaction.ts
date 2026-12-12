import type { Vec3 } from '../types';

export interface Interactable {
  readonly id: string;
  readonly position: Readonly<Vec3>;
  /** Max distance from the player at which this can be used. */
  readonly radius: number;
  readonly prompt: string;
  /** Higher wins ties. Default 0. */
  readonly priority?: number;
  isEnabled?(): boolean;
  onInteract(): void;
}

/** Supplies transient interactables near the player each frame (world features, NPCs, ...). */
export interface InteractableProvider {
  readonly id: string;
  collect(origin: Readonly<Vec3>, searchRadius: number, out: Interactable[]): void;
}

export interface IInteractionService {
  register(interactable: Interactable): () => void;
  registerProvider(provider: InteractableProvider): () => void;
  getFocused(): Interactable | null;
  /** Interact with the focused target. Returns true if something happened. */
  interact(): boolean;
  readonly searchRadius: number;
}
