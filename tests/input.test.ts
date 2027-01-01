import { afterEach, describe, expect, it, vi } from 'vitest';
import { KeyboardInput } from '../src/input/keyboard';
import { rollAngle, TiltInput } from '../src/input/tilt';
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
    p.press('item');
    expect(p.take()).toMatchObject({ item: true, hop: false });
    expect(p.take()).toMatchObject({ item: false, hop: false });
    p.press('back');
    expect(p.take()).toMatchObject({ item: true, back: true });
    expect(p.take()).toMatchObject({ item: false, back: false });
  });
});

describe('item keys', () => {
  afterEach(() => vi.unstubAllGlobals());
  const press = (...codes: string[]) => {
    const page = new EventTarget();
    vi.stubGlobal('window', page);
    vi.stubGlobal('HTMLElement', class {});
    vi.stubGlobal('HTMLInputElement', class {});
    const keyboard = new KeyboardInput({}, () => true, () => {});
    for (const code of codes) page.dispatchEvent(Object.assign(new Event('keydown'), { code }));
    return keyboard;
  };

  it('fires ahead with E and behind with X, once a press', () => {
    expect(press('KeyE').read()).toMatchObject({ item: true, back: false, swap: false });
    const keyboard = press('KeyX');
    expect(keyboard.read()).toMatchObject({ item: true, back: true, swap: false });
    expect(keyboard.read()).toMatchObject({ item: false, back: false });
  });

  it('swaps with Z without firing', () => {
    expect(press('KeyZ').read()).toMatchObject({ item: false, swap: true });
  });
});

describe('asking for the motion sensor', () => {
  afterEach(() => vi.unstubAllGlobals());
  const phone = (embedded: boolean, answer: 'granted' | 'denied', reading: object | null) => {
    const self = {};
    vi.stubGlobal('screen', { orientation: { angle: 90 } });
    vi.stubGlobal('DeviceOrientationEvent', { requestPermission: async () => answer });
    vi.stubGlobal('window', {
      isSecureContext: true, self, top: embedded ? {} : self, removeEventListener: vi.fn(),
      addEventListener: (_: string, on: (e: object) => void) => reading && setTimeout(() => on(reading), 20),
    });
    return new TiltInput().enable();
  };

  it('blames the page it is shown on, not the player, when that page keeps the sensor to itself', async () => {
    expect(await phone(true, 'denied', null)).toContain('not available on this page');
    expect(await phone(false, 'denied', null)).toContain('browser settings');
  });

  it('turns itself off when the sensor stays silent, and on when it speaks', async () => {
    expect(await phone(true, 'granted', null)).toContain('not available on this page');
    expect(await phone(false, 'granted', { beta: null, gamma: null })).toContain('no motion sensor');
    expect(await phone(false, 'granted', { beta: 0, gamma: -60 })).toBeNull();
  });
});
