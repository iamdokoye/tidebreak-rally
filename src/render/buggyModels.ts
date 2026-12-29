import {
  BoxGeometry, CapsuleGeometry, CatmullRomCurve3, ConeGeometry, CylinderGeometry, ExtrudeGeometry, LatheGeometry, Shape, SphereGeometry, TorusGeometry, TubeGeometry, Vector2, Vector3,
  type BufferGeometry,
} from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { dimensions } from '../config';
import { bake, merge, paint } from './geometry';
import { palette } from './palette';
import { pipe as tube } from './props';

const CARBON = palette.carbon;
const STEEL = palette.steel;
type Point = [z: number, y: number];

const box = (w: number, h: number, d: number, r: number, x: number, y: number, z: number) => (fine ? new RoundedBoxGeometry(w, h, d, 2, r) : new BoxGeometry(w, h, d)).translate(x, y, z);
/** A hard-edged block for small fittings. */
const brick = (w: number, h: number, d: number, x: number, y: number, z: number, hex: string = CARBON) => paint(new BoxGeometry(w, h, d).translate(x, y, z), hex);
/** Off while building the far-away version of a car, which keeps the shapes and drops the roundness. */
let fine = true;
const tubeOf = (points: [number, number, number][], radius: number, hex: string) => paint(fine ? tube(points, radius, 6, points.length > 3 ? 14 : 8) : tube(points, radius, 3, points.length), hex);
const pipe = (points: [number, number, number][], radius = 0.05) => tubeOf(points, radius, CARBON);
const both = (make: (side: number) => BufferGeometry | BufferGeometry[]) => [-1, 1].flatMap(make);

/** Pressed sheet metal: a side view given as [z, y] corners, pushed out to `width` with a crisp folded edge. */
function plate(corners: Point[], width: number, x: number, hex: string, bevel = 0.03) {
  const shape = new Shape(corners.map(([z, y]) => new Vector2(z, y)));
  return paint(new ExtrudeGeometry(shape, { depth: width - bevel * 2, bevelEnabled: fine, bevelSize: bevel, bevelThickness: bevel, bevelSegments: 1, curveSegments: 1 }).translate(0, 0, bevel - width / 2).rotateY(-Math.PI / 2).translate(x, 0, 0), hex);
}

/** Folded arch over one wheel, with a dark liner under it and bolts along the edge. */
function arch(s: number, z: number, tint: string, width = 0.46, lift = 0) {
  const outer: Point[] = [[-0.74, 0.1], [-0.5, 0.52], [0.42, 0.55], [0.76, 0.2]];
  const inner: Point[] = [[0.7, 0.14], [0.37, 0.46], [-0.45, 0.43], [-0.67, 0.06]];
  const place = (g: BufferGeometry) => g.translate(s * 0.99, lift - 0.12, z);
  return [
    place(plate([...outer, ...inner], width, 0, tint, 0.02)),
    place(plate([[-0.44, 0.41], [0.36, 0.44], [0.36, 0.38], [-0.44, 0.35]], width * 0.94, 0, CARBON, 0.01)),
    // Raised spine over the top and down the back, with a pale tip.
    place(plate([[-0.46, 0.5], [-0.44, 0.555], [0.44, 0.585], [0.6, 0.42], [0.54, 0.38], [0.4, 0.52]], width * 0.4, 0, tint === CARBON ? STEEL : CARBON, 0.012)),
    place(plate([[0.56, 0.4], [0.62, 0.42], [0.78, 0.2], [0.72, 0.18]], width * 0.86, 0, palette.white, 0.01)),
    ...(fine ? [-0.36, 0, 0.32] : []).map((at) => place(paint(new CylinderGeometry(0.03, 0.03, 0.02, 6).translate(s * width * 0.36, 0.545 + at * 0.03, at), STEEL))),
  ];
}
const arches = (tint: string, width?: number, lift?: number) => both((s) => [-1.25, 1.25].flatMap((z) => arch(s, z, tint, width, lift)));

/** Bucket seat with bolsters and a harness. */
const seat = (y = 0.42) => [
  paint(box(0.54, 0.62, 0.14, 0.06, 0, y, 0.64), CARBON), paint(box(0.3, 0.18, 0.13, 0.05, 0, y + 0.36, 0.65), CARBON),
  ...both((s) => [brick(0.09, 0.5, 0.24, s * 0.28, y - 0.03, 0.55), brick(0.05, 0.5, 0.02, s * 0.12, y + 0.02, 0.56, palette.coral)]),
];

/** Slatted vent in a side panel. */
const vent = (x: number, y: number, z: number, count = 4) => Array.from({ length: fine ? count : 0 }, (_, i) => paint(new BoxGeometry(0.03, 0.17, 0.05).rotateX(-0.5).translate(x, y, z + i * 0.11), CARBON));

