import { BoxGeometry, CapsuleGeometry, CircleGeometry, CylinderGeometry, ExtrudeGeometry, LatheGeometry, PlaneGeometry, Quaternion, Shape, SphereGeometry, TorusGeometry, Vector2, Vector3, type BufferGeometry } from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { join, paint } from './geometry';
import { BODY, BODY_DEEP, palette } from './palette';
import { pipe as tube } from './props';
import { band, detail, Hull, loft, mirrored, numerals, stick, strip } from './sculpt';

/**
 * Eight kinds of vehicle on one wheelbase. The nose is at negative z, the ground is about 0.78 below zero
 * and wheels sit at x 0.98, z 1.25. Parts in a BODY colour take the racer's paint when drawn, so each car is built only once.
 */

const { carbon: BLACK, steel: STEEL, metal: CHROME, white: WHITE, gold: GOLD, coral: CORAL, rubber: RUBBER } = palette;
const LAMP = '#fff0c4';
const WOOD = '#b8743c';
const TAN = '#c58a56';
type P3 = [x: number, y: number, z: number];

const fine = <T>(make: () => T[]): T[] => (detail.fine ? make() : []);
const block = (w: number, h: number, d: number, x: number, y: number, z: number, hex: string, r = 0.03) => paint((detail.fine && r ? new RoundedBoxGeometry(w, h, d, 2, Math.min(r, w / 2.1, h / 2.1, d / 2.1)) : new BoxGeometry(w, h, d)).translate(x, y, z), hex);
const rod = (points: P3[], radius: number, hex: string = BLACK) => paint(detail.fine ? tube(points, radius, 8, points.length > 2 ? points.length * 4 : 2) : tube(points, radius, 4, points.length), hex);
/** A cylinder pointing along x, y or z. */
const can = (axis: 'x' | 'y' | 'z', r: number, length: number, x: number, y: number, z: number, hex: string, r2 = r) => {
  const g = new CylinderGeometry(r, r2, length, detail.fine ? 20 : 8);
  if (axis === 'x') g.rotateZ(Math.PI / 2);
  if (axis === 'z') g.rotateX(-Math.PI / 2);
  return paint(g.translate(x, y, z), hex);
};
const ring = (axis: 'x' | 'y' | 'z', r: number, thick: number, x: number, y: number, z: number, hex: string) => {
  const g = new TorusGeometry(r, thick, detail.fine ? 8 : 4, detail.fine ? 28 : 10);
  if (axis === 'x') g.rotateY(Math.PI / 2);
  if (axis === 'y') g.rotateX(Math.PI / 2);
  return paint(g.translate(x, y, z), hex);
};
const ball = (r: number, x: number, y: number, z: number, hex: string, sx = 1, sy = 1, sz = 1) => paint(new SphereGeometry(r, detail.fine ? 18 : 8, detail.fine ? 12 : 6).scale(sx, sy, sz).translate(x, y, z), hex);
/** A flat plate cut to a side view of [z, y] corners. */
const plate = (corners: [number, number][], width: number, x: number, hex: string, bevel = 0.015) =>
  paint(new ExtrudeGeometry(new Shape(corners.map(([z, y]) => new Vector2(z, y))), { depth: Math.max(0.002, width - bevel * 2), bevelEnabled: detail.fine, bevelSize: bevel, bevelThickness: bevel, bevelSegments: 2, curveSegments: 4 }).translate(0, 0, bevel - width / 2).rotateY(-Math.PI / 2).translate(x, 0, 0), hex);

/** What a car is made of, collected part by part. */
class Kit {
  body: BufferGeometry[] = [];
  lit: BufferGeometry[] = [];
  brakes: BufferGeometry[] = [];
  glass: BufferGeometry[] = [];
  exhausts: Exhaust[] = [];
  /** To the body, once. */
  add(...parts: (BufferGeometry | BufferGeometry[])[]) {
    this.body.push(...parts.flat());
  }
  /** To the body, on both sides. Build them for the right. */
  both(...parts: (BufferGeometry | BufferGeometry[])[]) {
    this.body.push(...mirrored(parts.flat()));
  }
  /** A round headlamp in a chrome bucket. */
  lamp(x: number, y: number, z: number, r: number, shell: string = CHROME) {
    this.both(can('z', r, r * 1.1, x, y, z + r * 0.5, shell, r * 0.55), ring('z', r, r * 0.14, x, y, z - r * 0.05, CHROME));
    this.lit.push(...mirrored([paint(new SphereGeometry(r * 0.9, 14, 6, 0, Math.PI * 2, 0, Math.PI / 2).scale(1, 0.35, 1).rotateX(-Math.PI / 2).translate(x, y, z - r * 0.05), LAMP, 1.35)]));
  }
  /** A round lamp on its own bracket, not mirrored. */
  spot(x: number, y: number, z: number, r: number) {
    this.add(can('z', r, r * 0.9, x, y, z + r * 0.45, BLACK, r * 0.7), ring('z', r, r * 0.13, x, y, z, CHROME));
    this.lit.push(paint(new CylinderGeometry(r * 0.88, r * 0.88, 0.02, detail.fine ? 16 : 8).rotateX(Math.PI / 2).translate(x, y, z - 0.01), LAMP, 1.35));
  }
  /** Exhaust tip with a glowing throat, on both sides. Boost flames come out of every one, the way it points. */
  nozzle(x: number, y: number, z: number, r: number, hex: string = CHROME, along: P3 = [0, 0, 1]) {
    const way = new Vector3(...along).normalize();
    const turn = new Quaternion().setFromUnitVectors(new Vector3(0, 0, 1), way);
    const place = (g: BufferGeometry) => g.applyQuaternion(turn).translate(x, y, z);
    this.both([can('z', r, 0.3, 0, 0, -0.15, hex, r * 0.8), ring('z', r, r * 0.17, 0, 0, 0, CHROME), can('z', r * 0.84, 0.02, 0, 0, 0.002, BLACK)].map(place));
    this.lit.push(...mirrored([place(paint(new CircleGeometry(r * 0.62, 14).translate(0, 0, 0.016), palette.thrust, 0.8))]));
    for (const side of [-1, 1]) this.exhausts.push({ at: new Vector3(side * x, y, z), way: new Vector3(side * way.x, way.y, way.z), r });
  }
  /** A number in a white disc on both sides. */
  roundel(hull: Hull, text: string, z: number, y: number, r: number, hex: string = BLACK) {
    for (const face of ['left', 'right'] as const) {
      this.add(stick(hull, face, new CircleGeometry(r * 1.12, 24), z, y, BLACK, 0.006), stick(hull, face, new CircleGeometry(r, 24), z, y, WHITE, 0.011), fine(() => [stick(hull, face, numerals(text, r * 1.15), z, y, hex, 0.017)]));
    }
  }
  /** Door mirror on a stalk. */
  mirror(x: number, y: number, z: number, hex: string = BODY) {
    this.both(rod([[x - 0.16, y - 0.09, z + 0.02], [x, y, z]], 0.018, CHROME), block(0.13, 0.1, 0.07, x + 0.03, y + 0.02, z, hex, 0.03), block(0.1, 0.07, 0.01, x + 0.03, y + 0.02, z + 0.037, CHROME, 0));
  }
  /** The dark opening the driver sits in, with a padded rim. Works on any closed hull. */
  cockpit(hull: Hull, z: number, across: number, along: number, pad: string = BLACK) {
    const hole = new CircleGeometry(1, detail.fine ? 28 : 10).scale(across, along, 1);
    this.add(stick(hull, 'top', hole, z, 0, '#17151b', 0.012));
    const n = detail.fine ? 28 : 10;
    const points = Array.from({ length: n + 1 }, (_, i): P3 => {
      const a = (i / n) * Math.PI * 2;
      const [x, at] = [Math.cos(a) * across, z + Math.sin(a) * along];
      return [x, hull.top(x, at) + 0.02, at];
    });
    this.add(rod(points, 0.045, pad));
  }
  /** Windscreen: a pane between a lower and an upper edge, in a frame. */
  screen(low: P3, high: P3, frame: string = CHROME, thick = 0.026) {
    const [w, y, z] = low;
    const [w2, y2, z2] = high;
    this.add(rod([[-w, y, z], [-w2, y2, z2]], thick, frame), rod([[w, y, z], [w2, y2, z2]], thick, frame), rod([[-w2, y2, z2], [0, y2 + 0.02, z2 - 0.05], [w2, y2, z2]], thick, frame));
    const pane = new PlaneGeometry(1, 1, 8, 1);
    const p = pane.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const [u, v] = [p.getX(i) * 2, p.getY(i) + 0.5];
      const bulge = 0.05 * (1 - u * u);
      p.setXYZ(i, u * (w + (w2 - w) * v), y + (y2 - y) * v + bulge * 0.4 * v, z + (z2 - z) * v - bulge);
    }
    pane.computeVertexNormals();
    this.glass.push(paint(pane, WHITE));
  }
  finish(seat: { y: number; z?: number; size?: number }): CarParts {
    return { body: join(this.body), glow: join(this.lit), brakes: join(this.brakes.map((g) => paint(g, WHITE))), glass: this.glass.length ? join(this.glass) : null, exhausts: this.exhausts, seat: { z: 0, size: 1.12, ...seat } };
  }
}

