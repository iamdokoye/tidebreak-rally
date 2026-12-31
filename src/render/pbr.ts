import { CanvasTexture, DataTexture, LinearFilter, LinearMipmapLinearFilter, RepeatWrapping, RGBAFormat, type Texture } from 'three';

export interface SurfaceLook {
  /** Metres from the lowest point of the texture to the highest, and metres across one tile. */
  deep: number;
  tile: number;
  /** Roughness of what sticks out and is worn, as a share of the material's own. Hollows keep all of it. */
  worn?: number;
}
export interface SurfaceMaps {
  normal: Texture;
  /** Red: how open to the sky. Green: roughness. Blue: metalness. */
  orm: Texture;
}

/** Heights to work from: the real ones where a texture was made from them, otherwise its brightness. From 0 to 1. */
function heightsOf(map: Texture): { size: number; h: Float32Array } {
  const canvas = map.image as HTMLCanvasElement;
  const size = canvas.width;
  const h = new Float32Array(size * size);
  const own = map.userData.height as Float32Array | undefined;
  if (own) h.set(own);
  else {
    const { data } = canvas.getContext('2d')!.getImageData(0, 0, size, size);
    for (let i = 0; i < h.length; i++) h[i] = data[i * 4];
  }
  let low = Infinity;
  let high = -Infinity;
  for (const v of h) {
    low = Math.min(low, v);
    high = Math.max(high, v);
  }
  for (let i = 0; i < h.length; i++) h[i] = (h[i] - low) / (high - low || 1);
  return { size, h };
}

/** Average over a square, wrapping at the edges. */
function blurred(h: Float32Array, size: number, reach: number) {
  const pass = (from: Float32Array, step: number, line: number) => {
    const to = new Float32Array(from.length);
    for (let a = 0; a < size; a++) {
      let sum = 0;
      for (let k = -reach; k <= reach; k++) sum += from[a * line + ((k + size) % size) * step];
      for (let b = 0; b < size; b++) {
        to[a * line + b * step] = sum / (reach * 2 + 1);
        sum += from[a * line + ((b + reach + 1) % size) * step] - from[a * line + ((b - reach + size) % size) * step];
      }
    }
    return to;
  };
  return pass(pass(h, 1, size), size, 1);
}

const made = new WeakMap<Texture, SurfaceMaps>();
/** Normal, occlusion and roughness maps for a colour map, worked out once. */
export function surfaceMaps(map: Texture, { deep, tile, worn = 0.7 }: SurfaceLook): SurfaceMaps {
  const before = made.get(map);
  if (before) return before;
  const { size, h: raw } = heightsOf(map);
  // A touch of blur, so single noisy pixels do not sparkle.
  const soft = blurred(raw, size, 1);
  const wide = blurred(raw, size, Math.round(size / 40));
  const normal = new Uint8Array(size * size * 4);
  const orm = new Uint8Array(size * size * 4);
  const rise = (deep * size) / tile / 2;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const i = y * size + x;
      const dx = (soft[y * size + ((x + 1) % size)] - soft[y * size + ((x + size - 1) % size)]) * rise;
      // Canvas rows run down, and the texture is flipped to match.
      const dy = (soft[((y + size - 1) % size) * size + x] - soft[((y + 1) % size) * size + x]) * rise;
      const n = 127.5 / Math.hypot(dx, dy, 1);
      const out = soft[i] - wide[i];
      const to = ((size - 1 - y) * size + x) * 4;
      normal.set([127.5 - dx * n, 127.5 - dy * n, 127.5 + n, 255], to);
      const open = Math.max(0.35, Math.min(1, 1 + out * 2.2));
      const rubbed = Math.max(0, Math.min(1, 0.35 + out * 3));
      orm.set([open * 255, (1 - (1 - worn) * rubbed) * 255, 255, 255], to);
    }
  }
  const texture = (data: Uint8Array) => {
    const t = new DataTexture(data as Uint8Array<ArrayBuffer>, size, size, RGBAFormat);
    t.wrapS = t.wrapT = RepeatWrapping;
    t.minFilter = LinearMipmapLinearFilter;
    t.magFilter = LinearFilter;
    t.generateMipmaps = true;
    t.anisotropy = (map as CanvasTexture).anisotropy;
    t.needsUpdate = true;
    return t;
  };
  const maps = { normal: texture(normal), orm: texture(orm) };
  made.set(map, maps);
  map.addEventListener('dispose', () => {
    maps.normal.dispose();
    maps.orm.dispose();
    made.delete(map);
  });
  return maps;
}