/** Everything bolted on below and behind: floor, engine, exhausts, bumpers and steps. */
function chassis(at: { x: number; y: number }, engineY: number, bull = 0.3) {
  if (!fine) {
    return [
      plate([[-1.86, -0.1], [-1.6, -0.27], [1.5, -0.27], [1.72, -0.14]], 0.86, 0, STEEL), brick(0.56, 0.4, 0.5, 0, engineY, 1.12, STEEL),
      ...both((s) => paint(new CylinderGeometry(0.2, 0.15, 0.4, 6).rotateX(Math.PI / 2).translate(s * at.x, at.y, 1.6), STEEL)),
      brick(1.2, 0.08, 0.08, 0, -0.04, -1.92),
    ];
  }
  return [
    plate([[-1.86, -0.1], [-1.6, -0.27], [1.5, -0.27], [1.72, -0.14], [1.5, -0.16], [-1.5, -0.16]], 0.86, 0, STEEL, 0.015),
    // Engine: block, two banks of finned cylinders, intakes and a belt.
    brick(0.5, 0.34, 0.5, 0, engineY - 0.08, 1.12, STEEL), brick(0.3, 0.1, 0.36, 0, engineY + 0.17, 1.12),
    ...both((s) => [
      ...[0, 1, 2, 3].map((i) => paint(new CylinderGeometry(0.115, 0.115, 0.025, 10).rotateZ(s * 0.75).translate(s * (0.23 + i * 0.034), engineY + 0.08 + i * 0.036, 1.12), i % 2 ? STEEL : palette.metal)),
      paint(new CylinderGeometry(0.05, 0.075, 0.15, 10).translate(s * 0.09, engineY + 0.28, 1.12), palette.metal),
      // Exhausts: ringed steel barrels with a dark throat.
      tubeOf([[s * 0.3, engineY, 1.2], [s * (at.x + 0.12), engineY - 0.02, 1.34], [s * at.x, at.y, 1.45]], 0.06, palette.metal),
      paint(new CylinderGeometry(0.2, 0.15, 0.36, 8).rotateX(Math.PI / 2).translate(s * at.x, at.y, 1.6), STEEL),
      paint(new TorusGeometry(0.185, 0.03, 4, 8).rotateZ(Math.PI / 8).translate(s * at.x, at.y, 1.79), palette.metal),
      paint(new TorusGeometry(0.165, 0.022, 4, 8).rotateZ(Math.PI / 8).translate(s * at.x, at.y, 1.52), CARBON),
      // Side step and tow hooks.
      pipe([[s * 0.5, -0.2, -0.62], [s * 0.74, -0.22, -0.48], [s * 0.74, -0.22, 0.48], [s * 0.5, -0.2, 0.62]], 0.045),
      paint(new TorusGeometry(0.06, 0.02, 5, 10).rotateY(Math.PI / 2).translate(s * 0.32, -0.16, -1.92), palette.coral),
      // Bumpers.
      pipe([[s * 0.26, -0.16, -1.66], [s * 0.3, -0.04, -1.98], [s * 0.26, bull, -1.8]], 0.042),
      pipe([[s * 0.42, -0.1, 1.5], [s * 0.5, -0.06, 1.8], [s * 0.36, -0.06, 1.88]], 0.042),
    ]),
    pipe([[-0.6, -0.02, -1.84], [-0.3, -0.05, -1.99], [0.3, -0.05, -1.99], [0.6, -0.02, -1.84]], 0.045),
    pipe([[-0.36, -0.06, 1.88], [0, -0.06, 1.9], [0.36, -0.06, 1.88]], 0.042),
  ];
}

/** A roof bar of square lamps. */
const lightBar = (y: number, z: number, count = 4) => ({
  frame: [brick(count * 0.17 + 0.06, 0.13, 0.09, 0, y, z)],
  lit: Array.from({ length: count }, (_, i) => paint(new BoxGeometry(0.13, 0.085, 0.03).translate((i - (count - 1) / 2) * 0.17, y, z - 0.05), LAMP, 1.5)),
});
const LAMP = '#fff0c4';
/** Slim angled headlamps, inner end low. */
const lamps = (x: number, y: number, z: number, w = 0.3) => both((s) => paint(new BoxGeometry(w, 0.075, 0.05).rotateZ(s * 0.28).translate(s * x, y, z), LAMP, 1.5));
const throats = (at: { x: number; y: number }) => both((s) => paint(new CylinderGeometry(0.13, 0.13, 0.02, 8).rotateX(Math.PI / 2).translate(s * at.x, at.y, 1.785), palette.thrust, 0.8));
const cell = (y: number) => paint(new CapsuleGeometry(0.06, 0.34, 3, 8).rotateZ(Math.PI / 2).translate(0, y, 1.4), palette.cyan, 1.2);

export interface BuggyParts {
  body: BufferGeometry;
  /** Lamps, exhaust throats and the battery. */
  glow: BufferGeometry;
  brakes: BufferGeometry;
  /** Where the twin exhausts end. */
  thrusters: { x: number; y: number; z: number };
  seatY: number;
}

/** Tyres and rims: width against the standard tyre, rim colour and spokes. */
export interface WheelLook {
  width: number;
  rim: string;
  spokes: number;
}
const WHEELS: Record<string, WheelLook> = {
  mantis: { width: 0.72, rim: palette.metal, spokes: 8 },
  boulder: { width: 1.22, rim: palette.steel, spokes: 6 },
  skate: { width: 1.05, rim: palette.white, spokes: 5 },
  hairpin: { width: 1.15, rim: palette.gold, spokes: 9 },
  ram: { width: 1.2, rim: palette.carbon, spokes: 4 },
  rally: { width: 0.85, rim: palette.white, spokes: 6 },
  hopper: { width: 1.2, rim: palette.coral, spokes: 6 },
};
export const wheelLook = (id: string): WheelLook => WHEELS[id] ?? { width: 1, rim: palette.metal, spokes: 5 };

