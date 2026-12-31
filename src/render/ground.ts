import { BufferAttribute, BufferGeometry, Color, Group, Mesh, MeshBasicMaterial } from 'three';
import { clamp, lerp, seeded } from '../core/math';
import type { Track } from '../track/track';
import type { Ribbon } from '../track/ribbon';
import { glows, relief, toy } from './materials';
import { rained } from './mirror';
import { color, palette } from './palette';
import { asphaltTexture, cobbleTexture, pavingTexture, plankTexture, rutTexture, sandTexture } from './textures';
import type { Theme } from './themes';

const smooth = (a: number, b: number, v: number) => {
  const k = clamp((v - a) / (b - a), 0, 1);
  return k * k * (3 - 2 * k);
};

/** A small lamp or coral cluster that lights what is around it. */
export interface CaveLight {
  x: number;
  y: number;
  z: number;
  tint: Color;
}

/** How much sky a main-road sample sees: 1 outdoors, 0 deep in the cave. */
export function openness(ribbon: Ribbon, i: number): number {
  const roof = ribbon.roof[ribbon.wrap(i)];
  if (roof !== 2) return roof === 1 ? 0.55 : 1;
  let edge = 0;
  while (edge < 9 && ribbon.roof[ribbon.wrap(i + edge)] === 2 && ribbon.roof[ribbon.wrap(i - edge)] === 2) edge++;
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
export function createLand(track: Track, theme: Theme) {
  const group = new Group();
  const map = theme.paved ? pavingTexture() : sandTexture(9, 1);
  const material = relief(toy({ map, roughness: theme.paved ? 0.85 : 1 }), map, theme.paved ? { deep: 0.03, tile: 6, worn: 0.75 } : { deep: 0.1, tile: 14, worn: 0.9 });
  const tile = theme.paved ? 6 : 14;
  const { cols, rows, heights } = track;
  const { minX, minZ, cell } = track.bounds;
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
          theme.land(x, z, y, c);
          colors.push(c.r, c.g, c.b);
          uv.push(x / tile, z / tile);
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
      const piece = new Mesh(g, material);
      piece.receiveShadow = true;
      group.add(piece);
    }
  }
  return group;
}

/** How far the driving line leans to the inside of a bend, as a share of half the road. Right is positive. */
function wornLine(r: Ribbon, i: number) {
  const REACH = 9;
  if (!r.closed && (i < REACH || i >= r.count - REACH)) return 0;
  const a = r.wrap(i - REACH);
  const b = r.wrap(i + REACH);
  return clamp((r.dx[a] * r.dz[b] - r.dz[a] * r.dx[b]) * 0.42, -0.34, 0.34);
}

const TAR = { deep: 0.025, tile: 9, worn: 0.7 };

