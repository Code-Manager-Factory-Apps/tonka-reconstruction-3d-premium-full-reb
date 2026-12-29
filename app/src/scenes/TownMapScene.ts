import * as THREE from 'three';
import {
  disposeObject3D,
  type EngineScene,
  type SceneMountContext,
} from '../engine/SceneInterface';
import type { QualityPreset, QualityTier } from '../engine/QualityManager';
import { SITE_IDS, SITES_METADATA, type PlayerProfile, type SiteId } from '../state/gameTypes';
import { profileStore, type ProfileStore } from '../state/profileStore';

export interface TownMapSceneOptions {
  readonly store?: ProfileStore;
  readonly onSelectSite?: (siteId: SiteId) => void;
  readonly onHoverSite?: (siteId: SiteId | null) => void;
  readonly onOpenMasterBuilder?: () => void;
}

interface SiteLandmarkEntry {
  readonly siteId: SiteId;
  readonly root: THREE.Group;
  readonly visualGroup: THREE.Group;
  readonly hitMesh: THREE.Mesh;
  readonly beaconGroup: THREE.Group;
  readonly beaconRing: THREE.Mesh;
  readonly baseRingMaterial: THREE.MeshStandardMaterial;
  readonly basePosition: THREE.Vector3;
  completed: boolean;
  hoverAmount: number;
}

interface AmbientTruck {
  readonly group: THREE.Group;
  readonly wheels: THREE.Mesh[];
  readonly tOffset: number;
  readonly speed: number;
}

interface SiteLayoutSpec {
  readonly position: [number, number, number];
  readonly rotationY: number;
  readonly accentColor: number;
}

const SITE_LAYOUTS: Record<SiteId, SiteLayoutSpec> = {
  garage: { position: [-10.5, 0, -6.5], rotationY: 0.45, accentColor: 0xe63946 },
  quarry: { position: [0, 0, -11.5], rotationY: 0.0, accentColor: 0xd97706 },
  road: { position: [10.5, 0, -6.5], rotationY: -0.5, accentColor: 0x3b82f6 },
  skyscraper: { position: [11.0, 0, 5.5], rotationY: -1.1, accentColor: 0x0ea5e9 },
  snowplow: { position: [0, 0, 11.2], rotationY: Math.PI, accentColor: 0x38bdf8 },
  goldmine: { position: [-10.5, 0, 5.8], rotationY: 1.0, accentColor: 0xf59e0b },
};

function createStarShape(outerRadius: number, innerRadius: number, points = 5): THREE.Shape {
  const shape = new THREE.Shape();
  const step = Math.PI / points;
  for (let i = 0; i < points * 2; i++) {
    const r = i % 2 === 0 ? outerRadius : innerRadius;
    const angle = i * step - Math.PI / 2;
    const x = Math.cos(angle) * r;
    const y = Math.sin(angle) * r;
    if (i === 0) {
      shape.moveTo(x, y);
    } else {
      shape.lineTo(x, y);
    }
  }
  shape.closePath();
  return shape;
}

function createLowPolyTruck(bodyColor: number, cabColor: number): {
  group: THREE.Group;
  wheels: THREE.Mesh[];
} {
  const group = new THREE.Group();
  const wheels: THREE.Mesh[] = [];

  const bodyMat = new THREE.MeshStandardMaterial({
    color: bodyColor,
    roughness: 0.45,
    metalness: 0.15,
  });
  const cabMat = new THREE.MeshStandardMaterial({
    color: cabColor,
    roughness: 0.4,
    metalness: 0.2,
  });
  const glassMat = new THREE.MeshStandardMaterial({
    color: 0x93c5fd,
    roughness: 0.2,
    metalness: 0.4,
  });
  const wheelMat = new THREE.MeshStandardMaterial({
    color: 0x1f2937,
    roughness: 0.85,
    metalness: 0.05,
  });

  const chassis = new THREE.Mesh(new THREE.BoxGeometry(1.0, 0.35, 1.9), bodyMat);
  chassis.position.set(0, 0.38, 0);
  chassis.castShadow = true;
  group.add(chassis);

  const cab = new THREE.Mesh(new THREE.BoxGeometry(0.92, 0.55, 0.72), cabMat);
  cab.position.set(0, 0.78, 0.48);
  cab.castShadow = true;
  group.add(cab);

  const windshield = new THREE.Mesh(new THREE.BoxGeometry(0.76, 0.32, 0.06), glassMat);
  windshield.position.set(0, 0.82, 0.84);
  group.add(windshield);

  const bed = new THREE.Mesh(new THREE.BoxGeometry(0.96, 0.42, 0.95), bodyMat);
  bed.position.set(0, 0.72, -0.45);
  bed.castShadow = true;
  group.add(bed);

  const wheelGeo = new THREE.CylinderGeometry(0.24, 0.24, 0.18, 12);
  wheelGeo.rotateZ(Math.PI / 2);
  const wheelPositions: [number, number, number][] = [
    [-0.52, 0.24, 0.55],
    [0.52, 0.24, 0.55],
    [-0.52, 0.24, -0.52],
    [0.52, 0.24, -0.52],
  ];

  for (const [wx, wy, wz] of wheelPositions) {
    const wheel = new THREE.Mesh(wheelGeo, wheelMat);
    wheel.position.set(wx, wy, wz);
    wheel.castShadow = true;
    group.add(wheel);
    wheels.push(wheel);
  }

  return { group, wheels };
}

