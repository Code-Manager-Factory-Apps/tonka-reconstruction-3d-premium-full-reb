import type * as THREE from 'three';

export type QualityTier = 'high' | 'medium' | 'low';

export interface QualityPreset {
  readonly tier: QualityTier;
  readonly label: string;
  readonly maxPixelRatio: number;
  readonly shadowsEnabled: boolean;
  readonly shadowMapSize: number;
  readonly particleScale: number;
  readonly antialias: boolean;
}

export const QUALITY_PRESETS: Record<QualityTier, QualityPreset> = {
  high: {
    tier: 'high',
    label: 'High',
    maxPixelRatio: 2,
    shadowsEnabled: true,
    shadowMapSize: 2048,
    particleScale: 1,
    antialias: true,
  },
  medium: {
    tier: 'medium',
    label: 'Medium',
    maxPixelRatio: 1.5,
    shadowsEnabled: true,
    shadowMapSize: 1024,
    particleScale: 0.65,
    antialias: true,
  },
  low: {
    tier: 'low',
    label: 'Low',
    maxPixelRatio: 1,
    shadowsEnabled: false,
    shadowMapSize: 512,
    particleScale: 0.35,
    antialias: false,
  },
};

const TIER_DROP_ORDER: readonly QualityTier[] = ['high', 'medium', 'low'];

export interface QualityManagerOptions {
  initialTier?: QualityTier;
  autoDropEnabled?: boolean;
  /** FPS threshold below which sustained low FPS triggers a quality drop. Default: 45. */
  targetFps?: number;
  /** Rolling window size in frames for average FPS calculation. Default: 60. */
  rollingWindowSize?: number;
  /** Minimum recorded frames before auto-drop can trigger. Default: 30. */
  minSamplesBeforeDrop?: number;
  /** Seconds of sustained FPS below targetFps required to drop a tier. Default: 2.0. */
  sustainedDropSeconds?: number;
  /** Cooldown in seconds after a drop before another drop can occur. Default: 4.0. */
  dropCooldownSeconds?: number;
}

export type QualityChangeListener = (tier: QualityTier, preset: QualityPreset, reason: 'manual' | 'auto-drop') => void;

/**
 * Manages High/Medium/Low rendering quality presets, capped devicePixelRatio,
 * and a rolling FPS monitor that automatically drops quality on sustained low FPS.
 */
export class QualityManager {
  private currentTier: QualityTier;
  private autoDropEnabled: boolean;
  private readonly targetFps: number;
  private readonly rollingWindowSize: number;
  private readonly minSamplesBeforeDrop: number;
  private readonly sustainedDropSeconds: number;
  private readonly dropCooldownSeconds: number;

  private readonly frameDeltas: number[] = [];
  private frameDeltaSum = 0;
  private lowFpsAccumulatedSeconds = 0;
  private cooldownRemainingSeconds = 0;

  private readonly listeners = new Set<QualityChangeListener>();

  constructor(options: QualityManagerOptions = {}) {
    this.currentTier = options.initialTier ?? 'high';
    this.autoDropEnabled = options.autoDropEnabled ?? true;
    this.targetFps = Math.max(10, options.targetFps ?? 45);
    this.rollingWindowSize = Math.max(10, options.rollingWindowSize ?? 60);
    this.minSamplesBeforeDrop = Math.max(5, options.minSamplesBeforeDrop ?? 30);
    this.sustainedDropSeconds = Math.max(0.25, options.sustainedDropSeconds ?? 2.0);
    this.dropCooldownSeconds = Math.max(0.5, options.dropCooldownSeconds ?? 4.0);
  }

  getTier(): QualityTier {
    return this.currentTier;
  }

  getPreset(): QualityPreset {
    return QUALITY_PRESETS[this.currentTier];
  }

  isAutoDropEnabled(): boolean {
    return this.autoDropEnabled;
  }

  setAutoDropEnabled(enabled: boolean): void {
    this.autoDropEnabled = enabled;
    if (!enabled) {
      this.lowFpsAccumulatedSeconds = 0;
    }
  }

