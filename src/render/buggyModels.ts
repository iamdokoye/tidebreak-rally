import {
  CapsuleGeometry, CatmullRomCurve3, ConeGeometry, CylinderGeometry, ExtrudeGeometry, LatheGeometry, Shape, SphereGeometry, TorusGeometry, TubeGeometry, Vector2, Vector3,
  type BufferGeometry,
} from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { dimensions } from '../config';
import { bake, merge, paint } from './geometry';
import { palette } from './palette';
import { pipe as tube } from './props';

const box = (w: number, h: number, d: number, r: number, x: number, y: number, z: number) => new RoundedBoxGeometry(w, h, d, 4, r).translate(x, y, z);
const pipe = (points: [number, number, number][], radius = 0.055) => paint(tube(points, radius, 7, 20), palette.metal);
const both = (make: (side: number) => BufferGeometry | BufferGeometry[]) => [-1, 1].flatMap(make);

/** Rounded strip curving over the top of a wheel. */
function mudguard(width = 0.44, from = 0.14, to = 0.86) {
  const shape = new Shape();
  shape.absarc(0, 0, 0.67, Math.PI * from, Math.PI * to, false);
  shape.absarc(0, 0, 0.58, Math.PI * to, Math.PI * from, true);
  return new ExtrudeGeometry(shape, { depth: width, curveSegments: 12, bevelSize: 0.04, bevelThickness: 0.05, bevelSegments: 2 }).translate(0, 0, -width / 2).rotateY(Math.PI / 2);
}
const guards = (tint: string, width?: number) =>
  both((s) => [-1.25, 1.25].map((z) => paint(mudguard(width).translate(s * 0.98, -0.12, z), tint)));

const seat = (y = 0.42) => paint(box(0.58, 0.62, 0.2, 0.09, 0, y, 0.62), palette.dark);

export interface BuggyParts {
  body: BufferGeometry;
  /** Lamps and the battery core. */
  glow: BufferGeometry;
  brakes: BufferGeometry;
  /** Where the twin thrusters sit. */
  thrusters: { x: number; y: number; z: number };
  seatY: number;
}

const core = (y: number, z: number, scale = 1) => ({
  cell: paint(new CapsuleGeometry(0.13 * scale, 0.42 * scale, 5, 12).rotateZ(Math.PI / 2).translate(0, y, z), palette.cyan, 1.3),
  caps: both((s) => paint(new CylinderGeometry(0.17 * scale, 0.17 * scale, 0.1, 14).rotateZ(Math.PI / 2).translate(s * 0.24 * scale, y, z), palette.metal)),
});
const lamps = (x: number, y: number, z: number, r = 0.13) => both((s) => paint(new SphereGeometry(r, 12, 8).scale(1, 1, 0.5).translate(s * x, y, z), '#fff0c4', 1.5));
const nozzles = (x: number, y: number, z: number) => both((s) => paint(new CylinderGeometry(0.15, 0.11, 0.28, 14).rotateX(Math.PI / 2).translate(s * x, y, z - 0.12), palette.dark));

