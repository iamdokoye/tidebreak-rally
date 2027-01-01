import type { Vector3 } from 'three';
import { dimensions } from '../config';
import { clamp, lerp } from '../core/math';
import { BREAKS, type Breakable } from './breakables';
import { Ribbon, type Gap, type Node, type OnRibbon, type SectionStyle, type Surface } from './ribbon';

export interface GroundHit {
  height: number;
  normal: Vector3;
  surface: Surface;
}

export interface Obstacle {
  x: number;
  z: number;
  radius: number;
  /** World height of its top. */
  top: number;
  /** A box instead of a cylinder: half width, half depth and the direction it faces. `radius` then reaches its corners. */
  box?: { x: number; z: number; cos: number; sin: number };
  /** Its number among the breakables, if a Tide surge can smash it. */
  k?: number;
}

export interface Place {
  x: number;
  y: number;
  z: number;
  scale: number;
  turn: number;
}

export interface RoadSpot {
  /** Metres from the start line along the main road, 0..length. */
  s: number;
  /** On a road surface, main or shortcut (not over a gap, not fallen below it). */
  onRoad: boolean;
  /** Metres past the nearest road edge; negative on the road. */
  beyond: number;
  shortcut: number;
}

/** Something big that goes back and forth across the road, always at the same place at the same moment for everyone. */
export interface Mover {
  kind: 'crab' | 'weight';
  /** Metres along the lap. */
  s: number;
  /** How far it goes either side of the middle, and how long there and back takes. */
  reach: number;
  period: number;
  phase: number;
  radius: number;
  height: number;
}

/** A weight's chain, and how high it is hung so that the weight just clears the road. */
export const SWING = { chain: 8.4, top: 8.7 };

/** Where the road passes over itself. */
interface Crossing {
  x: number;
  z: number;
  lower: number;
  upper: number;
  /** Anything higher than this is on the bridge. */
  mid: number;
}
const CROSSING = 32;

/** A block of the city. `x`/`z` half extents, and the way its front faces. */
export interface Building {
  x: number;
  y: number;
  z: number;
  hx: number;
  hz: number;
  height: number;
  turn: number;
  kind: number;
}

/** Everything that makes one map: where the road goes, the land under it, and what stands beside it. */
export interface Layout {
  id: string;
  bounds: { minX: number; maxX: number; minZ: number; maxZ: number; cell: number };
  styles: Record<string, SectionStyle>;
  nodes: Node[];
  /** Jumps, over holes (`gapAt`) or bumps (`hopAt`). */
  gaps: Gap[];
  /** Quicker but riskier lines. Their ends sit inside the main road. */
  shortcuts: { name: string; nodes: Node[]; gaps: Gap[]; /** A longer, safer way round instead. */ detour?: true; /** Boost pads, in metres along it. */ pads?: number[] }[];
  /** Height of the land. `natural` follows the roads around it; `beyond` is metres past the main road's edge. */
  land: (x: number, z: number, natural: number, beyond: number, inside: boolean) => number;
  /** Boost pads: metres along the lap and to the right. The first pair before the main gap is what computer drivers line up with. */
  pads: (track: Track) => [s: number, v: number][];
  /** Shortcuts that a tide covers and uncovers: which one, how long a full tide takes and when the first comes in. */
  tides?: { shortcut: number; period: number; first: number }[];
  /** The tides, lakes and streams are molten rock instead of water. The sea never is. */
  lava?: boolean;
  /** Round pools above the level of the sea. Too deep to drive out of. */
  lakes?: { x: number; z: number; radius: number; level: number }[];
  /** Lava running down open land, as lines of points in the layout's own scale. Slow to cross, but harmless otherwise. */
  streams?: { points: [x: number, z: number][]; width: number }[];
  /** Rows of four item capsules, near these points. */
  capsules: [x: number, z: number][];
  dress: (track: Track) => void;
}

/** Layouts are drawn at 1:1 and built this much bigger. Grow it with the top speed, and corners need the same steering and laps last as long. */
export const SIZE = 1.4;
export const node = (x: number, z: number, y: number, half: number, section: string): Node => ({ x: x * SIZE, z: z * SIZE, y, half: half * 1.15, section });

/** A point where the road changes, or a corner when it has a `turn`: the radius it is rounded off to, in the layout's scale. */
export type Corner = [x: number, z: number, y: number, half: number, section: string, turn?: number];

