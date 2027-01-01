import {
  BoxGeometry, BufferAttribute, BufferGeometry, CapsuleGeometry, Color, CylinderGeometry, Group, InstancedMesh, Matrix4, Mesh, MeshBasicMaterial, MeshStandardMaterial,
  PlaneGeometry, Quaternion, SphereGeometry, TorusGeometry, Vector3,
} from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { seeded } from '../core/math';
import type { Building, Track } from '../track/track';
import { merge, paint } from './geometry';
import type { CaveLight } from './ground';
import { glows, toy } from './materials';
import { color, palette } from './palette';
import * as props from './props';

const UP = new Vector3(0, 1, 0);
/** Side of a city block, for skipping what is out of view. */
const BLOCK = 210;
const LAMP = '#ffcb8e';
/** How far a street lamp's arm reaches, and how high its head hangs. */
const ARM = { out: 2.3, up: 6.7 };

/** Light that falls on the road: every street lamp, and a strip along the tunnel roof. */
export function cityLights(track: Track): CaveLight[] {
  const warm = color(LAMP).multiplyScalar(1.5);
  // Has to show against the last of the sun on dark tarmac.
  const strong = color('#ffb15e').multiplyScalar(7);
  const lights: CaveLight[] = track.lamps.map((l) => ({ x: l.x - Math.sin(l.turn) * ARM.out, y: l.y + ARM.up - 1.5, z: l.z - Math.cos(l.turn) * ARM.out, tint: strong }));
  const m = track.main;
  for (let i = 0; i < m.count; i++) if (m.roof[i] && i % 7 === 0) lights.push({ x: m.x[i], y: m.y[i] + 5.2, z: m.z[i], tint: (i / 7) % 4 < 1 ? color('#7ff0ea').multiplyScalar(1.7) : warm });
  return lights;
}

/** Smooth-cornered blocks and round towers in unit size: 2 wide, 1 tall, 2 deep. `wall` is the way round (0..1) and the height; roofs get -1. */
function tower(layers: { from: number; to: number; size: number }[], round: number): BufferGeometry {
  const outline: [number, number][] = [];
  for (let corner = 0; corner < 4; corner++) {
    const [cx, cz] = [[1, 1], [-1, 1], [-1, -1], [1, -1]][corner].map((v) => v * (1 - round));
    for (let k = 0; k <= 4; k++) {
      const a = ((corner + k / 4) * Math.PI) / 2;
      outline.push([cx + Math.cos(a) * round, cz + Math.sin(a) * round]);
    }
  }
  const n = outline.length;
  const along = [0];
  for (let i = 0; i < n; i++) along.push(along[i] + Math.hypot(outline[(i + 1) % n][0] - outline[i][0], outline[(i + 1) % n][1] - outline[i][1]));
  const position: number[] = [];
  const normal: number[] = [];
  const wall: number[] = [];
  const index: number[] = [];
  for (const { from, to, size } of layers) {
    let at = position.length / 3;
    for (let i = 0; i <= n; i++) {
      const [x, z] = outline[i % n];
      // Straight out from the corner's own centre, so flat sides stay flat.
      const nx = Math.abs(x) > 1 - round + 1e-6 ? x - Math.sign(x) * (1 - round) : 0;
      const nz = Math.abs(z) > 1 - round + 1e-6 ? z - Math.sign(z) * (1 - round) : 0;
      const d = Math.hypot(nx, nz) || 1;
      for (const y of [from, to]) {
        position.push(x * size, y, z * size);
        normal.push(nx / d, 0, nz / d);
        wall.push(along[i] / along[n], y);
      }
      if (i < n) index.push(at, at + 1, at + 2, at + 1, at + 3, at + 2), (at += 2);
    }
    const middle = position.length / 3;
    position.push(0, to, 0);
    normal.push(0, 1, 0);
    wall.push(-1, -1);
    for (let i = 0; i <= n; i++) {
      position.push(outline[i % n][0] * size, to, outline[i % n][1] * size);
      normal.push(0, 1, 0);
      wall.push(-1, -1);
      if (i < n) index.push(middle, middle + i + 2, middle + i + 1);
    }
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(new Float32Array(position), 3));
  g.setAttribute('normal', new BufferAttribute(new Float32Array(normal), 3));
  g.setAttribute('wall', new BufferAttribute(new Float32Array(wall), 2));
  g.setIndex(index);
  return g;
}

