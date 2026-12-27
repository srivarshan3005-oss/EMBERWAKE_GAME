/**
 * The one ranking for what E acts on. The focused target (whose text is the on-screen prompt) is the only thing E runs.
 * A higher tier wins; within a tier the nearer, more directly faced target wins. Things behind the player and more than
 * 1.2 m away are ignored (see InteractionSystem).
 */
export const E_TIER = {
  /** Aboard: leaving the skiff beats everything, including scripted story objects (at most 8). */
  leaveSkiff: 9,
  /** Looking at a boat that is in reach: the player is asking to board. */
  aimedBoat: 3.5,
  gather: 3,
  person: 3,
  sleeper: 2,
  building: 2,
  /** A boat in reach that you are not looking at: anything else usable comes first. */
  nearBoat: 1,
} as const;