/** A closed road of straights and round corners, so each bend is exactly as tight as asked. */
export function streets(corners: Corner[]): Node[] {
  const n = corners.length;
  const legs = corners.map(([x, z], i) => {
    const [nx, nz] = corners[(i + 1) % n];
    return { way: Math.atan2(nz - z, nx - x), long: Math.hypot(nx - x, nz - z) };
  });
  // How far each corner turns, and how much of the straight on either side it uses up.
  const turns = corners.map(([, , , , , turn = 0], i) => {
    const change = legs[i].way - legs[(i + n - 1) % n].way;
    const bend = turn ? Math.atan2(Math.sin(change), Math.cos(change)) : 0;
    return { bend, cut: turn * Math.tan(Math.abs(bend) / 2) };
  });
  const out: Node[] = [];
  corners.forEach(([x, z, y, half, section, turn = 0], i) => {
    const { bend, cut } = turns[i];
    const before = (i + n - 1) % n;
    const [a, b] = [legs[before].way, legs[i].way];
    // What is left of each straight once both its corners have had their share. Below nothing, the road would double back on itself.
    const spare = [legs[before].long - cut - turns[before].cut, legs[i].long - cut - turns[(i + 1) % n].cut];
    if (Math.min(...spare) < 0) throw new Error(`No room for the corner at ${x}, ${z}`);
    if (Math.abs(bend) < 0.02) return void out.push(node(x, z, y, half, section));
    const put = (px: number, pz: number) => out.push(node(px, pz, y, half, section));
    // A point on the straight either side, where there is room, keeps the curve from bulging into it.
    const [lead, trail] = spare.map((room) => Math.min(10, turn / 2, room / 3));
    if (lead > 1.5) put(x - Math.cos(a) * (cut + lead), z - Math.sin(a) * (cut + lead));
    const side = Math.sign(bend);
    const [cx, cz] = [x - Math.cos(a) * cut - Math.sin(a) * turn * side, z - Math.sin(a) * cut + Math.cos(a) * turn * side];
    const steps = Math.max(2, Math.ceil(Math.abs(bend) / 0.45));
    for (let k = 0; k <= steps; k++) {
      const t = a + (bend * k) / steps;
      put(cx + Math.sin(t) * turn * side, cz - Math.cos(t) * turn * side);
    }
    if (trail > 1.5) put(x + Math.cos(b) * (cut + trail), z + Math.sin(b) * (cut + trail));
  });
  return out;
}

/** Metres past the road's edge: how wide a wall's flat top is, and where the ground behind it meets the land. */
const RIM = 1.2;
const LEDGE = 9.5;

/** `ramp` and `length` are real metres. */
export const gapAt = (x: number, z: number, ramp: number, rampHeight: number, length: number): Gap => ({ x: x * SIZE, z: z * SIZE, ramp, rampHeight, length });
/** A bump that throws a fast car into the air and lets a slow one roll over. */
export const hopAt = (x: number, z: number, height: number, ramp = 14, length = 10): Gap => ({ ...gapAt(x, z, ramp, height, length), solid: true });

export const smooth = (a: number, b: number, v: number) => {
  const k = clamp((v - a) / (b - a), 0, 1);
  return k * k * (3 - 2 * k);
};

/** A race track and the land it sits on. Pure data and maths: no rendering here. */
export class Track {
  readonly main: Ribbon;
  readonly shortcuts: { name: string; ribbon: Ribbon; fromS: number; toS: number }[];
  readonly lakes: { x: number; z: number; radius: number; level: number }[];
  readonly streams: { points: [x: number, z: number][]; width: number }[];
  readonly ribbons: Ribbon[];
  readonly length: number;
  readonly bounds: Layout['bounds'];
  readonly cols: number;
  readonly rows: number;
  readonly heights: Float32Array;
  readonly obstacles: Obstacle[] = [];
  readonly palms: Place[] = [];
  readonly rocks: Place[] = [];
  readonly huts: Place[] = [];
  readonly crates: Place[] = [];
  /** Everything else standing about, by kind. */
  readonly stands: Record<string, Place[]> = {};
  readonly movers: Mover[] = [];
  /** What a car can drive through. Each race keeps its own account of which are down. */
  readonly breakables: Breakable[] = [];
  /** Race time, for whatever moves or changes during a race. Kept by the race itself. */
  clock = 0;
  /** Whether a breakable is down just now. Answered by the race. */
  isDown: (k: number) => boolean = () => false;
  readonly buildings: Building[] = [];
  readonly lamps: Place[] = [];
  readonly pads: { x: number; y: number; z: number; heading: number; slope: number; s: number }[] = [];
  readonly capsuleSpots: { x: number; y: number; z: number; s: number }[] = [];
  private near: Int16Array;
  private crossings: Crossing[] = [];
  private obstacleGrid = new Map<number, Obstacle[]>();
  private breakableGrid = new Map<number, number[]>();
  private spot: OnRibbon = { f: 0, v: 0, half: 0 };
  private spot2: OnRibbon = { f: 0, v: 0, half: 0 };

