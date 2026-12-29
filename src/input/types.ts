/** What a driver asks for, whoever or whatever is driving. */
export interface DriveInput {
  /** 0..1 */
  throttle: number;
  /** 0..1; reverses once stopped */
  brake: number;
  /** -1 left, +1 right */
  steer: number;
  drift: boolean;
  /** True only on the step the button went down. */
  boost: boolean;
  item: boolean;
  /** Hop on the ground, trick in the air. */
  hop: boolean;
}

export const noInput = (): DriveInput => ({ throttle: 0, brake: 0, steer: 0, drift: false, boost: false, item: false, hop: false });

export type Device = 'keyboard' | 'touch' | 'gamepad';

/** One-off presses, held until the next physics step so a quick tap is never missed. */
export class Presses {
  private down = { boost: false, item: false, hop: false };
  press(what: 'boost' | 'item' | 'hop') {
    this.down[what] = true;
  }
  take() {
    const taken = this.down;
    this.down = { boost: false, item: false, hop: false };
    return taken;
  }
}

/** Ignore small wobble around the centre without a jump at the edge of the dead zone. */
export const withDeadZone = (v: number, dead: number) => {
  const size = Math.min(Math.abs(v), 1);
  return size <= dead ? 0 : (Math.sign(v) * (size - dead)) / (1 - dead);
};
