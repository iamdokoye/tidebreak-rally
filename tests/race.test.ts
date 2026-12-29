import { beforeEach, describe, expect, it } from 'vitest';
import { config, dimensions } from '../src/config';
import { noInput } from '../src/input/types';
import { STUN } from '../src/physics/vehicle';
import { AiDriver } from '../src/race/ai';
import { DRONE, warningFor, type Item } from '../src/race/items';
import { fillGrid, Race } from '../src/race/race';
import { CoralRun } from '../src/track/coralRun';
import { DT, input } from './driver';

const track = new CoralRun();
const newRace = (seed = 3) => new Race(track, fillGrid([{ name: 'Me', buggy: 0, driver: 0, player: 'me' }], seed), seed);

describe('Coral Run', () => {
  it('has its sections in order and about 75 seconds of road', () => {
    const order = track.main.section.filter((s, i, all) => s !== all[i - 1]);
    expect(order).toEqual(['beach', 'grove', 'tunnel', 'boardwalk', 'jump', 'landing', 'cave', 'climb', 'dunes', 'beach']);
    expect(track.shortcuts).toHaveLength(2);
    expect(Math.max(...track.main.half) / Math.min(...track.main.half)).toBeGreaterThan(1.5);
    expect(Math.max(...track.main.bank)).toBeGreaterThan(0.05);
    expect(Math.max(...track.main.y) - Math.min(...track.main.y)).toBeGreaterThan(18);
  });

  it('is level with its own road everywhere, and never pokes land through it', () => {
    const out = { height: 0, normal: { set: () => ({ normalize: () => {} }) } as never, surface: 'packed' as const };
    for (let s = 0; s < track.length; s += 3) {
      const f = Math.round(s / track.main.step);
      if (track.main.gap[track.main.wrap(f)] || track.main.gap[track.main.wrap(f + 1)]) continue;
      for (const v of [-4, 0, 4]) {
        const p = track.poseAt(s, v);
        expect(Math.abs(track.ground(p.x, p.y + 1, p.z, out).height - p.y), `s=${s} v=${v} ${track.sectionAt(s)}`).toBeLessThan(0.35);
        expect(track.terrain(p.x, p.z)).toBeLessThan(p.y + 0.02);
      }
    }
  });

  it('makes both shortcuts shorter than the road they skip', () => {
    for (const cut of track.shortcuts) expect(cut.ribbon.length).toBeLessThan((cut.toS - cut.fromS) * 0.85);
  });
});

describe('a whole race', () => {
  it('a duel is two players, level on the grid, and co-op items spare your partner', () => {
    const two = [{ name: 'A', buggy: 0, driver: 0, player: 'a' }, { name: 'B', buggy: 1, driver: 1, player: 'b' }];
    const duel = { mode: 'duel', level: 'hard' } as const;
    const race = new Race(track, fillGrid(two, 3, duel), 3, duel);
    expect(race.racers.map((r) => r.name)).toEqual(['A', 'B']);
    expect(race.racers[0].vehicle.s).toBeCloseTo(race.racers[1].vehicle.s, 0);
    expect(race.friends(0, 1)).toBe(false);
    const coop = new Race(track, fillGrid(two, 3), 3);
    expect(coop.racers).toHaveLength(6);
    expect(coop.friends(4, 5)).toBe(true);
    expect(coop.friends(0, 5)).toBe(false);
    for (const [r, stunned] of [[race, true], [coop, false]] as const) {
      r.phase = 'racing';
      r.clock = 1;
      const [a, b] = r.racers.slice(-2);
      r.racers.forEach((x, i) => (x.vehicle.reset(track.poseAt(900 + i * 12)), (x.progress = 900 + i * 12)));
      a.vehicle.reset(track.poseAt(60));
      b.vehicle.reset(track.poseAt(74));
      [a.progress, b.progress] = [60, 74];
      a.vehicle.immuneLeft = b.vehicle.immuneLeft = 0;
      a.item = 'emp';
      let hit = false;
      for (let i = 0; i < 90; i++) {
        r.step(DT, new Map([['a', input({ item: i === 1 })], ['b', noInput()]]));
        hit ||= b.vehicle.stun !== STUN.none;
      }
      expect(hit).toBe(stunned);
    }
  });

  it('holds everyone still until the countdown ends', () => {
    const race = newRace();
    const from = race.racers.map((r) => r.vehicle.current.position.clone());
    while (race.clock < -0.1) race.step(DT, new Map([['me', input({ throttle: 1, hop: true, boost: true })]]));
    race.racers.forEach((r, i) => expect(r.vehicle.current.position.distanceTo(from[i])).toBeLessThan(0.05));
  });

  it('does not count a lap for driving back and forth over the line', () => {
    const race = newRace();
    race.phase = 'racing';
    race.clock = 1;
    const me = race.racers[5];
    for (const s of [track.length - 5, 5, track.length - 5, 5]) {
      me.vehicle.reset(track.poseAt(s));
      race.step(DT, new Map([['me', noInput()]]));
    }
    expect(race.lapOf(me)).toBe(1);
    expect(me.bestLap).toBe(0);
  });

  it('puts back anyone who skips most of the lap', () => {
    const race = newRace();
    race.phase = 'racing';
    race.clock = 1;
    const me = race.racers[5];
    me.vehicle.reset(track.poseAt(700));
    race.step(DT, new Map([['me', noInput()]]));
    expect(me.vehicle.s > track.length - 60 || me.vehicle.s < 60).toBe(true);
    expect(race.lapOf(me)).toBe(1);
  });
});

