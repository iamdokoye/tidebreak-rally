import { config, dimensions } from '../config';
import { angleDelta, clamp } from '../core/math';
import { STUN } from '../physics/vehicle';
import type { CoralRun } from '../track/coralRun';
import type { RaceEvent, Racer } from './race';

export const ITEMS = ['none', 'emp', 'decoy', 'shield', 'mine', 'drone'] as const;
export type Item = (typeof ITEMS)[number];
export const ITEM_NAMES: Record<Item, string> = {
  none: '', emp: 'EMP ripple', decoy: 'Hologram decoy', shield: 'Hex shield', mine: 'Tide mine', drone: 'Homing drone',
};

/** Something an item has put into the world. */
export interface Thing {
  id: number;
  kind: 'emp' | 'decoy' | 'mine' | 'drone';
  owner: number;
  /** Who a drone is after, or -1. */
  target: number;
  x: number;
  y: number;
  z: number;
  heading: number;
  age: number;
  /** emp: charging, ripple. mine: bouncing, armed, fuse. drone: flying, diving. */
  state: 0 | 1 | 2;
  /** Seconds in the current state. */
  clock: number;
  /** emp: ripple radius. drone and decoy: distance along the lap. */
  reach: number;
  vx: number;
  vy: number;
  vz: number;
}

export const EMP = { charge: 0.7, speed: 48, radius: 48 };
export const MINE = { arm: 0.8, trigger: 3.2, fuse: 0.1, blast: 4.6, life: 45 };
export const DRONE = { speed: 66, diveAt: 20, dive: 0.8, blast: 2.7, life: 15 };
const DECOY = { life: 12, speed: 25, touch: 2.1 };
const HOVER = 2.6;

/** Item capsules, and everything thrown, dropped or launched. Runs only on the host. */
export class ItemWorld {
  things: Thing[] = [];
  /** Seconds until each capsule is back; 0 when it is there. */
  capsules: number[];
  private nextId = 1;

  constructor(private track: CoralRun, private racers: Racer[], private emit: (e: RaceEvent) => void, private random: () => number, private friends: (a: number, b: number) => boolean = () => false) {
    this.capsules = track.capsuleSpots.map(() => 0);
  }

  step(dt: number) {
    this.collect(dt);
    for (const thing of this.things) {
      thing.age += dt;
      thing.clock += dt;
      this[thing.kind](thing, dt);
    }
    this.things = this.things.filter((t) => t.age < Infinity);
  }

  use(racer: Racer) {
    const kind = racer.item;
    if (kind === 'none' || racer.itemDelay > 0) return;
    racer.item = 'none';
    const p = racer.vehicle.current.position;
    const v = racer.vehicle.velocity;
    this.emit({ type: 'use', racer: racer.id, x: p.x, y: p.y, z: p.z, item: kind });
    if (kind === 'shield') {
      racer.shield = config.race.shieldTime;
      return;
    }
    const thing: Thing = {
      id: this.nextId++, kind, owner: racer.id, target: -1, x: p.x, y: p.y, z: p.z,
      heading: Math.atan2(-v.x, -v.z), age: 0, state: 0, clock: 0, reach: racer.vehicle.s, vx: 0, vy: 0, vz: 0,
    };
    if (kind === 'emp') thing.reach = 0;
    if (kind === 'mine') {
      // Lobbed out behind.
      const q = racer.vehicle.current.rotation;
      const back = { x: 2 * (q.x * q.z + q.w * q.y), z: 1 - 2 * (q.x * q.x + q.y * q.y) };
      thing.vx = v.x * 0.35 + back.x * 5;
      thing.vz = v.z * 0.35 + back.z * 5;
      thing.vy = 8;
      thing.y += 1;
      thing.x += back.x * 2.4;
      thing.z += back.z * 2.4;
    }
    if (kind === 'drone') {
      const ahead = this.racers.filter((r) => r.place < racer.place && !r.finished && !this.friends(r.id, racer.id)).sort((a, b) => b.place - a.place)[0];
      thing.target = ahead ? ahead.id : -1;
      thing.y += 2;
    }
    this.things.push(thing);
  }

  private collect(dt: number) {
    this.capsules.forEach((left, i) => {
      if (left > 0) {
        this.capsules[i] = Math.max(0, left - dt);
        return;
      }
      const spot = this.track.capsuleSpots[i];
      for (const racer of this.racers) {
        const p = racer.vehicle.current.position;
        if (Math.hypot(p.x - spot.x, p.z - spot.z) > 2.3 || Math.abs(p.y - spot.y) > 3.5) continue;
        this.capsules[i] = config.race.itemRespawn;
        this.emit({ type: 'pickup', racer: racer.id, x: spot.x, y: spot.y + 1.1, z: spot.z });
        if (racer.item === 'none') {
          racer.item = this.deal(racer.place);
          racer.itemDelay = 0.7;
        }
        break;
      }
    });
  }

