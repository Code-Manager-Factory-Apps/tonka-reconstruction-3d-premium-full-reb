import * as THREE from 'three';
import type {
  DriveInputState,
  GameSiteScene,
  SiteHudAction,
  SiteHudSnapshot,
  SiteSceneCallbacks,
} from './RepairGarageSite';
import {
  clampQuarryPosition,
  createRockQuarryState,
  crushBoulder,
  deliverDumpTruckLoad,
  findNearestIntactBoulder,
  isRockQuarryWon,
  loadDumpTruck,
  QUARRY_BOUNDS,
  QUARRY_CRUSHER_ZONE,
  QUARRY_LOADING_ZONE,
  QUARRY_TARGET_BOULDERS,
  QUARRY_TARGET_LOADS,
  QuarryVehicleId,
  resetRockQuarryState,
  RockQuarryState,
  selectQuarryVehicle,
  updateQuarryVehiclePose,
} from './rockQuarryLogic';

interface DustParticle {
  mesh: THREE.Mesh;
  vel: THREE.Vector3;
  life: number;
  maxLife: number;
}

interface BoulderVisual {
  id: string;
  root: THREE.Group;
  rockMesh: THREE.Mesh;
  gravelMesh: THREE.Mesh;
}

export class RockQuarrySite implements GameSiteScene {
  public readonly siteId = 'quarry' as const;
  public readonly title = 'Rock Quarry';

  private state: RockQuarryState = createRockQuarryState();
  private scene: THREE.Scene | null = null;
  private camera: THREE.PerspectiveCamera | null = null;
  private domElement: HTMLElement | null = null;
  private callbacks: SiteSceneCallbacks = {};

  private rootGroup: THREE.Group | null = null;
  private floorMesh: THREE.Mesh | null = null;
  private dozerGroup: THREE.Group | null = null;
  private truckGroup: THREE.Group | null = null;
  private truckCargoMesh: THREE.Mesh | null = null;
  private crusherRoller: THREE.Mesh | null = null;
  private boulders: Map<string, BoulderVisual> = new Map();
  private particles: DustParticle[] = [];
  private interactables: THREE.Object3D[] = [];
  private raycaster = new THREE.Raycaster();

  private driveInput: DriveInputState = {
    forward: false,
    backward: false,
    left: false,
    right: false,
    action: false,
  };
  private steerTarget: {
    x: number;
    z: number;
    onArrive?: () => void;
  } | null = null;

  private winNotified = false;
  private elapsed = 0;
  private disposables: Array<{ dispose: () => void }> = [];
  private boundPointerDown: ((e: PointerEvent) => void) | null = null;
  private boundKeyDown: ((e: KeyboardEvent) => void) | null = null;
  private boundKeyUp: ((e: KeyboardEvent) => void) | null = null;

  public mount(
    scene: THREE.Scene,
    camera: THREE.PerspectiveCamera,
    domElement: HTMLElement | null,
    callbacks: SiteSceneCallbacks = {}
  ): void {
    this.dispose();
    this.scene = scene;
    this.camera = camera;
    this.domElement = domElement;
    this.callbacks = callbacks;
    this.state = createRockQuarryState();
    this.winNotified = false;
    this.steerTarget = null;
    this.elapsed = 0;

    this.rootGroup = new THREE.Group();
    this.rootGroup.name = 'rock-quarry-root';
    this.scene.add(this.rootGroup);

    this.buildEnvironment(this.rootGroup);
    this.buildZones(this.rootGroup);
    this.buildBoulders(this.rootGroup);
    this.buildVehicles(this.rootGroup);
    this.syncVisuals();

    this.camera.position.set(
      this.state.dozerPose.x,
      15,
      this.state.dozerPose.z + 16
    );
    this.camera.lookAt(this.state.dozerPose.x, 0.5, this.state.dozerPose.z);

    if (this.domElement) {
      this.boundPointerDown = (e: PointerEvent) => {
        if (!this.domElement) return;
        const rect = this.domElement.getBoundingClientRect();
        if (rect.width <= 0 || rect.height <= 0) return;
        const ndcX = ((e.clientX - rect.left) / rect.width) * 2 - 1;
        const ndcY = -((e.clientY - rect.top) / rect.height) * 2 + 1;
        this.handlePointerDown(ndcX, ndcY);
      };
      this.domElement.addEventListener('pointerdown', this.boundPointerDown);
    }

    if (typeof window !== 'undefined') {
      this.boundKeyDown = (e: KeyboardEvent) => this.onKey(e, true);
      this.boundKeyUp = (e: KeyboardEvent) => this.onKey(e, false);
      window.addEventListener('keydown', this.boundKeyDown);
      window.addEventListener('keyup', this.boundKeyUp);
    }

    this.emitHud();
  }

