import { Euler, Quaternion, Vector3 } from 'three';
import { beforeEach, describe, expect, it } from 'vitest';
import { config, spec } from '../src/config';
import { Vehicle } from '../src/physics/vehicle';
import { DT, flat, input, run } from './driver';

let car: Vehicle;
const upright = () => new Vector3(0, 1, 0).applyQuaternion(car.current.rotation).y;
const go = (over = {}) => input({ throttle: 1, ...over });
const degrees = (a: number) => (a * 180) / Math.PI;

beforeEach(() => {
  car = new Vehicle(flat);
});

describe('driving', () => {
  it('sits still and level at rest', () => {
    const start = car.current.position.clone();
    run(car, 3, input());
    expect(car.groundedWheels).toBe(4);
    expect(car.current.position.distanceTo(start)).toBeLessThan(0.02);
    expect(upright()).toBeGreaterThan(0.9999);
  });

  it('accelerates to top speed, stops, and reverses', () => {
    run(car, 8, go());
    expect(car.forwardSpeed).toBeGreaterThan(config.engine.maxSpeed * 0.97);
    run(car, 1.2, go({ brake: 1 })); // the brake wins over auto-accelerate
    expect(car.forwardSpeed).toBeLessThan(1);
    run(car, 3, input({ brake: 1 }));
    expect(car.forwardSpeed).toBeCloseTo(-config.engine.reverseSpeed, 0);
  });

  it.each([-1, 1])('turns towards the key pressed (%i)', (steer) => {
    run(car, 2, go());
    run(car, 0.8, go({ steer }));
    expect(Math.sign(car.current.position.x)).toBe(steer);
  });

  it('turns in more gently at high speed', () => {
    const turnIn = (speed: number) => {
      car.reset(flat.gridPose(0));
      while (car.forwardSpeed < speed) car.step(go(), DT);
      run(car, 0.2, go({ steer: 1 }));
      return Math.abs(car.angular.y);
    };
    expect(turnIn(43)).toBeLessThan(turnIn(9) * 0.5);
  });
});

describe('drift', () => {
  it('needs only drift and steering, and stays on the ground', () => {
    run(car, 3, go());
    run(car, 0.3, go({ drift: true }));
    expect(car.drifting).toBe(false);
    let airborne = 0;
    run(car, 0.6, go({ steer: 1, drift: true }), () => (airborne += car.groundedWheels === 0 ? 1 : 0));
    expect(car.drifting).toBe(true);
    expect(airborne).toBe(0);
  });

  it.each([-1, 1])('takes its angle from the steering, and stays stable (%i)', (d) => {
    const angleWith = (steer: number) => {
      car.reset(flat.gridPose(0));
      run(car, 3, go());
      run(car, 0.6, go({ steer: d, drift: true }));
      run(car, 3, go({ steer: d * steer, drift: true }));
      expect(car.drifting).toBe(true);
      expect(upright()).toBeGreaterThan(0.95);
      return Math.abs(car.slipAngle);
    };
    const [full, half, centred] = [1, 0.5, 0].map(angleWith);
    console.log('drift angle at full, half, centred wheel:', [full, half, centred].map((a) => degrees(a).toFixed(0)).join(', '));
    expect(full).toBeGreaterThan(half + 0.05);
    expect(half).toBeGreaterThan(centred + 0.05);
  });

  it.each([-1, 1])('ends when steered back straight, even with drift still held (%i)', (d) => {
    run(car, 3, go());
    run(car, 1.2, go({ steer: d, drift: true }));
    expect(car.drifting).toBe(true);
    let ended = 0;
    let angle = 9;
    // Counter-steer until it lets go, then centre the wheel, as a driver would.
    run(car, 2, () => go({ steer: ended ? 0 : -d, drift: true }), () => {
      if (!car.drifting && !ended) {
        ended = car.current.position.length();
        angle = Math.abs(car.slipAngle);
      }
    });
    expect(ended).toBeGreaterThan(0);
    expect(degrees(angle)).toBeLessThan(8);
    expect(car.drifting).toBe(false);
    expect(degrees(Math.abs(car.slipAngle))).toBeLessThan(3);
    // Turning in again starts the next one.
    run(car, 0.5, go({ steer: -d, drift: true }));
    expect(car.drifting).toBe(true);
    expect(car.driftDirection).toBe(-d);
  });

  it('fills the meter but never boosts by itself', () => {
    run(car, 3, go());
    run(car, 3, go({ steer: 1, drift: true }));
    const { stored } = car.boost;
    expect(stored).toBeGreaterThan(1);
    let top = 0;
    run(car, 2, go(), () => {
      expect(car.boost.active).toBe(false);
      top = Math.max(top, car.forwardSpeed);
    });
    expect(car.boost.stored).toBe(stored);
    expect(top).toBeLessThan(config.engine.maxSpeed * 1.02);
  });

  it('drains the tank smoothly for as long as boost is held, and no longer', () => {
    run(car, 3, go());
    car.boost.stored = 3;
    run(car, 1, go({ boost: true }));
    expect(car.boost.stored).toBeCloseTo(3 - 3 / config.boost.tankTime, 1);
    run(car, 0.5, go());
    const left = car.boost.stored;
    run(car, 1, go());
    expect(car.boost.stored).toBe(left);
    run(car, 5, go({ boost: true }));
    expect(car.boost.stored).toBe(0);
    expect(car.boost.active).toBe(false);
  });

  it('eases the speed in and out of a boost, and of braking', () => {
    run(car, 4, go());
    car.boost.stored = 3;
    const speeds = [car.forwardSpeed];
    const note = () => speeds.push(car.forwardSpeed);
    run(car, 3, go({ boost: true }), note);
    const top = car.forwardSpeed;
    expect(top).toBeGreaterThan(config.engine.maxSpeed * 1.2);
    run(car, 3, go(), note);
    const pulls = speeds.slice(1).map((v, i) => (v - speeds[i]) / DT);
    console.log('boost: strongest push, strongest slowing (m/s2):', Math.max(...pulls).toFixed(1), Math.min(...pulls).toFixed(1));
    const jumps = pulls.slice(1).map((p, i) => Math.abs(p - pulls[i]));
    expect(Math.max(...jumps)).toBeLessThan(3.5);
    expect(car.forwardSpeed).toBeLessThan(config.engine.maxSpeed * 1.04);
    run(car, 0.05, go({ throttle: 0, brake: 1 }), note);
    expect(car.forwardSpeed).toBeGreaterThan(config.engine.maxSpeed * 0.95);
    run(car, 1.4, go({ throttle: 0, brake: 1 }));
    expect(car.forwardSpeed).toBeLessThan(2);
  });
});

