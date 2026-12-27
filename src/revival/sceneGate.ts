/** Decides when a queued story scene may take over input: only after a short stretch with nothing going on. */
export interface SceneConditions { swimming: boolean; climbing: boolean; aboard: boolean; gatherHeld: boolean; uiOpen: boolean }

export const CALM_SECONDS = 3;
/** A gather or interaction keeps the player "busy" for this long, covering the gap between swings. */
export const GATHER_HOLD_SECONDS = 2.5;
/** Wildlife attacks every 2 s, so this only runs out once the attacker has really stopped. */
export const ATTACK_HOLD_SECONDS = 8;

/** A scene held back this long shows the "story event waiting" indicator. */
export const WAITING_NOTICE_SECONDS = 6;

export class SceneGate {
  private calm = 0;
  private busy = 0;
  private threatened = 0;

  noteGather(): void { this.busy = GATHER_HOLD_SECONDS; }
  noteAttack(): void { this.threatened = ATTACK_HOLD_SECONDS; }
  /** Start the calm moment over (after a scene, a load or a new journey). */
  reset(): void { this.calm = 0; this.busy = 0; this.threatened = 0; }
  /** The next scene needs its own calm moment. */
  rest(): void { this.calm = 0; }

  /** Advance by `dt` seconds of play; true once it has been calm for long enough. */
  update(dt: number, c: SceneConditions): boolean {
    this.busy = Math.max(0, this.busy - dt);
    this.threatened = Math.max(0, this.threatened - dt);
    if (c.swimming || c.climbing || c.aboard || c.gatherHeld || c.uiOpen || this.busy > 0 || this.threatened > 0) this.calm = 0;
    else this.calm = Math.min(CALM_SECONDS, this.calm + dt);
    return this.calm >= CALM_SECONDS;
  }
}
