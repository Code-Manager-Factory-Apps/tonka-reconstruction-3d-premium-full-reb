import * as THREE from 'three';
import { CameraRig } from './CameraRig';
import { InputController } from './InputController';
import { QualityManager, type QualityManagerOptions } from './QualityManager';
import { disposeObject3D, type EngineScene, type SceneMountContext } from './SceneInterface';

export interface EngineContextOptions {
  container: HTMLElement;
  quality?: QualityManagerOptions;
  /** Optional custom WebGLRenderer factory for testing or specialized contexts. */
  rendererFactory?: (canvasOptions: THREE.WebGLRendererParameters) => THREE.WebGLRenderer;
}

/**
 * Three.js runtime core managing WebGLRenderer, QualityManager, CameraRig,
 * InputController, ResizeObserver, animation loop, and full GPU disposal.
 */
export class EngineContext {
  readonly container: HTMLElement;
  readonly renderer: THREE.WebGLRenderer;
  readonly quality: QualityManager;
  readonly cameraRig: CameraRig;
  readonly input: InputController;

  private currentScene: EngineScene | null = null;
  private resizeObserver: ResizeObserver | null = null;
  private unsubscribeQuality: (() => void) | null = null;

  private rafId: number | null = null;
  private running = false;
  private disposed = false;
  private lastFrameTimeMs = 0;
  private elapsedSeconds = 0;
  private mountToken = 0;

  constructor(options: EngineContextOptions) {
    this.container = options.container;
    this.quality = new QualityManager(options.quality);

    const initialPreset = this.quality.getPreset();
    const rendererParams: THREE.WebGLRendererParameters = {
      antialias: initialPreset.antialias,
      alpha: false,
      powerPreference: 'high-performance',
    };

    this.renderer = options.rendererFactory
      ? options.rendererFactory(rendererParams)
      : new THREE.WebGLRenderer(rendererParams);

    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.quality.applyToRenderer(this.renderer);

    const dom = this.renderer.domElement;
    dom.style.width = '100%';
    dom.style.height = '100%';
    dom.style.display = 'block';
    dom.style.touchAction = 'none';
    this.container.appendChild(dom);

    const { width, height } = this.measureContainer();
    this.cameraRig = new CameraRig({
      aspect: height > 0 ? width / height : 16 / 10,
    });
    this.renderer.setSize(width, height, false);

    this.input = new InputController(dom);

    this.unsubscribeQuality = this.quality.onChange((tier, preset) => {
      this.quality.applyToRenderer(this.renderer);
      this.currentScene?.onQualityChange?.(tier, preset);
    });

    this.bindResizeHandling();
  }

  isDisposed(): boolean {
    return this.disposed;
  }

  getActiveScene(): EngineScene | null {
    return this.currentScene;
  }

  getSceneMountContext(): SceneMountContext {
    return {
      renderer: this.renderer,
      camera: this.cameraRig.camera,
      cameraRig: this.cameraRig,
      input: this.input,
      quality: this.quality,
      container: this.container,
    };
  }

  /**
   * Unmounts any existing scene (disposing its GPU resources) and mounts the next scene.
   */
  async mountScene(nextScene: EngineScene): Promise<void> {
    if (this.disposed) {
      throw new Error('Cannot mount scene on a disposed EngineContext.');
    }

    const token = ++this.mountToken;
    this.unmountCurrentScene();
    this.input.clearVirtualControls();
    this.cameraRig.setBounds(undefined);

    await nextScene.mount(this.getSceneMountContext());

    // If dispose() or another mountScene() ran while awaiting mount(), clean up this scene.
    if (this.disposed || token !== this.mountToken) {
      nextScene.dispose();
      disposeObject3D(nextScene.scene);
      return;
    }

    this.currentScene = nextScene;
    const { width, height } = this.measureContainer();
    nextScene.onResize?.(width, height);
  }

  /**
   * Starts the requestAnimationFrame loop.
   */
  start(): void {
    if (this.disposed || this.running) {
      return;
    }
    this.running = true;
    this.lastFrameTimeMs = performance.now();
    this.rafId = requestAnimationFrame(this.tick);
  }

  /**
   * Pauses the animation loop without disposing resources.
   */
  stop(): void {
    this.running = false;
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
  }

  /**
   * Advances one simulation + render step (also useful for deterministic testing).
   */
  stepFrame(dtSeconds: number): void {
    if (this.disposed) return;

    const clampedDt = Math.max(0, Math.min(dtSeconds, 0.1));
    this.elapsedSeconds += clampedDt;
    this.quality.recordFrame(clampedDt);

    if (this.currentScene) {
      const ctx = this.getSceneMountContext();
      this.currentScene.update(clampedDt, this.elapsedSeconds, ctx);
      this.cameraRig.update(clampedDt);
      this.renderer.render(this.currentScene.scene, this.cameraRig.camera);
    }

    this.input.endFrame();
  }

  /**
   * Forces a resize sync with the container dimensions.
   */
  resize(): void {
    if (this.disposed) return;
    const { width, height } = this.measureContainer();
    if (width <= 0 || height <= 0) return;

    this.cameraRig.setAspect(width / height);
    this.renderer.setSize(width, height, false);
    this.currentScene?.onResize?.(width, height);
  }

  /**
   * Unmounts the active scene, releases all listeners, and disposes the WebGLRenderer.
   * Safe to call multiple times.
   */
  dispose(): void {
    if (this.disposed) {
      return;
    }
    this.disposed = true;
    this.mountToken++;

    this.stop();
    this.unmountCurrentScene();

    if (this.resizeObserver) {
      this.resizeObserver.disconnect();
      this.resizeObserver = null;
    }
    if (typeof window !== 'undefined') {
      window.removeEventListener('resize', this.handleWindowResize);
    }

    if (this.unsubscribeQuality) {
      this.unsubscribeQuality();
      this.unsubscribeQuality = null;
    }

    this.input.dispose();
    this.quality.dispose();

    this.renderer.renderLists?.dispose();
    this.renderer.dispose();

    const dom = this.renderer.domElement;
    if (dom.parentNode === this.container) {
      this.container.removeChild(dom);
    }
  }

  private unmountCurrentScene(): void {
    if (!this.currentScene) {
      return;
    }
    const prev = this.currentScene;
    this.currentScene = null;
    prev.dispose();
    disposeObject3D(prev.scene);
  }

  private measureContainer(): { width: number; height: number } {
    const rect = this.container.getBoundingClientRect();
    const width = Math.max(1, Math.floor(rect.width || this.container.clientWidth || 1280));
    const height = Math.max(1, Math.floor(rect.height || this.container.clientHeight || 800));
    return { width, height };
  }

  private bindResizeHandling(): void {
    if (typeof ResizeObserver !== 'undefined') {
      this.resizeObserver = new ResizeObserver(() => {
        this.resize();
      });
      this.resizeObserver.observe(this.container);
    } else if (typeof window !== 'undefined') {
      window.addEventListener('resize', this.handleWindowResize);
    }
  }

  private readonly handleWindowResize = (): void => {
    this.resize();
  };

  private readonly tick = (nowMs: number): void => {
    if (!this.running || this.disposed) {
      return;
    }

    const dtSeconds = (nowMs - this.lastFrameTimeMs) / 1000;
    this.lastFrameTimeMs = nowMs;
    this.stepFrame(dtSeconds);

    if (this.running && !this.disposed) {
      this.rafId = requestAnimationFrame(this.tick);
    }
  };
}