describe('hop and air', () => {
  const flight = (up: number, over = {}) => {
    car.reset(flat.gridPose(0));
    car.boost.stored = 0;
    run(car, 1, go());
    car.velocity.y += up;
    run(car, 0.1, go());
    while (car.groundedWheels === 0) car.step(go(over), DT);
    car.step(go(), DT);
    return car.boost.stored;
  };

  it('hops on its own key and lands level', () => {
    run(car, 2, go());
    const y = car.current.position.y;
    let peak = 0;
    car.step(go({ hop: true }), DT);
    run(car, 1.4, go(), () => (peak = Math.max(peak, car.current.position.y - y)));
    console.log('hop height', peak.toFixed(2));
    expect(peak).toBeGreaterThan(1.7);
    expect(peak).toBeLessThan(2.8);
    expect(car.landings).toBe(1);
    expect(car.drifting).toBe(false);
    expect(upright()).toBeGreaterThan(0.99);
  });

  it('charges the meter with air time, more for longer jumps', () => {
    const [small, medium, large] = [5, 11, 17].map((v) => flight(v));
    console.log('charge for small, medium, large jump:', [small, medium, large].map((c) => c.toFixed(2)).join(', '));
    expect(small).toBeLessThan(0.1);
    expect(medium).toBeGreaterThan(small + 0.1);
    expect(large).toBeGreaterThan(medium + 0.1);
  });

  it('does not fill the tank by hopping on the flat, and a second press in the air does nothing', () => {
    car.reset(flat.gridPose(0));
    car.boost.stored = 0;
    run(car, 1, go());
    let i = 0;
    run(car, 6, () => go({ hop: i++ % 20 === 0 }));
    expect(car.hops).toBeGreaterThan(3);
    expect(car.landings).toBeGreaterThanOrEqual(car.hops - 1);
    expect(car.hops).toBeLessThan(8);
    expect(car.boost.stored).toBe(0);
  });

  it('levels out before landing from a crooked fall', () => {
    for (const [pitch, roll] of [[0.7, 0], [-0.7, 0.4], [0, 0.9]]) {
      car.reset(flat.gridPose(0));
      car.current.position.y = 6;
      car.velocity.set(20, 2, 0);
      car.current.rotation.multiply(new Quaternion().setFromEuler(new Euler(pitch, 0, roll)));
      const before = car.landings;
      while (car.landings === before) car.step(go(), DT);
      expect(upright()).toBeGreaterThan(0.97);
    }
  });

  it('resets after two seconds upside down', () => {
    const { resets } = car;
    car.current.rotation.multiply(new Quaternion().setFromEuler(new Euler(0, 0, Math.PI)));
    car.current.position.y = 1.7;
    run(car, 1.9, go());
    expect(car.resets).toBe(resets);
    run(car, 0.3, go());
    expect(car.resets).toBe(resets + 1);
  });
});

describe('state', () => {
  it('can be saved, restored and replayed to the same result', () => {
    run(car, 4, go({ steer: 1, drift: true }));
    const other = new Vehicle(flat);
    other.load(car.save());
    for (const v of [car, other]) run(v, 1, go({ steer: -0.5, drift: true, boost: true }));
    expect(other.current.position.distanceTo(car.current.position)).toBeLessThan(1e-6);
  });

  it('survives every slider at either end', () => {
    const live = config as unknown as Record<string, Record<string, number>>;
    for (const [group, entries] of Object.entries(spec)) {
      if (group === 'camera' || group === 'effects' || group === 'race') continue;
      for (const [key, entry] of Object.entries(entries)) {
        for (const value of [entry.min, entry.max]) {
          live[group][key] = value;
          car = new Vehicle(flat);
          let i = 0;
          run(car, 5, () => go({ steer: i++ % 200 > 120 ? 1 : 0, drift: i % 300 > 200, hop: i % 90 === 0, boost: i % 100 === 0 }));
          const p = car.current.position;
          expect([p.x, p.y, p.z].every(Number.isFinite) && Math.abs(p.y) < 60 && car.velocity.length() < 130, `${group}.${key}=${value}`).toBe(true);
        }
        live[group][key] = entry.value;
      }
    }
  }, 30000);
});
