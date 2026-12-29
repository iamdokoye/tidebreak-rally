import { describe, expect, it } from 'vitest';
import { rollAngle } from '../src/input/tilt';
import { Presses, withDeadZone } from '../src/input/types';

describe('tilt steering', () => {
  /** beta/gamma a phone reports for a given gravity direction in its own axes. */
  const reading = (x: number, y: number, z: number) => {
    const n = Math.hypot(x, y, z);
    const beta = Math.asin(-y / n);
    const gamma = Math.atan2(x, -z);
    return [(beta * 180) / Math.PI, (gamma * 180) / Math.PI] as const;
  };
  // Landscape with the top of the phone to the left: gravity runs along the phone's -x side.
  // `turn` rolls the phone clockwise, `lean` tips the screen back.
  const landscape = (turn: number, lean: number, flipped: boolean) => {
    const t = (turn * Math.PI) / 180;
    const l = (lean * Math.PI) / 180;
    const right = Math.sin(t) * Math.cos(l);
    const up = -Math.cos(t) * Math.cos(l);
    const out = -Math.sin(l);
    return flipped ? reading(-up, right, out) : reading(up, -right, out);
  };

  it.each([[false, 90], [true, 270]])('is level when held level, and right when turned right (flipped: %s)', (flipped, angle) => {
    for (const lean of [5, 30, 60]) {
      expect(rollAngle(...landscape(0, lean, flipped), angle)).toBeCloseTo(0);
      expect(rollAngle(...landscape(20, lean, flipped), angle)).toBeGreaterThan(8);
      expect(rollAngle(...landscape(-20, lean, flipped), angle)).toBeLessThan(-8);
    }
  });
});

describe('sticks and buttons', () => {
  it('has a dead zone with no jump at its edge', () => {
    expect(withDeadZone(0.1, 0.14)).toBe(0);
    expect(withDeadZone(0.15, 0.14)).toBeLessThan(0.02);
    expect(withDeadZone(-1, 0.14)).toBe(-1);
  });

  it('delivers a quick tap exactly once', () => {
    const p = new Presses();
    p.press('boost');
    expect(p.take()).toEqual({ boost: true, item: false, hop: false });
    expect(p.take()).toEqual({ boost: false, item: false, hop: false });
  });
});
