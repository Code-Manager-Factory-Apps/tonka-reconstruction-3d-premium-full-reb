import * as THREE from 'three';

export type TerrainShape = 'rect' | 'circle';

export type TerrainHeightFn = (x: number, z: number) => number;

export interface TerrainBoundsConfig {
  /** Boundary shape: axis-aligned rectangle or circle. Defaults to 'rect'. */
  shape?: TerrainShape;
  /** Rectangular bounds (used when shape === 'rect'). */
  minX?: number;
  maxX?: number;
  minZ?: number;
  maxZ?: number;
  /** Circular bounds (used when shape === 'circle'). */
  centerX?: number;
  centerZ?: number;
  radius?: number;
  /** Deterministic height sampler at (x, z). Defaults to flat ground y = 0. */
  heightFn?: TerrainHeightFn;
  /** Optional minimum and maximum clamp for terrain elevation. */
  minY?: number;
  maxY?: number;
  /** Optional heading clamp [minHeading, maxHeading] in radians. */
  minHeading?: number;
  maxHeading?: number;
}

export interface ClampedPoint {
  x: number;
  y: number;
  z: number;
  clamped: boolean;
}

export interface ClampedVehicleState extends ClampedPoint {
  heading: number;
}

const TWO_PI = Math.PI * 2;

function clampNumber(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) {
    return (min + max) * 0.5;
  }
  if (value < min) return min;
  if (value > max) return max;
  return value;
}

/**
 * Normalizes any angle in radians into [-PI, PI].
 * Non-finite inputs safely resolve to 0.
 */
export function normalizeHeading(radians: number): number {
  if (!Number.isFinite(radians)) {
    return 0;
  }
  let wrapped = (radians + Math.PI) % TWO_PI;
  if (wrapped < 0) {
    wrapped += TWO_PI;
  }
  return wrapped - Math.PI;
}

/**
 * Deterministic arena boundary and terrain-height clamping utility.
 * Guarantees vehicles and props stay on valid terrain and within playable bounds.
 */
export class TerrainBounds {
  readonly shape: TerrainShape;
  readonly minX: number;
  readonly maxX: number;
  readonly minZ: number;
  readonly maxZ: number;
  readonly centerX: number;
  readonly centerZ: number;
  readonly radius: number;
  readonly minY: number;
  readonly maxY: number;
  readonly minHeading: number | undefined;
  readonly maxHeading: number | undefined;

  private readonly heightFn: TerrainHeightFn;

  constructor(config: TerrainBoundsConfig = {}) {
    this.shape = config.shape ?? 'rect';

    const rawMinX = config.minX ?? -24;
    const rawMaxX = config.maxX ?? 24;
    const rawMinZ = config.minZ ?? -24;
    const rawMaxZ = config.maxZ ?? 24;

    this.minX = Math.min(rawMinX, rawMaxX);
    this.maxX = Math.max(rawMinX, rawMaxX);
    this.minZ = Math.min(rawMinZ, rawMaxZ);
    this.maxZ = Math.max(rawMinZ, rawMaxZ);

    this.centerX = config.centerX ?? (this.minX + this.maxX) * 0.5;
    this.centerZ = config.centerZ ?? (this.minZ + this.maxZ) * 0.5;
    this.radius = Math.max(0, config.radius ?? 24);

    this.minY = config.minY ?? -50;
    this.maxY = config.maxY ?? 100;
    this.minHeading = config.minHeading;
    this.maxHeading = config.maxHeading;
    this.heightFn = config.heightFn ?? (() => 0);
  }

