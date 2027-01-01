import { CatmullRomCurve3, Vector3 } from 'three';
import { clamp, lerp } from '../core/math';

export type Surface = 'packed' | 'deep' | 'wet' | 'metal' | 'water' | 'asphalt' | 'flood' | 'lava' | 'ice';

/** One control point of a road. */
export interface Node {
  x: number;
  z: number;
  y: number;
  /** Half the road's width. */
  half: number;
  section: string;
}

export interface SectionStyle {
  surface: Surface;
  /** Solid sides: rock, or a rail. */
  walls?: boolean;
  /** Stands on legs over low ground instead of resting on it. */
  pier?: boolean;
  /** Level of the ground under a pier. The sea bed unless given. */
  floor?: number;
  /** Rock or concrete overhead: `arches` with gaps to the sky, or `sealed` and dark. */
  roof?: 'arches' | 'sealed';
  /** What stands right beside the road, left then right. Solid, with the land raised behind it. */
  edge?: [left: Edge, right: Edge];
  /** Laid stones instead of the bare surface. Looks only. */
  cobbled?: boolean;
}

export type Edge = '' | 'stone' | 'cliff';
const EDGES: Edge[] = ['', 'stone', 'cliff'];

export interface Gap {
  /** A point near the lip. */
  x: number;
  z: number;
  ramp: number;
  rampHeight: number;
  /** Metres to the landing. */
  length: number;
  /** A bump instead of a hole: the road carries on under the jump, sloping back down over `length`. */
  solid?: boolean;
}

/** Where a point is relative to a road. */
export interface OnRibbon {
  /** Fractional sample index. */
  f: number;
  /** Metres right of the centre line. */
  v: number;
  half: number;
}

export const STEP = 2;

/** A road: evenly spaced samples along a spline with width, height and banking. */
export class Ribbon {
  readonly count: number;
  readonly length: number;
  readonly x: Float32Array;
  readonly z: Float32Array;
  readonly y: Float32Array;
  readonly dx: Float32Array;
  readonly dz: Float32Array;
  readonly half: Float32Array;
  /** Height gained per metre to the right. */
  readonly bank: Float32Array;
  /** Rise per metre forward. */
  readonly slope: Float32Array;
  /** Signed curvature (1/m); positive bends right. */
  readonly curvature: Float32Array;
  /** Level the land is shaped to beneath and beside the road. */
  readonly floor: Float32Array;
  readonly gap: Uint8Array;
  readonly walls: Uint8Array;
  readonly pier: Uint8Array;
  /** 0 open sky, 1 arches, 2 sealed. */
  readonly roof: Uint8Array;
  readonly cobbled: Uint8Array;
  /** Left and right: 1 a stone wall, 2 a cliff, and how high each stands. */
  readonly edge: [Uint8Array, Uint8Array];
  readonly rise: [Float32Array, Float32Array];
  private under: Float32Array;
  readonly section: string[] = [];
  readonly surface: Surface[] = [];
  readonly gaps: { ramp: number; from: number; to: number }[] = [];
  /** Bumps to jump off, by the sample at the top of each. */
  readonly hops: number[] = [];
  readonly step: number;

