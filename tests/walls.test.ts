import { describe, expect, it } from 'vitest';
import { Vehicle } from '../src/physics/vehicle';
import { trackFor, type MapId } from '../src/track/maps';
import { DT, input } from './driver';

/** Every few metres of raised wall or cliff on a map, with the side it is on. */
const edges = (map: MapId) => {
  const { main } = trackFor(map);
  const found: { i: number; side: number }[] = [];
  for (let i = 0; i < main.count; i += 9) for (const side of [-1, 1]) if (main.rise[side > 0 ? 1 : 0][i] > 0.8) found.push({ i, side });
  return found;
};

/** A car coming down over a wall, `beyond` metres past the road's edge, still moving along the road. */
const dropOn = (map: MapId, i: number, side: number, beyond: number, speed: number) => {
  const track = trackFor(map);
  const m = track.main;
  const car = new Vehicle(track);
  car.reset(track.poseAt(i * m.step));
  const v = side * (m.half[i] + beyond);
  const top = m.y[i] + m.bank[i] * side * m.half[i] + m.rise[side > 0 ? 1 : 0][i];
  car.current.position.set(m.x[i] - m.dz[i] * v, top + 2, m.z[i] + m.dx[i] * v);
  car.velocity.set(m.dx[i] * speed, 0, m.dz[i] * speed);
  return car;
};

describe.each(['coral', 'ember', 'frost'] as const)('walls and cliffs of %s', (map) => {
  it('never lock a car in, wherever it lands and however it steers', () => {
    const locked: string[] = [];
    for (const { i, side } of edges(map)) {
      for (const beyond of [0.8, 1.6, 2.6]) {
        for (const steer of [0, -side]) {
          const car = dropOn(map, i, side, beyond, 12);
          let still = 0;
          for (let t = 0; t < 6 && still < 3.5; t += DT) {
            car.step(input({ throttle: 1, steer }), DT);
            const { x, y, z } = car.current.position;
            // Nose to the wall on the road is no trap: it can back out.
            still = car.velocity.length() < 1.5 && car.track.locate(x, y, z).beyond > 0 ? still + DT : 0;
          }
          if (still >= 3.5) locked.push(`${i}/${side}/${beyond}/${steer}`);
        }
      }
    }
    expect(locked).toEqual([]);
  }, 60000);

  it('hold up a car that lands on them, and let it back down onto the road', () => {
    const track = trackFor(map);
    const m = track.main;
    // Stone walls with a good length of the same ahead, and no sharp bend to run off the top of.
    const spots = edges(map).filter(({ i, side }) => [0, 5, 10, 15].every((k) => m.edge[side > 0 ? 1 : 0][m.wrap(i + k)] === 1 && Math.abs(m.curvature[m.wrap(i + k)]) < 1 / 60));
    expect(spots.length).toBeGreaterThan(3);
    for (const { i, side } of spots) {
      const car = dropOn(map, i, side, 1.4, 10);
      const { resets } = car;
      const p = car.current.position;
      let held = false;
      for (let t = 0; t < 0.9; t += DT) {
        car.step(input({ throttle: 1 }), DT);
        held ||= car.groundedWheels > 2 && p.y - track.poseAt(car.s).y > 2.6;
      }
      expect(held).toBe(true);
      let down = false;
      for (let t = 0; t < 4 && !down; t += DT) {
        car.step(input({ throttle: 0.5, steer: -side * 0.6 }), DT);
        down = track.locate(p.x, p.y, p.z).onRoad && car.groundedWheels > 2 && p.y - track.poseAt(car.s).y < 1.6;
      }
      expect(down).toBe(true);
      expect(car.resets).toBe(resets);
    }
  });
});