/**
 * Stylized 3D Town Map hub diorama with miniature landmarks for all 6 job sites,
 * raycast click-to-enter, hover highlights, spinning gold star beacons for
 * completed sites, and ambient moving construction trucks.
 */
export class TownMapScene implements EngineScene {
  readonly id = 'town-map';
  readonly scene = new THREE.Scene();

  private readonly store: ProfileStore;
  private readonly onSelectSite?: (siteId: SiteId) => void;
  private readonly onHoverSite?: (siteId: SiteId | null) => void;
  private readonly onOpenMasterBuilder?: () => void;

  private readonly landmarks = new Map<SiteId, SiteLandmarkEntry>();
  private readonly pickTargets: THREE.Object3D[] = [];
  private readonly ambientTrucks: AmbientTruck[] = [];
  private readonly roadCurve: THREE.CatmullRomCurve3;

  private masterPlazaBeacon: THREE.Group | null = null;
  private masterUnlocked = false;
  private sunLight: THREE.DirectionalLight | null = null;

  private hoveredSiteId: SiteId | null = null;
  private highlightedSiteId: SiteId | null = null;
  private mountCtx: SceneMountContext | null = null;

  private unsubscribeTap: (() => void) | null = null;
  private unsubscribeWheel: (() => void) | null = null;
  private unsubscribeStore: (() => void) | null = null;
  private disposed = false;

  private readonly truckPosScratch = new THREE.Vector3();
  private readonly truckLookScratch = new THREE.Vector3();

  constructor(options: TownMapSceneOptions = {}) {
    this.store = options.store ?? profileStore;
    this.onSelectSite = options.onSelectSite;
    this.onHoverSite = options.onHoverSite;
    this.onOpenMasterBuilder = options.onOpenMasterBuilder;

    this.roadCurve = new THREE.CatmullRomCurve3(
      [
        new THREE.Vector3(-7.0, 0.08, -4.2),
        new THREE.Vector3(0.0, 0.08, -6.8),
        new THREE.Vector3(7.0, 0.08, -4.0),
        new THREE.Vector3(7.4, 0.08, 3.6),
        new THREE.Vector3(0.0, 0.08, 6.8),
        new THREE.Vector3(-7.2, 0.08, 3.8),
      ],
      true,
      'catmullrom',
      0.5,
    );
  }

  mount(ctx: SceneMountContext): void {
    this.mountCtx = ctx;
    this.disposed = false;

    this.scene.background = new THREE.Color(0x87ceeb);
    this.scene.fog = new THREE.Fog(0x87ceeb, 36, 92);

    this.setupLighting(ctx.quality.getPreset());
    this.buildDioramaBase();
    this.buildTownRoadLoop();
    this.buildCentralPlaza();
    this.buildSiteLandmarks();
    this.buildAmbientTrucks();

    ctx.cameraRig.setOrbitFocus({
      target: new THREE.Vector3(0, 1.2, 0),
      azimuth: 0.42,
      polar: 0.88,
      distance: 27,
      minPolar: 0.38,
      maxPolar: 1.28,
      minDistance: 15,
      maxDistance: 42,
      stiffness: 7.5,
    });
    ctx.cameraRig.snapToTarget();

    this.unsubscribeTap = ctx.input.onPointerTap(() => {
      this.handlePointerTap();
    });

    this.unsubscribeWheel = ctx.input.onWheel((deltaY) => {
      this.mountCtx?.cameraRig.zoomBy(deltaY * 0.015);
    });

    this.unsubscribeStore = this.store.subscribe(() => {
      if (!this.disposed) {
        this.syncProfileState(this.store.getActiveProfile());
      }
    });

    this.syncProfileState(this.store.getActiveProfile());
  }

