import * as THREE from 'three';
import {
  disposeObject3D,
  type EngineScene,
  type SceneMountContext,
} from '../engine/SceneInterface';
import type { QualityPreset, QualityTier } from '../engine/QualityManager';

export interface MasterBuilderSceneOptions {
  readonly onBack?: () => void;
}

interface ParadeVehicle {
  readonly group: THREE.Group;
  readonly wheels: THREE.Mesh[];
  readonly angleOffset: number;
  readonly radius: number;
  readonly bouncePhase: number;
}

interface ConfettiParticle {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  rx: number;
  ry: number;
  rz: number;
  vrx: number;
  vry: number;
  vrz: number;
  life: number;
  maxLife: number;
  swayPhase: number;
}

const MAX_CONFETTI = 360;
const CONFETTI_COLORS = [0xfacc15, 0xef4444, 0x3b82f6, 0x22c55e, 0xec4899, 0xf97316];
const PARADE_SPEED = 0.42;

function createStarShape(outerRadius: number, innerRadius: number): THREE.Shape {
  const shape = new THREE.Shape();
  const points = 5;
  const step = Math.PI / points;
  for (let i = 0; i < points * 2; i++) {
    const r = i % 2 === 0 ? outerRadius : innerRadius;
    const angle = i * step - Math.PI / 2;
    const x = Math.cos(angle) * r;
    const y = Math.sin(angle) * r;
    if (i === 0) shape.moveTo(x, y);
    else shape.lineTo(x, y);
  }
  shape.closePath();
  return shape;
}

function addWheels(
  group: THREE.Group,
  wheels: THREE.Mesh[],
  positions: [number, number, number][],
  radius = 0.34,
): void {
  const wheelGeo = new THREE.CylinderGeometry(radius, radius, 0.24, 14);
  wheelGeo.rotateZ(Math.PI / 2);
  const wheelMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.85 });

  for (const [x, y, z] of positions) {
    const wheel = new THREE.Mesh(wheelGeo, wheelMat);
    wheel.position.set(x, y, z);
    wheel.castShadow = true;
    group.add(wheel);
    wheels.push(wheel);
  }
}

/**
 * 6/6 Master Builder finale celebration scene:
 * All 6 iconic construction vehicles parade in formation around the golden
 * Master Builder trophy stage under continuous confetti bursts and joyful lights.
 */
export class MasterBuilderScene implements EngineScene {
  readonly id = 'master-builder';
  readonly scene = new THREE.Scene();

  private readonly onBack?: () => void;
  private readonly vehicles: ParadeVehicle[] = [];
  private readonly partyLights: THREE.PointLight[] = [];
  private readonly confettiData: ConfettiParticle[] = [];

  private confettiMesh: THREE.InstancedMesh | null = null;
  private activeConfettiCount = MAX_CONFETTI;
  private trophyStar: THREE.Group | null = null;
  private sunLight: THREE.DirectionalLight | null = null;

  private mountCtx: SceneMountContext | null = null;
  private unsubscribeEscape: (() => void) | null = null;
  private unsubscribeWheel: (() => void) | null = null;
  private userOrbitedRecently = 0;
  private disposed = false;

  private readonly dummyMatrix = new THREE.Object3D();

  constructor(options: MasterBuilderSceneOptions = {}) {
    this.onBack = options.onBack;
  }

  mount(ctx: SceneMountContext): void {
    this.mountCtx = ctx;
    this.disposed = false;

    this.scene.background = new THREE.Color(0x0f172a);
    this.scene.fog = new THREE.Fog(0x0f172a, 34, 84);

    this.setupLighting(ctx.quality.getPreset());
    this.buildCelebrationPlaza();
    this.buildParadeVehicles();
    this.buildConfettiSystem(ctx.quality.getPreset());

    ctx.cameraRig.setOrbitFocus({
      target: new THREE.Vector3(0, 2.1, 0),
      azimuth: 0.5,
      polar: 1.02,
      distance: 21,
      minPolar: 0.45,
      maxPolar: 1.32,
      minDistance: 12,
      maxDistance: 34,
      stiffness: 6.5,
    });
    ctx.cameraRig.snapToTarget();

    this.unsubscribeEscape = ctx.input.onEscape(() => {
      this.onBack?.();
    });

    this.unsubscribeWheel = ctx.input.onWheel((deltaY) => {
      this.mountCtx?.cameraRig.zoomBy(deltaY * 0.015);
    });
  }