/** Every road surface: sand with soft shoulders, tarmac with pavements, and decks on legs. */
export function createRoads(track: Track, lights: CaveLight[], theme: Theme) {
  const group = new Group();
  const ruts = rutTexture();
  const stones = cobbleTexture();
  const damp = sandTexture(2, 5);
  const planks = plankTexture();
  const tar = asphaltTexture();
  const materials = {
    sand: relief(toy({ map: ruts, roughness: 0.95 }), ruts, { deep: 0.16, tile: 9, worn: 0.85 }),
    cobble: relief(toy({ map: stones, roughness: 0.78 }), stones, { deep: 0.07, tile: 5, worn: 0.5 }),
    wet: theme.paved ? rained(relief(toy({ map: tar, roughness: 0.3 }), tar, TAR), 0.55) : relief(toy({ map: damp, roughness: 0.28 }), damp, { deep: 0.05, tile: 9, worn: 0.6 }),
    metal: relief(toy({ map: planks, roughness: 0.42, metalness: 0.35 }), planks, { deep: 0.03, tile: 4, worn: 0.6 }),
    asphalt: rained(relief(toy({ map: tar, roughness: 0.72 }), tar, TAR), 0.12),
    ice: relief(toy({ map: damp, roughness: 0.11, metalness: 0.18 }), damp, { deep: 0.025, tile: 8, worn: 0.25 }),
  };
  const base = Object.fromEntries(Object.entries(theme.road).map(([k, hex]) => [k, color(hex)])) as Record<keyof Theme['road'], Color>;
  const c = new Color();
  const land = new Color();

  track.ribbons.forEach((ribbon, which) => {
    const kind = (i: number) => (ribbon.cobbled[i] ? 'cobble' : ribbon.surface[i] === 'metal' || ribbon.surface[i] === 'wet' || ribbon.surface[i] === 'asphalt' || ribbon.surface[i] === 'ice' ? ribbon.surface[i] : 'sand') as keyof typeof materials;
    const last = ribbon.closed ? ribbon.count : ribbon.count - 1;
    let start = 0;
    while (start < last) {
      if (ribbon.gap[ribbon.wrap(start)]) {
        start++;
        continue;
      }
      const material = kind(ribbon.wrap(start));
      const deck = ribbon.pier[ribbon.wrap(start)] === 1;
      let end = start;
      // Short runs, so the road is culled in pieces too.
      while (end < last && end - start < 60 && !ribbon.gap[ribbon.wrap(end + 1)] && kind(ribbon.wrap(end)) === material && !!ribbon.pier[ribbon.wrap(end)] === deck) end++;
      if (end > start) {
        const mesh = new Mesh(strip(ribbon, start, end, deck, which > 0), materials[material]);
        mesh.receiveShadow = true;
        mesh.castShadow = deck;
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
    const thick = theme.paved && !shortcut ? 1.3 : 0.5;
    // [share of half width, metres beyond the edge, metres down, brightness]
    const profile = deck
      ? [[-1, 0, thick, 0.6], [-1, 0, 0, 0.75], [-0.94, 0, 0, 0.75], [-0.93, 0, 0, 1], [0, 0, 0, 1], [0.93, 0, 0, 1], [0.94, 0, 0, 0.75], [1, 0, 0, 0.75], [1, 0, thick, 0.6], [-1, 0, thick, 0.35]]
      : [
          [-1, 3.3, 0.2, 1], [-1, 2.2, 0, 1], [-1, 1.2, 0, 1], [-1, 0.4, 0, 1], [-0.95, 0, 0, 1.06], [-0.52, 0, 0, 0.95], [-0.32, 0, 0, 0.68], [-0.13, 0, 0, 0.84],
          [0.13, 0, 0, 0.84], [0.32, 0, 0, 0.68], [0.52, 0, 0, 0.95], [0.95, 0, 0, 1.06], [1, 0.4, 0, 1], [1, 1.2, 0, 1], [1, 2.2, 0, 1], [1, 3.3, 0.2, 1],
        ];
    const n = profile.length;
    for (let i = from; i <= to; i++) {
      const k = ribbon.wrap(i);
      const half = ribbon.half[k];
      const open = shortcut ? 1 : openness(ribbon, k);
      const line = deck ? 0 : wornLine(ribbon, i);
      profile.forEach(([share, beyond, down, shade], j) => {
        // Packed dark where everyone drives, which is nearer the inside of a bend.
        const v = (share + line * Math.max(0, 1 - Math.abs(share) / 0.95)) * half + Math.sign(share) * beyond;
        const x = ribbon.x[k] - ribbon.dz[k] * v;
        const z = ribbon.z[k] + ribbon.dx[k] * v;
        let y = ribbon.y[k] + ribbon.bank[k] * clamp(v, -half, half) + (shortcut ? 0.025 : 0);
        const under = track.terrain(x, z);
        if (beyond > 0) y = Math.max(under, lerp(y, under, smooth(0, 3, beyond))) + 0.02;
        position.push(x, y - down, z);
        theme.land(x, z, y, land);
        c.copy(ribbon.cobbled[k] ? base.cobble : base[ribbon.surface[k]]).multiplyScalar(shade);
        if (!deck) c.lerp(land, smooth(0, theme.paved ? 0.5 : 1.6, beyond) * (open > 0.5 ? 1 : 0.4) + (shortcut && beyond === 0 ? 0.25 : 0));
        colors.push(c.r, c.g, c.b);
        const tile = deck ? 4 : ribbon.cobbled[k] ? 5 : 9;
        uv.push(v / tile, (i * ribbon.step) / tile);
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
  /** Lumpy like rock, or as smooth as poured concrete. */
  smooth?: boolean;
}
export const SEGMENTS = 14;

/** Rock wrapped around a stretch of road, with any holes `solid` leaves. */
export function createShell(track: Track, from: number, to: number, shape: ShellShape) {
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
        const push = shape.smooth ? 0 : (noise(x0 * 1.6, y * 1.5, z0 * 1.6) + 1.2) * (outer ? 1.6 : 0.85);
        v -= Math.cos(a) * push;
        y += Math.sin(a) * push;
        const x = m.x[i] - m.dz[i] * v;
        const z = m.z[i] + m.dx[i] * v;
        if (outer && (j === 0 || j === SEGMENTS)) y = Math.min(y, track.terrain(x, z) - 1);
        position.push(x, y, z);
        const band = 0.5 + 0.5 * Math.sin(y * 1.1 + noise(x, 0, z) * 2); // strata
        c.copy(outer ? outerTint : innerTint).lerp(dark, shape.smooth ? 0 : band * 0.2);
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
  const mesh = new Mesh(finish(position, colors, null, bakes, index), toy({ roughness: 0.92, side: 2 }, undefined, 0, shape.smooth ? 0 : 1));
  mesh.castShadow = mesh.receiveShadow = true;
  return mesh;
}

/** Glowing coral, or whatever else, along both walls of a cave. */
export function caveLights(track: Track, section = 'cave', glow = ['#ff6a52', '#3fe9e2', '#ff8fb0', '#ffb35c']): CaveLight[] {
  const m = track.main;
  const random = seeded(77);
  const tints = glow.map(color);
  const lights: CaveLight[] = [];
  const cave = m.section.flatMap((s, i) => (s === section ? [i] : []));
  for (let k = 7; k < cave.length - 5; k += 6) {
    const i = cave[k];
    const side = (k / 6) % 2 < 1 ? -1 : 1;
    const v = side * (m.half[i] + 0.5);
    lights.push({ x: m.x[i] - m.dz[i] * v, z: m.z[i] + m.dx[i] * v, y: m.y[i] + 0.3 + random() * 2.2, tint: tints[Math.floor(random() * tints.length)] });
  }
  return lights;
}

/** Painted lines: solid at both edges, dashed down the middle. */
export function createMarkings(ribbon: Ribbon) {
  const position: number[] = [];
  const index: number[] = [];
  const line = (i: number, v: number, width: number) => {
    const at = position.length / 3;
    for (const k of [ribbon.wrap(i), ribbon.wrap(i + 1)]) {
      for (const side of [-1, 1]) {
        const across = (v === 0 ? 0 : Math.sign(v) * (ribbon.half[k] + v * Math.sign(v))) + (side * width) / 2;
        position.push(ribbon.x[k] - ribbon.dz[k] * across, ribbon.y[k] + ribbon.bank[k] * across + 0.025, ribbon.z[k] + ribbon.dx[k] * across);
      }
    }
    index.push(at, at + 1, at + 2, at + 1, at + 3, at + 2);
  };
  for (let i = 0; i < ribbon.count; i++) {
    if (ribbon.gap[i] || ribbon.gap[ribbon.wrap(i + 1)] || ribbon.surface[i] === 'metal' || ribbon.cobbled[i]) continue;
    line(i, 0.55, 0.16);
    line(i, -0.55, 0.16);
    if (i % 6 < 2) line(i, 0, 0.2);
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(new Float32Array(position), 3));
  g.setIndex(index);
  g.computeVertexNormals();
  const paint = toy({ vertexColors: false, color: '#e9e2d4', roughness: 0.6, transparent: true, opacity: 0.8, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
  const mesh = new Mesh(g, paint);
  mesh.receiveShadow = true;
  return mesh;
}

/** Low walls along the open stretches that have solid sides, topped by a powered light line. */
export function createBarriers(ribbon: Ribbon) {
  const group = new Group();
  const concrete = toy({ roughness: 0.8 });
  const glow = new MeshBasicMaterial({ vertexColors: true });
  // [metres outward, metres up, brightness]
  const shape = [[-0.05, -0.05, 0.7], [0.06, 0.28, 0.9], [0.2, 0.5, 1], [0.22, 0.92, 1], [0.5, 0.92, 1], [0.52, 0.5, 0.95], [0.75, -0.6, 0.7]];
  const pale = color('#d8cfc2');
  const tints = [color(palette.cyan).multiplyScalar(1.35), color(palette.coral).multiplyScalar(1.35)];
  const open = (i: number) => ribbon.walls[i] && !ribbon.roof[i] && !ribbon.gap[i];
  for (const side of [-1, 1]) {
    for (let start = 0; start < ribbon.count; ) {
      if (!open(start)) {
        start++;
        continue;
      }
      let end = start;
      while (end < ribbon.count && end - start < 50 && open(ribbon.wrap(end + 1))) end++;
      const wall = { position: [] as number[], colors: [] as number[], bakes: [] as number[], index: [] as number[] };
      const light = { position: [] as number[], colors: [] as number[], index: [] as number[] };
      for (let i = start; i <= end; i++) {
        const k = ribbon.wrap(i);
        const put = (to: number[], out: number, up: number) => {
          const v = side * (ribbon.half[k] + out);
          to.push(ribbon.x[k] - ribbon.dz[k] * v, ribbon.y[k] + ribbon.bank[k] * side * ribbon.half[k] + up, ribbon.z[k] + ribbon.dx[k] * v);
        };
        shape.forEach(([out, up, shade], j) => {
          put(wall.position, out, up);
          wall.colors.push(pale.r * shade, pale.g * shade, pale.b * shade);
          wall.bakes.push(0, 0, 0, 1);
          if (i === end || j === shape.length - 1) return;
          const a = (i - start) * shape.length + j;
          const b = a + shape.length;
          if (side > 0) wall.index.push(a, a + 1, b, a + 1, b + 1, b);
          else wall.index.push(a, b, a + 1, a + 1, b, b + 1);
        });
        const tint = tints[side > 0 ? 0 : 1];
        for (const [out, up] of [[0.2, 0.8], [0.2, 0.9]]) {
          put(light.position, out - 0.02, up);
          light.colors.push(tint.r, tint.g, tint.b);
        }
        if (i < end) {
          const a = (i - start) * 2;
          light.index.push(a, a + 1, a + 2, a + 1, a + 3, a + 2, a, a + 2, a + 1, a + 1, a + 2, a + 3);
        }
      }
      if (end > start) {
        const mesh = new Mesh(finish(wall.position, wall.colors, null, wall.bakes, wall.index), concrete);
        mesh.receiveShadow = true;
        const line = new BufferGeometry();
        line.setAttribute('position', new BufferAttribute(new Float32Array(light.position), 3));
        line.setAttribute('color', new BufferAttribute(new Float32Array(light.colors), 3));
        line.setIndex(light.index);
        group.add(mesh, glows(new Mesh(line, glow)));
      }
      start = end + 1;
    }
  }
  return group;
}