  /**
   * Immediately updates star beacons and master plaza state from a PlayerProfile snapshot.
   */
  syncProfileState(profile: PlayerProfile): void {
    let completedCount = 0;
    for (const siteId of SITE_IDS) {
      const entry = this.landmarks.get(siteId);
      const isCompleted = Boolean(profile.sites[siteId]?.completed);
      if (isCompleted) {
        completedCount++;
      }
      if (entry) {
        entry.completed = isCompleted;
        entry.beaconGroup.visible = isCompleted;
        entry.beaconRing.visible = isCompleted;
        entry.baseRingMaterial.color.setHex(
          isCompleted ? 0xfacc15 : SITE_LAYOUTS[siteId].accentColor,
        );
        entry.baseRingMaterial.emissive.setHex(isCompleted ? 0x854d0e : 0x000000);
      }
    }

    this.masterUnlocked = profile.masterBuilderUnlocked || completedCount === SITE_IDS.length;
    if (this.masterPlazaBeacon) {
      this.masterPlazaBeacon.visible = this.masterUnlocked;
    }
  }

  /**
   * Programmatically highlights a site landmark (e.g., when hovering a HUD site card).
   */
  setHighlightedSite(siteId: SiteId | null): void {
    this.highlightedSiteId = siteId;
  }

  getHoveredSite(): SiteId | null {
    return this.hoveredSiteId;
  }

  isSiteBeaconVisible(siteId: SiteId): boolean {
    return this.landmarks.get(siteId)?.beaconGroup.visible ?? false;
  }

  getPickTargets(): readonly THREE.Object3D[] {
    return this.pickTargets;
  }

  update(dt: number, elapsed: number, ctx: SceneMountContext): void {
    if (this.disposed) return;

    const pointer = ctx.input.getPointerState();
    if (pointer.isDown && pointer.wasDragged) {
      ctx.cameraRig.orbitBy(-pointer.dragDeltaX * 0.0055, -pointer.dragDeltaY * 0.0045);
    }

    // Raycast hover detection
    const hit = ctx.input.pickFirst(ctx.camera, this.pickTargets, true);
    const nextHovered = this.extractSiteId(hit?.object ?? null);
    if (nextHovered !== this.hoveredSiteId) {
      this.hoveredSiteId = nextHovered;
      ctx.container.style.cursor = nextHovered ? 'pointer' : '';
      this.onHoverSite?.(nextHovered);
    }

    const activeHighlight = this.highlightedSiteId ?? this.hoveredSiteId;

    // Animate landmarks & spinning gold star beacons
    for (const [siteId, entry] of this.landmarks) {
      const targetHover = activeHighlight === siteId ? 1 : 0;
      entry.hoverAmount += (targetHover - entry.hoverAmount) * Math.min(1, dt * 10);

      const scale = 1 + entry.hoverAmount * 0.09;
      entry.visualGroup.scale.setScalar(scale);
      entry.visualGroup.position.y = entry.hoverAmount * 0.25;

      if (entry.completed) {
        entry.beaconGroup.rotation.y += dt * 2.1;
        entry.beaconGroup.position.y = 4.35 + Math.sin(elapsed * 2.8 + entry.basePosition.x) * 0.24;
        entry.beaconRing.rotation.z += dt * 1.4;
        const pulse = 1 + Math.sin(elapsed * 3.5) * 0.08;
        entry.beaconRing.scale.setScalar(pulse);
      }
    }

    // Master plaza trophy beacon animation
    if (this.masterPlazaBeacon && this.masterUnlocked) {
      this.masterPlazaBeacon.rotation.y += dt * 1.8;
      this.masterPlazaBeacon.position.y = 2.5 + Math.sin(elapsed * 2.4) * 0.2;
    }

    // Ambient moving construction trucks along town road loop
    for (const truck of this.ambientTrucks) {
      const t = (elapsed * truck.speed + truck.tOffset) % 1;
      const nextT = (t + 0.01) % 1;
      this.roadCurve.getPointAt(t, this.truckPosScratch);
      this.roadCurve.getPointAt(nextT, this.truckLookScratch);

      truck.group.position.copy(this.truckPosScratch);
      truck.group.position.y += Math.abs(Math.sin(elapsed * 8 + truck.tOffset * 12)) * 0.03;
      truck.group.lookAt(this.truckLookScratch);

      for (const wheel of truck.wheels) {
        wheel.rotation.x += dt * 7.5;
      }
    }
  }

