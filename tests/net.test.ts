import { describe, expect, it } from 'vitest';
import { seeded } from '../src/core/math';
import { GuestGame, HostGame } from '../src/net/games';
import { cleanPlayer, unpackInput, type Link, type Message, type Player } from '../src/net/protocol';
import { AiDriver } from '../src/race/ai';
import { CoralRun } from '../src/track/coralRun';
import { DT } from './driver';

const track = new CoralRun();
const A: Player = { id: 'aaa', name: 'Ann', buggy: 0, driver: 0 };
const B: Player = { id: 'bbb', name: 'Bo', buggy: 2, driver: 1 };

/** A pretend internet, run on simulated time: delay, jitter and out-of-order arrival. */
class Wire {
  now = 0;
  private mail: { at: number; to: 'host' | 'guest'; m: Message }[] = [];
  private random = seeded(9);
  bytes = 0;
  cut = false;
  constructor(private delay: number, private jitter: number) {}
  link(to: 'host' | 'guest'): Link {
    return {
      send: (m) => {
        if (this.cut) return;
        const text = JSON.stringify(m);
        if (to === 'guest') this.bytes += text.length;
        this.mail.push({ at: this.now + this.delay + this.random() * this.jitter, to, m: JSON.parse(text) });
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

function room(delay: number, jitter: number) {
  const wire = new Wire(delay, jitter);
  const host = new HostGame(track, [A, B]);
  let guest: GuestGame | null = null;
  let guestAi: AiDriver;
  const hostAi = new AiDriver(track, host.race.racers[host.me], seeded(1));
  host.connect(B.id, wire.link('guest'));
  const step = () => {
    wire.tick((to, m) => {
      if (to === 'host') host.receive(m);
      else if (m.t === 'start') {
        guest = new GuestGame(track, m, wire.link('host'));
        guestAi = new AiDriver(track, guest.race.racers[guest.me], seeded(2));
      } else guest?.receive(m);
    });
    host.step(DT, hostAi.read(host.race.items.things, host.race.items.capsules, DT));
    if (guest) guest.step(DT, guestAi.read(guest.race.items.things, guest.race.items.capsules, DT));
  };
  return { wire, host, step, guest: () => guest! };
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

  it('hands a dropped player to the computer, and gives the seat back when they return', () => {
    const r = room(0.05, 0.02);
    for (let i = 0; i < 60 * 14; i++) r.step();
    const car = r.host.race.racers.find((x) => x.player === B.id)!;
    r.wire.cut = true;
    r.host.disconnect();
    const before = car.progress;
    for (let i = 0; i < 60 * 8; i++) r.step();
    expect(car.progress - before).toBeGreaterThan(120);
    r.wire.cut = false;
    r.host.connect(B.id, r.wire.link('guest'));
    for (let i = 0; i < 60 * 3; i++) r.step();
    const g = r.guest();
    expect(g.race.phase).toBe('racing');
    const mine = g.race.racers[g.me];
    expect(mine.player).toBe(B.id);
    // The guest runs a round trip ahead of the host, so allow for the distance covered in that time.
    expect(mine.vehicle.current.position.distanceTo(car.vehicle.current.position)).toBeLessThan(12);
    expect(g.race.lapOf(mine)).toBe(r.host.race.lapOf(car));
  }, 60000);

  it('rejects nonsense from the other side', () => {
    expect(unpackInput(['x', null])).toMatchObject({ throttle: 0, steer: 0 });
    expect(unpackInput([9999, -5, 1e9, 0])).toMatchObject({ throttle: 1, brake: 0, steer: 1 });
    expect(cleanPlayer({ name: '<img src=x onerror=alert(1)>', buggy: 77, driver: -1, id: 5 })).toEqual({ id: 'guest', name: 'img srcx one', buggy: 0, driver: 0 });
    const r = room(0.01, 0);
    for (let i = 0; i < 10; i++) r.step();
    r.host.receive({ t: 'input', first: 1, list: [[NaN, 1, 2, 3]] } as Message);
    r.host.receive({ t: 'input', first: 'a', list: 'b' } as unknown as Message);
    for (let i = 0; i < 300; i++) r.step();
    expect(r.host.race.racers.every((x) => Number.isFinite(x.vehicle.current.position.x))).toBe(true);
  });
});
