/**
 * Pure deterministic state machine for Job Site 2: Rock Quarry.
 *
 * Dual objectives:
 *   1. Bulldozer crushes 10 boulders into gravel.
 *   2. Dump Truck hauls 3 gravel loads from the Loading Zone to the Crusher Hopper.
 *
 * Win fires STRICTLY when crushedCount === 10 AND loadsDelivered === 3.
 */

export type QuarryVehicleId = 'dozer' | 'dump-truck';

export interface QuarryBounds {
  readonly minX: number;
  readonly maxX: number;
  readonly minZ: number;
  readonly maxZ: number;
}

export const QUARRY_BOUNDS: QuarryBounds = {
  minX: -16,
  maxX: 16,
  minZ: -12,
  maxZ: 12,
};

export const QUARRY_LOADING_ZONE = { x: -10, z: 7, radius: 3.2 } as const;
export const QUARRY_CRUSHER_ZONE = { x: 11, z: -7, radius: 3.4 } as const;
export const QUARRY_TARGET_BOULDERS = 10;
export const QUARRY_TARGET_LOADS = 3;

export interface BoulderState {
  readonly id: string;
  readonly x: number;
  readonly z: number;
  readonly crushed: boolean;
}

export interface VehiclePose {
  readonly x: number;
  readonly z: number;
  readonly heading: number;
}

export interface RockQuarryState {
  readonly boulders: readonly BoulderState[];
  readonly crushedCount: number;
  readonly loadsDelivered: number;
  readonly truckHasLoad: boolean;
  readonly activeVehicle: QuarryVehicleId;
  readonly dozerPose: VehiclePose;
  readonly truckPose: VehiclePose;
  readonly won: boolean;
  readonly lastHint: string;
}

export type QuarryActionOutcome =
  | 'boulder-crushed'
  | 'already-crushed'
  | 'truck-loaded'
  | 'need-gravel'
  | 'already-loaded'
  | 'load-delivered'
  | 'truck-empty'
  | 'site-won'
  | 'already-won';

export interface QuarryActionResult {
  readonly state: RockQuarryState;
  readonly outcome: QuarryActionOutcome;
  readonly boulderId?: string;
}

const INITIAL_BOULDER_COORDS: readonly [number, number][] = [
  [-11, -7],
  [-6, -8],
  [-1, -6],
  [4, -8],
  [-9, -2],
  [-3, -1],
  [3, -2],
  [8, 1],
  [-4, 4],
  [3, 5],
];

/** Clamp a 2D world position strictly inside the quarry arena bounds. */
export function clampQuarryPosition(
  x: number,
  z: number,
  bounds: QuarryBounds = QUARRY_BOUNDS
): { x: number; z: number } {
  return {
    x: Math.max(bounds.minX, Math.min(bounds.maxX, x)),
    z: Math.max(bounds.minZ, Math.min(bounds.maxZ, z)),
  };
}

/** Create a fresh initial Rock Quarry state (0/10 boulders, 0/3 loads). */
export function createRockQuarryState(): RockQuarryState {
  return {
    boulders: INITIAL_BOULDER_COORDS.map(([x, z], idx) => ({
      id: `boulder-${idx}`,
      x,
      z,
      crushed: false,
    })),
    crushedCount: 0,
    loadsDelivered: 0,
    truckHasLoad: false,
    activeVehicle: 'dozer',
    dozerPose: { x: -13, z: 0, heading: Math.PI / 2 },
    truckPose: { x: -10, z: 7, heading: 0 },
    won: false,
    lastHint:
      'Drive or click boulders with the Bulldozer to crush 10 boulders, then haul 3 loads with the Dump Truck!',
  };
}

/** Reset the Rock Quarry cleanly back to its initial state. */
export function resetRockQuarryState(): RockQuarryState {
  return createRockQuarryState();
}

/** Switch active vehicle between Bulldozer and Dump Truck. */
export function selectQuarryVehicle(
  state: RockQuarryState,
  vehicle: QuarryVehicleId
): RockQuarryState {
  const hint =
    vehicle === 'dozer'
      ? `Bulldozer active (${state.crushedCount}/10 crushed). Drive into or click a boulder!`
      : state.truckHasLoad
        ? `Dump Truck loaded! Drive to the Crusher Hopper (${state.loadsDelivered}/3 delivered).`
        : `Dump Truck empty! Pick up gravel at the Loading Zone (${state.loadsDelivered}/3 delivered).`;
  return {
    ...state,
    activeVehicle: vehicle,
    lastHint: hint,
  };
}

/** Update a vehicle's pose, clamping strictly to quarry bounds. */
export function updateQuarryVehiclePose(
  state: RockQuarryState,
  vehicle: QuarryVehicleId,
  x: number,
  z: number,
  heading: number
): RockQuarryState {
  const clamped = clampQuarryPosition(x, z);
  const pose: VehiclePose = { x: clamped.x, z: clamped.z, heading };
  return vehicle === 'dozer'
    ? { ...state, dozerPose: pose }
    : { ...state, truckPose: pose };
}

