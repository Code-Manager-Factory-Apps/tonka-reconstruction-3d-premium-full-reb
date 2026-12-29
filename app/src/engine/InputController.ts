import * as THREE from 'three';

export type VirtualControlKey = 'forward' | 'backward' | 'left' | 'right' | 'action';

export interface MoveAxes {
  /** +1 = forward/gas, -1 = reverse/brake, 0 = neutral */
  readonly throttle: number;
  /** -1 = steer left, +1 = steer right, 0 = straight */
  readonly steer: number;
}

export interface PointerTapEvent {
  readonly ndcX: number;
  readonly ndcY: number;
  readonly clientX: number;
  readonly clientY: number;
  readonly pointerType: string;
}

export interface PointerState {
  readonly ndcX: number;
  readonly ndcY: number;
  readonly clientX: number;
  readonly clientY: number;
  readonly isDown: boolean;
  readonly pointerType: string;
  readonly dragDeltaX: number;
  readonly dragDeltaY: number;
  readonly wasDragged: boolean;
}

const DRAG_THRESHOLD_PX = 6;

/**
 * Unified pointer/touch/keyboard/virtual-HUD input controller with raycast picking.
 * Cleans up all DOM listeners via AbortController on dispose() to prevent memory leaks.
 */
export class InputController {
  private readonly element: HTMLElement | null;
  private readonly abortController = new AbortController();
  private readonly raycaster = new THREE.Raycaster();
  private readonly ndcScratch = new THREE.Vector2();

  private readonly pressedKeys = new Set<string>();
  private readonly virtualControls: Record<VirtualControlKey, boolean> = {
    forward: false,
    backward: false,
    left: false,
    right: false,
    action: false,
  };

  private activePointerId: number | null = null;
  private pointerDownX = 0;
  private pointerDownY = 0;
  private lastPointerX = 0;
  private lastPointerY = 0;
  private pointerState: PointerState = {
    ndcX: 0,
    ndcY: 0,
    clientX: 0,
    clientY: 0,
    isDown: false,
    pointerType: 'mouse',
    dragDeltaX: 0,
    dragDeltaY: 0,
    wasDragged: false,
  };

  private readonly tapListeners = new Set<(event: PointerTapEvent) => void>();
  private readonly escapeListeners = new Set<() => void>();
  private readonly actionListeners = new Set<() => void>();
  private readonly wheelListeners = new Set<(deltaY: number) => void>();

  private actionQueued = false;
  private disposed = false;

  constructor(element: HTMLElement | null = null) {
    this.element = element;
    this.bindListeners();
  }

  /**
   * Returns a read-only snapshot of current pointer/touch state.
   */
  getPointerState(): PointerState {
    return this.pointerState;
  }

  /**
   * Returns true if a specific KeyboardEvent.code (e.g. 'KeyW', 'Space') is currently held.
   */
  isKeyPressed(code: string): boolean {
    return this.pressedKeys.has(code);
  }

  /**
   * Updates an on-screen virtual vehicle control (drive arrows / gas / action button).
   */
  setVirtualControl(control: VirtualControlKey, active: boolean): void {
    if (this.disposed) return;
    const prev = this.virtualControls[control];
    this.virtualControls[control] = active;
    if (control === 'action' && active && !prev) {
      this.actionQueued = true;
      for (const listener of this.actionListeners) {
        listener();
      }
    }
  }

  /**
   * Releases all virtual on-screen controls (e.g. on scene transition or unboard).
   */
  clearVirtualControls(): void {
    this.virtualControls.forward = false;
    this.virtualControls.backward = false;
    this.virtualControls.left = false;
    this.virtualControls.right = false;
    this.virtualControls.action = false;
  }

  /**
   * Returns normalized throttle/steer axes combining keyboard (WASD/Arrows) and virtual HUD controls.
   */
  getMoveAxes(): MoveAxes {
    const up =
      this.pressedKeys.has('KeyW') ||
      this.pressedKeys.has('ArrowUp') ||
      this.virtualControls.forward;
    const down =
      this.pressedKeys.has('KeyS') ||
      this.pressedKeys.has('ArrowDown') ||
      this.virtualControls.backward;
    const left =
      this.pressedKeys.has('KeyA') ||
      this.pressedKeys.has('ArrowLeft') ||
      this.virtualControls.left;
    const right =
      this.pressedKeys.has('KeyD') ||
      this.pressedKeys.has('ArrowRight') ||
      this.virtualControls.right;

    return {
      throttle: (up ? 1 : 0) - (down ? 1 : 0),
      steer: (right ? 1 : 0) - (left ? 1 : 0),
    };
  }