/** Eight silhouettes on the same wheelbase. `detailed` off gives the version drawn far away. */
export function buggyParts(id: string, tint: string, detailed = true): BuggyParts {
  fine = detailed;
  const make = SHAPES[id];
  const parts = make ? make(tint) : classic(id, tint);
  fine = true;
  return parts;
}

/** The four first cars. */
function classic(id: string, tint: string): BuggyParts {
  const W = palette.white;
  if (id === 'mantis') {
    // Bare frame, long needle nose, twin tail fins.
    const at = { x: 0.24, y: 0.14 };
    return {
      body: merge([
        ...chassis(at, 0.38, 0.12),
        plate([[-2.1, -0.12], [-2.05, -0.03], [-0.75, 0.26], [-0.4, 0.28], [-0.35, -0.16]], 0.6, 0, tint), plate([[-2.02, -0.005], [-0.75, 0.29], [-0.75, 0.24], [-2.02, -0.05]], 0.2, 0, W, 0.01),
        plate([[-0.45, -0.16], [-0.4, 0.14], [0.95, 0.14], [1.3, 0.3], [1.36, -0.16]], 0.78, 0, tint),
        plate([[-2.12, -0.17], [-1.72, -0.1], [-1.72, -0.16], [-2.12, -0.21]], 1.6, 0, CARBON, 0.012),
        ...seat(0.4),
        ...both((s) => [
          plate([[-2.14, -0.2], [-2.08, 0.02], [-1.76, 0.02], [-1.7, -0.2]], 0.04, s * 0.8, tint, 0.01),
          plate([[0.98, 0.3], [1.34, 1.06], [1.7, 1.08], [1.62, 0.3]], 0.07, s * 0.44, tint, 0.02), plate([[1.4, 0.9], [1.44, 1.0], [1.66, 1.0], [1.64, 0.9]], 0.09, s * 0.44, W, 0.01),
          pipe([[s * 0.38, 0.14, -0.6], [s * 0.36, 0.84, -0.06], [s * 0.3, 1.2, 0.5], [s * 0.36, 0.26, 1.36]], 0.042), pipe([[s * 0.36, 0.16, 0.7], [s * 0.36, 0.7, 0.1]], 0.03),
          ...vent(s * 0.4, -0.01, 0.0, 6),
          ...[-1.25, 1.25].flatMap((z) => arch(s, z, z < 0 ? tint : CARBON, 0.24, 0.02)),
        ]),
        pipe([[-0.3, 1.2, 0.5], [0, 1.23, 0.5], [0.3, 1.2, 0.5]], 0.042), pipe([[-0.36, 0.84, -0.06], [0, 0.87, -0.07], [0.36, 0.84, -0.06]], 0.036),
        brick(1.0, 0.04, 0.24, 0, 1.0, 1.52),
      ]),
      glow: merge([...lamps(0.2, 0.0, -1.98, 0.16), ...throats(at), cell(0.3)]),
      brakes: merge(both((s) => new BoxGeometry(0.05, 0.46, 0.04).rotateX(-0.12).translate(s * 0.44, 0.72, 1.7))),
      thrusters: { ...at, z: 1.76 }, seatY: 0,
    };
  }
  if (id === 'boulder') {
    // Tall slab-sided truck with a bull bar, roof rack and spare wheel.
    const at = { x: 0.44, y: 0.1 };
    const bar = lightBar(1.5, -0.24, 6);
    return {
      body: merge([
        ...chassis(at, 0.6, 0.62),
        plate([[-1.72, -0.18], [-1.76, 0.42], [-1.6, 0.52], [-0.6, 0.64], [-0.45, 0.3], [0.75, 0.3], [0.85, 0.52], [1.5, 0.52], [1.56, -0.18]], 1.16, 0, tint),
        plate([[-1.52, 0.55], [-0.72, 0.65], [-0.72, 0.6], [-1.52, 0.5]], 0.5, 0, CARBON, 0.012), plate([[-1.4, 0.58], [-1.3, 0.7], [-0.85, 0.72], [-0.78, 0.6]], 0.26, 0, CARBON, 0.02),
        // Grille.
        brick(0.72, 0.3, 0.04, 0, 0.2, -1.78), ...[-0.24, -0.12, 0, 0.12, 0.24].map((x) => brick(0.04, 0.28, 0.05, x, 0.2, -1.79, STEEL)),
        ...seat(0.52), ...arches(CARBON, 0.52, 0.06),
        ...both((s) => [
          plate([[-0.62, 0.02], [-0.5, 0.44], [0.62, 0.44], [0.75, 0.02]], 0.12, s * 0.63, W), brick(0.03, 0.05, 1.1, s * 0.7, 0.2, 0.05, tint), ...vent(s * 0.6, 0.34, 0.98),
          pipe([[s * 0.55, 0.55, -0.62], [s * 0.55, 1.28, -0.22], [s * 0.55, 1.36, 0.75], [s * 0.55, 0.5, 0.98]], 0.065), pipe([[s * 0.55, 0.45, 0.45], [s * 0.55, 1.34, 0.5]], 0.05),
          pipe([[s * 0.5, -0.1, -1.9], [s * 0.5, 0.5, -1.94], [s * 0.32, 0.62, -1.9]], 0.055),
          paint(new CylinderGeometry(0.055, 0.055, 0.95, 8).translate(s * 0.68, 0.82, -0.72), STEEL), brick(0.13, 0.12, 0.18, s * 0.68, 1.33, -0.74),
          brick(0.05, 0.05, 1.05, s * 0.55, 1.45, 0.26, STEEL),
        ]),
        ...[-0.1, 0.25, 0.6].map((z) => brick(1.1, 0.035, 0.07, 0, 1.45, z, STEEL)), paint(box(0.36, 0.22, 0.5, 0.03, 0.26, 1.58, 0.42), CARBON), brick(0.38, 0.03, 0.06, 0.26, 1.7, 0.42, palette.coral),
        paint(new CylinderGeometry(0.1, 0.1, 0.4, 10).rotateZ(Math.PI / 2).translate(-0.24, 1.57, 0.42), palette.coral),
        pipe([[-0.5, 0.26, -1.96], [0, 0.26, -1.98], [0.5, 0.26, -1.96]], 0.05), pipe([[-0.55, 1.28, -0.22], [0, 1.3, -0.23], [0.55, 1.28, -0.22]], 0.06),
        paint(new TorusGeometry(0.29, 0.13, 7, 16).translate(0, 0.62, 1.68), palette.rubber), paint(new CylinderGeometry(0.17, 0.17, 0.1, 10).rotateX(Math.PI / 2).translate(0, 0.62, 1.7), STEEL), ...bar.frame,
      ]),
      glow: merge([...lamps(0.44, 0.4, -1.78, 0.2), ...bar.lit, ...throats(at), cell(0.88)]),
      brakes: merge(both((s) => new BoxGeometry(0.1, 0.3, 0.05).translate(s * 0.5, 0.36, 1.58))),
      thrusters: { ...at, z: 1.76 }, seatY: 0.12,
    };
  }
  if (id === 'skate') {
    // A flat wedge with a halo hoop and a huge rear wing.
    const at = { x: 0.34, y: 0.1 };
    return {
      body: merge([
        ...chassis(at, 0.32, 0.02),
        plate([[-2.0, -0.2], [-1.98, -0.12], [-0.5, 0.24], [-0.35, 0.12], [0.75, 0.12], [0.9, 0.3], [1.5, 0.3], [1.56, -0.2]], 0.94, 0, tint),
        plate([[-1.8, -0.045], [-0.62, 0.24], [-0.62, 0.19], [-1.8, -0.1]], 0.34, 0, W, 0.01), plate([[-1.45, 0.02], [-1.3, 0.12], [-0.8, 0.24], [-0.8, 0.12]], 0.18, 0, CARBON, 0.02),
        plate([[-2.12, -0.2], [-1.66, -0.13], [-1.66, -0.18], [-2.12, -0.24]], 1.84, 0, CARBON, 0.012),
        ...seat(0.36), ...arches(tint, 0.46, -0.05),
        // Wing: two blades between end plates, on swan-neck stays.
        plate([[1.36, 0.86], [1.42, 0.93], [1.82, 0.98], [1.82, 0.95]], 1.84, 0, CARBON, 0.012), plate([[1.72, 1.02], [1.76, 1.07], [1.94, 1.15], [1.94, 1.12]], 1.84, 0, tint, 0.01),
        ...both((s) => [
          plate([[1.24, 0.66], [1.34, 1.0], [1.98, 1.2], [1.98, 0.78]], 0.045, s * 0.94, tint, 0.012), plate([[1.36, 0.8], [1.4, 0.9], [1.9, 1.04], [1.9, 0.94]], 0.055, s * 0.94, W, 0.008),
          pipe([[s * 0.32, 0.25, 1.3], [s * 0.34, 0.75, 1.26], [s * 0.36, 0.9, 1.5]], 0.035),
          plate([[-0.62, -0.2], [-0.5, 0.06], [0.5, 0.18], [0.72, -0.2]], 0.36, s * 0.66, tint), plate([[-0.56, -0.02], [-0.5, 0.06], [-0.2, 0.09], [-0.2, -0.02]], 0.26, s * 0.67, CARBON, 0.01), ...vent(s * 0.85, 0.0, 0.05),
          pipe([[s * 0.42, 0.15, -0.5], [s * 0.38, 0.9, 0.12], [s * 0.36, 1.06, 0.58], [s * 0.4, 0.2, 1.2]], 0.05),
        ]),
        pipe([[-0.38, 0.9, 0.12], [0, 0.94, 0.08], [0.38, 0.9, 0.12]], 0.05), pipe([[-0.36, 1.06, 0.58], [0, 1.09, 0.58], [0.36, 1.06, 0.58]], 0.045), pipe([[0, 0.94, 0.08], [0, 0.55, -0.32], [0, 0.22, -0.6]], 0.04),
      ]),
      glow: merge([...lamps(0.3, -0.03, -1.9, 0.3), ...throats(at), cell(0.42)]),
      brakes: merge([new BoxGeometry(1.7, 0.035, 0.03).translate(0, 0.965, 1.835), ...both((s) => new BoxGeometry(0.24, 0.05, 0.04).translate(s * 0.3, 0.33, 1.52))]),
      thrusters: { ...at, z: 1.76 }, seatY: -0.06,
    };
  }
  // The all-rounder: a classic desert buggy.
  const at = { x: 0.3, y: 0.12 };
  const bar = lightBar(1.2, -0.1);
  return {
    body: merge([
      ...chassis(at, 0.44),
      plate([[-1.82, -0.16], [-1.86, 0.0], [-1.62, 0.12], [-0.72, 0.4], [-0.52, 0.42], [-0.45, 0.12], [0.72, 0.12], [0.86, 0.3], [1.44, 0.34], [1.54, -0.16]], 0.88, 0, tint),
      plate([[-1.6, 0.15], [-0.76, 0.42], [-0.76, 0.37], [-1.6, 0.1]], 0.3, 0, W, 0.01), plate([[-1.28, 0.2], [-1.18, 0.34], [-0.78, 0.47], [-0.7, 0.36]], 0.22, 0, CARBON, 0.02),
      brick(0.5, 0.11, 0.05, 0, -0.03, -1.86), ...[-0.16, 0, 0.16].map((x) => brick(0.03, 0.1, 0.06, x, -0.03, -1.87, STEEL)),
      ...arches(tint), ...seat(),
      plate([[1.36, 0.98], [1.42, 1.05], [1.76, 1.11], [1.76, 1.07]], 1.4, 0, tint, 0.015), brick(1.2, 0.02, 0.1, 0, 1.075, 1.56, W),
      ...both((s) => [
        // Side pods, with a vent and a lighter door panel.
        plate([[-0.62, -0.18], [-0.5, 0.2], [0.5, 0.26], [0.72, -0.18]], 0.24, s * 0.56, tint), plate([[-0.4, -0.06], [-0.34, 0.13], [0.06, 0.15], [0.06, -0.06]], 0.03, s * 0.69, W, 0.008), ...vent(s * 0.69, 0.05, 0.18, 3),
        plate([[1.28, 0.84], [1.36, 1.1], [1.82, 1.18], [1.82, 0.9]], 0.04, s * 0.71, CARBON, 0.01),
        pipe([[s * 0.44, 0.36, -0.66], [s * 0.45, 0.98, -0.14], [s * 0.43, 1.14, 0.3], [s * 0.43, 1.1, 0.68], [s * 0.4, 0.28, 1.36]]),
        pipe([[s * 0.43, 1.1, 0.66], [s * 0.46, 0.2, 0.68]]), pipe([[s * 0.45, 0.24, 0.62], [s * 0.45, 0.62, 0.0], [s * 0.45, 0.94, -0.16]], 0.03), pipe([[s * 0.42, 0.62, 1.04], [s * 0.46, 0.98, 1.5]], 0.032),
        brick(0.05, 0.1, 0.13, s * 0.62, 0.72, -0.4), pipe([[s * 0.45, 0.66, -0.4], [s * 0.6, 0.7, -0.4]], 0.018),
      ]),
      pipe([[-0.45, 0.98, -0.14], [0, 1.01, -0.15], [0.45, 0.98, -0.14]]), pipe([[-0.43, 1.1, 0.68], [0, 1.13, 0.7], [0.43, 1.1, 0.68]]), pipe([[-0.43, 1.12, 0.3], [0.43, 1.12, 0.66]], 0.032), pipe([[0.43, 1.12, 0.3], [-0.43, 1.12, 0.66]], 0.032),
      ...bar.frame,
    ]),
    glow: merge([...lamps(0.3, 0.12, -1.7, 0.24), ...bar.lit, ...throats(at), cell(0.36)]),
    brakes: merge(both((s) => new BoxGeometry(0.24, 0.07, 0.05).rotateZ(s * 0.2).translate(s * 0.29, 0.29, 1.53))),
    thrusters: { ...at, z: 1.76 }, seatY: 0,
  };
}

