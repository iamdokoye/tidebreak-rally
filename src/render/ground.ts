import { BufferAttribute, BufferGeometry, Color, Group, Mesh } from 'three';
import { clamp, lerp, seeded } from '../core/math';
import { BOUNDS, type CoralRun } from '../track/coralRun';
import type { Ribbon } from '../track/ribbon';
import { toy } from './materials';
import { color, palette } from './palette';
import { plankTexture, sandTexture } from './textures';

const smooth = (a: number, b: number, v: number) => {
  const k = clamp((v - a) / (b - a), 0, 1);
  return k * k * (3 - 2 * k);
};

const SAND = color(palette.sand);
const WET = color(palette.wetSand);
const GRASS = color('#b9b765');
const HILL = color('#e5a869');

/** Sand by height and place: wet at the shore, grassy inland, terracotta on the high dunes. */
function landColor(x: number, z: number, h: number, out: Color) {
  const patch = Math.sin(x * 0.045 + Math.sin(z * 0.05) * 1.8) * Math.sin(z * 0.052 + 1) + Math.sin(x * 0.013 - z * 0.017);
  out.copy(SAND).lerp(GRASS, 0.62 * smooth(0.25, 1.1, patch) * smooth(1.6, 3.4, h) * (1 - smooth(11, 17, h)));
  out.lerp(HILL, 0.5 * smooth(9, 22, h)).lerp(WET, 1 - smooth(0.1, 0.9, h));
  return out.multiplyScalar(1 + 0.05 * Math.sin(x * 0.05 + Math.sin(z * 0.04) * 2) * Math.sin(z * 0.06));
}

/** A coral cluster that lights the rock around it. */
export interface CaveLight {
  x: number;
  y: number;
  z: number;
  tint: Color;
}

/** How much sky a main-road sample sees: 1 outdoors, 0 deep in the cave. */
export function openness(ribbon: Ribbon, i: number): number {
  const section = ribbon.section[ribbon.wrap(i)];
  if (section !== 'cave') return section === 'tunnel' ? 0.55 : 1;
  let edge = 0;
  while (edge < 9 && ribbon.section[ribbon.wrap(i + edge)] === 'cave' && ribbon.section[ribbon.wrap(i - edge)] === 'cave') edge++;
  return 1 - smooth(1, 9, edge);
}

const spill = (lights: CaveLight[], x: number, y: number, z: number, out: number[], at: number, open: number) => {
  let r = 0;
  let g = 0;
  let b = 0;
  for (const l of lights) {
    const d2 = (l.x - x) ** 2 + (l.y - y) ** 2 + (l.z - z) ** 2;
    if (d2 > 500) continue;
    const k = (1.5 / (1 + d2 * 0.07)) * (1 - d2 / 500);
    r += l.tint.r * k;
    g += l.tint.g * k;
    b += l.tint.b * k;
  }
  out[at] = r;
  out[at + 1] = g;
  out[at + 2] = b;
  out[at + 3] = open;
};

function finish(position: number[], colors: number[], uv: number[] | null, bakes: number[], index: number[]) {
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(new Float32Array(position), 3));
  g.setAttribute('color', new BufferAttribute(new Float32Array(colors), 3));
  g.setAttribute('bake', new BufferAttribute(new Float32Array(bakes), 4));
  if (uv) g.setAttribute('uv', new BufferAttribute(new Float32Array(uv), 2));
  g.setIndex(index);
  g.computeVertexNormals();
  return g;
}

