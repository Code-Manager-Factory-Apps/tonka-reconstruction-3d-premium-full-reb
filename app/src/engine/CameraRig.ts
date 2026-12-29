import * as THREE from 'three';
import type { TerrainBounds } from './TerrainBounds';

export type CameraMode = 'follow' | 'orbit';

export interface FollowTarget {
  readonly position: THREE.Vector3;
  readonly rotation?: THREE.Euler;
  readonly heading?: number;
}

export interface FollowCameraConfig {
  /** Offset relative to target heading (z > 0 is behind target if target faces -Z, or use -sin/-cos). */
  offset?: THREE.Vector3;
  /** Look-ahead distance along target forward direction. */
  lookAhead?: number;
  /** Vertical offset added to the look-at point. */
  lookAtHeight?: number;
  /** Exponential smoothing stiffness (higher = snappier). Default: 6.5. */
  stiffness?: number;
}

export interface OrbitCameraConfig {
  target?: THREE.Vector3;
  azimuth?: number;
  polar?: number;
  distance?: number;
  minPolar?: number;
  maxPolar?: number;
  minDistance?: number;
  maxDistance?: number;
  stiffness?: number;
}

export interface CameraRigOptions {
  fov?: number;
  near?: number;
  far?: number;
  aspect?: number;
  bounds?: TerrainBounds;
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

/**
 * Dual-mode camera rig supporting smooth vehicle follow-cam and bounded orbit-cam
 * (used on Town Map, Repair Garage, Skyscraper crane, and Gold Mine).
 */
export class CameraRig {
  readonly camera: THREE.PerspectiveCamera;

  private mode: CameraMode = 'orbit';
  private bounds: TerrainBounds | undefined;

  // Follow state
  private followTarget: FollowTarget | null = null;
  private readonly followOffset = new THREE.Vector3(0, 6.5, -10.5);
  private followLookAhead = 3.0;
  private followLookAtHeight = 1.2;
  private followStiffness = 6.5;

  // Orbit state (current & desired for smooth damping)
  private readonly orbitTarget = new THREE.Vector3(0, 0, 0);
  private readonly desiredOrbitTarget = new THREE.Vector3(0, 0, 0);
  private azimuth = 0.65;
  private desiredAzimuth = 0.65;
  private polar = 0.92;
  private desiredPolar = 0.92;
  private distance = 22;
  private desiredDistance = 22;
  private minPolar = 0.25;
  private maxPolar = 1.38;
  private minDistance = 6;
  private maxDistance = 60;
  private orbitStiffness = 8.0;

  // Reusable scratch vectors to avoid per-frame allocations
  private readonly currentLookAt = new THREE.Vector3();
  private readonly desiredPosition = new THREE.Vector3();
  private readonly desiredLookAt = new THREE.Vector3();

  constructor(options: CameraRigOptions = {}) {
    this.camera = new THREE.PerspectiveCamera(
      options.fov ?? 52,
      options.aspect ?? 16 / 10,
      options.near ?? 0.2,
      options.far ?? 400,
    );
    this.bounds = options.bounds;
    this.snapToTarget();
  }

  getMode(): CameraMode {
    return this.mode;
  }

  setMode(mode: CameraMode): void {
    this.mode = mode;
  }

  setBounds(bounds: TerrainBounds | undefined): void {
    this.bounds = bounds;
  }

  setAspect(aspect: number): void {
    if (!Number.isFinite(aspect) || aspect <= 0) {
      return;
    }
    this.camera.aspect = aspect;
    this.camera.updateProjectionMatrix();
  }

  /**
   * Configures smooth follow camera mode for driving vehicles.
   */
  setFollowTarget(target: FollowTarget | null, config: FollowCameraConfig = {}): void {
    this.followTarget = target;
    if (config.offset) this.followOffset.copy(config.offset);
    if (config.lookAhead !== undefined) this.followLookAhead = config.lookAhead;
    if (config.lookAtHeight !== undefined) this.followLookAtHeight = config.lookAtHeight;
    if (config.stiffness !== undefined) this.followStiffness = Math.max(0.5, config.stiffness);
    if (target) {
      this.mode = 'follow';
    }
  }

  /**
   * Configures fixed/bounded orbit camera mode (e.g. Garage, Crane, Dig, Town Map).
   */
  setOrbitFocus(config: OrbitCameraConfig = {}): void {
    if (config.minPolar !== undefined) this.minPolar = clamp(config.minPolar, 0.05, Math.PI * 0.49);
    if (config.maxPolar !== undefined) this.maxPolar = clamp(config.maxPolar, this.minPolar, Math.PI * 0.495);
    if (config.minDistance !== undefined) this.minDistance = Math.max(1, config.minDistance);
    if (config.maxDistance !== undefined) this.maxDistance = Math.max(this.minDistance, config.maxDistance);
    if (config.stiffness !== undefined) this.orbitStiffness = Math.max(0.5, config.stiffness);

    if (config.target) {
      this.desiredOrbitTarget.copy(config.target);
    }
    if (config.azimuth !== undefined) {
      this.desiredAzimuth = config.azimuth;
    }
    if (config.polar !== undefined) {
      this.desiredPolar = clamp(config.polar, this.minPolar, this.maxPolar);
    }
    if (config.distance !== undefined) {
      this.desiredDistance = clamp(config.distance, this.minDistance, this.maxDistance);
    }
    this.mode = 'orbit';
  }