  onQualityChange(_tier: QualityTier, preset: QualityPreset): void {
    if (this.sunLight) {
      this.sunLight.castShadow = preset.shadowsEnabled;
    }
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;

    this.unsubscribeTap?.();
    this.unsubscribeTap = null;
    this.unsubscribeWheel?.();
    this.unsubscribeWheel = null;
    this.unsubscribeStore?.();
    this.unsubscribeStore = null;

    if (this.mountCtx) {
      this.mountCtx.container.style.cursor = '';
      this.mountCtx = null;
    }

    this.landmarks.clear();
    this.pickTargets.length = 0;
    this.ambientTrucks.length = 0;
    disposeObject3D(this.scene);
  }

  private handlePointerTap(): void {
    if (!this.mountCtx || this.disposed) return;

    const hit = this.mountCtx.input.pickFirst(this.mountCtx.camera, this.pickTargets, true);
    const hitObj = hit?.object ?? null;
    const siteId = this.extractSiteId(hitObj);
    if (siteId) {
      this.onSelectSite?.(siteId);
      return;
    }

    if (this.isMasterPlazaHit(hitObj) && this.masterUnlocked) {
      this.onOpenMasterBuilder?.();
    }
  }

  private extractSiteId(object: THREE.Object3D | null): SiteId | null {
    let curr: THREE.Object3D | null = object;
    while (curr) {
      const candidate = curr.userData?.siteId as SiteId | undefined;
      if (candidate && candidate in SITES_METADATA) {
        return candidate;
      }
      curr = curr.parent;
    }
    return null;
  }

  private isMasterPlazaHit(object: THREE.Object3D | null): boolean {
    let curr: THREE.Object3D | null = object;
    while (curr) {
      if (curr.userData?.isMasterPlaza === true) {
        return true;
      }
      curr = curr.parent;
    }
    return false;
  }

  private setupLighting(preset: QualityPreset): void {
    const hemi = new THREE.HemisphereLight(0xe0f2fe, 0x4d7c0f, 0.85);
    this.scene.add(hemi);

    const sun = new THREE.DirectionalLight(0xfffbeb, 1.45);
    sun.position.set(18, 28, 16);
    sun.castShadow = preset.shadowsEnabled;
    sun.shadow.mapSize.set(preset.shadowMapSize, preset.shadowMapSize);
    sun.shadow.camera.near = 2;
    sun.shadow.camera.far = 75;
    const d = 22;
    sun.shadow.camera.left = -d;
    sun.shadow.camera.right = d;
    sun.shadow.camera.top = d;
    sun.shadow.camera.bottom = -d;
    sun.shadow.bias = -0.0005;
    this.scene.add(sun);
    this.sunLight = sun;
  }