  getVehicleCount(): number {
    return this.vehicles.length;
  }

  getActiveConfettiCount(): number {
    return this.activeConfettiCount;
  }

  update(dt: number, elapsed: number, ctx: SceneMountContext): void {
    if (this.disposed) return;

    const pointer = ctx.input.getPointerState();
    if (pointer.isDown && pointer.wasDragged) {
      ctx.cameraRig.orbitBy(-pointer.dragDeltaX * 0.0055, -pointer.dragDeltaY * 0.0045);
      this.userOrbitedRecently = 3.0;
    } else if (this.userOrbitedRecently > 0) {
      this.userOrbitedRecently = Math.max(0, this.userOrbitedRecently - dt);
    } else {
      ctx.cameraRig.orbitBy(dt * 0.14, 0);
    }

    // Spin & bob Master Builder Trophy Star
    if (this.trophyStar) {
      this.trophyStar.rotation.y += dt * 1.4;
      this.trophyStar.position.y = 4.3 + Math.sin(elapsed * 2.2) * 0.25;
    }

    // Animate 6 vehicles parading in formation
    for (const v of this.vehicles) {
      const angle = elapsed * PARADE_SPEED + v.angleOffset;
      const x = Math.cos(angle) * v.radius;
      const z = Math.sin(angle) * v.radius;
      const nextAngle = angle + 0.05;
      const nx = Math.cos(nextAngle) * v.radius;
      const nz = Math.sin(nextAngle) * v.radius;

      // Joyful squash-and-stretch bounce
      const bounce = Math.abs(Math.sin(elapsed * 4.5 + v.bouncePhase));
      v.group.position.set(x, bounce * 0.16, z);
      v.group.scale.set(1 - bounce * 0.03, 1 + bounce * 0.05, 1 - bounce * 0.03);
      v.group.lookAt(nx, v.group.position.y, nz);

      for (const wheel of v.wheels) {
        wheel.rotation.x += dt * 7.2;
      }
    }

    // Sweep joyful celebration lights
    for (let i = 0; i < this.partyLights.length; i++) {
      const light = this.partyLights[i];
      const orbitAngle = elapsed * 1.3 + (i * Math.PI * 2) / this.partyLights.length;
      light.position.x = Math.cos(orbitAngle) * 7.5;
      light.position.z = Math.sin(orbitAngle) * 7.5;
      light.intensity = 18 + Math.sin(elapsed * 4 + i * 1.7) * 6;
    }

    // Update continuous confetti bursts
    this.updateConfetti(dt, elapsed);
  }

  onQualityChange(_tier: QualityTier, preset: QualityPreset): void {
    if (this.sunLight) {
      this.sunLight.castShadow = preset.shadowsEnabled;
    }
    this.activeConfettiCount = Math.max(40, Math.floor(MAX_CONFETTI * preset.particleScale));
    if (this.confettiMesh) {
      this.confettiMesh.count = this.activeConfettiCount;
    }
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;

    this.unsubscribeEscape?.();
    this.unsubscribeEscape = null;
    this.unsubscribeWheel?.();
    this.unsubscribeWheel = null;
    this.mountCtx = null;

    this.vehicles.length = 0;
    this.partyLights.length = 0;
    this.confettiData.length = 0;
    this.confettiMesh = null;
    this.trophyStar = null;

    disposeObject3D(this.scene);
  }