/** Find the nearest intact boulder within maxDist of (x, z), or null. */
export function findNearestIntactBoulder(
  state: RockQuarryState,
  x: number,
  z: number,
  maxDist: number
): BoulderState | null {
  let best: BoulderState | null = null;
  let bestDistSq = maxDist * maxDist;
  for (const b of state.boulders) {
    if (b.crushed) continue;
    const dx = b.x - x;
    const dz = b.z - z;
    const dSq = dx * dx + dz * dz;
    if (dSq <= bestDistSq) {
      bestDistSq = dSq;
      best = b;
    }
  }
  return best;
}

function evaluateWin(crushedCount: number, loadsDelivered: number): boolean {
  return (
    crushedCount >= QUARRY_TARGET_BOULDERS &&
    loadsDelivered >= QUARRY_TARGET_LOADS
  );
}

/** Crush a specific boulder into gravel. */
export function crushBoulder(
  state: RockQuarryState,
  boulderId: string
): QuarryActionResult {
  if (state.won) {
    return { state, outcome: 'already-won', boulderId };
  }

  const target = state.boulders.find((b) => b.id === boulderId);
  if (!target || target.crushed) {
    return { state, outcome: 'already-crushed', boulderId };
  }

  const boulders = state.boulders.map((b) =>
    b.id === boulderId ? { ...b, crushed: true } : b
  );
  const crushedCount = boulders.filter((b) => b.crushed).length;
  const won = evaluateWin(crushedCount, state.loadsDelivered);

  const hint = won
    ? '10 boulders crushed and 3 loads delivered! Rock Quarry complete!'
    : crushedCount >= QUARRY_TARGET_BOULDERS
      ? `All 10 boulders crushed! Now haul ${QUARRY_TARGET_LOADS - state.loadsDelivered} more load(s) with the Dump Truck.`
      : `Crushed ${crushedCount}/10 boulders! (${state.loadsDelivered}/3 truck loads delivered)`;

  return {
    state: {
      ...state,
      boulders,
      crushedCount,
      won,
      lastHint: hint,
    },
    outcome: won ? 'site-won' : 'boulder-crushed',
    boulderId,
  };
}

/** Load gravel into the Dump Truck at the Loading Zone. */
export function loadDumpTruck(state: RockQuarryState): QuarryActionResult {
  if (state.won) {
    return { state, outcome: 'already-won' };
  }
  if (state.truckHasLoad) {
    return {
      state: {
        ...state,
        lastHint: 'Dump Truck is already full! Drive to the Crusher Hopper.',
      },
      outcome: 'already-loaded',
    };
  }
  if (state.crushedCount <= 0) {
    return {
      state: {
        ...state,
        lastHint: 'Crush at least 1 boulder with the Bulldozer first to make gravel!',
      },
      outcome: 'need-gravel',
    };
  }

  return {
    state: {
      ...state,
      truckHasLoad: true,
      lastHint: `Dump Truck loaded! Deliver gravel to the Crusher Hopper (${state.loadsDelivered}/3).`,
    },
    outcome: 'truck-loaded',
  };
}

/** Deliver the Dump Truck's gravel load at the Crusher Hopper. */
export function deliverDumpTruckLoad(state: RockQuarryState): QuarryActionResult {
  if (state.won) {
    return { state, outcome: 'already-won' };
  }
  if (!state.truckHasLoad) {
    return {
      state: {
        ...state,
        lastHint: 'Dump Truck is empty! Pick up gravel at the Loading Zone first.',
      },
      outcome: 'truck-empty',
    };
  }

  const loadsDelivered = Math.min(QUARRY_TARGET_LOADS, state.loadsDelivered + 1);
  const won = evaluateWin(state.crushedCount, loadsDelivered);

  const hint = won
    ? '10 boulders crushed and 3 loads delivered! Rock Quarry complete!'
    : loadsDelivered >= QUARRY_TARGET_LOADS
      ? `All 3 loads delivered! Crush ${QUARRY_TARGET_BOULDERS - state.crushedCount} more boulder(s) with the Bulldozer!`
      : `Load ${loadsDelivered}/3 delivered! Head back to the Loading Zone.`;

  return {
    state: {
      ...state,
      truckHasLoad: false,
      loadsDelivered,
      won,
      lastHint: hint,
    },
    outcome: won ? 'site-won' : 'load-delivered',
  };
}

/** Check strictly whether both 10 boulders are crushed AND 3 loads delivered. */
export function isRockQuarryWon(state: RockQuarryState): boolean {
  return (
    state.crushedCount === QUARRY_TARGET_BOULDERS &&
    state.loadsDelivered === QUARRY_TARGET_LOADS &&
    state.won
  );
}