const KINDS = [
  () => tower([{ from: 0, to: 0.74, size: 1 }, { from: 0.74, to: 0.93, size: 0.74 }, { from: 0.93, to: 1, size: 0.42 }], 0.16),
  () => tower([{ from: 0, to: 0.97, size: 1 }, { from: 0.965, to: 1, size: 0.86 }], 0.34),
  () => tower([{ from: 0, to: 0.86, size: 1 }, { from: 0.86, to: 1, size: 0.62 }], 0.97),
  // Flat-topped, to carry the road.
  () => tower([{ from: 0, to: 1, size: 1 }], 0.06),
];

/** Walls with rows of windows worked out in the shader: glass by day, about half of them lit at dusk. */
function facade() {
  const material = new MeshStandardMaterial({ roughness: 0.8 });
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec2 wall;\nvarying vec2 vPane;\nvarying vec2 vUp;\nvarying float vSeed;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        vec3 size = vec3(length(instanceMatrix[0].xyz), length(instanceMatrix[1].xyz), length(instanceMatrix[2].xyz));
        vPane = vec2(wall.x * floor((size.x + size.z) * 4.0 / 3.1 + 0.5), wall.y * size.y / 3.5);
        vUp = vec2(wall.x, wall.y * size.y);
        vSeed = fract(instanceMatrix[3].x * 0.137 + instanceMatrix[3].z * 0.219) * 57.0;`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
        varying vec2 vPane;
        varying vec2 vUp;
        varying float vSeed;
        float pick(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        float pane = 0.0;
        vec3 lamplight = vec3(0.0);
        if (vUp.x > -0.5) {
          vec2 cell = floor(vPane);
          vec2 at = fract(vPane);
          vec2 soft = fwidth(vPane) + 1e-4;
          vec2 hole = smoothstep(vec2(0.24, 0.24) - soft, vec2(0.24, 0.24) + soft, at) * (1.0 - smoothstep(vec2(0.76, 0.84) - soft, vec2(0.76, 0.84) + soft, at));
          // Too small to draw one by one: settle on the average instead of shimmering.
          float far = clamp(max(soft.x, soft.y) * 1.6 - 0.25, 0.0, 1.0);
          pane = mix(hole.x * hole.y, 0.4, far);
          float chance = pick(cell + vSeed);
          vec3 glow = mix(vec3(1.0, 0.4, 0.09), vec3(1.0, 0.58, 0.22), pick(cell + 3.7 + vSeed));
          float lit = mix(step(0.6, chance) * (0.35 + chance * 0.6), 0.34, far);
          // Shops at street level, one wide bright window each.
          float street = 1.0 - smoothstep(3.6, 3.7, vUp.y);
          float shop = pick(vec2(floor(vPane.x / 2.0), vSeed));
          pane = mix(pane, smoothstep(0.5, 0.6, vUp.y) * step(0.06, fract(vPane.x / 2.0)), street);
          lit = mix(lit, (0.2 + shop * 0.55) * (0.65 + 0.35 * smoothstep(0.4, 3.4, vUp.y)), street);
          glow = mix(glow, mix(vec3(1.0, 0.55, 0.22), vec3(0.55, 0.85, 0.8), step(0.8, shop)), street);
          lamplight = glow * lit * pane;
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.13, 0.17, 0.22), pane * 0.85);
          diffuseColor.rgb *= 1.0 - 0.25 * smoothstep(0.93, 1.0, at.y) * (1.0 - far); // floor lines
        } else diffuseColor.rgb *= 0.72;`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(roughnessFactor, 0.14, pane);')
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += lamplight * 0.8;');
  };
  return material;
}

const WALLS = ['#e9dccb', '#dcc2a2', '#c98f6f', '#d9a79a', '#b9b3ae', '#8fa7a4', '#efe6da', '#b9806a'];

const crane = () =>
  merge([
    ...[[-1, -1], [1, -1], [-1, 1], [1, 1]].map(([x, z]) => paint(props.pipe([[x * 5, 0, z * 5], [x * 3.4, 22, z * 2]], 0.6, 8, 4), palette.coral)),
    paint(new BoxGeometry(12, 1.2, 1).translate(0, 9, -4.2), palette.coral), paint(new BoxGeometry(12, 1.2, 1).translate(0, 9, 4.2), palette.coral),
    paint(new RoundedBoxGeometry(8, 3.4, 6, 3, 0.8).translate(0, 23, 0), palette.white),
    paint(new BoxGeometry(2, 1.8, 44).translate(0, 25.6, -11), palette.coral), paint(props.pipe([[0, 26, 8], [0, 36, 2], [0, 26.6, -31]], 0.22, 6, 12), palette.metal),
    paint(new CylinderGeometry(0.12, 0.12, 13, 5).translate(0, 19, -26), palette.dark), paint(new RoundedBoxGeometry(2.8, 2.6, 6.4, 2, 0.2).translate(0, 11.4, -26), '#3a9c98'),
  ]);