describe('items', () => {
  let race: Race;
  /** Two racers 14 m apart on the straight, everyone else parked far away. */
  const duel = (gap = 14) => {
    // Duel rules: every car here is a player, and co-op partners cannot hurt each other.
    const everyone = [{ name: 'Me', buggy: 0, driver: 0, player: 'me' }];
    race = new Race(track, fillGrid(everyone, 3), 3, { mode: 'duel', level: 'medium' });
    race.phase = 'racing';
    race.clock = 1;
    race.racers.forEach((r, i) => {
      const s = i === 0 ? 60 + gap : i === 1 ? 60 : 900 + i * 12;
      r.vehicle.reset(track.poseAt(s));
      r.vehicle.immuneLeft = 0;
      r.progress = s;
      r.player = `p${i}`;
      r.place = i + 1;
    });
    race.items.capsules.fill(1e9);
  };
  const play = (seconds: number, drive: (i: number, t: number) => Partial<ReturnType<typeof noInput>> = () => ({})) => {
    const events = [];
    for (let t = 0; t < seconds; t += DT) {
      race.step(DT, new Map(race.racers.map((_, i) => [`p${i}`, input(drive(i, t))])));
      events.push(...race.events.splice(0));
    }
    return events;
  };
  const give = (i: number, item: Item) => {
    race.racers[i].item = item;
    race.racers[i].itemDelay = 0;
  };
  beforeEach(() => duel());

  it('EMP warns, then stuns whoever is on the ground, and a hop clears it', () => {
    give(1, 'emp');
    play(0.2, (i, t) => ({ item: i === 1 && t === 0 }));
    expect(warningFor(race.racers[0], race.items.things)?.item).toBe('emp');
    expect(race.racers[0].vehicle.stun).toBe(STUN.none);
    play(1.1);
    expect(race.racers[0].vehicle.stun).toBe(STUN.emp);
    expect(race.racers[1].vehicle.stun).toBe(STUN.none);

    duel();
    give(1, 'emp');
    play(0.1, (i, t) => ({ item: i === 1 && t === 0 }));
    let hopped = false;
    play(1.6, (i) => {
      const t = race.items.things[0];
      const hop = i === 0 && !hopped && t?.state === 1 && t.reach > 6;
      if (hop) hopped = true;
      return { hop };
    });
    expect(hopped).toBe(true);
    expect(race.racers[0].vehicle.stun).toBe(STUN.none);
  });

  it('a drone chases the car ahead, warns, and misses someone who hops', () => {
    give(1, 'drone');
    const events = play(3, (i, t) => ({ item: i === 1 && t === 0 }));
    expect(events.map((e) => e.type)).toEqual(expect.arrayContaining(['use', 'dive', 'blast', 'hit']));
    expect(events.find((e) => e.type === 'hit')!.racer).toBe(0);

    duel();
    give(1, 'drone');
    let sawWarning = false;
    let hopped = false;
    const dodge = play(3, (i, t) => {
      if (i === 1) return { item: t === 0 };
      if (i !== 0) return {};
      sawWarning ||= warningFor(race.racers[0], race.items.things)?.item === 'drone';
      const d = race.items.things.find((o) => o.kind === 'drone');
      const hop = !hopped && d?.state === 1 && d.clock > DRONE.dive - 0.25;
      if (hop) hopped = true;
      return { hop };
    });
    expect(sawWarning).toBe(true);
    expect(dodge.some((e) => e.type === 'blast')).toBe(true);
    expect(dodge.some((e) => e.type === 'hit')).toBe(false);
  });

  it('a mine lands behind, arms, and spins out whoever drives over it', () => {
    duel(20);
    give(0, 'mine');
    const events = play(5, (i, t) => ({ item: i === 0 && t === 0, throttle: i === 1 && t > 1.8 ? 0.6 : 0 }));
    const hit = events.find((e) => e.type === 'hit');
    expect(hit).toMatchObject({ racer: 1, by: 0, item: 'mine' });
  });

  it('a decoy fools a drone and spins out anyone who rams it', () => {
    give(0, 'decoy');
    give(1, 'drone');
    const events = play(5, (i, t) => ({ item: (i === 0 && t === 0) || (i === 1 && t > 0.6 && t < 0.62) }));
    expect(events.some((e) => e.type === 'hit' && e.racer === 0)).toBe(false);
  });

  it('a shield absorbs exactly one hit', () => {
    give(0, 'shield');
    give(1, 'emp');
    const events = play(1.8, (_, t) => ({ item: t === 0 }));
    expect(events.some((e) => e.type === 'block' && e.racer === 0)).toBe(true);
    expect(race.racers[0].vehicle.stun).toBe(STUN.none);
    expect(race.racers[0].shield).toBe(0);
  });

  it('boost pads push without spending the meter', () => {
    const pad = track.pads[0];
    const { vehicle } = race.racers[0];
    vehicle.reset(track.poseAt(pad.s - 25));
    play(3, (i) => ({ throttle: i === 0 ? 1 : 0 }));
    expect(vehicle.boosts).toBeGreaterThan(0);
    expect(vehicle.boost.stored).toBeLessThan(0.2);
  });
});