  /**
   * Returns true while Space or virtual action button is held.
   */
  isActionPressed(): boolean {
    return this.pressedKeys.has('Space') || this.virtualControls.action;
  }

  /**
   * Edge-triggered check for Space / virtual action press; consumes the queued flag.
   */
  consumeAction(): boolean {
    if (!this.actionQueued) {
      return false;
    }
    this.actionQueued = false;
    return true;
  }

  /**
   * Raycasts from the current pointer NDC coordinates against the supplied Three.js objects.
   */
  pick(camera: THREE.Camera, targets: THREE.Object3D[], recursive = true): THREE.Intersection[] {
    if (this.disposed || targets.length === 0) {
      return [];
    }
    this.ndcScratch.set(this.pointerState.ndcX, this.pointerState.ndcY);
    this.raycaster.setFromCamera(this.ndcScratch, camera);
    return this.raycaster.intersectObjects(targets, recursive);
  }

  /**
   * Returns the closest raycast intersection against targets, or null if none hit.
   */
  pickFirst(camera: THREE.Camera, targets: THREE.Object3D[], recursive = true): THREE.Intersection | null {
    const hits = this.pick(camera, targets, recursive);
    return hits.length > 0 ? hits[0] : null;
  }

  onPointerTap(listener: (event: PointerTapEvent) => void): () => void {
    this.tapListeners.add(listener);
    return () => this.tapListeners.delete(listener);
  }

  onEscape(listener: () => void): () => void {
    this.escapeListeners.add(listener);
    return () => this.escapeListeners.delete(listener);
  }

  onAction(listener: () => void): () => void {
    this.actionListeners.add(listener);
    return () => this.actionListeners.delete(listener);
  }

  onWheel(listener: (deltaY: number) => void): () => void {
    this.wheelListeners.add(listener);
    return () => this.wheelListeners.delete(listener);
  }

  /**
   * Resets per-frame drag deltas at the end of an EngineContext frame.
   */
  endFrame(): void {
    if (this.pointerState.dragDeltaX !== 0 || this.pointerState.dragDeltaY !== 0) {
      this.pointerState = {
        ...this.pointerState,
        dragDeltaX: 0,
        dragDeltaY: 0,
      };
    }
  }

