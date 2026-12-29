import type { Vector3 } from 'three';
import { dimensions } from '../config';
import { clamp, lerp, seeded } from '../core/math';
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

const STYLES: Record<string, SectionStyle> = {
  beach: { surface: 'packed' },
  grove: { surface: 'packed' },
  tunnel: { surface: 'packed', walls: true },
  boardwalk: { surface: 'metal', walls: true, pier: true },
  jump: { surface: 'metal', pier: true },
  landing: { surface: 'packed' },
  cave: { surface: 'wet', walls: true },
  climb: { surface: 'packed' },
  dunes: { surface: 'packed' },
  planks: { surface: 'metal', pier: true },
  ridge: { surface: 'deep' },
};

/** The layout is drawn at 1:1 and built this much bigger. Grow it with the top speed, and corners need the same steering and laps last as long. */
export const SIZE = 1.4;
const n = (x: number, z: number, y: number, half: number, section: string): Node => ({ x: x * SIZE, z: z * SIZE, y, half: half * 1.15, section });

const MAIN: Node[] = [
  n(-110, 236, 1.4, 10, 'beach'), n(-20, 238, 1.3, 10, 'beach'), n(80, 236, 1.5, 9.5, 'beach'), n(168, 228, 2.2, 9, 'beach'),
  n(222, 218, 3, 8.5, 'grove'), n(266, 197, 3.8, 8, 'grove'), n(290, 163, 4.2, 7.5, 'grove'), n(253, 121, 5.5, 7.5, 'grove'), n(216, 78, 6, 7.5, 'grove'), n(253, 34, 5, 7.5, 'grove'), n(290, -8, 5.5, 8, 'grove'),
  n(306, -52, 7, 8, 'tunnel'), n(308, -100, 8, 7.5, 'tunnel'), n(286, -150, 8, 7.5, 'tunnel'), n(240, -186, 6.5, 7, 'tunnel'),
  n(176, -205, 4.2, 6.2, 'boardwalk'), n(90, -209, 3.6, 6, 'boardwalk'), n(14, -199, 4, 6.5, 'boardwalk'),
  n(-44, -186, 4.6, 7.5, 'jump'), n(-128, -164, 3.4, 9, 'landing'),
  n(-184, -148, 2, 8, 'cave'), n(-240, -120, 0.4, 7, 'cave'), n(-278, -72, -0.2, 7, 'cave'), n(-288, -20, 0.3, 7.5, 'cave'),
  n(-274, 30, 3.5, 8, 'climb'), n(-232, 62, 9, 8, 'climb'), n(-180, 68, 15, 8, 'climb'),
  n(-126, 72, 20, 9, 'dunes'), n(-98, 106, 20, 9.5, 'dunes'), n(-126, 146, 16, 10, 'dunes'), n(-190, 166, 10, 10.5, 'dunes'), n(-256, 175, 5, 10.5, 'dunes'),
  n(-310, 177, 2.6, 10, 'dunes'), n(-338, 189, 1.9, 10, 'dunes'), n(-347, 212, 1.6, 10, 'beach'), n(-338, 236, 1.4, 10, 'beach'), n(-310, 247, 1.4, 10, 'beach'), n(-240, 243, 1.4, 10, 'beach'), n(-180, 237, 1.4, 10, 'beach'),
];

/** `ramp` and `length` are real metres. */
const gapAt = (x: number, z: number, ramp: number, rampHeight: number, length: number): Gap => ({ x: x * SIZE, z: z * SIZE, ramp, rampHeight, length });

const MAIN_GAPS: Gap[] = [gapAt(-72, -179, 32, 4, 32)];

/** Quicker but riskier lines. Their ends sit inside the main road. */
const SHORTCUTS: { name: string; nodes: Node[]; gaps: Gap[] }[] = [
  {
    // Bare planks over the inlet, skipping a whole S-bend. No rails, and a missing section.
    name: 'Broken Pier',
    nodes: [n(287, 176, 0, 3.6, 'planks'), n(299, 140, 4.6, 3.4, 'planks'), n(304, 105, 4.8, 3.2, 'planks'), n(304, 62, 4.8, 3.2, 'planks'), n(301, 24, 5, 3.4, 'planks'), n(292, -10, 0, 3.6, 'planks')],
    gaps: [gapAt(304, 92, 13, 1.6, 15)],
  },
  {
    // Straight over the dune crest through soft sand, with a leap across the blowhole.
    name: 'Blowhole Leap',
    nodes: [n(-212, 65, 0, 4.4, 'ridge'), n(-184, 88, 16, 3.8, 'ridge'), n(-168, 116, 17.5, 3.8, 'ridge'), n(-162, 140, 15, 4.2, 'ridge'), n(-178, 162, 0, 4.8, 'ridge')],
    gaps: [gapAt(-170, 112, 14, 1.9, 15)],
  },
];