  constructor(readonly layout: Layout) {
    const { nodes: road, styles, gaps: jumps, bounds } = layout;
    this.main = new Ribbon(road, styles, jumps, true);
    this.lakes = (layout.lakes ?? []).map((l) => ({ ...l, x: l.x * SIZE, z: l.z * SIZE }));
    this.streams = (layout.streams ?? []).map(({ points, width }) => ({ width, points: points.map(([x, z]) => [x * SIZE, z * SIZE]) }));
    this.length = this.main.length;
    this.bounds = bounds;
    this.cols = Math.round((bounds.maxX - bounds.minX) / bounds.cell) + 1;
    this.rows = Math.round((bounds.maxZ - bounds.minZ) / bounds.cell) + 1;
    this.heights = new Float32Array(this.cols * this.rows);
    this.near = new Int16Array(this.cols * this.rows);
    this.shortcuts = layout.shortcuts.map(({ name, nodes, gaps }) => {
      // Meet the main road exactly at both ends.
      const line = nodes.map((p) => ({ ...p }));
      const ends = [line[0], line[line.length - 1]].map((node) => {
        const at = this.main.project(node.x, node.z, this.main.nearest(node.x, node.z), this.spot);
        node.y = this.main.height(at.f, at.v);
        return at.f * this.main.step;
      });
      const ribbon = new Ribbon(line, styles, gaps, false, 1);
      ribbon.joinTo(this.main);
      return { name, ribbon, fromS: ends[0], toS: ends[1] };
    });
    this.findCrossings();
    this.main.raiseEdges((i, side) => {
      const v = (side ? 1 : -1) * (this.main.half[i] + 1);
      const x = this.main.x[i] - this.main.dz[i] * v;
      const z = this.main.z[i] + this.main.dx[i] * v;
      return this.shortcuts.some((_, k) => {
        const at = this.onShortcut(k, x, z, this.spot2);
        return !!at && Math.abs(at.v) < at.half + 4;
      });
    });
    this.ribbons = [this.main, ...this.shortcuts.map((c) => c.ribbon)];
    this.shapeLand();
    layout.dress(this);
    this.placePickups();
    const file = <T>(grid: Map<number, T[]>, x: number, z: number, reach: number, item: T) => {
      for (let cx = Math.floor((x - reach) / 16); cx <= Math.floor((x + reach) / 16); cx++) {
        for (let cz = Math.floor((z - reach) / 16); cz <= Math.floor((z + reach) / 16); cz++) {
          const key = cx * 4096 + cz;
          grid.set(key, [...(grid.get(key) ?? []), item]);
        }
      }
    };
    for (const o of this.obstacles) file(this.obstacleGrid, o.x, o.z, o.radius + 2, o);
    this.breakables.forEach(({ place, radius }, k) => file(this.breakableGrid, place.x, place.z, radius + 2, k));
    for (const mover of this.movers) this.breakables.push({ kind: mover.kind, place: { x: 0, y: 0, z: 0, scale: 1, turn: 0 }, radius: mover.radius, tall: mover.height, mover });
  }

  // ---- Queries -----------------------------------------------------------

  private findCrossings() {
    const m = this.main;
    const APART = 60;
    for (let i = 0; i < m.count; i++) {
      for (let j = i + APART; j < Math.min(m.count, i + m.count - APART); j++) {
        if (Math.hypot(m.x[i] - m.x[j], m.z[i] - m.z[j]) > m.step * 0.75) continue;
        if (this.crossings.some((c) => Math.hypot(c.x - m.x[i], c.z - m.z[i]) < CROSSING)) continue;
        const [lower, upper] = m.y[i] < m.y[j] ? [i, j] : [j, i];
        this.crossings.push({ x: m.x[i], z: m.z[i], lower, upper, mid: m.y[upper] - 2.5 });
      }
    }
  }

