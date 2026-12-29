import { Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { seeded } from '../src/core/math';
import { GuestGame, HostGame } from '../src/net/games';
import { applyMeta, cleanPlayer, decode, encodeInputs, encodeSnap, packInput, packMeta, unpackInput, type Link, type Message, type Player } from '../src/net/protocol';
import { AiDriver } from '../src/race/ai';
import { computersFor } from '../src/race/race';
import { cleanRules, defaultRules } from '../src/race/rules';
import { trackFor } from '../src/track/maps';
import { DT } from './driver';

const track = trackFor('coral');
const A: Player = { id: 'aaa', name: 'Ann', buggy: 0, driver: 0 };
const B: Player = { id: 'bbb', name: 'Bo', buggy: 2, driver: 1 };

/** A pretend internet, run on simulated time: delay, jitter, loss and out-of-order arrival, in the real byte format. */
class Wire {
  now = 0;
  private mail: { at: number; to: 'host' | 'guest'; m: Message }[] = [];
  private random: () => number;
  private last = { host: 0, guest: 0 };
  bytes = 0;
  largest = 0;
  cut = false;
  racer = 0;
  constructor(private delay: number, private jitter: number, private loss = 0, seed = 9) {
    this.random = seeded(seed);
  }
  link(to: 'host' | 'guest'): Link {
    return {
      send: (m, live) => {
        if (this.cut) return;
        let at = this.now + this.delay + this.random() * this.jitter;
        if (live) {
          const data = m.t === 'snap' ? encodeSnap(m, this.racer) : encodeInputs(m as Extract<Message, { t: 'input' }>);
          if (to === 'guest') this.bytes += data.byteLength;
          this.largest = Math.max(this.largest, data.byteLength);
          if (this.random() < this.loss) return;
          this.mail.push({ at, to, m: decode(data)! });
        } else {
          at = this.last[to] = Math.max(at, this.last[to]); // in order
          this.mail.push({ at, to, m: JSON.parse(JSON.stringify(m)) });
        }
      },
      onMessage: () => {}, onClose: () => {}, close: () => {},
    };
  }
  tick(deliver: (to: 'host' | 'guest', m: Message) => void) {
    this.now += DT;
    const due = this.mail.filter((x) => x.at <= this.now).sort((a, b) => a.at - b.at);
    this.mail = this.mail.filter((x) => x.at > this.now);
    for (const x of due) deliver(x.to, x.m);
  }
}

function party(guests: Player[], wires: Wire[], rules = defaultRules()) {
  const host = new HostGame(track, [A, ...guests], {}, rules);
  const hostAi = new AiDriver(track, host.race.racers[host.me], seeded(1));
  const seats = guests.map((player, i) => ({ player, wire: wires[i], game: null as GuestGame | null, ai: null as AiDriver | null }));
  const connect = (i: number) => {
    wires[i].racer = host.race.racers.findIndex((r) => r.player === guests[i].id);
    host.connect(guests[i].id, wires[i].link('guest'));
  };
  guests.forEach((_, i) => connect(i));
  const step = () => {
    for (const [i, seat] of seats.entries()) {
      seat.wire.tick((to, m) => {
        if (to === 'host') host.receive(seat.player.id, m);
        else if (m.t === 'start') {
          seat.game = new GuestGame(track, m, seat.wire.link('host'));
          seat.ai = new AiDriver(track, seat.game.race.racers[seat.game.me], seeded(2 + i));
        } else seat.game?.receive(m);
      });
    }
    host.step(DT, hostAi.read(host.race.items.things, host.race.items.capsules, DT));
    for (const { game, ai } of seats) game?.step(DT, ai!.read(game.race.items.things, game.race.items.capsules, DT));
  };
  return { host, seats, step, connect };
}

function room(delay: number, jitter: number) {
  const wire = new Wire(delay, jitter);
  const p = party([B], [wire]);
  return { ...p, wire, guest: () => p.seats[0].game! };
}

describe('online play', () => {
  it('predicts well at 200 ms round trip, and both sides agree on the result', () => {
    const r = room(0.09, 0.03);
    const offsets: number[] = [];
    let jumps = 0;
    let goHost = 0;
    let goGuest = 0;
    let last: number[] = [];
    const guestEvents = new Set<string>();
    for (let i = 0; i < 60 * 330 && r.host.race.phase !== 'done'; i++) {
      r.step();
      const g = r.guest();
      for (const e of r.host.takeEvents()) if (e.type === 'go') goHost = r.wire.now;
      if (!g) continue;
      for (const e of g.takeEvents()) {
        guestEvents.add(e.type);
        if (e.type === 'go') goGuest = r.wire.now;
      }
      const { vehicle } = g.race.racers[g.me];
      offsets.push(vehicle.drawOffset.length());
      // What the player sees must never jump, except for a respawn.
      const p = vehicle.current.position.clone().add(vehicle.drawOffset);
      if (last.length && last[3] === vehicle.resets && Math.hypot(p.x - last[0], p.z - last[2]) > 1.6) jumps++;
      last = [p.x, p.y, p.z, vehicle.resets];
    }
    for (let i = 0; i < 40; i++) r.step();
    const g = r.guest();
    offsets.sort((a, b) => a - b);
    const seconds = r.wire.now;
    console.log(`online: median correction ${offsets[offsets.length >> 1].toFixed(3)} m, 95th ${offsets[Math.floor(offsets.length * 0.95)].toFixed(2)} m, visible jumps ${jumps}, corrections/s ${(g.corrections / seconds).toFixed(1)}, ${(r.wire.bytes / seconds / 1024).toFixed(0)} KB/s`);
    expect(r.host.race.phase).toBe('done');
    expect(g.race.phase).toBe('done');
    expect(g.race.results().map((x) => x.name)).toEqual(r.host.race.results().map((x) => x.name));
    expect(offsets[offsets.length >> 1]).toBeLessThan(0.1);
    expect(jumps).toBeLessThan(6);
    expect(Math.abs(goHost - goGuest)).toBeLessThan(0.25);
    expect([...guestEvents]).toEqual(expect.arrayContaining(['count', 'go', 'lap', 'finish', 'pickup', 'use']));
  }, 90000);

  it('runs a full room of eight, with everyone seen where they are now', () => {
    const guests = Array.from({ length: 7 }, (_, i): Player => ({ id: `guest${i}`, name: `G${i}`, buggy: i % 4, driver: i % 4 }));
    const wires = guests.map((_, i) => new Wire(0.02 + i * 0.008, 0.015, 0.02, i + 1)); // 40 to 170 ms round trip, 2% lost
    const p = party(guests, wires, { mode: 'duel', level: 'medium', map: 'coral' });
    expect(p.host.race.racers.length).toBe(8);
    const history: { clock: number; at: Vector3[] }[] = [];
    const queue: { clock: number; n: number; at: Vector3; speed: number }[] = [];
    const off: number[] = [];
    const late: number[] = [];
    let jumps = 0;
    const last = new Map<string, Vector3>();
    for (let i = 0; i < 60 * 60; i++) {
      p.step();
      history.push({ clock: p.host.race.clock, at: p.host.race.racers.map((r) => r.vehicle.current.position.clone()) });
      if (history.length > 120) history.shift();
      if (p.host.race.phase !== 'racing') continue;
      p.seats.forEach(({ game }, g) => {
        if (!game) return;
        game.race.racers.forEach((r, n) => {
          if (n === game.me) return;
          const at = r.vehicle.current.position.clone().add(r.vehicle.drawOffset);
          queue.push({ clock: game.race.clock, n, at, speed: r.vehicle.velocity.length() });
          const key = `${g}.${n}.${r.vehicle.resets}`;
          const was = last.get(key);
          if (was && was.distanceTo(at) > 1.8) jumps++;
          last.set(key, at);
        });
      });
      while (queue.length && queue[0].clock <= p.host.race.clock) {
        const q = queue.shift()!;
        const truth = history.filter((h) => h.clock <= q.clock + DT / 2).pop();
        if (!truth) continue;
        const d = truth.at[q.n].distanceTo(q.at);
        off.push(d);
        if (q.speed > 10) late.push(d / q.speed);
      }
    }
    const at = (list: number[], k: number) => list.sort((a, b) => a - b)[Math.floor(list.length * k)];
    const seconds = wires[0].now;
    const up = wires.reduce((n, w) => n + w.bytes, 0) / seconds / 1024;
    console.log(`eight players: others drawn ${at(off, 0.5).toFixed(2)} m from the truth (95th ${at(off, 0.95).toFixed(2)} m), worth ${(at(late, 0.5) * 1000).toFixed(0)} ms; jumps ${jumps} of ${off.length}; host sends ${up.toFixed(0)} KB/s, largest ${wires[0].largest} bytes`);
    expect(at(off, 0.5)).toBeLessThan(0.6);
    expect(at(off, 0.95)).toBeLessThan(2.5);
    expect(at(late, 0.5)).toBeLessThan(0.02);
    expect(jumps / off.length).toBeLessThan(0.002);
    expect(up).toBeLessThan(200);
    for (const { game } of p.seats) expect(game!.race.phase).toBe('racing');
  }, 90000);

  it('hands a dropped player to the computer, and gives the seat back when they return', () => {
    const r = room(0.05, 0.02);
    for (let i = 0; i < 60 * 14; i++) r.step();
    const car = r.host.race.racers.find((x) => x.player === B.id)!;
    r.wire.cut = true;
    r.host.disconnect(B.id);
    const before = car.progress;
    for (let i = 0; i < 60 * 8; i++) r.step();
    expect(car.progress - before).toBeGreaterThan(120);
    r.wire.cut = false;
    r.connect(0);
    for (let i = 0; i < 60 * 3; i++) r.step();
    const g = r.guest();
    expect(g.race.phase).toBe('racing');
    const mine = g.race.racers[g.me];
    expect(mine.player).toBe(B.id);
    // If the car is being put back on the track right now, wait until both sides have seen it.
    for (let i = 0; i < 30 && mine.vehicle.resets !== car.vehicle.resets; i++) r.step();
    expect(mine.vehicle.resets).toBe(car.vehicle.resets);
    // The guest runs a round trip ahead of the host, so allow for the distance covered in that time.
    expect(mine.vehicle.current.position.distanceTo(car.vehicle.current.position)).toBeLessThan(12);
    expect(g.race.lapOf(mine)).toBe(r.host.race.lapOf(car));
  }, 60000);

  it('sends every button and carried item across intact', () => {
    const pressed = { throttle: 1, brake: 0, steer: -0.5, drift: true, boost: false, item: true, back: true, swap: true, hop: false };
    expect(unpackInput(packInput(pressed))).toEqual(pressed);
    const race = room(0.01, 0).host.race;
    const [a, b] = race.racers;
    for (const items of [[], ['disc'], ['mine', 'disc', 'emp']] as (typeof a.items)[]) {
      a.items = items;
      applyMeta(b, packMeta(a));
      expect(b.items).toEqual(items);
    }
  });

  it('rejects nonsense from the other side', () => {
    expect(unpackInput(['x', null])).toMatchObject({ throttle: 0, steer: 0 });
    expect(unpackInput([9999, -5, 1e9, 0])).toMatchObject({ throttle: 1, brake: 0, steer: 1 });
    expect(cleanPlayer({ name: '<img src=x onerror=alert(1)>', buggy: 77, driver: -1, id: 5 })).toEqual({ id: 'guest', name: 'img srcx one', buggy: 0, driver: 0 });
    expect(cleanRules({ mode: 'x', level: 7, map: 'constructor' })).toEqual(defaultRules());
    expect(decode(new ArrayBuffer(3))).toBeNull();
    expect(decode(new Uint8Array([1, 0, 0, 0, 0, 9, 1]).buffer)).toBeNull();
    expect([1, 2, 4, 8].map((n) => computersFor(n, defaultRules()))).toEqual([7, 6, 4, 0]);
    expect(cleanRules({ mode: 'duel', level: 'hard', map: 'city' })).toEqual({ mode: 'duel', level: 'hard', map: 'city' });
    const r = room(0.01, 0);
    for (let i = 0; i < 10; i++) r.step();
    r.host.receive(B.id, { t: 'input', first: 1, list: [[NaN, 1, 2, 3]] } as Message);
    r.host.receive(B.id, { t: 'input', first: 'a', list: 'b' } as unknown as Message);
    for (let i = 0; i < 300; i++) r.step();
    expect(r.host.race.racers.every((x) => Number.isFinite(x.vehicle.current.position.x))).toBe(true);
  });
});