  /**
   * Applies incremental orbit rotation (radians) in orbit mode.
   */
  orbitBy(deltaAzimuth: number, deltaPolar: number): void {
    if (!Number.isFinite(deltaAzimuth) || !Number.isFinite(deltaPolar)) return;
    this.desiredAzimuth += deltaAzimuth;
    this.desiredPolar = clamp(this.desiredPolar + deltaPolar, this.minPolar, this.maxPolar);
  }

  /**
   * Applies incremental zoom distance in orbit mode.
   */
  zoomBy(deltaDistance: number): void {
    if (!Number.isFinite(deltaDistance)) return;
    this.desiredDistance = clamp(this.desiredDistance + deltaDistance, this.minDistance, this.maxDistance);
  }

  /**
   * Immediately snaps the camera to the active mode's target without interpolation.
   */
  snapToTarget(): void {
    if (this.mode === 'follow' && this.followTarget) {
      this.computeFollowDesired(this.desiredPosition, this.desiredLookAt);
      this.camera.position.copy(this.desiredPosition);
      this.currentLookAt.copy(this.desiredLookAt);
      this.camera.lookAt(this.currentLookAt);
      return;
    }

    this.orbitTarget.copy(this.desiredOrbitTarget);
    this.azimuth = this.desiredAzimuth;
    this.polar = this.desiredPolar;
    this.distance = this.desiredDistance;
    this.computeOrbitPosition(this.camera.position);
    this.currentLookAt.copy(this.orbitTarget);
    this.camera.lookAt(this.currentLookAt);
  }

  /**
   * Advances camera smoothing for the current frame.
   */
  update(dt: number): void {
    const safeDt = Math.max(0, Math.min(dt, 0.1));

    if (this.mode === 'follow' && this.followTarget) {
      this.computeFollowDesired(this.desiredPosition, this.desiredLookAt);
      const alpha = 1 - Math.exp(-this.followStiffness * safeDt);
      this.camera.position.lerp(this.desiredPosition, alpha);
      this.currentLookAt.lerp(this.desiredLookAt, alpha);
      this.enforceMinCameraHeight();
      this.camera.lookAt(this.currentLookAt);
      return;
    }

    const alpha = 1 - Math.exp(-this.orbitStiffness * safeDt);
    this.orbitTarget.lerp(this.desiredOrbitTarget, alpha);
    this.azimuth += (this.desiredAzimuth - this.azimuth) * alpha;
    this.polar += (this.desiredPolar - this.polar) * alpha;
    this.distance += (this.desiredDistance - this.distance) * alpha;

    this.computeOrbitPosition(this.camera.position);
    this.enforceMinCameraHeight();
    this.currentLookAt.copy(this.orbitTarget);
    this.camera.lookAt(this.currentLookAt);
  }

  private getTargetHeading(): number {
    if (!this.followTarget) return 0;
    if (typeof this.followTarget.heading === 'number' && Number.isFinite(this.followTarget.heading)) {
      return this.followTarget.heading;
    }
    return this.followTarget.rotation?.y ?? 0;
  }

  private computeFollowDesired(outPos: THREE.Vector3, outLookAt: THREE.Vector3): void {
    const target = this.followTarget!;
    const heading = this.getTargetHeading();
    const sinH = Math.sin(heading);
    const cosH = Math.cos(heading);

    // Rotate followOffset around Y by target heading
    const worldOffsetX = this.followOffset.x * cosH + this.followOffset.z * sinH;
    const worldOffsetZ = -this.followOffset.x * sinH + this.followOffset.z * cosH;

    outPos.set(
      target.position.x + worldOffsetX,
      target.position.y + this.followOffset.y,
      target.position.z + worldOffsetZ,
    );

    outLookAt.set(
      target.position.x + sinH * this.followLookAhead,
      target.position.y + this.followLookAtHeight,
      target.position.z + cosH * this.followLookAhead,
    );
  }

  private computeOrbitPosition(outPos: THREE.Vector3): void {
    const sinP = Math.sin(this.polar);
    const cosP = Math.cos(this.polar);
    const sinA = Math.sin(this.azimuth);
    const cosA = Math.cos(this.azimuth);

    outPos.set(
      this.orbitTarget.x + this.distance * sinP * sinA,
      this.orbitTarget.y + this.distance * cosP,
      this.orbitTarget.z + this.distance * sinP * cosA,
    );
  }

  private enforceMinCameraHeight(): void {
    if (!this.bounds) return;
    const groundY = this.bounds.getHeightAt(this.camera.position.x, this.camera.position.z);
    const minY = groundY + 1.25;
    if (this.camera.position.y < minY) {
      this.camera.position.y = minY;
    }
  }
}
