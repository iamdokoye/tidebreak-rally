import type { Breakage } from '../race/breakage';
import {
  BoxGeometry, BufferAttribute, BufferGeometry, CapsuleGeometry, ConeGeometry, CylinderGeometry, DoubleSide, Euler, Group, IcosahedronGeometry, InstancedMesh, Matrix4, Mesh,
  MeshBasicMaterial, Quaternion, SphereGeometry, TorusGeometry, Vector3, type PerspectiveCamera,
} from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { clamp, lerp } from '../core/math';
import { smooth, type Track } from '../track/track';
import { grounded, lump, merge, paint } from './geometry';
import { glows, relief, toy, wind } from './materials';
import { color, palette } from './palette';
import { pipe } from './props';
import { masonryTexture, rockTexture } from './textures';
import type { Theme } from './themes';
import { lavaMaterial, volcanoStands } from './volcano';

// ---- Walls and cliffs ----------------------------------------------------

/** Stone walls and cliffs that rise straight from the road's edge, with ground running back from their tops. */
export function createEdges(track: Track, theme: Theme) {
  const group = new Group();
  const m = track.main;
  const map = masonryTexture();
  const stone = relief(toy({ map, roughness: 0.95 }), map, { deep: 0.09, tile: 5, worn: 0.7 });
  const face = rockTexture();
  const rock = relief(toy({ map: face, roughness: 0.96 }, undefined, 0, 0.45), face, { deep: 0.4, tile: 8, worn: 0.75 });
  const [wall, cap, red, pale, deep] = theme.stone.map(color);
  const c = color('#fff');
  const noise = (x: number, y: number, z: number) => Math.sin(x * 0.43 + y * 0.7 + Math.sin(z * 0.31) * 1.4) * 0.5 + Math.sin(z * 0.52 - y * 0.9 + x * 0.17) * 0.35 + Math.sin(x * 1.3 + z * 1.1 + y * 1.7) * 0.18;
  for (const side of [0, 1]) {
    const way = side ? 1 : -1;
    for (let start = 0; start < m.count; ) {
      const kind = m.edge[side][start];
      if (!kind) {
        start++;
        continue;
      }
      let end = start;
      while (end + 1 < m.count && end - start < 48 && m.edge[side][end + 1] === kind) end++;
      const position: number[] = [];
      const colors: number[] = [];
      const uv: number[] = [];
      const bakes: number[] = [];
      const index: number[] = [];
      let across = 0;
      // One further at both ends, sunk into the ground, so nothing is left hanging open.
      for (let i = start - 1; i <= end + 1; i++) {
        const k = m.wrap(i);
        const inside = m.edge[side][k] === kind;
        const rise = inside ? m.rise[side][k] : -1.5;
        const base = m.y[k] + m.bank[k] * way * m.half[k];
        const put = (out: number, y: number, tint: typeof c, shade: number, v: number) => {
          const at = way * (m.half[k] + out);
          position.push(m.x[k] - m.dz[k] * at, y, m.z[k] + m.dx[k] * at);
          colors.push(tint.r * shade, tint.g * shade, tint.b * shade);
          uv.push((i * m.step) / (kind === 1 ? 5 : 8), v);
          bakes.push(0, 0, 0, 1);
        };
        const behind = (out: number) => track.terrain(m.x[k] - m.dz[k] * way * (m.half[k] + out), m.z[k] + m.dx[k] * way * (m.half[k] + out));
        const before = position.length;
        if (kind === 1) {
          put(0.35, base - 0.6, wall, 0.4, -0.12);
          put(0.4, base + 0.25, wall, 0.62, 0.05);
          put(0.52, base + rise - 0.32, wall, 1, rise / 5);
          put(0.36, base + rise - 0.3, cap, 0.7, 0.02);
          put(0.36, base + rise, cap, 1.08, 0.09);
          put(1.15, base + rise, cap, 1, 0.2);
          put(1.2, base + rise - 0.22, cap, 0.62, 0.25);
          theme.land(m.x[k], m.z[k], 6, c);
          put(9.5, Math.max(behind(9.5) - 0.2, base - 1), c, 0.95, 1.8);
        } else {
          const ROWS = 9;
          for (let r = 0; r <= ROWS; r++) {
            const up = r / ROWS;
            const y = base - 0.7 + up * (rise + 0.7);
            const px = m.x[k] + m.dx[k];
            const pz = m.z[k] + m.dz[k];
            // Ledges and overhangs, but only ever away from the road.
            const lumps = (noise(px * 0.6, y * 0.8, pz * 0.6) + 0.9) * 1.1 * up ** 0.4;
            c.copy(red).lerp(pale, clamp(up * 1.2 - 0.25 + noise(px, y, pz) * 0.3, 0, 1)).lerp(deep, clamp(0.5 - up * 1.6 - noise(pz, y * 2, px) * 0.35, 0, 0.75));
            put(0.5 + up * 0.8 + lumps, y, c, lerp(0.6, 1.12, up), (up * rise) / 8);
          }
          theme.land(m.x[k], m.z[k], 8, c);
          put(4.6, base + rise + 0.25, c, 0.9, rise / 8 + 0.3);
          put(9, Math.max(behind(9) - 0.3, base - 3), c, 1, rise / 8 + 0.9);
          put(12, Math.min(behind(12) - 1.5, base + rise), c, 0.8, 1);
        }
        across = (position.length - before) / 3;
      }
      const rows = end - start + 2;
      for (let r = 0; r < rows; r++) {
        for (let j = 0; j < across - 1; j++) {
          const a = r * across + j;
          const b = a + across;
          if (side) index.push(a, a + 1, b, a + 1, b + 1, b);
          else index.push(a, b, a + 1, a + 1, b, b + 1);
        }
      }
      const g = new BufferGeometry();
      g.setAttribute('position', new BufferAttribute(new Float32Array(position), 3));
      g.setAttribute('color', new BufferAttribute(new Float32Array(colors), 3));
      g.setAttribute('uv', new BufferAttribute(new Float32Array(uv), 2));
      g.setAttribute('bake', new BufferAttribute(new Float32Array(bakes), 4));
      g.setIndex(index);
      g.computeVertexNormals();
      const mesh = new Mesh(g, kind === 1 ? stone : rock);
      mesh.castShadow = mesh.receiveShadow = true;
      group.add(mesh);
      start = end + 1;
    }
  }
  return group;
}