/** Twin side hoops with cross bars: front foot, front top, rear top and rear foot as [z, y], half width at the floor and roof. */
function cage(front: Point, top: Point, back: Point, foot: Point, low: number, high: number, radius = 0.045) {
  return [
    ...both((s) => [
      pipe([[s * low, front[1], front[0]], [s * high, top[1], top[0]], [s * high, back[1], back[0]], [s * low, foot[1], foot[0]]], radius),
      pipe([[s * high, back[1], back[0]], [s * low, foot[1], back[0]]], radius * 0.8),
    ]),
    pipe([[-high, top[1], top[0]], [0, top[1] + 0.03, top[0]], [high, top[1], top[0]]], radius), pipe([[-high, back[1], back[0]], [0, back[1] + 0.03, back[0]], [high, back[1], back[0]]], radius),
  ];
}
/** A rear blade with end plates on two stays. */
function wing(y: number, z: number, width: number, tint: string, ends = tint) {
  return [
    plate([[z - 0.24, y - 0.05], [z - 0.18, y + 0.02], [z + 0.2, y + 0.1], [z + 0.2, y + 0.06]], width, 0, tint, 0.012),
    ...both((s) => [
      plate([[z - 0.32, y - 0.18], [z - 0.24, y + 0.1], [z + 0.26, y + 0.2], [z + 0.26, y - 0.1]], 0.045, (s * width) / 2, ends, 0.01),
      pipe([[s * 0.3, 0.3, z - 0.3], [s * 0.3, y, z]], 0.035),
    ]),
  ];
}
const round = (x: number, y: number, z: number, r = 0.1) => paint(new CylinderGeometry(r, r, 0.05, fine ? 14 : 6).rotateX(Math.PI / 2).translate(x, y, z), LAMP, 1.5);
const drum = (r: number, length: number, x: number, y: number, z: number, hex: string) => paint(new CylinderGeometry(r, r, length, fine ? 14 : 6).rotateX(Math.PI / 2).translate(x, y, z), hex);