  /** Leaders get ways to defend, the rest get ways to catch up. */
  private deal(place: number): Item {
    const bag: Item[] =
      place === 1 ? ['mine', 'mine', 'shield', 'decoy', 'decoy'] : place <= 3 ? ['mine', 'shield', 'decoy', 'emp', 'drone'] : ['shield', 'emp', 'emp', 'drone', 'drone'];
    return bag[Math.floor(this.random() * bag.length)];
  }

  private strike(racer: Racer, by: number, kind: number, seconds: number, item: Item) {
    if (this.friends(racer.id, by)) return;
    const p = racer.vehicle.current.position;
    if (racer.shield > 0) {
      racer.shield = 0;
      racer.vehicle.immuneLeft = Math.max(racer.vehicle.immuneLeft, 1);
      this.emit({ type: 'block', racer: racer.id, x: p.x, y: p.y, z: p.z, item });
    } else if (racer.vehicle.takeHit(kind, seconds)) {
      this.emit({ type: 'hit', racer: racer.id, by, x: p.x, y: p.y, z: p.z, item });
    }
  }

  /** Height of the buggy's wheels above the ground: hopping clears ripples and blasts. */
  private clearance(racer: Racer) {
    const { vehicle } = racer;
    return vehicle.airTime > 0.06 ? vehicle.current.position.y - vehicle.rideHeight - this.track.heightAt(vehicle.current.position.x, vehicle.current.position.z, vehicle.current.position.y) + 0.35 : 0;
  }

  private blast(thing: Thing, radius: number, item: Item, ground: number) {
    this.emit({ type: 'blast', racer: thing.owner, x: thing.x, y: ground, z: thing.z, item });
    for (const racer of this.racers) {
      const p = racer.vehicle.current.position;
      if (Math.hypot(p.x - thing.x, p.z - thing.z) < radius && Math.abs(p.y - ground) < 4 && this.clearance(racer) < 0.55) {
        this.strike(racer, thing.owner, STUN.spin, config.race.spinTime, item);
      }
    }
    thing.age = Infinity;
  }

  private emp(t: Thing) {
    if (t.state === 0) {
      const p = this.racers[t.owner].vehicle.current.position;
      [t.x, t.y, t.z] = [p.x, p.y - 0.6, p.z];
      if (t.clock > EMP.charge) {
        t.state = 1;
        t.clock = 0;
        this.emit({ type: 'pulse', racer: t.owner, x: t.x, y: t.y, z: t.z, item: 'emp' });
      }
      return;
    }
    const before = t.reach;
    t.reach = t.clock * EMP.speed;
    for (const racer of this.racers) {
      if (racer.id === t.owner) continue;
      const p = racer.vehicle.current.position;
      const d = Math.hypot(p.x - t.x, p.z - t.z);
      // The ripple is a thin ring: being in the air as it passes is enough.
      if (d >= before - 1 && d < t.reach && Math.abs(p.y - t.y) < 9 && racer.vehicle.airTime < 0.06) {
        this.strike(racer, t.owner, STUN.emp, config.race.empTime, 'emp');
      }
    }
    if (t.reach > EMP.radius) t.age = Infinity;
  }

  private mine(t: Thing, dt: number) {
    const ground = this.track.heightAt(t.x, t.z, t.y + 0.5);
    if (t.state === 0) {
      t.vy -= 24 * dt;
      t.x += t.vx * dt;
      t.y += t.vy * dt;
      t.z += t.vz * dt;
      if (t.y < ground + 0.6 && t.vy < 0) {
        t.y = ground + 0.6;
        this.emit({ type: 'bounce', racer: t.owner, x: t.x, y: ground, z: t.z, item: 'mine' });
        t.vy *= -0.55;
        t.vx *= 0.6;
        t.vz *= 0.6;
        if (t.vy < 2) [t.state, t.clock] = [1, 0];
      }
    } else if (t.state === 1) {
      t.y = ground + 0.75 + Math.sin(t.age * 3) * 0.12;
      if (t.clock > MINE.arm) {
        for (const { id, vehicle } of this.racers) {
          if (this.friends(id, t.owner)) continue;
          const p = vehicle.current.position;
          if (Math.hypot(p.x - t.x, p.z - t.z) < MINE.trigger && Math.abs(p.y - t.y) < 3) [t.state, t.clock] = [2, 0];
        }
      }
    } else if (t.clock > MINE.fuse) {
      this.blast(t, MINE.blast, 'mine', ground);
    }
    if (t.age > MINE.life || ground < dimensions.waterLevel - 3) t.age = Infinity;
  }