// ---- Village ---------------------------------------------------------------

/** Seaside houses with thick plaster, shutters, awnings and clay roofs. They face -Z and stand on a footing that reaches into the ground. */
function house(kind: number, detailed = true): BufferGeometry {
  const [plaster, trim, cloth] = [['#f3dcb8', '#2f8f8b', palette.coral], ['#e8a987', '#f6ead6', '#2fa5a0'], ['#f7ecd9', '#c4553f', '#efb64a']][kind];
  const parts: BufferGeometry[] = [];
  const timber = '#7a5138';
  const box = (w: number, h: number, d: number, x: number, y: number, z: number, tint: string, r = 0) =>
    (detailed || w * h > 2) && parts.push(paint((r > 0.09 && detailed ? new RoundedBoxGeometry(w, h, d, 1, r) : new BoxGeometry(w, h, d)).translate(x, y, z), tint));
  const wall = (w: number, h: number, d: number, x: number, y: number, z: number) => parts.push(grounded(paint((detailed ? new RoundedBoxGeometry(w, h, d, 3, 0.28) : new BoxGeometry(w, h, d, 1, 3, 1)).translate(x, y + h / 2, z), plaster), y, y + 1.6, 0.68));
  const window = (x: number, y: number, z: number, wide = 1, lit = false) => {
    box(wide + 0.36, 1.56, 0.16, x, y, z, '#fff3dc', 0.05);
    parts.push(paint(new BoxGeometry(wide, 1.2, 0.2).translate(x, y, z - 0.01), lit ? '#ffcf83' : '#2d3f4e', lit ? 1.5 : 1));
    box(0.07, 1.2, 0.24, x, y, z, '#fff3dc', 0.02);
    for (const s of [-1, 1]) {
      box(0.46, 1.42, 0.12, x + s * (wide / 2 + 0.38), y, z - 0.12, trim, 0.03);
      for (const k of [-1.5, 0, 1.5]) box(0.36, 0.06, 0.16, x + s * (wide / 2 + 0.38), y + k * 0.24, z - 0.14, '#ffffff', 0.02);
    }
    box(wide + 0.6, 0.16, 0.42, x, y - 0.84, z - 0.12, '#dcbf96', 0.05);
  };
  const door = (x: number, z: number) => {
    box(1.7, 2.6, 0.18, x, 1.25, z, '#dcbf96', 0.08);
    box(1.25, 2.3, 0.26, x, 1.12, z, trim, 0.06);
    for (const s of [-0.3, 0.3]) box(0.08, 2.1, 0.3, x + s, 1.12, z, '#3b2c26', 0.02);
    box(2.1, 0.26, 0.9, x, 0.06, z - 0.4, '#b99a78', 0.06);
  };
  /** A striped cloth over a stall. */
  const awning = (x: number, y: number, z: number, w: number) => {
    const n = Math.round(w / 0.5);
    for (let k = 0; k < n; k++) parts.push(paint(new BoxGeometry(w / n, 0.07, 1.7).rotateX(-0.38).translate(x + ((k + 0.5) / n - 0.5) * w, y, z - 0.75), k % 2 ? '#fff4e2' : cloth));
    for (const s of [-1, 1]) parts.push(paint(new CylinderGeometry(0.05, 0.05, y, 6).translate(x + (s * w) / 2, y / 2 - 0.3, z - 1.5), timber));
  };
  /** Rows of half-round clay tiles, front and back. */
  const tiles = (w: number, d: number, y: number, z: number, pitch: number) => {
    const slope = (d / 2 + 0.5) / Math.cos(pitch);
    const n = Math.round(w / 0.52);
    for (const s of [-1, 1]) {
      const mid = [y + (slope / 2) * Math.sin(pitch), z + s * (d / 4 + 0.25)];
      parts.push(paint(new BoxGeometry(w + 0.5, 0.16, slope).rotateX(s * pitch).translate(0, mid[0] - (detailed ? 0.08 : -0.08), mid[1]), detailed ? '#8f4a35' : '#c26042'));
      for (let k = 0; k <= n && detailed; k++) parts.push(paint(new CylinderGeometry(0.2, 0.2, slope, 5, 1, true).rotateX(Math.PI / 2 + s * pitch).translate((k / n - 0.5) * w, mid[0], mid[1]), ['#d0714c', '#c26042', '#dc8358'][(k * 7) % 3]));
    }
    parts.push(paint(new CylinderGeometry(0.26, 0.26, w + 0.7, 8).rotateZ(Math.PI / 2).translate(0, y + slope * Math.sin(pitch), z), '#b5573c'));
  };
  /** A flat roof with a low wall round it. */
  const parapet = (w: number, d: number, x: number, y: number, z: number) => {
    for (const s of [-1, 1]) {
      box(w + 0.3, 0.6, 0.35, x, y + 0.2, z + (s * d) / 2, '#fff0d8', 0.1);
      box(0.35, 0.6, d, x + (s * w) / 2, y + 0.2, z, '#fff0d8', 0.1);
    }
  };
  /** Windows, a drainpipe and bare patches of brick on the two ends, which the road sees most. */
  const ends = (half: number, z: number, heights: number[], sides = [-1, 1]) => {
    if (!detailed) return;
    for (const s of sides) {
      const from = parts.length;
      heights.forEach((y, k) => {
        window(z - 1.6, y, -half, 1, (k + s) % 2 === 0);
        window(z + 1.7, k ? y : y + 0.1, -half, 1, k > 0 && s > 0);
      });
      for (let k = 0; k < 9; k++) box(0.62, 0.24, 0.14, z - 0.2 + (k % 3) * 0.66 + (Math.floor(k / 3) % 2) * 0.3, 0.7 + Math.floor(k / 3) * 0.3, -half + 0.02, ['#b5674a', '#c67a57', '#a35a42'][k % 3], 0.04);
      parts.push(paint(new CylinderGeometry(0.08, 0.08, heights[heights.length - 1] + 1.2, 7).translate(z + 2.3, heights[heights.length - 1] / 2 + 0.6, -half - 0.1), '#6f7a78'));
      for (const g of parts.slice(from)) g.rotateY((s * Math.PI) / 2);
    }
  };
  parts.push(grounded(paint(new RoundedBoxGeometry(9, 4.4, 8.2, 2, 0.15).translate(0, -1.9, 0), '#b9966f'), -2.5, 0.3, 0.5));
  const front = -4;
  if (kind === 0) {
    wall(8.4, 6.4, 7.8, 0, 0.1, 0);
    tiles(8.6, 8, 6.4, 0, 0.42);
    door(-2.4, front);
    window(0.9, 1.9, front, 1.5, true);
    for (const x of [-2.5, 0.2, 2.8]) window(x, 4.9, front);
    awning(1.2, 3.35, front, 4.2);
    for (const x of [-3.9, 3.9]) box(0.3, 6.2, 0.3, x, 3.1, front + 0.05, timber, 0.05);
    ends(4.2, 0, [1.9, 4.9]);
  } else if (kind === 1) {
    wall(8.6, 4.2, 7.8, 0, 0.1, 0);
    parapet(8.5, 7.6, 0, 4.4, 0);
    wall(5, 3.9, 5.4, 1.6, 4.2, 1);
    parapet(4.9, 5.3, 1.6, 8.2, 1);
    door(2.6, front);
    ends(4.3, 0, [2.1]);
    window(-0.1, 2, front, 1.2);
    window(-2.7, 2, front, 1.2, true);
    window(1.6, 6.1, -1.72, 1.4, true);
    for (let k = -3; k <= 3; k++) parts.push(paint(new CylinderGeometry(0.1, 0.1, 1.2, 7).rotateX(Math.PI / 2).translate(k * 1.2, 3.75, front - 0.2), timber));
    for (const x of [-3.2, -2.2, -1.4]) parts.push(paint(new SphereGeometry(0.42, 7, 5).translate(x, 4.95, front + 0.4), x < -3 ? '#c94f6a' : palette.leaf), paint(new CylinderGeometry(0.3, 0.22, 0.5, 8).translate(x, 4.55, front + 0.4), '#b5573c'));
  } else {
    wall(6, 8.4, 7.4, -1.2, 0.1, 0.2);
    wall(3, 4.6, 6.4, 2.9, 0.1, 0.5);
    parapet(2.9, 6.2, 2.9, 4.8, 0.5);
    tiles(6.4, 7.6, 8.4, 0.2, 0.36);
    for (const p of parts.slice(detailed ? -Math.round(6.4 / 0.52) * 2 - 5 : -3)) p.translate(-1.2, 0, 0);
    door(-2.6, front + 0.5);
    window(0, 1.9, front + 0.5, 1.3, true);
    window(3, 2.4, front + 1.3, 1);
    for (const y of [4.6, 7]) for (const x of [-2.7, 0.2]) window(x, y, front + 0.5, 1, y > 5 && x > 0);
    ends(4.22, 0, [2.2, 5, 7.2], [1]);
    ends(4.42, 0.4, [2.4], [-1]);
    // Balcony.
    box(5.4, 0.2, 1.5, -1.2, 3.55, front - 0.2, timber, 0.05);
    box(5.4, 0.12, 0.12, -1.2, 4.5, front - 0.9, timber, 0.04);
    for (let k = 0; k <= 10; k++) box(0.09, 0.95, 0.09, -3.8 + k * 0.52, 4.05, front - 0.9, trim, 0.02);
    awning(3, 3, front + 1.4, 2.4);
  }
  return merge(parts);
}

