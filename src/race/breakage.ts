import { dimensions } from '../config';
import type { Vehicle } from '../physics/vehicle';
import { BREAKS, NERVES, SURGE_LOSS } from '../track/breakables';
import type { Track } from '../track/track';

/**
 * Which breakable things are down in one race. Whether one is down depends only on the race clock,
 * so an online player's steps can be rewound and replayed.
 */
export class Breakage {
  private at: Float64Array;
  private by: Int16Array;
  /** Already shown, so a replay does not show it twice. */
  private shown = new Set<number>();

  constructor(private track: Track, private tell: (k: number, by: number, vehicle: Vehicle) => void) {
    this.at = new Float64Array(track.breakables.length).fill(-Infinity);
    this.by = new Int16Array(track.breakables.length).fill(-1);
  }

  /** Seconds since it was knocked over, or -1 while it stands. */
  since(k: number) {
    const t = this.track.clock - this.at[k];
    return t >= 0 && t < BREAKS[this.track.breakables[k].kind].back ? t : -1;
  }

  /** Knock over whatever this car is touching, and slow it a little for each. In a Tide surge that goes for solid things too. */
  touch(vehicle: Vehicle, who: number, surging = false) {
    const p = vehicle.current.position;
    const bottom = p.y + dimensions.body.bottom;
    for (const end of [-0.8, 0.8]) {
      const x = p.x + vehicle.forward.x * end;
      const z = p.z + vehicle.forward.z * end;
      this.track.breakablesNear(x, z, (k, bx, by, bz) => {
        const { kind, radius, tall, tough } = this.track.breakables[k];
        const { loss } = BREAKS[kind];
        if (tough && !surging) return;
        if (!loss || Math.hypot(x - bx, z - bz) > 0.95 + radius || bottom > by + tall || (bottom < by - 2 && !tough) || this.since(k) >= 0) return;
        this.knock(k, who, vehicle);
        // Heavy cars plough on, and boosting punches through.
        const keep = 1 - (loss / vehicle.stats.weight) * (surging ? SURGE_LOSS : vehicle.boost.active ? 0.5 : 1);
        vehicle.velocity.x *= keep;
        vehicle.velocity.z *= keep;
      });
    }
    for (const t of NERVES.ahead) {
      const x = p.x + vehicle.velocity.x * t;
      const z = p.z + vehicle.velocity.z * t;
      this.track.breakablesNear(x, z, (k, bx, by, bz) => {
        if (BREAKS[this.track.breakables[k].kind].loss === 0 && Math.hypot(x - bx, z - bz) < NERVES.room && Math.abs(bottom - by) < 2 && this.since(k) < 0) this.knock(k, who, vehicle);
      });
    }
  }

  private knock(k: number, who: number, vehicle: Vehicle) {
    this.at[k] = this.track.clock;
    this.by[k] = who;
    if (!this.shown.delete(k)) this.tell(k, who, vehicle);
  }

  /** Stand back up whatever this car broke after `clock`, before replaying its steps from there. */
  rewind(who: number, clock: number) {
    this.shown.clear();
    for (let k = 0; k < this.at.length; k++) {
      if (this.by[k] !== who || this.at[k] <= clock) continue;
      this.at[k] = -Infinity;
      this.shown.add(k);
    }
  }

  /** The host says it broke. Returns whether that is news here. */
  learn(k: number, by: number, clock: number) {
    if (!Number.isInteger(k) || k < 0 || k >= this.at.length || !Number.isFinite(clock)) return false;
    const known = Math.abs(this.at[k] - clock) < 1.5;
    if (known && this.by[k] === by) return false;
    this.at[k] = clock;
    this.by[k] = by;
    return !known;
  }

  /** Everything down right now, for someone joining late. */
  down() {
    return [...this.at.keys()].filter((k) => this.since(k) >= 0).map((k) => ({ k, by: this.by[k], at: this.at[k] }));
  }
}