/** The middle of an exhaust hole, the way it points, and its radius. */
export interface Exhaust {
  at: Vector3;
  way: Vector3;
  r: number;
}

export interface CarParts {
  body: BufferGeometry;
  /** Lamps and exhaust throats. */
  glow: BufferGeometry;
  brakes: BufferGeometry;
  glass: BufferGeometry | null;
  /** Every exhaust hole, wherever this car has them. */
  exhausts: Exhaust[];
  /** Where the driver sits, and how big they are drawn. */
  seat: { y: number; z: number; size: number };
}

/** Floor pan and axles, seen from below in jumps. */
const underside = (half: number, y = -0.26) => [block(half * 2, 0.08, 3, 0, y, 0, STEEL, 0), ...[-1.25, 1.25].map((z) => can('x', 0.06, 1.5, 0, -0.3, z, STEEL)), ball(0.15, 0, -0.3, 1.25, BLACK)];
/** Finned cylinder heads either side of a crankcase, with a belt and a fan. */
const flatFour = (y: number, z: number) => [
  block(0.36, 0.32, 0.5, 0, y, z, STEEL), can('z', 0.17, 0.12, 0, y + 0.2, z + 0.18, BLACK), can('z', 0.1, 0.16, 0, y + 0.2, z + 0.2, CHROME),
  ...mirrored([...[0, 1, 2, 3].map((i) => block(0.022, 0.22 - i * 0.01, 0.46, 0.22 + i * 0.05, y, z, i % 2 ? CHROME : STEEL, 0)), ...fine(() => [-0.12, 0.12].flatMap((at) => [can('y', 0.055, 0.2, 0.13, y + 0.36, z + at, CHROME, 0.04), ring('y', 0.055, 0.012, 0.13, y + 0.46, z + at, GOLD)]))]),
];
const slats = (count: number, w: number, d: number, x: number, y: number, z: number, gap: number, hex: string = BLACK) => fine(() => Array.from({ length: count }, (_, i) => block(w, 0.02, d, x, y, z + i * gap, hex, 0)));
const jerrycan = (x: number, y: number, z: number, hex: string) => [block(0.16, 0.34, 0.26, x, y, z, hex, 0.04), ...fine(() => [block(0.17, 0.03, 0.2, x, y, z, BLACK, 0), rod([[x, y + 0.17, z - 0.07], [x, y + 0.22, z], [x, y + 0.17, z + 0.07]], 0.018, hex), can('y', 0.03, 0.05, x, y + 0.19, z + 0.1, BLACK)])];

