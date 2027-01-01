import { angleDelta, lerp } from '../core/math';
import type { MapId } from '../track/maps';
import { routeKey } from '../track/routes';
import type { Racer } from './race';

/** Seconds between saved ghost samples (10 Hz). */
export const GHOST_STEP = 0.1;
const STRIDE = 5; // [x, y, z, yaw, progress]
const KEY = (map: MapId) => `tidebreak.ghost.${routeKey(map)}`;

export interface GhostRun {
  time: number;
  bestLap: number;
  buggy: number;
  driver: number;
  /** Flat array of [x, y, z, yaw, progress] every `GHOST_STEP` seconds from clock = 0. */
  samples: number[];
}

export interface GhostPose {
  x: number;
  y: number;
  z: number;
  yaw: number;
  progress: number;
}

const r2 = (n: number) => Math.round(n * 100) / 100;

/** Records a racer's run during a Time Trial. */
export class GhostRecorder {
  private samples: number[] = [];
  private next = 0;

  step(clock: number, racer: Racer) {
    if (clock < 0 || racer.finished) return;
    while (clock >= this.next && this.samples.length < 3600 * STRIDE) {
      const { position: p, rotation: q } = racer.vehicle.current;
      const yaw = Math.atan2(2 * (q.w * q.y + q.x * q.z), 1 - 2 * (q.x * q.x + q.y * q.y));
      this.samples.push(r2(p.x), r2(p.y), r2(p.z), r2(yaw), r2(racer.progress));
      this.next += GHOST_STEP;
    }
  }

  finish(racer: Racer): GhostRun {
    return { time: r2(racer.time), bestLap: r2(racer.bestLap), buggy: racer.buggy, driver: racer.driver, samples: this.samples };
  }
}

/** Smoothly interpolated ghost position at `clock` seconds into the race. */
export function sampleGhost(ghost: GhostRun, clock: number): GhostPose | null {
  const count = Math.floor(ghost.samples.length / STRIDE);
  if (count === 0 || clock < 0) return null;
  const f = Math.min(clock / GHOST_STEP, count - 1);
  const i = Math.floor(f);
  const j = Math.min(i + 1, count - 1);
  const k = f - i;
  const a = i * STRIDE;
  const b = j * STRIDE;
  const s = ghost.samples;
  return {
    x: lerp(s[a], s[b], k),
    y: lerp(s[a + 1], s[b + 1], k),
    z: lerp(s[a + 2], s[b + 2], k),
    yaw: s[a + 3] + angleDelta(s[a + 3], s[b + 3]) * k,
    progress: lerp(s[a + 4], s[b + 4], k),
  };
}

/** Live time delta vs the ghost at the player's current track progress: negative means ahead of the ghost. */
export function ghostDelta(ghost: GhostRun, clock: number, progress: number): number | null {
  const count = Math.floor(ghost.samples.length / STRIDE);
  if (count < 2 || clock <= 0 || progress <= 0) return null;
  const s = ghost.samples;
  const last = (count - 1) * STRIDE;
  if (progress >= s[last + 4]) return clock - ghost.time;
  let lo = 0;
  let hi = count - 1;
  while (lo + 1 < hi) {
    const mid = (lo + hi) >> 1;
    if (s[mid * STRIDE + 4] < progress) lo = mid;
    else hi = mid;
  }
  const p0 = s[lo * STRIDE + 4];
  const p1 = s[hi * STRIDE + 4];
  const frac = p1 > p0 ? (progress - p0) / (p1 - p0) : 0;
  const ghostTime = (lo + frac) * GHOST_STEP;
  return clock - ghostTime;
}

export function loadGhost(map: MapId): GhostRun | null {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY(map)) ?? 'null') as Partial<GhostRun> | null;
    if (!raw || typeof raw.time !== 'number' || !Array.isArray(raw.samples) || raw.samples.length < STRIDE) return null;
    return {
      time: raw.time,
      bestLap: typeof raw.bestLap === 'number' ? raw.bestLap : 0,
      buggy: Number.isInteger(raw.buggy) ? (raw.buggy as number) : 0,
      driver: Number.isInteger(raw.driver) ? (raw.driver as number) : 0,
      samples: raw.samples.filter((n): n is number => typeof n === 'number' && Number.isFinite(n)),
    };
  } catch {
    return null;
  }
}

export function saveGhost(map: MapId, run: GhostRun): boolean {
  try {
    localStorage.setItem(KEY(map), JSON.stringify(run));
    return true;
  } catch {
    return false;
  }
}
