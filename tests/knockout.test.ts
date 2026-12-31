import { describe, expect, it } from 'vitest';
import { config } from '../src/config';
import { overhead, preyOf } from '../src/race/knockout';
import { fillGrid, Race, type RaceEvent } from '../src/race/race';
import { alone, cleanRules, defaultRules, MODES, modeAfter, ROOM_MODES, type Mode } from '../src/race/rules';
import { trackFor } from '../src/track/maps';
import { DT, input } from './driver';

const track = trackFor('coral');
const people = (n: number) => Array.from({ length: n }, (_, i) => ({ name: `P${i}`, buggy: i, driver: 0, player: `p${i}` }));
const START = 40;

/** Two players on the sand, the first `gap` metres behind the second, past the opening truce. */
function pair(gap: number, mode: Mode = 'knockout', count = 2) {
  const grid = people(count);
  const race = new Race(track, grid, 5, { mode, level: 'medium', map: 'coral' });
  race.phase = 'racing';
  race.clock = config.knockout.grace + 1;
  race.racers.forEach((r, i) => {
    const s = START + (i === 0 ? 0 : i === 1 ? gap : 60 + i * 12);
    r.vehicle.reset(track.poseAt(s, 0));
    r.vehicle.immuneLeft = 0;
    r.progress = s;
  });
  const events: RaceEvent[] = [];
  const go = (seconds: number, first = input(), each?: () => void) => {
    const inputs = new Map(race.racers.map((r, i) => [r.player!, i === 0 ? first : input()]));
    for (let i = 0; i < Math.round(seconds / DT); i++) {
      race.step(DT, inputs);
      events.push(...race.events.splice(0));
      each?.();
      inputs.set('p0', { ...first, hop: false });
    }
  };
  go(0.5);
  /** Send the first car at the second one, then hop. */
  const jump = (speed = 6) => {
    const pose = track.poseAt(START, 0);
    race.racers[0].vehicle.velocity.set(pose.dx * speed, 0, pose.dz * speed);
    go(0.9, input({ hop: true }));
  };
  const of = (type: RaceEvent['type']) => events.filter((e) => e.type === type);
  return { race, go, jump, of, a: race.racers[0], b: race.racers[1] };
}

