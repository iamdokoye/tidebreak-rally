import { BufferAttribute, BufferGeometry, Color } from 'three';
import { mergeGeometries, mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';

/** Give a whole geometry one vertex colour, so differently coloured parts can merge into one draw. */
export function paint(geometry: BufferGeometry, hex: string, power = 1): BufferGeometry {
  const c = new Color(hex).multiplyScalar(power);
  const count = geometry.attributes.position.count;
  const colors = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) c.toArray(colors, i * 3);
  geometry.setAttribute('color', new BufferAttribute(colors, 3));
  return geometry;
}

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
  const plain = parts.map((part) => {
    if (baked && !part.attributes.bake) bake(part, 0, 0, 0);
    const g = part.index ? part.toNonIndexed() : part;
    for (const name of Object.keys(g.attributes)) {
      if (!['position', 'normal', 'color', 'bake'].includes(name)) g.deleteAttribute(name);
    }
    return g;
  });
  const merged = mergeGeometries(plain);
  if (!merged) throw new Error('Geometry parts do not share the same attributes');
  return merged;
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
