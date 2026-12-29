import { config } from '../config';

/** The three-segment meter. Drifts and tricks fill it; only the boost button (or a boost pad) spends speed. */
export class Boost {
  /** 0 to 3 segments. */
  stored = 0;
  timeLeft = 0;

  get active() {
    return this.timeLeft > 0;
  }

  /** Which segment is being filled, 1 to 3. This is the spark colour. */
  get level(): 1 | 2 | 3 {
    return this.stored >= 2 ? 3 : this.stored >= 1 ? 2 : 1;
  }

  add(amount: number) {
    this.stored = Math.min(3, this.stored + amount);
  }

  /** `width` is the slide angle as a share of the widest allowed. */
  fill(width: number, dt: number) {
    this.add(((0.7 + config.boost.angleBonus * Math.min(width, 1)) * dt) / config.boost.fillTime);
  }

  /** Returns whether a segment was spent. */
  use(): boolean {
    if (this.stored < 1 || this.timeLeft > 0.25) return false; // do not waste a segment mid-boost
    this.stored -= 1;
    this.timeLeft = config.boost.burst;
    return true;
  }

  pad() {
    this.timeLeft = Math.max(this.timeLeft, config.boost.padTime);
  }

  step(dt: number) {
    this.timeLeft = Math.max(0, this.timeLeft - dt);
  }
}