  private onKey(e: KeyboardEvent, down: boolean): void {
    const k = e.key.toLowerCase();
    if (k === 'w' || e.key === 'ArrowUp') {
      this.driveInput.forward = down;
      if (down) this.steerTarget = null;
    } else if (k === 's' || e.key === 'ArrowDown') {
      this.driveInput.backward = down;
      if (down) this.steerTarget = null;
    } else if (k === 'a' || e.key === 'ArrowLeft') {
      this.driveInput.left = down;
      if (down) this.steerTarget = null;
    } else if (k === 'd' || e.key === 'ArrowRight') {
      this.driveInput.right = down;
      if (down) this.steerTarget = null;
    } else if (e.key === ' ') {
      e.preventDefault();
      this.driveInput.action = down;
      if (down) this.triggerContextAction();
    } else if (down && k === '1') {
      this.handleAction('vehicle:dozer');
    } else if (down && k === '2') {
      this.handleAction('vehicle:dump-truck');
    } else if (down && k === 'r') {
      this.reset();
    }
  }

  public setDriveInput(input: Partial<DriveInputState>): void {
    if (input.forward !== undefined) this.driveInput.forward = input.forward;
    if (input.backward !== undefined) this.driveInput.backward = input.backward;
    if (input.left !== undefined) this.driveInput.left = input.left;
    if (input.right !== undefined) this.driveInput.right = input.right;
    if (input.action !== undefined) {
      this.driveInput.action = input.action;
      if (input.action) this.triggerContextAction();
    }
    if (
      input.forward ||
      input.backward ||
      input.left ||
      input.right
    ) {
      this.steerTarget = null;
    }
  }

  public handlePointerDown(ndcX: number, ndcY: number): boolean {
    if (!this.camera) return false;
    this.raycaster.setFromCamera(new THREE.Vector2(ndcX, ndcY), this.camera);

    const hits = this.raycaster.intersectObjects(this.interactables, true);
    for (const hit of hits) {
      let obj: THREE.Object3D | null = hit.object;
      while (obj) {
        const vehicleId = obj.userData?.vehicleId as QuarryVehicleId | undefined;
        if (vehicleId) {
          this.handleAction(`vehicle:${vehicleId}`);
          return true;
        }
        const boulderId = obj.userData?.boulderId as string | undefined;
        if (boulderId) {
          const boulder = this.state.boulders.find((b) => b.id === boulderId);
          if (boulder && !boulder.crushed) {
            this.state = selectQuarryVehicle(this.state, 'dozer');
            this.steerTarget = {
              x: boulder.x,
              z: boulder.z,
              onArrive: () => this.tryCrushBoulder(boulder.id),
            };
            this.callbacks.onSfx?.('click');
            this.emitHud();
            return true;
          }
        }
        const zoneId = obj.userData?.zoneId as
          | 'loading'
          | 'crusher'
          | undefined;
        if (zoneId === 'loading') {
          this.state = selectQuarryVehicle(this.state, 'dump-truck');
          this.steerTarget = {
            x: QUARRY_LOADING_ZONE.x,
            z: QUARRY_LOADING_ZONE.z,
            onArrive: () => this.tryLoadTruck(),
          };
          this.callbacks.onSfx?.('click');
          this.emitHud();
          return true;
        }
        if (zoneId === 'crusher') {
          this.state = selectQuarryVehicle(this.state, 'dump-truck');
          this.steerTarget = {
            x: QUARRY_CRUSHER_ZONE.x,
            z: QUARRY_CRUSHER_ZONE.z,
            onArrive: () => this.tryDeliverLoad(),
          };
          this.callbacks.onSfx?.('click');
          this.emitHud();
          return true;
        }
        obj = obj.parent;
      }
    }

    if (this.floorMesh) {
      const floorHits = this.raycaster.intersectObject(this.floorMesh, false);
      if (floorHits.length > 0) {
        const pt = clampQuarryPosition(
          floorHits[0].point.x,
          floorHits[0].point.z
        );
        this.steerTarget = { x: pt.x, z: pt.z };
        this.callbacks.onSfx?.('click');
        return true;
      }
    }
    return false;
  }