  constructor(nodes: Node[], styles: Record<string, SectionStyle>, gaps: Gap[], readonly closed: boolean, bankScale = 4) {
    const curve = new CatmullRomCurve3(nodes.map((n) => new Vector3(n.x, 0, n.z)), closed, 'centripetal');
    curve.arcLengthDivisions = 3000;
    this.length = curve.getLength();
    this.count = Math.round(this.length / STEP) + (closed ? 0 : 1);
    const spans = closed ? this.count : this.count - 1;
    this.step = this.length / spans;
    const n = this.count;
    const make = () => new Float32Array(n);
    [this.x, this.z, this.y, this.dx, this.dz, this.half, this.bank, this.slope, this.curvature, this.floor] = Array.from({ length: 10 }, make) as Float32Array[];
    this.gap = new Uint8Array(n);
    this.walls = new Uint8Array(n);
    this.pier = new Uint8Array(n);
    this.roof = new Uint8Array(n);
    this.under = make();
    this.cobbled = new Uint8Array(n);
    this.edge = [new Uint8Array(n), new Uint8Array(n)];
    this.rise = [make(), make()];

    for (let i = 0; i < n; i++) {
      const u = i / spans;
      const p = curve.getPointAt(u);
      const d = curve.getTangentAt(u);
      this.x[i] = p.x;
      this.z[i] = p.z;
      this.dx[i] = d.x;
      this.dz[i] = d.z;
      const t = curve.getUtoTmapping(u, 0) * (closed ? nodes.length : nodes.length - 1);
      const a = nodes[Math.floor(t) % nodes.length];
      const b = nodes[(Math.floor(t) + 1) % nodes.length];
      this.y[i] = lerp(a.y, b.y, t % 1);
      this.half[i] = lerp(a.half, b.half, t % 1);
      this.section.push(a.section);
      const style = styles[a.section];
      this.surface.push(style.surface);
      this.walls[i] = style.walls ? 1 : 0;
      this.pier[i] = style.pier ? 1 : 0;
      this.roof[i] = style.roof === 'sealed' ? 2 : style.roof ? 1 : 0;
      this.under[i] = style.floor ?? -4;
      this.cobbled[i] = style.cobbled ? 1 : 0;
      for (const side of [0, 1]) this.edge[side][i] = EDGES.indexOf(style.edge?.[side] ?? '');
    }
    // Straight lines between control heights, rounded off into smooth crests and dips.
    for (let k = 0; k < 5; k++) this.blur(this.y, 5);
    this.blur(this.half, 6);

    for (let i = 0; i < n; i++) {
      const a = this.wrap(i - 2);
      const b = this.wrap(i + 2);
      const cross = this.dx[a] * this.dz[b] - this.dz[a] * this.dx[b];
      this.curvature[i] = Math.asin(clamp(cross, -1, 1)) / (4 * this.step);
      this.bank[i] = clamp(-this.curvature[i] * bankScale, -0.2, 0.2);
    }
    for (let k = 0; k < 3; k++) this.blur(this.bank, 6);

    for (const g of gaps) {
      const lip = this.nearest(g.x, g.z);
      const from = lip - Math.round(g.ramp / this.step);
      const to = lip + Math.round(g.length / this.step);
      for (let i = from; i <= lip; i++) this.y[this.wrap(i)] += g.rampHeight * ((i - from) / (lip - from)) ** 2;
      if (g.solid) {
        for (let i = lip + 1; i < to; i++) this.y[this.wrap(i)] += g.rampHeight * (1 - (i - lip) / (to - lip));
        this.hops.push(lip);
        continue;
      }
      for (let i = lip + 1; i < to; i++) this.gap[this.wrap(i)] = 1;
      for (let i = from; i <= to; i++) this.bank[this.wrap(i)] = 0;
      this.gaps.push({ ramp: from, from: lip, to });
    }
    this.level();
  }

  /** Slopes and land levels, worked out from the finished heights. */
  private level() {
    const n = this.count;
    for (let i = 0; i < n; i++) {
      const a = this.gap[this.wrap(i - 1)] || this.gap[i] ? i : this.wrap(i - 1);
      const b = this.gap[this.wrap(i + 1)] ? i : this.wrap(i + 1);
      const run = (((b - a + n) % n) || 1) * this.step;
      this.slope[i] = (this.y[b] - this.y[a]) / run;
      this.floor[i] = this.pier[i] ? this.under[i] : this.gap[i] ? this.y[i] - 7 : this.y[i];
    }
    this.blur(this.floor, 3);
    for (let i = 0; i < n; i++) this.floor[i] = Math.min(this.floor[i], this.y[i]);
  }

  /** Work out how high the edges stand, leaving them open wherever `open` says so and tapering towards each opening. */
  raiseEdges(open: (i: number, side: number) => boolean) {
    for (const side of [0, 1]) {
      const edge = this.edge[side];
      for (let i = 0; i < this.count; i++) if (edge[i] && (this.gap[i] || open(i, side))) edge[i] = 0;
      for (let i = 0; i < this.count; i++) {
        if (!edge[i]) continue;
        let room = 1;
        while (room < 9 && edge[this.wrap(i + room)] && edge[this.wrap(i - room)]) room++;
        const lumps = Math.sin(i * 0.13 + side * 2) * 1.3 + Math.sin(i * 0.31 + side) * 0.7;
        this.rise[side][i] = edge[i] === 1 ? 2.6 : (6.8 + lumps) * (0.3 + 0.7 * Math.sin(((room / 9) * Math.PI) / 2));
      }
    }
  }