  /** Where the road passes over itself, take the level that `y` is on. */
  private level(near: number, x: number, z: number, y: number) {
    for (const c of this.crossings) {
      if (Math.hypot(x - c.x, z - c.z) > CROSSING) continue;
      const want = y > c.mid ? c.upper : c.lower;
      const apart = Math.abs(near - want);
      if (Math.min(apart, this.main.count - apart) > 30) return want;
    }
    return near;
  }

  /** The main road's sample nearest a point, to within a grid cell. */
  nearestTo(x: number, z: number, y = 1000) {
    const c = clamp(Math.round((x - this.bounds.minX) / this.bounds.cell), 0, this.cols - 1);
    const r = clamp(Math.round((z - this.bounds.minZ) / this.bounds.cell), 0, this.rows - 1);
    return this.level(this.near[r * this.cols + c], x, z, y);
  }

  onMain(x: number, z: number, out: OnRibbon, y = 1000) {
    return this.main.project(x, z, this.nearestTo(x, z, y), out);
  }

  /** Project onto a shortcut, or null when nowhere near it. */
  onShortcut(k: number, x: number, z: number, out: OnRibbon): OnRibbon | null {
    const { ribbon } = this.shortcuts[k];
    const mid = ribbon.count >> 1;
    if (Math.hypot(x - ribbon.x[mid], z - ribbon.z[mid]) > ribbon.length * 0.6 + 14) return null;
    ribbon.project(x, z, ribbon.nearest(x, z), out);
    return out.f < -0.5 || out.f > ribbon.count - 0.5 ? null : out;
  }

  /** Land without roads, as drawn. */
  terrain(x: number, z: number): number {
    const fx = clamp((x - this.bounds.minX) / this.bounds.cell, 0, this.cols - 1.001);
    const fz = clamp((z - this.bounds.minZ) / this.bounds.cell, 0, this.rows - 1.001);
    const c = Math.floor(fx);
    const r = Math.floor(fz);
    const i = r * this.cols + c;
    const a = fx - c;
    const b = fz - r;
    const h = this.heights;
    return lerp(lerp(h[i], h[i + 1], a), lerp(h[i + this.cols], h[i + this.cols + 1], a), b);
  }

  /**
   * Height of whatever is under a point no higher than `y`: road if there is one, otherwise land.
   * Asked hundreds of times a step, so it makes no garbage. The surface is left in `under`.
   */
  surfaceHeight(x: number, y: number, z: number): number {
    const land = this.terrain(x, z);
    this.beside = this.land = land;
    this.road = -Infinity;
    this.under = 'deep';
    this.consider(this.main, this.onMain(x, z, this.spot, y), y);
    this.considerTop(this.spot, y);
    for (let k = 0; this.road === -Infinity && k < this.shortcuts.length; k++) {
      const at = this.onShortcut(k, x, z, this.spot2);
      if (at) this.consider(this.shortcuts[k].ribbon, at, y);
    }
    return this.road > -Infinity ? this.road : this.beside;
  }
  private land = 0;
  private beside = 0;
  private road = 0;
  private under: Surface = 'deep';

  private consider(ribbon: Ribbon, at: OnRibbon, y: number) {
    const beyond = Math.abs(at.v) - at.half;
    if (beyond > 3 || ribbon.isGap(at.f)) return;
    const i = ribbon.wrap(Math.round(at.f));
    const edge = ribbon.height(at.f, clamp(at.v, -at.half, at.half));
    if (beyond <= 0) {
      if (edge < y + 0.6 && edge > this.road) {
        this.road = edge;
        this.under = this.flooded(ribbon, edge) ? this.fluid : ribbon.surface[i];
      }
    } else if (!ribbon.pier[i]) {
      this.beside = Math.max(this.beside, lerp(edge, this.land, smooth(0, 3, beyond)));
    }
  }

  /** The top of a wall or cliff beside the road, and the ground running back from it, as drawn. For whatever is up there. */
  private considerTop(at: OnRibbon, y: number) {
    const beyond = Math.abs(at.v) - at.half;
    if (beyond < 0.35 || beyond > LEDGE) return;
    const m = this.main;
    const i = m.wrap(Math.round(at.f));
    const side = at.v > 0 ? 1 : -1;
    const rise = m.sample(m.rise[side > 0 ? 1 : 0], at.f);
    if (rise < 0.8) return;
    const base = m.height(at.f, side * at.half);
    if (base + rise > y + 0.6) return;
    const v = side * (at.half + LEDGE);
    const back = Math.max(this.terrain(m.x[i] - m.dz[i] * v, m.z[i] + m.dx[i] * v) - 0.2, base - 1);
    this.beside = Math.max(this.beside, lerp(base + rise, back, clamp((beyond - RIM) / (LEDGE - RIM), 0, 1)));
    if (beyond < RIM) this.under = 'packed';
  }