/** Flags and lamps on lines across the street. */
export function createStreetLines(track: Track) {
  const group = new Group();
  const m = track.main;
  const flags: BufferGeometry[] = [];
  const bulbs: BufferGeometry[] = [];
  const tints = [palette.coral, '#fff1d6', '#2fa5a0', palette.gold];
  for (let i = 0; i < m.count; i += 11) {
    if (!m.cobbled[i] || !m.cobbled[m.wrap(i + 8)]) continue;
    const w = m.half[i] + 3.2;
    const lamps = (i / 11) % 2 < 1;
    const at = (k: number): [number, number, number] => {
      const v = lerp(-w, w, k);
      return [m.x[i] - m.dz[i] * v, m.y[i] + 7.4 - 1.9 * (1 - (2 * k - 1) ** 2), m.z[i] + m.dx[i] * v];
    };
    flags.push(paint(pipe(Array.from({ length: 9 }, (_, k) => at(k / 8)), 0.035, 4, 24), palette.dark));
    for (const k of [0, 1]) {
      const [x, y, z] = at(k);
      flags.push(paint(new CylinderGeometry(0.1, 0.14, 8.4, 7).translate(x, y - 3.9, z), '#7a5138'));
    }
    for (let k = 1; k < 18; k++) {
      const [x, y, z] = at(k / 18);
      if (lamps) {
        if (k % 2) bulbs.push(paint(new SphereGeometry(0.17, 8, 6).translate(x, y - 0.2, z), '#ffc46b', 1.5));
      } else flags.push(paint(new ConeGeometry(0.26, 0.62, 4).rotateX(Math.PI).scale(1, 1, 0.12).rotateY(Math.atan2(m.dx[i], m.dz[i])).translate(x, y - 0.33, z), tints[k % 4]));
    }
  }
  if (!flags.length) return group;
  const lines = new Mesh(merge(flags), toy({ side: DoubleSide }));
  lines.castShadow = true;
  group.add(lines, glows(new Mesh(merge(bulbs), new MeshBasicMaterial({ vertexColors: true }))));
  return group;
}

// ---- Things that stand about -----------------------------------------------

const barrel = (body = '#b8623f', band = '#5c4a42') => {
  const stave = new CylinderGeometry(0.42, 0.42, 1.2, 14, 6).translate(0, 0.6, 0);
  const p = stave.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const bulge = 1 + 0.2 * Math.sin((p.getY(i) / 1.2) * Math.PI);
    p.setX(i, p.getX(i) * bulge);
    p.setZ(i, p.getZ(i) * bulge);
  }
  stave.computeVertexNormals();
  const painted = grounded(paint(stave, body), 0, 0.5);
  const c = painted.attributes.color;
  for (let i = 0; i < c.count; i++) if (Math.round((Math.atan2(p.getZ(i), p.getX(i)) / Math.PI) * 7) % 2) c.setXYZ(i, c.getX(i) * 0.8, c.getY(i) * 0.8, c.getZ(i) * 0.8);
  return merge([painted, ...[0.16, 0.42, 0.8, 1.05].map((y) => paint(new TorusGeometry(0.42 * (1 + 0.2 * Math.sin((y / 1.2) * Math.PI)), 0.035, 5, 16).rotateX(Math.PI / 2).translate(0, y, 0), band)), paint(new CylinderGeometry(0.37, 0.37, 0.05, 14).translate(0, 1.19, 0), '#d99a66')]);
};

