import * as THREE from 'three';
import type { CameraRig } from './CameraRig';
import type { InputController } from './InputController';
import type { QualityManager, QualityPreset, QualityTier } from './QualityManager';

/**
 * Context passed to every 3D scene during mount and per-frame updates.
 */
export interface SceneMountContext {
  readonly renderer: THREE.WebGLRenderer;
  readonly camera: THREE.PerspectiveCamera;
  readonly cameraRig: CameraRig;
  readonly input: InputController;
  readonly quality: QualityManager;
  readonly container: HTMLElement;
}

/**
 * Contract implemented by TownMapScene, MasterBuilderScene, and all 6 job site scenes.
 */
export interface EngineScene {
  readonly id: string;
  readonly scene: THREE.Scene;

  /**
   * Called once when the scene becomes active in EngineContext.
   */
  mount(ctx: SceneMountContext): void | Promise<void>;

  /**
   * Called every animation frame with clamped delta time (seconds) and total elapsed time.
   */
  update(dt: number, elapsed: number, ctx: SceneMountContext): void;

  /**
   * Optional hook invoked when the viewport dimensions change.
   */
  onResize?(width: number, height: number): void;

  /**
   * Optional hook invoked when QualityManager switches presets (manually or via auto-drop).
   */
  onQualityChange?(tier: QualityTier, preset: QualityPreset): void;

  /**
   * Releases scene-owned listeners, timers, and GPU resources.
   */
  dispose(): void;
}

const TEXTURE_KEYS = [
  'map',
  'normalMap',
  'roughnessMap',
  'metalnessMap',
  'aoMap',
  'emissiveMap',
  'alphaMap',
  'bumpMap',
  'displacementMap',
  'lightMap',
  'envMap',
] as const;

function disposeMaterial(
  material: THREE.Material,
  disposedMaterials: Set<THREE.Material>,
  disposedTextures: Set<THREE.Texture>,
): void {
  if (disposedMaterials.has(material)) {
    return;
  }
  disposedMaterials.add(material);

  const record = material as unknown as Record<string, unknown>;
  for (const key of TEXTURE_KEYS) {
    const value = record[key];
    if (value instanceof THREE.Texture && !disposedTextures.has(value)) {
      disposedTextures.add(value);
      value.dispose();
    }
  }

  material.dispose();
}

/**
 * Recursively disposes all geometries, materials, and material textures in an Object3D subtree.
 * Uses identity sets to avoid double-disposing shared resources.
 */
export function disposeObject3D(root: THREE.Object3D): void {
  const disposedGeometries = new Set<THREE.BufferGeometry>();
  const disposedMaterials = new Set<THREE.Material>();
  const disposedTextures = new Set<THREE.Texture>();

  root.traverse((obj) => {
    const meshLike = obj as THREE.Mesh;
    if (meshLike.geometry && !disposedGeometries.has(meshLike.geometry)) {
      disposedGeometries.add(meshLike.geometry);
      meshLike.geometry.dispose();
    }

    const mat = meshLike.material;
    if (Array.isArray(mat)) {
      for (const entry of mat) {
        if (entry) {
          disposeMaterial(entry, disposedMaterials, disposedTextures);
        }
      }
    } else if (mat) {
      disposeMaterial(mat, disposedMaterials, disposedTextures);
    }
  });
}