  private decoy(t: Thing, dt: number) {
    // Cruises on just off the racing line, looking exactly like its owner. Nearly.
    t.reach += DECOY.speed * dt;
    const at = this.track.poseAt(t.reach, Math.sin(t.age * 0.7 + t.id) * 3);
    const k = Math.min(1, dt * 4);
    t.x += (at.x - t.x) * k;
    t.z += (at.z - t.z) * k;
    t.y = this.track.poseAt(t.reach).y + 0.78;
    t.heading += angleDelta(t.heading, at.heading) * k;
    if (t.age > 0.8) {
      for (const racer of this.racers) {
        const p = racer.vehicle.current.position;
        if (racer.id === t.owner || this.friends(racer.id, t.owner) || Math.hypot(p.x - t.x, p.z - t.z) > DECOY.touch || Math.abs(p.y - t.y) > 1.5) continue;
        this.emit({ type: 'pop', racer: t.owner, x: t.x, y: t.y, z: t.z, item: 'decoy' });
        this.strike(racer, t.owner, STUN.spin, config.race.spinTime * 0.7, 'decoy');
        t.age = Infinity;
        return;
      }
    }
    if (t.age > DECOY.life) {
      this.emit({ type: 'pop', racer: t.owner, x: t.x, y: t.y, z: t.z, item: 'decoy' });
      t.age = Infinity;
    }
  }

  private drone(t: Thing, dt: number) {
    const racer = this.racers[t.target];
    // A decoy near its prey fools it.
    const lure = racer && this.things.find((o) => o.kind === 'decoy' && o.owner === racer.id && o.age < Infinity && Math.hypot(o.x - t.x, o.z - t.z) < 60);
    const prey = lure ?? racer?.vehicle.current.position;
    if (t.state === 0) {
      let goal = this.track.poseAt(t.reach + 13);
      const gap = prey ? Math.hypot(prey.x - t.x, prey.z - t.z) : Infinity;
      if (prey && gap < 45) goal = { ...goal, x: prey.x, z: prey.z, y: prey.y - 0.6 };
      const dx = goal.x - t.x;
      const dz = goal.z - t.z;
      const far = Math.hypot(dx, dz) || 1;
      const move = Math.min(far, DRONE.speed * dt);
      t.x += (dx / far) * move;
      t.z += (dz / far) * move;
      t.y += (goal.y + HOVER - t.y) * Math.min(1, dt * 5);
      t.heading += angleDelta(t.heading, Math.atan2(-dx, -dz)) * Math.min(1, dt * 9);
      t.reach = this.track.locate(t.x, 1000, t.z).s;
      if (prey && gap < DRONE.diveAt) {
        // Commits to one spot: swerve, brake or hop and it misses.
        const v = lure ? { x: 0, z: 0 } : racer.vehicle.velocity;
        t.vx = (prey.x + v.x * DRONE.dive - t.x) / DRONE.dive;
        t.vz = (prey.z + v.z * DRONE.dive - t.z) / DRONE.dive;
        t.vy = (this.track.heightAt(t.x + t.vx * DRONE.dive, t.z + t.vz * DRONE.dive, prey.y + 2) + 0.3 - t.y) / DRONE.dive;
        [t.state, t.clock] = [1, 0];
        this.emit({ type: 'dive', racer: t.target, x: t.x, y: t.y, z: t.z, item: 'drone' });
      }
    } else {
      t.x += t.vx * dt;
      t.y += t.vy * dt;
      t.z += t.vz * dt;
      if (t.clock >= DRONE.dive) {
        if (lure) lure.age = Infinity;
        this.blast(t, DRONE.blast, 'drone', t.y);
      }
    }
    if (t.age > DRONE.life && t.age < Infinity) {
      this.emit({ type: 'pop', racer: t.owner, x: t.x, y: t.y, z: t.z, item: 'drone' });
      t.age = Infinity;
    }
  }
}

export interface Warning {
  item: Item;
  text: string;
  /** 0 far, 1 about to happen: drives the beeping and flashing. */
  urgency: number;
}

/** What a driver should be told about right now, most urgent first. */
export function warningFor(racer: Racer, things: Thing[], friends: (a: number, b: number) => boolean = () => false): Warning | null {
  let worst: Warning | null = null;
  const p = racer.vehicle.current.position;
  const v = racer.vehicle.velocity;
  const offer = (item: Item, text: string, urgency: number) => {
    if (!worst || urgency > worst.urgency) worst = { item, text, urgency: clamp(urgency, 0, 1) };
  };
  for (const t of things) {
    if (friends(racer.id, t.owner)) continue;
    const dx = t.x - p.x;
    const dz = t.z - p.z;
    const d = Math.hypot(dx, dz);
    if (t.kind === 'drone' && t.target === racer.id && d < 120) {
      if (t.state === 1) offer('drone', 'Drone diving! Hop or swerve', 1);
      else offer('drone', 'Drone behind you', 0.3 + 0.5 * (1 - d / 120));
    }
    if (t.kind === 'emp' && t.owner !== racer.id && d < EMP.radius + 8) offer('emp', 'EMP! Hop over the ripple', t.state === 1 ? 0.95 : 0.7);
    const ahead = dx * v.x + dz * v.z > 0;
    if (t.kind === 'mine' && ahead && d < 50) offer('mine', 'Mine ahead', 0.35 + 0.6 * (1 - d / 50));
    if (t.kind === 'decoy' && t.owner !== racer.id && ahead && d < 32) offer('decoy', 'Is that a hologram?', 0.25);
  }
  return worst;
}