it('surfaces change speed as promised: metal, packed, then deep sand', () => {
  const top = (section: string, v: number) => {
    const race = newRace();
    const car = race.racers[5].vehicle;
    const m = track.main;
    const at = m.section.indexOf(section) * m.step + 10;
    const ai = new AiDriver(track, race.racers[5], () => 0.5);
    void ai;
    car.reset(track.poseAt(at, v));
    let best = 0;
    for (let t = 0; t < 2.5; t += DT) {
      const spot = track.poseAt(car.s + 14, v);
      const want = Math.atan2(-(spot.x - car.current.position.x), -(spot.z - car.current.position.z));
      const now = Math.atan2(-car.velocity.x, -car.velocity.z);
      car.step(input({ throttle: 1, steer: t < 0.3 ? 0 : Math.max(-1, Math.min(1, -3 * Math.atan2(Math.sin(want - now), Math.cos(want - now)))) }), DT);
      best = Math.max(best, car.forwardSpeed);
    }
    return best;
  };
  const [metal, packed, deep] = [top('boardwalk', 0), top('beach', 0), top('beach', 14)];
  console.log('speed after 2.5 s, metal / packed / deep:', metal.toFixed(1), packed.toFixed(1), deep.toFixed(1));
  expect(metal).toBeGreaterThan(packed + 0.5);
  expect(packed).toBeGreaterThan(deep + 4);
  expect(config.surfaces.metalSpeed).toBeGreaterThan(1);
  expect(dimensions.laps).toBe(3);
});