/** Land in tiles, so what is behind the camera is not drawn. */
export function createLand(track: CoralRun) {
  const group = new Group();
  const material = toy({ map: sandTexture(9, 1), roughness: 1 });
  const { cols, rows, heights } = track;
  const { minX, minZ, cell } = BOUNDS;
  const TILE = 26;
  const c = new Color();
  const h = (cx: number, r: number) => heights[clamp(r, 0, rows - 1) * cols + clamp(cx, 0, cols - 1)];
  for (let r0 = 0; r0 < rows - 1; r0 += TILE) {
    for (let c0 = 0; c0 < cols - 1; c0 += TILE) {
      const w = Math.min(TILE, cols - 1 - c0);
      const d = Math.min(TILE, rows - 1 - r0);
      const position: number[] = [];
      const normal: number[] = [];
      const colors: number[] = [];
      const uv: number[] = [];
      const index: number[] = [];
      let top = -9;
      for (let r = 0; r <= d; r++) {
        for (let k = 0; k <= w; k++) {
          const x = minX + (c0 + k) * cell;
          const z = minZ + (r0 + r) * cell;
          const y = h(c0 + k, r0 + r);
          top = Math.max(top, y);
          position.push(x, y, z);
          const nx = h(c0 + k - 1, r0 + r) - h(c0 + k + 1, r0 + r);
          const nz = h(c0 + k, r0 + r - 1) - h(c0 + k, r0 + r + 1);
          const n = Math.hypot(nx, 2 * cell, nz);
          normal.push(nx / n, (2 * cell) / n, nz / n);
          landColor(x, z, y, c);
          colors.push(c.r, c.g, c.b);
          uv.push(x / 14, z / 14);
          if (r < d && k < w) {
            const i = r * (w + 1) + k;
            index.push(i, i + w + 1, i + 1, i + 1, i + w + 1, i + w + 2);
          }
        }
      }
      if (top < -7.5) continue; // open sea, hidden by the water
      const g = new BufferGeometry();
      g.setAttribute('position', new BufferAttribute(new Float32Array(position), 3));
      g.setAttribute('normal', new BufferAttribute(new Float32Array(normal), 3));
      g.setAttribute('color', new BufferAttribute(new Float32Array(colors), 3));
      g.setAttribute('uv', new BufferAttribute(new Float32Array(uv), 2));
      g.setIndex(index);
      const tile = new Mesh(g, material);
      tile.receiveShadow = true;
      group.add(tile);
    }
  }
  return group;
}

