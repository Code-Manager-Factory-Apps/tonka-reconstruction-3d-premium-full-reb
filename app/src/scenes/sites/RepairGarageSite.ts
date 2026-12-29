import * as THREE from 'three';
import {
  applyRepairTool,
  createRepairGarageState,
  getExpectedTool,
  isRepairGarageWon,
  RepairGarageState,
  RepairMachineId,
  RepairToolId,
  resetRepairGarageState,
  selectRepairMachine,
  TOOL_LABELS,
} from './repairGarageLogic';

export interface DriveInputState {
  forward: boolean;
  backward: boolean;
  left: boolean;
  right: boolean;
  action: boolean;
}

export interface SiteHudAction {
  readonly id: string;
  readonly label: string;
  readonly active?: boolean;
  readonly disabled?: boolean;
  readonly highlight?: boolean;
}

export interface SiteHudSnapshot {
  readonly siteId: 'garage' | 'quarry' | 'road';
  readonly title: string;
  readonly progressLabel: string;
  readonly progressCurrent: number;
  readonly progressTarget: number;
  readonly hint: string;
  readonly won: boolean;
  readonly showDriveControls: boolean;
  readonly actions: readonly SiteHudAction[];
}

export interface SiteSceneCallbacks {
  readonly onHudChange?: (hud: SiteHudSnapshot) => void;
  readonly onWin?: (siteId: 'garage' | 'quarry' | 'road') => void;
  readonly onSfx?: (
    sfx: 'click' | 'ratchet' | 'spark' | 'engine' | 'error' | 'win'
  ) => void;
}

export interface GameSiteScene {
  readonly siteId: 'garage' | 'quarry' | 'road';
  readonly title: string;
  mount(
    scene: THREE.Scene,
    camera: THREE.PerspectiveCamera,
    domElement: HTMLElement | null,
    callbacks?: SiteSceneCallbacks
  ): void;
  update(dt: number, input?: Partial<DriveInputState>): void;
  handlePointerDown(ndcX: number, ndcY: number): boolean;
  handleAction(actionId: string): void;
  setDriveInput(input: Partial<DriveInputState>): void;
  reset(): void;
  dispose(): void;
  getHudState(): SiteHudSnapshot;
}

interface SparkParticle {
  mesh: THREE.Mesh;
  vel: THREE.Vector3;
  life: number;
  maxLife: number;
}

interface BayVisual {
  id: RepairMachineId;
  root: THREE.Group;
  bodyGroup: THREE.Group;
  statusLight: THREE.Mesh;
  statusMat: THREE.MeshStandardMaterial;
  selectionRing: THREE.Mesh;
  faultPart: THREE.Object3D;
  baseX: number;
  baseZ: number;
  shakeTimer: number;
}

interface ToolVisual {
  id: RepairToolId;
  root: THREE.Group;
  padMat: THREE.MeshStandardMaterial;
  beacon: THREE.Mesh;
}

const TOOL_ORDER: readonly RepairToolId[] = [
  'jack-up',
  'ratchet',
  'air-pump',
  'spark',
  'charge',
  'fuel-fill',
  'prime',
  'torque',
  'engine-start',
];

const TOOL_COLORS: Readonly<Record<RepairToolId, number>> = {
  'jack-up': 0xe63946,
  ratchet: 0x457b9d,
  'air-pump': 0x2a9d8f,
  spark: 0xf4a261,
  charge: 0xe9c46a,
  'fuel-fill': 0xd62828,
  prime: 0xf77f00,
  torque: 0x577590,
  'engine-start': 0x2ec4b6,
};

export class RepairGarageSite implements GameSiteScene {
  public readonly siteId = 'garage' as const;
  public readonly title = 'Repair Garage';

  private state: RepairGarageState = createRepairGarageState();
  private scene: THREE.Scene | null = null;
  private camera: THREE.PerspectiveCamera | null = null;
  private domElement: HTMLElement | null = null;
  private callbacks: SiteSceneCallbacks = {};