interface Build { at: { x: number; y: number }; body: BufferGeometry[]; lit: BufferGeometry[]; brakes: BufferGeometry[]; seat?: number; cell?: number }
const build = ({ at, body, lit, brakes, seat: seatY = 0, cell: cellY = 0.4 }: Build): BuggyParts => ({
  body: merge(body), glow: merge([...lit, ...throats(at), cell(cellY)]), brakes: merge(brakes), thrusters: { ...at, z: 1.76 }, seatY,
});

/** The other four, one function each. Points read [z, y], nose at negative z. */
const SHAPES: Record<string, (tint: string) => BuggyParts> = {
  // Hairpin: open wheels, front and rear wings, and an airbox over the helmet.
  hairpin: (tint) => {
    const at = { x: 0.16, y: 0.16 };
    return build({
      at, seat: -0.08, cell: 0.34,
      body: [
        ...chassis(at, 0.34, -0.1), ...seat(0.32),
        plate([[-2.16, -0.12], [-2.1, -0.02], [-0.7, 0.26], [-0.44, 0.28], [-0.4, -0.18]], 0.42, 0, tint, 0.05), plate([[-0.46, -0.2], [-0.4, 0.12], [0.7, 0.14], [1.7, 0.2], [1.7, -0.18]], 0.62, 0, tint),
        // Two-step front wing.
        plate([[-2.3, -0.2], [-1.96, -0.12], [-1.96, -0.17], [-2.3, -0.24]], 1.96, 0, CARBON, 0.012), plate([[-2.12, -0.08], [-1.9, 0.02], [-1.9, -0.02], [-2.12, -0.11]], 1.8, 0, tint, 0.01),
        plate([[0.62, 0.5], [0.72, 1.26], [0.98, 1.3], [1.7, 0.36], [0.9, 0.3]], 0.26, 0, tint, 0.04), brick(0.2, 0.18, 0.03, 0, 1.16, 0.7),
        ...both((s) => [
          plate([[-2.34, -0.24], [-2.28, 0.08], [-1.92, 0.12], [-1.88, -0.24]], 0.035, s * 0.98, palette.gold, 0.008),
          plate([[-0.56, -0.2], [-0.62, 0.22], [0.1, 0.24], [0.78, -0.02], [0.78, -0.2]], 0.42, s * 0.56, tint, 0.04), brick(0.34, 0.3, 0.03, s * 0.56, 0.01, -0.62), brick(0.44, 0.03, 0.5, s * 0.56, 0.27, -0.28, palette.gold),
          pipe([[s * 0.2, 0.18, -0.62], [s * 0.3, 0.62, -0.2], [s * 0.28, 0.72, 0.4], [s * 0.18, 0.66, 0.7]], 0.05),
          brick(0.05, 0.08, 0.12, s * 0.52, 0.52, -0.42), pipe([[s * 0.3, 0.3, -0.42], [s * 0.5, 0.5, -0.42]], 0.015),
        ]),
        pipe([[0, 0.24, -0.68], [0, 0.62, -0.24]], 0.04), ...wing(0.98, 1.7, 1.7, tint, CARBON), plate([[1.52, 0.6], [1.56, 0.65], [1.86, 0.7], [1.86, 0.67]], 1.6, 0, palette.gold, 0.01),
      ],
      lit: lamps(0.12, 0.02, -2.02, 0.1),
      brakes: [new BoxGeometry(0.16, 0.24, 0.05).translate(0, 0.32, 1.74), ...both((s) => new BoxGeometry(0.04, 0.24, 0.03).translate(s * 0.86, 1.02, 1.98))],
    });
  },
  // Rally: a stubby rally hatch with a lamp pod and a roof spoiler.
  rally: (tint) => {
    const at = { x: 0.36, y: 0.02 };
    return build({
      at, cell: 0.5,
      body: [
        ...chassis(at, 0.36, 0.06), ...seat(), ...arches(tint, 0.42, -0.04),
        plate([[-1.74, -0.18], [-1.78, 0.26], [-1.6, 0.36], [-0.66, 0.46], [-0.5, 0.2], [0.8, 0.2], [0.92, 0.5], [1.5, 0.5], [1.56, -0.18]], 1.0, 0, tint), plate([[-1.56, 0.38], [-0.72, 0.48], [-0.72, 0.44], [-1.56, 0.34]], 0.7, 0, palette.white, 0.01),
        // Roof on slim pillars, square at the back.
        plate([[-0.08, 1.2], [0.0, 1.28], [1.3, 1.24], [1.34, 1.16]], 0.98, 0, tint, 0.03), plate([[0.3, 1.28], [0.36, 1.42], [0.62, 1.42], [0.76, 1.27]], 0.24, 0, CARBON, 0.02),
        plate([[1.22, 1.24], [1.3, 1.34], [1.74, 1.42], [1.74, 1.37]], 1.12, 0, CARBON, 0.012),
        ...both((s) => [
          pipe([[s * 0.48, 0.42, -0.6], [s * 0.45, 1.2, -0.04]], 0.05), pipe([[s * 0.45, 1.18, 0.74], [s * 0.48, 0.2, 0.78]], 0.05), pipe([[s * 0.45, 1.18, 1.26], [s * 0.48, 0.46, 1.5]], 0.05),
          plate([[-0.62, -0.18], [-0.56, 0.3], [0.62, 0.32], [0.7, -0.18]], 0.1, s * 0.56, tint), drum(0.17, 0.02, s * 0.45, -0.02, -1.79, CARBON), brick(0.02, 0.26, 0.26, s * 0.62, 0.08, 0.02, palette.white),
          brick(0.3, 0.34, 0.025, s * 0.98, -0.3, -0.62, palette.coral), brick(0.3, 0.34, 0.025, s * 0.98, -0.3, 1.86, palette.coral), brick(0.06, 0.12, 0.14, s * 0.62, 0.62, -0.42),
        ]),
        paint(box(0.86, 0.24, 0.12, 0.05, 0, 0.52, -1.62), CARBON),
      ],
      lit: [-0.3, -0.1, 0.1, 0.3].map((x) => round(x, 0.52, -1.7, 0.085)).concat(both((s) => round(s * 0.36, 0.12, -1.8, 0.1))),
      brakes: both((s) => new BoxGeometry(0.1, 0.32, 0.05).translate(s * 0.44, 0.3, 1.58)),
    });
  },
  // Ram: all plough, with slab armour rising behind it.
  ram: (tint) => {
    const at = { x: 0.46, y: 0.08 };
    return build({
      at, seat: 0.06, cell: 0.7,
      body: [
        ...chassis(at, 0.5, 0.1), ...seat(0.46), ...arches(CARBON, 0.54, 0.02),
        plate([[-1.6, -0.18], [-1.62, 0.3], [-0.62, 0.62], [-0.46, 0.3], [0.8, 0.3], [0.9, 0.62], [1.5, 0.5], [1.58, -0.18]], 1.08, 0, tint), plate([[-1.5, 0.36], [-0.7, 0.63], [-0.7, 0.58], [-1.5, 0.31]], 0.34, 0, CARBON, 0.012),
        // The blade: two swept faces meeting in the middle, on hydraulic arms.
        ...both((s) => [
          plate([[-0.1, -0.26], [-0.18, 0.1], [0.0, 0.46], [0.07, 0.44], [-0.04, 0.1], [0.05, -0.26]], 1.12, 0, tint, 0.02).rotateY(s * 0.34).translate(s * 0.52, 0, -2.06),
          ...[-0.32, 0, 0.32].map((k) => plate([[-0.13, -0.24], [-0.21, 0.1], [-0.04, 0.44], [0.0, 0.42], [-0.12, 0.1], [-0.08, -0.24]], 0.09, k, palette.gold, 0.01).rotateY(s * 0.34).translate(s * 0.52, 0, -2.06)),
          tubeOf([[s * 0.5, 0.0, -1.5], [s * 0.56, 0.06, -1.94]], 0.07, palette.metal), tubeOf([[s * 0.44, 0.3, -1.3], [s * 0.5, 0.26, -1.96]], 0.045, palette.metal),
          plate([[-0.66, -0.16], [-0.58, 0.44], [0.66, 0.5], [0.76, -0.16]], 0.14, s * 0.62, tint), ...[-0.4, 0, 0.4].map((z) => plate([[z - 0.14, 0.0], [z - 0.1, 0.3], [z + 0.14, 0.32], [z + 0.1, 0.02]], 0.03, s * 0.71, palette.gold, 0.008)),
          tubeOf([[s * 0.42, 0.5, 1.2], [s * 0.5, 0.9, 1.24], [s * 0.5, 1.24, 1.44]], 0.075, STEEL),
        ]),
        ...cage([-0.6, 0.55], [-0.1, 1.2], [0.76, 1.26], [1.1, 0.5], 0.5, 0.46, 0.065), plate([[-0.14, 1.24], [-0.1, 1.31], [0.78, 1.36], [0.8, 1.29]], 0.92, 0, tint, 0.02),
      ],
      lit: both((s) => [paint(new BoxGeometry(0.2, 0.1, 0.05).translate(s * 0.36, 1.18, -0.2), LAMP, 1.5), paint(new BoxGeometry(0.16, 0.07, 0.05).translate(s * 0.38, 0.36, -1.64), LAMP, 1.5)]),
      brakes: both((s) => new BoxGeometry(0.26, 0.1, 0.05).translate(s * 0.38, 0.38, 1.58)),
    });
  },
  // Hopper: a high body on long springs, with folded glider fins.
  hopper: (tint) => {
    const at = { x: 0.34, y: 0.26 };
    return build({
      at, seat: 0.24, cell: 0.98,
      body: [
        ...chassis(at, 0.72, 0.44), ...seat(0.66), ...arches(tint, 0.5, 0.16),
        plate([[-1.66, 0.14], [-1.8, 0.4], [-1.5, 0.6], [-0.7, 0.82], [-0.5, 0.5], [0.8, 0.5], [0.94, 0.84], [1.5, 0.74], [1.62, 0.14]], 0.92, 0, tint, 0.04), plate([[-1.5, 0.63], [-0.76, 0.84], [-0.76, 0.79], [-1.5, 0.58]], 0.32, 0, palette.gold, 0.01),
        ...both((s) => [
          // Tall outboard springs over every wheel.
          ...[-1.25, 1.25].flatMap((z) => [drum(0.05, 0.01, s * 0.6, 0.9, z, STEEL), tubeOf([[s * 0.62, 0.1, z], [s * 0.5, 1.0, z]], 0.05, palette.metal), ...(fine ? [0, 1, 2, 3, 4] : []).map((i) => paint(new TorusGeometry(0.11, 0.024, 5, 12).rotateX(Math.PI / 2).translate(s * (0.6 - i * 0.02), 0.36 + i * 0.12, z), palette.coral))]),
          plate([[-0.6, 0.12], [-0.5, 0.5], [0.6, 0.56], [0.72, 0.12]], 0.14, s * 0.54, tint), ...vent(s * 0.62, 0.32, -0.2, 4),
          // Fins, swept up and out from the shoulders.
          plate([[0.5, 0.0], [0.9, 0.62], [1.5, 0.76], [1.42, 0.08]], 0.05, 0, tint, 0.015).rotateZ(-s * 0.85).translate(s * 0.5, 0.72, 0.3), plate([[1.04, 0.56], [1.1, 0.64], [1.5, 0.74], [1.49, 0.62]], 0.065, 0, palette.gold, 0.01).rotateZ(-s * 0.85).translate(s * 0.5, 0.72, 0.3),
        ]),
        ...cage([-0.6, 0.76], [-0.1, 1.44], [0.68, 1.5], [1.1, 0.76], 0.44, 0.4), pipe([[-0.4, 1.46, 0.3], [0, 1.52, 0.3], [0.4, 1.46, 0.3]], 0.035),
      ],
      lit: [...both((s) => round(s * 0.28, 0.4, -1.8, 0.11)), round(0, 0.58, -1.62, 0.07)],
      brakes: both((s) => new BoxGeometry(0.22, 0.08, 0.05).translate(s * 0.32, 0.56, 1.62)),
    });
  },
};