/** Every road surface: packed, wet and deep sand with soft shoulders, and metal decks. */
export function createRoads(track: CoralRun, lights: CaveLight[]) {
  const group = new Group();
  const sand = toy({ map: sandTexture(3, 7), roughness: 0.95 });
  const wet = toy({ map: sandTexture(2, 5), roughness: 0.28 });
  const metal = toy({ map: plankTexture(), roughness: 0.42, metalness: 0.35 });
  const base = { packed: color(palette.packedSand), wet: color('#9a6a48'), deep: color('#f0c07c'), metal: color('#f3ead9'), water: color(palette.wetSand) };
  const c = new Color();
  const land = new Color();

  track.ribbons.forEach((ribbon, which) => {
    const kind = (i: number) => (ribbon.pier[i] ? 'metal' : ribbon.surface[i] === 'wet' ? 'wet' : 'sand');
    const last = ribbon.closed ? ribbon.count : ribbon.count - 1;
    let start = 0;
    while (start < last) {
      if (ribbon.gap[ribbon.wrap(start)]) {
        start++;
        continue;
      }
      const material = kind(ribbon.wrap(start));
      let end = start;
      // Short runs, so the road is culled in pieces too.
      while (end < last && end - start < 60 && !ribbon.gap[ribbon.wrap(end + 1)] && kind(ribbon.wrap(end)) === material) end++;
      if (end > start) {
        const mesh = new Mesh(strip(ribbon, start, end, material === 'metal', which > 0), material === 'metal' ? metal : material === 'wet' ? wet : sand);
        mesh.receiveShadow = true;
        mesh.castShadow = material === 'metal';
        group.add(mesh);
      }
      start = Math.max(end, start + 1);
    }
  });
  return group;

  function strip(ribbon: Ribbon, from: number, to: number, deck: boolean, shortcut: boolean) {
    const position: number[] = [];
    const colors: number[] = [];
    const uv: number[] = [];
    const bakes: number[] = [];
    const index: number[] = [];
    // [share of half width, metres beyond the edge, metres down, brightness]
    const profile = deck
      ? [[-1, 0, 0.5, 0.6], [-1, 0, 0, 0.75], [-0.94, 0, 0, 0.75], [-0.93, 0, 0, 1], [0, 0, 0, 1], [0.93, 0, 0, 1], [0.94, 0, 0, 0.75], [1, 0, 0, 0.75], [1, 0, 0.5, 0.6]]
      : [
          [-1, 3.3, 0.2, 1], [-1, 2.2, 0, 1], [-1, 1.2, 0, 1], [-1, 0.4, 0, 1], [-0.95, 0, 0, 1], [-0.5, 0, 0, 0.97], [-0.32, 0, 0, 0.84], [-0.14, 0, 0, 0.98],
          [0.14, 0, 0, 0.98], [0.32, 0, 0, 0.84], [0.5, 0, 0, 0.97], [0.95, 0, 0, 1], [1, 0.4, 0, 1], [1, 1.2, 0, 1], [1, 2.2, 0, 1], [1, 3.3, 0.2, 1],
        ];
    const n = profile.length;
    for (let i = from; i <= to; i++) {
      const k = ribbon.wrap(i);
      const half = ribbon.half[k];
      const open = shortcut ? 1 : openness(ribbon, k);
      profile.forEach(([share, beyond, down, shade], j) => {
        const v = share * half + Math.sign(share) * beyond;
        const x = ribbon.x[k] - ribbon.dz[k] * v;
        const z = ribbon.z[k] + ribbon.dx[k] * v;
        let y = ribbon.y[k] + ribbon.bank[k] * share * half + (shortcut ? 0.025 : 0);
        const under = track.terrain(x, z);
        if (beyond > 0) y = Math.max(under, lerp(y, under, smooth(0, 3, beyond))) + 0.02;
        position.push(x, y - down, z);
        landColor(x, z, y, land);
        c.copy(base[ribbon.surface[k]]).multiplyScalar(shade);
        if (!deck) c.lerp(land, smooth(0, 1.6, beyond) * (open > 0.5 ? 1 : 0.4) + (shortcut && beyond === 0 ? 0.25 : 0));
        colors.push(c.r, c.g, c.b);
        uv.push(deck ? v / 4 : v / 9, (i * ribbon.step) / (deck ? 4 : 9));
        const at = bakes.length;
        spill(lights, x, y, z, bakes, at, open);
        if (i < to && j < n - 1) {
          const a = (i - from) * n + j;
          index.push(a, a + 1, a + n, a + 1, a + n + 1, a + n);
        }
      });
    }
    return finish(position, colors, uv, bakes, index);
  }
}

export interface ShellShape {
  /** Rock over the road for this ring and this segment of the arch (0..SEGMENTS-1)? */
  solid: (ring: number, segment: number) => boolean;
  height: number;
  /** Rock thickness at the sides and top. */
  thick: number;
  tint: string;
  inner: string;
  lights: CaveLight[];
  sealed: boolean;
}
export const SEGMENTS = 14;