  /** Lay both ends flat on another road, and ease into this road's own height from its edge. */
  joinTo(road: Ribbon) {
    const at: OnRibbon = { f: 0, v: 0, half: 0 };
    const EASE = 9;
    for (const [start, way] of [[0, 1], [this.count - 1, -1]]) {
      let lift = 0;
      let tilt = 0;
      let past = 0;
      for (let i = start; past <= EASE && i >= 0 && i < this.count && !this.gap[i]; i += way) {
        const onRoad = (v: number) => {
          const x = this.x[i] - this.dz[i] * v;
          const z = this.z[i] + this.dx[i] * v;
          road.project(x, z, road.nearest(x, z), at);
          return road.height(at.f, at.v);
        };
        const half = this.half[i];
        const y = onRoad(0);
        if (past === 0 && Math.abs(at.v) < at.half) {
          const bank = (onRoad(half) - onRoad(-half)) / (2 * half);
          lift = y - this.y[i];
          tilt = bank - this.bank[i];
        } else past++;
        const k = 1 - past / EASE;
        this.y[i] += lift * k * k * (3 - 2 * k);
        this.bank[i] += tilt * k;
      }
    }
    this.level();
  }

  wrap(i: number) {
    return this.closed ? ((i % this.count) + this.count) % this.count : clamp(i, 0, this.count - 1);
  }

  nearest(x: number, z: number): number {
    // Every eighth sample first, then only the stretches that could still hold something closer.
    const HOP = 8;
    let best = 0;
    let bestDistance = Infinity;
    for (let i = 0; i < this.count; i += HOP) {
      const d = this.apart(i, x, z);
      if (d < bestDistance) {
        bestDistance = d;
        best = i;
      }
    }
    const reach = (Math.sqrt(bestDistance) + HOP * this.step) ** 2;
    for (let i = 0; i < this.count; i += HOP) {
      if (this.apart(i, x, z) > reach) continue;
      for (let k = i + 1; k < Math.min(i + HOP, this.count); k++) {
        const d = this.apart(k, x, z);
        if (d < bestDistance) {
          bestDistance = d;
          best = k;
        }
      }
    }
    return best;
  }

  private apart(k: number, x: number, z: number) {
    return (this.x[k] - x) ** 2 + (this.z[k] - z) ** 2;
  }

  /** Project onto the road, starting from a sample that is already close. */
  project(x: number, z: number, near: number, out: OnRibbon): OnRibbon {
    let i = near;
    let d = this.apart(i, x, z);
    for (let guard = 0; guard < 40; guard++) {
      const a = this.wrap(i + 1);
      const b = this.wrap(i - 1);
      const da = this.apart(a, x, z);
      const db = this.apart(b, x, z);
      if (da < d && da <= db) (i = a), (d = da);
      else if (db < d) (i = b), (d = db);
      else break;
    }
    const rx = x - this.x[i];
    const rz = z - this.z[i];
    const along = (rx * this.dx[i] + rz * this.dz[i]) / this.step;
    out.f = this.closed ? i + along : i + along;
    // Measured from the blended direction, so it changes smoothly between samples.
    const j = this.wrap(along >= 0 ? i + 1 : i - 1);
    const k = Math.min(Math.abs(along), 1);
    const cx = lerp(this.x[i], this.x[j], k);
    const cz = lerp(this.z[i], this.z[j], k);
    const dx = lerp(this.dx[i], this.dx[j], k);
    const dz = lerp(this.dz[i], this.dz[j], k);
    out.v = -(x - cx) * dz + (z - cz) * dx;
    out.half = this.sample(this.half, out.f);
    return out;
  }

  sample(values: Float32Array, f: number): number {
    const i = Math.floor(f);
    return lerp(values[this.wrap(i)], values[this.wrap(i + 1)], f - i);
  }

  isGap(f: number) {
    return this.gap[this.wrap(Math.round(f))] === 1;
  }

  height(f: number, v: number) {
    // Never blend across the lip of a jump.
    const i = this.wrap(Math.floor(f));
    const j = this.wrap(Math.floor(f) + 1);
    const k = f - Math.floor(f);
    const y = this.gap[i] ? this.y[j] : this.gap[j] ? this.y[i] + this.slope[i] * this.step * k : lerp(this.y[i], this.y[j], k);
    return y + v * this.sample(this.bank, f);
  }

  private blur(values: Float32Array, radius: number) {
    const source = values.slice();
    for (let i = 0; i < this.count; i++) {
      let sum = 0;
      for (let k = -radius; k <= radius; k++) sum += source[this.wrap(i + k)];
      values[i] = sum / (radius * 2 + 1);
    }
  }
}
