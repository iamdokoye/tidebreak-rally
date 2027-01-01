import type { Track } from '../track/track';
import { STEP, type Surface } from '../track/ribbon';

/** One smooth line to drive: off the main road, through a shortcut and back. Evenly spaced points. */
export interface Route {
  x: number[];
  z: number[];
  dx: number[];
  dz: number[];
  /** Positive bends right, as on a road. */
  curvature: number[];
  half: number[];
  surface: Surface[];
  /** Metres of road to brake on up to each point: none of it while in the air. */
  braking: number[];
  /** Points where the shortcut itself begins and ends. */
  enter: number;
  leave: number;
  /** Where along the lap to start following it, and where it is over. */
  fromS: number;
  toS: number;
}

/** Points of main road at either end, for a smooth way in and out. */
const LEAD = 30;
/** Metres a car flies off a jump at speed. */
const FLIGHT = 56;
const known = new WeakMap<Track, (Route | null)[]>();

/** The line through each shortcut, worked out once. Longer ways round have none: nobody in a hurry takes those. */
export function routesOf(track: Track) {
  let routes = known.get(track);
  if (!routes) known.set(track, (routes = track.shortcuts.map((_, k) => (track.layout.shortcuts[k].detour ? null : lineThrough(track, k)))));
  return routes;
}

function lineThrough(track: Track, k: number): Route {
  const m = track.main;
  const { ribbon, fromS, toS } = track.shortcuts[k];
  const points: { x: number; z: number; half: number; surface: Surface; cut: boolean; lip: boolean }[] = [];
  const add = (road: typeof m, i: number) => points.push({ x: road.x[i], z: road.z[i], half: road.half[i], surface: road.surface[i], cut: road !== m, lip: road.gaps.some((g) => g.from === i) });
  const [a, b] = [Math.round(fromS / m.step), Math.round(toS / m.step)];
  for (let i = a - LEAD; i < a - 4; i++) add(m, m.wrap(i));
  for (let i = 2; i < ribbon.count - 3; i++) add(ribbon, i);
  for (let i = b + 6; i <= b + LEAD; i++) add(m, m.wrap(i));

  // Round off where the two meet.
  let [xs, zs] = [points.map((p) => p.x), points.map((p) => p.z)];
  const blur = (v: number[]) => v.map((_, i) => {
    const r = Math.min(4, i, v.length - 1 - i);
    let sum = 0;
    for (let j = i - r; j <= i + r; j++) sum += v[j];
    return sum / (r * 2 + 1);
  });
  for (let n = 0; n < 6; n++) [xs, zs] = [blur(xs), blur(zs)];

  const route: Route = { x: [], z: [], dx: [], dz: [], curvature: [], half: [], surface: [], braking: [], enter: -1, leave: 0, fromS: fromS - (LEAD - 2) * m.step, toS };
  let left = 0;
  let air = 0;
  let road = 0;
  for (let i = 1; i < points.length; i++) {
    const long = Math.hypot(xs[i] - xs[i - 1], zs[i] - zs[i - 1]);
    if (points[i].lip) air = FLIGHT;
    for (; left < long; left += STEP) {
      const t = left / long;
      if (points[i].cut) {
        if (route.enter < 0) route.enter = route.x.length;
        route.leave = route.x.length;
      }
      route.x.push(xs[i - 1] + (xs[i] - xs[i - 1]) * t);
      route.z.push(zs[i - 1] + (zs[i] - zs[i - 1]) * t);
      route.half.push(points[i].half);
      route.surface.push(points[i].surface);
      route.braking.push((road += air > 0 ? 0 : STEP));
      air -= STEP;
    }
    left -= long;
  }
  const last = route.x.length - 1;
  const at = (i: number) => Math.min(last, Math.max(0, i));
  for (let i = 0; i <= last; i++) {
    const [x, z] = [route.x[at(i + 1)] - route.x[at(i - 1)], route.z[at(i + 1)] - route.z[at(i - 1)]];
    const long = Math.hypot(x, z);
    route.dx.push(x / long);
    route.dz.push(z / long);
  }
  for (let i = 0; i <= last; i++) {
    const [p, q] = [at(i - 2), at(i + 2)];
    route.curvature.push(Math.asin(Math.max(-1, Math.min(1, route.dx[p] * route.dz[q] - route.dz[p] * route.dx[q]))) / ((q - p) * STEP));
  }
  return route;
}
