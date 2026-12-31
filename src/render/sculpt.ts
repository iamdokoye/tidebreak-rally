import { BufferAttribute, BufferGeometry, CatmullRomCurve3, PlaneGeometry, Vector3 } from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { paint } from './geometry';

/** Curved bodywork: hulls lofted through cross-sections, bent panels, and markings that follow the surface. The nose is at negative z. */

/** Off while building the far-away version of a model, which keeps the shapes and drops the roundness. */
export const detail = { fine: true };

/** One cross-section: z, bottom, top and half width; then how much narrower the top is (negative for wider), and squareness, 2 for an oval and 6 for a box. */
export type Section = [z: number, low: number, high: number, half: number, taper?: number];

export class Hull {
  constructor(readonly sections: Section[], readonly power = 3, readonly x = 0) {}

  /** The section at any z, eased so that it never overshoots its neighbours. */
  at(z: number) {
    const s = this.sections;
    const last = s.length - 1;
    let i = 0;
    while (i < last - 1 && z > s[i + 1][0]) i++;
    const read = (k: number, f: number) => s[k][f] ?? 0;
    const span = s[i + 1][0] - s[i][0];
    const t = Math.min(1, Math.max(0, (z - s[i][0]) / span));
    const slope = (k: number, f: number) => {
      if (k === 0 || k === last) return k === 0 ? (read(1, f) - read(0, f)) / (s[1][0] - s[0][0]) : (read(last, f) - read(last - 1, f)) / (s[last][0] - s[last - 1][0]);
      const a = (read(k, f) - read(k - 1, f)) / (s[k][0] - s[k - 1][0]);
      const b = (read(k + 1, f) - read(k, f)) / (s[k + 1][0] - s[k][0]);
      return a * b <= 0 ? 0 : (2 * a * b) / (a + b);
    };
    const [low, high, half, taper] = [1, 2, 3, 4].map((f) => {
      const [t2, t3] = [t * t, t * t * t];
      return (2 * t3 - 3 * t2 + 1) * read(i, f) + (t3 - 2 * t2 + t) * span * slope(i, f) + (3 * t2 - 2 * t3) * read(i + 1, f) + (t3 - t2) * span * slope(i + 1, f);
    });
    return { mid: (low + high) / 2, tall: (high - low) / 2, half, taper };
  }

  /** Height of the top surface. */
  top(x: number, z: number) {
    const { mid, tall, half, taper } = this.at(z);
    let up = 1;
    for (let i = 0; i < 4; i++) {
      const across = Math.min(1, Math.abs(x - this.x) / (1 - (taper * (up + 1)) / 2) / half);
      up = (1 - across ** this.power) ** (1 / this.power);
    }
    return mid + tall * up;
  }

  /** How far the side reaches at this height. */
  side(y: number, z: number, s: number) {
    const { mid, tall, half, taper } = this.at(z);
    const up = Math.max(-1, Math.min(1, (y - mid) / tall));
    return this.x + s * half * (1 - Math.abs(up) ** this.power) ** (1 / this.power) * (1 - (taper * (up + 1)) / 2);
  }
}

const bend = (v: number, power: number) => Math.sign(v) * Math.abs(v) ** (2 / power);

/** Skin over a row of rings, closed at both ends. */
function skin(rings: [number, number, number][][]) {
  const n = rings[0].length;
  const points = rings.flat(2);
  const index: number[] = [];
  for (let i = 0; i < rings.length - 1; i++) {
    for (let j = 0; j < n; j++) {
      const [a, b] = [i * n + j, i * n + ((j + 1) % n)];
      index.push(a, b, a + n, b, b + n, a + n);
    }
  }
  for (const end of [0, rings.length - 1]) {
    const ring = rings[end];
    const first = points.length / 3;
    points.push(...ring.flat(), ...[0, 1, 2].map((k) => ring.reduce((sum, p) => sum + p[k], 0) / n));
    for (let j = 0; j < n; j++) {
      const [a, b] = [first + j, first + ((j + 1) % n)];
      index.push(first + n, ...(end ? [a, b] : [b, a]));
    }
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(new Float32Array(points), 3));
  g.setIndex(index);
  g.computeVertexNormals();
  return g;
}

/** Steps along a shape that soften its ends: how far along, and how much is shaved off. */
const softEnds = (from: number, to: number, soft: number, steps: number) => {
  const curve = detail.fine && soft > 0 ? [0, 0.35, 0.7, 1] : [];
  const stops = curve.map((k) => [from + soft * (1 - Math.cos((k * Math.PI) / 2)), soft * (1 - Math.sin((k * Math.PI) / 2))]);
  const inner = Array.from({ length: steps + 1 }, (_, i) => [from + (curve.length ? soft : 0) + ((to - from - (curve.length ? soft * 2 : 0)) * i) / steps, 0]);
  const ends = stops.map(([at, cut]) => [from + to - at, cut]).reverse();
  return [...stops.slice(0, 3), ...inner, ...ends.slice(1)];
};