const pots = () =>
  merge([[0, 0, 1], [0.75, 0.2, 0.7], [0.25, -0.65, 0.55]].flatMap(([x, z, s], k) => [
    grounded(paint(new SphereGeometry(0.46, 12, 9).scale(1, 1.25, 1).scale(s, s, s).translate(x, 0.52 * s, z), k % 2 ? '#d98d5f' : '#c26a48'), 0, 0.5),
    paint(new CylinderGeometry(0.26 * s, 0.2 * s, 0.26 * s, 12).translate(x, 1.12 * s, z), '#e6a578'),
    paint(new TorusGeometry(0.42 * s, 0.03, 5, 16).rotateX(Math.PI / 2).translate(x, 0.75 * s, z), '#fff0d8'),
  ]));

/** Crab pots with a coil of rope and floats. */
const nets = () => {
  const parts: BufferGeometry[] = [];
  for (const [x, y, z, turn] of [[0, 0, 0, 0.1], [0.1, 0.75, 0.05, 0.5]]) {
    const cage = [paint(new BoxGeometry(1.2, 0.08, 0.8).translate(0, 0.06, 0), '#7a5138')];
    for (let k = -2; k <= 2; k++) cage.push(paint(new TorusGeometry(0.4, 0.035, 5, 12, Math.PI).rotateY(Math.PI / 2).translate(k * 0.28, 0.3, 0), '#94683f'));
    for (const a of [0.3, 0.9, 1.57, 2.2, 2.8]) cage.push(paint(new BoxGeometry(1.18, 0.03, 0.03).translate(0, 0.3 + Math.sin(a) * 0.4, Math.cos(a) * 0.4), '#4e8f86'));
    parts.push(...cage.map((g) => g.rotateY(turn).translate(x, y, z)));
  }
  parts.push(paint(new TorusGeometry(0.32, 0.12, 6, 14).rotateX(Math.PI / 2).translate(1, 0.13, 0.1), '#e2c188'), paint(new SphereGeometry(0.24, 10, 8).translate(-0.9, 0.24, 0.3), palette.coral), paint(new SphereGeometry(0.2, 10, 8).translate(-0.75, 0.2, -0.3), palette.gold));
  return merge(parts);
};

const parasol = () => {
  const parts = [paint(new CylinderGeometry(0.05, 0.05, 2.9, 7).translate(0, 1.4, 0), '#fff4e2')];
  for (let k = 0; k < 8; k++) parts.push(paint(new ConeGeometry(1.7, 0.75, 2, 1, true, (k / 8) * Math.PI * 2, Math.PI / 4).translate(0, 2.7, 0), k % 2 ? '#fff4e2' : palette.coral));
  parts.push(paint(new SphereGeometry(0.1, 6, 5).translate(0, 3.12, 0), palette.gold));
  // A lounger and a cool box in its shade.
  parts.push(paint(new RoundedBoxGeometry(0.7, 0.12, 1.4, 2, 0.05).translate(1.1, 0.35, 0.3), '#2fa5a0'), paint(new RoundedBoxGeometry(0.7, 0.12, 0.8, 2, 0.05).rotateX(-0.8).translate(1.1, 0.62, 1.2), '#2fa5a0'));
  for (const x of [0.85, 1.35]) for (const z of [-0.2, 0.8]) parts.push(paint(new CylinderGeometry(0.035, 0.035, 0.36, 5).translate(x, 0.17, z), '#7a5138'));
  parts.push(paint(new RoundedBoxGeometry(0.55, 0.4, 0.4, 2, 0.06).translate(-0.7, 0.2, 0.5), palette.coral), paint(new RoundedBoxGeometry(0.58, 0.12, 0.43, 2, 0.04).translate(-0.7, 0.44, 0.5), palette.white));
  return merge(parts);
};

const boat = () => {
  const hull = new SphereGeometry(1, 16, 8, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2).scale(0.95, 0.85, 2.5).translate(0, 0.85, 0);
  const inner = new SphereGeometry(1, 16, 6, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2).scale(0.85, 0.6, 2.35).translate(0, 0.86, 0);
  inner.setIndex([...inner.index!.array].reverse());
  inner.computeVertexNormals();
  return merge([
    grounded(paint(hull, '#2f8f8b'), 0, 0.8, 0.5), paint(inner, '#a87449'),
    paint(new TorusGeometry(1, 0.07, 6, 28).rotateX(Math.PI / 2).scale(0.95, 1, 2.5).translate(0, 0.86, 0), '#fff0d8'),
    ...[-0.9, 0.2, 1.1].map((z) => paint(new BoxGeometry(1.55, 0.08, 0.34).translate(0, 0.68, z), '#d9a56e')),
    paint(new CylinderGeometry(0.04, 0.04, 3.2, 6).rotateX(Math.PI / 2).rotateY(0.3).translate(0.3, 0.95, 0.2), '#e2c188'),
  ].map((g) => g.rotateZ(0.16)));
};

/** Broad glossy leaves in a rosette, for the jungle's edge. */
const bush = (detailed: boolean) => {
  const parts: BufferGeometry[] = [];
  const leaves = detailed ? 11 : 6;
  for (let i = 0; i < leaves; i++) {
    const long = 1.1 + (i % 3) * 0.35;
    const leaf = new SphereGeometry(1, detailed ? 6 : 4, detailed ? 4 : 3).scale(long * 0.55, 0.04, 0.36).translate(long * 0.55, 0, 0);
    const p = leaf.attributes.position;
    for (let v = 0; v < p.count; v++) {
      const x = p.getX(v);
      p.setY(v, p.getY(v) + x * (1.05 - (i % 4) * 0.16) - 0.42 * x * x + Math.abs(p.getZ(v)) * 0.35);
    }
    leaf.computeVertexNormals();
    parts.push(grounded(paint(leaf.rotateY(i * 2.4).translate(0, 0.05, 0), ['#3f7d3a', '#5c9a41', '#2f6b3f', '#7fb04a'][i % 4]), 0, 0.7, 0.4));
  }
  return merge(parts);
};