  ground(x: number, y: number, z: number, out: GroundHit): GroundHit {
    const e = 0.35;
    const here = this.surfaceHeight(x, y, z);
    out.surface = this.under;
    const dx = this.tilt(here, this.surfaceHeight(x + e, y, z), this.surfaceHeight(x - e, y, z), e);
    const dz = this.tilt(here, this.surfaceHeight(x, y, z + e), this.surfaceHeight(x, y, z - e), e);
    out.height = here;
    out.normal.set(-dx, 1, -dz).normalize();
    if (here < dimensions.waterLevel - 0.03) out.surface = 'water';
    else if (this.layout.lava && out.surface === 'deep' && this.inStream(x, z)) out.surface = 'lava';
    return out;
  }

  /** Slope from samples either side. Ignores a sudden edge, so a lip or pier edge does not tilt the normal wildly. */
  private tilt(here: number, after: number, before: number, e: number) {
    const da = after - here;
    const db = here - before;
    return Math.abs(da) > 0.6 ? (Math.abs(db) > 0.6 ? 0 : db / e) : Math.abs(db) > 0.6 ? da / e : (da + db) / (2 * e);
  }

  private get fluid(): Surface {
    return this.layout.lava ? 'lava' : 'flood';
  }

  /** How far the tide in a shortcut stands above its bed; negative while it is out. */
  tideOver(shortcut: number, clock = this.clock): number {
    const tide = this.layout.tides?.find((t) => t.shortcut === shortcut);
    return tide ? -0.25 + 1.05 * Math.sin(((clock - tide.first) / tide.period) * Math.PI * 2) : -10;
  }

  /** Lava runs downhill over the whole bed; water stands level. */
  private flooded(ribbon: Ribbon, bed: number) {
    if (ribbon === this.main || !this.layout.tides) return false;
    const over = this.tideOver(this.shortcuts.findIndex((c) => c.ribbon === ribbon));
    return (this.layout.lava ? over : over + ribbon.y[ribbon.count >> 1] - bed) > 0.12;
  }

  inStream(x: number, z: number) {
    return this.streams.some(({ points, width }) => points.some(([bx, bz], i) => {
      if (i === 0) return false;
      const [ax, az] = points[i - 1];
      const k = clamp(((x - ax) * (bx - ax) + (z - az) * (bz - az)) / ((bx - ax) ** 2 + (bz - az) ** 2), 0, 1);
      return Math.hypot(x - lerp(ax, bx, k), z - lerp(az, bz, k)) < width * 0.9;
    }));
  }

  /** The surface of the lake around a point, or -Infinity. */
  lakeAt(x: number, z: number) {
    for (const l of this.lakes) if (Math.hypot(x - l.x, z - l.z) < l.radius) return l.level;
    return -Infinity;
  }

  /** Metres right of the middle of the road for something that crosses it. */
  moverAt(mover: Mover, clock = this.clock) {
    return Math.sin((clock / mover.period) * Math.PI * 2 + mover.phase) * mover.reach;
  }

  /** How far off the road it hangs: a weight swings up at both ends. */
  moverLift(mover: Mover, v: number) {
    return mover.kind === 'weight' ? SWING.top - SWING.chain * Math.sqrt(1 - (v / SWING.chain) ** 2) : 0;
  }

  /** Quick version for the camera, props and effects. */
  heightAt(x: number, z: number, y = 1000) {
    return this.surfaceHeight(x, y, z);
  }

  locate(x: number, y: number, z: number): RoadSpot {
    const at = this.onMain(x, z, this.spot, y);
    const m = this.main;
    let beyond = Math.abs(at.v) - at.half;
    let s = at.f * m.step;
    let onRoad = beyond < 0 && !m.isGap(at.f) && y > m.height(at.f, at.v) - 1.2;
    let shortcut = -1;
    if (beyond > 0) {
      for (let k = 0; k < this.shortcuts.length; k++) {
        const cut = this.shortcuts[k];
        const c = this.onShortcut(k, x, z, this.spot2);
        if (!c || Math.abs(c.v) - c.half > Math.min(beyond, 6)) continue;
        beyond = Math.abs(c.v) - c.half;
        shortcut = k;
        s = lerp(cut.fromS, cut.toS, clamp(c.f / (cut.ribbon.count - 1), 0, 1));
        onRoad = beyond < 0 && !cut.ribbon.isGap(c.f) && y > cut.ribbon.height(c.f, c.v) - 1.2;
      }
    }
    return { s: ((s % this.length) + this.length) % this.length, onRoad, beyond, shortcut };
  }