  /**
   * Returns clamped (x, z) coordinates inside the playable arena with optional margin.
   */
  clampXZ(x: number, z: number, margin = 0): { x: number; z: number; clamped: boolean } {
    const safeMargin = Math.max(0, Number.isFinite(margin) ? margin : 0);

    if (this.shape === 'circle') {
      const effectiveRadius = Math.max(0, this.radius - safeMargin);
      const safeX = Number.isFinite(x) ? x : this.centerX;
      const safeZ = Number.isFinite(z) ? z : this.centerZ;
      const dx = safeX - this.centerX;
      const dz = safeZ - this.centerZ;
      const distSq = dx * dx + dz * dz;

      if (distSq <= effectiveRadius * effectiveRadius && Number.isFinite(x) && Number.isFinite(z)) {
        return { x: safeX, z: safeZ, clamped: false };
      }

      if (effectiveRadius === 0 || distSq === 0) {
        return { x: this.centerX, z: this.centerZ, clamped: true };
      }

      const dist = Math.sqrt(distSq);
      const scale = effectiveRadius / dist;
      return {
        x: this.centerX + dx * scale,
        z: this.centerZ + dz * scale,
        clamped: true,
      };
    }

    const halfWidth = (this.maxX - this.minX) * 0.5;
    const halfDepth = (this.maxZ - this.minZ) * 0.5;
    const marginX = Math.min(safeMargin, halfWidth);
    const marginZ = Math.min(safeMargin, halfDepth);

    const loX = this.minX + marginX;
    const hiX = this.maxX - marginX;
    const loZ = this.minZ + marginZ;
    const hiZ = this.maxZ - marginZ;

    const clampedX = clampNumber(x, loX, hiX);
    const clampedZ = clampNumber(z, loZ, hiZ);
    const wasClamped = clampedX !== x || clampedZ !== z;

    return { x: clampedX, z: clampedZ, clamped: wasClamped };
  }

  /**
   * Samples deterministic terrain height at (x, z), clamping (x, z) inside valid bounds first.
   */
  getHeightAt(x: number, z: number): number {
    const { x: cx, z: cz } = this.clampXZ(x, z, 0);
    const rawY = this.heightFn(cx, cz);
    return clampNumber(rawY, this.minY, this.maxY);
  }

  /**
   * Returns true if (x, z) lies strictly within valid playable bounds (accounting for margin).
   */
  isInside(x: number, z: number, margin = 0): boolean {
    if (!Number.isFinite(x) || !Number.isFinite(z)) {
      return false;
    }
    return !this.clampXZ(x, z, margin).clamped;
  }

  /**
   * Clamps a position onto the terrain surface and within arena boundaries.
   */
  clampPosition(pos: { x: number; y?: number; z: number }, margin = 0, yOffset = 0): ClampedPoint {
    const { x, z, clamped } = this.clampXZ(pos.x, pos.z, margin);
    const terrainY = this.getHeightAt(x, z);
    const finalY = terrainY + (Number.isFinite(yOffset) ? yOffset : 0);
    return { x, y: finalY, z, clamped };
  }

  /**
   * In-place clamp for a Three.js Vector3. Returns true if X or Z was clamped.
   */
  clampVector3(vec: THREE.Vector3, margin = 0, yOffset = 0): boolean {
    const result = this.clampPosition(vec, margin, yOffset);
    vec.set(result.x, result.y, result.z);
    return result.clamped;
  }

  /**
   * Normalizes and optionally clamps a heading angle (radians) to configured heading limits.
   */
  clampHeading(radians: number): number {
    const normalized = normalizeHeading(radians);
    if (this.minHeading !== undefined && this.maxHeading !== undefined) {
      const lo = normalizeHeading(this.minHeading);
      const hi = normalizeHeading(this.maxHeading);
      const min = Math.min(lo, hi);
      const max = Math.max(lo, hi);
      return clampNumber(normalized, min, max);
    }
    return normalized;
  }

  /**
   * Deterministically clamps both vehicle position (onto terrain & within bounds) and heading.
   */
  clampVehicleState(
    state: { x: number; y?: number; z: number; heading: number },
    margin = 0,
    yOffset = 0,
  ): ClampedVehicleState {
    const pos = this.clampPosition(state, margin, yOffset);
    const heading = this.clampHeading(state.heading);
    return {
      x: pos.x,
      y: pos.y,
      z: pos.z,
      heading,
      clamped: pos.clamped,
    };
  }
}
