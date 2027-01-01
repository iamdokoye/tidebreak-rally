import { config } from '../config';
import { clamp } from '../core/math';
import type { Vehicle } from '../physics/vehicle';
import type { Racer } from './race';

/** How far above another car's middle a car rests when it stands on its roof. */
const ROOF = 1.25;
/** How far a car's middle is above the ground it stands on. */
const REST = 0.75;

/** Seconds until `from` comes down to roof height over `to`, or -1 if it will not. `up` is extra speed from a hop not made yet. */
function landsIn(from: Vehicle, to: Vehicle, up = 0) {
  const g = config.air.gravity * config.hop.gravity;
  const { x, y, z } = to.current.position;
  // Someone in the air is back on the ground by the time a jump comes down on them.
  const flying = to.groundedWheels === 0;
  const rise = from.velocity.y + up - (flying ? 0 : to.velocity.y);
  const above = from.current.position.y - (flying ? Math.min(y, to.track.heightAt(x, z, y) + REST) : y) - ROOF;
  const root = rise * rise + 2 * g * above;
  return root < 0 ? -1 : (rise + Math.sqrt(root)) / g;
}

/** Where `to` will be, seen from `from`, after `t` seconds at the speeds they have now. */
function missBy(from: Vehicle, to: Vehicle, t: number) {
  const [a, b] = [from.current.position, to.current.position];
  return { x: b.x - a.x + (to.velocity.x - from.velocity.x) * t, z: b.z - a.z + (to.velocity.z - from.velocity.z) * t };
}

/** Still racing, not flattened, and not just back from a hit. */
const open = (r: Racer) => !r.finished && r.knockLeft <= 0 && r.vehicle.immuneLeft <= 0;

/** Whether two racers are on the same side, and leave each other alone. */
type Friends = (a: number, b: number) => boolean;
const nobody: Friends = () => false;

export interface Prey {
  racer: Racer;
  /** Seconds until landing on them. */
  t: number;
  x: number;
  z: number;
  /** Lower is a better target. */
  miss: number;
}

/**
 * Who this car would come down on: from a hop made now, or from the one it is in, with no lock-on.
 * The one answer for the overhead warning and the computers.
 */
export function preyOf(racer: Racer, racers: Racer[], friends: Friends = nobody): Prey | null {
  const { vehicle } = racer;
  const hopping = vehicle.hopped && vehicle.groundedWheels === 0;
  if (racer.finished || racer.knockLeft > 0 || vehicle.stunLeft > 0 || (!hopping && vehicle.groundedWheels < 2)) return null;
  const { reach } = config.knockout;
  let best: Prey | null = null;
  for (const other of racers) {
    if (other === racer || !open(other) || friends(racer.id, other.id)) continue;
    const t = landsIn(vehicle, other.vehicle, hopping ? 0 : config.hop.strength * vehicle.stats.hop);
    if (t <= 0 || t > 1.6) continue;
    const { x, z } = missBy(vehicle, other.vehicle, t);
    const miss = Math.hypot(x, z);
    if (miss > reach) continue;
    if (!best || miss < best.miss) best = { racer: other, t, x, z, miss };
  }
  return best;
}

/** Whether `a` has just come down on top of `b`. */
export function landedOn(a: Racer, b: Racer) {
  const [top, under] = [a.vehicle, b.vehicle];
  if (a.finished || a.knockLeft > 0 || !open(b) || top.stunLeft > 0 || top.groundedWheels > 0 || top.airTime < 0.1) return false;
  const [p, q] = [top.current.position, under.current.position];
  const above = p.y - q.y;
  // Any touch counts for a player. Computers have to land it properly.
  const [low, long, wide] = a.player ? [0.2, 3.4, 2.4] : [0.55, 2.7, 1.6];
  if (above < low || above > 1.6 || top.velocity.y - under.velocity.y > -0.5) return false;
  const { x, y, z, w } = under.current.rotation;
  const [fx, fz] = [2 * (x * z + w * y), 1 - 2 * (x * x + y * y)];
  const size = Math.hypot(fx, fz) || 1;
  const [dx, dz] = [p.x - q.x, p.z - q.z];
  return Math.abs((dx * fx + dz * fz) / size) < long && Math.abs((dx * fz - dz * fx) / size) < wide;
}

/** How soon someone comes down on this racer, 0 to 1, or 0 for nobody. */
export function overhead(racer: Racer, racers: Racer[], friends: Friends = nobody) {
  let worst = 0;
  for (const other of racers) {
    if (other === racer || !other.vehicle.hopped) continue;
    const prey = preyOf(other, racers, friends);
    if (prey?.racer === racer) worst = Math.max(worst, clamp(1.1 - prey.t, 0.4, 1));
  }
  return worst;
}