export const BOUNDS = { minX: -670, maxX: 640, minZ: -500, maxZ: 530, cell: 5 };

const smooth = (a: number, b: number, v: number) => {
  const k = clamp((v - a) / (b - a), 0, 1);
  return k * k * (3 - 2 * k);
};

/** Gentle repeatable hills from a few rotated waves. */
const hills = (x: number, z: number) =>
  Math.sin(x * 0.021 + Math.sin(z * 0.017) * 1.7) * 0.5 + Math.sin(z * 0.034 - x * 0.012 + 1.3) * 0.32 + Math.sin(x * 0.071 + z * 0.058) * 0.18;

/** The race track and the island it sits on. Pure data and maths: no rendering here. */
export class CoralRun {
  readonly main = new Ribbon(MAIN, STYLES, MAIN_GAPS, true);
  readonly shortcuts: { name: string; ribbon: Ribbon; fromS: number; toS: number }[];
  readonly ribbons: Ribbon[];
  readonly length = this.main.length;
  readonly cols = Math.round((BOUNDS.maxX - BOUNDS.minX) / BOUNDS.cell) + 1;
  readonly rows = Math.round((BOUNDS.maxZ - BOUNDS.minZ) / BOUNDS.cell) + 1;
  readonly heights = new Float32Array(this.cols * this.rows);
  readonly obstacles: Obstacle[] = [];
  readonly palms: Place[] = [];
  readonly rocks: Place[] = [];
  readonly huts: Place[] = [];
  readonly crates: Place[] = [];
  readonly pads: { x: number; y: number; z: number; heading: number; slope: number; s: number }[] = [];
  readonly capsuleSpots: { x: number; y: number; z: number; s: number }[] = [];
  private near = new Int16Array(this.cols * this.rows);
  private obstacleGrid = new Map<number, Obstacle[]>();
  private spot: OnRibbon = { f: 0, v: 0, half: 0 };
  private spot2: OnRibbon = { f: 0, v: 0, half: 0 };

