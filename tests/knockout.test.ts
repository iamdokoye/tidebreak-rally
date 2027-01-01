import { describe, expect, it } from 'vitest';
import { config } from '../src/config';
import { overhead, preyOf } from '../src/race/knockout';
import { fillGrid, Race, type RaceEvent } from '../src/race/race';
import { alone, cleanRules, defaultRules, modeAfter, ROOM_MODES, type Mode } from '../src/race/rules';
import { trackFor } from '../src/track/maps';
import { DT, input } from './driver';

const track = trackFor('coral');
const people = (n: number) => Array.from({ length: n }, (_, i) => ({ name: `P${i}`, buggy: i, driver: 0, player: `p${i}` }));
const START = 40;

/** Two players on the sand, the first `gap` metres behind the second, past the opening truce. */
function pair(gap: number, mode: Mode = 'duel', count = 2) {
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
  it('a hop onto a car knocks it out for three seconds, and the jumper bounces off with a fuller tank', () => {
    const { jump, go, of, a, b, race } = pair(4.5);
    jump();
    expect(of('knock')).toHaveLength(1);
    expect(of('knock')[0]).toMatchObject({ racer: b.id, by: a.id });
    expect(a).toMatchObject({ knocks: 1, finished: false });
    expect(a.vehicle.boost.stored).toBeGreaterThan(0.8);
    expect(b).toMatchObject({ finished: false, out: 0, by: a.id });
    expect(b.knockLeft).toBeGreaterThan(config.knockout.respawn - 1);
    expect(b.vehicle.current.position.y).toBeLessThan(-100);
    go(1.5);
    expect(b.knockLeft).toBeGreaterThan(0);
    go(1.5);
    expect(b).toMatchObject({ knockLeft: 0, by: -1, finished: false, out: 0 });
    expect(b.vehicle.current.position.y).toBeGreaterThan(-10);
    expect(b.vehicle.immuneLeft).toBeGreaterThan(0);
    expect(race.phase).toBe('racing');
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

  it('friends in co-op cannot flatten each other, but can flatten a computer', () => {
    const friends = pair(4.5, 'coop');
    friends.jump();
    expect(friends.of('knock')).toHaveLength(0);
    expect(friends.b.knockLeft).toBe(0);
    const rival = pair(4.5, 'coop');
    rival.b.player = null;
    // Sat still, as the computer would drive off.
    (rival.race as unknown as { ai: { read: () => unknown }[] }).ai[1].read = () => input();
    rival.jump();
    expect(rival.of('knock')).toHaveLength(1);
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

  it('computers do it in a quick race, now and then, and everyone still finishes', () => {
    const race = new Race(track, fillGrid(people(1), 4), 4, { mode: 'coop', level: 'medium', map: 'coral' });
    let knocks = 0;
    for (let i = 0; i < 60 * 300 && race.phase !== 'done'; i++) {
      race.step(DT, new Map());
      knocks += race.events.splice(0).filter((e) => e.type === 'knock').length;
    }
    expect(race.phase).toBe('done');
    expect(race.racers.every((r) => !r.out)).toBe(true);
    expect(race.racers.reduce((n, r) => n + r.knocks, 0)).toBe(knocks);
    expect(knocks).toBeGreaterThan(0);
    expect(knocks).toBeLessThan(20);
  }, 30000);

  it('is not a mode of its own: one saved earlier becomes a race', () => {
    expect(cleanRules({ ...defaultRules(), mode: 'knockout' })).toEqual(defaultRules());
    expect(alone({ ...defaultRules(), mode: 'duel' }).mode).toBe('coop');
    const seen = new Set<Mode>();
    for (let mode: Mode = 'coop'; !seen.has(mode); mode = modeAfter(mode)) seen.add(mode);
    expect(seen.size).toBe(Object.keys(ROOM_MODES).length);
  });
});
