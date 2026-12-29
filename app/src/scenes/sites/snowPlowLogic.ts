/** Deterministic switchback rescue state. Route distance is clamped to [0, 3]. */
export const SNOW_CHECKPOINTS = 3;
export interface SnowPlowState {
  routePosition: number;
  cleared: number[];
  truckFreed: boolean;
}
export const createSnowPlowState = (): SnowPlowState => ({ routePosition: 0, cleared: [], truckFreed: false });
export const snowPlowWon = (s: SnowPlowState): boolean => s.cleared.length === SNOW_CHECKPOINTS && s.truckFreed;
export function driveSnowPlow(s: SnowPlowState, distance: number): SnowPlowState {
  if (s.truckFreed) return s;
  const routePosition = clamp(s.routePosition + distance, 0, SNOW_CHECKPOINTS);
  const checkpoint = Math.floor(routePosition + 1e-8);
  const cleared = Array.from({ length: Math.max(s.cleared.length, checkpoint) }, (_, i) => i + 1);
  const truckFreed = cleared.length === SNOW_CHECKPOINTS;
  return { routePosition, cleared, truckFreed };
}
/** A pointer-friendly one checkpoint plow action, equivalent to driving through the drift. */
export const plowNextCheckpoint = (s: SnowPlowState): SnowPlowState => driveSnowPlow(s, 1);
export const resetSnowPlow = createSnowPlowState;
const clamp = (n: number, min: number, max: number) => Math.max(min, Math.min(max, n));