  private setupLighting(preset: QualityPreset): void {
    const hemi = new THREE.HemisphereLight(0xfef08a, 0x1e293b, 0.75);
    this.scene.add(hemi);

    const sun = new THREE.DirectionalLight(0xfff7ed, 1.35);
    sun.position.set(14, 24, 14);
    sun.castShadow = preset.shadowsEnabled;
    sun.shadow.mapSize.set(preset.shadowMapSize, preset.shadowMapSize);
    sun.shadow.camera.near = 2;
    sun.shadow.camera.far = 65;
    const d = 18;
    sun.shadow.camera.left = -d;
    sun.shadow.camera.right = d;
    sun.shadow.camera.top = d;
    sun.shadow.camera.bottom = -d;
    this.scene.add(sun);
    this.sunLight = sun;

    const partyColors = [0xfacc15, 0x38bdf8, 0xec4899, 0x4ade80];
    for (let i = 0; i < partyColors.length; i++) {
      const pLight = new THREE.PointLight(partyColors[i], 20, 24, 1.6);
      const a = (i * Math.PI * 2) / partyColors.length;
      pLight.position.set(Math.cos(a) * 7.5, 5.5, Math.sin(a) * 7.5);
      this.scene.add(pLight);
      this.partyLights.push(pLight);
    }
  }

