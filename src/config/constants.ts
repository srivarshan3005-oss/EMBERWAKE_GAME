/** World and simulation constants. Changing these changes world generation: bump the save version if you do. */
export const WORLD_SIZE = 2048;
export const WORLD_HALF = WORLD_SIZE / 2;
export const CHUNK_SIZE = 64;
/** Quads per chunk edge (vertex spacing = CHUNK_SIZE / CHUNK_SEGMENTS = 2 units). */
export const CHUNK_SEGMENTS = 32;
export const WATER_LEVEL = 0;
export const FIXED_STEP = 1 / 60;
export const DEFAULT_SEED = 1337;
export const DEFAULT_SLOT = 'autosave';
export const DAY_LENGTH_SECONDS = 1200;
export const START_HOUR = 7.5;