  /**
   * Computes the capped pixel ratio for the active quality tier:
   * High <= 2, Medium <= 1.5, Low <= 1.
   */
  getEffectivePixelRatio(devicePixelRatio?: number): number {
    const rawDpr =
      devicePixelRatio ??
      (typeof window !== 'undefined' && Number.isFinite(window.devicePixelRatio)
        ? window.devicePixelRatio
        : 1);
    const safeDpr = Math.max(1, Number.isFinite(rawDpr) ? rawDpr : 1);
    return Math.min(safeDpr, this.getPreset().maxPixelRatio);
  }

  /**
   * Manually sets the quality tier and resets the auto-drop accumulation window.
   */
  setTier(tier: QualityTier): void {
    this.resetFpsMonitor();
    if (this.currentTier === tier) {
      return;
    }
    this.currentTier = tier;
    this.notifyListeners('manual');
  }

  /**
   * Applies current pixelRatio and shadow settings to a Three.js WebGLRenderer.
   */
  applyToRenderer(renderer: THREE.WebGLRenderer): void {
    const preset = this.getPreset();
    renderer.setPixelRatio(this.getEffectivePixelRatio());
    renderer.shadowMap.enabled = preset.shadowsEnabled;
  }

  /**
   * Returns current rolling average FPS (or 60 if no frames recorded yet).
   */
  getAverageFps(): number {
    if (this.frameDeltas.length === 0 || this.frameDeltaSum <= 0) {
      return 60;
    }
    return this.frameDeltas.length / this.frameDeltaSum;
  }

  /**
   * Records a frame delta (in seconds) into the rolling window and triggers
   * an automatic quality drop if sustained FPS stays below targetFps.
   * Returns true if a quality drop occurred on this frame.
   */
  recordFrame(dtSeconds: number): boolean {
    if (!Number.isFinite(dtSeconds) || dtSeconds <= 0) {
      return false;
    }

    // Clamp extreme pause spikes (e.g. tab backgrounded) so they don't skew rolling FPS.
    const clampedDt = Math.min(dtSeconds, 0.25);

    this.frameDeltas.push(clampedDt);
    this.frameDeltaSum += clampedDt;
    if (this.frameDeltas.length > this.rollingWindowSize) {
      const removed = this.frameDeltas.shift()!;
      this.frameDeltaSum -= removed;
    }

    if (this.cooldownRemainingSeconds > 0) {
      this.cooldownRemainingSeconds = Math.max(0, this.cooldownRemainingSeconds - clampedDt);
      return false;
    }

    if (!this.autoDropEnabled || this.currentTier === 'low') {
      return false;
    }

    if (this.frameDeltas.length < this.minSamplesBeforeDrop) {
      return false;
    }

    const avgFps = this.getAverageFps();
    if (avgFps < this.targetFps) {
      this.lowFpsAccumulatedSeconds += clampedDt;
      if (this.lowFpsAccumulatedSeconds >= this.sustainedDropSeconds) {
        return this.dropOneTier();
      }
    } else {
      // Decay accumulated low-FPS timer smoothly when frame rate recovers.
      this.lowFpsAccumulatedSeconds = Math.max(0, this.lowFpsAccumulatedSeconds - clampedDt * 2);
    }

    return false;
  }

  /**
   * Drops quality by one tier (high -> medium -> low). Returns true if changed.
   */
  dropOneTier(): boolean {
    const idx = TIER_DROP_ORDER.indexOf(this.currentTier);
    if (idx < 0 || idx >= TIER_DROP_ORDER.length - 1) {
      return false;
    }
    this.currentTier = TIER_DROP_ORDER[idx + 1];
    this.resetFpsMonitor();
    this.cooldownRemainingSeconds = this.dropCooldownSeconds;
    this.notifyListeners('auto-drop');
    return true;
  }

  onChange(listener: QualityChangeListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  resetFpsMonitor(): void {
    this.frameDeltas.length = 0;
    this.frameDeltaSum = 0;
    this.lowFpsAccumulatedSeconds = 0;
  }

  dispose(): void {
    this.listeners.clear();
    this.resetFpsMonitor();
  }

  private notifyListeners(reason: 'manual' | 'auto-drop'): void {
    const preset = this.getPreset();
    for (const listener of this.listeners) {
      listener(this.currentTier, preset, reason);
    }
  }
}