  private buildCelebrationPlaza(): void {
    // Ground plaza
    const ground = new THREE.Mesh(
      new THREE.CylinderGeometry(18, 19, 1.2, 48),
      new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.75 }),
    );
    ground.position.y = -0.6;
    ground.receiveShadow = true;
    this.scene.add(ground);

    // Golden parade ring track
    const track = new THREE.Mesh(
      new THREE.RingGeometry(6.8, 11.4, 48),
      new THREE.MeshStandardMaterial({
        color: 0x475569,
        roughness: 0.8,
        side: THREE.DoubleSide,
      }),
    );
    track.rotation.x = -Math.PI / 2;
    track.position.y = 0.02;
    track.receiveShadow = true;
    this.scene.add(track);

    // Inner golden trim ring
    const trim = new THREE.Mesh(
      new THREE.TorusGeometry(6.6, 0.14, 10, 48),
      new THREE.MeshStandardMaterial({
        color: 0xfacc15,
        emissive: 0x854d0e,
        emissiveIntensity: 0.4,
        roughness: 0.25,
        metalness: 0.7,
      }),
    );
    trim.rotation.x = Math.PI / 2;
    trim.position.y = 0.12;
    this.scene.add(trim);

    // Central Master Builder Trophy Podium
    const tier1 = new THREE.Mesh(
      new THREE.CylinderGeometry(3.2, 3.6, 0.7, 24),
      new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.5 }),
    );
    tier1.position.y = 0.35;
    tier1.receiveShadow = true;
    this.scene.add(tier1);

    const tier2 = new THREE.Mesh(
      new THREE.CylinderGeometry(1.7, 2.0, 1.3, 20),
      new THREE.MeshStandardMaterial({
        color: 0xf59e0b,
        roughness: 0.3,
        metalness: 0.6,
      }),
    );
    tier2.position.y = 1.35;
    tier2.castShadow = true;
    this.scene.add(tier2);

    const starShape = createStarShape(1.55, 0.72);
    const starGeo = new THREE.ExtrudeGeometry(starShape, {
      depth: 0.42,
      bevelEnabled: true,
      bevelThickness: 0.12,
      bevelSize: 0.1,
      bevelSegments: 2,
    });
    starGeo.center();

    const starMesh = new THREE.Mesh(
      starGeo,
      new THREE.MeshStandardMaterial({
        color: 0xfacc15,
        emissive: 0xb45309,
        emissiveIntensity: 0.55,
        roughness: 0.2,
        metalness: 0.8,
      }),
    );
    starMesh.castShadow = true;

    const starGroup = new THREE.Group();
    starGroup.add(starMesh);
    starGroup.position.y = 4.3;
    this.scene.add(starGroup);
    this.trophyStar = starGroup;
  }

  private buildParadeVehicles(): void {
    const specs: Array<{
      build: () => { group: THREE.Group; wheels: THREE.Mesh[] };
      radius: number;
    }> = [
      { build: () => this.createServiceTruck(), radius: 9.0 },
      { build: () => this.createBulldozer(), radius: 9.0 },
      { build: () => this.createAsphaltRoller(), radius: 9.0 },
      { build: () => this.createCraneCarrier(), radius: 9.0 },
      { build: () => this.createSnowPlow(), radius: 9.0 },
      { build: () => this.createGoldExcavator(), radius: 9.0 },
    ];

    for (let i = 0; i < specs.length; i++) {
      const { group, wheels } = specs[i].build();
      this.scene.add(group);
      this.vehicles.push({
        group,
        wheels,
        angleOffset: (i * Math.PI * 2) / specs.length,
        radius: specs[i].radius,
        bouncePhase: i * 1.05,
      });
    }
  }

  private createServiceTruck(): { group: THREE.Group; wheels: THREE.Mesh[] } {
    const group = new THREE.Group();
    const wheels: THREE.Mesh[] = [];
    const red = new THREE.MeshStandardMaterial({ color: 0xdc2626, roughness: 0.45 });
    const white = new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.5 });

    const body = new THREE.Mesh(new THREE.BoxGeometry(1.4, 0.75, 2.5), red);
    body.position.y = 0.72;
    body.castShadow = true;
    group.add(body);

    const cab = new THREE.Mesh(new THREE.BoxGeometry(1.3, 0.75, 0.95), white);
    cab.position.set(0, 1.35, 0.65);
    cab.castShadow = true;
    group.add(cab);

    const beacon = new THREE.Mesh(
      new THREE.CylinderGeometry(0.16, 0.16, 0.22, 10),
      new THREE.MeshStandardMaterial({ color: 0xfacc15, emissive: 0xf59e0b, emissiveIntensity: 0.7 }),
    );
    beacon.position.set(0, 1.82, 0.65);
    group.add(beacon);

    addWheels(group, wheels, [
      [-0.75, 0.34, 0.78],
      [0.75, 0.34, 0.78],
      [-0.75, 0.34, -0.78],
      [0.75, 0.34, -0.78],
    ]);
    return { group, wheels };
  }

  private createBulldozer(): { group: THREE.Group; wheels: THREE.Mesh[] } {
    const group = new THREE.Group();
    const wheels: THREE.Mesh[] = [];
    const yellow = new THREE.MeshStandardMaterial({ color: 0xfacc15, roughness: 0.45 });
    const dark = new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.7 });

    const body = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.85, 2.1), yellow);
    body.position.y = 0.75;
    body.castShadow = true;
    group.add(body);

    const cab = new THREE.Mesh(new THREE.BoxGeometry(1.2, 0.8, 1.0), yellow);
    cab.position.set(0, 1.45, -0.15);
    cab.castShadow = true;
    group.add(cab);

    const blade = new THREE.Mesh(new THREE.BoxGeometry(1.95, 0.75, 0.25), dark);
    blade.position.set(0, 0.55, 1.35);
    blade.castShadow = true;
    group.add(blade);

    addWheels(group, wheels, [
      [-0.8, 0.34, 0.65],
      [0.8, 0.34, 0.65],
      [-0.8, 0.34, -0.65],
      [0.8, 0.34, -0.65],
    ]);
    return { group, wheels };
  }

  private createAsphaltRoller(): { group: THREE.Group; wheels: THREE.Mesh[] } {
    const group = new THREE.Group();
    const wheels: THREE.Mesh[] = [];
    const orange = new THREE.MeshStandardMaterial({ color: 0xf97316, roughness: 0.45 });
    const steel = new THREE.MeshStandardMaterial({ color: 0x64748b, roughness: 0.35, metalness: 0.5 });

    const body = new THREE.Mesh(new THREE.BoxGeometry(1.35, 0.7, 1.8), orange);
    body.position.set(0, 0.85, -0.35);
    body.castShadow = true;
    group.add(body);

    const cab = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.75, 0.85), orange);
    cab.position.set(0, 1.5, -0.55);
    cab.castShadow = true;
    group.add(cab);

    const drumGeo = new THREE.CylinderGeometry(0.52, 0.52, 1.65, 16);
    drumGeo.rotateZ(Math.PI / 2);
    const drum = new THREE.Mesh(drumGeo, steel);
    drum.position.set(0, 0.52, 0.92);
    drum.castShadow = true;
    group.add(drum);
    wheels.push(drum);

    addWheels(group, wheels, [
      [-0.72, 0.34, -0.75],
      [0.72, 0.34, -0.75],
    ]);
    return { group, wheels };
  }

  private createCraneCarrier(): { group: THREE.Group; wheels: THREE.Mesh[] } {
    const group = new THREE.Group();
    const wheels: THREE.Mesh[] = [];
    const sky = new THREE.MeshStandardMaterial({ color: 0x0ea5e9, roughness: 0.45 });
    const yellow = new THREE.MeshStandardMaterial({ color: 0xfacc15, roughness: 0.4 });

    const chassis = new THREE.Mesh(new THREE.BoxGeometry(1.4, 0.6, 2.7), sky);
    chassis.position.y = 0.65;
    chassis.castShadow = true;
    group.add(chassis);

    const cab = new THREE.Mesh(new THREE.BoxGeometry(1.25, 0.75, 0.85), sky);
    cab.position.set(0, 1.25, 0.82);
    cab.castShadow = true;
    group.add(cab);

    const boom = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.32, 2.4), yellow);
    boom.position.set(0, 1.48, -0.2);
    boom.rotation.x = -0.25;
    boom.castShadow = true;
    group.add(boom);

    addWheels(group, wheels, [
      [-0.76, 0.34, 0.85],
      [0.76, 0.34, 0.85],
      [-0.76, 0.34, -0.1],
      [0.76, 0.34, -0.1],
      [-0.76, 0.34, -0.95],
      [0.76, 0.34, -0.95],
    ]);
    return { group, wheels };
  }

  private createSnowPlow(): { group: THREE.Group; wheels: THREE.Mesh[] } {
    const group = new THREE.Group();
    const wheels: THREE.Mesh[] = [];
    const blue = new THREE.MeshStandardMaterial({ color: 0x2563eb, roughness: 0.45 });
    const snow = new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.4 });

    const body = new THREE.Mesh(new THREE.BoxGeometry(1.45, 0.8, 2.4), blue);
    body.position.y = 0.75;
    body.castShadow = true;
    group.add(body);

    const cab = new THREE.Mesh(new THREE.BoxGeometry(1.3, 0.75, 0.9), snow);
    cab.position.set(0, 1.4, 0.55);
    cab.castShadow = true;
    group.add(cab);

    const plow = new THREE.Mesh(new THREE.ConeGeometry(1.15, 0.85, 3), snow);
    plow.rotation.x = Math.PI / 2;
    plow.rotation.z = Math.PI;
    plow.position.set(0, 0.55, 1.55);
    plow.castShadow = true;
    group.add(plow);

    addWheels(group, wheels, [
      [-0.76, 0.34, 0.75],
      [0.76, 0.34, 0.75],
      [-0.76, 0.34, -0.75],
      [0.76, 0.34, -0.75],
    ]);
    return { group, wheels };
  }

  private createGoldExcavator(): { group: THREE.Group; wheels: THREE.Mesh[] } {
    const group = new THREE.Group();
    const wheels: THREE.Mesh[] = [];
    const gold = new THREE.MeshStandardMaterial({
      color: 0xfbbf24,
      roughness: 0.35,
      metalness: 0.35,
    });
    const dark = new THREE.MeshStandardMaterial({ color: 0x292524, roughness: 0.75 });

    const base = new THREE.Mesh(new THREE.BoxGeometry(1.45, 0.5, 2.0), dark);
    base.position.y = 0.55;
    base.castShadow = true;
    group.add(base);

    const house = new THREE.Mesh(new THREE.BoxGeometry(1.25, 0.9, 1.35), gold);
    house.position.set(0, 1.2, -0.2);
    house.castShadow = true;
    group.add(house);

    const arm = new THREE.Mesh(new THREE.BoxGeometry(0.28, 1.35, 0.28), gold);
    arm.position.set(0, 1.65, 0.85);
    arm.rotation.x = 0.55;
    arm.castShadow = true;
    group.add(arm);

    addWheels(group, wheels, [
      [-0.76, 0.34, 0.65],
      [0.76, 0.34, 0.65],
      [-0.76, 0.34, -0.65],
      [0.76, 0.34, -0.65],
    ]);
    return { group, wheels };
  }

  private buildConfettiSystem(preset: QualityPreset): void {
    const geo = new THREE.PlaneGeometry(0.26, 0.14);
    const mat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      side: THREE.DoubleSide,
    });
    const mesh = new THREE.InstancedMesh(geo, mat, MAX_CONFETTI);
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);

    const color = new THREE.Color();
    for (let i = 0; i < MAX_CONFETTI; i++) {
      color.setHex(CONFETTI_COLORS[i % CONFETTI_COLORS.length]);
      mesh.setColorAt(i, color);
      const p = this.spawnConfettiParticle(i);
      // Stagger initial life so bursts are already mid-air on frame 1
      p.life = (i / MAX_CONFETTI) * p.maxLife;
      p.y += p.vy * p.life * 0.45;
      this.confettiData.push(p);
    }
    if (mesh.instanceColor) {
      mesh.instanceColor.needsUpdate = true;
    }

    this.activeConfettiCount = Math.max(40, Math.floor(MAX_CONFETTI * preset.particleScale));
    mesh.count = this.activeConfettiCount;
    this.confettiMesh = mesh;
    this.scene.add(mesh);
  }

  private spawnConfettiParticle(index: number): ConfettiParticle {
    const cannonAngle = (index % 6) * ((Math.PI * 2) / 6);
    const originRadius = 4.2;
    const spread = 0.85;
    const speed = 6.5 + (index % 7) * 0.8;
    return {
      x: Math.cos(cannonAngle) * originRadius + ((index % 5) - 2) * 0.25,
      y: 0.6,
      z: Math.sin(cannonAngle) * originRadius + (((index * 3) % 5) - 2) * 0.25,
      vx: Math.cos(cannonAngle + (index % 3) * 0.3) * spread + ((index % 7) - 3) * 0.45,
      vy: speed,
      vz: Math.sin(cannonAngle + (index % 3) * 0.3) * spread + (((index * 2) % 7) - 3) * 0.45,
      rx: (index % 6) * 0.5,
      ry: (index % 4) * 0.7,
      rz: (index % 5) * 0.4,
      vrx: 3.5 + (index % 4),
      vry: 4.0 + (index % 3),
      vrz: 2.5 + (index % 5),
      life: 0,
      maxLife: 3.2 + (index % 5) * 0.35,
      swayPhase: index * 0.73,
    };
  }

  private updateConfetti(dt: number, elapsed: number): void {
    if (!this.confettiMesh) return;

    const gravity = -5.2;
    for (let i = 0; i < this.activeConfettiCount; i++) {
      let p = this.confettiData[i];
      p.life += dt;
      if (p.life >= p.maxLife || p.y < 0.05) {
        p = this.spawnConfettiParticle(i + Math.floor(elapsed * 13));
        this.confettiData[i] = p;
      }

      p.vy += gravity * dt;
      p.vx *= 1 - Math.min(0.5, dt * 0.6);
      p.vz *= 1 - Math.min(0.5, dt * 0.6);

      p.x += (p.vx + Math.sin(elapsed * 3.5 + p.swayPhase) * 0.65) * dt;
      p.y += p.vy * dt;
      p.z += (p.vz + Math.cos(elapsed * 3.2 + p.swayPhase) * 0.65) * dt;

      p.rx += p.vrx * dt;
      p.ry += p.vry * dt;
      p.rz += p.vrz * dt;

      this.dummyMatrix.position.set(p.x, p.y, p.z);
      this.dummyMatrix.rotation.set(p.rx, p.ry, p.rz);
      this.dummyMatrix.scale.setScalar(1);
      this.dummyMatrix.updateMatrix();
      this.confettiMesh.setMatrixAt(i, this.dummyMatrix.matrix);
    }

    this.confettiMesh.instanceMatrix.needsUpdate = true;
  }
}