const CARS: Record<string, () => CarParts> = {
  // All-Rounder: a rounded beach buggy. Big lamps on its nose, sweeping fenders, a flat-four hanging out of the back and a surfboard.
  skipper: () => {
    const k = new Kit();
    const tub = new Hull([[-1.95, -0.2, 0.08, 0.3], [-1.6, -0.27, 0.27, 0.46], [-1.05, -0.28, 0.43, 0.52], [-0.55, -0.3, 0.48, 0.58], [0.1, -0.3, 0.38, 0.62], [0.8, -0.3, 0.42, 0.6], [1.2, -0.2, 0.44, 0.48], [1.42, -0.08, 0.36, 0.38]], 3);
    k.add(loft(tub, BODY, 0.09), underside(0.4));
    k.both(
      band([[-1.98, -0.16], [-1.78, 0.2], [-1.3, 0.42], [-0.85, 0.28], [-0.52, -0.12], [-0.1, -0.26]], [0.5, 0.58, 0.56, 0.5, 0.36], 0.09, 0.83, BODY),
      band([[0.3, -0.26], [0.62, -0.08], [0.86, 0.3], [1.3, 0.48], [1.78, 0.26], [2.0, -0.06]], [0.36, 0.5, 0.6, 0.62, 0.54], 0.09, 0.85, BODY),
      block(0.3, 0.07, 0.95, 0.74, -0.26, 0.02, BLACK),
    );
    k.cockpit(tub, 0.24, 0.46, 0.68, TAN);
    k.add(stick(tub, 'top', strip(0.11, 1.35), -1.25, -0.09, WHITE), stick(tub, 'top', strip(0.11, 1.35), -1.25, 0.09, WHITE));
    k.roundel(tub, '7', 0.12, 0.1, 0.2);
    k.lamp(0.36, 0.42, -1.72, 0.17, BODY);
    k.screen([0.5, 0.45, -0.62], [0.42, 0.88, -0.36]);
    // Roll hoop, braces and a lamp bar.
    k.add(rod([[-0.5, 0.3, 0.86], [-0.46, 1.08, 0.82], [-0.3, 1.32, 0.8], [0.3, 1.32, 0.8], [0.46, 1.08, 0.82], [0.5, 0.3, 0.86]], 0.05, CHROME), rod([[-0.44, 0.86, 0.82], [0.44, 0.86, 0.82]], 0.032, CHROME));
    k.both(rod([[0.4, 1.2, 0.81], [0.34, 0.4, 1.5]], 0.036, CHROME));
    for (const x of [-0.24, 0, 0.24]) k.spot(x, 1.42, 0.76, 0.095);
    k.add(block(0.62, 0.5, 0.16, 0, 0.55, 0.72, TAN, 0.07), flatFour(0.24, 1.6));
    // Bumpers: front hoop and a rear cage around the engine.
    k.add(rod([[-0.42, -0.14, -1.9], [-0.36, 0.0, -2.12], [0.36, 0.0, -2.12], [0.42, -0.14, -1.9]], 0.042, CHROME), rod([[-0.3, 0.16, -1.88], [0, 0.19, -2.08], [0.3, 0.16, -1.88]], 0.034, CHROME), rod([[-0.55, 0.1, 1.5], [-0.42, 0.12, 1.98], [0.42, 0.12, 1.98], [0.55, 0.1, 1.5]], 0.04, CHROME));
    // The surfboard, slung along the left on two straps.
    const board = new Hull([[-0.95, 0.52, 0.55, 0.02], [-0.6, 0.5, 0.56, 0.15], [0.2, 0.48, 0.55, 0.21], [1.1, 0.5, 0.56, 0.15], [1.5, 0.55, 0.58, 0.03]], 2.4, 0);
    const surf = [loft(board, '#ffd75e', 0.02), stick(board, 'top', strip(0.05, 2.1), 0.2, 0, CORAL, 0.006), stick(board, 'top', strip(0.3, 0.12), 0.75, 0, '#18a9a4', 0.006), stick(board, 'top', strip(0.3, 0.12), -0.3, 0, '#18a9a4', 0.006)];
    k.add(surf.map((g) => g.rotateZ(1.2).translate(-0.24, 0.3, 0.35)), rod([[-0.6, 0.35, 0.0], [-0.78, 0.34, 0.0]], 0.025), rod([[-0.55, 0.45, 0.84], [-0.78, 0.42, 0.84]], 0.025));
    k.mirror(0.62, 0.66, -0.46, CHROME);
    k.both(can('z', 0.1, 0.05, 0.86, 0.3, 1.72, BLACK), rod([[0.3, 0.1, 1.62], [0.52, 0.0, 1.74], [0.42, 0.1, 1.86]], 0.05, CHROME));
    k.brakes.push(...mirrored([new CylinderGeometry(0.085, 0.085, 0.03, 14).rotateX(Math.PI / 2).translate(0.86, 0.3, 1.76)]));
    k.nozzle(0.4, 0.12, 2.06, 0.11);
    return k.finish({ y: 0.06 });
  },

  // Sprinter: a 1950s cigar on wire wheels, with side pipes and a tail fin.
  mantis: () => {
    const k = new Kit();
    const cigar = new Hull([[-2.3, -0.2, 0.02, 0.15], [-2.05, -0.32, 0.14, 0.29], [-1.4, -0.38, 0.32, 0.41], [-0.6, -0.4, 0.44, 0.48], [0.2, -0.4, 0.44, 0.5], [0.9, -0.38, 0.44, 0.46], [1.6, -0.28, 0.36, 0.3], [2.25, -0.06, 0.16, 0.06]], 2.3);
    k.add(loft(cigar, BODY, 0.05));
    // White nose with a deep oval mouth.
    k.add(loft(new Hull(cigar.sections.slice(0, 3).map(([z, a, b, h]) => [z, a - 0.008, b + 0.008, h + 0.008]), 2.3), WHITE, 0.05, -2.3, -1.88));
    k.add(paint(new TorusGeometry(0.15, 0.035, 10, 28).scale(1.15, 0.8, 1).translate(0, -0.09, -2.29), CHROME), paint(new CylinderGeometry(0.15, 0.15, 0.03, 24).rotateX(Math.PI / 2).scale(1.15, 0.8, 1).translate(0, -0.09, -2.29), BLACK), fine(() => [-0.1, -0.05, 0, 0.05, 0.1].map((x) => block(0.012, 0.2, 0.02, x, -0.09, -2.31, CHROME, 0))));
    k.cockpit(cigar, 0.24, 0.36, 0.52, '#8a4a30');
    // Headrest running into the fin.
    k.add(loft(new Hull([[0.72, 0.36, 0.92, 0.2], [1.1, 0.3, 0.86, 0.17], [1.7, 0.2, 0.62, 0.09], [2.2, 0.06, 0.34, 0.03]], 2.3), BODY, 0.05), plate([[1.0, 0.8], [1.62, 1.2], [2.12, 1.24], [2.28, 0.1], [1.6, 0.3]], 0.06, 0, BODY, 0.025), plate([[1.42, 1.02], [1.62, 1.14], [2.05, 1.17], [2.09, 0.98]], 0.075, 0, WHITE, 0.01), block(0.26, 0.2, 0.06, 0, 0.7, 0.71, '#8a4a30', 0.03));
    k.roundel(cigar, '3', -1.12, 0.0, 0.23);
    k.add(stick(cigar, 'top', strip(0.16, 1.35), -1.2, 0, WHITE), fine(() => [-1.62, -0.72].map((z) => stick(cigar, 'top', strip(0.74, 0.045), z, 0, '#8a4a30', 0.014))));
    k.both(slats(6, 0.012, 0.05, 0.505, 0.18, 0.12, 0.1, BLACK));
    // Four headers a side into one long pipe.
    k.both(...[0, 1, 2, 3].map((i) => rod([[0.38, 0.06, -0.95 + i * 0.18], [0.56, 0.05, -0.88 + i * 0.18], [0.62, -0.06, -0.72 + i * 0.18]], 0.042, CHROME)), rod([[0.62, -0.06, -0.8], [0.63, -0.08, 0.2], [0.6, -0.06, 1.2], [0.56, 0.0, 1.62]], 0.075, CHROME), fine(() => [band([[-0.05, 0.01], [0.75, 0.01]], 0.08, 0.02, 0.635, BLACK)]));
    // Bare suspension: the wheels stand well clear.
    k.both(...[-1.25, 1.25].flatMap((z) => [rod([[0.28, 0.12, z - 0.16], [0.82, -0.18, z]], 0.028, CHROME), rod([[0.28, 0.12, z + 0.16], [0.82, -0.18, z]], 0.028, CHROME), rod([[0.3, -0.3, z - 0.22], [0.82, -0.36, z]], 0.03), rod([[0.3, -0.3, z + 0.22], [0.82, -0.36, z]], 0.03)]));
    k.lamp(0.27, 0.2, -1.92, 0.085);
    k.screen([0.34, 0.45, -0.34], [0.24, 0.68, -0.2], CHROME, 0.016);
    k.mirror(0.5, 0.56, -0.3, CHROME);
    k.add(can('y', 0.06, 0.03, -0.12, 0.52, 1.08, CHROME));
    k.brakes.push(...mirrored([new SphereGeometry(0.06, 10, 8).scale(1, 1, 1.4).translate(0.16, 0.2, 1.92)]));
    k.nozzle(0.56, 0.02, 1.76, 0.1);
    return k.finish({ y: 0.02 });
  },

  // Bruiser: a square expedition truck with a rack, a snorkel and a spare on the back.
  boulder: () => {
    const k = new Kit();
    const lower = new Hull([[-1.75, -0.2, 0.4, 0.62], [-1.2, -0.24, 0.42, 0.66], [0, -0.26, 0.56, 0.74], [1.2, -0.24, 0.56, 0.72], [1.72, -0.18, 0.56, 0.7]], 9);
    const bonnet = new Hull([[-1.78, 0.2, 0.62, 0.62], [-1.1, 0.24, 0.7, 0.65], [-0.52, 0.24, 0.74, 0.68]], 8);
    const tail = new Hull([[0.98, 0.3, 0.86, 0.74], [1.74, 0.3, 0.86, 0.72]], 9);
    k.add(loft(lower, BODY, 0.05), loft(bonnet, BODY, 0.06), loft(tail, BODY, 0.05), underside(0.55));
    k.add(block(1.16, 0.05, 1.42, 0, 0.56, 0.24, '#17151b', 0));
    // Face: black grille panel, chrome bars, square indicators, round lamps.
    k.add(block(1.16, 0.36, 0.06, 0, 0.36, -1.79, BLACK, 0.03), [-0.08, 0, 0.08].map((y) => block(0.5, 0.035, 0.05, 0, 0.36 + y, -1.82, CHROME, 0.01)));
    k.lamp(0.41, 0.38, -1.84, 0.13);
    k.both(block(0.1, 0.06, 0.05, 0.5, 0.17, -1.79, GOLD, 0.01));
    // Winch bumper and bull bar.
    k.add(block(1.7, 0.2, 0.26, 0, -0.06, -1.98, BLACK, 0.05), can('x', 0.09, 0.42, 0, 0.09, -2.0, STEEL), rod([[-0.44, 0, -2.08], [-0.44, 0.42, -2.12], [-0.3, 0.6, -2.02], [0.3, 0.6, -2.02], [0.44, 0.42, -2.12], [0.44, 0, -2.08]], 0.045, CHROME));
    k.both(ring('y', 0.07, 0.022, 0.62, -0.08, -2.12, CORAL), rod([[0.18, 0, -2.08], [0.18, 0.6, -2.02]], 0.032, CHROME));
    // Slab fenders with a flat top.
    const guard = (z: number) => band([[z - 0.72, -0.02], [z - 0.6, 0.34], [z - 0.34, 0.47], [z + 0.34, 0.47], [z + 0.6, 0.34], [z + 0.72, -0.02]], 0.56, 0.09, 0.98, BLACK, 6);
    k.both(guard(-1.25), guard(1.25), fine(() => [-1.25, 1.25].flatMap((z) => [-0.24, 0, 0.24].map((at) => can('y', 0.022, 0.02, 1.18, 0.52, z + at, CHROME)))));
    k.both(block(0.26, 0.07, 1.04, 0.92, -0.24, 0, STEEL, 0.02), slats(8, 0.22, 0.03, 0.92, -0.2, -0.42, 0.12, BLACK));
    // Doors: seam, handle and a pale panel.
    for (const face of ['left', 'right'] as const) k.add(stick(lower, face, strip(0.94, 0.62), 0.12, 0.16, BODY_DEEP, 0.004), stick(lower, face, strip(0.9, 0.58), 0.12, 0.16, BODY, 0.008), stick(lower, face, strip(0.9, 0.12, 0.3), 0.12, 0.0, WHITE, 0.013), fine(() => [stick(lower, face, numerals('88', 0.24), 0.12, 0.28, WHITE, 0.014)]));
    k.both(block(0.04, 0.04, 0.16, 0.77, 0.34, 0.46, CHROME, 0.01));
    k.screen([0.62, 0.72, -0.5], [0.58, 1.3, -0.34], BLACK, 0.045);
    // Cage and rack.
    k.both(rod([[0.58, 1.3, -0.34], [0.6, 1.36, 0.3], [0.6, 1.36, 1.0], [0.64, 0.82, 1.5]], 0.05), rod([[0.6, 1.36, 0.95], [0.66, 0.8, 0.98]], 0.05), rod([[0.7, 1.46, -0.26], [0.7, 1.46, 1.2]], 0.032, STEEL), ...[-0.2, 0.45, 1.1].map((z) => rod([[0.6, 1.36, z], [0.7, 1.46, z]], 0.026, STEEL)));
    k.add([-0.26, 0.1, 0.46, 0.82, 1.2].map((z) => rod([[-0.7, 1.46, z], [0.7, 1.46, z]], 0.026, STEEL)), rod([[-0.6, 1.36, 0.95], [0.6, 1.36, 0.95]], 0.045));
    k.add(block(0.6, 0.24, 0.5, -0.28, 1.6, 0.78, WOOD, 0.03), block(0.62, 0.04, 0.06, -0.28, 1.66, 0.64, BLACK, 0), block(0.62, 0.04, 0.06, -0.28, 1.66, 0.92, BLACK, 0), can('x', 0.13, 0.56, 0.34, 1.6, 0.98, '#4d7a5a'), jerrycan(0.2, 1.65, 0.5, CORAL), jerrycan(0.42, 1.65, 0.5, CORAL));
    k.add(block(1.2, 0.05, 0.05, 0, 1.45, -0.36, BLACK, 0));
    for (const x of [-0.48, -0.16, 0.16, 0.48]) k.spot(x, 1.52, -0.36, 0.105);
    // Snorkel and aerial.
    k.add(rod([[0.66, 0.6, -0.8], [0.76, 0.72, -0.62], [0.72, 1.3, -0.42]], 0.055), block(0.15, 0.15, 0.17, 0.72, 1.36, -0.45, BLACK, 0.04), rod([[-0.62, 0.7, -0.75], [-0.68, 1.95, -0.55]], 0.012, STEEL), ball(0.045, -0.68, 1.97, -0.55, GOLD));
    // Spare on the tailgate.
    k.add(paint(new TorusGeometry(0.33, 0.15, detail.fine ? 12 : 6, detail.fine ? 28 : 12).translate(0, 0.62, 1.92), RUBBER), can('z', 0.24, 0.16, 0, 0.62, 1.9, STEEL), can('z', 0.2, 0.18, 0, 0.62, 1.91, BLACK), can('z', 0.1, 0.22, 0, 0.62, 1.91, GOLD), fine(() => Array.from({ length: 22 }, (_, i) => paint(new BoxGeometry(0.1, 0.05, 0.26).translate(0, 0.48, 0).rotateZ((i / 22) * Math.PI * 2).translate(0, 0.62, 1.92), RUBBER))));
    k.add(block(1.5, 0.16, 0.2, 0, -0.1, 1.86, BLACK, 0.04), block(0.62, 0.62, 0.16, 0, 0.82, 0.86, BLACK, 0.06));
    k.both(block(0.16, 0.3, 0.05, 0.58, 0.62, 1.74, BLACK, 0.02), slats(4, 0.012, 0.09, 0.66, 0.5, -1.0, 0.12));
    k.mirror(0.84, 0.92, -0.42, BLACK);
    k.brakes.push(...mirrored([new BoxGeometry(0.11, 0.24, 0.03).translate(0.58, 0.62, 1.775)]));
    k.nozzle(0.56, -0.14, 2.02, 0.12, STEEL);
    return k.finish({ y: 0.24 });
  },

  // Drifter: a low, wide roadster with a huge wing and neon underneath.
  skate: () => {
    const k = new Kit();
    const shell = new Hull([[-2.15, -0.46, -0.24, 0.66], [-1.9, -0.52, -0.04, 0.76], [-1.25, -0.52, 0.16, 0.72], [-0.5, -0.52, 0.3, 0.84], [0.3, -0.52, 0.32, 0.88], [0.85, -0.5, 0.36, 0.8], [1.25, -0.46, 0.4, 0.72], [1.8, -0.36, 0.38, 0.76], [2.0, -0.26, 0.3, 0.72]], 4.2);
    k.add(loft(shell, BODY, 0.09));
    // Fenders that swell out of the body.
    k.both(
      band([[-2.0, -0.4], [-1.86, -0.04], [-1.5, 0.21], [-1.15, 0.26], [-0.78, 0.12], [-0.5, -0.22]], [0.3, 0.46, 0.56, 0.58, 0.5, 0.3], 0.13, 0.87, BODY),
      band([[0.5, -0.24], [0.74, 0.14], [1.08, 0.36], [1.45, 0.38], [1.8, 0.22], [2.0, -0.12]], [0.34, 0.54, 0.62, 0.62, 0.5, 0.36], 0.14, 0.89, BODY),
      plate([[-0.62, -0.56], [-0.58, -0.4], [0.58, -0.34], [0.62, -0.56]], 0.16, 0.9, BLACK),
      // Intake ahead of the rear wheel.
      block(0.06, 0.24, 0.22, 0.9, -0.08, 0.52, BLACK, 0.02),
    );
    // Mouth, splitter and slanted eyes.
    k.add(block(1.02, 0.16, 0.12, 0, -0.38, -2.12, BLACK, 0.04), rod([[-0.46, -0.34, -2.185], [0.46, -0.34, -2.185]], 0.014, CHROME), rod([[-0.46, -0.41, -2.185], [0.46, -0.41, -2.185]], 0.014, CHROME), block(1.9, 0.035, 0.34, 0, -0.55, -2.08, BLACK, 0.01));
    k.both(block(0.22, 0.13, 0.08, 0.72, -0.34, -1.98, BLACK, 0.03), rod([[0.5, -0.38, -2.1], [0.56, -0.53, -2.18]], 0.014, CHROME), plate([[-2.24, -0.56], [-2.2, -0.34], [-1.84, -0.3], [-1.8, -0.56]], 0.03, 0.96, BODY));
    // Pop-up headlamps.
    k.both(block(0.36, 0.2, 0.2, 0.42, 0.13, -1.6, BODY, 0.04), block(0.31, 0.15, 0.03, 0.42, 0.14, -1.7, BLACK, 0.02), block(0.34, 0.07, 0.05, 0.5, -0.2, -2.06, GOLD, 0.02));
    k.lit.push(...mirrored([paint(new BoxGeometry(0.26, 0.105, 0.03).translate(0.42, 0.14, -1.712), LAMP, 1.4)]));
    // Two-tone bonnet with vents, offset stripes.
    k.add(stick(shell, 'top', strip(0.86, 0.95), -1.12, 0, BODY_DEEP, 0.006), stick(shell, 'top', strip(0.09, 1.2), -1.24, -0.28, WHITE, 0.012), stick(shell, 'top', strip(0.04, 1.2), -1.24, -0.19, WHITE, 0.012));
    k.both(fine(() => [0, 1, 2].map((i) => block(0.22, 0.03, 0.045, 0.24, shell.top(0.24, -1.0 + i * 0.1) + 0.012, -1.0 + i * 0.1, BLACK, 0))));
    k.cockpit(shell, 0.26, 0.6, 0.62);
    k.add(block(0.1, 0.12, 1.0, 0, 0.32, 0.26, BODY_DEEP, 0.03));
    k.screen([0.64, 0.31, -0.62], [0.5, 0.7, -0.18], BLACK, 0.03);
    // Humps behind the seats.
    k.both(loft(new Hull([[0.72, 0.26, 0.66, 0.17], [1.15, 0.26, 0.58, 0.16], [1.8, 0.28, 0.42, 0.1]], 2.6, 0.32), BODY, 0.05), block(0.24, 0.2, 0.05, 0.32, 0.5, 0.72, BLACK, 0.03), rod([[0.18, 0.5, 0.76], [0.2, 0.82, 0.8], [0.44, 0.82, 0.8], [0.46, 0.5, 0.76]], 0.03, CHROME));
    for (const face of ['left', 'right'] as const) k.add(stick(shell, face, strip(1.0, 0.09, 0.8), 0.0, 0.08, WHITE, 0.01), stick(shell, face, strip(1.0, 0.03, 0.8), 0.0, -0.01, GOLD, 0.01), fine(() => [stick(shell, face, numerals('24', 0.24), 0.0, -0.18, WHITE, 0.012)]));
    // The wing, on two swan necks.
    k.add(band([[1.55, 0.98], [1.75, 1.0], [2.05, 1.1]], 1.92, 0.05, 0, BLACK), band([[1.98, 1.13], [2.08, 1.18], [2.2, 1.28]], 1.92, 0.035, 0, BODY));
    k.both(plate([[1.42, 0.84], [1.48, 1.12], [2.26, 1.34], [2.22, 0.86]], 0.035, 0.97, BODY), plate([[1.46, 0.9], [1.49, 1.0], [2.23, 1.0], [2.22, 0.9]], 0.045, 0.97, WHITE, 0.006), rod([[0.36, 0.34, 1.7], [0.38, 0.8, 1.62], [0.4, 1.1, 1.72], [0.4, 1.04, 1.86]], 0.035, CHROME));
    // Tail: lamp panel, diffuser fins and four pipes.
    k.add(block(1.3, 0.16, 0.05, 0, 0.12, 2.0, BLACK, 0.03), block(1.26, 0.16, 0.3, 0, -0.42, 1.88, BLACK, 0.03), fine(() => [-0.45, -0.15, 0.15, 0.45].map((x) => plate([[1.7, -0.52], [1.8, -0.34], [2.14, -0.3], [2.14, -0.5]], 0.025, x, BLACK, 0.005))));
    k.both(ring('z', 0.07, 0.014, 0.24, 0.12, 2.03, CHROME), ring('z', 0.07, 0.014, 0.46, 0.12, 2.03, CHROME));
    k.brakes.push(...mirrored([0.24, 0.46].map((x) => new CylinderGeometry(0.06, 0.06, 0.03, 14).rotateX(Math.PI / 2).translate(x, 0.12, 2.03))));
    k.mirror(0.86, 0.46, -0.44);
    k.nozzle(0.36, -0.24, 2.14, 0.09);
    k.nozzle(0.14, -0.24, 2.14, 0.075);
    // Neon along the sills.
    k.lit.push(...mirrored([paint(new BoxGeometry(0.05, 0.03, 1.1).translate(0.84, -0.585, 0), palette.cyan, 1.5)]), paint(new BoxGeometry(1.0, 0.03, 0.05).translate(0, -0.575, 1.96), palette.cyan, 1.5));
    return k.finish({ y: -0.14, size: 1.08 });
  },

  // Hairpin: a dirt-track sprint car, all roof wing and rear tyre.
  hairpin: () => {
    const k = new Kit();
    const nose = new Hull([[-2.1, -0.18, 0.08, 0.2], [-1.6, -0.26, 0.26, 0.3], [-0.9, -0.28, 0.46, 0.36], [-0.45, -0.28, 0.56, 0.4], [0.2, -0.28, 0.36, 0.42], [0.95, -0.26, 0.4, 0.4]], 4);
    const tank = new Hull([[0.9, -0.12, 0.6, 0.3], [1.15, -0.2, 0.78, 0.43], [1.65, -0.18, 0.76, 0.45], [2.05, 0.0, 0.5, 0.3]], 2.5);
    k.add(loft(nose, BODY, 0.06), loft(tank, BODY, 0.1), underside(0.3));
    k.cockpit(nose, 0.24, 0.36, 0.56);
    k.add(stick(tank, 'top', strip(0.3, 1.0), 1.5, 0, GOLD), stick(nose, 'top', strip(0.24, 1.3), -1.2, 0, GOLD));
    k.roundel(tank, '9', 1.42, 0.28, 0.26);
    // Cage, tight around the driver.
    k.both(rod([[0.4, 0.5, -0.5], [0.38, 1.1, -0.16], [0.36, 1.26, 0.1], [0.36, 1.26, 0.66], [0.38, 0.4, 0.94]], 0.042, CHROME), rod([[0.42, 0.34, -0.42], [0.46, 0.62, 0.2], [0.42, 0.7, 0.86]], 0.034, CHROME), rod([[0.36, 1.24, 0.64], [0.3, 0.7, 1.24]], 0.034, CHROME));
    k.add(rod([[-0.36, 1.26, 0.1], [0.36, 1.26, 0.1]], 0.038, CHROME), rod([[-0.36, 1.26, 0.66], [0.36, 1.26, 0.66]], 0.038, CHROME), rod([[-0.38, 1.08, -0.18], [0.38, 1.08, -0.18]], 0.034, CHROME), block(0.5, 0.6, 0.12, 0, 0.62, 0.78, BLACK, 0.05));
    // The wing: a cambered board tilted forward between tall side plates.
    const lift = 1.62;
    k.add(band([[-0.62, lift - 0.16], [-0.3, lift - 0.02], [0.3, lift + 0.08], [1.05, lift + 0.26]], 1.5, 0.07, 0, BODY, 5), band([[-0.3, lift + 0.022], [0.3, lift + 0.122], [0.98, lift + 0.285]], 0.4, 0.012, 0, GOLD), band([[1.0, lift + 0.27], [1.08, lift + 0.4]], 1.5, 0.04, 0, BLACK));
    const board = [[-0.78, lift - 0.34], [-0.72, lift + 0.12], [0.2, lift + 0.34], [1.16, lift + 0.54], [1.2, lift - 0.02], [0.2, lift - 0.24]] as [number, number][];
    k.both(plate(board, 0.04, 0.77, BODY), plate(board.map(([z, y]) => [0.21 + (z - 0.21) * 0.86, lift + 0.1 + (y - lift - 0.1) * 0.72]), 0.05, 0.77, WHITE, 0.006), rod([[0.34, 1.24, 0.1], [0.4, lift, 0.0]], 0.028), rod([[0.34, 1.24, 0.62], [0.4, lift + 0.1, 0.7]], 0.028));
    k.add(fine(() => [-1, 1].map((s) => {
      const g = numerals('9', 0.36);
      const p = g.attributes.position;
      for (let i = 0; i < p.count; i++) p.setXYZ(i, s * 0.8, p.getY(i) + lift + 0.12, 0.25 - s * p.getX(i));
      g.computeVertexNormals();
      return paint(g, BLACK);
    })));
    // Front wing over the nose.
    k.add(band([[-2.12, 0.22], [-1.9, 0.27], [-1.58, 0.42]], 1.06, 0.045, 0, BODY));
    k.both(plate([[-2.2, 0.1], [-2.16, 0.36], [-1.52, 0.56], [-1.5, 0.24]], 0.03, 0.54, GOLD, 0.008), rod([[0.18, 0.1, -1.86], [0.2, 0.28, -1.86]], 0.022, CHROME));
    // V8 with stacks. The headers run down both sides, then up over the axle to end clear of the fat rear tyres.
    k.both(block(0.2, 0.17, 0.62, 0.3, 0.42, -0.92, GOLD, 0.04), ...[0, 1, 2, 3].map((i) => rod([[0.38, 0.36, -1.15 + i * 0.15], [0.56, 0.28, -1.1 + i * 0.15], [0.6, 0.06, -0.92 + i * 0.13]], 0.036, CHROME)), rod([[0.6, 0.06, -0.95], [0.62, 0.02, 0.0], [0.6, 0.06, 0.55], [0.59, 0.38, 0.92], [0.57, 0.52, 1.25], [0.52, 0.48, 1.7], [0.5, 0.42, 2.0]], 0.066, CHROME));
    k.add(fine(() => [-1, 1].flatMap((s) => [0, 1, 2, 3].flatMap((i) => [can('y', 0.055, 0.22, s * 0.1, 0.64, -1.14 + i * 0.14, CHROME, 0.035), can('y', 0.045, 0.01, s * 0.1, 0.752, -1.14 + i * 0.14, BLACK)]))));
    // Nerf bars.
    k.both(rod([[0.4, -0.2, -0.45], [0.82, -0.22, -0.3], [0.86, -0.22, 0.4], [0.4, -0.2, 0.58]], 0.036, CHROME));
    k.add(rod([[-0.3, -0.16, -2.0], [-0.24, 0.02, -2.3], [0.24, 0.02, -2.3], [0.3, -0.16, -2.0]], 0.034, CHROME), rod([[-0.34, 0.0, 1.9], [-0.3, 0.06, 2.24], [0.3, 0.06, 2.24], [0.34, 0.0, 1.9]], 0.036, CHROME));
    k.lamp(0.15, -0.02, -2.12, 0.065);
    k.brakes.push(new BoxGeometry(0.28, 0.1, 0.03).translate(0, 0.28, 2.06));
    k.nozzle(0.49, 0.4, 2.12, 0.1);
    return k.finish({ y: 0.06, size: 1.02 });
  },

  // Ram: an old round-fendered breakdown truck with a plough.
  ram: () => {
    const k = new Kit();
    const bonnet = new Hull([[-1.55, -0.12, 0.58, 0.36], [-1.2, -0.18, 0.7, 0.44], [-0.5, -0.24, 0.8, 0.62]], 2.8);
    const cab = new Hull([[-0.62, -0.26, 0.76, 0.66], [0.1, -0.28, 0.6, 0.76], [0.85, -0.28, 0.78, 0.74], [1.02, -0.24, 0.78, 0.7]], 4);
    const bed = new Hull([[1.0, -0.2, 0.44, 0.64], [1.85, -0.16, 0.46, 0.62]], 7);
    k.add(loft(bonnet, BODY, 0.08), loft(cab, BODY, 0.08), loft(bed, BODY_DEEP, 0.05), underside(0.5));
    k.cockpit(cab, 0.24, 0.54, 0.56, TAN);
    // Waterfall grille between big lamps.
    k.add(loft(new Hull([[-1.72, -0.12, 0.56, 0.3, 0.25], [-1.5, -0.14, 0.62, 0.34, 0.2]], 3), BLACK, 0.04), [-0.2, -0.12, -0.04, 0.04, 0.12, 0.2].map((x) => rod([[x * 0.7, 0.56, -1.66], [x, 0.36, -1.745], [x, -0.1, -1.745]], 0.018, CHROME)), rod([[-0.02, 0.72, -1.2], [0, 0.62, -1.68], [0, 0.4, -1.76]], 0.024, CHROME));
    k.both(slats(5, 0.012, 0.05, 0.565, 0.36, -1.05, 0.11, BLACK));
    // Pontoon fenders into running boards.
    k.both(
      band([[-1.92, -0.2], [-1.74, 0.2], [-1.3, 0.42], [-0.9, 0.3], [-0.6, -0.08], [-0.3, -0.24]], [0.4, 0.54, 0.58, 0.54, 0.44], 0.2, 0.9, BODY, 2.6),
      band([[0.52, -0.22], [0.72, 0.12], [1.1, 0.42], [1.42, 0.42], [1.8, 0.2], [2.02, -0.2]], [0.4, 0.54, 0.6, 0.58, 0.46], 0.2, 0.92, BODY, 2.6),
      block(0.34, 0.06, 1.1, 0.88, -0.27, 0.08, BLACK, 0.02), slats(7, 0.28, 0.03, 0.88, -0.235, -0.36, 0.14, CHROME),
    );
    k.lamp(0.55, 0.5, -1.62, 0.16, BODY);
    k.screen([0.58, 0.74, -0.52], [0.5, 1.1, -0.34], BLACK, 0.035);
    // Twin stacks behind the cab.
    k.both(can('y', 0.085, 1.0, 0.56, 0.98, 1.1, CHROME), can('y', 0.1, 0.4, 0.56, 0.86, 1.1, STEEL), rod([[0.56, 1.46, 1.1], [0.57, 1.58, 1.14], [0.58, 1.65, 1.26]], 0.085, CHROME), fine(() => [0, 1, 2].map((i) => block(0.02, 0.24, 0.03, 0.56 + (i - 1) * 0.05, 0.86, 1.2, BLACK, 0))));
    k.add(block(0.9, 0.42, 0.14, 0, 0.86, 0.84, TAN, 0.06), fine(() => [-0.3, -0.1, 0.1, 0.3].map((x) => block(0.012, 0.4, 0.15, x, 0.86, 0.835, WOOD, 0))));
    k.nozzle(0.585, 1.69, 1.4, 0.09, CHROME, [0.02, 0.22, 0.97]);
    // Crane arm with a hook.
    k.both(rod([[0.3, 0.44, 1.1], [0.08, 0.98, 1.95]], 0.045, GOLD), rod([[0.3, 0.44, 1.72], [0.12, 0.8, 1.72]], 0.035, GOLD));
    k.add(can('x', 0.09, 0.2, 0, 1.0, 1.98, STEEL), rod([[0, 0.98, 2.06], [0, 0.6, 2.08]], 0.014, BLACK), paint(new TorusGeometry(0.075, 0.024, 8, 16, 4.6).rotateZ(2.4).translate(0, 0.52, 2.08), CORAL), can('x', 0.13, 0.4, 0, 0.52, 1.24, STEEL));
    // The plough: two curved faces, a steel edge and hazard stripes.
    const face: [number, number][] = [[-0.02, -0.56], [0.1, -0.3], [0.13, 0.0], [0.02, 0.34]];
    const swing = (g: BufferGeometry) => g.rotateY(-0.36).translate(0.56, 0.02, -2.2);
    k.both(swing(band(face, 1.26, 0.07, 0, GOLD, 8)), swing(block(1.28, 0.12, 0.05, 0, -0.55, -0.03, STEEL, 0.01)), swing(rod([[-0.62, 0.36, 0.02], [0.62, 0.36, 0.02]], 0.045, STEEL)), ...[-0.42, 0, 0.42].map((x) => swing(band(face.map(([z, y]) => [z - 0.04, y * 0.94]), 0.17, 0.012, x, BLACK))), ...fine(() => [-0.5, 0.1].map((x) => swing(plate([[0.1, -0.4], [0.16, 0.2], [0.24, 0.1], [0.24, -0.3]], 0.04, x, STEEL)))));
    k.both(rod([[0.42, -0.14, -1.4], [0.5, -0.16, -2.04]], 0.065, STEEL), rod([[0.36, 0.24, -1.6], [0.44, 0.14, -2.06]], 0.045, CHROME));
    for (const side of ['left', 'right'] as const) k.add(stick(cab, side, new CircleGeometry(0.25, 24), 0.12, 0.18, WHITE, 0.008), fine(() => [stick(cab, side, numerals('54', 0.24), 0.12, 0.18, BLACK, 0.014)]));
    k.mirror(0.82, 0.86, -0.4, CHROME);
    k.both(can('z', 0.09, 0.05, 0.92, 0.28, 1.86, BLACK), rod([[0.5, -0.2, 1.4], [0.5, -0.1, 1.8]], 0.06, STEEL));
    k.brakes.push(...mirrored([new CylinderGeometry(0.075, 0.075, 0.03, 14).rotateX(Math.PI / 2).translate(0.92, 0.28, 1.895)]));
    k.add(block(1.3, 0.14, 0.1, 0, -0.06, 1.95, CHROME, 0.04));
    k.nozzle(0.44, 0.12, 2.0, 0.11, STEEL);
    return k.finish({ y: 0.22 });
  },

  // Rally: a boxy little hatchback with a lamp pod, a roof and stripes all over.
  rally: () => {
    const k = new Kit();
    const lower = new Hull([[-1.95, -0.3, 0.12, 0.66], [-1.75, -0.38, 0.3, 0.72], [-1.2, -0.4, 0.4, 0.72], [-0.55, -0.4, 0.5, 0.8], [0.4, -0.4, 0.5, 0.82], [1.25, -0.4, 0.52, 0.74], [1.85, -0.34, 0.5, 0.72]], 6);
    const roof = new Hull([[-0.12, 1.16, 1.24, 0.56], [0.4, 1.18, 1.31, 0.6], [1.1, 1.17, 1.3, 0.6], [1.52, 1.14, 1.24, 0.57]], 5);
    k.add(loft(lower, BODY, 0.08), loft(roof, BODY, 0.05), underside(0.5, -0.38));
    k.add(stick(lower, 'top', strip(1.16, 1.86), 0.5, 0, '#17151b', 0.008));
    // Pillars, side glass and a sloping hatch.
    k.both(
      band([[-0.62, 0.48], [-0.1, 1.2]], 0.07, 0.07, 0.6, BLACK), band([[0.72, 0.48], [0.68, 1.22]].map(([z, y]) => [z + 0.0001 * y, y] as [number, number]), 0.07, 0.1, 0.65, BODY), band([[1.44, 1.22], [1.84, 0.5]], 0.09, 0.14, 0.6, BODY),
    );
    const pane = (corners: P3[]) => {
      const g = new PlaneGeometry(1, 1);
      corners.forEach((c, i) => g.attributes.position.setXYZ(i, ...c));
      g.computeVertexNormals();
      return paint(g, WHITE);
    };
    k.glass.push(...mirrored([pane([[0.6, 1.18, 1.42], [0.6, 1.18, 0.74], [0.68, 0.52, 1.76], [0.68, 0.52, 0.78]])]), pane([[-0.54, 1.18, 1.5], [0.54, 1.18, 1.5], [-0.58, 0.54, 1.84], [0.58, 0.54, 1.84]]));
    k.screen([0.6, 0.5, -0.62], [0.53, 1.17, -0.1], BLACK, 0.03);
    // Square arches.
    const guard = (z: number) => band([[z - 0.68, -0.24], [z - 0.56, 0.12], [z - 0.3, 0.3], [z + 0.3, 0.32], [z + 0.56, 0.14], [z + 0.68, -0.24]], 0.44, 0.1, 0.93, BODY, 5);
    k.both(guard(-1.25), guard(1.25), plate([[-0.6, -0.44], [-0.56, -0.28], [0.56, -0.28], [0.6, -0.44]], 0.12, 0.86, BLACK));
    // Face: grille, square lamps, bumper with tow strap, and the lamp pod.
    k.add(block(1.2, 0.2, 0.05, 0, 0.08, -1.93, BLACK, 0.02), block(1.5, 0.2, 0.18, 0, -0.22, -1.96, WHITE, 0.05), block(0.56, 0.1, 0.05, 0, -0.22, -2.05, BLACK, 0.02), block(0.05, 0.16, 0.02, 0.5, -0.28, -2.06, CORAL, 0));
    k.both(block(0.27, 0.17, 0.05, 0.42, 0.08, -1.95, CHROME, 0.03));
    k.lit.push(...mirrored([paint(new BoxGeometry(0.22, 0.12, 0.03).translate(0.42, 0.08, -1.975), LAMP, 1.35)]));
    k.add(block(1.06, 0.3, 0.16, 0, 0.42, -1.72, BLACK, 0.06));
    for (const x of [-0.38, -0.13, 0.13, 0.38]) k.spot(x, 0.42, -1.82, 0.115);
    // Livery: three slanted stripes, a number plate on each door, a big one on the roof.
    for (const side of ['left', 'right'] as const) {
      k.add([WHITE, CORAL, GOLD].map((hex, i) => stick(lower, side, strip(0.13, 0.84, side === 'left' ? 0.5 : -0.5), 0.54 + i * 0.15, 0.06, hex, 0.008)), stick(lower, side, strip(0.6, 0.5), -0.08, 0.1, WHITE, 0.012), fine(() => [stick(lower, side, numerals('12', 0.34), -0.08, 0.1, BLACK, 0.018)]));
    }
    k.add(stick(roof, 'top', strip(0.62, 0.62), 0.82, 0, WHITE), fine(() => [stick(roof, 'top', numerals('12', 0.42), 0.82, 0, BLACK, 0.016)]), [CORAL, GOLD].map((hex, i) => stick(lower, 'top', strip(0.16, 0.86), -1.1, 0.3 + i * 0.17, hex)), stick(lower, 'top', strip(0.16, 0.86), -1.1, 0.13, WHITE));
    k.add(loft(new Hull([[0.0, 1.22, 1.4, 0.16], [0.3, 1.24, 1.42, 0.16], [0.5, 1.26, 1.32, 0.12]], 4), BODY_DEEP, 0.03), block(0.24, 0.09, 0.02, 0, 1.34, -0.005, BLACK, 0));
    // Hatch spoiler, bumper, mudflaps, bonnet pins, aerial.
    k.add(band([[1.42, 1.28], [1.64, 1.33], [1.9, 1.42]], 1.26, 0.05, 0, BODY), block(1.5, 0.2, 0.16, 0, -0.2, 1.9, WHITE, 0.05), rod([[0.4, 1.28, 1.2], [0.42, 1.8, 1.42]], 0.01, STEEL));
    k.both(plate([[1.4, 1.2], [1.44, 1.36], [1.94, 1.48], [1.9, 1.3]], 0.03, 0.63, BODY), block(0.38, 0.4, 0.025, 0.98, -0.36, -0.62, CORAL, 0), block(0.38, 0.4, 0.025, 0.98, -0.36, 1.9, CORAL, 0), fine(() => [can('y', 0.03, 0.02, 0.48, lower.top(0.48, -1.55) + 0.01, -1.55, CHROME)]), block(0.18, 0.28, 0.05, 0.6, 0.24, 1.83, BLACK, 0.02));
    k.mirror(0.92, 0.66, -0.42);
    k.add(block(0.6, 0.6, 0.12, 0, 0.62, 0.74, CORAL, 0.06), rod([[-0.5, 0.5, 0.95], [-0.46, 1.12, 0.92], [0.46, 1.12, 0.92], [0.5, 0.5, 0.95]], 0.034, WHITE), rod([[-0.46, 1.1, 0.92], [0.5, 0.54, 0.95]], 0.026, WHITE));
    k.brakes.push(...mirrored([new BoxGeometry(0.13, 0.22, 0.03).translate(0.6, 0.24, 1.86)]));
    k.nozzle(0.4, -0.34, 1.98, 0.09);
    return k.finish({ y: 0.02, size: 1.02 });
  },

  // Hopper: a wooden-decked speedboat on balloon tyres, with an outboard on the back.
  hopper: () => {
    const k = new Kit();
    const sections: [number, number, number, number, number][] = [[-2.3, 0.5, 0.76, 0.04, -0.5], [-1.95, 0.22, 0.76, 0.2, -0.75], [-1.4, 0.02, 0.72, 0.36, -0.6], [-0.6, -0.06, 0.66, 0.46, -0.4], [0.4, -0.08, 0.62, 0.52, -0.25], [1.4, -0.04, 0.62, 0.52, -0.2], [1.72, 0.02, 0.62, 0.5, -0.18]];
    const hull = new Hull(sections, 3.4);
    k.add(loft(hull, BODY, 0.05));
    // White belly, a stripe at the waterline and a rubber rail round the deck.
    const grow = (z: number, low: number, high: number, half: number, taper: number, from: number, to: number, out: number) => [z, low + (high - low) * from - 0.006, low + (high - low) * to, (half + out) * (1 - taper * from), 1 - (1 - taper * to) / (1 - taper * from)] as [number, number, number, number, number];
    k.add(loft(new Hull(sections.map(([z, a, b, h, t]) => grow(z, a, b, h, t, 0, 0.42, 0.012)), 5), WHITE, 0.04));
    const rail = sections.map(([z, , high, half, taper]): P3 => [half * (1 - taper) * 0.985 + 0.02, high - 0.1, z]);
    k.both(rod(rail, 0.045, WHITE));
    const plank = (z0: number, z1: number, x: number) => stick(hull, 'top', strip(0.085, z1 - z0), (z0 + z1) / 2, x, Math.round(Math.abs(x) * 10) % 2 ? WOOD : '#cf8d50', 0.01);
    k.add([-0.2, -0.1, 0, 0.1, 0.2].map((x) => plank(-1.8 + Math.abs(x), -0.62, x)), [-0.4, -0.3, -0.2, -0.1, 0, 0.1, 0.2, 0.3, 0.4].map((x) => plank(0.95, 1.68, x)));
    k.cockpit(hull, 0.24, 0.5, 0.6, CORAL);
    k.add(block(0.8, 0.44, 0.16, 0, 0.84, 0.78, CORAL, 0.07), fine(() => [-0.2, 0, 0.2].map((x) => block(0.02, 0.42, 0.17, x, 0.84, 0.775, WHITE, 0))));
    k.screen([0.56, 0.68, -0.6], [0.44, 1.02, -0.26], CHROME, 0.024);
    k.both(rod([[0.56, 0.68, -0.6], [0.62, 0.72, -0.12], [0.44, 1.02, -0.26]], 0.02, CHROME));
    // Ladder frame and tall springs down to the axles.
    k.both(rod([[0.4, -0.18, -1.6], [0.44, -0.2, 0], [0.42, -0.18, 1.6]], 0.06), ...[-1.25, 1.25].flatMap((z) => [rod([[0.44, 0.46, z - 0.16], [0.72, -0.22, z]], 0.045, CHROME), rod([[0.42, -0.18, z + 0.34], [0.78, -0.3, z]], 0.045, GOLD), rod([[0.42, -0.18, z - 0.34], [0.78, -0.3, z]], 0.045, GOLD), ...fine(() => [0, 1, 2, 3, 4].map((i) => ring('y', 0.095, 0.024, 0.49 + i * 0.043, 0.32 - i * 0.1, z - 0.13 + i * 0.026, CORAL)))]));
    k.add([-1.25, 1.25].map((z) => can('x', 0.07, 1.5, 0, -0.3, z, STEEL)));
    // Little mudguards on stays.
    k.both(...[-1.25, 1.25].map((z) => band([[z - 0.5, 0.36], [z - 0.24, 0.52], [z + 0.24, 0.52], [z + 0.56, 0.3]], 0.46, 0.05, 1.0, BODY)), ...[-1.25, 1.25].map((z) => rod([[0.5, 0.42, z], [0.9, 0.5, z]], 0.026, CHROME)));
    // Life rings, fenders on ropes, a pennant.
    k.both(ring('x', 0.2, 0.075, 0.76, 0.4, 0.1, WHITE), ...[0, 1, 2, 3].map((i) => paint(new TorusGeometry(0.2, 0.08, detail.fine ? 8 : 4, 6, 0.5).rotateZ(i * (Math.PI / 2) + 0.5).rotateY(Math.PI / 2).translate(0.76, 0.4, 0.1), CORAL)), paint(new CapsuleGeometry(0.075, 0.22, 4, 10).translate(0.74, 0.32, 0.62), '#ffd75e'), rod([[0.7, 0.6, 0.62], [0.74, 0.48, 0.62]], 0.014, WHITE));
    k.add(rod([[-0.5, 0.6, 1.5], [-0.56, 1.95, 1.72]], 0.016, CHROME), plate([[1.7, 1.92], [2.24, 1.8], [1.67, 1.64]], 0.02, -0.555, CORAL, 0.004));
    // Outboard: cowling, leg and propeller.
    const cowl = new Hull([[1.72, 0.66, 1.1, 0.17], [1.95, 0.64, 1.2, 0.23], [2.3, 0.7, 1.08, 0.18]], 3);
    k.add(loft(cowl, BODY_DEEP, 0.06), stick(cowl, 'left', strip(0.44, 0.09), 2.0, 0.94, WHITE), stick(cowl, 'right', strip(0.44, 0.09), 2.0, 0.94, WHITE), block(0.14, 0.7, 0.2, 0, 0.36, 2.02, STEEL, 0.04), can('z', 0.08, 0.36, 0, 0.0, 2.06, STEEL), ball(0.07, 0, 0, 2.28, GOLD, 1, 1, 1.4), [0, 1, 2].map((i) => paint(new SphereGeometry(0.1, 10, 6).scale(0.62, 1.3, 0.14).translate(0, 0.15, 0).rotateY(0.5).rotateZ((i * Math.PI * 2) / 3).translate(0, 0, 2.24), GOLD)));
    k.add(ball(0.05, 0, 0.8, -2.2, CHROME), rod([[-0.2, 0.74, -1.72], [-0.12, 0.92, -1.9], [0.12, 0.92, -1.9], [0.2, 0.74, -1.72]], 0.022, CHROME));
    k.lamp(0.36, 0.5, -1.86, 0.12);
    for (const side of ['left', 'right'] as const) k.add(fine(() => [stick(hull, side, numerals('5', 0.3), -0.72, 0.42, WHITE, 0.012)]));
    k.both(block(0.18, 0.12, 0.04, 0.4, 0.46, 1.73, BLACK, 0.02));
    k.brakes.push(...mirrored([new BoxGeometry(0.14, 0.08, 0.03).translate(0.4, 0.46, 1.76)]));
    k.nozzle(0.3, 0.16, 1.94, 0.1);
    return k.finish({ y: 0.34 });
  },
};