/** Four silhouettes on the same wheelbase: all-rounder, dart, truck and wedge. */
export function buggyParts(id: string, tint: string): BuggyParts {
  const W = palette.white;
  if (id === 'mantis') {
    // Bare frame, long needle nose, twin tail fins.
    const c = core(0.5, 1.1, 0.9);
    const nose = new ConeGeometry(0.44, 2.1, 18).rotateX(-Math.PI / 2).scale(1, 0.62, 1).translate(0, 0.04, -1.35);
    return {
      body: merge([
        paint(box(0.86, 0.32, 1.9, 0.15, 0, -0.04, 0.35), tint), paint(nose, tint), paint(box(0.2, 0.08, 1.3, 0.035, 0, 0.2, -0.85), W),
        paint(box(1.7, 0.08, 0.34, 0.035, 0, -0.1, -1.95), W), paint(box(0.7, 0.3, 0.7, 0.13, 0, 0.16, 1.15), W), seat(), ...c.caps, ...nozzles(0.22, 0.08, 1.75),
        ...both((s) => [
          paint(box(0.07, 0.72, 0.62, 0.03, 0, 0, 0).rotateX(-0.35).translate(s * 0.44, 0.72, 1.45), tint),
          pipe([[s * 0.4, 0.15, -0.6], [s * 0.36, 0.86, 0], [s * 0.3, 1.22, 0.5], [s * 0.34, 0.3, 1.4]], 0.045),
          pipe([[s * 0.42, 0, -0.5], [s * 0.66, -0.02, 0.1], [s * 0.42, 0, 0.8]], 0.06),
          ...[-1.25, 1.25].map((z) => paint(mudguard(0.26, 0.3, 0.7).translate(s * 0.98, -0.12, z), W)),
        ]),
        pipe([[-0.3, 1.22, 0.5], [0, 1.26, 0.5], [0.3, 1.22, 0.5]], 0.045),
      ]),
      glow: merge([...lamps(0.62, -0.02, -2.0, 0.1), c.cell]),
      brakes: merge(both((s) => box(0.09, 0.42, 0.07, 0.03, s * 0.44, 0.75, 1.76))),
      thrusters: { x: 0.22, y: 0.08, z: 1.78 }, seatY: 0,
    };
  }
  if (id === 'boulder') {
    // Tall slab-sided truck with a bull bar, roof rack and spare wheel.
    const c = core(0.62, 1.05, 1.15);
    return {
      body: merge([
        paint(box(1.36, 0.6, 3.1, 0.17, 0, 0.02, 0.02), tint), paint(box(1.24, 0.42, 1.05, 0.15, 0, 0.36, -1.0), tint), paint(box(1.3, 0.14, 1.1, 0.06, 0, 0.16, -1.0), W),
        paint(box(1.3, 0.5, 0.9, 0.14, 0, 0.36, 1.2), W), seat(0.52), ...c.caps, ...nozzles(0.42, 0.02, 1.72), ...guards(palette.dark, 0.52),
        ...both((s) => [
          pipe([[s * 0.6, 0.5, -0.45], [s * 0.58, 1.3, -0.2], [s * 0.58, 1.38, 0.75], [s * 0.6, 0.5, 0.95]], 0.075),
          pipe([[s * 0.5, -0.2, -1.75], [s * 0.5, 0.45, -1.85], [s * 0.3, 0.55, -1.82]], 0.07),
          paint(box(0.16, 0.14, 1.5, 0.06, s * 0.74, -0.22, 0.05), palette.metal),
        ]),
        ...[-0.2, 0.25, 0.7].map((z) => pipe([[-0.58, 1.34, z], [0, 1.4, z], [0.58, 1.34, z]], 0.06)),
        pipe([[-0.5, 0.2, -1.86], [0, 0.22, -1.9], [0.5, 0.2, -1.86]], 0.07),
        paint(new TorusGeometry(0.3, 0.15, 10, 20).translate(0, 0.62, 1.72), palette.rubber), paint(new CylinderGeometry(0.18, 0.18, 0.12, 14).rotateX(Math.PI / 2).translate(0, 0.62, 1.74), W),
        paint(new CylinderGeometry(0.08, 0.08, 0.9, 10).translate(0.72, 0.85, -0.5), palette.metal), paint(new SphereGeometry(0.13, 10, 8).translate(0.72, 1.32, -0.55), palette.metal),
      ]),
      glow: merge([...lamps(0.42, 0.36, -1.54, 0.16), ...[-0.4, 0, 0.4].map((x) => paint(new SphereGeometry(0.09, 10, 7).translate(x, 1.42, -0.28), '#fff0c4', 1.4)), c.cell]),
      brakes: merge(both((s) => box(0.2, 0.2, 0.08, 0.035, s * 0.5, 0.38, 1.66))),
      thrusters: { x: 0.42, y: 0.02, z: 1.76 }, seatY: 0.12,
    };
  }
  if (id === 'skate') {
    // A flat wedge with a halo hoop and a huge rear wing.
    const c = core(0.32, 1.05);
    const wedge = new Shape();
    wedge.moveTo(-1.95, -0.2);
    wedge.lineTo(-1.9, -0.1);
    wedge.lineTo(-0.3, 0.2);
    wedge.lineTo(1.5, 0.26);
    wedge.lineTo(1.62, -0.2);
    const body = new ExtrudeGeometry(wedge, { depth: 1.24, bevelSize: 0.06, bevelThickness: 0.07, bevelSegments: 3 }).translate(0, 0, -0.62).rotateY(-Math.PI / 2);
    return {
      body: merge([
        paint(body, tint), paint(box(0.3, 0.05, 1.5, 0.02, 0, 0.13, -1.05).rotateX(-0.0), W), seat(0.36), ...c.caps, ...nozzles(0.34, 0, 1.75),
        paint(box(1.95, 0.08, 0.55, 0.035, 0, 0.86, 1.62), W), paint(box(1.85, 0.07, 0.5, 0.03, 0, -0.18, -1.78), W),
        ...both((s) => [
          paint(box(0.08, 0.62, 0.6, 0.035, s * 0.9, 0.6, 1.6), tint),
          paint(box(0.44, 0.2, 1.4, 0.09, s * 0.78, -0.02, 0.05), W),
          ...[-1.25, 1.25].map((z) => paint(mudguard(0.5, 0.2, 0.8).translate(s * 0.98, -0.14, z), tint)),
          pipe([[s * 0.42, 0.2, -0.35], [s * 0.36, 0.95, 0.15], [s * 0.34, 1.08, 0.55], [s * 0.36, 0.2, 1.2]], 0.06),
        ]),
        pipe([[-0.36, 0.95, 0.15], [0, 1.0, 0.1], [0.36, 0.95, 0.15]], 0.06), pipe([[-0.34, 1.08, 0.55], [0, 1.12, 0.55], [0.34, 1.08, 0.55]], 0.05),
      ]),
      glow: merge([paint(box(1.1, 0.05, 0.06, 0.02, 0, -0.03, -1.93), '#fff0c4', 1.5), c.cell]),
      brakes: merge([box(1.5, 0.06, 0.06, 0.025, 0, 0.86, 1.91)]),
      thrusters: { x: 0.34, y: 0, z: 1.78 }, seatY: -0.06,
    };
  }
  // Skipper: the round, friendly all-rounder.
  const c = core(0.45, 1.14);
  return {
    body: merge([
      paint(box(1.12, 0.36, 3.0, 0.17, 0, -0.06, 0.05), W), paint(box(1.0, 0.34, 1.05, 0.16, 0, 0.13, -1.02), W), paint(box(0.36, 0.1, 0.9, 0.05, 0, 0.3, -1.05), tint),
      ...both((s) => paint(box(0.3, 0.34, 1.35, 0.14, s * 0.63, 0.06, 0.12), tint)), paint(box(0.96, 0.4, 0.8, 0.17, 0, 0.18, 1.14), W),
      paint(box(1.5, 0.15, 0.3, 0.07, 0, -0.12, -1.66), palette.dark), paint(box(1.4, 0.15, 0.26, 0.07, 0, -0.08, 1.64), palette.dark),
      ...guards(tint), seat(), paint(box(1.55, 0.09, 0.42, 0.045, 0, 1.0, 1.5), tint), ...c.caps, ...nozzles(0.27, 0.02, 1.72),
      ...both((s) => [
        pipe([[s * 0.5, 0.2, -0.5], [s * 0.47, 0.98, -0.12], [s * 0.45, 1.16, 0.3], [s * 0.46, 1.1, 0.68], [s * 0.42, 0.3, 1.36]]),
        pipe([[s * 0.46, 1.1, 0.66], [s * 0.52, 0.2, 0.62]]), pipe([[s * 0.5, 0.35, 1.45], [s * 0.5, 0.98, 1.52]], 0.04),
      ]),
      pipe([[-0.47, 0.98, -0.12], [0, 1.02, -0.13], [0.47, 0.98, -0.12]]), pipe([[-0.46, 1.1, 0.68], [0, 1.13, 0.7], [0.46, 1.1, 0.68]]),
    ]),
    glow: merge([...lamps(0.33, 0.15, -1.55), c.cell]),
    brakes: merge(both((s) => box(0.26, 0.1, 0.08, 0.035, s * 0.3, 0.22, 1.54))),
    thrusters: { x: 0.27, y: 0.02, z: 1.74 }, seatY: 0,
  };
}

