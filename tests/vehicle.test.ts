import { Euler, Quaternion, Vector3 } from 'three';
import { beforeEach, describe, expect, it } from 'vitest';
import { config, spec } from '../src/config';
import { STANDARD, Vehicle } from '../src/physics/vehicle';
import { BUGGIES } from '../src/race/roster';
import type { GroundHit, Track } from '../src/track/track';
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
    run(car, 1.4, go({ brake: 1 })); // the brake wins over auto-accelerate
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
    expect(turnIn(43)).toBeLessThan(turnIn(9) * 0.6);
  });
});

describe('grip', () => {
  it.each([20, 45])('goes where it points at %i m/s, and stops turning when the wheel is let go', (speed) => {
    while (car.forwardSpeed < speed * 0.98) car.step(go(), DT);
    const heading = () => degrees(Math.atan2(car.velocity.x, -car.velocity.z));
    let slip = 0;
    let answered = 0;
    let t = 0;
    run(car, 1, go({ steer: 1 }), () => {
      t += DT;
      slip = Math.max(slip, degrees(Math.abs(car.slipAngle)));
      if (!answered && heading() > 5) answered = t;
    });
    expect(slip).toBeLessThan(4);
    expect(answered).toBeLessThan(0.34);
    const before = heading();
    run(car, 0.8, go());
    expect(heading() - before).toBeLessThan(20);
  });

  it('too fast on slippery ground runs wide, and does not spin round on the spot', () => {
    const ice = { ...flat, ground: (x: number, y: number, z: number, out: GroundHit) => Object.assign(flat.ground(x, y, z, out), { surface: 'ice' }) } as Track;
    for (const { id, stats } of BUGGIES) {
      const bend = (track: Track) => {
        const c = new Vehicle(track, stats);
        c.velocity.set(0, 0, -42);
        run(c, 1.5, go({ steer: 1 }));
        return { slip: degrees(Math.abs(c.slipAngle)), radius: c.speed / Math.abs(c.angular.y) };
      };
      const [dry, icy] = [bend(flat), bend(ice)];
      expect(icy.slip, id).toBeLessThan(22);
      expect(icy.radius, id).toBeGreaterThan(dry.radius * 0.95);
    }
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

  it.each([-1, 1])('steering into the slide tightens it, centred it holds, steering out widens it (%i)', (d) => {
    const slide = (steer: number) => {
      car.reset(flat.gridPose(0));
      run(car, 3, go());
      run(car, 0.6, go({ steer: d, drift: true }));
      run(car, 2, go({ steer: d * steer, drift: true }));
      expect(car.drifting).toBe(true);
      expect(upright()).toBeGreaterThan(0.95);
      const from = car.velocity.clone();
      let road = 0;
      run(car, 0.5, go({ steer: d * steer, drift: true }), () => (road += car.speed * DT));
      return { angle: degrees(-car.slipAngle * d), radius: road / from.angleTo(car.velocity) };
    };
    const [into, centred, out] = [1, 0, -0.3].map(slide);
    console.log('drift angle and radius, in, centred, out:', [into, centred, out].map((x) => `${x.angle.toFixed(0)} deg ${x.radius.toFixed(0)} m`).join(', '));
    expect(into.angle).toBeGreaterThan(30);
    expect(into.angle).toBeLessThan(48);
    expect(centred.angle).toBeGreaterThan(18);
    expect(centred.angle).toBeLessThan(into.angle * 0.85);
    expect(out.angle).toBeGreaterThan(4);
    expect(out.angle).toBeLessThan(centred.angle * 0.75);
    expect(centred.radius).toBeGreaterThan(into.radius * 1.5);
    expect(out.radius).toBeGreaterThan(centred.radius * 1.5);
  });

  it('flows from one side to the other as a single slide', () => {
    run(car, 3, go());
    run(car, 1.2, go({ steer: 1, drift: true }));
    let filled = car.boost.stored;
    for (const d of [-1, 1, -1]) {
      let crossed = 0;
      let t = 0;
      run(car, 1.2, go({ steer: d, drift: true }), () => {
        t += DT;
        expect(car.drifting).toBe(true);
        expect(car.driftAmount).toBeGreaterThan(0.95); // the tyres never bite on the way through
        if (!crossed && -car.slipAngle * d > 0) crossed = t;
      });
      expect(crossed).toBeGreaterThan(0.2); // it swings over, it does not snap
      expect(crossed).toBeLessThan(0.7);
      expect(degrees(-car.slipAngle * d)).toBeGreaterThan(22);
      expect(car.speed).toBeGreaterThan(config.engine.maxSpeed * 0.85);
      expect(car.boost.stored).toBeGreaterThan(filled);
      filled = car.boost.stored;
    }
  });

  it.each([-1, 1])('holds with the wheel centred, and ends once steered straight (%i)', (d) => {
    run(car, 3, go());
    run(car, 1.2, go({ steer: d, drift: true }));
    run(car, 2, go({ drift: true }));
    expect(car.drifting).toBe(true);
    for (let t = 0; t < 1 && -car.slipAngle * d > 0.05; t += DT) car.step(go({ steer: -d, drift: true }), DT);
    run(car, 0.5, go({ drift: true }));
    expect(car.drifting).toBe(false);
    expect(degrees(Math.abs(car.slipAngle))).toBeLessThan(4);
  });

  it.each([-1, 1])('let go, the car runs out the way it was pointing (%i)', (d) => {
    run(car, 3, go());
    run(car, 1.2, go({ steer: d, drift: true }));
    const nose = () => Math.atan2(car.forward.x, -car.forward.z);
    const before = nose();
    run(car, 0.5, go());
    const turned = degrees(nose() - before) * d;
    expect(Math.abs(((turned + 540) % 360) - 180)).toBeLessThan(16);
    expect(degrees(Math.abs(car.slipAngle))).toBeLessThan(4);
  });

  it('has weight: speed widens the line, pedals move the tail, heavy cars swing later', () => {
    const slide = (over = {}, speed = 43) => {
      car.reset(flat.gridPose(0));
      while (car.forwardSpeed < speed) car.step(go(), DT);
      run(car, 1.2, go({ steer: 1, drift: true }));
      const before = Math.atan2(car.velocity.x, -car.velocity.z);
      const v = car.speed;
      run(car, 0.6, go({ steer: 1, drift: true, ...over }));
      const turned = Math.atan2(car.velocity.x, -car.velocity.z) - before;
      return { angle: -car.slipAngle, radius: (v * 0.6) / ((turned + 7) % 6.2832 - 0.7168) };
    };
    const power = slide();
    expect(slide({}, 20).radius).toBeLessThan(power.radius * 0.8);
    const lift = slide({ throttle: 0 });
    const brake = slide({ throttle: 0, brake: 0.5 });
    console.log('tail on power, lift, brake:', [power, lift, brake].map((x) => degrees(x.angle).toFixed(1)).join(', '));
    expect(lift.angle).toBeGreaterThan(power.angle + 0.015);
    expect(brake.angle).toBeGreaterThan(lift.angle + 0.03);

    const swungAfter = (weight: number) => {
      car = new Vehicle(flat, { ...STANDARD, weight });
      run(car, 3, go());
      run(car, 0.3, go({ steer: 1, drift: true }));
      return -car.slipAngle;
    };
    expect(swungAfter(1.8)).toBeLessThan(swungAfter(0.7) * 0.75);
  });

  it('never whips round: the body turns little faster than the road it is following', () => {
    run(car, 4, go());
    let most = 0;
    run(car, 3, go({ steer: 1, drift: true }), () => (most = Math.max(most, Math.abs(car.angular.y))));
    expect(most).toBeLessThan(Math.abs(car.angular.y) * 1.15);
    // Tapping the key in the slide.
    const angles: number[] = [];
    let i = 0;
    run(car, 3, () => go({ steer: Math.floor(i++ / 15) % 2, drift: true }), () => i > 60 && angles.push(degrees(-car.slipAngle)));
    expect(Math.max(...angles) - Math.min(...angles)).toBeLessThan(5);
  });

  it('carries the swing through: a flick goes from one slide into the other, and letting go is not instant', () => {
    run(car, 3, go());
    run(car, 1.2, go({ steer: 1, drift: true }));
    run(car, 1.8, go({ steer: -1, drift: true }));
    expect(car.drifting).toBe(true);
    expect(car.slipAngle).toBeGreaterThan(0.15);
    expect(upright()).toBeGreaterThan(0.95);
    run(car, 0.1, go());
    expect(Math.abs(car.slipAngle)).toBeGreaterThan(0.1);
    run(car, 0.8, go());
    expect(degrees(Math.abs(car.slipAngle))).toBeLessThan(4);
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
