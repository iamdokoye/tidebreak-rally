import { describe, expect, it, vi } from 'vitest';
import { collideVehicles, Vehicle } from '../src/physics/vehicle';
import { fillGrid } from '../src/race/race';
import { BUGGIES, CLASSES } from '../src/race/roster';
import { buggyParts } from '../src/render/buggyModels';
import { DT, flat, input, run } from './driver';
// @ts-expect-error plain JavaScript, deployed on its own
import relay from '../relay/worker.js';

const make = (id: string) => new Vehicle(flat, { ...BUGGIES.find((b) => b.id === id)!.stats });

describe('the eight cars', () => {
  it('come two to a class, each with its own model in a near and a lighter far version', () => {
    expect(BUGGIES).toHaveLength(8);
    for (const kind of Object.keys(CLASSES)) expect(BUGGIES.filter((b) => b.kind === kind)).toHaveLength(2);
    const sizes = BUGGIES.map((b) => {
      const near = buggyParts(b.id, '#fff').body.attributes.position.count;
      expect(buggyParts(b.id, '#fff', false).body.attributes.position.count).toBeLessThan(near * 0.6);
      return near;
    });
    expect(new Set(sizes).size).toBe(8);
  });

  it('are all on the grid when racing the computer', () => {
    for (let buggy = 0; buggy < 8; buggy++) {
      const grid = fillGrid([{ name: 'Me', buggy, driver: 0, player: 'me' }], 5);
      expect(new Set(grid.map((g) => g.buggy)).size).toBe(8);
    }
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
