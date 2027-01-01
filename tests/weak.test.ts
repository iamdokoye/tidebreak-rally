import { describe, expect, it } from 'vitest';
import { collideVehicles, STANDARD, Vehicle, type Stats } from '../src/physics/vehicle';
import type { Track } from '../src/track/track';
import { DT, flat, input, run } from './driver';

/** Flat ground that still counts the metres, as a real road does. */
const road = { ...flat, locate: (x: number, _y: number, z: number) => ({ s: Math.hypot(x, z), onRoad: true, beyond: -5, shortcut: -1 }) } as unknown as Track;
const make = (stats: Partial<Stats> = {}) => new Vehicle(road, { ...STANDARD, ...stats });
const atSpeed = (stats?: Partial<Stats>) => {
  const car = make(stats);
  car.velocity.set(0, 0, -44);
  run(car, 0.5, input({ throttle: 1 }));
  return car;
};

describe('a low stat', () => {
  it('drift: the slide wobbles, loses speed and fills less of the tank', () => {
    const slide = (stats?: Partial<Stats>) => {
      const car = atSpeed(stats);
      const angles: number[] = [];
      run(car, 1, input({ throttle: 1, steer: 0.6, drift: true }));
      run(car, 2, input({ throttle: 1, steer: 0.6, drift: true }), () => angles.push(Math.abs(car.slipAngle)));
      return { wobble: Math.max(...angles) - Math.min(...angles), speed: car.speed, tank: car.boost.stored };
    };
    const [good, bad] = [slide(), slide({ slide: 0.87 })];
    expect(bad.wobble).toBeGreaterThan(good.wobble * 3);
    expect(bad.speed).toBeLessThan(good.speed * 0.9);
    expect(bad.tank).toBeLessThan(good.tank * 0.8);
    // The same slide comes out the same every time, or online players would see different ones.
    expect(slide({ slide: 0.87 })).toEqual(bad);
  });

  it('grip: turns less, then goes on turning after the wheel is let go', () => {
    const bend = (stats?: Partial<Stats>) => {
      const car = atSpeed(stats);
      const from = car.velocity.clone();
      run(car, 0.8, input({ throttle: 0.5, steer: 1 }));
      const turned = from.angleTo(car.velocity);
      const nose = car.current.rotation.clone();
      run(car, 1, input({ throttle: 0.5 }));
      return { turned, on: nose.angleTo(car.current.rotation) };
    };
    const [good, bad] = [bend(), bend({ handling: 0.84, grip: 0.7 })];
    expect(bad.turned).toBeLessThan(good.turned * 0.8);
    expect(bad.on).toBeGreaterThan(good.on * 1.15);
  });

  it('weight: thrown further in a crash and slowed by it, while the heavy car carries on', () => {
    const crash = (weight: number) => {
      const [a, b] = [make({ weight }), make()];
      b.current.position.copy(a.current.position).x += 2.2;
      a.velocity.set(0, 0, -40);
      b.velocity.set(-8, 0, -40);
      collideVehicles(a, b);
      return { thrown: Math.abs(a.velocity.x), speed: -a.velocity.z, other: -b.velocity.z };
    };
    const [even, light] = [crash(1), crash(0.68)];
    expect(even.speed).toBeCloseTo(40);
    expect(light.thrown).toBeGreaterThan(even.thrown * 1.2);
    expect(light.speed).toBeLessThan(35);
    expect(light.other).toBeCloseTo(40);
  });

  it('acceleration: takes at least twice as long to get near top speed', () => {
    const time = (accel: number) => {
      const car = make({ accel });
      let t = 0;
      for (; t < 60 && car.speed < 45 * 0.95; t += DT) car.step(input({ throttle: 1 }), DT);
      return t;
    };
    expect(time(0.7)).toBeGreaterThan(time(1) * 2);
    expect(time(0.7)).toBeLessThan(15);
  });
});