/** Fat rounded tyre with chunky tread blocks. The hub ring is lit from within. */
export function wheelGeometry(detailed = true) {
  const R = dimensions.wheelRadius;
  if (!detailed) {
    return merge([
      paint(new CylinderGeometry(R, R, 0.42, 12).rotateZ(Math.PI / 2), palette.rubber),
      paint(new CylinderGeometry(0.24, 0.24, 0.46, 10).rotateZ(Math.PI / 2), palette.white),
    ]);
  }
  const profile = [[0.22, -0.21], [R - 0.12, -0.23], [R - 0.05, -0.18], [R - 0.03, -0.08], [R - 0.03, 0.08], [R - 0.05, 0.18], [R - 0.12, 0.23], [0.22, 0.21]].map(([x, y]) => new Vector2(x, y));
  const parts = [
    paint(new LatheGeometry(profile, 24).rotateZ(Math.PI / 2), palette.rubber),
    paint(new CylinderGeometry(0.27, 0.27, 0.4, 18).rotateZ(Math.PI / 2), palette.white),
    paint(new CylinderGeometry(0.09, 0.09, 0.48, 10).rotateZ(Math.PI / 2), palette.metal),
    ...both((s) => bake(paint(new TorusGeometry(0.2, 0.03, 6, 20).rotateY(Math.PI / 2).translate(s * 0.215, 0, 0), palette.cyan), 1.2, 1.2, 1.2)),
  ];
  for (let i = 0; i < 12; i++) {
    parts.push(paint(new RoundedBoxGeometry(0.19, 0.07, 0.13, 1, 0.025).translate(i % 2 ? 0.09 : -0.09, R - 0.03, 0).rotateX((i / 12) * Math.PI * 2), palette.rubber));
  }
  return merge(parts);
}