  constructor() {
    this.shortcuts = SHORTCUTS.map(({ name, nodes, gaps }) => {
      // Meet the main road exactly at both ends.
      const ends = [nodes[0], nodes[nodes.length - 1]].map((node) => {
        const at = this.main.project(node.x, node.z, this.main.nearest(node.x, node.z), this.spot);
        node.y = this.main.height(at.f, at.v);
        return at.f * this.main.step;
      });
      const ribbon = new Ribbon(nodes, STYLES, gaps, false, 1);
      ribbon.joinTo(this.main);
      return { name, ribbon, fromS: ends[0], toS: ends[1] };
    });
    this.ribbons = [this.main, ...this.shortcuts.map((c) => c.ribbon)];
    this.shapeLand();
    this.placeThings();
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

  private onMain(x: number, z: number, out: OnRibbon) {
    const c = clamp(Math.round((x - BOUNDS.minX) / BOUNDS.cell), 0, this.cols - 1);
    const r = clamp(Math.round((z - BOUNDS.minZ) / BOUNDS.cell), 0, this.rows - 1);
    return this.main.project(x, z, this.near[r * this.cols + c], out);
  }

  /** Project onto a shortcut, or null when nowhere near it. */
  private onShortcut(k: number, x: number, z: number, out: OnRibbon): OnRibbon | null {
    const { ribbon } = this.shortcuts[k];
    const mid = ribbon.count >> 1;
    if (Math.hypot(x - ribbon.x[mid], z - ribbon.z[mid]) > ribbon.length * 0.6 + 14) return null;
    ribbon.project(x, z, ribbon.nearest(x, z), out);
    return out.f < -0.5 || out.f > ribbon.count - 0.5 ? null : out;
  }

  /** Land without roads, as drawn. */
  terrain(x: number, z: number): number {
    const fx = clamp((x - BOUNDS.minX) / BOUNDS.cell, 0, this.cols - 1.001);
    const fz = clamp((z - BOUNDS.minZ) / BOUNDS.cell, 0, this.rows - 1.001);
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
  private surfaceHeight(x: number, y: number, z: number): number {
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
      if (dist < reach && dist > 1e-4 && bottom < o.top) hit(dx / dist, dz / dist, reach - dist);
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

  sectionAt(s: number) {
    return this.main.section[this.main.wrap(Math.round(s / this.main.step))];
  }

  // ---- Building ----------------------------------------------------------

  private shapeLand() {
    const { minX, minZ, cell, maxX, maxZ } = BOUNDS;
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
        let h = natural(c, r);
        if (passed % 2) h += hills(x, z) * 3 * smooth(4, 40, beyond) + smooth(10, 70, beyond) * 2;
        else h += hills(x, z) * smooth(8, 30, beyond) - Math.max(0, beyond - 13) * 0.21;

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

  private placeThings() {
    const random = seeded(2106);
    const m = this.main;
    const clearOfRoads = (x: number, z: number, room: number) => {
      const at = this.onMain(x, z, this.spot);
      if (Math.abs(at.v) - at.half < room) return false;
      return this.shortcuts.every((_, k) => {
        const c = this.onShortcut(k, x, z, this.spot2);
        return !c || Math.abs(c.v) - c.half > room * 0.6;
      });
    };
    const clearOfThings = (x: number, z: number, room: number) => this.obstacles.every((o) => Math.hypot(o.x - x, o.z - z) > o.radius + room);

    // Beside the road first, dense in the grove, then sparser over the whole island.
    const palm = (x: number, z: number, room: number) => {
      const y = this.terrain(x, z);
      if (y < 0.6 || !clearOfRoads(x, z, room) || !clearOfThings(x, z, 3.2)) return;
      this.palms.push({ x, y, z, scale: 0.85 + random() * 0.6, turn: random() * 6.28 });
      this.obstacles.push({ x, z, radius: 0.5, top: y + 8 });
    };
    for (let i = 0; i < m.count; i++) {
      const section = m.section[i];
      if (m.walls[i] || m.pier[i]) continue;
      const tries = section === 'grove' ? 3 : random() < 0.35 ? 1 : 0;
      for (let k = 0; k < tries; k++) {
        const v = (random() < 0.5 ? -1 : 1) * (m.half[i] + 4 + random() * (section === 'grove' ? 20 : 26));
        palm(m.x[i] - m.dz[i] * v, m.z[i] + m.dx[i] * v, 3.4);
      }
    }
    const scatter = (count: number, add: (x: number, z: number) => boolean) => {
      for (let placed = 0, tries = 0; placed < count && tries < count * 40; tries++) {
        if (add(lerp(BOUNDS.minX, BOUNDS.maxX, random()), lerp(BOUNDS.minZ, BOUNDS.maxZ, random()))) placed++;
      }
    };
    scatter(140, (x, z) => (palm(x, z, 8), this.terrain(x, z) > 0.6));
    scatter(160, (x, z) => {
      const y = this.terrain(x, z);
      const scale = 1.2 + random() ** 2 * 5;
      if (y < -1.5 || !clearOfRoads(x, z, 5 + scale) || !clearOfThings(x, z, scale + 2)) return false;
      this.rocks.push({ x, y, z, scale, turn: random() * 6.28 });
      this.obstacles.push({ x, z, radius: scale * 0.95, top: y + scale * 0.85 });
      return true;
    });
    const hut = (s: number, v: number) => {
      const p = this.poseAt(s, v);
      const y = this.terrain(p.x, p.z);
      if (y < -1 || !clearOfThings(p.x, p.z, 5)) return;
      this.huts.push({ x: p.x, y, z: p.z, scale: 1, turn: p.heading + (v > 0 ? -Math.PI / 2 : Math.PI / 2) });
      this.obstacles.push({ x: p.x, z: p.z, radius: 3.4, top: y + 6 });
    };
    for (const [s, v] of [[42, -23], [87, -24], [146, -23], [180, 22], [224, -25], [300, 23], [462, -22], [784, 22], [this.length - 98, -23], [this.length - 154, -24], [this.length - 266, 23]]) hut(s, v);

    // Pads sit where speed matters: off the line, into the jump, out of the cave, and on the sprint.
    const jump = m.gaps[0].from * m.step;
    const find = (x: number, z: number) => m.nearest(x * SIZE, z * SIZE) * m.step;
    for (const [s, v] of [[150 * SIZE, 0], [jump - 56, -3], [jump - 56, 3], [find(-276, 24), 0], [find(-160, 158), -4], [find(-256, 176), 4]]) {
      const p = this.poseAt(s, v);
      this.pads.push({ x: p.x, y: p.y, z: p.z, heading: p.heading, slope: m.sample(m.slope, s / m.step), s });
    }
    for (const at of [[60, 237], [236, 56], [310, -116], [100, -209], [-205, -139], [-110, 128], [-285, 176]]) {
      const s = find(at[0], at[1]);
      const half = m.sample(m.half, s / m.step);
      for (let k = -1.5; k <= 1.5; k++) {
        const p = this.poseAt(s, (k / 1.5) * half * 0.66);
        this.capsuleSpots.push({ x: p.x, y: p.y, z: p.z, s });
      }
    }
    // Loose crates mark the risky lines' entrances and dress the beach.
    for (const [s, v] of [[28, 15.5], [31, 17], [168, -16], [this.length - 56, 15.5], [this.length - 210, -16.5], [353, 14.5]]) {
      const p = this.poseAt(s, v);
      const y = this.heightAt(p.x, p.z);
      if (!clearOfThings(p.x, p.z, 1.4)) continue;
      this.crates.push({ x: p.x, y, z: p.z, scale: 1.3, turn: random() * 1.5 });
      this.obstacles.push({ x: p.x, z: p.z, radius: 0.95, top: y + 1.4 });
    }
  }
}

