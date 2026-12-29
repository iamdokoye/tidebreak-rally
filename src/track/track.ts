import type { Vector3 } from 'three';
import { dimensions } from '../config';
import { clamp, lerp } from '../core/math';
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
  gaps: Gap[];
  /** Quicker but riskier lines. Their ends sit inside the main road. */
  shortcuts: { name: string; nodes: Node[]; gaps: Gap[] }[];
  /** Height of the land. `natural` follows the roads around it; `beyond` is metres past the main road's edge. */
  land: (x: number, z: number, natural: number, beyond: number, inside: boolean) => number;
  /** Boost pads: metres along the lap and to the right. The first pair before the main gap is what computer drivers line up with. */
  pads: (track: Track) => [s: number, v: number][];
  /** Rows of four item capsules, near these points. */
  capsules: [x: number, z: number][];
  dress: (track: Track) => void;
}

/** Layouts are drawn at 1:1 and built this much bigger. Grow it with the top speed, and corners need the same steering and laps last as long. */
export const SIZE = 1.4;
export const node = (x: number, z: number, y: number, half: number, section: string): Node => ({ x: x * SIZE, z: z * SIZE, y, half: half * 1.15, section });

/** `ramp` and `length` are real metres. */
export const gapAt = (x: number, z: number, ramp: number, rampHeight: number, length: number): Gap => ({ x: x * SIZE, z: z * SIZE, ramp, rampHeight, length });

export const smooth = (a: number, b: number, v: number) => {
  const k = clamp((v - a) / (b - a), 0, 1);
  return k * k * (3 - 2 * k);
};

/** A race track and the land it sits on. Pure data and maths: no rendering here. */
export class Track {
  readonly main: Ribbon;
  readonly shortcuts: { name: string; ribbon: Ribbon; fromS: number; toS: number }[];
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
  readonly buildings: Building[] = [];
  readonly lamps: Place[] = [];
  readonly pads: { x: number; y: number; z: number; heading: number; slope: number; s: number }[] = [];
  readonly capsuleSpots: { x: number; y: number; z: number; s: number }[] = [];
  private near: Int16Array;
  private obstacleGrid = new Map<number, Obstacle[]>();
  private spot: OnRibbon = { f: 0, v: 0, half: 0 };
  private spot2: OnRibbon = { f: 0, v: 0, half: 0 };

  constructor(readonly layout: Layout) {
    const { nodes: road, styles, gaps: jumps, bounds } = layout;
    this.main = new Ribbon(road, styles, jumps, true);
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
    this.ribbons = [this.main, ...this.shortcuts.map((c) => c.ribbon)];
    this.shapeLand();
    layout.dress(this);
    this.placePickups();
    for (const o of this.obstacles) {
      for (let cx = Math.floor((o.x - o.radius - 2) / 16); cx <= Math.floor((o.x + o.radius + 2) / 16); cx++) {
        for (let cz = Math.floor((o.z - o.radius - 2) / 16); cz <= Math.floor((o.z + o.radius + 2) / 16); cz++) {
          const key = cx * 4096 + cz;
          this.obstacleGrid.set(key, [...(this.obstacleGrid.get(key) ?? []), o]);
        }
      }
    }
  }

  // ---- Queries -----------------------------------------------------------

  /** The main road's sample nearest a point, to within a grid cell. */
  nearestTo(x: number, z: number) {
    const c = clamp(Math.round((x - this.bounds.minX) / this.bounds.cell), 0, this.cols - 1);
    const r = clamp(Math.round((z - this.bounds.minZ) / this.bounds.cell), 0, this.rows - 1);
    return this.near[r * this.cols + c];
  }

  onMain(x: number, z: number, out: OnRibbon) {
    return this.main.project(x, z, this.nearestTo(x, z), out);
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
    this.consider(this.main, this.onMain(x, z, this.spot), y);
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
        this.under = ribbon.surface[i];
      }
    } else if (!ribbon.pier[i]) {
      this.beside = Math.max(this.beside, lerp(edge, this.land, smooth(0, 3, beyond)));
    }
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
    return out;
  }

  /** Slope from samples either side. Ignores a sudden edge, so a lip or pier edge does not tilt the normal wildly. */
  private tilt(here: number, after: number, before: number, e: number) {
    const da = after - here;
    const db = here - before;
    return Math.abs(da) > 0.6 ? (Math.abs(db) > 0.6 ? 0 : db / e) : Math.abs(db) > 0.6 ? da / e : (da + db) / (2 * e);
  }

  /** Quick version for the camera, props and effects. */
  heightAt(x: number, z: number, y = 1000) {
    return this.surfaceHeight(x, y, z);
  }

  locate(x: number, y: number, z: number): RoadSpot {
    const at = this.onMain(x, z, this.spot);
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
      const dx = x - o.x;
      const dz = z - o.z;
      const reach = radius + o.radius;
      const dist = Math.hypot(dx, dz);
      if (o.box) {
        if (dist < reach && bottom < o.top) this.pushOutOfBox(dx, dz, radius, o.box, hit);
      } else if (dist < reach && dist > 1e-4 && bottom < o.top) hit(dx / dist, dz / dist, reach - dist);
    }
    const m = this.main;
    const at = this.onMain(x, z, this.spot);
    const i = m.wrap(Math.round(at.f));
    const over = Math.abs(at.v) - (at.half - radius);
    if (m.walls[i] && over > 0 && over < radius + 5 && bottom > m.y[i] - 3) {
      const side = Math.sign(at.v);
      hit(m.dz[i] * side, -m.dx[i] * side, over);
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
    /** Where the loop crosses a row of the grid, left to right. Between an odd and an even crossing is inside. */
    const crossings = (z: number) => {
      const xs: number[] = [];
      for (let i = 0, j = loop.length - 1; i < loop.length; j = i++) {
        const [xi, zi] = loop[i];
        const [xj, zj] = loop[j];
        if (zi > z !== zj > z) xs.push(((xj - xi) * (z - zi)) / (zj - zi) + xi);
      }
      return xs.sort((a, b) => a - b);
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
      for (let c = 0; c < this.cols; c++) {
        const x = minX + c * cell;
        const z = minZ + r * cell;
        const k = r * this.cols + c;
        const near = m.nearest(x, z);
        this.near[k] = near;
        m.project(x, z, near, at);
        const beyond = Math.abs(at.v) - at.half;

        while (passed < edges.length && edges[passed] <= x) passed++;
        let h = this.layout.land(x, z, natural(c, r), beyond, passed % 2 === 1);
        h = this.shapeToRoad(h, m, at, 26);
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
    const at = this.onMain(x, z, this.spot);
    if (Math.abs(at.v) - at.half < room) return false;
    return this.shortcuts.every((_, k) => {
      const c = this.onShortcut(k, x, z, this.spot2);
      return !c || Math.abs(c.v) - c.half > room * 0.6;
    });
  }

  clearOfThings(x: number, z: number, room: number) {
    return this.obstacles.every((o) => Math.hypot(o.x - x, o.z - z) > o.radius + room);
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