const ferry = () => {
  const hull = new CapsuleGeometry(4.4, 24, 8, 20).rotateX(Math.PI / 2).scale(1, 0.62, 1);
  return {
    body: merge([
      paint(hull.translate(0, 1.4, 0), palette.white), paint(new TorusGeometry(4.5, 0.4, 6, 24).scale(1, 0.62, 1).translate(0, 1.4, 6), palette.coral),
      paint(new RoundedBoxGeometry(6.6, 2.6, 19, 3, 1).translate(0, 5, 1), '#efe3d0'), paint(new RoundedBoxGeometry(5, 2.2, 10, 3, 0.9).translate(0, 7.2, -1), palette.white),
      paint(new CylinderGeometry(0.8, 1, 2.6, 14).translate(0, 9.2, 3), palette.coral), paint(new CylinderGeometry(0.07, 0.07, 4, 5).translate(0, 10, -4), palette.metal),
    ]),
    light: merge([
      ...[-1, 1].flatMap((s) => [paint(new BoxGeometry(0.1, 0.8, 16).translate(s * 3.32, 5.1, 1), '#ffd9a0', 1.1), paint(new BoxGeometry(0.1, 0.7, 7.6).translate(s * 2.52, 7.4, -1), '#ffd9a0', 1.1)]),
      paint(new SphereGeometry(0.25, 8, 6).translate(0, 12, -4), palette.coral, 1.8),
    ]),
  };
};