  private buildDioramaBase(): void {
    // Island grass meadow
    const islandGeo = new THREE.CylinderGeometry(18.5, 19.8, 2.2, 48);
    const islandMat = new THREE.MeshStandardMaterial({
      color: 0x65a30d,
      roughness: 0.9,
      metalness: 0.0,
    });
    const island = new THREE.Mesh(islandGeo, islandMat);
    island.position.y = -1.1;
    island.receiveShadow = true;
    this.scene.add(island);

    // Earthy cliff rim underneath
    const rimGeo = new THREE.CylinderGeometry(19.7, 17.0, 2.4, 48);
    const rimMat = new THREE.MeshStandardMaterial({
      color: 0x78350f,
      roughness: 0.95,
    });
    const rim = new THREE.Mesh(rimGeo, rimMat);
    rim.position.y = -3.35;
    this.scene.add(rim);

    // Surrounding stylized water plane
    const waterGeo = new THREE.CircleGeometry(72, 48);
    waterGeo.rotateX(-Math.PI / 2);
    const waterMat = new THREE.MeshStandardMaterial({
      color: 0x0284c7,
      roughness: 0.25,
      metalness: 0.15,
    });
    const water = new THREE.Mesh(waterGeo, waterMat);
    water.position.y = -2.2;
    this.scene.add(water);

    // Decorative low-poly town trees
    const trunkMat = new THREE.MeshStandardMaterial({ color: 0x7c2d12, roughness: 0.9 });
    const leafMat = new THREE.MeshStandardMaterial({ color: 0x15803d, roughness: 0.85 });
    const treeCoords: [number, number][] = [
      [-14.5, -1.0],
      [-5.6, -13.2],
      [6.2, -12.6],
      [14.8, -0.5],
      [6.2, 12.8],
      [-6.0, 12.5],
      [-3.5, 2.6],
      [3.8, -2.5],
    ];
    for (const [tx, tz] of treeCoords) {
      const tree = new THREE.Group();
      const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.25, 0.9, 8), trunkMat);
      trunk.position.y = 0.45;
      trunk.castShadow = true;
      tree.add(trunk);

      const foliage = new THREE.Mesh(new THREE.ConeGeometry(0.85, 1.8, 8), leafMat);
      foliage.position.y = 1.65;
      foliage.castShadow = true;
      tree.add(foliage);

