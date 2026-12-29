import * as THREE from 'three';

export type ParticleKind = 'dust' | 'snow' | 'sparks' | 'boulder' | 'gold' | 'confetti';
export interface ParticleOptions { count?: number; position?: THREE.Vector3; direction?: THREE.Vector3; spread?: number; size?: number; lifetime?: number; }
interface Particle { mesh: THREE.Mesh; velocity: THREE.Vector3; age: number; life: number; kind: ParticleKind; gravity: number; material: THREE.MeshBasicMaterial; }

/** Fixed-capacity pooled particles. Emission silently reuses the oldest live slot at capacity. */
export class ParticleSystem {
  private readonly pool: Particle[] = [];
  private readonly geometries = new Map<ParticleKind, THREE.BufferGeometry>();
  private readonly materials = new Map<ParticleKind, THREE.MeshBasicMaterial>();
  private cursor = 0;
  constructor(private readonly scene: THREE.Scene, readonly capacity = 240) {
    this.geometries.set('dust', new THREE.SphereGeometry(0.5, 6, 4));
    this.geometries.set('snow', new THREE.IcosahedronGeometry(0.5, 0));
    this.geometries.set('sparks', new THREE.OctahedronGeometry(0.5, 0));
    this.geometries.set('boulder', new THREE.DodecahedronGeometry(0.5, 0));
    this.geometries.set('gold', new THREE.OctahedronGeometry(0.5, 0));
    this.geometries.set('confetti', new THREE.BoxGeometry(0.7, 0.7, 0.15));
    const palette: Record<ParticleKind, string[]> = {
      dust: ['#b69b76', '#d2b88e'], snow: ['#ffffff', '#b9e8ff'], sparks: ['#ffd247', '#ff782b'],
      boulder: ['#716b62', '#9c9387'], gold: ['#ffd528', '#fff2a1'], confetti: ['#ed6250', '#58a8e8', '#f4c433', '#68ba76'],
    };
    (Object.keys(palette) as ParticleKind[]).forEach(kind => this.materials.set(kind, new THREE.MeshBasicMaterial({ color: palette[kind][0], transparent: true, opacity: 1 })));
    for (let i = 0; i < Math.max(1, capacity); i++) {
      const kind: ParticleKind = 'dust';
      const material = this.materials.get(kind)!.clone();
      const mesh = new THREE.Mesh(this.geometries.get(kind)!, material); mesh.visible = false; mesh.frustumCulled = false; scene.add(mesh);
      this.pool.push({ mesh, velocity: new THREE.Vector3(), age: 1, life: 1, kind, gravity: 0, material });
    }
  }
  get activeCount(): number { return this.pool.reduce((n, p) => n + (p.age < p.life ? 1 : 0), 0); }

  emit(kind: ParticleKind, options: ParticleOptions = {}): number {
    const count = Math.min(this.capacity, Math.max(0, Math.floor(options.count ?? 1)));
    for (let n = 0; n < count; n++) {
      const p = this.pool[this.cursor++ % this.pool.length];
      const spread = options.spread ?? 1;
      const d = options.direction?.clone() ?? new THREE.Vector3(0, 1, 0);
      d.x += (Math.random() - 0.5) * spread; d.y += Math.random() * spread * 0.55; d.z += (Math.random() - 0.5) * spread;
      p.kind = kind; p.age = 0; p.life = options.lifetime ?? (kind === 'sparks' ? 0.45 : 1.15); p.gravity = kind === 'snow' ? -0.15 : kind === 'dust' ? -0.35 : kind === 'confetti' ? -1.5 : -2.8;
      p.mesh.geometry = this.geometries.get(kind)!; p.material.color.set(kind === 'confetti' ? ['#ed6250', '#58a8e8', '#f4c433', '#68ba76'][Math.floor(Math.random() * 4)] : this.materials.get(kind)!.color); p.mesh.visible = true;
      p.mesh.position.copy(options.position ?? new THREE.Vector3()); p.mesh.scale.setScalar(options.size ?? (kind === 'boulder' ? 0.28 : 0.12));
      p.velocity.copy(d.normalize().multiplyScalar(0.7 + Math.random() * 1.8));
    }
    return count;
  }

  update(dt: number): void {
    const step = Math.min(Math.max(dt, 0), 0.05);
    for (const p of this.pool) {
      if (p.age >= p.life) continue;
      p.age += step; if (p.age >= p.life) { p.mesh.visible = false; continue; }
      p.velocity.y += p.gravity * step;
      p.mesh.position.addScaledVector(p.velocity, step);
      const remain = 1 - p.age / p.life;
      p.mesh.scale.multiplyScalar(p.kind === 'dust' ? 1 + step * 0.7 : 1 - step * 0.55);
      p.material.opacity = p.kind === 'dust' ? remain * 0.65 : remain;
      if (p.kind === 'confetti' || p.kind === 'sparks') { p.mesh.rotation.x += step * 6; p.mesh.rotation.y += step * 4; }
    }
  }
  clear(): void { for (const p of this.pool) { p.age = p.life; p.mesh.visible = false; } }
  dispose(): void { this.pool.forEach(p => { this.scene.remove(p.mesh); p.material.dispose(); }); this.geometries.forEach(g => g.dispose()); this.materials.forEach(m => m.dispose()); this.pool.length = 0; }
}