const built = new Map<string, [near: CarParts, far: CarParts]>();
/** A car's model near and far away. Built the first time it is needed and shared by everyone who drives it. */
export function carParts(id: string) {
  let pair = built.get(id);
  if (!pair) {
    const near = CARS[id]();
    detail.fine = false;
    try {
      pair = [near, CARS[id]()];
    } finally {
      detail.fine = true;
    }
    built.set(id, pair);
  }
  return pair;
}

/** Tyres and rims. */
export interface WheelLook {
  /** Radius and width against the standard tyre, front then rear. */
  front: [number, number];
  rear: [number, number];
  rim: string;
  /** How much of the wheel is rim. */
  hub: number;
  spokes: number;
  /** Thickness of each spoke. */
  spoke: number;
  tread: 'lugs' | 'road' | 'paddle';
  /** Raised white lettering, or a solid white band. */
  wall: 'letters' | 'band' | 'plain';
  /** Bodywork covers the springs, so they are not drawn. */
  covered?: boolean;
}
const WHEELS: Record<string, WheelLook> = {
  skipper: { front: [0.98, 0.95], rear: [1.08, 1.2], rim: CHROME, hub: 0.6, spokes: 5, spoke: 0.1, tread: 'lugs', wall: 'letters' },
  mantis: { front: [1.02, 0.55], rear: [1.08, 0.68], rim: CHROME, hub: 0.68, spokes: 20, spoke: 0.014, tread: 'road', wall: 'plain' },
  boulder: { front: [1.14, 1.2], rear: [1.14, 1.2], rim: STEEL, hub: 0.55, spokes: 6, spoke: 0.13, tread: 'lugs', wall: 'letters' },
  skate: { front: [0.94, 1], rear: [0.98, 1.25], rim: WHITE, hub: 0.76, spokes: 10, spoke: 0.045, tread: 'road', wall: 'plain', covered: true },
  hairpin: { front: [0.86, 0.7], rear: [1.16, 1.5], rim: GOLD, hub: 0.56, spokes: 8, spoke: 0.06, tread: 'road', wall: 'letters' },
  ram: { front: [1.04, 1.15], rear: [1.08, 1.25], rim: CORAL, hub: 0.58, spokes: 8, spoke: 0.12, tread: 'lugs', wall: 'band', covered: true },
  rally: { front: [0.96, 0.85], rear: [0.96, 0.85], rim: WHITE, hub: 0.7, spokes: 6, spoke: 0.085, tread: 'road', wall: 'plain', covered: true },
  hopper: { front: [1.24, 1.45], rear: [1.24, 1.55], rim: GOLD, hub: 0.42, spokes: 6, spoke: 0.1, tread: 'paddle', wall: 'plain', covered: true },
};
export const wheelLook = (id: string) => WHEELS[id];

