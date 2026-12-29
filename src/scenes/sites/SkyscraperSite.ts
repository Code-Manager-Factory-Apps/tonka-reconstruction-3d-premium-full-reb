import * as THREE from "three";
import { createSkyscraperState, hoistCrane, pickGirder, releaseGirder, resetSkyscraper, SKY_BAYS, SKY_FLOORS, skyscraperWon, swingCrane, skyTarget, type SkyscraperState } from "./skyscraperLogic";

export interface GameSiteScene { readonly group: THREE.Group; update(deltaSeconds: number): void; handleKey(key: string): void; reset(): void; dispose(): void; getProgress(): { current: number; total: number; won: boolean }; }
const mat = (color: number, roughness = .82) => new THREE.MeshStandardMaterial({ color, roughness });
const box = (w: number, h: number, d: number, material: THREE.Material) => new THREE.Mesh(new THREE.BoxGeometry(w, h, d), material);

/** Fixed orbit diorama; every control is a chunky raycast target as well as a keyboard action. */
export class SkyscraperSite implements GameSiteScene {
  readonly group = new THREE.Group();
  private state: SkyscraperState = createSkyscraperState();
  private readonly ray = new THREE.Raycaster(); private readonly pointer = new THREE.Vector2();
  private readonly targets: THREE.Object3D[] = []; private readonly girders: THREE.Mesh[] = [];
  private crane!: THREE.Group; private hook!: THREE.Mesh; private canvas?: HTMLCanvasElement; private winSent = false;
  constructor(private readonly onComplete?: () => void, canvas?: HTMLCanvasElement) {
    this.canvas = canvas;
    this.build();
    if (canvas) canvas.addEventListener("pointerdown", this.onPointer);
  }
  private build() {
    const ground = box(18, .35, 10, mat(0xb9a777)); ground.position.set(0, -.28, 0); this.group.add(ground);
    const slab = box(7.5, .2, 4, mat(0x89949c)); slab.position.set(0, -.08, -1.7); this.group.add(slab);
    const steel = mat(0x637b8d), beamMat = mat(0xf5b52b), dark = mat(0x33404a);
    for (let b = 0; b < SKY_BAYS; b++) {
      for (let f = 0; f < SKY_FLOORS; f++) {
        const x = (b - 1) * 2.15, y = f * .72 + .28;
        const post = box(.13, .72, .13, steel); post.position.set(x, y, -1.7); this.group.add(post);
        const cell = box(1.95, .09, .16, mat(0x374957)); cell.position.set(x, y - .3, -1.7); this.group.add(cell);
        const beam = box(1.85, .13, .22, beamMat); beam.position.set(x, y, -1.7); beam.visible = false; this.group.add(beam); this.girders.push(beam);
      }
    }
    this.crane = new THREE.Group(); this.crane.position.set(-2.2, 0, 0);
    const mast = box(.3, 5.2, .3, mat(0xe4a51b)); mast.position.y = 2.6; this.crane.add(mast);
    const boom = box(9, .22, .25, mat(0xf2bd35)); boom.position.set(3.2, 5.05, 0); this.crane.add(boom);
    const counter = box(1.3, .7, .8, mat(0xf0a91b)); counter.position.set(-1.1, 4.8, 0); this.crane.add(counter);
    this.hook = box(.22, .28, .22, dark); this.hook.position.set(0, 2, 0); this.crane.add(this.hook); this.group.add(this.crane);
    const controls: [string, number, number, number, number][] = [
      ["left", -5.2, .22, 1.8, 0], ["right", -3.1, .22, 1.8, 1], ["up", -4.15, .22, 1.8, 2], ["down", -4.15, .22, .9, 3],
      ["pick", 3.2, .22, 1.8, 4], ["drop", 4.5, .22, 1.8, 5], ["reset", 5.8, .22, 1.8, 6],
    ];
    controls.forEach(([action, x, y, z, i]) => { const m = box(.82, .35, .72, [mat(0x3f9c74), mat(0x3f9c74), mat(0x438ac2), mat(0x438ac2), mat(0xe9a51f), mat(0x4a9c62), mat(0xd05d4f)][i]); m.position.set(x, y, z); m.userData.action = action; this.group.add(m); this.targets.push(m); });
    const labelMat = mat(0x31404b); const deck = box(5.5, .1, 1.3, labelMat); deck.position.set(0, -.05, 2.8); this.group.add(deck);
  }
  private onPointer = (ev: PointerEvent) => { if (!this.canvas) return; const r = this.canvas.getBoundingClientRect(); this.pointer.set(((ev.clientX-r.left)/r.width)*2-1, -((ev.clientY-r.top)/r.height)*2+1); this.ray.setFromCamera(this.pointer, this.cameraForRay()); const hit = this.ray.intersectObjects(this.targets, true)[0]; if (hit) this.act(String(hit.object.userData.action)); };
  // Host camera is not part of this scene contract; pointer target placement is also exposed through handleKey.
  private cameraForRay(): THREE.Camera { if (!this.camera) { const c = new THREE.PerspectiveCamera(42, this.canvas ? this.canvas.clientWidth / Math.max(1,this.canvas.clientHeight) : 1, .1, 100); c.position.set(0,8,15); c.lookAt(0,2,0); this.camera=c; } return this.camera; }
  private camera?: THREE.Camera;
  setCamera(camera: THREE.Camera) { this.camera = camera; }
  private act(a: string) {
    if (a === "left") this.state = swingCrane(this.state, -1); else if (a === "right") this.state = swingCrane(this.state, 1);
    else if (a === "up") this.state = hoistCrane(this.state, 1); else if (a === "down") this.state = hoistCrane(this.state, -1);
    else if (a === "pick") this.state = pickGirder(this.state); else if (a === "drop") this.state = releaseGirder(this.state); else if (a === "reset") { this.reset(); return; }
    if (this.state.lastDrop === "placed") { const c = this.state.placed[this.state.placed.length-1]; this.girders[c.floor*SKY_BAYS+c.bay].visible = true; }
    if (this.state.lastDrop === "bounced") this.state = { ...this.state, heldGirder: true };
    if (skyscraperWon(this.state) && !this.winSent) { this.winSent = true; this.onComplete?.(); }
    this.sync();
  }
  private sync() { const target = skyTarget(this.state); this.crane.position.x = -2.2 + this.state.craneBay * 2.15; this.hook.position.y = Math.max(.45, 4.65 - this.state.hookHeight * .72); this.hook.material = this.state.heldGirder ? mat(0xf5b52b) : mat(0x33404a); void target; }
  handleKey(key: string) { const k = key.toLowerCase(); if (k === "arrowleft" || k === "a") this.act("left"); else if (k === "arrowright" || k === "d") this.act("right"); else if (k === "arrowup" || k === "w") this.act("up"); else if (k === "arrowdown" || k === "s") this.act("down"); else if (k === " " || k === "space") this.act(this.state.heldGirder ? "drop" : "pick"); else if (k === "r") this.reset(); }
  update(_deltaSeconds: number) {}
  reset() { this.state = resetSkyscraper(); this.winSent = false; this.girders.forEach(g => g.visible = false); this.sync(); }
  getProgress() { return { current: Math.floor(this.state.placed.length / SKY_BAYS), total: SKY_FLOORS, won: skyscraperWon(this.state) }; }
  dispose() { this.canvas?.removeEventListener("pointerdown", this.onPointer); this.group.traverse(o => { if (o instanceof THREE.Mesh) { o.geometry.dispose(); const ms = Array.isArray(o.material) ? o.material : [o.material]; ms.forEach(m => m.dispose()); } }); }
}
