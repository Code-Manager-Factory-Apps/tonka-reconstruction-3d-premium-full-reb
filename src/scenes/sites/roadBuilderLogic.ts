/**
 * Pure deterministic state machine for Job Site 3: Road Builder.
 *
 * 12 road segments progressing strictly:
 *   rubble -> cleared (Grader) -> asphalt (Paver) -> smooth (Roller)
 *
 * Win fires STRICTLY when 12/12 segments are 'smooth'.
 */

export type RoadSegmentStage = 'rubble' | 'cleared' | 'asphalt' | 'smooth';
export type RoadVehicleId = 'grader' | 'paver' | 'roller';

export interface RoadBounds {
  readonly minX: number;
  readonly maxX: number;
  readonly minZ: number;
  readonly maxZ: number;
}

export const ROAD_BOUNDS: RoadBounds = {
  minX: -20,
  maxX: 20,
  minZ: -8,
  maxZ: 8,
};

export const ROAD_SEGMENT_COUNT = 12;

export interface RoadSegmentState {
  readonly id: string;
  readonly index: number;
  readonly x: number;
  readonly z: number;
  readonly stage: RoadSegmentStage;
}

export interface RoadVehiclePose {
  readonly x: number;
  readonly z: number;
  readonly heading: number;
}

export interface RoadBuilderState {
  readonly segments: readonly RoadSegmentState[];
  readonly activeVehicle: RoadVehicleId;
  readonly vehicles: Readonly<Record<RoadVehicleId, RoadVehiclePose>>;
  readonly clearedCount: number;
  readonly asphaltCount: number;
  readonly finishedCount: number;
  readonly won: boolean;
  readonly lastHint: string;
}

export type RoadActionOutcome =
  | 'segment-advanced'
  | 'wrong-vehicle'
  | 'already-smooth'
  | 'site-won'
  | 'already-won';

export interface RoadActionResult {
  readonly state: RoadBuilderState;
  readonly outcome: RoadActionOutcome;
  readonly segmentId?: string;
}

export const VEHICLE_LABELS: Readonly<Record<RoadVehicleId, string>> = {
  grader: 'Grader (Clear Rubble)',
  paver: 'Asphalt Truck (Dump Asphalt)',
  roller: 'Road Roller (Roll Smooth)',
};

export const REQUIRED_VEHICLE_FOR_STAGE: Readonly<
  Record<Exclude<RoadSegmentStage, 'smooth'>, RoadVehicleId>
> = {
  rubble: 'grader',
  cleared: 'paver',
  asphalt: 'roller',
};

const NEXT_STAGE: Readonly<
  Record<Exclude<RoadSegmentStage, 'smooth'>, RoadSegmentStage>
> = {
  rubble: 'cleared',
  cleared: 'asphalt',
  asphalt: 'smooth',
};

/** Clamp a 2D world position strictly inside the Road Builder corridor bounds. */
export function clampRoadPosition(
  x: number,
  z: number,
  bounds: RoadBounds = ROAD_BOUNDS
): { x: number; z: number } {
  return {
    x: Math.max(bounds.minX, Math.min(bounds.maxX, x)),
    z: Math.max(bounds.minZ, Math.min(bounds.maxZ, z)),
  };
}

/** Create a fresh initial Road Builder state with 0/12 segments finished. */
export function createRoadBuilderState(): RoadBuilderState {
  const startX = -16.5;
  const stepX = 3.0;
  const segments: RoadSegmentState[] = Array.from(
    { length: ROAD_SEGMENT_COUNT },
    (_, index) => ({
      id: `seg-${index}`,
      index,
      x: startX + index * stepX,
      z: 0,
      stage: 'rubble',
    })
  );

  return {
    segments,
    activeVehicle: 'grader',
    vehicles: {
      grader: { x: -18, z: -4.5, heading: Math.PI / 2 },
      paver: { x: -18, z: 4.5, heading: Math.PI / 2 },
      roller: { x: -14, z: 4.5, heading: Math.PI / 2 },
    },
    clearedCount: 0,
    asphaltCount: 0,
    finishedCount: 0,
    won: false,
    lastHint:
      'Use the Grader to clear rubble, the Asphalt Truck to dump asphalt, and the Road Roller to smooth all 12 segments!',
  };
}

