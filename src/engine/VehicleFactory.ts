import * as THREE from 'three';
import { MaterialsAndTextures } from './MaterialsAndTextures';

export type VehicleType = 'bulldozer' | 'dump-truck' | 'road-roller' | 'tower-crane' | 'snow-plow' | 'excavator' | 'delivery-truck' | 'garage-tow' | 'garage-fuel' | 'garage-repair' | 'garage-battery';
export interface VehicleRig {
  type: VehicleType;
  root: THREE.Group;
  /** Named moving parts can be driven by a site animation or a generic pose. */
  parts: Record<string, THREE.Object3D>;
  update(dt: number, motion?: { speed?: number; bounce?: number; action?: number }): void;
  dispose(): void;
}

const YELLOW = '#f6bd18', BLUE = '#2582b8', ORANGE = '#ee7621', GREEN = '#5c9b57';

/** Builds original, chunky low-poly vehicle rigs with stable named articulation points. */
export class VehicleFactory {
  constructor(private readonly surfaces = new MaterialsAndTextures()) {}

  build(type: VehicleType, color?: THREE.ColorRepresentation): VehicleRig {
    const root = new THREE.Group(); root.name = type;
    const parts: Record<string, THREE.Object3D> = {};
    const paint = this.surfaces.material('paint', color ?? (type === 'delivery-truck' ? BLUE : YELLOW));
    const dark = this.surfaces.material('rubber'), metal = this.surfaces.material('metal');
    const glass = new THREE.MeshStandardMaterial({ color: '#b8e4ed', roughness: 0.3, metalness: 0.08 });
    const add = (parent: THREE.Object3D, geo: THREE.BufferGeometry, mat: THREE.Material, x: number, y: number, z: number, name?: string) => {
      const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.castShadow = true; m.receiveShadow = true;
      if (name) { m.name = name; parts[name] = m; } parent.add(m); return m;
    };
    const box = (p: THREE.Object3D, x: number, y: number, z: number, w: number, h: number, d: number, mat: THREE.Material, name?: string) => add(p, new THREE.BoxGeometry(w, h, d, 1, 1, 1), mat, x, y, z, name);
    const wheel = (x: number, z: number, radius = 0.42) => {
      const pivot = new THREE.Group(); pivot.position.set(x, radius, z); root.add(pivot); parts[`wheel${Object.keys(parts).filter(k => k.startsWith('wheel')).length}`] = pivot;
      const w = add(pivot, new THREE.CylinderGeometry(radius, radius, 0.25, 10), dark, 0, 0, 0); w.rotation.z = Math.PI / 2;
      add(pivot, new THREE.CylinderGeometry(radius * 0.52, radius * 0.52, 0.27, 8), metal, 0, 0, 0).rotation.z = Math.PI / 2;
      return pivot;
    };

    // Universal friendly body, raised cab and soft-edged visual proportions.
    const chassis = box(root, 0, 0.72, 0, 2.45, 0.55, 1.25, paint, 'chassis');
    chassis.geometry = new THREE.BoxGeometry(2.45, 0.55, 1.25, 1, 1, 1);
    box(root, 0.48, 1.32, 0, 0.9, 0.75, 1.0, paint, 'cab');
    box(root, 0.48, 1.38, 0.515, 0.58, 0.43, 0.025, glass, 'windshield');
    box(root, 0.48, 1.38, -0.515, 0.58, 0.43, 0.025, glass);

    const isTracked = ['bulldozer', 'excavator'].includes(type);
    if (isTracked) {
      for (const z of [-0.55, 0.55]) {
        const track = add(root, new THREE.CapsuleGeometry(0.35, 1.2, 3, 8), dark, -0.05, 0.43, z, z < 0 ? 'leftTrack' : 'rightTrack');
        track.rotation.z = Math.PI / 2;
      }
    } else {
      const count = type === 'road-roller' ? 2 : 4;
      for (let i = 0; i < count; i++) {
        const x = count === 2 ? (i ? 0.78 : -0.78) : (i < 2 ? -0.72 : 0.75);
        const z = count === 2 ? 0 : (i % 2 ? 0.62 : -0.62);
        if (type === 'road-roller' && i === 0) {
          const drum = add(root, new THREE.CylinderGeometry(0.52, 0.52, 1.28, 12), metal, x, 0.53, z, 'rollerDrum'); drum.rotation.z = Math.PI / 2;
        } else wheel(x, z, type === 'snow-plow' ? 0.35 : 0.39);
      }
    }

    if (type === 'bulldozer') {
      const blade = new THREE.Group(); blade.position.set(-1.35, 0.58, 0); root.add(blade); parts.blade = blade;
      box(blade, -0.12, 0.02, 0, 0.25, 0.9, 1.8, metal);
      box(blade, -0.22, -0.44, 0, 0.18, 0.12, 1.7, metal);
    } else if (type === 'dump-truck' || type === 'delivery-truck') {
      const bed = new THREE.Group(); bed.position.set(-0.45, 1.04, 0); root.add(bed); parts.bed = bed;
      const bedMat = type === 'dump-truck' ? paint : this.surfaces.material('paint', '#d2dbe1');
      box(bed, -0.12, 0.22, 0, 1.38, 0.18, 1.0, bedMat);
      for (const z of [-0.46, 0.46]) box(bed, -0.12, 0.39, z, 1.38, 0.3, 0.09, bedMat);
      parts.hydraulic = box(root, -0.2, 0.95, 0, 0.13, 0.55, 0.13, metal, 'hydraulic');
    } else if (type === 'excavator') {
      const boomBase = new THREE.Group(); boomBase.position.set(0.38, 1.65, 0); root.add(boomBase); parts.boom = boomBase;
      box(boomBase, -0.55, 0.1, 0, 1.45, 0.22, 0.26, paint).rotation.z = -0.28;
      const stick = new THREE.Group(); stick.position.set(-1.08, 0.28, 0); boomBase.add(stick); parts.stick = stick;
      box(stick, -0.48, -0.1, 0, 1.15, 0.17, 0.2, paint).rotation.z = 0.48;
      const bucket = new THREE.Group(); bucket.position.set(-1.05, -0.34, 0); stick.add(bucket); parts.bucket = bucket;
      add(bucket, new THREE.CylinderGeometry(0.22, 0.3, 0.55, 7, 1, true, 0, Math.PI), metal, 0, 0, 0).rotation.z = Math.PI / 2;
    } else if (type === 'tower-crane') {
      const tower = box(root, 0, 2.15, 0, 0.38, 3.2, 0.38, metal, 'tower');
      const boom = new THREE.Group(); boom.position.set(0, 3.7, 0); root.add(boom); parts.craneBoom = boom;
      box(boom, 0, 0, 0, 3.9, 0.25, 0.3, this.surfaces.material('paint', ORANGE));
      const hook = new THREE.Group(); hook.position.set(1.15, -0.2, 0); boom.add(hook); parts.hook = hook;
      box(hook, 0, -0.55, 0, 0.07, 0.8, 0.07, metal, 'cable');
      add(hook, new THREE.TorusGeometry(0.17, 0.055, 5, 8, Math.PI * 1.55), metal, 0, -1.0, 0, 'hookShape').rotation.x = Math.PI / 2;
      void tower;
    } else if (type === 'snow-plow') {
      const plow = new THREE.Group(); plow.position.set(-1.25, 0.6, 0); root.add(plow); parts.plow = plow;
      const blade = box(plow, -0.08, 0, 0, 0.22, 0.75, 1.75, metal); blade.rotation.x = -0.12;
    } else if (type.startsWith('garage-')) {
      const tool = new THREE.Group(); tool.position.set(-0.2, 1.7, 0.7); root.add(tool); parts.tool = tool;
      if (type === 'garage-fuel') {
        box(tool, 0, 0.25, 0, 0.3, 0.42, 0.25, this.surfaces.material('paint', GREEN));
        add(tool, new THREE.TorusGeometry(0.18, 0.045, 5, 8), dark, 0, -0.08, 0, 'hose');
      } else if (type === 'garage-battery') box(tool, 0, 0.2, 0, 0.46, 0.32, 0.32, this.surfaces.material('paint', '#2879bd'));
      else if (type === 'garage-repair') box(tool, 0, 0.2, 0, 0.58, 0.12, 0.12, metal);
      else { box(tool, 0, 0.2, 0, 0.4, 0.22, 0.22, this.surfaces.material('paint', '#5fa45a')); box(tool, -0.4, 0.2, 0, 0.3, 0.7, 0.65, metal); }
    }
    if (!type.startsWith('garage-') && type !== 'tower-crane') box(root, 1.18, 0.8, 0, 0.12, 0.16, 0.8, this.surfaces.material('paint', '#fff1aa'), 'headlights');
    root.userData.vehicleRig = true;

    return {
      type, root, parts,
      update(dt, motion = {}) {
        const speed = motion.speed ?? 0, bounce = THREE.MathUtils.clamp(motion.bounce ?? 0, -0.3, 0.3);
        // Soft spring response: the chassis compresses and rebounds without moving the rig anchor.
        const t = Math.max(0, Math.min(1, dt * 12));
        root.scale.y += ((1 - Math.abs(bounce)) - root.scale.y) * t;
        root.position.y = Math.sin(performanceNow() * 0.012) * Math.min(0.025, Math.abs(speed) * 0.001) + bounce * 0.08;
        for (const [name, part] of Object.entries(parts)) {
          if (name.startsWith('wheel') || name === 'rollerDrum') part.rotation.z += speed * dt * 1.8;
        }
        if (parts.leftTrack) { parts.leftTrack.rotation.y += speed * dt * 1.4; parts.rightTrack.rotation.y += speed * dt * 1.4; }
        if (parts.blade) parts.blade.rotation.z += ((motion.action ?? 0) * 0.1 - parts.blade.rotation.z) * t;
        if (parts.bed) parts.bed.rotation.z += ((motion.action ?? 0) * 0.55 - parts.bed.rotation.z) * t;
        if (parts.boom) parts.boom.rotation.z += ((motion.action ?? 0) * 0.5 - parts.boom.rotation.z) * t;
        if (parts.stick) parts.stick.rotation.z = Math.sin(motion.action ?? 0) * 0.16;
        if (parts.bucket) parts.bucket.rotation.z = -Math.sin(motion.action ?? 0) * 0.32;
        if (parts.plow) parts.plow.rotation.y = Math.sin(motion.action ?? 0) * 0.18;
        if (parts.craneBoom) parts.craneBoom.rotation.y = motion.action ?? 0;
        if (parts.hook) parts.hook.position.y = -0.2 - Math.max(0, Math.sin(motion.action ?? 0)) * 0.8;
      },
      dispose() { root.traverse(o => { const m = o as THREE.Mesh; if (m.geometry) m.geometry.dispose(); }); },
    };
  }
}

function performanceNow(): number { return typeof performance !== 'undefined' ? performance.now() : Date.now(); }
