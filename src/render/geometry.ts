import { BufferAttribute, BufferGeometry, Color } from 'three';
import { mergeGeometries, mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { clamp, lerp } from '../core/math';
import { palette, SHADES } from './palette';

/** Bare metal and rubber: how rough and how metallic. Anything else keeps its material's own finish. */
const FINISH: Record<string, [number, number]> = { [palette.metal]: [0.34, 0.85], [palette.steel]: [0.42, 0.8], [palette.carbon]: [0.38, 0.35], [palette.rubber]: [0.92, 0], [palette.dark]: [0.62, 0.1] };

/** Give a whole geometry one vertex colour, so differently coloured parts can merge into one draw. */
export function paint(geometry: BufferGeometry, hex: string, power = 1): BufferGeometry {
  const shade = SHADES[hex];
  const c = shade ? new Color(shade, shade, shade) : new Color(hex).multiplyScalar(power);
  const count = geometry.attributes.position.count;
  const colors = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) c.toArray(colors, i * 3);
  geometry.setAttribute('color', new BufferAttribute(colors, 3));
  if (FINISH[hex]) finish(geometry, FINISH[hex]);
  // A negative roughness marks paint; see `toy`.
  if (shade) finish(geometry, [-1, 0]);
  return geometry;
}

const finish = (geometry: BufferGeometry, [rough, metal]: [number, number]) => {
  const values = new Float32Array(geometry.attributes.position.count * 2);
  for (let i = 0; i < values.length; i += 2) values.set([rough, metal], i);
  geometry.setAttribute('finish', new BufferAttribute(values, 2));
};

/**
 * Light worked out ahead of time. `r g b` is added glow from nearby lights and
 * `open` is how much sky the surface sees, 1 outdoors to 0 deep in a cave.
 */
export function bake(geometry: BufferGeometry, r: number, g: number, b: number, open = 1): BufferGeometry {
  const count = geometry.attributes.position.count;
  const values = new Float32Array(count * 4);
  for (let i = 0; i < count; i++) values.set([r, g, b, open], i * 4);
  geometry.setAttribute('bake', new BufferAttribute(values, 4));
  return geometry;
}

export function merge(parts: BufferGeometry[]): BufferGeometry {
  const baked = parts.some((part) => part.attributes.bake);
  const finished = parts.some((part) => part.attributes.finish);
  const names = ['position', 'normal', 'color', 'bake', 'finish'];
  const plain = parts.map((part) => {
    if (baked && !part.attributes.bake) bake(part, 0, 0, 0);
    if (finished && !part.attributes.finish) finish(part, [0, 0]);
    const g = new BufferGeometry();
    for (const name of names) if (part.attributes[name]) g.setAttribute(name, part.attributes[name]);
    // Most parts already know which corners they share. Only the rest are searched, which takes a while.
    return part.index ? g.setIndex(part.index) : shareCorners(g);
  });
  const merged = mergeGeometries(plain);
  if (!merged) throw new Error('Geometry parts do not share the same attributes');
  return merged;
}

/**
 * Store corners that are the same in every way once, however many triangles meet there. The picture stays exactly the
 * same, but the graphics chip has far fewer to work out, and it does so in every pass: view, shadows, reflection and glow.
 */
function shareCorners(geometry: BufferGeometry): BufferGeometry {
  const attributes = Object.entries(geometry.attributes) as [string, BufferAttribute][];
  const { count } = geometry.attributes.position;
  const width = attributes.reduce((sum, [, a]) => sum + a.itemSize, 0);
  // Every corner as one row of numbers, compared bit for bit.
  const rows = new Float32Array(count * width);
  let offset = 0;
  for (const [, { array, itemSize }] of attributes) {
    for (let i = 0; i < count; i++) for (let k = 0; k < itemSize; k++) rows[i * width + offset + k] = array[i * itemSize + k];
    offset += itemSize;
  }
  const bits = new Uint32Array(rows.buffer);
  let size = 16;
  while (size < count * 2) size *= 2;
  const table = new Int32Array(size).fill(-1);
  const index = new Uint32Array(count);
  const kept = new Uint32Array(count);
  let unique = 0;
  for (let i = 0; i < count; i++) {
    const row = i * width;
    let hash = 2166136261;
    for (let k = 0; k < width; k++) hash = Math.imul(hash ^ bits[row + k], 16777619) ^ (hash >>> 15);
    let slot = (hash ^ (hash >>> 13)) & (size - 1);
    for (; ; slot = (slot + 1) & (size - 1)) {
      const at = table[slot];
      if (at < 0) {
        table[slot] = unique;
        kept[unique] = i;
        index[i] = unique++;
        break;
      }
      const other = kept[at] * width;
      let k = 0;
      while (k < width && bits[other + k] === bits[row + k]) k++;
      if (k < width) continue;
      index[i] = at;
      break;
    }
  }
  const shared = new BufferGeometry();
  for (const [name, { array, itemSize }] of attributes) {
    const values = new Float32Array(unique * itemSize);
    for (let i = 0; i < unique; i++) for (let k = 0; k < itemSize; k++) values[i * itemSize + k] = array[kept[i] * itemSize + k];
    shared.setAttribute(name, new BufferAttribute(values, itemSize));
  }
  shared.setIndex(new BufferAttribute(unique < 65536 ? new Uint16Array(index) : index, 1));
  return shared;
}

/** Like `merge`, but keeps shared corners shared, which draws several times faster for smooth shapes. */
export function join(parts: BufferGeometry[]): BufferGeometry {
  const finished = parts.some((part) => part.attributes.finish);
  const names = ['position', 'normal', 'color', ...(finished ? ['finish'] : [])];
  for (const part of parts) {
    if (finished && !part.attributes.finish) finish(part, [0, 0]);
    if (!part.index) part.setIndex(Array.from({ length: part.attributes.position.count }, (_, i) => i));
    for (const name of Object.keys(part.attributes)) if (!names.includes(name)) part.deleteAttribute(name);
  }
  const joined = mergeGeometries(parts);
  if (!joined) throw new Error('Geometry parts do not share the same attributes');
  return joined;
}

/** Smooth lumps for rocks, from a few sine waves of the position. */
export function lump(source: BufferGeometry, amount: number, frequency: number): BufferGeometry {
  // Join shared corners first, or the result comes out faceted.
  source.deleteAttribute('uv');
  source.deleteAttribute('normal');
  const geometry = mergeVertices(source, 1e-3);
  geometry.computeVertexNormals();
  const n = geometry.attributes.normal;
  const p = geometry.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i) * frequency;
    const y = p.getY(i) * frequency;
    const z = p.getZ(i) * frequency;
    const k = amount * (Math.sin(x * 1.7 + y) + Math.sin(y * 2.1 + z * 1.3 + 2) + Math.sin(z * 1.9 + x * 0.7 + 4)) * 0.33;
    p.setXYZ(i, p.getX(i) + n.getX(i) * k, p.getY(i) + n.getY(i) * k, p.getZ(i) + n.getZ(i) * k);
  }
  geometry.computeVertexNormals();
  return geometry;
}

/** Darker towards the bottom, where things meet the ground and little light gets in. */
export const grounded = (g: BufferGeometry, from: number, to: number, dark = 0.55) => {
  const { position: p, color: c } = g.attributes;
  for (let i = 0; i < p.count; i++) {
    const k = lerp(dark, 1, clamp((p.getY(i) - from) / (to - from), 0, 1));
    c.setXYZ(i, c.getX(i) * k, c.getY(i) * k, c.getZ(i) * k);
  }
  return g;
};
