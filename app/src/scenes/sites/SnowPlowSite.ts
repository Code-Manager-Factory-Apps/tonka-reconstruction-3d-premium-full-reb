import * as THREE from "three";
import { createSnowPlowState, driveSnowPlow, plowNextCheckpoint, resetSnowPlow, snowPlowWon, type SnowPlowState } from "./snowPlowLogic";
import type { GameSiteScene } from "./SkyscraperSite";

const material = (color: number) => new THREE.MeshStandardMaterial({ color, roughness: .9 });
const cube = (w: number, h: number, d: number, color: number) => new THREE.Mesh(new THREE.BoxGeometry(w,h,d), material(color));
/** A three bend mountain road; click each drift or use arrows/WASD to plow forward. */
export class SnowPlowSite implements GameSiteScene {
  readonly group = new THREE.Group(); private state: SnowPlowState = createSnowPlowState();
  private readonly ray = new THREE.Raycaster(); private readonly pointer = new THREE.Vector2(); private readonly targets: THREE.Object3D[] = [];
  private canvas?: HTMLCanvasElement; private camera?: THREE.Camera; private truck!: THREE.Group; private plow!: THREE.Group; private drifts: THREE.Mesh[] = []; private winSent = false;
  constructor(private readonly onComplete?: () => void, canvas?: HTMLCanvasElement) { this.canvas=canvas; this.build(); if(canvas) canvas.addEventListener("pointerdown",this.onPointer); }
  setCamera(camera: THREE.Camera) { this.camera=camera; }
  private build() {
    const mountain = cube(14,.5,9,0x82939a); mountain.position.set(0,-.35,0); this.group.add(mountain);
    const roadMat=material(0x48555c); const roadPoints=[[-5,-2.5],[-2,-2.5],[-2,0],[1,0],[1,2.4],[5,2.4]];
    for(let i=0;i<roadPoints.length-1;i++){ const [x,z]=roadPoints[i], [nx,nz]=roadPoints[i+1]; const dx=nx-x,dz=nz-z; const seg=cube(Math.abs(dx)||.85,.13,Math.abs(dz)||.85,0x48555c); seg.position.set((x+nx)/2,.02,(z+nz)/2); if(dx&&dz) seg.scale.set(1,1,1); this.group.add(seg); }
    const snow=material(0xf0f6fa); const positions=[[-3.4,-2.5],[-.2,0],[2.5,2.4]];
    positions.forEach(([x,z],i)=>{const drift=cube(1.05,.72,1.15,0xe9f3f8); drift.position.set(x,.35,z); drift.userData.action="plow"; this.group.add(drift); this.drifts.push(drift); this.targets.push(drift); const marker=cube(.36,.22,.36,[0x45a8dd,0x45a8dd,0x45a8dd][i]); marker.position.set(x,.86,z); this.group.add(marker);});
    void snow;
    this.plow=new THREE.Group(); const body=cube(1.35,.48,.8,0xe5a51a); body.position.y=.48; this.plow.add(body); const cab=cube(.54,.42,.65,0x6bb2cf); cab.position.set(-.12,.91,0); this.plow.add(cab); const blade=cube(.2,.52,1.18,0x687981); blade.position.set(.82,.37,0); this.plow.add(blade); this.group.add(this.plow);
    this.truck=new THREE.Group(); const tb=cube(1.4,.48,.8,0xc94a36); tb.position.y=.5; this.truck.add(tb); const tc=cube(.5,.4,.7,0x7fc4dc); tc.position.set(-.24,.92,0); this.truck.add(tc); this.truck.position.set(5,.05,2.4); this.group.add(this.truck);
    const reset=cube(.8,.3,.7,0xd45f4d); reset.position.set(5,.1,-3.3); reset.userData.action="reset"; this.group.add(reset); this.targets.push(reset);
    this.sync();
  }
  private onPointer=(ev:PointerEvent)=>{if(!this.canvas)return;const r=this.canvas.getBoundingClientRect();this.pointer.set((ev.clientX-r.left)/r.width*2-1,-(ev.clientY-r.top)/r.height*2+1);if(!this.camera){const c=new THREE.PerspectiveCamera(42,r.width/Math.max(1,r.height),.1,100);c.position.set(0,9,13);c.lookAt(0,0,0);this.camera=c;}this.ray.setFromCamera(this.pointer,this.camera);const hit=this.ray.intersectObjects(this.targets,true)[0];if(hit)this.act(String(hit.object.userData.action));};
  private act(a:string){if(a==="reset"){this.reset();return;} if(this.state.truckFreed)return; const next=plowNextCheckpoint(this.state); if(next.cleared.length===this.state.cleared.length)return; this.state=next; this.sync(); if(snowPlowWon(this.state)&&!this.winSent){this.winSent=true;this.onComplete?.();}}
  private sync(){const p=this.state.routePosition; const path=[[-5,-2.5],[-2,-2.5],[-2,0],[1,0],[1,2.4],[5,2.4]]; const scaled=p/3*(path.length-1), idx=Math.min(path.length-2,Math.floor(scaled)), t=scaled-idx; this.plow.position.set(path[idx][0]+(path[idx+1][0]-path[idx][0])*t,.06,path[idx][1]+(path[idx+1][1]-path[idx][1])*t); this.plow.rotation.y=idx===1||idx===3?Math.PI/2:0; this.drifts.forEach((d,i)=>{d.visible=!this.state.cleared.includes(i+1);}); this.truck.position.x=this.state.truckFreed?5:5.7; this.truck.rotation.y=this.state.truckFreed?Math.PI:0;}
  handleKey(key:string){const k=key.toLowerCase();if(k==="arrowup"||k==="w"||k==="arrowright"||k==="d"||k===" "||k==="space")this.act("plow");else if(k==="r")this.reset();else if(k==="arrowdown"||k==="s")this.state=driveSnowPlow(this.state,-.2);this.sync();}
  update(_deltaSeconds:number){}
  reset(){this.state=resetSnowPlow();this.winSent=false;this.sync();}
  getProgress(){return{current:this.state.cleared.length,total:3,won:snowPlowWon(this.state)};}
  dispose(){this.canvas?.removeEventListener("pointerdown",this.onPointer);this.group.traverse(o=>{if(o instanceof THREE.Mesh){o.geometry.dispose();const ms=Array.isArray(o.material)?o.material:[o.material];ms.forEach(m=>m.dispose());}});}
}
