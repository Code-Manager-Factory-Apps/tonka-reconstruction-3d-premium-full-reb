import React, { useEffect, useRef } from 'react';
import * as THREE from 'three';
import type { SoundEngine } from '../audio/SoundEngine';
import { EngineContext } from '../engine/EngineContext';
import type { QualityTier } from '../engine/QualityManager';
import {
  disposeObject3D,
  type EngineScene,
  type SceneMountContext,
} from '../engine/SceneInterface';
import {
  SceneRegistry,
  type SceneFactory,
  type SiteSceneContextOptions,
} from '../scenes/SceneRegistry';
import {
  RepairGarageSite,
  type GameSiteScene,
  type SiteHudSnapshot,
} from '../scenes/sites/RepairGarageSite';
import { RoadBuilderSite } from '../scenes/sites/RoadBuilderSite';
import { RockQuarrySite } from '../scenes/sites/RockQuarrySite';
import type { SiteId } from '../state/gameTypes';
import type { ProfileStore } from '../state/profileStore';
import type { SiteHudState } from './SiteHud';

export interface SiteRuntimeBridge {
  readonly onHudChange: (hud: SiteHudState) => void;
  readonly onSiteWin: (siteId: SiteId) => void;
  readonly soundEngine: SoundEngine;
}

export interface ActiveSiteHandle {
  handleAction(actionId: string): void;
  reset(): void;
  setDriveInput(input: {
    forward?: boolean;
    backward?: boolean;
    left?: boolean;
    right?: boolean;
    action?: boolean;
  }): void;
}

function mapSnapshotToHudState(snapshot: SiteHudSnapshot): SiteHudState {
  return {
    siteId: snapshot.siteId,
    title: snapshot.title,
    progressLabel: snapshot.progressLabel,
    progressCurrent: snapshot.progressCurrent,
    progressTarget: snapshot.progressTarget,
    hint: snapshot.hint,
    won: snapshot.won,
    showDriveControls: snapshot.showDriveControls,
    actions: snapshot.actions,
  };
}

/**
 * Adapts a GameSiteScene (Sites 1-3 contract) to EngineScene so EngineContext
 * and SceneRegistry manage its lifecycle, input, and GPU disposal uniformly.
 */
export function wrapGameSiteScene(
  gameSite: GameSiteScene,
  bridge: SiteRuntimeBridge,
): EngineScene & ActiveSiteHandle {
  const scene = new THREE.Scene();
  let unsubTap: (() => void) | null = null;
  let winNotified = false;

  const emitHud = () => {
    bridge.onHudChange(mapSnapshotToHudState(gameSite.getHudState()));
  };

  return {
    id: gameSite.siteId,
    scene,
    mount(ctx: SceneMountContext) {
      winNotified = false;
      gameSite.mount(scene, ctx.camera, ctx.renderer.domElement, {
        onHudChange: (snapshot) => {
          bridge.onHudChange(mapSnapshotToHudState(snapshot));
        },
        onWin: (wonSiteId) => {
          if (winNotified) return;
          winNotified = true;
          bridge.soundEngine.play('fanfare');
          bridge.onSiteWin(wonSiteId);
        },
        onSfx: (sfx) => {
          if (sfx === 'win') {
            bridge.soundEngine.play('fanfare');
          } else if (sfx === 'error') {
            bridge.soundEngine.play('rock-thud');
          } else if (sfx === 'engine') {
            bridge.soundEngine.play('pump');
          } else {
            bridge.soundEngine.play(sfx);
          }
        },
      });

      unsubTap = ctx.input.onPointerTap((tap) => {
        gameSite.handlePointerDown(tap.ndcX, tap.ndcY);
      });

      emitHud();
    },
    update(dt: number, _elapsed: number, ctx: SceneMountContext) {
      const axes = ctx.input.getMoveAxes();
      const action = ctx.input.consumeAction() || ctx.input.isActionPressed();
      gameSite.update(dt, {
        forward: axes.throttle > 0,
        backward: axes.throttle < 0,
        left: axes.steer < 0,
        right: axes.steer > 0,
        action,
      });
    },
    handleAction(actionId: string) {
      gameSite.handleAction(actionId);
    },
    reset() {
      winNotified = false;
      gameSite.reset();
      emitHud();
    },
    setDriveInput(input) {
      gameSite.setDriveInput(input);
    },
    dispose() {
      unsubTap?.();
      unsubTap = null;
      gameSite.dispose();
      disposeObject3D(scene);
    },
  };
}