/** Wide off-road tyre with staggered lugs on a spoked, bolted rim. */
export function wheelGeometry(detailed = true, look: WheelLook = wheelLook('')) {
  return wheel(detailed, look).scale(look.width, 1, 1);
}

function wheel(detailed: boolean, { rim, spokes }: WheelLook) {
  const R = dimensions.wheelRadius;
  if (!detailed) {
    return merge([
      paint(new CylinderGeometry(R, R, 0.48, 12).rotateZ(Math.PI / 2), palette.rubber),
      paint(new CylinderGeometry(0.24, 0.24, 0.5, 10).rotateZ(Math.PI / 2), rim),
    ]);
  }
  const profile = [[0.27, -0.22], [R - 0.16, -0.27], [R - 0.07, -0.23], [R - 0.045, -0.1], [R - 0.045, 0.1], [R - 0.07, 0.23], [R - 0.16, 0.27], [0.27, 0.22]].map(([x, y]) => new Vector2(x, y));
  const parts = [
    paint(new LatheGeometry(profile, 24).rotateZ(Math.PI / 2), palette.rubber),
    paint(new CylinderGeometry(0.27, 0.27, 0.3, 18, 1, true).rotateZ(Math.PI / 2), STEEL), paint(new CylinderGeometry(0.26, 0.26, 0.2, 18).rotateZ(Math.PI / 2), CARBON),
    paint(new CylinderGeometry(0.07, 0.085, 0.42, 8).rotateZ(Math.PI / 2), rim),
    ...both((s) => paint(new TorusGeometry(0.275, 0.025, 5, 20).rotateY(Math.PI / 2).translate(s * 0.22, 0, 0), rim)),
    ...both((s) => Array.from({ length: spokes }, (_, i) => paint(new BoxGeometry(0.05, 0.22, 0.36 / (spokes + 0.5)).translate(s * 0.13, 0.155, 0).rotateX((i / spokes) * Math.PI * 2), rim))),
  ];
  for (let i = 0; i < 28; i++) {
    const s = i % 2 ? 1 : -1;
    const turn = (i / 28) * Math.PI * 2;
    parts.push(paint(new BoxGeometry(0.2, 0.075, 0.085).rotateY(s * 0.35).translate(s * 0.12, R - 0.037, 0).rotateX(turn), palette.rubber));
    parts.push(paint(new BoxGeometry(0.05, 0.12, 0.08).translate(s * 0.25, R - 0.11, 0).rotateX(turn), palette.rubber));
  }
  return merge(parts);
}

/** A coil-over spring around its damper, one unit tall. */
export function coilGeometry() {
  const points = [];
  for (let i = 0; i <= 60; i++) points.push(new Vector3(Math.cos((i / 9) * Math.PI * 2) * 0.095, (i / 60) * 0.8 - 0.4, Math.sin((i / 9) * Math.PI * 2) * 0.095));
  return merge([paint(new TubeGeometry(new CatmullRomCurve3(points), 60, 0.024, 4), palette.coral), paint(new CylinderGeometry(0.035, 0.05, 1, 6), palette.metal)]);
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