/** A solid body through all of a hull's sections. `soft` rounds the front and back edges. */
export function loft(hull: Hull, hex: string, soft = 0.05, from = hull.sections[0][0], to = hull.sections[hull.sections.length - 1][0]) {
  const around = detail.fine ? 28 : 10;
  const steps = detail.fine ? Math.max(3, Math.min(20, Math.round((to - from) / 0.14))) : Math.max(1, Math.min(5, hull.sections.length - 1));
  const rings = softEnds(from, to, Math.min(soft, (to - from) / 3), steps).map(([z, cut]) => {
    const { mid, tall, half, taper } = hull.at(z);
    return Array.from({ length: around }, (_, j): [number, number, number] => {
      const turn = ((j + 0.5) / around) * Math.PI * 2;
      const up = bend(Math.sin(turn), hull.power);
      return [hull.x + bend(Math.cos(turn), hull.power) * Math.max(0.004, half - cut) * (1 - (taper * (up + 1)) / 2), mid + up * Math.max(0.004, tall - cut), z];
    });
  });
  return paint(skin(rings), hex);
}

/** A bent panel of this thickness along a side view of [z, y] points running front to back: fenders, roofs, blades. `width` may change from front to back. */
export function band(points: [number, number][], width: number | number[], thick: number, x: number, hex: string, power = 4) {
  const curve = new CatmullRomCurve3(points.map(([z, y]) => new Vector3(0, y, z)), false, 'centripetal');
  const widths = typeof width === 'number' ? [width, width] : width;
  const steps = detail.fine ? points.length * 4 : points.length;
  const around = detail.fine ? 16 : 6;
  const length = curve.getLength();
  const [p, along] = [new Vector3(), new Vector3()];
  const rings = softEnds(0, length, Math.min(thick * 0.6, 0.06), steps).map(([at, cut]) => {
    const t = Math.min(1, Math.max(0, at / length));
    curve.getPointAt(t, p);
    curve.getTangentAt(t, along);
    const k = t * (widths.length - 1);
    const i = Math.min(widths.length - 2, Math.floor(k));
    const half = (widths[i] + (widths[i + 1] - widths[i]) * (k - i)) / 2;
    return Array.from({ length: around }, (_, j): [number, number, number] => {
      const turn = ((j + 0.5) / around) * Math.PI * 2;
      const up = bend(Math.sin(turn), power) * Math.max(0.003, thick / 2 - cut);
      return [x + bend(Math.cos(turn), power) * Math.max(0.003, half - cut), p.y + along.z * up, p.z - along.y * up];
    });
  });
  return paint(skin(rings), hex);
}

/** Lays a flat drawing on a hull so that it follows the curve. On the sides it reads from outside; on top it reads from behind. */
export function stick(hull: Hull, face: 'top' | 'left' | 'right', flat: BufferGeometry, at: number, up: number, hex: string, lift = 0.008) {
  const p = flat.attributes.position;
  const s = face === 'right' ? 1 : -1;
  for (let i = 0; i < p.count; i++) {
    const [u, v] = [p.getX(i), p.getY(i)];
    if (face === 'top') p.setXYZ(i, up + u, hull.top(up + u, at - v) + lift, at - v);
    else p.setXYZ(i, hull.side(up + v, at - s * u, s) + s * lift, up + v, at - s * u);
  }
  flat.computeVertexNormals();
  return paint(flat, hex);
}

/** A flat oblong with enough points to bend, leaning by `lean`. */
export function strip(w: number, h: number, lean = 0) {
  const g = detail.fine ? new PlaneGeometry(w, h, Math.ceil(w / 0.12), Math.ceil(h / 0.06)) : new PlaneGeometry(w, h, w > 0.6 ? 3 : 1, h > 0.6 ? 3 : 1);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) p.setX(i, p.getX(i) + p.getY(i) * lean);
  return g;
}

/** Which of the seven strokes each digit uses: top, upper right, lower right, bottom, lower left, upper left, middle. */
const STROKES = ['abcdef', 'bc', 'abged', 'abgcd', 'fgbc', 'afgcd', 'afgedc', 'abc', 'abcdefg', 'abfgcd'];
/** Blocky racing numerals, leaning forward. */
export function numerals(text: string, size: number) {
  const [w, t] = [size * 0.56, size * 0.2];
  const strokes: Record<string, [number, number, number, number]> = {
    a: [0, (size - t) / 2, w, t], d: [0, (t - size) / 2, w, t], g: [0, 0, w, t],
    b: [(w - t) / 2, size / 4, t, size / 2], c: [(w - t) / 2, -size / 4, t, size / 2], e: [(t - w) / 2, -size / 4, t, size / 2], f: [(t - w) / 2, size / 4, t, size / 2],
  };
  const parts = [...text].flatMap((digit, i) => [...STROKES[Number(digit)]].map((key) => {
    const [x, y, sw, sh] = strokes[key];
    const g = new PlaneGeometry(sw, sh, 2, 2).translate(x + (i - (text.length - 1) / 2) * w * 1.3, y, 0);
    const p = g.attributes.position;
    for (let k = 0; k < p.count; k++) p.setX(k, p.getX(k) + p.getY(k) * 0.16);
    return g;
  }));
  return mergeGeometries(parts)!;
}

/** The same parts on the other side of the car. */
export function mirrored(parts: BufferGeometry[]) {
  return parts.flatMap((g) => {
    const other = g.clone();
    for (const name of ['position', 'normal']) {
      const a = other.attributes[name];
      for (let i = 0; i < a.count; i++) a.setX(i, -a.getX(i));
    }
    if (!other.index) other.setIndex(Array.from({ length: other.attributes.position.count }, (_, i) => i));
    const index = other.index!;
    for (let i = 0; i < index.count; i += 3) {
      const swap = index.getX(i);
      index.setX(i, index.getX(i + 1));
      index.setX(i + 1, swap);
    }
    return [g, other];
  });
}