/** Rock wrapped around a stretch of road, with any holes `solid` leaves. */
export function createShell(track: CoralRun, from: number, to: number, shape: ShellShape) {
  const m = track.main;
  const EVERY = 1;
  const rings = Math.floor((to - from) / EVERY);
  const position: number[] = [];
  const colors: number[] = [];
  const bakes: number[] = [];
  const index: number[] = [];
  const outerTint = color(shape.tint);
  const innerTint = color(shape.inner);
  const dark = color(palette.rockDark);
  const c = new Color();
  const noise = (x: number, y: number, z: number) => Math.sin(x * 0.31 + y * 0.4) * 0.5 + Math.sin(z * 0.27 + y * 0.55 + 2) * 0.5 + Math.sin(x * 0.73 - z * 0.61 + 4) * 0.28;
  const N = SEGMENTS + 1;
  for (let r = 0; r <= rings; r++) {
    const i = m.wrap(from + r * EVERY);
    const open = shape.sealed ? openness(m, i) : 0.6;
    for (const outer of [0, 1]) {
      for (let j = 0; j < N; j++) {
        const a = (j / SEGMENTS) * Math.PI;
        const grow = outer * shape.thick;
        const w = m.half[i] + 0.7 + grow * 1.3;
        let v = -Math.cos(a) * w;
        let y = m.y[i] - 1.4 + Math.sin(a) ** 0.62 * (shape.height + 1.4 + grow);
        const x0 = m.x[i] - m.dz[i] * v;
        const z0 = m.z[i] + m.dx[i] * v;
        // Lumps only ever push away from the road.
        const push = (noise(x0 * 1.6, y * 1.5, z0 * 1.6) + 1.2) * (outer ? 1.6 : 0.85);
        v -= Math.cos(a) * push;
        y += Math.sin(a) * push;
        const x = m.x[i] - m.dz[i] * v;
        const z = m.z[i] + m.dx[i] * v;
        if (outer && (j === 0 || j === SEGMENTS)) y = Math.min(y, track.terrain(x, z) - 1);
        position.push(x, y, z);
        const band = 0.5 + 0.5 * Math.sin(y * 1.1 + noise(x, 0, z) * 2); // strata
        c.copy(outer ? outerTint : innerTint).lerp(dark, band * 0.2);
        colors.push(c.r, c.g, c.b);
        const at = bakes.length;
        if (outer) bakes.push(0, 0, 0, 1);
        else spill(shape.lights, x, y, z, bakes, at, open);
      }
    }
  }
  const at = (r: number, outer: number, j: number) => (r * 2 + outer) * N + j;
  const has = (r: number, j: number) => r >= 0 && r < rings && j >= 0 && j < SEGMENTS && shape.solid(r, j);
  const quad = (a: number, b: number, d: number, e: number) => index.push(a, b, d, b, e, d);
  for (let r = 0; r < rings; r++) {
    for (let j = 0; j < SEGMENTS; j++) {
      if (!has(r, j)) continue;
      quad(at(r, 0, j), at(r, 0, j + 1), at(r + 1, 0, j), at(r + 1, 0, j + 1));
      quad(at(r, 1, j + 1), at(r, 1, j), at(r + 1, 1, j + 1), at(r + 1, 1, j));
      if (!has(r - 1, j)) quad(at(r, 1, j), at(r, 1, j + 1), at(r, 0, j), at(r, 0, j + 1));
      if (!has(r + 1, j)) quad(at(r + 1, 0, j), at(r + 1, 0, j + 1), at(r + 1, 1, j), at(r + 1, 1, j + 1));
      if (j > 0 && !has(r, j - 1)) quad(at(r, 0, j), at(r + 1, 0, j), at(r, 1, j), at(r + 1, 1, j));
      if (j < SEGMENTS - 1 && !has(r, j + 1)) quad(at(r, 1, j + 1), at(r + 1, 1, j + 1), at(r, 0, j + 1), at(r + 1, 0, j + 1));
    }
  }
  const mesh = new Mesh(finish(position, colors, null, bakes, index), toy({ roughness: 0.92, side: 2 }, undefined, 0, 1));
  mesh.castShadow = mesh.receiveShadow = true;
  return mesh;
}

/** Glowing coral along both cave walls. */
export function caveLights(track: CoralRun): CaveLight[] {
  const m = track.main;
  const random = seeded(77);
  const tints = [color('#ff6a52'), color('#3fe9e2'), color('#ff8fb0'), color('#ffb35c')];
  const lights: CaveLight[] = [];
  const cave = m.section.flatMap((s, i) => (s === 'cave' ? [i] : []));
  for (let k = 7; k < cave.length - 5; k += 6) {
    const i = cave[k];
    const side = (k / 6) % 2 < 1 ? -1 : 1;
    const v = side * (m.half[i] + 0.5);
    lights.push({ x: m.x[i] - m.dz[i] * v, z: m.z[i] + m.dx[i] * v, y: m.y[i] + 0.3 + random() * 2.2, tint: tints[Math.floor(random() * 4)] });
  }
  return lights;
}
