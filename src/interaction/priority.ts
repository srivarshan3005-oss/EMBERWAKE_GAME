/**
 * The one ranking for what E acts on. The focused target (whose text is the on-screen prompt) is the only thing E runs.
 * A higher tier wins; within a tier the nearer, more directly faced target wins. Things behind the player and more than
 * 1.2 m away are ignored (see InteractionSystem).
 */
/** How close a sleeper must be to count as adjacent. */
export const ADJACENT_SLEEPER_M = 3;

export const E_TIER = {
  /** Aboard: leaving the skiff beats everything, including scripted story objects (at most 8). */
  leaveSkiff: 9,
  /** Looking at a boat that is in reach: the player is asking to board. */
  aimedBoat: 3.5,
  gather: 3,
  person: 3,
  /**
   * A petrified sleeper within arm's reach: deliberate and rare, so it outranks gathering and people. A clear gap
   * above 3, so distance and heading cannot flip it; the aimed boat still sits above.
   */
  adjacentSleeper: 3.45,
  /** A sleeper farther off: gathering what is beside you comes first. */
  sleeper: 2,
  building: 2,
  /** A site you placed and have not finished: you are there to build it, whatever grows or sleeps beside it. */
  buildSite: 3.6,
  /** A boat in reach that you are not looking at: anything else usable comes first. */
  nearBoat: 1,
} as const;
