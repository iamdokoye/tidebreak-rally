import { config } from '../config';
import { approach, clamp } from '../core/math';

/** The boost tank. Drifts and air time fill it; it drains for as long as the button is held, and thrust swells and fades. */
export class Boost {
  /** 0 to 3, a third for each spark colour. */
  stored = 0;
  /** Burning fuel from the tank. */
  burning = false;
  /** Seconds of free thrust left from a pad. */
  padLeft = 0;
  /** 0 to 1, climbing while there is thrust and falling after it. */
  ramp = 0;

  /** There is thrust now. The push itself is `power`, which trails behind. */
  get active() {
    return this.burning || this.padLeft > 0;
  }

  /** How hard it pushes, 0 to 1, gentle at both ends. */
  get power() {
    return this.ramp * this.ramp * (3 - 2 * this.ramp);
  }

  /** Which third is being filled, 1 to 3. This is the spark colour. */
  get level(): 1 | 2 | 3 {
    return this.stored >= 2 ? 3 : this.stored >= 1 ? 2 : 1;
  }

  add(amount: number) {
    this.stored = clamp(this.stored + amount, 0, 3);
  }

  /** `width` is the slide angle as a share of the widest allowed. */
  fill(width: number, dt: number) {
    this.add(((0.7 + config.boost.angleBonus * Math.min(width, 1)) * dt) / config.boost.fillTime);
  }

  pad() {
    this.padLeft = Math.max(this.padLeft, config.boost.padTime);
  }

  /** Thrust stops at once, for hits and resets. */
  cut() {
    this.burning = false;
    this.padLeft = this.ramp = 0;
  }

  /** `held` is the boost button and `size` how long this car's tank lasts, around 1. Returns whether it lit on this step. */
  step(held: boolean, dt: number, size = 1): boolean {
    const { tankTime, minimum, riseTime, fadeTime } = config.boost;
    const was = this.burning;
    // Lighting it takes a little fuel, so holding the button on an empty tank does not sputter.
    this.burning = held && (was ? this.stored > 0 : this.stored >= minimum * 3);
    if (this.burning) this.add((-3 * dt) / (tankTime * size));
    this.padLeft = Math.max(0, this.padLeft - dt);
    this.ramp = approach(this.ramp, this.active ? 1 : 0, dt / (this.active ? riseTime : fadeTime));
    return this.burning && !was;
  }
}
