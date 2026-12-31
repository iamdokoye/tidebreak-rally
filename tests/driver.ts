import { noInput, type DriveInput } from '../src/input/types';
import type { Vehicle } from '../src/physics/vehicle';
import type { Track, GroundHit } from '../src/track/track';

export const DT = 1 / 60;
export const input = (over: Partial<DriveInput> = {}): DriveInput => ({ ...noInput(), ...over });

export const run = (car: Vehicle, seconds: number, drive: DriveInput | (() => DriveInput), each?: () => void) => {
  for (let i = 0; i < Math.round(seconds / DT); i++) {
    car.step(typeof drive === 'function' ? drive() : drive, DT);
    each?.();
  }
};

/** Endless flat packed sand, for pure handling checks. */
export const flat = {
  ground: (_x: number, _y: number, _z: number, out: GroundHit) => {
    out.height = 0.5;
    out.normal.set(0, 1, 0);
    out.surface = 'packed';
    return out;
  },
  heightAt: () => 0.5,
  terrain: () => 0.5,
  lakeAt: () => -Infinity,
  locate: () => ({ s: 0, onRoad: true, beyond: -5, shortcut: -1 }),
  respawnPose: () => ({ x: 0, y: 0.5, z: 0, heading: 0 }),
  gridPose: () => ({ x: 0, y: 0.5, z: 0, heading: 0 }),
  collide: () => {},
  pads: [],
} as unknown as Track;
