import type { EngineContext } from '../engine/EngineContext';
import { disposeObject3D, type EngineScene } from '../engine/SceneInterface';
import { SITE_IDS, type SiteId } from '../state/gameTypes';
import type { ProfileStore } from '../state/profileStore';
import { MasterBuilderScene, type MasterBuilderSceneOptions } from './MasterBuilderScene';
import { TownMapScene, type TownMapSceneOptions } from './TownMapScene';

export type SceneKey = 'town-map' | 'master-builder' | SiteId;

export const ALL_SCENE_KEYS: readonly SceneKey[] = [
  'town-map',
  'master-builder',
  ...SITE_IDS,
];

export function isSiteSceneKey(key: SceneKey): key is SiteId {
  return (SITE_IDS as readonly string[]).includes(key);
}

export interface SiteSceneContextOptions {
  readonly siteId: SiteId;
  readonly store?: ProfileStore;
  readonly onBack?: () => void;
  readonly onComplete?: (siteId: SiteId) => void;
  readonly onProgress?: (currentStep: number, totalSteps: number, hint?: string) => void;
}

export type SceneFactory<T extends EngineScene = EngineScene> = (
  options: SiteSceneContextOptions,
) => T;

export type SceneChangeListener = (key: SceneKey | null, scene: EngineScene | null) => void;

export interface SceneRegistryOptions {
  readonly engine?: EngineContext;
  readonly store?: ProfileStore;
  readonly townMapOptions?: Omit<TownMapSceneOptions, 'store'>;
  readonly masterBuilderOptions?: MasterBuilderSceneOptions;
  readonly siteCallbacks?: Omit<SiteSceneContextOptions, 'siteId' | 'store'>;
  readonly siteFactories?: Partial<Record<SiteId, SceneFactory>>;
}

/**
 * Typed registry connecting TownMapScene, MasterBuilderScene, and all 6 job sites.
 * Manages scene instantiation, safe transitions, and leak-free disposal.
 */
export class SceneRegistry {
  private readonly engine?: EngineContext;
  private readonly store?: ProfileStore;
  private readonly townMapOptions?: Omit<TownMapSceneOptions, 'store'>;
  private readonly masterBuilderOptions?: MasterBuilderSceneOptions;
  private readonly siteCallbacks?: Omit<SiteSceneContextOptions, 'siteId' | 'store'>;

  private readonly siteFactories = new Map<SiteId, SceneFactory>();
  private readonly changeListeners = new Set<SceneChangeListener>();

  private activeKey: SceneKey | null = null;
  private activeScene: EngineScene | null = null;
  private transitionToken = 0;
  private disposed = false;

  constructor(options: SceneRegistryOptions = {}) {
    this.engine = options.engine;
    this.store = options.store;
    this.townMapOptions = options.townMapOptions;
    this.masterBuilderOptions = options.masterBuilderOptions;
    this.siteCallbacks = options.siteCallbacks;

    if (options.siteFactories) {
      this.registerSites(options.siteFactories);
    }
  }

  /**
   * Registers a factory for a specific job site scene.
   */
  registerSite(siteId: SiteId, factory: SceneFactory): void {
    if (this.disposed) {
      throw new Error('Cannot register site on a disposed SceneRegistry.');
    }
    this.siteFactories.set(siteId, factory);
  }

  /**
   * Registers multiple job site scene factories at once.
   */
  registerSites(factories: Partial<Record<SiteId, SceneFactory>>): void {
    for (const siteId of SITE_IDS) {
      const factory = factories[siteId];
      if (factory) {
        this.registerSite(siteId, factory);
      }
    }
  }

  /**
   * Returns true if the registry can instantiate the given SceneKey.
   */
  has(key: SceneKey): boolean {
    if (key === 'town-map' || key === 'master-builder') {
      return true;
    }
    return this.siteFactories.has(key);
  }

  /**
   * Returns all currently registered SceneKeys.
   */
  getRegisteredKeys(): SceneKey[] {
    const keys: SceneKey[] = ['town-map', 'master-builder'];
    for (const siteId of SITE_IDS) {
      if (this.siteFactories.has(siteId)) {
        keys.push(siteId);
      }
    }
    return keys;
  }

  getActiveKey(): SceneKey | null {
    return this.activeKey;
  }

  getActiveScene(): EngineScene | null {
    return this.activeScene;
  }

  onSceneChange(listener: SceneChangeListener): () => void {
    this.changeListeners.add(listener);
    return () => this.changeListeners.delete(listener);
  }

  /**
   * Instantiates a fresh scene for the given SceneKey without mounting it.
   */
  createScene(
    key: SceneKey,
    overrides?: Partial<SiteSceneContextOptions>,
  ): EngineScene {
    if (this.disposed) {
      throw new Error('Cannot create scene from a disposed SceneRegistry.');
    }

    if (key === 'town-map') {
      return new TownMapScene({
        store: this.store,
        ...this.townMapOptions,
      });
    }

    if (key === 'master-builder') {
      return new MasterBuilderScene({
        onBack: this.siteCallbacks?.onBack,
        ...this.masterBuilderOptions,
      });
    }

    const factory = this.siteFactories.get(key);
    if (!factory) {
      throw new Error(`Site scene "${key}" is not registered in SceneRegistry.`);
    }

    return factory({
      siteId: key,
      store: this.store,
      ...this.siteCallbacks,
      ...overrides,
    });
  }

  /**
   * Instantiates, mounts (if EngineContext is attached), and activates the target scene,
   * cleanly disposing any previous scene.
   */
  async switchTo(
    key: SceneKey,
    overrides?: Partial<SiteSceneContextOptions>,
  ): Promise<EngineScene> {
    if (this.disposed) {
      throw new Error('Cannot switch scene on a disposed SceneRegistry.');
    }

    const token = ++this.transitionToken;
    const nextScene = this.createScene(key, overrides);

    if (this.engine) {
      await this.engine.mountScene(nextScene);
      if (this.disposed || token !== this.transitionToken) {
        if (this.engine.getActiveScene() !== nextScene) {
          nextScene.dispose();
          disposeObject3D(nextScene.scene);
        }
        throw new Error(`Scene transition to "${key}" was superseded or disposed.`);
      }
    } else {
      this.disposeStandaloneActiveScene();
    }

    this.activeKey = key;
    this.activeScene = nextScene;
    this.emitSceneChange(key, nextScene);
    return nextScene;
  }

  /**
   * Releases the active scene (if not already disposed by EngineContext) and clears listeners.
   */
  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.transitionToken++;

    if (!this.engine) {
      this.disposeStandaloneActiveScene();
    } else {
      this.activeScene = null;
      this.activeKey = null;
    }

    this.siteFactories.clear();
    this.changeListeners.clear();
  }

  private disposeStandaloneActiveScene(): void {
    if (!this.activeScene) return;
    const prev = this.activeScene;
    this.activeScene = null;
    this.activeKey = null;
    prev.dispose();
    disposeObject3D(prev.scene);
  }

  private emitSceneChange(key: SceneKey | null, scene: EngineScene | null): void {
    for (const listener of this.changeListeners) {
      listener(key, scene);
    }
  }
}