  public handleAction(actionId: string): void {
    if (actionId === 'reset') {
      this.reset();
      return;
    }
    if (actionId === 'vehicle:dozer') {
      this.steerTarget = null;
      this.state = selectQuarryVehicle(this.state, 'dozer');
      this.callbacks.onSfx?.('click');
      this.emitHud();
      return;
    }
    if (actionId === 'vehicle:dump-truck') {
      this.steerTarget = null;
      this.state = selectQuarryVehicle(this.state, 'dump-truck');
      this.callbacks.onSfx?.('click');
      this.emitHud();
      return;
    }
    if (actionId === 'action') {
      this.triggerContextAction();
    }
  }

  private triggerContextAction(): void {
    if (this.state.activeVehicle === 'dozer') {
      const near = findNearestIntactBoulder(
        this.state,
        this.state.dozerPose.x,
        this.state.dozerPose.z,
        2.8
      );
      if (near) {
        this.tryCrushBoulder(near.id);
      }
    } else {
      const tp = this.state.truckPose;
      const distLoad = Math.hypot(
        tp.x - QUARRY_LOADING_ZONE.x,
        tp.z - QUARRY_LOADING_ZONE.z
      );
      const distCrusher = Math.hypot(
        tp.x - QUARRY_CRUSHER_ZONE.x,
        tp.z - QUARRY_CRUSHER_ZONE.z
      );
      if (distLoad <= QUARRY_LOADING_ZONE.radius) {
        this.tryLoadTruck();
      } else if (distCrusher <= QUARRY_CRUSHER_ZONE.radius) {
        this.tryDeliverLoad();
      }
    }
  }

  private tryCrushBoulder(boulderId: string): void {
    const res = crushBoulder(this.state, boulderId);
    this.state = res.state;
    if (res.outcome === 'boulder-crushed' || res.outcome === 'site-won') {
      const b = this.state.boulders.find((item) => item.id === boulderId);
      if (b) {
        this.spawnDust(new THREE.Vector3(b.x, 0.7, b.z), 0x9ca3af, 14);
      }
      this.callbacks.onSfx?.('ratchet');
      this.syncVisuals();
      this.emitHud();
      this.checkWin();
    }
  }

  private tryLoadTruck(): void {
    const res = loadDumpTruck(this.state);
    this.state = res.state;
    if (res.outcome === 'truck-loaded') {
      this.spawnDust(
        new THREE.Vector3(QUARRY_LOADING_ZONE.x, 1.2, QUARRY_LOADING_ZONE.z),
        0xd4a373,
        10
      );
      this.callbacks.onSfx?.('click');
    } else if (res.outcome === 'need-gravel') {
      this.callbacks.onSfx?.('error');
    }
    this.syncVisuals();
    this.emitHud();
  }

  private tryDeliverLoad(): void {
    const res = deliverDumpTruckLoad(this.state);
    this.state = res.state;
    if (res.outcome === 'load-delivered' || res.outcome === 'site-won') {
      this.spawnDust(
        new THREE.Vector3(QUARRY_CRUSHER_ZONE.x, 1.8, QUARRY_CRUSHER_ZONE.z),
        0xfca311,
        16
      );
      this.callbacks.onSfx?.('engine');
      this.syncVisuals();
      this.emitHud();
      this.checkWin();
    } else if (res.outcome === 'truck-empty') {
      this.callbacks.onSfx?.('error');
      this.emitHud();
    }
  }

  private checkWin(): void {
    if (isRockQuarryWon(this.state) && !this.winNotified) {
      this.winNotified = true;
      this.callbacks.onSfx?.('win');
      this.callbacks.onWin?.(this.siteId);
    }
  }