      tree.position.set(tx, 0, tz);
      this.scene.add(tree);
    }
  }

  private buildTownRoadLoop(): void {
    const roadGeo = new THREE.TubeGeometry(this.roadCurve, 96, 1.05, 8, true);
    roadGeo.scale(1, 0.08, 1);
    const roadMat = new THREE.MeshStandardMaterial({
      color: 0x334155,
      roughness: 0.85,
    });
    const roadMesh = new THREE.Mesh(roadGeo, roadMat);
    roadMesh.position.y = 0.04;
    roadMesh.receiveShadow = true;
    this.scene.add(roadMesh);
  }

  private buildCentralPlaza(): void {
    const plaza = new THREE.Group();
    plaza.userData.isMasterPlaza = true;

    const pad = new THREE.Mesh(
      new THREE.CylinderGeometry(2.6, 2.8, 0.25, 24),
      new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.7 }),
    );
    pad.position.y = 0.12;
    pad.receiveShadow = true;
    plaza.add(pad);

    const pedestal = new THREE.Mesh(
      new THREE.CylinderGeometry(0.9, 1.15, 1.1, 16),
      new THREE.MeshStandardMaterial({ color: 0xf59e0b, roughness: 0.4, metalness: 0.3 }),
    );
    pedestal.position.y = 0.78;
    pedestal.castShadow = true;
    plaza.add(pedestal);

    const starBeacon = this.createGoldStarMesh(1.0);
    starBeacon.position.y = 2.5;
    starBeacon.visible = false;
    plaza.add(starBeacon);
    this.masterPlazaBeacon = starBeacon;

    this.scene.add(plaza);
    this.pickTargets.push(plaza);
  }

  private buildSiteLandmarks(): void {
    for (const siteId of SITE_IDS) {
      const spec = SITE_LAYOUTS[siteId];
      const root = new THREE.Group();
      root.position.set(spec.position[0], spec.position[1], spec.position[2]);
      root.rotation.y = spec.rotationY;
      root.userData.siteId = siteId;

      const baseRingMaterial = new THREE.MeshStandardMaterial({
        color: spec.accentColor,
        roughness: 0.5,
        metalness: 0.2,
      });
      const basePad = new THREE.Mesh(
        new THREE.CylinderGeometry(2.85, 3.05, 0.22, 24),
        baseRingMaterial,
      );
      basePad.position.y = 0.11;
      basePad.receiveShadow = true;
      root.add(basePad);

      const visualGroup = new THREE.Group();
      this.populateSiteMiniature(siteId, visualGroup);
      root.add(visualGroup);

      // Generous invisible raycast collider so kids can click anywhere on the landmark
      const hitMesh = new THREE.Mesh(
        new THREE.CylinderGeometry(2.95, 2.95, 4.4, 16),
        new THREE.MeshBasicMaterial({ visible: false }),
      );
      hitMesh.position.y = 2.2;
      hitMesh.userData.siteId = siteId;
      root.add(hitMesh);

      // Gold star beacon above completed sites
      const beaconGroup = this.createGoldStarMesh(0.75);
      beaconGroup.position.y = 4.35;
      beaconGroup.visible = false;
      root.add(beaconGroup);

      const beaconRing = new THREE.Mesh(
        new THREE.TorusGeometry(0.95, 0.08, 10, 24),
        new THREE.MeshStandardMaterial({
          color: 0xfef08a,
          emissive: 0xfacc15,
          emissiveIntensity: 0.65,
          roughness: 0.25,
        }),
      );
      beaconRing.rotation.x = Math.PI / 2;
      beaconRing.position.y = 4.35;
      beaconRing.visible = false;
      root.add(beaconRing);

      this.scene.add(root);
      this.pickTargets.push(hitMesh);

      this.landmarks.set(siteId, {
        siteId,
        root,
        visualGroup,
        hitMesh,
        beaconGroup,
        beaconRing,
        baseRingMaterial,
        basePosition: new THREE.Vector3(...spec.position),
        completed: false,
        hoverAmount: 0,
      });
    }
  }

  private createGoldStarMesh(scale: number): THREE.Group {
    const group = new THREE.Group();
    const shape = createStarShape(0.85 * scale, 0.4 * scale, 5);
    const geo = new THREE.ExtrudeGeometry(shape, {
      depth: 0.26 * scale,
      bevelEnabled: true,
      bevelThickness: 0.07 * scale,
      bevelSize: 0.06 * scale,
      bevelSegments: 2,
    });
    geo.center();

    const mat = new THREE.MeshStandardMaterial({
      color: 0xfacc15,
      emissive: 0xb45309,
      emissiveIntensity: 0.45,
      roughness: 0.22,
      metalness: 0.75,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.castShadow = true;
    group.add(mesh);
    return group;
  }

  private populateSiteMiniature(siteId: SiteId, group: THREE.Group): void {
    switch (siteId) {
      case 'garage': {
        const walls = new THREE.Mesh(
          new THREE.BoxGeometry(2.8, 1.6, 2.2),
          new THREE.MeshStandardMaterial({ color: 0xf1f5f9, roughness: 0.6 }),
        );
        walls.position.y = 1.0;
        walls.castShadow = true;
        group.add(walls);

        const roof = new THREE.Mesh(
          new THREE.ConeGeometry(2.3, 1.1, 4),
          new THREE.MeshStandardMaterial({ color: 0xdc2626, roughness: 0.5 }),
        );
        roof.rotation.y = Math.PI / 4;
        roof.position.y = 2.35;
        roof.castShadow = true;
        group.add(roof);

        const door = new THREE.Mesh(
          new THREE.BoxGeometry(1.4, 1.05, 0.15),
          new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.7 }),
        );
        door.position.set(0, 0.72, 1.1);
        group.add(door);
        break;
      }

      case 'quarry': {
        const rockMat = new THREE.MeshStandardMaterial({ color: 0x78716c, roughness: 0.9 });
        const step1 = new THREE.Mesh(new THREE.CylinderGeometry(2.2, 2.4, 0.7, 7), rockMat);
        step1.position.y = 0.55;
        step1.castShadow = true;
        group.add(step1);

        const step2 = new THREE.Mesh(new THREE.CylinderGeometry(1.3, 1.6, 0.8, 7), rockMat);
        step2.position.set(-0.35, 1.25, -0.3);
        step2.castShadow = true;
        group.add(step2);

        const hopper = new THREE.Mesh(
          new THREE.CylinderGeometry(0.7, 0.35, 0.9, 6),
          new THREE.MeshStandardMaterial({ color: 0xd97706, roughness: 0.45 }),
        );
        hopper.position.set(0.7, 1.35, 0.55);
        hopper.castShadow = true;
        group.add(hopper);
        break;
      }

      case 'road': {
        const slab = new THREE.Mesh(
          new THREE.BoxGeometry(3.4, 0.25, 1.7),
          new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.85 }),
        );
        slab.position.y = 0.32;
        slab.receiveShadow = true;
        group.add(slab);

        const stripeMat = new THREE.MeshStandardMaterial({ color: 0xfacc15, roughness: 0.5 });
        for (let i = -1; i <= 1; i++) {
          const stripe = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.05, 0.14), stripeMat);
          stripe.position.set(i * 1.0, 0.46, 0);
          group.add(stripe);
        }

        const coneMat = new THREE.MeshStandardMaterial({ color: 0xf97316, roughness: 0.45 });
        for (const cx of [-1.1, 1.1]) {
          const cone = new THREE.Mesh(new THREE.ConeGeometry(0.22, 0.55, 8), coneMat);
          cone.position.set(cx, 0.72, 0.58);
          cone.castShadow = true;
          group.add(cone);
        }
        break;
      }

      case 'skyscraper': {
        const frameMat = new THREE.MeshStandardMaterial({
          color: 0x0ea5e9,
          roughness: 0.3,
          metalness: 0.45,
        });
        const tower = new THREE.Mesh(new THREE.BoxGeometry(1.65, 2.9, 1.65), frameMat);
        tower.position.y = 1.65;
        tower.castShadow = true;
        group.add(tower);

        const craneMat = new THREE.MeshStandardMaterial({ color: 0xfacc15, roughness: 0.4 });
        const mast = new THREE.Mesh(new THREE.BoxGeometry(0.24, 1.1, 0.24), craneMat);
        mast.position.set(0.3, 3.4, 0.2);
        group.add(mast);

        const jib = new THREE.Mesh(new THREE.BoxGeometry(2.1, 0.18, 0.2), craneMat);
        jib.position.set(-0.2, 3.85, 0.2);
        group.add(jib);
        break;
      }

      case 'snowplow': {
        const snowMat = new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.8 });
        const peak = new THREE.Mesh(new THREE.ConeGeometry(2.1, 2.2, 7), snowMat);
        peak.position.set(0, 1.3, -0.2);
        peak.castShadow = true;
        group.add(peak);

        const pine = new THREE.Mesh(
          new THREE.ConeGeometry(0.55, 1.3, 7),
          new THREE.MeshStandardMaterial({ color: 0x166534, roughness: 0.85 }),
        );
        pine.position.set(1.25, 0.9, 0.75);
        pine.castShadow = true;
        group.add(pine);

        const miniTruck = createLowPolyTruck(0x38bdf8, 0xe0f2fe);
        miniTruck.group.scale.setScalar(0.58);
        miniTruck.group.position.set(-0.9, 0.22, 1.15);
        miniTruck.group.rotation.y = 0.6;
        group.add(miniTruck.group);
        break;
      }

      case 'goldmine': {
        const cliff = new THREE.Mesh(
          new THREE.DodecahedronGeometry(1.75, 0),
          new THREE.MeshStandardMaterial({ color: 0x92400e, roughness: 0.92 }),
        );
        cliff.scale.set(1.2, 0.95, 1.0);
        cliff.position.set(0, 1.25, -0.2);
        cliff.castShadow = true;
        group.add(cliff);

        const arch = new THREE.Mesh(
          new THREE.BoxGeometry(1.15, 1.1, 0.6),
          new THREE.MeshStandardMaterial({ color: 0x1c1917, roughness: 0.95 }),
        );
        arch.position.set(0, 0.75, 1.05);
        group.add(arch);

        const nugget = new THREE.Mesh(
          new THREE.OctahedronGeometry(0.38, 0),
          new THREE.MeshStandardMaterial({
            color: 0xfbbf24,
            emissive: 0x92400e,
            emissiveIntensity: 0.35,
            roughness: 0.2,
            metalness: 0.8,
          }),
        );
        nugget.position.set(1.1, 0.62, 1.15);
        nugget.castShadow = true;
        group.add(nugget);
        break;
      }
    }
  }

  private buildAmbientTrucks(): void {
    const configs: Array<{ body: number; cab: number; offset: number; speed: number }> = [
      { body: 0xfacc15, cab: 0xf59e0b, offset: 0.0, speed: 0.052 },
      { body: 0xef4444, cab: 0xfca5a5, offset: 0.33, speed: 0.048 },
      { body: 0x3b82f6, cab: 0x93c5fd, offset: 0.66, speed: 0.055 },
    ];

    for (const cfg of configs) {
      const { group, wheels } = createLowPolyTruck(cfg.body, cfg.cab);
      group.scale.setScalar(0.65);
      this.scene.add(group);
      this.ambientTrucks.push({
        group,
        wheels,
        tOffset: cfg.offset,
        speed: cfg.speed,
      });
    }
  }
}