const fern = () => {
  const parts: BufferGeometry[] = [];
  for (let i = 0; i < 9; i++) {
    const blade = new ConeGeometry(0.17, 1.5, 3, 4).scale(1, 1, 0.2).translate(0, 0.75, 0);
    const p = blade.attributes.position;
    for (let v = 0; v < p.count; v++) p.setZ(v, p.getZ(v) + 0.38 * p.getY(v) ** 2);
    blade.computeVertexNormals();
    parts.push(grounded(paint(blade.rotateY(i * 0.72), i % 2 ? '#4f8f45' : '#86b356'), 0, 0.9, 0.4));
  }
  return merge(parts);
};

/** Someone watching: big head, hat, and arms up. */
const fan = (shirt: string, hat: string, skin: string, up: number) =>
  merge([
    ...[-0.13, 0.13].map((x) => paint(new CapsuleGeometry(0.1, 0.5, 3, 7).translate(x, 0.35, 0), '#4a5a78')),
    paint(new CapsuleGeometry(0.27, 0.42, 4, 10).translate(0, 0.98, 0), shirt),
    paint(new SphereGeometry(0.31, 12, 9).translate(0, 1.68, 0), skin),
    paint(new CylinderGeometry(0.47, 0.5, 0.05, 14).translate(0, 1.83, 0), hat), paint(new CylinderGeometry(0.25, 0.31, 0.24, 12).translate(0, 1.95, 0), hat),
    ...[-1, 1].map((s) => paint(new CapsuleGeometry(0.075, 0.5, 3, 6).translate(0, 0.3, 0).rotateZ(-s * (s > 0 ? up : 2.6 - up)).translate(s * 0.28, 1.2, 0), skin)),
    paint(new BoxGeometry(0.62, 0.4, 0.03).translate(0.55, 2.0 - up * 0.3, -0.05), hat),
  ]);

/** Water-filled road barrier and a cone, for the city. */
const cone = () =>
  merge([
    paint(new RoundedBoxGeometry(0.62, 0.08, 0.62, 2, 0.03).translate(0, 0.04, 0), '#3b3238'),
    paint(new CylinderGeometry(0.05, 0.23, 0.85, 14).translate(0, 0.48, 0), '#ff7a3d'),
    paint(new CylinderGeometry(0.118, 0.16, 0.2, 14).translate(0, 0.52, 0), palette.white),
  ]);
const stall = () => {
  const parts = [grounded(paint(new RoundedBoxGeometry(3, 1, 1.2, 2, 0.08).translate(0, 0.5, 0), '#7f5a45'), 0, 0.7)];
  for (let k = 0; k < 7; k++) parts.push(paint(new BoxGeometry(0.5, 0.07, 2).rotateX(-0.22).translate((k - 3) * 0.5, 2.6, -0.1), k % 2 ? '#fff1dc' : '#c4413f'));
  for (const x of [-1.55, 1.55]) for (const z of [-0.8, 0.7]) parts.push(paint(new CylinderGeometry(0.05, 0.05, 2.6, 6).translate(x, 1.3, z), palette.dark));
  for (let k = 0; k < 12; k++) parts.push(paint(new SphereGeometry(0.17, 7, 5).translate(-1.2 + (k % 6) * 0.48, 1.12, k < 6 ? -0.28 : 0.2), ['#ffb74a', '#e2543f', '#8fbf52'][Math.floor(k / 2) % 3]));
  for (const x of [-1.1, 0, 1.1]) parts.push(paint(new SphereGeometry(0.2, 9, 7).scale(1, 1.2, 1).translate(x, 2.2, -0.75), '#ffb35c', 2.2));
  return merge(parts);
};

interface Kind {
  near: () => BufferGeometry;
  far?: () => BufferGeometry;
  sway?: number;
  /** How far away it is drawn (m), or a share of the quality level's distance. */
  reach?: number;
  shadow?: boolean;
  thin?: boolean;
  /** Blotched and streaked, like old painted walls. */
  plaster?: boolean;
}
/** Snow-dusted alpine pine tree. */
function pine() {
  return merge([
    paint(new CylinderGeometry(0.24, 0.36, 2.2, 7).translate(0, 1.1, 0), '#5b3c2c'),
    paint(new ConeGeometry(2.1, 3.2, 7).translate(0, 3.1, 0), '#285848'),
    paint(new ConeGeometry(1.75, 1.1, 7).translate(0, 3.9, 0), '#e4f0fa'),
    paint(new ConeGeometry(1.55, 2.8, 7).translate(0, 5, 0), '#2f6a56'),
    paint(new ConeGeometry(1.25, 1, 7).translate(0, 5.7, 0), '#edf6ff'),
    paint(new ConeGeometry(1.05, 2.3, 7).translate(0, 6.6, 0), '#387b64'),
    paint(new ConeGeometry(0.75, 1.1, 7).translate(0, 7.2, 0), '#ffffff'),
  ]);
}

/** Cluster of translucent-looking glacier ice crystals. */
function crystal() {
  return merge([
    paint(new ConeGeometry(0.72, 3.6, 6).translate(0, 1.8, 0), '#82e6f5', 1.15),
    paint(new ConeGeometry(0.55, 2.7, 6).rotateZ(0.32).translate(0.65, 1.25, 0.25), '#a8f2ff', 1.2),
    paint(new ConeGeometry(0.48, 2.3, 6).rotateZ(-0.28).rotateX(0.24).translate(-0.55, 1.05, -0.3), '#62cfe8', 1.1),
  ]);
}

