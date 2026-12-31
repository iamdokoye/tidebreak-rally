import {
  AdditiveBlending, BoxGeometry, BufferAttribute, BufferGeometry, Color, CylinderGeometry, DoubleSide, Group, IcosahedronGeometry, InstancedMesh, Matrix4, Mesh, MeshBasicMaterial,
  Points, Quaternion, RingGeometry, ShaderMaterial, SphereGeometry, Sprite, SpriteMaterial, TorusGeometry, Vector3, type PerspectiveCamera,
} from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { lerp, seeded } from '../core/math';
import { SWING, type Track } from '../track/track';
import type { Breakage } from '../race/breakage';
import { grounded, lump, merge, paint } from './geometry';
import type { CaveLight } from './ground';
import { glows, toy } from './materials';
import { color, palette } from './palette';
import { pipe } from './props';
import { blobTexture } from './textures';
import type { Theme } from './themes';

const HOT = '#ff7a2a';

// ---- Lava -------------------------------------------------------------------

/** One clock and one haze for all of it, whatever it is poured into. */
const shared = { time: { value: 0 }, haze: { value: new Color() } };

/** Dark crust drifting over molten rock, with the cracks between the plates glowing. `flow` is how fast it runs along `uv.y`. */
export function lavaMaterial(theme: Theme, flow = 0) {
  shared.haze.value.set(theme.sky.haze);
  return new ShaderMaterial({
    side: DoubleSide,
    uniforms: { ...shared, flow: { value: flow } },
    vertexShader: /* glsl */ `
      attribute float edge; varying vec3 vWorld; varying vec2 vUv; varying float vEdge;
      void main() {
        vec4 w = modelMatrix * vec4(position, 1.0);
        vWorld = w.xyz; vUv = uv; vEdge = edge;
        gl_Position = projectionMatrix * viewMatrix * w;
      }`,
    fragmentShader: /* glsl */ `
      uniform float time, flow; uniform vec3 haze;
      varying vec3 vWorld; varying vec2 vUv; varying float vEdge;
      vec2 spot(vec2 p) { return fract(sin(vec2(dot(p, vec2(127.1, 311.7)), dot(p, vec2(269.5, 183.3)))) * 43758.5); }
      /** Distance to the nearest crack between plates. */
      float crack(vec2 p) {
        vec2 cell = floor(p), f = p - cell;
        float a = 9.0, b = 9.0;
        for (int x = -1; x <= 1; x++) for (int y = -1; y <= 1; y++) {
          vec2 g = vec2(x, y), o = spot(cell + g);
          vec2 r = g + 0.5 + 0.38 * sin(time * 0.35 + 6.28 * o) - f;
          float d = dot(r, r);
          if (d < a) { b = a; a = d; } else if (d < b) b = d;
        }
        return sqrt(b) - sqrt(a);
      }
      void main() {
        vec2 p = flow > 0.0 ? vec2(vUv.x, vUv.y - time * flow) * 0.34 : vWorld.xz * 0.16 + vec2(time * 0.03, time * 0.02);
        p += 0.35 * vec2(sin(p.y * 1.7 + time * 0.3), sin(p.x * 1.9 - time * 0.25));
        float dist = length(cameraPosition - vWorld);
        float far = smoothstep(40.0, 190.0, dist); // plates blur together
        float seam = 1.0 - smoothstep(0.0, 0.2, crack(p));
        float vein = 1.0 - smoothstep(0.0, 0.14, crack(p * 2.7 + 7.0));
        float slow = 0.5 + 0.5 * sin(p.x * 0.7 + time * 0.4) * sin(p.y * 0.6 - time * 0.3);
        float heat = mix(seam * (0.45 + 0.6 * slow) + vein * 0.3 * slow * slow + smoothstep(0.55, 1.0, slow) * 0.55, 0.2 + slow * 0.5, far * 0.8) + flow * 0.05;
        heat = clamp(heat + vEdge * 0.5, 0.0, 1.0);
        vec3 c = mix(vec3(0.07, 0.022, 0.02), vec3(1.0, 0.13, 0.015), smoothstep(0.06, 0.5, heat));
        c = mix(c, vec3(1.9, 0.72, 0.14), smoothstep(0.45, 1.0, heat));
        gl_FragColor = vec4(mix(c, haze, smoothstep(${theme.fog.near.toFixed(1)}, ${theme.fog.far.toFixed(1)}, dist) * 0.7), 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
}

/** Lakes and running streams. The channels that open and close are in `Tide`. */
export function createLava(track: Track, theme: Theme) {
  const group = new Group();
  const still = lavaMaterial(theme);
  for (const lake of track.lakes) {
    const g = new RingGeometry(0.01, lake.radius + 4, 56, 8).rotateX(-Math.PI / 2);
    const p = g.attributes.position;
    g.setAttribute('edge', new BufferAttribute(Float32Array.from({ length: p.count }, (_, i) => Math.max(0, Math.hypot(p.getX(i), p.getZ(i)) / lake.radius - 0.82) * 2.5), 1));
    const mesh = glows(new Mesh(g, still));
    mesh.position.set(lake.x, lake.level, lake.z);
    group.add(mesh);
  }
  const running = lavaMaterial(theme, 2.2);
  const ACROSS = 6;
  for (const { points, width } of track.streams) {
    // Even steps along the line, laid on the land, narrowing to nothing at the far end.
    const line: [number, number][] = [];
    points.forEach(([bx, bz], i) => {
      if (!i) return;
      const [ax, az] = points[i - 1];
      const n = Math.ceil(Math.hypot(bx - ax, bz - az) / 2.5);
      for (let k = i === 1 ? 0 : 1; k <= n; k++) line.push([lerp(ax, bx, k / n), lerp(az, bz, k / n)]);
    });
    for (let pass = 0; pass < 3; pass++) for (let i = 2; i < line.length - 2; i++) line[i] = [0, 1].map((k) => (line[i - 2][k] + line[i - 1][k] + line[i][k] + line[i + 1][k] + line[i + 2][k]) / 5) as [number, number];
    const position: number[] = [];
    const uv: number[] = [];
    const edge: number[] = [];
    const index: number[] = [];
    line.forEach(([x, z], i) => {
      const [a, b] = [line[Math.max(0, i - 1)], line[Math.min(line.length - 1, i + 1)]];
      const long = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
      const [dx, dz] = [(b[0] - a[0]) / long, (b[1] - a[1]) / long];
      const half = width * (0.85 + 0.25 * Math.sin(i * 0.37)) * Math.min(1, (line.length - i) / 9);
      // Level across, so it lies in the slope instead of climbing its sides.
      const middle = track.terrain(x, z);
      for (let k = 0; k <= ACROSS; k++) {
        const v = ((k / ACROSS) * 2 - 1) * half;
        const [px, pz] = [x - dz * v, z + dx * v];
        position.push(px, Math.max(track.terrain(px, pz) + 0.1, middle + 0.22 - 0.12 * (v / width) ** 2), pz);
        uv.push(v, i * 2.5);
        edge.push(Math.max(0, Math.abs((k / ACROSS) * 2 - 1) - 0.6));
        if (i && k) {
          const c = i * (ACROSS + 1) + k;
          index.push(c - ACROSS - 2, c - ACROSS - 1, c - 1, c - ACROSS - 1, c, c - 1);
        }
      }
    });
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(new Float32Array(position), 3));
    g.setAttribute('uv', new BufferAttribute(new Float32Array(uv), 2));
    g.setAttribute('edge', new BufferAttribute(new Float32Array(edge), 1));
    g.setIndex(index);
    group.add(glows(new Mesh(g, running)));
  }
  return group;
}

// ---- Rock and iron ------------------------------------------------------------

/** Six-sided columns packed together, broken off at different heights. */
const columns = (detailed: boolean) => {
  const random = seeded(17);
  const parts: BufferGeometry[] = [];
  const step = detailed ? 0.62 : 1.05;
  const reach = detailed ? 3 : 2;
  for (let a = -reach; a <= reach; a++) {
    for (let b = -reach; b <= reach; b++) {
      const x = (a + b / 2) * step * 1.02;
      const z = b * step * 0.88;
      const d = Math.hypot(x, z);
      if (d > 1.72) continue;
      const tall = Math.max(0.5, 3.9 - d * 1.35 + (random() - 0.5) * 1.5);
      const column = new CylinderGeometry(step * 0.57, step * 0.6, tall + 1, 6, 1).translate(x + (random() - 0.5) * 0.05, tall / 2 - 0.5, z);
      parts.push(grounded(paint(column, ['#57494f', '#4a3f47', '#665659', '#3f363f'][Math.floor(random() * 4)]), -0.2, 1.6, 0.45));
      if (detailed) parts.push(paint(new CylinderGeometry(step * 0.5, step * 0.56, 0.07, 6).translate(x, tall + 0.02, z), '#85736f'));
    }
  }
  return merge(parts);
};

/** What is left of a tree. */
const snag = () => {
  const branch = (points: [number, number, number][], r: number, tint: string) => grounded(paint(pipe(points, r, 5, 7), tint), 0, 1.5, 0.5);
  return merge([
    branch([[0, -0.3, 0], [0.12, 1.4, 0.05], [-0.1, 2.9, 0], [0.18, 4.3, 0.1]], 0.2, '#3b3133'),
    branch([[0.05, 1.9, 0], [0.75, 2.7, 0.2], [1.05, 3.7, 0.1]], 0.1, '#443839'), branch([[-0.05, 2.5, 0], [-0.8, 3.1, -0.3], [-1, 4, -0.5]], 0.09, '#3b3133'),
    branch([[0, 3.1, 0], [0.3, 3.8, -0.6], [0.2, 4.5, -0.9]], 0.07, '#4f4141'), branch([[0.7, 2.65, 0.18], [1.2, 2.9, 0.6]], 0.05, '#4f4141'),
    paint(new SphereGeometry(0.09, 6, 5).translate(0.13, 0.9, -0.17), HOT, 1.6), paint(new SphereGeometry(0.06, 6, 5).translate(0.02, 1.7, -0.17), HOT, 1.6),
  ]);
};

/** Bars of metal stacked crosswise, the top ones still hot. */
const ingots = () => {
  const parts: BufferGeometry[] = [];
  for (let layer = 0; layer < 3; layer++) {
    for (let k = 0; k < 3; k++) {
      const bar = new BoxGeometry(0.4, 0.26, 1.35).translate((k - 1) * 0.46, 0, 0).rotateY(layer % 2 ? Math.PI / 2 : 0.06).translate(0, 0.14 + layer * 0.28, 0);
      parts.push(layer === 2 ? paint(bar, ['#ff8a3a', '#ffb04a', '#e85a2a'][k], 1.5) : paint(bar, layer ? palette.steel : '#5d5a66'));
    }
  }
  return merge(parts);
};

/** A cart heaped with coal. */
const coal = () => {
  const random = seeded(8);
  const parts = [paint(new RoundedBoxGeometry(1.3, 0.62, 1.7, 2, 0.06).translate(0, 0.72, 0), '#6d4a3a'), ...[-0.62, 0, 0.62].map((z) => paint(new BoxGeometry(1.38, 0.66, 0.09).translate(0, 0.72, z), '#3c3238'))];
  for (const x of [-0.6, 0.6]) for (const z of [-0.5, 0.5]) parts.push(paint(new CylinderGeometry(0.3, 0.3, 0.12, 12).rotateZ(Math.PI / 2).translate(x, 0.3, z), '#2e2930'));
  for (let k = 0; k < 14; k++) parts.push(paint(new IcosahedronGeometry(0.2 + random() * 0.12, 0).translate((random() - 0.5) * 0.9, 1.05 + random() * 0.22, (random() - 0.5) * 1.3), k % 5 ? '#241f27' : '#ff6a2a', k % 5 ? 1 : 1.5));
  return merge(parts);
};

/** A workshop of black stone, open at the front on its furnace. Faces -Z and stands on a footing. */
function smithy(kind: number, detailed = true): BufferGeometry {
  const parts: BufferGeometry[] = [];
  const box = (w: number, h: number, d: number, x: number, y: number, z: number, tint: string, r = 0.05) => parts.push(paint((detailed && w * h > 0.5 ? new RoundedBoxGeometry(w, h, d, 1, r) : new BoxGeometry(w, h, d)).translate(x, y, z), tint));
  const stone = (w: number, h: number, d: number, x: number, y: number, z: number, tint = '#7a6a6a') => parts.push(grounded(paint((detailed ? new RoundedBoxGeometry(w, h, d, 3, 0.22) : new BoxGeometry(w, h, d, 1, 3, 1)).translate(x, y + h / 2, z), tint), y, y + 2, 0.55));
  const lit = (w: number, h: number, x: number, y: number, z: number, power = 1.7) => parts.push(paint(new BoxGeometry(w, h, 0.12).translate(x, y, z), '#ff8a36', power));
  const front = -4;
  parts.push(grounded(paint(new RoundedBoxGeometry(9, 4.4, 8.2, 2, 0.15).translate(0, -1.9, 0), '#5b4d50'), -2.5, 0.3, 0.5));
  // Back and sides, then the pillars of the open front.
  stone(8.6, 4.8, 5, 0, 0.1, 1.4);
  for (const x of [-4, -0.6, 4]) stone(0.9, 4.6, 1, x, 0.1, front + 0.6, '#8d7b78');
  box(9.2, 0.55, 1.2, 0, 4.7, front + 0.6, '#4b3a38');
  // The furnace mouth and its light on the floor.
  stone(3, 2.9, 1.1, 1.7, 0.1, -1.4, '#5c4c50');
  lit(1.7, 1.3, 1.7, 1.25, -1.98, 2);
  box(2.1, 0.22, 0.35, 1.7, 2.05, -2, '#3a3036');
  parts.push(paint(new BoxGeometry(3, 0.04, 1.9).translate(1.7, 0.32, -3), '#c4562c', 0.9));
  for (const s of [-1, 1]) for (const z of [0.4, 2.6]) parts.push(paint(new BoxGeometry(0.2, 1.15, 0.95).translate(s * 4.33, 2.6, z), '#ffae5c', 1.5));
  if (detailed) {
    // Anvil, tongs on the wall, a quenching tub.
    box(0.5, 0.55, 0.5, -2.4, 0.55, -2.6, '#5a4236');
    box(1.15, 0.26, 0.42, -2.4, 0.98, -2.6, '#4c4c58');
    parts.push(paint(new CylinderGeometry(0.03, 0.17, 0.5, 8).rotateZ(Math.PI / 2).translate(-3.2, 1, -2.6), '#4c4c58'));
    parts.push(paint(new CylinderGeometry(0.5, 0.44, 0.75, 12).translate(-3.3, 0.62, -3.6), '#6d4a3a'), paint(new CylinderGeometry(0.43, 0.43, 0.04, 12).translate(-3.3, 1, -3.6), '#4a8f96'));
    for (const x of [-3.1, -2.7, -2.3, -1.9]) box(0.07, 1.1, 0.07, x, 2.5, -1.16, '#3a3036');
    // Windows round the sides, where the road sees them.
    for (const s of [-1, 1]) for (const z of [0.4, 2.6]) {
      box(0.16, 1.5, 1.3, s * 4.32, 2.6, z, '#8d7b78');
      box(0.24, 1.2, 0.08, s * 4.34, 2.6, z, '#3a3036');
    }
  }
  const roof = (w: number, d: number, y: number, z: number, pitch: number, tint: string) => {
    const slope = (d / 2 + 0.6) / Math.cos(pitch);
    for (const s of [-1, 1]) {
      const [my, mz] = [y + (slope / 2) * Math.sin(pitch), z + s * (d / 4 + 0.2)];
      parts.push(paint(new BoxGeometry(w + 0.7, 0.2, slope).rotateX(s * pitch).translate(0, my, mz), tint));
      if (detailed) for (let k = 0; k <= 8; k++) parts.push(paint(new BoxGeometry(0.14, 0.12, slope).rotateX(s * pitch).translate((k / 8 - 0.5) * (w + 0.4), my + 0.14, mz), '#3b3138'));
    }
    parts.push(paint(new CylinderGeometry(0.2, 0.2, w + 0.9, 7).rotateZ(Math.PI / 2).translate(0, y + slope * Math.sin(pitch), z), '#3b3138'));
  };
  const chimney = (x: number, z: number, h: number) => {
    stone(1.7, h, 1.7, x, 4, z, '#6a5a5c');
    box(2, 0.4, 2, x, 4 + h, z, '#8d7b78');
    parts.push(paint(new CylinderGeometry(0.62, 0.62, 0.5, 10).translate(x, 4.35 + h, z), HOT, 1.7));
  };
  if (kind === 0) {
    roof(8.8, 8, 4.9, 0, 0.5, '#5d4246');
    chimney(2.4, 1.8, 5.6);
  } else {
    // A second floor over the back, with a flat iron roof below it.
    box(9.2, 0.3, 4, 0, 5.1, -2.2, '#4d3f45');
    stone(6.6, 3.4, 4.6, 0.8, 4.8, 1.6, '#8a7470');
    for (const x of [-1, 0.9, 2.8]) {
      box(1.2, 1.5, 0.14, x, 6.6, -0.72, '#4b3a38');
      lit(0.85, 1.15, x, 6.6, -0.76, 1.5);
    }
    box(7.4, 0.35, 5.4, 0.8, 8.3, 1.6, '#5d4246');
    chimney(-3.1, 2.2, 6.4);
  }
  return merge(parts);
}

/** For `STANDS`, which says what each field means. */
export const volcanoStands = {
  smithy0: { near: () => smithy(0), far: () => smithy(0, false) }, smithy1: { near: () => smithy(1), far: () => smithy(1, false) },
  columns: { near: () => columns(true), far: () => columns(false) }, snag: { near: snag, reach: 0.7 }, ingots: { near: ingots, reach: 170 }, coal: { near: coal, reach: 170 },
};

/** Molten rock showing through the walls of the lava tube, where its light comes from. */
export function createSeams(lights: CaveLight[]) {
  const mesh = glows(new InstancedMesh(lump(new IcosahedronGeometry(1, 2), 0.35, 1.8), new MeshBasicMaterial(), lights.length));
  lights.forEach((l, i) => {
    mesh.setMatrixAt(i, new Matrix4().makeRotationY(i * 1.7).multiply(new Matrix4().makeScale(0.45 + (i % 3) * 0.2, 0.7 + (i % 4) * 0.35, 0.45)).setPosition(l.x, l.y, l.z));
    mesh.setColorAt(i, l.tint.clone().multiplyScalar(1.7));
  });
  return mesh;
}

// ---- What moves ---------------------------------------------------------------

/** Red-hot foundry weights on chains, swinging across the road from gantries. */
export class Weights {
  readonly group = new Group();
  private swings: Group[] = [];
  /** How far each has been knocked along the road, and how fast. */
  private knocked: { angle: number; speed: number }[];
  private first: number;
  private along = new Quaternion();
  private across = new Quaternion();
  private side = new Vector3(1, 0, 0);
  private back = new Vector3(0, 0, 1);

  constructor(private track: Track) {
    this.first = track.breakables.length - track.movers.length;
    this.knocked = track.movers.map(() => ({ angle: 0, speed: 0 }));
    const m = track.main;
    const iron: BufferGeometry[] = [];
    const lights: BufferGeometry[] = [];
    const chain: BufferGeometry[] = [];
    for (let k = 0; k < 15; k++) chain.push(paint(new TorusGeometry(0.17, 0.05, 5, 9).scale(0.75, 1.25, 1).rotateY(k % 2 ? Math.PI / 2 : 0).translate(0, -0.3 - k * 0.42, 0), '#4a4550'));
    const low = -SWING.chain + 1.15;
    chain.push(
      paint(new CylinderGeometry(0.3, 0.75, 0.6, 12).translate(0, low + 1.2, 0), '#3f3a45'),
      paint(new SphereGeometry(1.12, 20, 14).translate(0, low, 0), '#4b3438'),
      ...[0, 1].map((k) => paint(new TorusGeometry(1.13, 0.1, 6, 26).rotateY(k * Math.PI / 2).translate(0, low, 0), '#2f2a33')),
    );
    const ball = merge(chain);
    const ring = merge([paint(new TorusGeometry(1.12, 0.17, 6, 28).rotateX(Math.PI / 2).translate(0, low, 0), HOT, 1.9), paint(new SphereGeometry(0.4, 12, 8).translate(0, low - 0.82, 0), HOT, 1.9)]);
    const metal = toy({ roughness: 0.55 });
    const glow = new MeshBasicMaterial({ vertexColors: true });
    for (const mover of track.movers) {
      const pose = track.poseAt(mover.s);
      const i = m.wrap(Math.round(mover.s / m.step));
      const wide = m.half[i] + 2.4;
      const place = (g: BufferGeometry) => g.rotateY(pose.heading).translate(pose.x, pose.y, pose.z);
      for (const s of [-1, 1]) {
        for (const z of [-0.9, 0.9]) iron.push(place(paint(pipe([[s * (wide + 0.9), -2, z * 1.7], [s * wide, SWING.top, z * 0.35]], 0.2, 6, 4), '#3c3540')));
        for (const y of [2, 4.6]) iron.push(place(paint(new BoxGeometry(0.16, 0.16, 2.4 - y * 0.26).translate(s * (wide + 0.65 - y * 0.08), y, 0), '#5d5560')));
        lights.push(place(paint(new SphereGeometry(0.24, 10, 8).translate(s * wide, SWING.top + 0.55, 0), HOT, 1.9)));
      }
      iron.push(place(paint(new BoxGeometry(wide * 2 + 1, 0.5, 0.6).translate(0, SWING.top + 0.1, 0), '#4a4149')), place(paint(new CylinderGeometry(0.5, 0.5, 0.9, 14).rotateX(Math.PI / 2).translate(0, SWING.top, 0), palette.steel)));
      const swing = new Group();
      const body = new Mesh(ball, metal);
      body.castShadow = true;
      swing.add(body, glows(new Mesh(ring, glow)));
      swing.position.set(pose.x, pose.y + SWING.top, pose.z);
      this.swings.push(swing);
      this.group.add(swing);
    }
    const frames = new Mesh(merge(iron), metal);
    frames.castShadow = frames.receiveShadow = true;
    this.group.add(frames, glows(new Mesh(merge(lights), glow)));
  }

  /** Knock one away along the road. */
  smash(k: number, v: { x: number; z: number }) {
    const i = k - this.first;
    if (i < 0) return;
    const { dx, dz } = this.track.poseAt(this.track.movers[i].s);
    this.knocked[i].speed = Math.max(-4.5, Math.min(4.5, (v.x * dx + v.z * dz) * 0.12));
  }

  update(_: PerspectiveCamera, __: number, dt: number, ___: Breakage | null) {
    const step = Math.min(dt, 0.05);
    this.track.movers.forEach((mover, i) => {
      const v = this.track.moverAt(mover);
      const knock = this.knocked[i];
      knock.speed += (-knock.angle * 3.1 - knock.speed * 1.1) * step;
      knock.angle += knock.speed * step;
      const { heading } = this.track.poseAt(mover.s);
      this.across.setFromAxisAngle(this.back, Math.asin(v / SWING.chain));
      this.along.setFromAxisAngle(this.side, knock.angle);
      this.swings[i].quaternion.setFromAxisAngle(this.up, heading).multiply(this.along).multiply(this.across);
    });
  }
  private up = new Vector3(0, 1, 0);
}

const SPARKS = 220;
const ROOM = [70, 26, 70];

/** Embers drifting past the camera, and smoke standing over the crater. */
export class Smoulder {
  readonly group = new Group();
  private embers: Points<BufferGeometry, ShaderMaterial>;
  private smoke: Sprite[] = [];

  constructor(private track: Track, theme: Theme) {
    const random = seeded(12);
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(Float32Array.from({ length: SPARKS * 3 }, () => random()), 3));
    // They live in a box around the camera, and come back in on the other side when they leave it.
    this.embers = glows(new Points(g, new ShaderMaterial({
      transparent: true, depthWrite: false, blending: AdditiveBlending,
      uniforms: { time: shared.time, eye: { value: new Vector3() }, size: { value: 1 } },
      vertexShader: /* glsl */ `
        uniform float time, size; uniform vec3 eye; varying float vHeat;
        void main() {
          vec3 room = vec3(${ROOM.map((r) => r.toFixed(1)).join(', ')});
          vec3 p = position * room + vec3(sin(time * 0.7 + position.y * 40.0) * 1.6 + time * 1.7, time * (0.9 + position.x * 1.5), cos(time * 0.6 + position.x * 40.0) * 1.6);
          p = mod(p - eye, room) - room * 0.5;
          float near = length(p);
          vHeat = (0.55 + 0.45 * sin(time * 5.0 + position.z * 90.0)) * smoothstep(1.5, 5.0, near) * smoothstep(34.0, 20.0, near);
          gl_Position = projectionMatrix * viewMatrix * vec4(p + eye, 1.0);
          gl_PointSize = size * (0.5 + position.z * 0.8) / gl_Position.w;
        }`,
      fragmentShader: /* glsl */ `
        varying float vHeat;
        void main() { float d = length(gl_PointCoord - 0.5); gl_FragColor = vec4(vec3(1.9, 0.62, 0.13) * vHeat * smoothstep(0.5, 0.1, d), 1.0); }`,
    })));
    this.embers.frustumCulled = false;
    this.group.add(this.embers);
    const [lake] = track.lakes;
    const map = blobTexture();
    for (let k = 0; k < 16; k++) {
      const puff = new Sprite(new SpriteMaterial({ map, color: color(theme.sky.shade), transparent: true, depthWrite: false, opacity: 0, fog: true }));
      puff.position.set(lake.x, lake.level, lake.z);
      puff.renderOrder = 3;
      this.smoke.push(puff);
      this.group.add(puff);
    }
  }

  relight(theme: Theme) {
    shared.haze.value.set(theme.sky.haze);
    for (const puff of this.smoke) puff.material.color.set(theme.sky.shade);
  }

  update(time: number, camera: PerspectiveCamera, amount: number) {
    shared.time.value = time;
    this.embers.material.uniforms.eye.value.copy(camera.position);
    this.embers.material.uniforms.size.value = (window.innerHeight * Math.min(window.devicePixelRatio, 1.5)) / 9;
    this.embers.geometry.setDrawRange(0, Math.round(SPARKS * amount));
    const [lake] = this.track.lakes;
    this.smoke.forEach((puff, k) => {
      const age = (time * 0.028 + k / this.smoke.length) % 1;
      const size = 34 + age * 150;
      // Leaning away with the wind as it climbs. Thin when you are inside it.
      puff.position.set(lake.x + Math.sin(k * 2.4) * 22 * (1 + age) + age * age * 190, lake.level + 26 + age * 250, lake.z + Math.cos(k * 1.7) * 22 * (1 + age) - age * 60);
      puff.scale.set(size, size * 0.8, 1);
      const near = Math.min(1, Math.max(0, (puff.position.distanceTo(camera.position) - size * 0.55) / 60));
      puff.material.opacity = 0.5 * Math.min(1, age * 7) * (1 - age) * near;
    });
  }
}