  /** Centre-line pose at a distance along the main road, `v` metres to the right. */
  poseAt(s: number, v = 0) {
    const m = this.main;
    const f = s / m.step;
    const x = m.sample(m.x, f);
    const z = m.sample(m.z, f);
    const dx = m.sample(m.dx, f);
    const dz = m.sample(m.dz, f);
    return { x: x - dz * v, z: z + dx * v, y: m.height(f, v), heading: Math.atan2(-dx, -dz), dx, dz };
  }

  /** Where to put a buggy back. Past a gap if it was lost there, because there is no run-up from a standstill. */
  respawnPose(s: number) {
    const f = s / this.main.step;
    for (const g of this.main.gaps) if (f > g.ramp - 18 && f < g.to + 4) return this.poseAt((g.to + 5) * this.main.step);
    return this.poseAt(s);
  }

  gridPose(slot: number, row = slot) {
    return this.poseAt(this.length - 9 - row * 5.5, slot % 2 ? 3.8 : -3.8);
  }

  /**
   * Push a circle out of anything solid. Calls `hit` with the outward direction
   * and depth. `bottom` is the underside of the thing moving.
   */
  collide(x: number, z: number, radius: number, bottom: number, hit: (nx: number, nz: number, depth: number) => void) {
    for (const o of this.obstacleGrid.get(Math.floor(x / 16) * 4096 + Math.floor(z / 16)) ?? []) {
      if (o.k !== undefined && this.isDown(o.k)) continue;
      const dx = x - o.x;
      const dz = z - o.z;
      const reach = radius + o.radius;
      const dist = Math.hypot(dx, dz);
      if (o.box) {
        if (dist < reach && bottom < o.top) this.pushOutOfBox(dx, dz, radius, o.box, hit);
      } else if (dist < reach && dist > 1e-4 && bottom < o.top) hit(dx / dist, dz / dist, reach - dist);
    }
    const m = this.main;
    const at = this.onMain(x, z, this.spot, bottom);
    const i = m.wrap(Math.round(at.f));
    const rise = m.rise[at.v > 0 ? 1 : 0][i];
    if (rise > 0.8 && bottom < m.y[i] + rise && bottom > m.y[i] - 3) {
      // Solid from both sides: back onto the road, or away from the back of it.
      const side = Math.sign(at.v);
      const past = Math.abs(at.v) - at.half - 0.35;
      if (past > -radius && past < 0.9) hit(m.dz[i] * side, -m.dx[i] * side, past + radius);
      // A little under the top still counts as on it.
      else if (past >= 0.9 && past < 1.8 + radius && bottom < m.y[i] + rise - 0.5) hit(-m.dz[i] * side, m.dx[i] * side, 1.8 + radius - past);
    }
    const over = Math.abs(at.v) - (at.half - radius);
    if (m.walls[i] && over > 0 && over < radius + 5 && bottom > m.y[i] - 3) {
      const side = Math.sign(at.v);
      hit(m.dz[i] * side, -m.dx[i] * side, over);
    }
  }

  /** Every breakable thing within a couple of metres, down or not, and where it is now. */
  breakablesNear(x: number, z: number, found: (k: number, x: number, y: number, z: number) => void) {
    for (const k of this.breakableGrid.get(Math.floor(x / 16) * 4096 + Math.floor(z / 16)) ?? []) {
      const { place } = this.breakables[k];
      found(k, place.x, place.y, place.z);
    }
    for (let k = this.breakables.length - this.movers.length; k < this.breakables.length; k++) {
      const mover = this.breakables[k].mover!;
      const v = this.moverAt(mover);
      const p = this.poseAt(mover.s, v);
      found(k, p.x, p.y + this.moverLift(mover, v), p.z);
    }
  }