/** A fat toy spring, one unit tall. */
export function coilGeometry() {
  const points = [];
  for (let i = 0; i <= 50; i++) points.push(new Vector3(Math.cos((i / 10) * Math.PI * 2) * 0.1, i / 50 - 0.5, Math.sin((i / 10) * Math.PI * 2) * 0.1));
  return paint(new TubeGeometry(new CatmullRomCurve3(points), 36, 0.03, 4), palette.gold);
}

export interface DriverParts {
  torso: BufferGeometry;
  /** Centred on the neck. */
  head: BufferGeometry;
  /** Hangs along -Y from the shoulder. */
  arm: BufferGeometry;
}

export function driverParts(id: string): DriverParts {
  const arm = (sleeve: string, hand: string) => merge([paint(new CapsuleGeometry(0.075, 0.3, 4, 8).translate(0, -0.18, 0), sleeve), paint(new SphereGeometry(0.095, 10, 8).translate(0, -0.4, 0), hand)]);
  const torso = (tint: string, extra: BufferGeometry[] = []) => merge([paint(new CapsuleGeometry(0.21, 0.26, 5, 12).translate(0, 0.42, 0.34), tint), ...extra]);
  if (id === 'sol') {
    return {
      torso: torso('#e8b23c', [paint(new TorusGeometry(0.17, 0.06, 6, 16).rotateX(Math.PI / 2).translate(0, 0.66, 0.34), palette.coral)]),
      head: merge([
        paint(new SphereGeometry(0.23, 16, 12).translate(0, 0.18, 0), '#a8693f'), paint(box(0.36, 0.09, 0.1, 0.04, 0, 0.21, -0.2), palette.dark),
        paint(new CylinderGeometry(0.52, 0.56, 0.05, 24).translate(0, 0.3, 0), '#f0d28a'), paint(new SphereGeometry(0.25, 14, 8, 0, 6.3, 0, 1.6).scale(1, 0.95, 1).translate(0, 0.31, 0), '#f0d28a'),
        paint(new TorusGeometry(0.25, 0.035, 6, 20).rotateX(Math.PI / 2).translate(0, 0.35, 0), palette.coral),
      ]),
      arm: arm('#e8b23c', '#a8693f'),
    };
  }
  if (id === 'pocket') {
    return {
      torso: merge([paint(box(0.46, 0.5, 0.36, 0.09, 0, 0.42, 0.34), '#38b0ab'), paint(box(0.3, 0.12, 0.05, 0.02, 0, 0.46, 0.15), palette.dark)]),
      head: merge([
        paint(box(0.5, 0.4, 0.4, 0.1, 0, 0.2, 0), palette.white), paint(box(0.4, 0.26, 0.04, 0.02, 0, 0.21, -0.2), palette.dark),
        ...both((s) => bake(paint(box(0.07, 0.11, 0.03, 0.012, s * 0.09, 0.22, -0.225), palette.cyan), 1.5, 1.5, 1.5)),
        paint(new CylinderGeometry(0.02, 0.02, 0.22, 6).translate(0.12, 0.48, 0), palette.metal), bake(paint(new SphereGeometry(0.05, 8, 6).translate(0.12, 0.6, 0), palette.coral), 1.2, 1.2, 1.2),
      ]),
      arm: arm(palette.metal, '#38b0ab'),
    };
  }
  if (id === 'nerry') {
    const frill = (i: number) => new ConeGeometry(0.075, 0.42, 6).translate(0, 0.32, 0).scale(1, 1, 0.5).rotateZ((i - 3) * 0.42).translate(0, 0.16, 0.08);
    return {
      torso: torso('#f0835f'),
      head: merge([
        paint(new SphereGeometry(0.25, 18, 12).scale(1, 0.92, 1.05).translate(0, 0.18, 0), '#45b9a8'), paint(new SphereGeometry(0.13, 12, 8).scale(1.3, 0.7, 1).translate(0, 0.1, -0.19), '#bfe8c0'),
        ...[0, 1, 2, 3, 4, 5, 6].map((i) => paint(frill(i), i % 2 ? palette.coral : '#ffb072')),
        ...both((s) => [paint(new SphereGeometry(0.085, 10, 8).translate(s * 0.13, 0.27, -0.17), palette.white), paint(new SphereGeometry(0.045, 8, 6).translate(s * 0.135, 0.28, -0.24), palette.dark)]),
      ]),
      arm: arm('#f0835f', '#45b9a8'),
    };
  }
  // Brindle: a round brass diving helmet.
  return {
    torso: torso('#4c7f94', [paint(new TorusGeometry(0.2, 0.06, 6, 18).rotateX(Math.PI / 2).translate(0, 0.66, 0.34), '#c98f3d')]),
    head: merge([
      paint(new SphereGeometry(0.29, 20, 14).translate(0, 0.2, 0), '#d9a14a'), paint(new TorusGeometry(0.16, 0.04, 8, 20).translate(0, 0.2, -0.25), '#a86f2c'),
      paint(new SphereGeometry(0.155, 14, 10).scale(1, 1, 0.45).translate(0, 0.2, -0.24), '#274653'),
      ...both((s) => paint(new CylinderGeometry(0.09, 0.09, 0.06, 12).rotateZ(Math.PI / 2).translate(s * 0.29, 0.2, 0), '#a86f2c')), paint(new CylinderGeometry(0.05, 0.05, 0.1, 10).translate(0, 0.52, 0), '#a86f2c'),
    ]),
    arm: arm('#4c7f94', '#d9a14a'),
  };
}