  public update(dt: number, input?: Partial<DriveInputState>): void {
    this.elapsed += dt;
    if (input) this.setDriveInput(input);

    if (this.crusherRoller) {
      this.crusherRoller.rotation.x += dt * 3.5;
    }

    const activeId = this.state.activeVehicle;
    const pose =
      activeId === 'dozer' ? this.state.dozerPose : this.state.truckPose;
    let { x, z, heading } = pose;
    const speed = activeId === 'dozer' ? 8.5 : 10.0;
    const turnSpeed = 3.0;

    if (this.steerTarget) {
      const dx = this.steerTarget.x - x;
      const dz = this.steerTarget.z - z;
      const dist = Math.hypot(dx, dz);
      if (dist < 1.1) {
        const cb = this.steerTarget.onArrive;
        this.steerTarget = null;
        cb?.();
      } else {
        heading = Math.atan2(dx, dz);
        const step = Math.min(dist, speed * dt);
        x += (dx / dist) * step;
        z += (dz / dist) * step;
      }
    } else {
      if (this.driveInput.left) heading += turnSpeed * dt;
      if (this.driveInput.right) heading -= turnSpeed * dt;
      const moveDir =
        (this.driveInput.forward ? 1 : 0) - (this.driveInput.backward ? 1 : 0);
      if (moveDir !== 0) {
        x += Math.sin(heading) * moveDir * speed * dt;
        z += Math.cos(heading) * moveDir * speed * dt;
      }
    }

    this.state = updateQuarryVehiclePose(this.state, activeId, x, z, heading);

    // Auto-interact on proximity while driving
    if (activeId === 'dozer') {
      const near = findNearestIntactBoulder(
        this.state,
        this.state.dozerPose.x,
        this.state.dozerPose.z,
        1.85
      );
      if (near) {
        this.tryCrushBoulder(near.id);
      }
    } else {
      const tp = this.state.truckPose;
      if (
        !this.state.truckHasLoad &&
        this.state.crushedCount > 0 &&
        Math.hypot(tp.x - QUARRY_LOADING_ZONE.x, tp.z - QUARRY_LOADING_ZONE.z) <
          2.2
      ) {
        this.tryLoadTruck();
      } else if (
        this.state.truckHasLoad &&
        Math.hypot(tp.x - QUARRY_CRUSHER_ZONE.x, tp.z - QUARRY_CRUSHER_ZONE.z) <
          2.4
      ) {
        this.tryDeliverLoad();
      }
    }

    this.syncVehicleTransforms();

    if (this.camera) {
      const targetPose =
        this.state.activeVehicle === 'dozer'
          ? this.state.dozerPose
          : this.state.truckPose;
      const desiredPos = new THREE.Vector3(
        targetPose.x,
        15,
        targetPose.z + 15.5
      );
      this.camera.position.lerp(desiredPos, Math.min(1, dt * 5));
      this.camera.lookAt(targetPose.x, 0.5, targetPose.z);
    }

    // Update dust particles
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.life -= dt;
      if (p.life <= 0) {
        this.rootGroup?.remove(p.mesh);
        this.particles.splice(i, 1);
        continue;
      }
      p.vel.y -= 8.0 * dt;
      p.mesh.position.addScaledVector(p.vel, dt);
      p.mesh.scale.setScalar(Math.max(0.05, p.life / p.maxLife));
    }
  }

  public reset(): void {
    this.state = resetRockQuarryState();
    this.winNotified = false;
    this.steerTarget = null;
    this.driveInput = {
      forward: false,
      backward: false,
      left: false,
      right: false,
      action: false,
    };
    for (const p of this.particles) {
      this.rootGroup?.remove(p.mesh);
    }
    this.particles = [];
    this.syncVisuals();
    this.emitHud();
  }

  public getHudState(): SiteHudSnapshot {
    const actions: SiteHudAction[] = [
      {
        id: 'vehicle:dozer',
        label: `Bulldozer (${this.state.crushedCount}/${QUARRY_TARGET_BOULDERS})`,
        active: this.state.activeVehicle === 'dozer',
      },
      {
        id: 'vehicle:dump-truck',
        label: `Dump Truck (${this.state.loadsDelivered}/${QUARRY_TARGET_LOADS})${this.state.truckHasLoad ? ' [Full]' : ''}`,
        active: this.state.activeVehicle === 'dump-truck',
      },
      {
        id: 'action',
        label:
          this.state.activeVehicle === 'dozer'
            ? 'Crush Boulder'
            : this.state.truckHasLoad
              ? 'Dump Gravel'
              : 'Load Gravel',
      },
    ];

    return {
      siteId: this.siteId,
      title: this.title,
      progressLabel: `Boulders: ${this.state.crushedCount}/${QUARRY_TARGET_BOULDERS} | Loads: ${this.state.loadsDelivered}/${QUARRY_TARGET_LOADS}`,
      progressCurrent: this.state.crushedCount + this.state.loadsDelivered,
      progressTarget: QUARRY_TARGET_BOULDERS + QUARRY_TARGET_LOADS,
      hint: this.state.lastHint,
      won: this.state.won,
      showDriveControls: true,
      actions,
    };
  }

  public dispose(): void {
    if (this.domElement && this.boundPointerDown) {
      this.domElement.removeEventListener('pointerdown', this.boundPointerDown);
    }
    if (typeof window !== 'undefined') {
      if (this.boundKeyDown) {
        window.removeEventListener('keydown', this.boundKeyDown);
      }
      if (this.boundKeyUp) {
        window.removeEventListener('keyup', this.boundKeyUp);
      }
    }
    this.boundPointerDown = null;
    this.boundKeyDown = null;
    this.boundKeyUp = null;

    if (this.scene && this.rootGroup) {
      this.scene.remove(this.rootGroup);
    }
    for (const d of this.disposables) {
      d.dispose();
    }
    this.disposables = [];
    this.boulders.clear();
    this.particles = [];
    this.interactables = [];
    this.rootGroup = null;
  }

  private emitHud(): void {
    this.callbacks.onHudChange?.(this.getHudState());
  }

  private track<T extends { dispose: () => void }>(item: T): T {
    this.disposables.push(item);
    return item;
  }

  private buildEnvironment(parent: THREE.Group): void {
    const width = QUARRY_BOUNDS.maxX - QUARRY_BOUNDS.minX + 6;
    const depth = QUARRY_BOUNDS.maxZ - QUARRY_BOUNDS.minZ + 6;
    const floor = new THREE.Mesh(
      this.track(new THREE.PlaneGeometry(width, depth)),
      this.track(
        new THREE.MeshStandardMaterial({ color: 0xb89f7d, roughness: 0.95 })
      )
    );
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = true;
    parent.add(floor);
    this.floorMesh = floor;

    // Quarry perimeter berms
    const bermMat = this.track(
      new THREE.MeshStandardMaterial({ color: 0x8b6f4e, roughness: 0.9 })
    );
    const northBerm = new THREE.Mesh(
      this.track(new THREE.BoxGeometry(width, 2.5, 2)),
      bermMat
    );
    northBerm.position.set(0, 1.25, QUARRY_BOUNDS.minZ - 2.5);
    parent.add(northBerm);

    const southBerm = new THREE.Mesh(
      this.track(new THREE.BoxGeometry(width, 2.0, 2)),
      bermMat
    );
    southBerm.position.set(0, 1.0, QUARRY_BOUNDS.maxZ + 2.5);
    parent.add(southBerm);
  }

  private buildZones(parent: THREE.Group): void {
    // Loading Zone
    const loadGroup = new THREE.Group();
    loadGroup.position.set(QUARRY_LOADING_ZONE.x, 0, QUARRY_LOADING_ZONE.z);
    loadGroup.userData = { zoneId: 'loading' };

    const loadPad = new THREE.Mesh(
      this.track(
        new THREE.CylinderGeometry(
          QUARRY_LOADING_ZONE.radius,
          QUARRY_LOADING_ZONE.radius,
          0.16,
          20
        )
      ),
      this.track(
        new THREE.MeshStandardMaterial({ color: 0x2a9d8f, roughness: 0.7 })
      )
    );
    loadPad.position.y = 0.08;
    loadPad.userData = { zoneId: 'loading' };
    loadGroup.add(loadPad);

    const gravelMound = new THREE.Mesh(
      this.track(new THREE.ConeGeometry(1.5, 1.1, 8)),
      this.track(
        new THREE.MeshStandardMaterial({ color: 0x9ca3af, roughness: 0.9 })
      )
    );
    gravelMound.position.set(-1.1, 0.55, 0);
    gravelMound.userData = { zoneId: 'loading' };
    loadGroup.add(gravelMound);

    parent.add(loadGroup);
    this.interactables.push(loadGroup);

    // Crusher Hopper Zone
    const crusherGroup = new THREE.Group();
    crusherGroup.position.set(QUARRY_CRUSHER_ZONE.x, 0, QUARRY_CRUSHER_ZONE.z);
    crusherGroup.userData = { zoneId: 'crusher' };

    const crusherPad = new THREE.Mesh(
      this.track(
        new THREE.CylinderGeometry(
          QUARRY_CRUSHER_ZONE.radius,
          QUARRY_CRUSHER_ZONE.radius,
          0.16,
          20
        )
      ),
      this.track(
        new THREE.MeshStandardMaterial({ color: 0xe76f51, roughness: 0.7 })
      )
    );
    crusherPad.position.y = 0.08;
    crusherPad.userData = { zoneId: 'crusher' };
    crusherGroup.add(crusherPad);

    const hopper = new THREE.Mesh(
      this.track(new THREE.BoxGeometry(2.8, 2.0, 2.8)),
      this.track(
        new THREE.MeshStandardMaterial({ color: 0x4a5568, roughness: 0.6 })
      )
    );
    hopper.position.set(0, 1.0, 0);
    hopper.castShadow = true;
    hopper.userData = { zoneId: 'crusher' };
    crusherGroup.add(hopper);

    this.crusherRoller = new THREE.Mesh(
      this.track(new THREE.CylinderGeometry(0.45, 0.45, 2.2, 10)),
      this.track(
        new THREE.MeshStandardMaterial({ color: 0xfca311, roughness: 0.4 })
      )
    );
    this.crusherRoller.rotation.z = Math.PI / 2;
    this.crusherRoller.position.set(0, 2.1, 0);
    crusherGroup.add(this.crusherRoller);

    parent.add(crusherGroup);
    this.interactables.push(crusherGroup);
  }

  private buildBoulders(parent: THREE.Group): void {
    const rockGeo = this.track(new THREE.DodecahedronGeometry(1.05, 0));
    const rockMat = this.track(
      new THREE.MeshStandardMaterial({ color: 0x6c757d, roughness: 0.85 })
    );
    const gravelGeo = this.track(new THREE.ConeGeometry(1.15, 0.45, 7));
    const gravelMat = this.track(
      new THREE.MeshStandardMaterial({ color: 0xadb5bd, roughness: 0.95 })
    );

    for (const b of this.state.boulders) {
      const root = new THREE.Group();
      root.position.set(b.x, 0, b.z);
      root.userData = { boulderId: b.id };

      const rockMesh = new THREE.Mesh(rockGeo, rockMat);
      rockMesh.position.y = 0.85;
      rockMesh.castShadow = true;
      rockMesh.userData = { boulderId: b.id };
      root.add(rockMesh);

      const gravelMesh = new THREE.Mesh(gravelGeo, gravelMat);
      gravelMesh.position.y = 0.22;
      gravelMesh.visible = false;
      root.add(gravelMesh);

      parent.add(root);
      this.interactables.push(root);
      this.boulders.set(b.id, { id: b.id, root, rockMesh, gravelMesh });
    }
  }

  private buildVehicles(parent: THREE.Group): void {
    // Bulldozer
    const dozer = new THREE.Group();
    dozer.userData = { vehicleId: 'dozer' };
    const yellowMat = this.track(
      new THREE.MeshStandardMaterial({ color: 0xffb703, roughness: 0.45 })
    );
    const darkMat = this.track(
      new THREE.MeshStandardMaterial({ color: 0x2b2d42, roughness: 0.75 })
    );

    const dozerBody = new THREE.Mesh(
      this.track(new THREE.BoxGeometry(1.9, 1.0, 2.5)),
      yellowMat
    );
    dozerBody.position.y = 0.8;
    dozerBody.castShadow = true;
    dozerBody.userData = { vehicleId: 'dozer' };
    dozer.add(dozerBody);

    const dozerCab = new THREE.Mesh(
      this.track(new THREE.BoxGeometry(1.4, 0.9, 1.1)),
      yellowMat
    );
    dozerCab.position.set(0, 1.7, -0.3);
    dozerCab.castShadow = true;
    dozerCab.userData = { vehicleId: 'dozer' };
    dozer.add(dozerCab);

    const blade = new THREE.Mesh(
      this.track(new THREE.BoxGeometry(2.5, 0.9, 0.35)),
      darkMat
    );
    blade.position.set(0, 0.55, 1.55);
    blade.castShadow = true;
    blade.userData = { vehicleId: 'dozer' };
    dozer.add(blade);

    parent.add(dozer);
    this.interactables.push(dozer);
    this.dozerGroup = dozer;

    // Dump Truck
    const truck = new THREE.Group();
    truck.userData = { vehicleId: 'dump-truck' };
    const orangeMat = this.track(
      new THREE.MeshStandardMaterial({ color: 0xfb8500, roughness: 0.45 })
    );

    const truckChassis = new THREE.Mesh(
      this.track(new THREE.BoxGeometry(1.9, 0.7, 3.2)),
      darkMat
    );
    truckChassis.position.y = 0.65;
    truckChassis.userData = { vehicleId: 'dump-truck' };
    truck.add(truckChassis);

    const truckCab = new THREE.Mesh(
      this.track(new THREE.BoxGeometry(1.7, 1.1, 1.1)),
      orangeMat
    );
    truckCab.position.set(0, 1.4, 0.95);
    truckCab.castShadow = true;
    truckCab.userData = { vehicleId: 'dump-truck' };
    truck.add(truckCab);

    const bed = new THREE.Mesh(
      this.track(new THREE.BoxGeometry(1.85, 0.85, 1.9)),
      orangeMat
    );
    bed.position.set(0, 1.35, -0.65);
    bed.castShadow = true;
    bed.userData = { vehicleId: 'dump-truck' };
    truck.add(bed);

    const cargo = new THREE.Mesh(
      this.track(new THREE.BoxGeometry(1.5, 0.55, 1.6)),
      this.track(
        new THREE.MeshStandardMaterial({ color: 0x9ca3af, roughness: 0.9 })
      )
    );
    cargo.position.set(0, 1.85, -0.65);
    cargo.visible = false;
    truck.add(cargo);
    this.truckCargoMesh = cargo;

    parent.add(truck);
    this.interactables.push(truck);
    this.truckGroup = truck;
  }

  private syncVisuals(): void {
    for (const b of this.state.boulders) {
      const vis = this.boulders.get(b.id);
      if (!vis) continue;
      vis.rockMesh.visible = !b.crushed;
      vis.gravelMesh.visible = b.crushed;
    }
    if (this.truckCargoMesh) {
      this.truckCargoMesh.visible = this.state.truckHasLoad;
    }
    this.syncVehicleTransforms();
  }

  private syncVehicleTransforms(): void {
    if (this.dozerGroup) {
      this.dozerGroup.position.set(
        this.state.dozerPose.x,
        0,
        this.state.dozerPose.z
      );
      this.dozerGroup.rotation.y = this.state.dozerPose.heading;
    }
    if (this.truckGroup) {
      this.truckGroup.position.set(
        this.state.truckPose.x,
        0,
        this.state.truckPose.z
      );
      this.truckGroup.rotation.y = this.state.truckPose.heading;
    }
  }

  private spawnDust(origin: THREE.Vector3, color: number, count: number): void {
    if (!this.rootGroup) return;
    const geo = this.track(new THREE.BoxGeometry(0.22, 0.22, 0.22));
    const mat = this.track(new THREE.MeshBasicMaterial({ color }));
    for (let i = 0; i < count; i++) {
      const mesh = new THREE.Mesh(geo, mat);
      mesh.position.copy(origin);
      this.rootGroup.add(mesh);
      this.particles.push({
        mesh,
        vel: new THREE.Vector3(
          (Math.random() - 0.5) * 5,
          2.5 + Math.random() * 3.5,
          (Math.random() - 0.5) * 5
        ),
        life: 0.6,
        maxLife: 0.6,
      });
    }
  }
}