export interface CanvasViewportReadyPayload {
  readonly engine: EngineContext;
  readonly registry: SceneRegistry;
}

export interface CanvasViewportProps {
  readonly initialQuality: QualityTier;
  readonly store: ProfileStore;
  readonly soundEngine: SoundEngine;
  readonly siteBridge: SiteRuntimeBridge;
  readonly onSelectSiteFrom3D: (siteId: SiteId) => void;
  readonly onHoverSiteFrom3D: (siteId: SiteId | null) => void;
  readonly onOpenMasterBuilderFrom3D: () => void;
  readonly onBackFromScene: () => void;
  readonly extraSiteFactories?: Partial<Record<SiteId, SceneFactory>>;
  readonly onReady: (payload: CanvasViewportReadyPayload) => void;
}

export const CanvasViewport: React.FC<CanvasViewportProps> = ({
  initialQuality,
  store,
  soundEngine,
  siteBridge,
  onSelectSiteFrom3D,
  onHoverSiteFrom3D,
  onOpenMasterBuilderFrom3D,
  onBackFromScene,
  extraSiteFactories,
  onReady,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);

  // Keep latest callbacks in refs so EngineContext/SceneRegistry never need re-creation.
  const callbacksRef = useRef({
    siteBridge,
    onSelectSiteFrom3D,
    onHoverSiteFrom3D,
    onOpenMasterBuilderFrom3D,
    onBackFromScene,
    onReady,
  });
  callbacksRef.current = {
    siteBridge,
    onSelectSiteFrom3D,
    onHoverSiteFrom3D,
    onOpenMasterBuilderFrom3D,
    onBackFromScene,
    onReady,
  };

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const engine = new EngineContext({
      container,
      quality: { initialTier: initialQuality },
    });

    const bridgeProxy: SiteRuntimeBridge = {
      onHudChange: (hud) => callbacksRef.current.siteBridge.onHudChange(hud),
      onSiteWin: (siteId) => callbacksRef.current.siteBridge.onSiteWin(siteId),
      soundEngine,
    };

    const siteFactories: Partial<Record<SiteId, SceneFactory>> = {
      garage: (_opts: SiteSceneContextOptions) =>
        wrapGameSiteScene(new RepairGarageSite(), bridgeProxy),
      quarry: (_opts: SiteSceneContextOptions) =>
        wrapGameSiteScene(new RockQuarrySite(), bridgeProxy),
      road: (_opts: SiteSceneContextOptions) =>
        wrapGameSiteScene(new RoadBuilderSite(), bridgeProxy),
      ...extraSiteFactories,
    };

    const registry = new SceneRegistry({
      engine,
      store,
      townMapOptions: {
        onSelectSite: (siteId) => callbacksRef.current.onSelectSiteFrom3D(siteId),
        onHoverSite: (siteId) => callbacksRef.current.onHoverSiteFrom3D(siteId),
        onOpenMasterBuilder: () => callbacksRef.current.onOpenMasterBuilderFrom3D(),
      },
      masterBuilderOptions: {
        onBack: () => callbacksRef.current.onBackFromScene(),
      },
      siteCallbacks: {
        onBack: () => callbacksRef.current.onBackFromScene(),
      },
      siteFactories,
    });

    engine.start();
    callbacksRef.current.onReady({ engine, registry });

    return () => {
      registry.dispose();
      engine.dispose();
    };
  }, [initialQuality, store, soundEngine, extraSiteFactories]);

  return (
    <div
      ref={containerRef}
      className="canvas-viewport"
      data-testid="canvas-viewport"
    />
  );
};