/** Timber alpine ski chalet with snow-laden pitched roof and warm lit windows. */
function chalet(kind: number) {
  const parts: BufferGeometry[] = [
    grounded(paint(new RoundedBoxGeometry(9.2, 3.6, 8, 2, 0.14).translate(0, -1.6, 0), '#6d7a8a'), -2.4, 0.3, 0.4),
    paint(new RoundedBoxGeometry(8.6, 4.8, 7.4, 2, 0.14).translate(0, 2.4, 0), kind ? '#6f4832' : '#7e5238'),
    paint(new RoundedBoxGeometry(9.4, 0.45, 8.2, 2, 0.08).translate(0, 4.85, 0), '#4a2e20'),
    paint(new CylinderGeometry(0.1, 5.6, 3.2, 4).rotateY(Math.PI / 4).scale(1.18, 1, 1.04).translate(0, 6.45, 0), '#e6f2fc'),
    paint(new BoxGeometry(1.1, 2.1, 1.1).translate(2.2, 7.1, 0.6), '#5a6270'),
    paint(new BoxGeometry(1.5, 2.3, 0.25).translate(0, 1.15, -3.72), '#3c2317'),
  ];
  for (const x of [-2.4, 2.4]) parts.push(paint(new BoxGeometry(1.5, 1.35, 0.22).translate(x, 2.2, -3.72), '#ffd27a', 1.55));
  for (const x of [-1.4, 1.4]) parts.push(paint(new BoxGeometry(1.2, 1.1, 0.22).translate(x, 3.9, -3.72), '#ffd27a', 1.5));
  return merge(parts);
}

/** What each kind of `track.stands` looks like. */
export const STANDS: Record<string, Kind> = {
  house0: { near: () => house(0), far: () => house(0, false), plaster: true }, house1: { near: () => house(1), far: () => house(1, false), plaster: true }, house2: { near: () => house(2), far: () => house(2, false), plaster: true },
  chalet0: { near: () => chalet(0) }, chalet1: { near: () => chalet(1) },
  pine: { near: pine, sway: 0.025, reach: 360 },
  crystal: { near: crystal, reach: 260 },
  barrel: { near: () => barrel(), reach: 170 }, drum: { near: () => barrel('#3a8f95', '#d9d2c4'), reach: 170 },
  pots: { near: pots, reach: 130 }, nets: { near: nets, reach: 130 }, parasol: { near: parasol, thin: true, reach: 260 }, boat: { near: boat, reach: 260 },
  bush: { near: () => bush(true), far: () => bush(false), sway: 0.05, thin: true, reach: 0.45 }, fern: { near: fern, sway: 0.07, thin: true, reach: 100, shadow: false },
  fan0: { near: () => fan(palette.coral, '#f3dcb8', '#8d5a3c', 0.5), sway: 0.035, reach: 130 },
  fan1: { near: () => fan('#2fa5a0', palette.gold, '#e3a77e', 1.1), sway: 0.05, reach: 130 },
  fan2: { near: () => fan(palette.gold, '#c4553f', '#5b3a2a', 0.2), sway: 0.04, reach: 130 },
  ...volcanoStands,
  cone: { near: cone, reach: 130 }, stall: { near: stall, reach: 220 },
};

// ---- One big thing to remember ----------------------------------------------

/** The bones of something enormous, arched over a stretch of road, with its skull beside the last pair. */
export function createBones(track: Track, from: number, count: number, spacing: number) {
  const m = track.main;
  const parts: BufferGeometry[] = [];
  const bone = '#f3e4c8';
  for (let r = 0; r < count; r++) {
    const i = m.wrap(from + r * spacing);
    const big = 0.78 + 0.3 * Math.sin(((r + 1) / (count + 1)) * Math.PI);
    const w = (m.half[i] + 2.6) * Math.max(1, big);
    const h = 10.5 * big;
    for (const s of [-1, 1]) {
      const line: Vector3[] = [];
      for (let k = 0; k <= 9; k++) {
        const a = (k / 9) * 1.42;
        const v = s * (Math.cos(a) * w * (1 + 0.16 * Math.sin(a * 2)));
        const lean = (k / 9) * 1.6;
        line.push(new Vector3(m.x[i] - m.dz[i] * v + m.dx[i] * lean, m.y[i] - 1.2 + Math.sin(a) * (h + 1.2), m.z[i] + m.dx[i] * v + m.dz[i] * lean));
      }
      const rib = pipe(line.map((p) => [p.x, p.y, p.z]), 0.52, 8, 22);
      // Thick at the spine, thin at the tip in the sand.
      const p = rib.attributes.position;
      for (let q = 0; q < p.count; q++) {
        const ring = Math.floor(q / 9);
        const mid = Math.min(9, (ring / 22) * 9);
        const a = line[Math.floor(mid)];
        const b = line[Math.min(9, Math.floor(mid) + 1)];
        const c = a.clone().lerp(b, mid % 1);
        const k = 0.62 + (ring / 22) * 0.5;
        p.setXYZ(q, c.x + (p.getX(q) - c.x) * k, c.y + (p.getY(q) - c.y) * k, c.z + (p.getZ(q) - c.z) * k);
      }
      rib.computeVertexNormals();
      parts.push(grounded(paint(rib, bone), m.y[i] - 0.5, m.y[i] + 3.5, 0.6));
    }
    const top = [m.x[i] + m.dx[i] * 1.6, m.y[i] + h - 0.1, m.z[i] + m.dz[i] * 1.6];
    const heading = Math.atan2(m.dx[i], m.dz[i]);
    parts.push(paint(lump(new IcosahedronGeometry(1.15, 2), 0.25, 1.4).scale(1.1, 0.9, 1.5).rotateY(heading).translate(top[0], top[1], top[2]), bone));
    parts.push(paint(new ConeGeometry(0.5, 2.4, 7).rotateX(0.5).rotateY(heading).translate(top[0], top[1] + 1.5, top[2]), '#e4cfa8'));
  }
  const i = m.wrap(from + count * spacing + 3);
  const v = m.half[i] + 9.5;
  const x = m.x[i] - m.dz[i] * v;
  const z = m.z[i] + m.dx[i] * v;
  const skull = [
    paint(lump(new IcosahedronGeometry(3.4, 3), 0.5, 0.5).scale(1.05, 0.9, 1.25).translate(0, 2.6, 0), bone),
    paint(lump(new IcosahedronGeometry(2.4, 3), 0.3, 0.6).scale(0.75, 0.6, 2.4).translate(0, 1.7, -5.4), bone),
    ...[-1, 1].flatMap((s) => [
      paint(new SphereGeometry(1, 12, 9).scale(0.7, 0.85, 1).translate(s * 2.75, 3, -1.7), '#4a3329'),
      paint(new TorusGeometry(1.05, 0.28, 7, 18).rotateY(Math.PI / 2).translate(s * 2.95, 3, -1.7), '#e4cfa8'),
      paint(pipe([[s * 1.9, 0.5, 0.6], [s * 1.7, 0.1, -5], [s * 0.4, 0.3, -11]], 0.42, 8, 18), bone),
    ]),
  ];
  const turn = Math.atan2(m.dx[i], m.dz[i]) + 0.5;
  for (const g of skull) parts.push(g.rotateY(turn).translate(x, track.terrain(x, z) - 0.3, z));
  const mesh = new Mesh(merge(parts), toy({ roughness: 0.85 }, undefined, 0, 0.9));
  mesh.castShadow = mesh.receiveShadow = true;
  return mesh;
}