/** Reset the Road Builder cleanly back to its initial state. */
export function resetRoadBuilderState(): RoadBuilderState {
  return createRoadBuilderState();
}

/** Switch the active Road Builder vehicle. */
export function selectRoadVehicle(
  state: RoadBuilderState,
  vehicle: RoadVehicleId
): RoadBuilderState {
  return {
    ...state,
    activeVehicle: vehicle,
    lastHint: `${VEHICLE_LABELS[vehicle]} active! Drive over or click a matching road segment.`,
  };
}

/** Update a vehicle's pose, clamping strictly within corridor bounds. */
export function updateRoadVehiclePose(
  state: RoadBuilderState,
  vehicle: RoadVehicleId,
  x: number,
  z: number,
  heading: number
): RoadBuilderState {
  const clamped = clampRoadPosition(x, z);
  return {
    ...state,
    vehicles: {
      ...state.vehicles,
      [vehicle]: { x: clamped.x, z: clamped.z, heading },
    },
  };
}

/** Find the nearest road segment within maxDist of (x, z), or null. */
export function findNearestRoadSegment(
  state: RoadBuilderState,
  x: number,
  z: number,
  maxDist: number
): RoadSegmentState | null {
  let best: RoadSegmentState | null = null;
  let bestDistSq = maxDist * maxDist;
  for (const seg of state.segments) {
    const dx = seg.x - x;
    const dz = seg.z - z;
    const dSq = dx * dx + dz * dz;
    if (dSq <= bestDistSq) {
      bestDistSq = dSq;
      best = seg;
    }
  }
  return best;
}

/** Advance a road segment if the supplied (or active) vehicle matches its stage. */
export function advanceRoadSegment(
  state: RoadBuilderState,
  segmentId: string,
  explicitVehicle?: RoadVehicleId
): RoadActionResult {
  if (state.won) {
    return { state, outcome: 'already-won', segmentId };
  }

  const seg = state.segments.find((s) => s.id === segmentId);
  if (!seg) {
    return { state, outcome: 'already-smooth', segmentId };
  }

  if (seg.stage === 'smooth') {
    return {
      state: {
        ...state,
        lastHint: `Segment ${seg.index + 1} is already smooth!`,
      },
      outcome: 'already-smooth',
      segmentId,
    };
  }

  const vehicle = explicitVehicle ?? state.activeVehicle;
  const required = REQUIRED_VEHICLE_FOR_STAGE[seg.stage];
  if (vehicle !== required) {
    return {
      state: {
        ...state,
        lastHint: `Segment ${seg.index + 1} needs the ${VEHICLE_LABELS[required]}!`,
      },
      outcome: 'wrong-vehicle',
      segmentId,
    };
  }

  const nextStage = NEXT_STAGE[seg.stage];
  const segments = state.segments.map((s) =>
    s.id === segmentId ? { ...s, stage: nextStage } : s
  );

  const clearedCount = segments.filter((s) => s.stage !== 'rubble').length;
  const asphaltCount = segments.filter(
    (s) => s.stage === 'asphalt' || s.stage === 'smooth'
  ).length;
  const finishedCount = segments.filter((s) => s.stage === 'smooth').length;
  const won = finishedCount === ROAD_SEGMENT_COUNT;

  const hint = won
    ? 'All 12 road segments paved and rolled smooth! Road Builder complete!'
    : `Segment ${seg.index + 1} -> ${nextStage.toUpperCase()} (${finishedCount}/12 finished).`;

  return {
    state: {
      ...state,
      segments,
      clearedCount,
      asphaltCount,
      finishedCount,
      won,
      lastHint: hint,
    },
    outcome: won ? 'site-won' : 'segment-advanced',
    segmentId,
  };
}

/** Check strictly whether all 12 road segments are 'smooth'. */
export function isRoadBuilderWon(state: RoadBuilderState): boolean {
  return (
    state.segments.length === ROAD_SEGMENT_COUNT &&
    state.segments.every((s) => s.stage === 'smooth') &&
    state.finishedCount === ROAD_SEGMENT_COUNT &&
    state.won
  );
}
