import { Quaternion, Vector3 } from 'three';
import { beforeAll, describe, expect, it } from 'vitest';
import { Loose } from '../src/effects/loose';
import { trackFor } from '../src/track/maps';

const DT = 1 / 60;
const track = trackFor('coral');
const loose = new Loose(track, 1);
const still = new Vector3();
const drop = (x: number, y: number, z: number, v = still) => loose.add({ drum: { half: 0.45, radius: 0.4 }, at: new Vector3(x, y, z), v, spin: still, bounce: 0 })!;
const run = (seconds: number, cars: Parameters<Loose['step']>[2] = []) => {
  for (let t = 0; t < seconds; t += DT) loose.step(DT, t, cars);
};

describe('loose things', () => {
  beforeAll(() => loose.load());

  it('makes nothing before it has loaded', () => {
    expect(new Loose(track, 1).add({ box: [1, 1, 1], at: still, v: still, spin: still })).toBeNull();
  });

  it('come to rest on the road, on a bridge as well as on land', () => {
    for (let s = 40; s < track.length; s += 237) {
      if (track.main.isGap(s / track.main.step)) continue;
      const p = track.poseAt(s);
      const piece = drop(p.x, p.y + 1.2, p.z);
      run(1.5);
      const at = piece.body.translation();
      const road = track.heightAt(at.x, at.z, at.y + 0.5);
      expect(at.y - road, `at ${s} m`).toBeGreaterThan(0.3);
      expect(at.y - road, `at ${s} m`).toBeLessThan(0.65);
      loose.remove(piece);
    }
  });

  it('rest on open land where the land is drawn', () => {
    let tried = 0;
    for (let i = 0; i < track.heights.length; i += 101) {
      const x = track.bounds.minX + (i % track.cols) * track.bounds.cell + 1.7;
      const z = track.bounds.minZ + Math.floor(i / track.cols) * track.bounds.cell + 0.9;
      const h = track.terrain(x, z);
      if (h < 1 || track.beyondRoads(x, z) < 12 || !track.clearOfThings(x, z, 3)) continue;
      const slope = Math.abs(track.terrain(x + 1, z) - track.terrain(x - 1, z)) + Math.abs(track.terrain(x, z + 1) - track.terrain(x, z - 1));
      if (slope > 0.15) continue;
      const piece = drop(x, h + 1, z);
      run(1);
      const at = piece.body.translation();
      expect(Math.abs(at.y - track.terrain(at.x, at.z) - 0.45)).toBeLessThan(0.2);
      loose.remove(piece);
      tried++;
    }
    expect(tried).toBeGreaterThan(3);
  });

  it('are shoved along by a car, but not by one that was put back on the road', () => {
    const p = track.poseAt(60);
    const ahead = new Vector3(p.dx, 0, p.dz);
    const turn = new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), p.heading);
    const car = { position: new Vector3(p.x, p.y + 0.6, p.z), rotation: turn };
    loose.setCars(1);
    const piece = drop(p.x + ahead.x * 6, p.y + 0.5, p.z + ahead.z * 6);
    run(0.5, [car]);
    const from = new Vector3().copy(piece.body.translation());
    for (let i = 0; i < 40; i++) {
      car.position.addScaledVector(ahead, 20 * DT);
      loose.step(DT, 0, [car]);
    }
    expect(new Vector3().copy(piece.body.translation()).sub(from).dot(ahead)).toBeGreaterThan(5);
    loose.remove(piece);

    const other = drop(p.x + ahead.x * 6, p.y + 0.5, p.z + ahead.z * 6);
    car.position.set(p.x, p.y + 0.6, p.z);
    run(0.6, [car]);
    const rest = new Vector3().copy(other.body.translation());
    car.position.addScaledVector(ahead, 40);
    run(0.3, [car]);
    expect(new Vector3().copy(other.body.translation()).distanceTo(rest)).toBeLessThan(0.3);
    loose.remove(other);
  });

  it('float on the sea', () => {
    const i = track.heights.findIndex((h, k) => h < -5 && k % track.cols > 20 && k % track.cols < track.cols - 20);
    const piece = drop(track.bounds.minX + (i % track.cols) * track.bounds.cell, 3, track.bounds.minZ + Math.floor(i / track.cols) * track.bounds.cell);
    run(6);
    expect(Math.abs(piece.body.translation().y)).toBeLessThan(1.6);
    loose.remove(piece);
    expect(loose.size).toBe(0);
  });

  it('stays quick with a full pile and eight cars in it', () => {
    const p = track.poseAt(3300);
    loose.setCars(8);
    const cars = Array.from({ length: 8 }, (_, i) => ({ position: new Vector3(p.x + (i % 4) * 2.4 - 3.6, p.y + 0.6, p.z + (i >> 2) * 4), rotation: new Quaternion() }));
    const pile = Array.from({ length: 120 }, (_, i) => loose.add({ box: [0.25, 0.05, 0.17], at: new Vector3(p.x + (i % 11) - 5, p.y + 1 + i * 0.05, p.z + (i % 7) - 3), v: still, spin: still })!);
    // The middle step, as other work on the machine can hold up any one of them.
    const times = Array.from({ length: 180 }, (_, i) => {
      const start = performance.now();
      loose.step(DT, i * DT, cars);
      return performance.now() - start;
    }).sort((a, b) => a - b);
    for (const piece of pile) loose.remove(piece);
    expect(times[90]).toBeLessThan(6);
  });

  it('costs nothing with nothing loose, and lets go of its memory', () => {
    const start = performance.now();
    for (let i = 0; i < 10000; i++) loose.step(DT, 0, []);
    expect(performance.now() - start).toBeLessThan(100);
    loose.dispose();
    expect(drop(0, 0, 0)).toBeNull();
  });
});