describe('knockout', () => {
  it('a hop onto a car knocks it out, and the jumper bounces off with a fuller tank', () => {
    const { jump, of, a, b, race } = pair(4.5);
    jump();
    expect(of('knock')).toHaveLength(1);
    expect(of('knock')[0]).toMatchObject({ racer: b.id, by: a.id });
    expect(b).toMatchObject({ finished: true, by: a.id });
    expect(b.out).toBeGreaterThan(0);
    expect(a).toMatchObject({ knocks: 1, out: 0, place: 1, finished: true }); // the last one left
    expect(a.vehicle.boost.stored).toBeGreaterThan(0.8);
    expect(of('finish')[0].racer).toBe(a.id);
    race.step(DT, new Map());
    expect(race.phase).toBe('done');
  });

  it('the race goes on while more than one is left', () => {
    const { jump, a, b, race } = pair(4.5, 'knockout', 4);
    jump();
    expect(b.place).toBe(4);
    expect(a.finished).toBe(false);
    expect(race.phase).toBe('racing');
    expect(race.nextOut).toBeCloseTo(b.out + config.knockout.quiet);
  });

  it('driving into someone, or hopping past them, does nothing', () => {
    const ram = pair(4.5);
    ram.a.vehicle.velocity.copy(ram.b.vehicle.current.position).sub(ram.a.vehicle.current.position).setLength(12);
    ram.go(1.2);
    expect(ram.of('knock')).toHaveLength(0);
    const far = pair(30);
    far.jump(2);
    expect(far.of('knock')).toHaveLength(0);
    expect(far.b.finished).toBe(false);
  });

  it('a shield takes the blow once, and nobody goes out during the opening truce or just after a hit', () => {
    const shielded = pair(4.5);
    shielded.b.shield = 5;
    shielded.jump();
    expect(shielded.of('block')).toHaveLength(1);
    expect(shielded.b).toMatchObject({ finished: false, shield: 0 });

    const early = pair(4.5);
    early.race.clock = 1;
    early.jump();
    expect(early.of('knock')).toHaveLength(0);

    const safe = pair(4.5);
    safe.b.vehicle.immuneLeft = 3;
    safe.jump();
    expect(safe.of('knock')).toHaveLength(0);
  });

  it('only happens in knockout mode and races with the knockout twist', () => {
    for (const mode of Object.keys(MODES).filter((m) => m !== 'knockout') as Mode[]) {
      const { jump, of, b } = pair(4.5, mode);
      jump();
      expect(of('knock')).toHaveLength(0);
      expect(b.finished).toBe(false);
    }
    const grid = people(2);
    const race = new Race(track, grid, 5, { mode: 'coop', level: 'medium', map: 'coral' }, { knockout: true });
    race.phase = 'racing';
    race.clock = config.knockout.grace + 1;
    race.racers.forEach((r, i) => {
      const s = START + (i === 0 ? 0 : 4.5);
      r.vehicle.reset(track.poseAt(s, 0));
      r.vehicle.immuneLeft = 0;
      r.progress = s;
    });
    const pose = track.poseAt(START, 0);
    const inputs = new Map(race.racers.map((r, i) => [r.player!, i === 0 ? input({ hop: true }) : input()]));
    for (let i = 0; i < Math.round(0.5 / DT); i++) race.step(DT, new Map(race.racers.map((r) => [r.player!, input()])));
    race.racers[0].vehicle.velocity.set(pose.dx * 6, 0, pose.dz * 6);
    const events: RaceEvent[] = [];
    for (let i = 0; i < Math.round(0.9 / DT); i++) {
      race.step(DT, inputs);
      events.push(...race.events.splice(0));
      inputs.set('p0', input());
    }
    expect(events.filter((e) => e.type === 'knock')).toHaveLength(1);
    expect(race.racers[0]).toMatchObject({ knocks: 1, finished: false });
    expect(race.racers[1]).toMatchObject({ finished: false, out: 0, by: 0 });
    expect(race.racers[1].knockLeft).toBeGreaterThan(2);
    expect(race.racers[1].vehicle.current.position.y).toBeLessThan(-100);
    // Still flattened before 3 seconds have passed.
    for (let i = 0; i < Math.round(1.5 / DT); i++) race.step(DT, inputs);
    expect(race.racers[1].knockLeft).toBeGreaterThan(0);
    expect(race.racers[1].vehicle.current.position.y).toBeLessThan(-100);
    // Respawns onto the road once the 3-second knockout timer ends.
    for (let i = 0; i < Math.round(2 / DT); i++) race.step(DT, inputs);
    expect(race.racers[1]).toMatchObject({ knockLeft: 0, by: -1, finished: false, out: 0 });
    expect(race.racers[1].vehicle.current.position.y).toBeGreaterThan(-10);
    expect(race.racers[1].vehicle.immuneLeft).toBeGreaterThan(0);
  });

  it('marks the car a hop would land on, and warns the one underneath', () => {
    const { race, a, b, go } = pair(4);
    const pose = track.poseAt(START, 0);
    a.vehicle.velocity.set(pose.dx * 5, 0, pose.dz * 5);
    expect(preyOf(a, race.racers)?.racer).toBe(b);
    expect(overhead(b, race.racers)).toBe(0);
    go(0.3, input({ hop: true }));
    expect(overhead(b, race.racers)).toBeGreaterThan(0);
    expect(overhead(a, race.racers)).toBe(0);
  });

  it('does not auto lock on to cars ahead at matching speed', () => {
    const { a, b, race, go, of } = pair(9);
    const pose = track.poseAt(START, 0);
    for (const r of [a, b]) r.vehicle.velocity.set(pose.dx * 15, 0, pose.dz * 15);
    expect(preyOf(a, race.racers)).toBeNull();
    go(1.2, input({ hop: true, throttle: 1 }));
    expect(of('knock')).toHaveLength(0);
    expect(b.finished).toBe(false);
  });

  it('does not pull a hop toward cars far ahead or off to the side', () => {
    for (const [gap, side, mine, theirs] of [[16, 0, 25, 25], [3, 6, 15, 15], [4, 0, 40, 15]]) {
      const { a, b, race, go, of } = pair(gap);
      const pose = track.poseAt(START, 0);
      if (side) {
        b.vehicle.reset(track.poseAt(START + gap, side));
        b.vehicle.immuneLeft = 0;
      }
      a.vehicle.velocity.set(pose.dx * mine, 0, pose.dz * mine);
      b.vehicle.velocity.set(pose.dx * theirs, 0, pose.dz * theirs);
      expect(preyOf(a, race.racers)).toBeNull();
      go(1.4, input({ hop: true, throttle: 1 }));
      expect(of('knock')).toHaveLength(0);
    }
  });

  it('the last car drops out when nobody has been knocked out for a while, so it always ends', () => {
    const { race, go, of } = pair(20, 'knockout', 3);
    go(config.knockout.quiet * 2 + 2);
    expect(of('drop').length).toBe(2);
    expect(race.racers.filter((r) => !r.out)).toHaveLength(1);
    expect(race.results().map((r) => r.id)[0]).toBe(race.racers.find((r) => !r.out)!.id);
  });

  it('computers fight it out to one winner, also after the player is gone', () => {
    const race = new Race(track, fillGrid(people(1), 4), 4, { mode: 'knockout', level: 'medium', map: 'coral' });
    let knocks = 0;
    for (let i = 0; i < 60 * 260 && race.racers.filter((r) => !r.out).length > 1; i++) {
      race.step(DT, new Map());
      knocks += race.events.splice(0).filter((e) => e.type === 'knock').length;
    }
    expect(knocks).toBeGreaterThan(1);
    expect(race.racers.reduce((n, r) => n + r.knocks, 0)).toBe(knocks);
    expect(race.racers.filter((r) => !r.out)).toHaveLength(1);
    expect(race.results().map((r) => r.id)).toHaveLength(8);
  }, 30000);

  it('is offered alone and in rooms', () => {
    const rules = { ...defaultRules(), mode: 'knockout' as const };
    expect(cleanRules(rules)).toEqual(rules);
    expect(alone(rules).mode).toBe('knockout');
    expect(alone({ ...rules, mode: 'duel' }).mode).toBe('coop');
    const seen = new Set<Mode>();
    for (let mode: Mode = 'coop'; !seen.has(mode); mode = modeAfter(mode)) seen.add(mode);
    expect(seen.size).toBe(Object.keys(ROOM_MODES).length);
  });
});