// ---- What moves -------------------------------------------------------------

/** Giant crabs crossing the road. The body, and legs that scuttle. */
export class Crabs {
  readonly group = new Group();
  private body: InstancedMesh;
  private legs: InstancedMesh;
  private m = new Matrix4();
  private q = new Quaternion();
  private e = new Euler();
  private p = new Vector3();
  private one = new Vector3(1, 1, 1);
  private away = new Vector3();
  private whole = new Matrix4();
  private tossed = new Map<number, { at: Vector3; v: Vector3; turn: number; roll: number }>();
  /** How far each has dug itself back out, 0 to 1. */
  private risen = new Map<number, number>();

  constructor(private track: Track) {
    const shell = '#e2583c';
    const body = [
      grounded(paint(lump(new IcosahedronGeometry(1, 4), 0.09, 3).scale(1.35, 0.62, 1).translate(0, 0.95, 0), shell), 0.4, 1.1, 0.5),
      paint(new SphereGeometry(0.9, 14, 7, 0, Math.PI * 2, 0, 1.1).scale(1.2, 0.5, 0.85).translate(0, 1.13, 0.05), '#f58a5a'),
      ...[-0.5, 0, 0.55].map((x) => paint(new SphereGeometry(0.17, 8, 6).scale(1, 0.5, 1).translate(x, 1.55 - Math.abs(x) * 0.12, 0.25), '#ffd3a0')),
      ...[-1, 1].flatMap((s) => [
        paint(new CylinderGeometry(0.07, 0.09, 0.5, 7).translate(s * 0.32, 1.6, -0.72), shell), paint(new SphereGeometry(0.2, 10, 8).translate(s * 0.32, 1.92, -0.72), '#fff7e8'), paint(new SphereGeometry(0.11, 8, 6).translate(s * 0.33, 1.94, -0.87), '#2a2026'),
        paint(pipe([[s * 1.05, 0.95, -0.5], [s * 1.55, 1.1, -1], [s * 1.2, 1.25, -1.5]], 0.2, 8, 10), shell),
        paint(new SphereGeometry(0.5, 12, 9).scale(0.85, 0.7, 1.1).translate(s * 1.05, 1.32, -1.85), '#f0704a'),
        paint(new ConeGeometry(0.26, 0.85, 8).rotateX(-Math.PI / 2).translate(s * 1.3, 1.42, -2.45), '#fff0d8'), paint(new ConeGeometry(0.2, 0.7, 8).rotateX(-Math.PI / 2).translate(s * 0.82, 1.24, -2.4), '#fff0d8'),
      ]),
    ];
    const leg = merge([paint(pipe([[0, 0.9, 0], [0.75, 1.15, 0], [1.25, 0.05, 0]], 0.12, 6, 10), '#c9472f')]);
    this.body = new InstancedMesh(merge(body), toy({ roughness: 0.45 }), Math.max(1, track.movers.length));
    this.legs = new InstancedMesh(leg, toy({ roughness: 0.5 }), Math.max(1, track.movers.length * 6));
    for (const mesh of [this.body, this.legs]) {
      mesh.castShadow = true;
      mesh.frustumCulled = false;
      this.group.add(mesh);
    }
    this.body.count = track.movers.length;
    this.legs.count = track.movers.length * 6;
  }

  /** Send one flying. */
  smash(k: number, v: Vector3) {
    const i = k - (this.track.breakables.length - this.track.movers.length);
    if (i < 0) return;
    const mover = this.track.movers[i];
    const at = this.track.poseAt(mover.s, this.track.moverAt(mover));
    this.tossed.set(i, { at: new Vector3(at.x, at.y, at.z), v: new Vector3(v.x * 0.8, 6 + Math.hypot(v.x, v.z) * 0.1, v.z * 0.8), turn: at.heading + Math.PI, roll: 0 });
  }

  update(camera: PerspectiveCamera, far: number, dt: number, breakage: Breakage | null) {
    let shown = 0;
    let legs = 0;
    const { track, p, q, e, one } = this;
    const first = track.breakables.length - track.movers.length;
    track.movers.forEach((mover, i) => {
      const v = track.moverAt(mover);
      const pose = track.poseAt(mover.s, v);
      const flown = this.tossed.get(i);
      const down = breakage ? breakage.since(first + i) : -1;
      let step = v * 2.2;
      let turn = pose.heading + Math.PI; // crabs walk sideways, facing whoever is coming
      let roll = Math.sin(step * 2) * 0.05;
      let sink = 0;
      p.set(pose.x, 0, pose.z);
      if (down >= 0) {
        // Over it goes, lands on its back kicking, then digs itself in.
        if (!flown || down > 5) return;
        flown.v.y -= 24 * dt;
        flown.at.addScaledVector(flown.v, dt);
        const floor = track.heightAt(flown.at.x, flown.at.z, flown.at.y + 1);
        if (flown.at.y < floor) {
          flown.at.y = floor;
          flown.v.set(flown.v.x * 0.55, flown.v.y < -3 ? flown.v.y * -0.35 : 0, flown.v.z * 0.55);
        }
        flown.roll = Math.min(Math.PI * 3, flown.roll + 11 * dt);
        p.copy(flown.at);
        ({ turn, roll } = flown);
        step = down * 16;
        sink = Math.max(0, down - 4) * 2.4;
        this.risen.set(i, 0);
      } else {
        if (flown) this.tossed.delete(i);
        p.y = track.heightAt(pose.x, pose.z, pose.y + 3) + Math.abs(Math.sin(step)) * 0.08;
        // Back up out of the sand.
        const up = Math.min(1, (this.risen.get(i) ?? 1) + dt * 1.6);
        this.risen.set(i, up);
        sink = (1 - up) * 2.2;
      }
      if (Math.hypot(p.x - camera.position.x, p.z - camera.position.z) > far) return;
      p.y -= sink;
      // Rolls about its middle, not its feet.
      q.setFromEuler(e.set(0, turn, roll, 'YXZ'));
      p.y += 0.95;
      p.add(this.away.set(0, -0.95, 0).applyQuaternion(q));
      this.whole.compose(p, q, one);
      this.body.setMatrixAt(shown++, this.whole);
      for (let k = 0; k < 6; k++) {
        const s = k < 3 ? 1 : -1;
        const spread = ((k % 3) - 0.8) * 0.5;
        const lift = Math.max(0, Math.sin(step + k * 2.1)) * 0.3;
        q.setFromEuler(e.set(0, (s > 0 ? 0 : Math.PI) - s * spread * 0.7, 0, 'YXZ'));
        this.legs.setMatrixAt(legs++, this.m.compose(p.set(s * 0.95, lift, spread), q, one).premultiply(this.whole));
      }
    });
    this.body.count = shown;
    this.legs.count = legs;
    this.body.instanceMatrix.needsUpdate = this.legs.instanceMatrix.needsUpdate = true;
  }
}

