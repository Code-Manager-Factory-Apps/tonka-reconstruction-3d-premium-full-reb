import * as THREE from 'three';

export type SurfaceKind = 'gravel' | 'dirt' | 'snow' | 'asphalt' | 'metal' | 'rubber' | 'paint';

const COLORS: Record<SurfaceKind, string> = {
  gravel: '#9b8870', dirt: '#80603f', snow: '#e5f1f5', asphalt: '#505963',
  metal: '#aab4bc', rubber: '#292e34', paint: '#f5b900',
};

/** Local-only material catalog. Textures are built from canvases or caller-supplied bundled pixels;
 * this module deliberately has no URL loader, fetch, or other network-capable path. */
export class MaterialsAndTextures {
  private readonly cache = new Map<string, THREE.Texture>();
  private readonly materials = new Map<string, THREE.MeshStandardMaterial>();

  material(kind: SurfaceKind, color?: THREE.ColorRepresentation): THREE.MeshStandardMaterial {
    const tint = color ?? COLORS[kind];
    const key = `${kind}:${String(tint)}`;
    let result = this.materials.get(key);
    if (!result) {
      result = new THREE.MeshStandardMaterial({ color: tint, roughness: kind === 'metal' ? 0.42 : 0.88, metalness: kind === 'metal' ? 0.42 : 0 });
      this.materials.set(key, result);
    }
    return result;
  }

  /** Create a seamless procedural fallback texture, safe without document/WebGL. */
  texture(kind: SurfaceKind, size = 128): THREE.Texture {
    const key = `${kind}:${size}`;
    const hit = this.cache.get(key);
    if (hit) return hit;
    const canvas = makeCanvas(size, size);
    const ctx = canvas?.getContext('2d');
    if (ctx) {
      ctx.fillStyle = COLORS[kind]; ctx.fillRect(0, 0, size, size);
      if (kind === 'gravel' || kind === 'dirt' || kind === 'snow' || kind === 'asphalt') {
        let seed = 0x71a31;
        const rand = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 0x100000000; };
        for (let i = 0; i < size * 2; i++) {
          const x = rand() * size, y = rand() * size;
          ctx.globalAlpha = 0.12 + rand() * 0.22;
          ctx.fillStyle = rand() > 0.5 ? '#ffffff' : '#18212b';
          const r = kind === 'gravel' ? 1 + rand() * 3 : 1 + rand();
          ctx.beginPath(); ctx.ellipse(x, y, r, r * (0.55 + rand() * 0.5), 0, 0, Math.PI * 2); ctx.fill();
        }
        ctx.globalAlpha = 1;
      }
    }
    const tex = canvas ? new THREE.CanvasTexture(canvas) : solidDataTexture(COLORS[kind]);
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.needsUpdate = true;
    this.cache.set(key, tex);
    return tex;
  }

  /** Wrap locally bundled pixel data (e.g. imported Vite asset decoded by the host) without URL I/O. */
  fromBundledSource(source: CanvasImageSource, repeat = 1): THREE.Texture {
    const canvas = makeCanvas(sourceWidth(source), sourceHeight(source));
    const ctx = canvas?.getContext('2d');
    if (ctx) ctx.drawImage(source, 0, 0);
    const texture = canvas ? new THREE.CanvasTexture(canvas) : solidDataTexture('#87909a');
    texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
    texture.repeat.set(repeat, repeat);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.needsUpdate = true;
    return texture;
  }

  dispose(): void { this.cache.forEach(t => t.dispose()); this.cache.clear(); this.materials.forEach(m => m.dispose()); this.materials.clear(); }
}

function makeCanvas(width: number, height: number): HTMLCanvasElement | OffscreenCanvas | null {
  if (typeof OffscreenCanvas !== 'undefined') return new OffscreenCanvas(width, height);
  if (typeof document !== 'undefined') { const c = document.createElement('canvas'); c.width = width; c.height = height; return c; }
  return null;
}
function sourceWidth(s: CanvasImageSource): number { return ('width' in s ? Number(s.width) : 128) || 128; }
function sourceHeight(s: CanvasImageSource): number { return ('height' in s ? Number(s.height) : 128) || 128; }
function solidDataTexture(color: string): THREE.DataTexture {
  const c = new THREE.Color(color);
  const bytes = new Uint8Array([c.r * 255, c.g * 255, c.b * 255, 255]);
  const texture = new THREE.DataTexture(bytes, 1, 1, THREE.RGBAFormat);
  texture.colorSpace = THREE.SRGBColorSpace; texture.needsUpdate = true;
  return texture;
}
