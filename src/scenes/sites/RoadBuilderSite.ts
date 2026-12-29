import * as THREE from 'three';
import type {
  DriveInputState,
  GameSiteScene,
  SiteHudAction,
  SiteHudSnapshot,
  SiteSceneCallbacks,
} from './RepairGarageSite';
import {
  advanceRoadSegment,
  clampRoadPosition,
  createRoadBuilderState,
  findNearestRoadSegment,
  isRoadBuilderWon,
  REQUIRED_VEHICLE_FOR_STAGE,
  resetRoadBuilderState,
  ROAD_BOUNDS,
  ROAD_SEGMENT_COUNT,
  RoadBuilderState,
  RoadVehicleId,
  selectRoadVehicle,
  updateRoadVehiclePose,
  VEHICLE_LABELS,
} from './roadBuilderLogic';

interface DustParticle {
  mesh: THREE.Mesh;
  vel: THREE.Vector3;
  life: number;
  maxLife: number;
}

interface SegmentVisual {
  id: string;
  root: THREE.Group;
  bedMat: THREE.MeshStandardMaterial;
  rubbleGroup: THREE.Group;
  stripeMesh: THREE.Mesh;
  bedMesh: THREE.Mesh;
}

export class RoadBuilderSite implements GameSiteScene {
  public readonly siteId = 'road' as const;
  public readonly title = 'Road Builder';

  private state: RoadBuilderState = createRoadBuilderState();
  private scene: THREE.Scene | null = null;
  private camera: THREE.PerspectiveCamera | null = null;
  private domElement: HTMLElement | null = null;
  private callbacks: SiteSceneCallbacks = {};

  private rootGroup: THREE.Group | null = null;
  private floorMesh: THREE.Mesh | null = null;
  private segments: Map<string, SegmentVisual> = new Map();
  private vehicleGroups: Record<RoadVehicleId, THREE.Group | null> = {
    grader: null,
    paver: null,
    roller: null,
  };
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
    this.state = createRoadBuilderState();
    this.winNotified = false;
    this.steerTarget = null;

    this.rootGroup = new THREE.Group();
    this.rootGroup.name = 'road-builder-root';
    this.scene.add(this.rootGroup);

    this.buildEnvironment(this.rootGroup);
    this.buildSegments(this.rootGroup);
    this.buildVehicles(this.rootGroup);
    this.syncVisuals();