/** Water that rises and falls over a shortcut. */
export class Tide {
  readonly group = new Group();
  private sheet: Mesh;

  constructor(private track: Track, private which: number, theme: Theme) {
    const { ribbon } = track.shortcuts[which];
    const { lava } = track.layout;
    const { main } = track;
    const across = lava ? 10 : 1;
    const position: number[] = [];
    const index: number[] = [];
    for (let i = 0; i < ribbon.count; i++) {
      for (let k = 0; k <= across; k++) {
        const v = ((k / across) * 2 - 1) * (ribbon.half[i] + (lava ? 5 : 9));
        const [x, z] = [ribbon.x[i] - ribbon.dz[i] * v, ribbon.z[i] + ribbon.dx[i] * v];
        // Lava dips out of sight at the edge of the main road instead of lying across it.
        const near = lava ? main.nearest(x, z) : 0;
        const beyond = lava ? Math.hypot(main.x[near] - x, main.z[near] - z) - main.half[near] : 9;
        position.push(x, lava ? ribbon.y[i] - 1.6 * (1 - smooth(0.2, 2.6, beyond)) : ribbon.y[ribbon.count >> 1], z);
        if (i && k) {
          const c = i * (across + 1) + k;
          index.push(c - across - 2, c - across - 1, c - 1, c - across - 1, c, c - 1);
        }
      }
    }
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(new Float32Array(position), 3));
    g.setIndex(index);
    g.computeVertexNormals();
    this.sheet = lava ? glows(new Mesh(g, lavaMaterial(theme))) : new Mesh(g, new MeshBasicMaterial({ color: color(theme.water.shallow).lerp(color('#ffffff'), 0.12), transparent: true, opacity: 0.72, side: DoubleSide }));
    if (!lava) this.sheet.renderOrder = 1;
    this.group.add(this.sheet);
  }

  update(time: number) {
    const over = this.track.tideOver(this.which);
    this.sheet.position.y = over + 0.02 * Math.sin(time * 1.7);
  }
}

/** Waves that wash in from the sea over a stretch of road, `from` to `to`, and slide back out. Only for show: the road is as wet either way. */
export function createSurf(track: Track, from: number, to: number, theme: Theme) {
  const m = track.main;
  const position: number[] = [];
  const uv: number[] = [];
  const index: number[] = [];
  for (let i = from; i <= to; i++) {
    // The sea is on the right.
    for (const [k, v] of [m.half[i] + 3.4, -m.half[i] - 1.6].entries()) {
      position.push(m.x[i] - m.dz[i] * v, m.y[i] + 0.06, m.z[i] + m.dx[i] * v);
      uv.push(k, (i - from) * m.step);
    }
    if (i > from) {
      const c = (i - from) * 2;
      index.push(c - 2, c - 1, c, c - 1, c + 1, c);
    }
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(new Float32Array(position), 3));
  g.setAttribute('uv', new BufferAttribute(new Float32Array(uv), 2));
  g.setIndex(index);
  const material = new MeshBasicMaterial({ color: color(theme.water.shallow), transparent: true, depthWrite: false, side: DoubleSide, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 });
  material.defines = { USE_UV: '' };
  material.onBeforeCompile = (shader) => {
    shader.uniforms.surfTime = wind;
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform float surfTime;')
      .replace('#include <color_fragment>', `#include <color_fragment>
        float along = vUv.y, wash = 0.0, foam = 0.0;
        float lace = sin(along * 1.9 + sin(vUv.x * 21.0 + surfTime * 0.7) * 1.6) * sin(vUv.x * 27.0 + sin(along * 1.3 - surfTime * 0.5) * 1.8);
        // Two sets of waves out of step, so one runs in while the other drains away.
        for (int k = 0; k < 2; k++) {
          float f = float(k);
          float reach = 0.44 + 0.5 * sin(surfTime * (0.8 - f * 0.17) + along * (0.021 + f * 0.013) + f * 2.4) + 0.05 * sin(along * 0.31 + f) + 0.02 * sin(along * 0.9 + surfTime);
          float inside = reach - vUv.x;
          wash = max(wash, smoothstep(0.0, 0.03, inside) * (0.5 - 0.2 * vUv.x));
          foam = max(foam, smoothstep(-0.01, 0.015, inside) * (1.0 - smoothstep(0.03, 0.09 + 0.05 * lace, inside)));
          foam = max(foam, smoothstep(0.35, 0.9, lace) * smoothstep(0.02, 0.1, inside) * (1.0 - smoothstep(0.1, 0.5, inside)) * 0.6);
        }
        float ends = smoothstep(0.0, 14.0, along) * (1.0 - smoothstep(${((to - from) * m.step - 14).toFixed(1)}, ${((to - from) * m.step).toFixed(1)}, along));
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(1.0, 0.97, 0.93), foam);
        diffuseColor.a = max(wash, foam * 0.92) * ends;`);
  };
  const mesh = new Mesh(g, material);
  mesh.renderOrder = 1;
  return mesh;
}