/** One tyre on its rim at the standard size. */
export function wheelGeometry(near: boolean, { rim, hub, spokes, spoke, tread, wall }: WheelLook, R: number) {
  const r = R * hub;
  if (!near) return join([paint(new CylinderGeometry(R, R, 0.48, 16).rotateZ(Math.PI / 2), RUBBER), paint(new CylinderGeometry(r * 0.95, r * 0.95, 0.5, 12).rotateZ(Math.PI / 2), rim)]);
  const crown = R - (tread === 'road' ? 0.004 : 0.04);
  // From bead to bead over a rounded shoulder.
  const half = [[r, 0.19], [r + (R - r) * 0.3, 0.25], [r + (R - r) * 0.6, 0.258], [crown - 0.035, 0.235], [crown - 0.008, 0.19], [crown, 0.12]];
  const profile = [...half.map(([y, x]) => new Vector2(y, -x)), ...[...half].reverse().map(([y, x]) => new Vector2(y, x))];
  const parts = [
    paint(new LatheGeometry(profile, 32).rotateZ(Math.PI / 2), RUBBER),
    paint(new LatheGeometry([[r, -0.2], [r * 0.93, -0.19], [r * 0.86, -0.06], [r * 0.86, 0.06], [r * 0.93, 0.19], [r, 0.2]].map(([y, x]) => new Vector2(y, x)).reverse(), 28).rotateZ(Math.PI / 2), rim),
    paint(new CylinderGeometry(r * 0.87, r * 0.87, 0.08, 24).rotateZ(Math.PI / 2), BLACK),
    // Brake disc and hub.
    paint(new CylinderGeometry(r * 0.6, r * 0.6, 0.12, 20).rotateZ(Math.PI / 2), STEEL),
    paint(new CylinderGeometry(r * 0.24, r * 0.3, 0.36, 12).rotateZ(Math.PI / 2), rim), paint(new CylinderGeometry(r * 0.14, r * 0.14, 0.4, 10).rotateZ(Math.PI / 2), spokes > 12 ? GOLD : BLACK),
  ];
  for (const s of [-1, 1]) {
    parts.push(paint(new TorusGeometry(r * 0.985, 0.018, 8, 32).rotateY(Math.PI / 2).translate(s * 0.2, 0, 0), rim));
    if (wall === 'band') parts.push(paint(new TorusGeometry(r + (R - r) * 0.34, 0.03, 6, 32).scale(1, 1, 0.5).rotateY(Math.PI / 2).translate(s * 0.25, 0, 0), WHITE));
    for (let i = 0; i < spokes; i++) {
      const turn = (i / spokes) * Math.PI * 2;
      parts.push(paint(new BoxGeometry(0.045, r * 0.78, spoke).rotateZ(-s * 0.12).translate(s * 0.135, r * 0.54, 0).rotateX(turn), rim));
      if (spoke > 0.05) parts.push(paint(new CylinderGeometry(0.012, 0.012, 0.03, 6).rotateZ(Math.PI / 2).translate(s * 0.215, r * 0.985, 0).rotateX(turn + Math.PI / spokes), BLACK));
    }
    // Blocks of lettering on opposite sides of the wall.
    if (wall === 'letters') for (const start of [0, Math.PI]) for (const [i, w] of [0.05, 0.03, 0.05, 0.05, 0.02, 0.05].entries()) parts.push(paint(new BoxGeometry(0.012, (R - r) * 0.36, w).translate(s * 0.254, r + (R - r) * 0.45, 0).rotateX(start + (i - 2.5) * 0.19), WHITE));
  }
  if (tread === 'road') {
    // Grooves between low blocks.
    for (let i = 0; i < 36; i++) for (const s of [-1, 1]) parts.push(paint(new BoxGeometry(0.13, 0.02, 0.05).rotateY(s * 0.5).translate(s * 0.115, R - 0.004, 0).rotateX(((i + (s > 0 ? 0.5 : 0)) / 36) * Math.PI * 2), RUBBER));
  } else if (tread === 'paddle') {
    for (let i = 0; i < 18; i++) parts.push(paint(new BoxGeometry(0.4, 0.06, 0.05).translate(0, R - 0.03, 0).rotateX((i / 18) * Math.PI * 2), RUBBER));
  } else {
    for (let i = 0; i < 28; i++) {
      const s = i % 2 ? 1 : -1;
      const turn = (i / 28) * Math.PI * 2;
      parts.push(paint(new BoxGeometry(0.21, 0.07, 0.085).rotateY(s * 0.35).translate(s * 0.12, R - 0.035, 0).rotateX(turn), RUBBER), paint(new BoxGeometry(0.05, 0.11, 0.075).translate(s * 0.235, R - 0.09, 0).rotateX(turn), RUBBER));
    }
  }
  return join(parts);
}