  /**
   * Releases all DOM event listeners, callback sets, and held input state.
   */
  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.abortController.abort();
    this.pressedKeys.clear();
    this.clearVirtualControls();
    this.tapListeners.clear();
    this.escapeListeners.clear();
    this.actionListeners.clear();
    this.wheelListeners.clear();
    this.activePointerId = null;
    this.actionQueued = false;
  }

  private bindListeners(): void {
    const signal = this.abortController.signal;

    if (typeof window !== 'undefined') {
      window.addEventListener('keydown', this.handleKeyDown, { signal });
      window.addEventListener('keyup', this.handleKeyUp, { signal });
      window.addEventListener('blur', this.handleWindowBlur, { signal });
    }

    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', this.handleVisibilityChange, { signal });
    }

    if (this.element) {
      this.element.addEventListener('pointerdown', this.handlePointerDown, { signal });
      this.element.addEventListener('pointermove', this.handlePointerMove, { signal });
      this.element.addEventListener('pointerup', this.handlePointerUp, { signal });
      this.element.addEventListener('pointercancel', this.handlePointerCancel, { signal });
      this.element.addEventListener('wheel', this.handleWheel, { signal, passive: true });
    }
  }

  private updatePointerCoords(clientX: number, clientY: number): { ndcX: number; ndcY: number } {
    if (!this.element) {
      return { ndcX: 0, ndcY: 0 };
    }
    const rect = this.element.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) {
      return { ndcX: 0, ndcY: 0 };
    }
    const ndcX = ((clientX - rect.left) / rect.width) * 2 - 1;
    const ndcY = -((clientY - rect.top) / rect.height) * 2 + 1;
    return {
      ndcX: Math.max(-1, Math.min(1, ndcX)),
      ndcY: Math.max(-1, Math.min(1, ndcY)),
    };
  }

  private readonly handleKeyDown = (event: KeyboardEvent): void => {
    if (this.disposed) return;

    // Ignore shortcuts when typing inside an input (e.g. profile name editor)
    const target = event.target as HTMLElement | null;
    if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)) {
      return;
    }

    const wasHeld = this.pressedKeys.has(event.code);
    this.pressedKeys.add(event.code);

    if (event.code === 'Space' && !wasHeld) {
      this.actionQueued = true;
      for (const listener of this.actionListeners) {
        listener();
      }
    }

    if (event.code === 'Escape' && !wasHeld) {
      for (const listener of this.escapeListeners) {
        listener();
      }
    }
  };

  private readonly handleKeyUp = (event: KeyboardEvent): void => {
    this.pressedKeys.delete(event.code);
  };

  private readonly handleWindowBlur = (): void => {
    this.pressedKeys.clear();
    this.clearVirtualControls();
    this.activePointerId = null;
    this.pointerState = {
      ...this.pointerState,
      isDown: false,
      dragDeltaX: 0,
      dragDeltaY: 0,
    };
  };

  private readonly handleVisibilityChange = (): void => {
    if (typeof document !== 'undefined' && document.hidden) {
      this.handleWindowBlur();
    }
  };

  private readonly handlePointerDown = (event: PointerEvent): void => {
    if (this.disposed) return;
    if (event.button !== 0 && event.pointerType === 'mouse') return;

    this.activePointerId = event.pointerId;
    this.pointerDownX = event.clientX;
    this.pointerDownY = event.clientY;
    this.lastPointerX = event.clientX;
    this.lastPointerY = event.clientY;

    const { ndcX, ndcY } = this.updatePointerCoords(event.clientX, event.clientY);
    this.pointerState = {
      ndcX,
      ndcY,
      clientX: event.clientX,
      clientY: event.clientY,
      isDown: true,
      pointerType: event.pointerType,
      dragDeltaX: 0,
      dragDeltaY: 0,
      wasDragged: false,
    };
  };

  private readonly handlePointerMove = (event: PointerEvent): void => {
    if (this.disposed) return;
    const { ndcX, ndcY } = this.updatePointerCoords(event.clientX, event.clientY);

    if (this.pointerState.isDown && this.activePointerId === event.pointerId) {
      const dx = event.clientX - this.lastPointerX;
      const dy = event.clientY - this.lastPointerY;
      this.lastPointerX = event.clientX;
      this.lastPointerY = event.clientY;

      const totalDist = Math.hypot(event.clientX - this.pointerDownX, event.clientY - this.pointerDownY);
      this.pointerState = {
        ndcX,
        ndcY,
        clientX: event.clientX,
        clientY: event.clientY,
        isDown: true,
        pointerType: event.pointerType,
        dragDeltaX: this.pointerState.dragDeltaX + dx,
        dragDeltaY: this.pointerState.dragDeltaY + dy,
        wasDragged: this.pointerState.wasDragged || totalDist >= DRAG_THRESHOLD_PX,
      };
      return;
    }

    this.pointerState = {
      ...this.pointerState,
      ndcX,
      ndcY,
      clientX: event.clientX,
      clientY: event.clientY,
      pointerType: event.pointerType,
    };
  };

  private readonly handlePointerUp = (event: PointerEvent): void => {
    if (this.disposed || this.activePointerId !== event.pointerId) return;

    const { ndcX, ndcY } = this.updatePointerCoords(event.clientX, event.clientY);
    const totalDist = Math.hypot(event.clientX - this.pointerDownX, event.clientY - this.pointerDownY);
    const wasTap = !this.pointerState.wasDragged && totalDist < DRAG_THRESHOLD_PX;

    this.activePointerId = null;
    this.pointerState = {
      ndcX,
      ndcY,
      clientX: event.clientX,
      clientY: event.clientY,
      isDown: false,
      pointerType: event.pointerType,
      dragDeltaX: 0,
      dragDeltaY: 0,
      wasDragged: !wasTap,
    };

    if (wasTap) {
      const tapEvent: PointerTapEvent = {
        ndcX,
        ndcY,
        clientX: event.clientX,
        clientY: event.clientY,
        pointerType: event.pointerType,
      };
      for (const listener of this.tapListeners) {
        listener(tapEvent);
      }
    }
  };

  private readonly handlePointerCancel = (event: PointerEvent): void => {
    if (this.activePointerId !== event.pointerId) return;
    this.activePointerId = null;
    this.pointerState = {
      ...this.pointerState,
      isDown: false,
      dragDeltaX: 0,
      dragDeltaY: 0,
    };
  };

  private readonly handleWheel = (event: WheelEvent): void => {
    if (this.disposed) return;
    for (const listener of this.wheelListeners) {
      listener(event.deltaY);
    }
  };
}
