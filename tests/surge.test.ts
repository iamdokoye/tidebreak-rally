import { describe, expect, it } from 'vitest';
import { fillGrid, Race } from '../src/race/race';
import { trackFor } from '../src/track/maps';
import type { Breakable } from '../src/track/breakables';
import { DT, input } from './driver';

const maps = [['coral', ['trunk', 'rock', 'hut']], ['city', ['trunk', 'lamp']], ['ember', ['trunk', 'rock', 'columns']], ['frost', ['pine', 'rock', 'crystal']]] as const;

describe.each(maps)('Tide surge on %s', (id, kinds) => {
  const track = trackFor(id);

  /** Drive at it from sixteen sides, as other things may stand in the way on some. */
  const drive = (b: Breakable, k: number, surge: number) => {
    let through = 0;
    let smashed = 0;
    let kept = 0;
    for (let a = 0; a < 6.28; a += 0.4) {
      const race = new Race(track, fillGrid([{ name: 'Me', buggy: 0, driver: 0, player: 'me' }], 3), 3);
      const me = race.racers.find((r) => r.player)!;
      const { vehicle } = me;
      race.clock = 10;
      me.surge = surge;
      const [dx, dz] = [-Math.sin(a), -Math.cos(a)];
      const { x, y, z } = b.place;
      const back = b.radius + 5;
      vehicle.reset({ x: x - dx * back, y: track.heightAt(x - dx * back, z - dz * back, y + 2), z: z - dz * back, heading: a });
      vehicle.velocity.set(dx * 35, 0, dz * 35);
      let past = -back;
      for (let i = 0; i < 60 && past < b.radius + 2; i++) {
        vehicle.step(input({ throttle: 1 }), DT);
        past = (vehicle.current.position.x - x) * dx + (vehicle.current.position.z - z) * dz;
      }
      const aside = (vehicle.current.position.x - x) * -dz + (vehicle.current.position.z - z) * dx;
      const speed = vehicle.velocity.x * dx + vehicle.velocity.z * dz;
      if (past > b.radius && Math.abs(aside) < 1 && speed > 20) {
        through++;
        kept = Math.max(kept, speed);
      }
      if (race.events.some((e) => e.type === 'smash' && e.n === k)) smashed++;
      if (surge && race.breakage.since(k) >= 0) {
        race.clock = 300;
        expect(track.isDown(k)).toBe(true); // for the rest of the race
      }
    }
    return { through, smashed, kept };
  };

  it.each([...kinds])('smashes a %s that stops anyone else', (kind) => {
    const all = [...track.breakables.entries()].filter(([, b]) => b.kind === kind && b.tall > 1.7); // lower ones can be jumped
    expect(all.length).toBeGreaterThan(0);
    const some = all.slice(0, 6);
    const surging = some.map(([k, b]) => drive(b, k, 5));
    expect(Math.max(...surging.map((r) => r.through))).toBeGreaterThan(1);
    expect(Math.max(...surging.map((r) => r.kept))).toBeGreaterThan(29);
    const plain = some.map(([k, b]) => drive(b, k, 0));
    expect(plain.every((r) => r.smashed === 0)).toBe(true);
    // Some slopes still throw a car clean over.
    const sum = (list: typeof plain) => list.reduce((n, r) => n + r.through, 0);
    expect(sum(plain)).toBeLessThan(sum(surging) * 0.2);
  }, 30000);

  it('puts everything back for the next race, and leaves buildings solid', () => {
    const k = track.breakables.findIndex((b) => b.tough);
    const first = new Race(track, fillGrid([{ name: 'Me', buggy: 0, driver: 0, player: 'me' }], 3), 3);
    first.clock = 10;
    first.breakage.learn(k, 0, 9);
    expect(track.isDown(k)).toBe(true);
    new Race(track, fillGrid([{ name: 'Me', buggy: 0, driver: 0, player: 'me' }], 3), 3);
    expect(track.isDown(k)).toBe(false);
    expect(track.obstacles.filter((o) => o.box).every((o) => o.k === undefined)).toBe(true);
    expect(track.obstacles.filter((o) => !o.box).every((o) => o.k !== undefined)).toBe(true);
  });
});