  private rootGroup: THREE.Group | null = null;
  private bays: Map<RepairMachineId, BayVisual> = new Map();
  private tools: Map<RepairToolId, ToolVisual> = new Map();
  private particles: SparkParticle[] = [];
  private interactables: THREE.Object3D[] = [];
  private raycaster = new THREE.Raycaster();
  private elapsed = 0;
  private winNotified = false;

  private disposables: Array<{ dispose: () => void }> = [];
  private boundPointerDown: ((e: PointerEvent) => void) | null = null;
  private boundKeyDown: ((e: KeyboardEvent) => void) | null = null;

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
    this.state = createRepairGarageState();
    this.winNotified = false;
    this.elapsed = 0;

    this.camera.position.set(0, 13.5, 16.5);
    this.camera.lookAt(0, 1.2, 0);

    this.rootGroup = new THREE.Group();
    this.rootGroup.name = 'repair-garage-root';
    this.scene.add(this.rootGroup);

    this.buildEnvironment(this.rootGroup);
    this.buildBays(this.rootGroup);
    this.buildWorkbenchTools(this.rootGroup);
    this.syncVisuals();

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
      this.boundKeyDown = (e: KeyboardEvent) => {
        if (e.key === '1') this.handleAction('select:flat-tyre');
        else if (e.key === '2') this.handleAction('select:dead-battery');
        else if (e.key === '3') this.handleAction('select:empty-fuel');
        else if (e.key === '4') this.handleAction('select:loose-bolts');
        else if (e.key === ' ' || e.key === 'Enter') {
          e.preventDefault();
          this.handleAction('use-expected-tool');
        } else if (e.key.toLowerCase() === 'r') {
          this.reset();
        }
      };
      window.addEventListener('keydown', this.boundKeyDown);
    }

    this.emitHud();
  }

  public setDriveInput(_input: Partial<DriveInputState>): void {
    // Repair Garage uses fixed bay + tool camera; no driving input needed.
  }

  public handlePointerDown(ndcX: number, ndcY: number): boolean {
    if (!this.camera || this.interactables.length === 0) return false;
    this.raycaster.setFromCamera(new THREE.Vector2(ndcX, ndcY), this.camera);
    const hits = this.raycaster.intersectObjects(this.interactables, true);
    if (hits.length === 0) return false;

    let obj: THREE.Object3D | null = hits[0].object;
    while (obj) {
      const bayId = obj.userData?.bayId as RepairMachineId | undefined;
      if (bayId) {
        this.handleAction(`select:${bayId}`);
        return true;
      }
      const toolId = obj.userData?.toolId as RepairToolId | undefined;
      if (toolId) {
        this.handleAction(`tool:${toolId}`);
        return true;
      }
      obj = obj.parent;
    }
    return false;
  }

  public handleAction(actionId: string): void {
    if (actionId === 'reset') {
      this.reset();
      return;
    }

    if (actionId.startsWith('select:')) {
      const machineId = actionId.slice('select:'.length) as RepairMachineId;
      this.state = selectRepairMachine(this.state, machineId);
      this.callbacks.onSfx?.('click');
      this.syncVisuals();
      this.emitHud();
      return;
    }

    if (actionId === 'use-expected-tool') {
      const expected = getExpectedTool(this.state);
      if (expected) {
        this.applyToolAndReact(expected);
      }
      return;
    }

    if (actionId.startsWith('tool:')) {
      const toolId = actionId.slice('tool:'.length) as RepairToolId;
      this.applyToolAndReact(toolId);
    }
  }

  private applyToolAndReact(toolId: RepairToolId): void {
    const result = applyRepairTool(this.state, toolId);
    this.state = result.state;

    if (result.machineId) {
      const bay = this.bays.get(result.machineId);
      if (bay) {
        if (result.outcome === 'wrong-tool') {
          bay.shakeTimer = 0.35;
          this.callbacks.onSfx?.('error');
        } else if (
          result.outcome === 'step-advanced' ||
          result.outcome === 'machine-repaired' ||
          result.outcome === 'site-won'
        ) {
          const isSpark = toolId === 'spark' || toolId === 'charge';
          const isStart = toolId === 'engine-start';
          this.spawnSparks(
            new THREE.Vector3(bay.baseX, 1.4, bay.baseZ),
            isStart ? 0x2ec4b6 : isSpark ? 0xffd166 : 0x8ecae6,
            isStart ? 18 : 10
          );
          this.callbacks.onSfx?.(
            isStart ? 'engine' : isSpark ? 'spark' : 'ratchet'
          );
        }
      }
    }

    this.syncVisuals();
    this.emitHud();

    if (isRepairGarageWon(this.state) && !this.winNotified) {
      this.winNotified = true;
      this.callbacks.onSfx?.('win');
      this.callbacks.onWin?.(this.siteId);
    }
  }

  public update(dt: number, input?: Partial<DriveInputState>): void {
    this.elapsed += dt;
    if (input?.action) {
      this.handleAction('use-expected-tool');
    }

    for (const machine of this.state.machines) {
      const bay = this.bays.get(machine.id);
      if (!bay) continue;

      if (bay.shakeTimer > 0) {
        bay.shakeTimer = Math.max(0, bay.shakeTimer - dt);
        bay.bodyGroup.position.x = Math.sin(this.elapsed * 45) * 0.12;
      } else {
        bay.bodyGroup.position.x = 0;
      }

      if (machine.running) {
        // Happy running engine bob + squash-and-stretch
        const bob = Math.sin(this.elapsed * 14 + bay.baseX) * 0.04;
        bay.bodyGroup.position.y = Math.max(0, bob);
        bay.bodyGroup.scale.set(1 + bob * 0.3, 1 - bob * 0.3, 1 + bob * 0.3);
      } else {
        bay.bodyGroup.position.y = 0;
        bay.bodyGroup.scale.set(1, 1, 1);

        if (machine.id === 'loose-bolts' && machine.currentStep === 0) {
          bay.faultPart.rotation.z = Math.sin(this.elapsed * 6) * 0.12;
        }
      }
    }

    // Pulse expected tool beacon
    const expected = getExpectedTool(this.state);
    for (const [id, tool] of this.tools.entries()) {
      const isExpected = id === expected;
      tool.beacon.visible = isExpected;
      if (isExpected) {
        tool.beacon.position.y = 1.65 + Math.sin(this.elapsed * 5) * 0.14;
        tool.beacon.rotation.y += dt * 2.5;
      }
    }

    // Update spark particles
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.life -= dt;
      if (p.life <= 0) {
        this.rootGroup?.remove(p.mesh);
        this.particles.splice(i, 1);
        continue;
      }
      p.vel.y -= 9.8 * dt;
      p.mesh.position.addScaledVector(p.vel, dt);
      const s = Math.max(0.05, p.life / p.maxLife);
      p.mesh.scale.setScalar(s);
    }
  }

  public reset(): void {
    this.state = resetRepairGarageState();
    this.winNotified = false;
    for (const p of this.particles) {
      this.rootGroup?.remove(p.mesh);
    }
    this.particles = [];
    this.syncVisuals();
    this.emitHud();
  }

  public getHudState(): SiteHudSnapshot {
    const expected = getExpectedTool(this.state);
    const machineActions: SiteHudAction[] = this.state.machines.map((m) => ({
      id: `select:${m.id}`,
      label: `${m.label}${m.running ? ' ✓' : ` (${m.currentStep}/${m.steps.length})`}`,
      active: this.state.selectedMachineId === m.id,
      highlight: !m.running && this.state.selectedMachineId === m.id,
    }));

    const toolActions: SiteHudAction[] = TOOL_ORDER.map((toolId) => ({
      id: `tool:${toolId}`,
      label: TOOL_LABELS[toolId],
      highlight: toolId === expected,
      disabled: this.state.won,
    }));

    return {
      siteId: this.siteId,
      title: this.title,
      progressLabel: `Machines Running: ${this.state.repairedCount} / 4`,
      progressCurrent: this.state.repairedCount,
      progressTarget: 4,
      hint: this.state.lastHint,
      won: this.state.won,
      showDriveControls: false,
      actions: [...machineActions, ...toolActions],
    };
  }

  public dispose(): void {
    if (this.domElement && this.boundPointerDown) {
      this.domElement.removeEventListener('pointerdown', this.boundPointerDown);
    }
    if (typeof window !== 'undefined' && this.boundKeyDown) {
      window.removeEventListener('keydown', this.boundKeyDown);
    }
    this.boundPointerDown = null;
    this.boundKeyDown = null;

    if (this.scene && this.rootGroup) {
      this.scene.remove(this.rootGroup);
    }
    for (const d of this.disposables) {
      d.dispose();
    }
    this.disposables = [];
    this.bays.clear();
    this.tools.clear();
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
    const floorGeo = this.track(new THREE.PlaneGeometry(28, 22));
    const floorMat = this.track(
      new THREE.MeshStandardMaterial({ color: 0x5c646d, roughness: 0.9 })
    );
    const floor = new THREE.Mesh(floorGeo, floorMat);
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = true;
    parent.add(floor);

    const wallGeo = this.track(new THREE.BoxGeometry(28, 7, 0.6));
    const wallMat = this.track(
      new THREE.MeshStandardMaterial({ color: 0xd9c5a0, roughness: 0.85 })
    );
    const backWall = new THREE.Mesh(wallGeo, wallMat);
    backWall.position.set(0, 3.5, -8.5);
    backWall.receiveShadow = true;
    parent.add(backWall);

    // Workbench along the back wall
    const benchGeo = this.track(new THREE.BoxGeometry(22, 1.0, 2.2));
    const benchMat = this.track(
      new THREE.MeshStandardMaterial({ color: 0x8d5524, roughness: 0.75 })
    );
    const bench = new THREE.Mesh(benchGeo, benchMat);
    bench.position.set(0, 0.5, -6.4);
    bench.castShadow = true;
    bench.receiveShadow = true;
    parent.add(bench);
  }

  private buildBays(parent: THREE.Group): void {
    const bayPositions: ReadonlyArray<{
      id: RepairMachineId;
      x: number;
      z: number;
      color: number;
    }> = [
      { id: 'flat-tyre', x: -7.5, z: -0.5, color: 0xffb703 },
      { id: 'dead-battery', x: -2.5, z: 1.5, color: 0xfb8500 },
      { id: 'empty-fuel', x: 2.5, z: 1.5, color: 0xfbbf24 },
      { id: 'loose-bolts', x: 7.5, z: -0.5, color: 0xe63946 },
    ];

    const padGeo = this.track(new THREE.BoxGeometry(4.0, 0.12, 4.6));
    const padMat = this.track(
      new THREE.MeshStandardMaterial({ color: 0x3b424c, roughness: 0.85 })
    );
    const ringGeo = this.track(new THREE.RingGeometry(2.3, 2.65, 32));
    const ringMat = this.track(
      new THREE.MeshBasicMaterial({
        color: 0xffd166,
        side: THREE.DoubleSide,
      })
    );

    for (const cfg of bayPositions) {
      const bayRoot = new THREE.Group();
      bayRoot.position.set(cfg.x, 0, cfg.z);
      bayRoot.userData = { bayId: cfg.id };

      const pad = new THREE.Mesh(padGeo, padMat);
      pad.position.y = 0.06;
      pad.receiveShadow = true;
      pad.userData = { bayId: cfg.id };
      bayRoot.add(pad);

      const selectionRing = new THREE.Mesh(ringGeo, ringMat);
      selectionRing.rotation.x = -Math.PI / 2;
      selectionRing.position.y = 0.15;
      bayRoot.add(selectionRing);

      const statusMat = this.track(
        new THREE.MeshStandardMaterial({
          color: 0xe63946,
          emissive: 0x550000,
        })
      );
      const statusLight = new THREE.Mesh(
        this.track(new THREE.SphereGeometry(0.28, 12, 12)),
        statusMat
      );
      statusLight.position.set(0, 2.9, 0);
      bayRoot.add(statusLight);

      const bodyGroup = new THREE.Group();
      const chassisMat = this.track(
        new THREE.MeshStandardMaterial({ color: cfg.color, roughness: 0.5 })
      );
      const darkMat = this.track(
        new THREE.MeshStandardMaterial({ color: 0x2b2d42, roughness: 0.7 })
      );

      const chassis = new THREE.Mesh(
        this.track(new THREE.BoxGeometry(2.4, 1.0, 3.2)),
        chassisMat
      );
      chassis.position.y = 1.0;
      chassis.castShadow = true;
      chassis.userData = { bayId: cfg.id };
      bodyGroup.add(chassis);

      const cab = new THREE.Mesh(
        this.track(new THREE.BoxGeometry(1.9, 1.0, 1.3)),
        chassisMat
      );
      cab.position.set(0, 1.9, 0.5);
      cab.castShadow = true;
      cab.userData = { bayId: cfg.id };
      bodyGroup.add(cab);

      // Wheels
      const wheelGeo = this.track(new THREE.CylinderGeometry(0.5, 0.5, 0.4, 14));
      let faultPart: THREE.Object3D = chassis;

      const wheelOffsets: Array<[number, number]> = [
        [-1.25, 1.0],
        [1.25, 1.0],
        [-1.25, -1.0],
        [1.25, -1.0],
      ];
      wheelOffsets.forEach(([wx, wz], idx) => {
        const wheel = new THREE.Mesh(wheelGeo, darkMat);
        wheel.rotation.z = Math.PI / 2;
        wheel.position.set(wx, 0.5, wz);
        wheel.castShadow = true;
        wheel.userData = { bayId: cfg.id };
        bodyGroup.add(wheel);
        if (cfg.id === 'flat-tyre' && idx === 0) {
          faultPart = wheel;
        }
      });

      if (cfg.id === 'dead-battery') {
        const battery = new THREE.Mesh(
          this.track(new THREE.BoxGeometry(0.7, 0.5, 0.5)),
          this.track(
            new THREE.MeshStandardMaterial({
              color: 0xff4d6d,
              emissive: 0x330000,
            })
          )
        );
        battery.position.set(0, 1.75, -0.8);
        bodyGroup.add(battery);
        faultPart = battery;
      } else if (cfg.id === 'empty-fuel') {
        const tank = new THREE.Mesh(
          this.track(new THREE.CylinderGeometry(0.35, 0.35, 0.9, 12)),
          this.track(
            new THREE.MeshStandardMaterial({ color: 0xe63946, roughness: 0.4 })
          )
        );
        tank.position.set(0, 1.85, -0.9);
        bodyGroup.add(tank);
        faultPart = tank;
      } else if (cfg.id === 'loose-bolts') {
        const drum = new THREE.Mesh(
          this.track(new THREE.CylinderGeometry(0.65, 0.65, 2.2, 14)),
          this.track(
            new THREE.MeshStandardMaterial({ color: 0xadb5bd, roughness: 0.4 })
          )
        );
        drum.rotation.z = Math.PI / 2;
        drum.position.set(0, 0.7, 1.7);
        bodyGroup.add(drum);
        faultPart = drum;
      }

      bayRoot.add(bodyGroup);
      parent.add(bayRoot);
      this.interactables.push(bayRoot);

      this.bays.set(cfg.id, {
        id: cfg.id,
        root: bayRoot,
        bodyGroup,
        statusLight,
        statusMat,
        selectionRing,
        faultPart,
        baseX: cfg.x,
        baseZ: cfg.z,
        shakeTimer: 0,
      });
    }
  }

  private buildWorkbenchTools(parent: THREE.Group): void {
    const startX = -9.6;
    const stepX = 2.4;

    TOOL_ORDER.forEach((toolId, idx) => {
      const root = new THREE.Group();
      root.position.set(startX + idx * stepX, 1.0, -6.4);
      root.userData = { toolId };

      const padMat = this.track(
        new THREE.MeshStandardMaterial({
          color: TOOL_COLORS[toolId],
          roughness: 0.45,
        })
      );
      const pad = new THREE.Mesh(
        this.track(new THREE.BoxGeometry(1.7, 0.35, 1.4)),
        padMat
      );
      pad.position.y = 0.18;
      pad.castShadow = true;
      pad.userData = { toolId };
      root.add(pad);

      const handle = new THREE.Mesh(
        this.track(new THREE.CylinderGeometry(0.18, 0.24, 0.7, 10)),
        this.track(
          new THREE.MeshStandardMaterial({ color: 0xf8f9fa, roughness: 0.4 })
        )
      );
      handle.position.y = 0.65;
      handle.userData = { toolId };
      root.add(handle);

      const beacon = new THREE.Mesh(
        this.track(new THREE.OctahedronGeometry(0.32)),
        this.track(
          new THREE.MeshStandardMaterial({
            color: 0xffe066,
            emissive: 0xffb703,
          })
        )
      );
      beacon.position.y = 1.65;
      beacon.visible = false;
      root.add(beacon);

      parent.add(root);
      this.interactables.push(root);
      this.tools.set(toolId, { id: toolId, root, padMat, beacon });
    });
  }

  private syncVisuals(): void {
    for (const machine of this.state.machines) {
      const bay = this.bays.get(machine.id);
      if (!bay) continue;

      bay.selectionRing.visible = this.state.selectedMachineId === machine.id;
      if (machine.running) {
        bay.statusMat.color.setHex(0x2ec4b6);
        bay.statusMat.emissive.setHex(0x0b6e4f);
      } else if (machine.currentStep > 0) {
        bay.statusMat.color.setHex(0xffb703);
        bay.statusMat.emissive.setHex(0x553300);
      } else {
        bay.statusMat.color.setHex(0xe63946);
        bay.statusMat.emissive.setHex(0x550000);
      }

      if (machine.id === 'flat-tyre') {
        const inflated = machine.currentStep >= 3 || machine.running;
        bay.faultPart.scale.set(inflated ? 1 : 0.6, 1, inflated ? 1 : 1.2);
      } else if (machine.id === 'empty-fuel') {
        const filled = machine.currentStep >= 1 || machine.running;
        bay.faultPart.scale.y = filled ? 1.0 : 0.35;
      } else if (machine.id === 'loose-bolts') {
        if (machine.currentStep >= 1 || machine.running) {
          bay.faultPart.rotation.z = Math.PI / 2;
        }
      }
    }
  }

  private spawnSparks(origin: THREE.Vector3, color: number, count: number): void {
    if (!this.rootGroup) return;
    const geo = this.track(new THREE.BoxGeometry(0.16, 0.16, 0.16));
    const mat = this.track(
      new THREE.MeshBasicMaterial({ color })
    );
    for (let i = 0; i < count; i++) {
      const mesh = new THREE.Mesh(geo, mat);
      mesh.position.copy(origin);
      this.rootGroup.add(mesh);
      this.particles.push({
        mesh,
        vel: new THREE.Vector3(
          (Math.random() - 0.5) * 6,
          3 + Math.random() * 4,
          (Math.random() - 0.5) * 6
        ),
        life: 0.65,
        maxLife: 0.65,
      });
    }
  }
}