  private pushOutOfBox(dx: number, dz: number, radius: number, box: NonNullable<Obstacle['box']>, hit: (nx: number, nz: number, depth: number) => void) {
    // Into the box's own frame: `a` across its front, `b` along its depth.
    const a = dx * box.cos - dz * box.sin;
    const b = dx * box.sin + dz * box.cos;
    const overA = Math.abs(a) - box.x;
    const overB = Math.abs(b) - box.z;
    let na = 0;
    let nb = 0;
    let depth = 0;
    if (overA > 0 && overB > 0) {
      const d = Math.hypot(overA, overB);
      if (d >= radius) return;
      na = (overA / d) * Math.sign(a);
      nb = (overB / d) * Math.sign(b);
      depth = radius - d;
    } else if (Math.max(overA, overB) < radius) {
      if (overA > overB) na = Math.sign(a) || 1;
      else nb = Math.sign(b) || 1;
      depth = radius - Math.max(overA, overB);
    } else return;
    hit(na * box.cos + nb * box.sin, nb * box.cos - na * box.sin, depth);
  }

  sectionAt(s: number) {
    return this.main.section[this.main.wrap(Math.round(s / this.main.step))];
  }

  // ---- Building ----------------------------------------------------------

  private shapeLand() {
    const { minX, minZ, cell, maxX, maxZ } = this.bounds;
    const m = this.main;
    const loop: [number, number][] = [];
    for (let i = 0; i < m.count; i += 6) loop.push([m.x[i], m.z[i]]);
    /** Where the loop crosses a row of the grid, left to right, and which way. Inside wherever they do not cancel out. */
    const crossings = (z: number) => {
      const xs: [x: number, way: number][] = [];
      for (let i = 0, j = loop.length - 1; i < loop.length; j = i++) {
        const [xi, zi] = loop[i];
        const [xj, zj] = loop[j];
        if (zi > z !== zj > z) xs.push([((xj - xi) * (z - zi)) / (zj - zi) + xi, zi > z ? 1 : -1]);
      }
      return xs.sort((a, b) => a[0] - b[0]);
    };
    // Natural land follows the average height of the roads around it. It changes slowly, so work it out coarsely and blend.
    const COARSE = 3;
    const wide = Math.ceil(this.cols / COARSE) + 1;
    const rough = new Float32Array(wide * (Math.ceil(this.rows / COARSE) + 1));
    for (let k = 0; k < rough.length; k++) {
      const x = minX + (k % wide) * COARSE * cell;
      const z = minZ + Math.floor(k / wide) * COARSE * cell;
      let sum = 0;
      let weight = 0;
      for (let i = 0; i < m.count; i += 12) {
        const near = (m.x[i] - x) ** 2 + (m.z[i] - z) ** 2 + 510;
        const w = 1 / (near * near);
        sum += w * m.floor[i];
        weight += w;
      }
      rough[k] = sum / weight;
    }
    const natural = (c: number, r: number) => {
      const a = Math.floor(c / COARSE);
      const b = Math.floor(r / COARSE);
      const i = b * wide + a;
      const u = c / COARSE - a;
      return lerp(lerp(rough[i], rough[i + 1], u), lerp(rough[i + wide], rough[i + wide + 1], u), r / COARSE - b);
    };
    const at: OnRibbon = { f: 0, v: 0, half: 0 };
    for (let r = 0; r < this.rows; r++) {
      const edges = crossings(minZ + r * cell);
      let passed = 0;
      let winding = 0;
      for (let c = 0; c < this.cols; c++) {
        const x = minX + c * cell;
        const z = minZ + r * cell;
        const k = r * this.cols + c;
        this.near[k] = m.nearest(x, z);
        const near = this.level(this.near[k], x, z, -1000);
        m.project(x, z, near, at);
        const beyond = Math.abs(at.v) - at.half;

        while (passed < edges.length && edges[passed][0] <= x) winding += edges[passed++][1];
        let h = this.layout.land(x, z, natural(c, r), beyond, winding !== 0);
        // Higher ground behind a wall or cliff, right up to its back.
        const rise = m.sample(m.rise[at.v > 0 ? 1 : 0], at.f);
        h += rise * 0.9 * (1 - smooth(14, 40, beyond));
        h = this.shapeToRoad(h, m, at, lerp(26, 10, Math.min(1, rise / 2.5)));
        for (const { ribbon } of this.shortcuts) {
          if (beyond < 2) break;
          ribbon.project(x, z, ribbon.nearest(x, z), at);
          if (at.f > 0 && at.f < ribbon.count - 1) h = lerp(h, this.shapeToRoad(h, ribbon, at, 15), smooth(2, 7, beyond));
        }
        const rim = Math.min(x - minX, maxX - x, z - minZ, maxZ - z);
        this.heights[k] = Math.max(-8, lerp(-8, h, smooth(0, 40, rim)));
      }
    }
  }

