import { describe, expect, it, vi } from 'vitest';
import { collideVehicles, Vehicle } from '../src/physics/vehicle';
import { fillGrid } from '../src/race/race';
import { BUGGIES, CLASSES } from '../src/race/roster';
import { carParts } from '../src/render/cars';
import { DT, flat, input, run } from './driver';
// @ts-expect-error plain JavaScript, deployed on its own
import relay from '../relay/worker.js';

const make = (id: string) => new Vehicle(flat, { ...BUGGIES.find((b) => b.id === id)!.stats });

describe('the eight cars', () => {
  it('come two to a class, each with its own model in a near and a lighter far version', () => {
    expect(BUGGIES).toHaveLength(8);
    for (const kind of Object.keys(CLASSES)) expect(BUGGIES.filter((b) => b.kind === kind)).toHaveLength(2);
    const sizes = BUGGIES.map((b) => {
      const [near, far] = carParts(b.id).map((p) => p.body);
      expect(near.index!.count).toBeLessThan(200000);
      expect(far.index!.count).toBeLessThan(near.index!.count * 0.4);
      for (const { array } of [near.attributes.position, near.attributes.normal, far.attributes.position]) expect(array.every(Number.isFinite)).toBe(true);
      return near.index!.count;
    });
    expect(new Set(sizes).size).toBe(8);
  });

  it('are all on the grid when racing the computer', () => {
    for (let buggy = 0; buggy < 8; buggy++) {
      const grid = fillGrid([{ name: 'Me', buggy, driver: 0, player: 'me' }], 5);
      expect(new Set(grid.map((g) => g.buggy)).size).toBe(8);
    }
  });

  it('all add up to the same, and none beats another at everything', () => {
    for (const a of BUGGIES) {
      const own = Object.values(a.bars);
      expect(own.reduce((sum, n) => sum + n)).toBe(33);
      for (const b of BUGGIES) if (a !== b) expect(own.some((n, i) => n > Object.values(b.bars)[i])).toBe(true);
    }
  });

  it('each class gives something up for what it is good at', () => {
    const of = (kind: string) => BUGGIES.filter((b) => b.kind === kind);
    const [plain] = of('balanced');
    for (const { stats, bars } of of('drift')) {
      expect(bars.drift).toBe(10);
      expect(stats.charge).toBeGreaterThan(1.2);
      expect(bars.grip).toBeLessThan(plain.bars.grip);
      expect(bars.weight).toBeLessThan(plain.bars.weight);
    }
    for (const { bars } of of('heavy')) {
      expect(bars.speed).toBeGreaterThan(plain.bars.speed);
      expect(bars.weight).toBeGreaterThan(plain.bars.weight);
      for (const key of ['accel', 'grip', 'drift'] as const) expect(bars[key]).toBeLessThan(plain.bars[key]);
    }
    for (const { bars } of of('boost')) {
      expect(bars.speed).toBeLessThan(plain.bars.speed);
      expect(bars.boost).toBeGreaterThan(plain.bars.boost + 2);
    }
    // Held in the same turn, a drift car slips and a heavy one runs wide.
    const turn = (id: string) => {
      const car = make(id);
      run(car, 12, input({ throttle: 1 }));
      run(car, 1, input({ throttle: 1, steer: 1 }));
      return { slip: Math.abs(car.slipAngle), radius: car.speed / Math.abs(car.angular.y) };
    };
    expect(turn('skate').slip).toBeGreaterThan(turn('skipper').slip * 1.3);
    expect(turn('boulder').radius).toBeGreaterThan(turn('skipper').radius * 1.3);
  });

  it('heavy cars win on the straight, and boost cars pass them once lit', () => {
    const top = (id: string, boost: boolean) => {
      const car = make(id);
      run(car, 14, input({ throttle: 1 }));
      car.boost.stored = boost ? 3 : 0;
      run(car, 3, input({ throttle: 1, boost }));
      return car.speed;
    };
    expect(top('boulder', false)).toBeGreaterThan(top('mantis', false) * 1.15);
    expect(top('mantis', true)).toBeGreaterThan(top('boulder', true) * 1.1);
  });

  it('feel different to drive: speed, pull, bends and slides', () => {
    const spread = (measure: (car: Vehicle) => number) => {
      const all = BUGGIES.map((b) => measure(make(b.id)));
      return Math.max(...all) / Math.min(...all);
    };
    // Long enough for the slowest to get going.
    const cruise = (car: Vehicle) => run(car, 30, input({ throttle: 1 }));
    expect(spread((car) => (cruise(car), car.speed))).toBeGreaterThan(1.13);
    expect(spread((car) => (run(car, 1, input({ throttle: 1 })), car.speed))).toBeGreaterThan(1.7);
    // Metres of road needed to come round, on the wheel alone and in a drift.
    const circle = (drift: boolean) => (car: Vehicle) => {
      cruise(car);
      run(car, 1, input({ throttle: 1, steer: 1, drift }));
      const from = car.velocity.clone();
      let road = 0;
      run(car, 0.5, input({ throttle: 1, steer: 1, drift }), () => (road += car.speed * DT));
      return road / from.angleTo(car.velocity);
    };
    expect(spread(circle(false))).toBeGreaterThan(1.3);
    expect(spread(circle(true))).toBeGreaterThan(1.3);
  });

  it('have a boost flame at every exhaust hole, on the back of the car and in pairs', () => {
    for (const { id } of BUGGIES) {
      const [near, far] = carParts(id);
      expect(near.exhausts.length).toBeGreaterThan(1);
      expect(far.exhausts).toEqual(near.exhausts);
      expect(near.exhausts.reduce((sum, e) => sum + e.at.x, 0)).toBeCloseTo(0);
      // The glowing throat sits right in the hole.
      const glow = near.glow.attributes.position;
      for (const { at, way, r } of near.exhausts) {
        expect(way.z).toBeGreaterThan(0.9);
        let nearest = Infinity;
        for (let i = 0; i < glow.count; i++) nearest = Math.min(nearest, Math.hypot(glow.getX(i) - at.x, glow.getY(i) - at.y, glow.getZ(i) - at.z));
        expect(nearest).toBeLessThan(r);
      }
    }
    // The tow truck's tall stacks and all four of the roadster's pipes count too.
    expect(['ram', 'skate'].map((id) => carParts(id)[0].exhausts.length)).toEqual([4, 4]);
  });

  it('drift cars fill the tank faster', () => {
    const filled = (id: string) => {
      const car = make(id);
      run(car, 3, input({ throttle: 1 }));
      run(car, 1.2, input({ throttle: 1, steer: 1, drift: true }));
      return car.boost.stored;
    };
    const plain = filled('skipper');
    expect(filled('skate')).toBeGreaterThan(plain * 1.05);
    expect(filled('hairpin')).toBeGreaterThan(plain * 1.05);
  });

  it('heavy cars shove harder and earn boost from a hit, but not from grinding', () => {
    const hit = (id: string) => {
      const [a, b] = [make(id), make('skipper')];
      b.current.position.copy(a.current.position).x += 1.4;
      a.velocity.set(10, 0, 0);
      collideVehicles(a, b);
      return { a, b, shove: b.velocity.x };
    };
    const ram = hit('ram');
    expect(ram.shove).toBeGreaterThan(hit('skipper').shove * 1.15);
    const earned = ram.a.boost.stored;
    expect(earned).toBeGreaterThan(0.2);
    expect(hit('skipper').a.boost.stored).toBe(0);
    ram.a.earnFromHit();
    expect(ram.a.boost.stored).toBe(earned);
    for (let t = 0; t < 1.6; t += DT) ram.a.step(input(), DT);
    ram.a.earnFromHit();
    expect(ram.a.boost.stored).toBeGreaterThan(earned);
  });
});

describe('the relay worker', () => {
  const env = (allowed = true) => ({ ORIGINS: 'https://game.example, http://localhost:5173', TURN_KEY_ID: 'id', TURN_KEY_API_TOKEN: 'secret', LIMIT: { limit: async () => ({ success: allowed }) } });
  const ask = (origin: string, allowed = true) => relay.fetch(new Request('https://relay.example/', { headers: { Origin: origin } }), env(allowed)) as Promise<Response>;

  it('gives passes to the game only, and never the key', async () => {
    const servers = [{ urls: ['turn:x'], username: 'u', credential: 'c' }];
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({ iceServers: servers }, { status: 201 })));
    const reply = await ask('https://game.example');
    const text = await reply.text();
    expect(JSON.parse(text)).toEqual({ iceServers: servers });
    expect(text).not.toContain('secret');
    expect(reply.headers.get('Access-Control-Allow-Origin')).toBe('https://game.example');
    expect((await ask('https://other.example')).status).toBe(403);
    expect((await ask('https://game.example', false)).status).toBe(429);
    expect(fetch).toHaveBeenCalledTimes(1);
    vi.unstubAllGlobals();
  });
});