    const activePose = this.state.vehicles[this.state.activeVehicle];
    this.camera.position.set(activePose.x, 15, activePose.z + 15);
    this.camera.lookAt(activePose.x, 0.4, activePose.z);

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
      if (down) this.triggerWorkAction();
    } else if (down && k === '1') {
      this.handleAction('vehicle:grader');
    } else if (down && k === '2') {
      this.handleAction('vehicle:paver');
    } else if (down && k === '3') {
      this.handleAction('vehicle:roller');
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
      if (input.action) this.triggerWorkAction();
    }
    if (input.forward || input.backward || input.left || input.right) {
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
        const vehicleId = obj.userData?.vehicleId as RoadVehicleId | undefined;
        if (vehicleId) {
          this.handleAction(`vehicle:${vehicleId}`);
          return true;
        }
        const segmentId = obj.userData?.segmentId as string | undefined;
        if (segmentId) {
          const seg = this.state.segments.find((s) => s.id === segmentId);
          if (seg && seg.stage !== 'smooth') {
            const needed = REQUIRED_VEHICLE_FOR_STAGE[seg.stage];
            if (needed !== this.state.activeVehicle) {
              this.state = selectRoadVehicle(this.state, needed);
            }
            this.steerTarget = {
              x: seg.x,
              z: seg.z,
              onArrive: () => this.tryAdvanceSegment(seg.id),
            };
            this.callbacks.onSfx?.('click');
            this.emitHud();
            return true;
          }
        }
        obj = obj.parent;
      }
    }

    if (this.floorMesh) {
      const floorHits = this.raycaster.intersectObject(this.floorMesh, false);
      if (floorHits.length > 0) {
        const pt = clampRoadPosition(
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
    if (actionId.startsWith('vehicle:')) {
      const vehicleId = actionId.slice('vehicle:'.length) as RoadVehicleId;
      this.steerTarget = null;
      this.state = selectRoadVehicle(this.state, vehicleId);
      this.callbacks.onSfx?.('click');
      this.emitHud();
      return;
    }
    if (actionId === 'action') {
      this.triggerWorkAction();
    }
  }

  private triggerWorkAction(): void {
    const pose = this.state.vehicles[this.state.activeVehicle];
    const seg = findNearestRoadSegment(this.state, pose.x, pose.z, 2.5);
    if (seg) {
      this.tryAdvanceSegment(seg.id);
    }
  }

  private tryAdvanceSegment(segmentId: string): void {
    const res = advanceRoadSegment(this.state, segmentId);
    this.state = res.state;
    if (res.outcome === 'segment-advanced' || res.outcome === 'site-won') {
      const seg = this.state.segments.find((s) => s.id === segmentId);
      if (seg) {
        const color =
          seg.stage === 'cleared'
            ? 0xd4a373
            : seg.stage === 'asphalt'
              ? 0x495057
              : 0xffd166;
        this.spawnDust(new THREE.Vector3(seg.x, 0.5, seg.z), color, 12);
      }
      this.callbacks.onSfx?.(
        this.state.activeVehicle === 'roller' ? 'engine' : 'ratchet'
      );
      this.syncVisuals();
      this.emitHud();
      if (isRoadBuilderWon(this.state) && !this.winNotified) {
        this.winNotified = true;
        this.callbacks.onSfx?.('win');
        this.callbacks.onWin?.(this.siteId);
      }
    } else if (res.outcome === 'wrong-vehicle') {
      this.callbacks.onSfx?.('error');
      this.emitHud();
    }
  }

  public update(dt: number, input?: Partial<DriveInputState>): void {
    if (input) this.setDriveInput(input);

    const activeId = this.state.activeVehicle;
    const pose = this.state.vehicles[activeId];
    let { x, z, heading } = pose;
    const speed = activeId === 'roller' ? 8.0 : 9.5;
    const turnSpeed = 3.0;

    if (this.steerTarget) {
      const dx = this.steerTarget.x - x;
      const dz = this.steerTarget.z - z;
      const dist = Math.hypot(dx, dz);
      if (dist < 1.0) {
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

    this.state = updateRoadVehiclePose(this.state, activeId, x, z, heading);

    // Auto-advance matching segment when driving directly over it
    const updatedPose = this.state.vehicles[activeId];
    const nearSeg = findNearestRoadSegment(
      this.state,
      updatedPose.x,
      updatedPose.z,
      1.65
    );
    if (
      nearSeg &&
      nearSeg.stage !== 'smooth' &&
      REQUIRED_VEHICLE_FOR_STAGE[nearSeg.stage] === activeId
    ) {
      this.tryAdvanceSegment(nearSeg.id);
    }

    this.syncVehicleTransforms();

    if (this.camera) {
      const targetPose = this.state.vehicles[this.state.activeVehicle];
      const desiredPos = new THREE.Vector3(
        targetPose.x,
        14.5,
        targetPose.z + 14.5
      );
      this.camera.position.lerp(desiredPos, Math.min(1, dt * 5));
      this.camera.lookAt(targetPose.x, 0.4, targetPose.z);
    }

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
    this.state = resetRoadBuilderState();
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
        id: 'vehicle:grader',
        label: `Grader (${this.state.clearedCount}/${ROAD_SEGMENT_COUNT})`,
        active: this.state.activeVehicle === 'grader',
      },
      {
        id: 'vehicle:paver',
        label: `Asphalt Truck (${this.state.asphaltCount}/${ROAD_SEGMENT_COUNT})`,
        active: this.state.activeVehicle === 'paver',
      },
      {
        id: 'vehicle:roller',
        label: `Road Roller (${this.state.finishedCount}/${ROAD_SEGMENT_COUNT})`,
        active: this.state.activeVehicle === 'roller',
      },
      {
        id: 'action',
        label: VEHICLE_LABELS[this.state.activeVehicle],
      },
    ];

    return {
      siteId: this.siteId,
      title: this.title,
      progressLabel: `Road Finished: ${this.state.finishedCount} / ${ROAD_SEGMENT_COUNT}`,
      progressCurrent: this.state.finishedCount,
      progressTarget: ROAD_SEGMENT_COUNT,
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
    this.segments.clear();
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
    const width = ROAD_BOUNDS.maxX - ROAD_BOUNDS.minX + 6;
    const depth = ROAD_BOUNDS.maxZ - ROAD_BOUNDS.minZ + 6;
    const floor = new THREE.Mesh(
      this.track(new THREE.PlaneGeometry(width, depth)),
      this.track(
        new THREE.MeshStandardMaterial({ color: 0x74a57f, roughness: 0.95 })
      )
    );
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = true;
    parent.add(floor);
    this.floorMesh = floor;
  }

  private buildSegments(parent: THREE.Group): void {
    const bedGeo = this.track(new THREE.BoxGeometry(2.9, 0.18, 4.2));
    const stripeGeo = this.track(new THREE.BoxGeometry(1.5, 0.04, 0.25));
    const stripeMat = this.track(
      new THREE.MeshBasicMaterial({ color: 0xffd166 })
    );
    const rubbleGeo = this.track(new THREE.DodecahedronGeometry(0.45, 0));
    const rubbleMat = this.track(
      new THREE.MeshStandardMaterial({ color: 0x8d8175, roughness: 0.9 })
    );

    for (const seg of this.state.segments) {
      const root = new THREE.Group();
      root.position.set(seg.x, 0, seg.z);
      root.userData = { segmentId: seg.id };

      const bedMat = this.track(
        new THREE.MeshStandardMaterial({ color: 0x9c7a54, roughness: 0.9 })
      );
      const bedMesh = new THREE.Mesh(bedGeo, bedMat);
      bedMesh.position.y = 0.09;
      bedMesh.receiveShadow = true;
      bedMesh.userData = { segmentId: seg.id };
      root.add(bedMesh);

      const stripeMesh = new THREE.Mesh(stripeGeo, stripeMat);
      stripeMesh.position.y = 0.2;
      stripeMesh.visible = false;
      root.add(stripeMesh);

      const rubbleGroup = new THREE.Group();
      const offsets: Array<[number, number]> = [
        [-0.7, -0.9],
        [0.6, -0.5],
        [-0.4, 0.8],
        [0.7, 0.9],
      ];
      for (const [rx, rz] of offsets) {
        const rock = new THREE.Mesh(rubbleGeo, rubbleMat);
        rock.position.set(rx, 0.36, rz);
        rock.castShadow = true;
        rock.userData = { segmentId: seg.id };
        rubbleGroup.add(rock);
      }
      root.add(rubbleGroup);

      parent.add(root);
      this.interactables.push(root);
      this.segments.set(seg.id, {
        id: seg.id,
        root,
        bedMat,
        rubbleGroup,
        stripeMesh,
        bedMesh,
      });
    }
  }

  private buildVehicles(parent: THREE.Group): void {
    const darkMat = this.track(
      new THREE.MeshStandardMaterial({ color: 0x2b2d42, roughness: 0.75 })
    );

    // Grader
    const grader = new THREE.Group();
    grader.userData = { vehicleId: 'grader' };
    const graderMat = this.track(
      new THREE.MeshStandardMaterial({ color: 0xffb703, roughness: 0.45 })
    );
    const graderBody = new THREE.Mesh(
      this.track(new THREE.BoxGeometry(1.7, 0.9, 2.8)),
      graderMat
    );
    graderBody.position.y = 0.75;
    graderBody.castShadow = true;
    graderBody.userData = { vehicleId: 'grader' };
    grader.add(graderBody);
    const graderBlade = new THREE.Mesh(
      this.track(new THREE.BoxGeometry(2.4, 0.65, 0.3)),
      darkMat
    );
    graderBlade.position.set(0, 0.45, 1.5);
    graderBlade.userData = { vehicleId: 'grader' };
    grader.add(graderBlade);
    parent.add(grader);
    this.interactables.push(grader);
    this.vehicleGroups.grader = grader;

    // Asphalt Paver
    const paver = new THREE.Group();
    paver.userData = { vehicleId: 'paver' };
    const paverMat = this.track(
      new THREE.MeshStandardMaterial({ color: 0xfb8500, roughness: 0.45 })
    );
    const paverBody = new THREE.Mesh(
      this.track(new THREE.BoxGeometry(1.8, 1.0, 2.9)),
      paverMat
    );
    paverBody.position.y = 0.8;
    paverBody.castShadow = true;
    paverBody.userData = { vehicleId: 'paver' };
    paver.add(paverBody);
    const tank = new THREE.Mesh(
      this.track(new THREE.CylinderGeometry(0.65, 0.65, 1.6, 12)),
      darkMat
    );
    tank.rotation.x = Math.PI / 2;
    tank.position.set(0, 1.45, -0.4);
    tank.userData = { vehicleId: 'paver' };
    paver.add(tank);
    parent.add(paver);
    this.interactables.push(paver);
    this.vehicleGroups.paver = paver;

    // Road Roller
    const roller = new THREE.Group();
    roller.userData = { vehicleId: 'roller' };
    const rollerMat = this.track(
      new THREE.MeshStandardMaterial({ color: 0xe63946, roughness: 0.45 })
    );
    const rollerBody = new THREE.Mesh(
      this.track(new THREE.BoxGeometry(1.6, 1.0, 1.8)),
      rollerMat
    );
    rollerBody.position.set(0, 0.9, -0.4);
    rollerBody.castShadow = true;
    rollerBody.userData = { vehicleId: 'roller' };
    roller.add(rollerBody);
    const drum = new THREE.Mesh(
      this.track(new THREE.CylinderGeometry(0.7, 0.7, 2.1, 14)),
      this.track(
        new THREE.MeshStandardMaterial({ color: 0xadb5bd, roughness: 0.4 })
      )
    );
    drum.rotation.z = Math.PI / 2;
    drum.position.set(0, 0.7, 1.1);
    drum.castShadow = true;
    drum.userData = { vehicleId: 'roller' };
    roller.add(drum);
    parent.add(roller);
    this.interactables.push(roller);
    this.vehicleGroups.roller = roller;
  }

  private syncVisuals(): void {
    for (const seg of this.state.segments) {
      const vis = this.segments.get(seg.id);
      if (!vis) continue;
      vis.rubbleGroup.visible = seg.stage === 'rubble';
      vis.stripeMesh.visible = seg.stage === 'smooth';

      if (seg.stage === 'rubble') {
        vis.bedMat.color.setHex(0x9c7a54);
        vis.bedMesh.scale.y = 1.0;
      } else if (seg.stage === 'cleared') {
        vis.bedMat.color.setHex(0xc2a378);
        vis.bedMesh.scale.y = 0.85;
      } else if (seg.stage === 'asphalt') {
        vis.bedMat.color.setHex(0x495057);
        vis.bedMesh.scale.y = 1.3;
      } else {
        vis.bedMat.color.setHex(0x2b2d42);
        vis.bedMesh.scale.y = 1.0;
      }
    }
    this.syncVehicleTransforms();
  }

  private syncVehicleTransforms(): void {
    (['grader', 'paver', 'roller'] as const).forEach((id) => {
      const grp = this.vehicleGroups[id];
      const pose = this.state.vehicles[id];
      if (!grp) return;
      grp.position.set(pose.x, 0, pose.z);
      grp.rotation.y = pose.heading;
    });
  }

  private spawnDust(origin: THREE.Vector3, color: number, count: number): void {
    if (!this.rootGroup) return;
    const geo = this.track(new THREE.BoxGeometry(0.2, 0.2, 0.2));
    const mat = this.track(new THREE.MeshBasicMaterial({ color }));
    for (let i = 0; i < count; i++) {
      const mesh = new THREE.Mesh(geo, mat);
      mesh.position.copy(origin);
      this.rootGroup.add(mesh);
      this.particles.push({
        mesh,
        vel: new THREE.Vector3(
          (Math.random() - 0.5) * 5,
          2.2 + Math.random() * 3.0,
          (Math.random() - 0.5) * 5
        ),
        life: 0.55,
        maxLife: 0.55,
      });
    }
  }
}