/** Everything that stands in Lantern Bay besides the road itself. */
/** `lamps` are the street lamps' posts and heads, a copy of each per `track.lamps`. */
export function createCity(track: Track): { group: Group; lamps: InstancedMesh[] } {
  const group = new Group();
  const random = seeded(64);
  const m = new Matrix4();
  const q = new Quaternion();
  const solid = (g: BufferGeometry, options = {}) => {
    const mesh = new Mesh(g, toy(options));
    mesh.castShadow = mesh.receiveShadow = true;
    group.add(mesh);
    return mesh;
  };
  const light = (g: BufferGeometry) => {
    const mesh = glows(new Mesh(g, new MeshBasicMaterial({ vertexColors: true })));
    group.add(mesh);
    return mesh;
  };

  const walls = facade();
  const tint = new Color();
  const shapes = KINDS.map((shape) => shape());
  // By city block, so those out of sight or out of the sun's reach are skipped.
  const blocks = new Map<string, Building[]>();
  for (const b of track.buildings) {
    const key = `${b.kind} ${Math.floor(b.x / BLOCK)} ${Math.floor(b.z / BLOCK)}`;
    blocks.set(key, [...(blocks.get(key) ?? []), b]);
  }
  for (const list of blocks.values()) {
    const mesh = new InstancedMesh(shapes[list[0].kind], walls, list.length);
    list.forEach((b, i) => {
      // Rooted a little below the lowest corner of its ground.
      mesh.setMatrixAt(i, m.compose(new Vector3(b.x, b.y - 0.6, b.z), q.setFromAxisAngle(UP, b.turn), new Vector3(b.hx, b.height + 0.6, b.hz)));
      mesh.setColorAt(i, tint.set(WALLS[Math.floor(random() * WALLS.length)]));
    });
    mesh.computeBoundingSphere();
    mesh.castShadow = mesh.receiveShadow = true;
    group.add(mesh);
  }

  // Roofs: tanks and masts, with a warning light on the tallest.
  const roof: BufferGeometry[] = [];
  const beacons: BufferGeometry[] = [];
  for (const b of track.buildings) {
    const top = b.y + b.height;
    if (b.height > 42) {
      roof.push(paint(new CylinderGeometry(0.12, 0.3, 9, 6).translate(b.x, top + 4.3, b.z), palette.metal));
      beacons.push(paint(new SphereGeometry(0.42, 8, 6).translate(b.x, top + 9, b.z), palette.coral, 1.9));
    } else if (b.kind < 2) roof.push(paint(new CylinderGeometry(1.1, 1.1, 2, 12).translate(b.x + b.hx * 0.15, top + 0.8, b.z), palette.metal));
  }
  solid(merge(roof), { roughness: 0.6 });

  // Signs on street fronts.
  const names = ['Salt & Volt', 'Tide Café', 'Hover Ferry', 'Night Market', 'Coral Radio', 'Bay Noodles', 'Lantern Hotel', 'Drift Club'];
  const colors = ['#1d8f8c', '#e8543f', '#2f5f8f', '#b8602f'];
  const front = (b: Building, i: number) => {
    const w = Math.min(b.hx * 1.5, 11);
    const mesh = new Mesh(new PlaneGeometry(w, w / 4.6), props.sign(names[i % names.length].toUpperCase(), 4.6, 1, colors[i % colors.length]));
    const out = b.hz + 0.12;
    mesh.position.set(b.x - Math.sin(b.turn) * out, b.y + 5.2 + (i % 2) * 3.4, b.z - Math.cos(b.turn) * out);
    mesh.rotation.y = b.turn + Math.PI;
    group.add(mesh);
  };
  track.buildings.filter((b) => b.kind < 2 && b.hz < 12.1 && b.hx > 7.5).slice(0, 130).filter((_, i) => i % 7 === 0).forEach(front);

  // Street lamps.
  const post = merge([
    paint(new CylinderGeometry(0.09, 0.15, ARM.up, 8).translate(0, ARM.up / 2, 0), palette.dark), paint(new CylinderGeometry(0.24, 0.3, 0.7, 10).translate(0, 0.3, 0), palette.dark),
    paint(props.pipe([[0, ARM.up - 0.1, 0], [0, ARM.up + 0.35, -0.7], [0, ARM.up + 0.2, -ARM.out]], 0.07, 6, 10), palette.dark),
    paint(new CylinderGeometry(0.14, 0.44, 0.3, 14).translate(0, ARM.up + 0.1, -ARM.out), palette.white),
  ]);
  const posts = new InstancedMesh(post, toy({ roughness: 0.5 }), track.lamps.length);
  const heads = glows(new InstancedMesh(new SphereGeometry(0.33, 12, 8).scale(1, 0.72, 1).translate(0, ARM.up - 0.1, -ARM.out), new MeshBasicMaterial({ color: color(LAMP).multiplyScalar(1.7) }), track.lamps.length));
  track.lamps.forEach((l, i) => {
    m.compose(new Vector3(l.x, l.y, l.z), q.setFromAxisAngle(UP, l.turn), new Vector3(1, 1, 1));
    posts.setMatrixAt(i, m);
    heads.setMatrixAt(i, m);
  });
  posts.frustumCulled = heads.frustumCulled = false;
  group.add(posts, heads);

  // Pillars under the highway, and light bars on the tunnel roof.
  const r = track.main;
  const pillars: BufferGeometry[] = [];
  for (let i = 0; i < r.count; i += 13) {
    if (!r.pier[i] || r.gap[i] || r.section[i] === 'docks' || r.section[i] === 'rooftop') continue;
    const land = Math.min(track.terrain(r.x[i], r.z[i]), r.y[i]) - 2;
    const top = r.y[i] - 1.2;
    if (top - land < 2.5) continue;
    pillars.push(paint(new CylinderGeometry(1.15, 1.35, top - land, 14).translate(r.x[i], (top + land) / 2, r.z[i]), '#cbbfb0'));
    pillars.push(paint(new RoundedBoxGeometry(r.half[i] * 1.7, 1.1, 2.6, 2, 0.3).rotateY(Math.atan2(-r.dx[i], -r.dz[i])).translate(r.x[i], top - 0.4, r.z[i]), '#cbbfb0'));
  }
  solid(merge(pillars), { roughness: 0.85 });
  for (let i = 0; i < r.count; i++) {
    if (r.roof[i] && i % 7 === 0) beacons.push(paint(new BoxGeometry(0.5, 0.16, 5).rotateY(Math.atan2(-r.dx[i], -r.dz[i])).translate(r.x[i], r.y[i] + 7.6, r.z[i]), (i / 7) % 4 < 1 ? palette.cyan : LAMP, 1.4));
  }
  light(merge(beacons));

  // The harbour: cranes on the far docks, ferries at anchor.
  const S = 1.4;
  for (const [x, z, turn] of [[-318, 120, 1.2], [-322, 182, 1.7]]) {
    const mesh = solid(crane(), { roughness: 0.6 });
    mesh.position.set(x * S, 0, z * S);
    mesh.rotation.y = turn;
  }
  const { body, light: windows } = ferry();
  for (const [x, z, turn] of [[-30, 262, 1.4], [110, 270, 1.75], [-170, 286, 0.5], [-62, -330, 0.1]]) {
    const parts = [solid(body, { roughness: 0.45 }), light(windows)];
    for (const mesh of parts) {
      mesh.position.set(x * S, 0, z * S);
      mesh.rotation.y = turn;
      mesh.scale.setScalar(1.25);
    }
  }
  return { group, lamps: [posts, heads] };
}