  private shapeToRoad(h: number, ribbon: Ribbon, at: OnRibbon, shoulder: number) {
    const beyond = Math.abs(at.v) - at.half;
    if (beyond > shoulder) return h;
    const floor = ribbon.sample(ribbon.floor, at.f);
    const onLand = floor > ribbon.sample(ribbon.y, at.f) - 0.5;
    // Under the road surface itself the land dips away, so it can never poke through.
    const target = onLand ? ribbon.height(at.f, clamp(at.v, -at.half, at.half)) - (beyond < 0 ? 0.9 : 0.3) : floor;
    return lerp(target, h, smooth(4, shoulder, beyond));
  }

  /** Nothing within `room` metres of a road's edge. */
  clearOfRoads(x: number, z: number, room: number) {
    for (const y of this.crossings.length ? [-1000, 1000] : [1000]) {
      const at = this.onMain(x, z, this.spot, y);
      if (Math.abs(at.v) - at.half < room) return false;
    }
    return this.shortcuts.every((_, k) => {
      const c = this.onShortcut(k, x, z, this.spot2);
      return !c || Math.abs(c.v) - c.half > Math.max(room * 0.6, Math.min(room, 2.2));
    });
  }

  /** Metres to the nearest road's edge, on any level. */
  beyondRoads(x: number, z: number) {
    const low = this.locate(x, -1000, z).beyond;
    return this.crossings.length ? Math.min(low, this.locate(x, 1000, z).beyond) : low;
  }

  clearOfThings(x: number, z: number, room: number) {
    return this.obstacles.every((o) => Math.hypot(o.x - x, o.z - z) > o.radius + room)
      && this.breakables.every(({ place, radius, tough }) => tough || Math.hypot(place.x - x, place.z - z) > radius + room);
  }

  /** Something a car knocks over instead of hitting. */
  breakable(kind: string, place: Place, radius: number, tall: number) {
    this.breakables.push({ kind, place, radius, tall });
  }

  /** Something that stops a car, unless it is in a Tide surge. `top` is the world height of its top. */
  tough(kind: string, place: Place, radius: number, top: number) {
    this.obstacles.push({ x: place.x, z: place.z, radius, top, k: this.breakables.length });
    this.breakables.push({ kind, place, radius, tall: top - place.y, tough: true });
  }

  /** Stand something somewhere. `solid` is its radius, for things a car can hit. Whether it gives way depends on its kind. */
  stand(kind: string, x: number, z: number, { y = this.heightAt(x, z), scale = 1, turn = 0, solid = 0, tall = 2 } = {}) {
    const place = { x, y, z, scale, turn };
    (this.stands[kind] ??= []).push(place);
    if (BREAKS[kind]?.back === Infinity) this.tough(kind, place, solid * scale, y + tall * scale);
    else if (kind in BREAKS) this.breakable(kind, place, (solid || 0.3) * scale, tall * scale);
    else if (solid) this.obstacles.push({ x, z, radius: solid * scale, top: y + tall * scale });
  }

  /** Metres along the lap nearest a point of the layout as drawn. */
  find(x: number, z: number) {
    return this.main.nearest(x * SIZE, z * SIZE) * this.main.step;
  }

  private placePickups() {
    const m = this.main;
    for (const [s, v] of this.layout.pads(this)) {
      const p = this.poseAt(s, v);
      this.pads.push({ x: p.x, y: p.y, z: p.z, heading: p.heading, slope: m.sample(m.slope, s / m.step), s });
    }
    this.shortcuts.forEach(({ ribbon: r, fromS, toS }, k) => {
      for (const along of this.layout.shortcuts[k].pads ?? []) {
        const i = Math.round(along / r.step);
        this.pads.push({ x: r.x[i], y: r.y[i], z: r.z[i], heading: Math.atan2(-r.dx[i], -r.dz[i]), slope: r.slope[i], s: lerp(fromS, toS, along / r.length) });
      }
    });
    for (const at of this.layout.capsules) {
      const s = this.find(at[0], at[1]);
      const half = m.sample(m.half, s / m.step);
      for (let k = -1.5; k <= 1.5; k++) {
        const p = this.poseAt(s, (k / 1.5) * half * 0.66);
        this.capsuleSpots.push({ x: p.x, y: p.y, z: p.z, s });
      }
    }
  }
}
