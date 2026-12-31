import { config, dimensions } from '../config';
import { angleDelta, clamp } from '../core/math';
import { STUN } from '../physics/vehicle';
import type { Track } from '../track/track';
import type { RaceEvent, Racer } from './race';
import type { Twist } from './rules';

export const ITEMS = ['none', 'emp', 'decoy', 'shield', 'mine', 'drone', 'disc', 'surge', 'frost', 'scrap', 'fire'] as const;
export type Item = (typeof ITEMS)[number];
export const ITEM_NAMES: Record<Item, string> = {
  none: '', emp: 'EMP ripple', decoy: 'Hologram decoy', shield: 'Hex shield', mine: 'Tide mine', drone: 'Homing drone', disc: 'Skim disc', surge: 'Tide surge', frost: 'Frost bomb', scrap: 'Wreckage', fire: 'Burning ground',
};

/** Something an item has put into the world. */
export interface Thing {
  id: number;
  kind: 'emp' | 'decoy' | 'mine' | 'drone' | 'disc' | 'frost' | 'scrap' | 'fire';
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
  /** emp: ripple radius. drone, decoy and disc: distance along the lap. */
  reach: number;
  vx: number;
  vy: number;
  vz: number;
  /** 1 fired ahead, -1 fired behind. */
  dir: 1 | -1;
  /** disc: how far off the middle of the road it runs. */
  lane: number;
}

export const EMP = { charge: 0.7, speed: 48, radius: 48 };
export const MINE = { arm: 0.8, trigger: 3.2, fuse: 0.1, blast: 4.6, life: 45 };
export const FROST = { blast: 6.5, life: 6 };
export const DRONE = { speed: 66, diveAt: 20, dive: 0.8, blast: 2.7, life: 15 };
/** `ahead` is on top of the thrower's speed. `turn` follows the road, `aim` bends towards a target. */
export const DISC = { ahead: 36, behind: 42, turn: 4.5, aim: 1.7, sight: 42, touch: 2.2, life: 3.5 };
/** Sent ahead it leads the pack; left behind it loiters. */
const DECOY = { life: 12, ahead: 38, behind: 16, touch: 2.1 };
/** How close two hostile items must pass to destroy each other. */
const CLASH = 2.8;
const HOVER = 2.6;
/** Wreckage a boss leaves on the road. */
const SCRAP = { touch: 2, life: 25 };

/** Burning ground a boss leaves. Driving through does not put it out. */
export const FIRE = { touch: 1.8, life: 11 };

/**
 * How high the wheels must be to clear each attack, in metres, and what a clean hop earns.
 * A hop that starts too late is still hit: only height at the moment of contact counts.
 */
export const HOP = { blast: 0.55, disc: 0.55, scrap: 0.9, fire: 0.9, emp: 0.06, again: 1 };

/** A narrow cone along (vx, vz): how far down it something is, or Infinity when it is outside. */
function inSight(from: { x: number; y: number; z: number }, vx: number, vz: number, p: { x: number; y: number; z: number }) {
  const speed = Math.hypot(vx, vz) || 1;
  const along = ((p.x - from.x) * vx + (p.z - from.z) * vz) / speed;
  const side = Math.abs((p.x - from.x) * vz - (p.z - from.z) * vx) / speed;
  return along <= 0 || along > DISC.sight || side > 2 + along * 0.16 || Math.abs(p.y - from.y) > 6 ? Infinity : along;
}

/** Which way the nose points, or the tail with `dir` -1. */
function facing(racer: Racer, dir: 1 | -1) {
  const q = racer.vehicle.current.rotation;
  return { x: -2 * (q.x * q.z + q.w * q.y) * dir, z: -(1 - 2 * (q.x * q.x + q.y * q.y)) * dir };
}

/**
 * Who this item would go for if it were fired now, or null. The one answer for the item itself, the
 * marker the player sees and the computers. Equal choices go to the lower id.
 */
export function targetOf(racer: Racer, item: Item | undefined, dir: 1 | -1, racers: Racer[], friends: (a: number, b: number) => boolean = () => false): Racer | null {
  const fair = (r: Racer) => r.id !== racer.id && !r.finished && r.knockLeft <= 0 && !friends(r.id, racer.id);
  if (item === 'drone') {
    // The nearest rival that way; with nobody there, the nearest the other way.
    const near = (d: number) => {
      let best: Racer | null = null;
      let least = Infinity;
      for (const r of racers) {
        const gap = (racer.place - r.place) * d;
        if (gap <= 0 || !fair(r) || gap > least || (gap === least && r.id > best!.id)) continue;
        [best, least] = [r, gap];
      }
      return best;
    };
    return near(dir) ?? near(-dir);
  }
  if (item !== 'disc') return null;
  const way = facing(racer, dir);
  let best: Racer | null = null;
  let nearest = Infinity;
  for (const r of racers) {
    const d = fair(r) ? inSight(racer.vehicle.current.position, way.x, way.z, r.vehicle.current.position) : Infinity;
    if (d < nearest) [best, nearest] = [r, d];
  }
  return best;
}

/** Item capsules, and everything thrown, dropped or launched. Runs only on the host. */
export class ItemWorld {
  things: Thing[] = [];
  /** Seconds until each capsule is back; 0 when it is there. */
  capsules: number[];
  private nextId = 1;
  /** Who each attack has been hopped by. A ripple cannot then catch them on the way down. */
  private cleared = new WeakMap<Thing, Set<number>>();
  /** Seconds until each racer can be paid for another clean hop. */
  private paid: number[];

  constructor(private track: Track, private racers: Racer[], private emit: (e: RaceEvent) => void, private random: () => number, private friends: (a: number, b: number) => boolean = () => false, private twist: Twist = {}) {
    this.capsules = track.capsuleSpots.map(() => (twist.bare ? Infinity : 0));
    this.paid = racers.map(() => 0);
  }

  step(dt: number) {
    this.collect(dt);
    this.paid.forEach((left, i) => (this.paid[i] = Math.max(0, left - dt)));
    for (const thing of this.things) {
      if (thing.age === Infinity) continue;
      thing.age += dt;
      thing.clock += dt;
      this[thing.kind](thing, dt);
    }
    this.clash();
    this.things = this.things.filter((t) => t.age < Infinity);
  }

  /** Fire the front item, ahead or behind. */
  use(racer: Racer, dir: 1 | -1 = 1) {
    const [kind] = racer.items;
    if (!kind || kind === 'none' || racer.itemDelay > 0) return;
    racer.items.shift();
    racer.itemDelay = config.race.reload;
    const p = racer.vehicle.current.position;
    const v = racer.vehicle.velocity;
    this.emit({ type: 'use', racer: racer.id, x: p.x, y: p.y, z: p.z, item: kind });
    if (kind === 'shield') {
      racer.shield = config.race.shieldTime;
      return;
    }
    if (kind === 'surge') {
      racer.surge = config.race.surgeTime;
      racer.vehicle.boost.add(3);
      racer.vehicle.stunLeft = 0;
      return;
    }
    const thing: Thing = {
      id: this.nextId++, kind, owner: racer.id, target: -1, x: p.x, y: p.y, z: p.z,
      heading: Math.atan2(-v.x, -v.z), age: 0, state: 0, clock: 0, reach: racer.vehicle.s, vx: 0, vy: 0, vz: 0, dir, lane: 0,
    };
    const way = facing(racer, dir);
    if (kind === 'emp') thing.reach = 0;
    if (kind === 'mine' || kind === 'frost') {
      // Dropped out behind, or lobbed at whoever is in front.
      const [keep, push, up] = dir > 0 ? [1, kind === 'frost' ? 30 : 26, kind === 'frost' ? 7.5 : 7] : [0.35, 5, kind === 'frost' ? 6 : 8];
      thing.vx = v.x * keep + way.x * push;
      thing.vz = v.z * keep + way.z * push;
      thing.vy = up;
      thing.y += 1;
      thing.x += way.x * 2.4;
      thing.z += way.z * 2.4;
    }
    if (kind === 'disc') {
      const along = v.x * way.x + v.z * way.z;
      const speed = dir > 0 ? Math.max(along, 0) + DISC.ahead : DISC.behind;
      thing.vx = way.x * speed;
      thing.vz = way.z * speed;
      thing.x += way.x * 2.4;
      thing.z += way.z * 2.4;
      thing.heading = Math.atan2(-way.x, -way.z);
      const road = this.track.poseAt(thing.reach);
      thing.lane = clamp((thing.x - road.x) * -road.dz + (thing.z - road.z) * road.dx, -7, 7);
    }
    if (kind === 'drone') {
      const prey = targetOf(racer, 'drone', dir, this.racers, this.friends);
      if (prey) thing.dir = prey.place < racer.place ? 1 : -1;
      thing.target = prey ? prey.id : -1;
      thing.y += 2;
    }
    this.things.push(thing);
  }

  /** A boss tips wreckage out behind them, `side` metres to the right of their line. */
  dump(racer: Racer, side = 0) {
    const p = racer.vehicle.current.position;
    const v = racer.vehicle.velocity;
    const speed = Math.hypot(v.x, v.z) || 1;
    const [right, back] = [(-v.z / speed) * side, (v.x / speed) * side];
    this.things.push({
      id: this.nextId++, kind: 'scrap', owner: racer.id, target: -1, x: p.x - (v.x / speed) * 3 + right, y: p.y + 0.8, z: p.z - (v.z / speed) * 3 + back,
      heading: Math.atan2(-v.x, -v.z), age: 0, state: 0, clock: 0, reach: racer.vehicle.s, vx: v.x * 0.3, vy: 6, vz: v.z * 0.3, dir: -1, lane: 0,
    });
  }

  /** A boss leaves a hologram behind, without having to carry one. */
  haunt(racer: Racer) {
    const p = racer.vehicle.current.position;
    const v = racer.vehicle.velocity;
    this.things.push({
      id: this.nextId++, kind: 'decoy', owner: racer.id, target: -1, x: p.x, y: p.y, z: p.z,
      heading: Math.atan2(-v.x, -v.z), age: 0, state: 0, clock: 0, reach: racer.vehicle.s, vx: 0, vy: 0, vz: 0, dir: -1, lane: 0,
    });
  }

  /** A boss sets the road alight behind them, `side` metres to the right of their line. */
  burn(racer: Racer, side = 0) {
    const p = racer.vehicle.current.position;
    const v = racer.vehicle.velocity;
    const speed = Math.hypot(v.x, v.z) || 1;
    const [x, z] = [p.x - (v.x * 2.5 + v.z * side) / speed, p.z - (v.z * 2.5 - v.x * side) / speed];
    this.things.push({
      id: this.nextId++, kind: 'fire', owner: racer.id, target: -1, x, y: this.track.heightAt(x, z, p.y + 0.5), z,
      heading: Math.atan2(-v.x, -v.z), age: 0, state: 0, clock: 0, reach: racer.vehicle.s, vx: 0, vy: 0, vz: 0, dir: -1, lane: 0,
    });
  }

  private fire(t: Thing) {
    if (t.age > FIRE.life) t.age = Infinity;
    // Harmless while it catches and once it is dying down.
    if (t.age < 0.25 || t.age > FIRE.life - 0.8) return;
    for (const racer of this.racers) {
      const p = racer.vehicle.current.position;
      if (racer.id === t.owner || Math.hypot(p.x - t.x, p.z - t.z) > FIRE.touch || Math.abs(p.y - t.y) > 3) continue;
      if (this.clearance(racer) >= HOP.fire) this.over(racer, t);
      else if (Math.abs(p.y - t.y) < 2) this.strike(racer, t.owner, 'fire', t);
    }
    this.settle(t, FIRE.touch);
  }

  /** Tumbles off the back, then lies there until someone hits it. */
  private scrap(t: Thing, dt: number) {
    const ground = this.track.heightAt(t.x, t.z, t.y + 0.5);
    if (t.state === 0) {
      t.vy -= 24 * dt;
      t.x += t.vx * dt;
      t.y += t.vy * dt;
      t.z += t.vz * dt;
      if (t.y < ground + 0.4 && t.vy < 0) {
        t.y = ground + 0.4;
        this.emit({ type: 'bounce', racer: t.owner, x: t.x, y: ground, z: t.z, item: 'scrap' });
        t.vy *= -0.35;
        t.vx *= 0.5;
        t.vz *= 0.5;
        if (t.vy < 1.5) t.state = 1;
      }
    }
    for (const racer of this.racers) {
      const p = racer.vehicle.current.position;
      if (racer.id === t.owner || Math.hypot(p.x - t.x, p.z - t.z) > SCRAP.touch || Math.abs(p.y - t.y) > 3) continue;
      if (this.clearance(racer) > HOP.scrap) {
        this.over(racer, t);
        continue;
      }
      if (Math.abs(p.y - t.y) > 2) continue;
      this.emit({ type: 'pop', racer: t.owner, x: t.x, y: t.y, z: t.z, item: 'scrap' });
      this.strike(racer, t.owner, 'scrap', t);
      t.age = Infinity;
      return;
    }
    this.settle(t, SCRAP.touch);
    if (t.age > SCRAP.life) t.age = Infinity;
  }

  private collect(dt: number) {
    this.capsules.forEach((left, i) => {
      if (left > 0) {
        this.capsules[i] = Math.max(0, left - dt);
        return;
      }
      const spot = this.track.capsuleSpots[i];
      for (const racer of this.racers) {
        if (racer.items.length >= dimensions.itemSlots) continue; // left for someone who can carry it
        const p = racer.vehicle.current.position;
        if (Math.hypot(p.x - spot.x, p.z - spot.z) > 2.3 || Math.abs(p.y - spot.y) > 3.5) continue;
        this.capsules[i] = config.race.itemRespawn;
        this.emit({ type: 'pickup', racer: racer.id, x: spot.x, y: spot.y + 1.1, z: spot.z });
        if (racer.items.length === 0) racer.itemDelay = 0.5;
        racer.items.push(this.deal(racer.place));
        break;
      }
    });
  }

  /** Leaders get ways to defend, the rest get ways to catch up. */
  private deal(place: number): Item {
    if (this.twist.only) return this.twist.only;
    const bag: Item[] =
      place === 1 ? ['mine', 'mine', 'shield', 'decoy', 'disc', 'frost'] : place <= 3 ? ['mine', 'shield', 'decoy', 'emp', 'drone', 'disc', 'frost'] : ['shield', 'emp', 'drone', 'disc', 'frost', 'surge', 'surge'];
    return bag[Math.floor(this.random() * bag.length)];
  }

  /** `from` is where the blow comes from. Mines launch, drones hammer, discs shove sideways. */
  private strike(racer: Racer, by: number, item: Item, from: { x: number; z: number }) {
    if (racer.knockLeft > 0 || this.friends(racer.id, by)) return;
    const { hits, race } = config;
    const [kind, seconds, out, up] = {
      emp: [STUN.emp, race.empTime, 0, 0],
      decoy: [STUN.spin, race.spinTime * 0.7, 0, 0],
      scrap: [STUN.spin, race.spinTime * 0.6, 0, 0],
      fire: [STUN.spin, race.spinTime * 0.5, 0, 0],
      frost: [STUN.spin, race.frostTime, 4, 3],
      mine: [STUN.launch, race.spinTime, hits.minePush, hits.mineUp],
      drone: [STUN.launch, race.spinTime, hits.dronePush, hits.droneUp],
      disc: [STUN.shove, hits.discTime, hits.discPush, hits.discUp],
    }[item as Thing['kind']];
    const p = racer.vehicle.current.position;
    if (racer.surge > 0) {
      this.emit({ type: 'block', racer: racer.id, x: p.x, y: p.y, z: p.z, item });
    } else if (racer.shield > 0) {
      racer.shield = 0;
      racer.vehicle.immuneLeft = Math.max(racer.vehicle.immuneLeft, 1);
      this.emit({ type: 'block', racer: racer.id, x: p.x, y: p.y, z: p.z, item });
    } else if (racer.vehicle.takeHit(kind, seconds, this.away(p, from, out, up))) {
      this.emit({ type: 'hit', racer: racer.id, by, x: p.x, y: p.y, z: p.z, item });
    }
  }

  /** This racer is above an attack that would have hit them. Paid once they are clear of it: see `settle`. */
  private over(racer: Racer, t: Thing) {
    if (!racer.vehicle.hopped || racer.finished || racer.vehicle.immuneLeft > 0 || this.friends(racer.id, t.owner)) return;
    const seen = this.cleared.get(t);
    if (seen) seen.add(racer.id);
    else this.cleared.set(t, new Set([racer.id]));
  }

  /** Pay everyone who hopped `t` and came down unhurt. `reach` is how far off counts as clear. */
  private settle(t: Thing, reach: number) {
    const seen = this.cleared.get(t);
    if (!seen) return;
    for (const id of seen) {
      const racer = this.racers[id];
      const p = racer.vehicle.current.position;
      if (Math.hypot(p.x - t.x, p.z - t.z) < reach) continue;
      seen.delete(id);
      this.dodged(racer, t);
    }
  }

  private dodged(racer: Racer, t: Thing) {
    if (racer.vehicle.immuneLeft > 0 || this.paid[racer.id] > 0) return;
    this.paid[racer.id] = HOP.again;
    racer.vehicle.boost.add(config.hop.reward);
    const p = racer.vehicle.current.position;
    this.emit({ type: 'dodge', racer: racer.id, by: t.owner, x: p.x, y: p.y, z: p.z, item: t.kind });
  }

  private away(p: { x: number; z: number }, from: { x: number; z: number }, out: number, up: number) {
    const far = Math.hypot(p.x - from.x, p.z - from.z);
    return far < 0.01 ? { x: 0, y: up, z: 0 } : { x: ((p.x - from.x) / far) * out, y: up, z: ((p.z - from.z) / far) * out };
  }

  /** Height of the buggy's wheels above the ground: hopping clears ripples and blasts. */
  private clearance(racer: Racer) {
    const { vehicle } = racer;
    return vehicle.airTime > 0.06 ? vehicle.current.position.y - vehicle.rideHeight - this.track.heightAt(vehicle.current.position.x, vehicle.current.position.z, vehicle.current.position.y) + 0.35 : 0;
  }

  private blast(thing: Thing, radius: number, item: Item, ground: number) {
    this.emit({ type: 'blast', racer: thing.owner, x: thing.x, y: ground, z: thing.z, item });
    for (const racer of this.racers) {
      if (racer.id === thing.owner) continue;
      const p = racer.vehicle.current.position;
      if (Math.hypot(p.x - thing.x, p.z - thing.z) >= radius || Math.abs(p.y - ground) >= 4) continue;
      if (this.clearance(racer) < HOP.blast) this.strike(racer, thing.owner, item, thing);
      else this.over(racer, thing);
    }
    this.settle(thing, 0);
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
      if (d < before - 1 || d >= t.reach || Math.abs(p.y - t.y) >= 9 || this.cleared.get(t)?.has(racer.id)) continue;
      if (racer.vehicle.airTime < HOP.emp) this.strike(racer, t.owner, 'emp', t);
      else {
        this.over(racer, t);
        if (this.cleared.get(t)?.has(racer.id)) this.dodged(racer, t);
      }
    }
    // It also fries anything hostile it washes over.
    for (const o of this.things) {
      if (o.kind === 'emp' || o.age === Infinity || o.owner === t.owner || this.friends(o.owner, t.owner)) continue;
      const d = Math.hypot(o.x - t.x, o.z - t.z);
      if (d >= before - 2 && d < t.reach && Math.abs(o.y - t.y) < 9) this.destroy(o, t);
    }
    if (t.reach > EMP.radius) t.age = Infinity;
  }

  /** `thing` is stopped by `by`, whose owner gets the credit. */
  private destroy(thing: Thing, by: Thing) {
    thing.age = Infinity;
    this.emit({ type: 'clash', racer: by.owner, by: thing.owner, x: thing.x, y: thing.y, z: thing.z, item: thing.kind });
  }

  /** Anything in flight takes out whatever hostile thing it meets, so every shot is also a block. */
  private clash() {
    const flying = (t: Thing) => t.kind === 'disc' || ((t.kind === 'mine' || t.kind === 'frost') && t.state === 0);
    for (let i = 0; i < this.things.length; i++) {
      for (let j = i + 1; j < this.things.length; j++) {
        const a = this.things[i];
        const b = this.things[j];
        if (a.age === Infinity || b.age === Infinity || a.kind === 'emp' || b.kind === 'emp') continue;
        if (a.owner === b.owner || this.friends(a.owner, b.owner) || (!flying(a) && !flying(b))) continue;
        if (Math.hypot(a.x - b.x, a.z - b.z) > CLASH || Math.abs(a.y - b.y) > 3.4) continue;
        // The one fired later is the answer to the other.
        this.destroy(a, b);
        b.age = Infinity;
      }
    }
  }

  /** Arcs out and shatters into a wide icy blast on impact. A clean hop clears it. */
  private frost(t: Thing, dt: number) {
    const ground = this.track.heightAt(t.x, t.z, t.y + 0.5);
    t.vy -= 24 * dt;
    t.x += t.vx * dt;
    t.y += t.vy * dt;
    t.z += t.vz * dt;
    if (t.age > 0.08) {
      for (const { id, vehicle, knockLeft } of this.racers) {
        if (id === t.owner || knockLeft > 0 || this.friends(id, t.owner)) continue;
        if (Math.hypot(vehicle.current.position.x - t.x, vehicle.current.position.y - t.y, vehicle.current.position.z - t.z) < 2.8) return this.blast(t, FROST.blast, 'frost', ground);
      }
    }
    if ((t.y < ground + 0.5 && t.vy < 0) || t.age > FROST.life) this.blast(t, FROST.blast, 'frost', ground);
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
      // Lobbed ahead, it goes off against the first buggy it meets.
      if (t.dir > 0) {
        for (const { id, vehicle } of this.racers) {
          if (id === t.owner || this.friends(id, t.owner)) continue;
          if (Math.hypot(vehicle.current.position.x - t.x, vehicle.current.position.y - t.y, vehicle.current.position.z - t.z) < 2.6) return this.blast(t, MINE.blast, 'mine', ground);
        }
      }
    } else if (t.state === 1) {
      t.y = ground + 0.75 + Math.sin(t.age * 3) * 0.12;
      if (t.clock > MINE.arm) {
        for (const { id, vehicle } of this.racers) {
          if (id === t.owner || this.friends(id, t.owner)) continue;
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
    t.reach += (t.dir > 0 ? DECOY.ahead : DECOY.behind) * dt;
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
        this.strike(racer, t.owner, 'decoy', t);
        t.age = Infinity;
        return;
      }
    }
    if (t.age > DECOY.life) {
      this.emit({ type: 'pop', racer: t.owner, x: t.x, y: t.y, z: t.z, item: 'decoy' });
      t.age = Infinity;
    }
  }

  /** What a disc bends towards: the nearest rival, or a drone or disc coming at its owner, in a narrow cone ahead of it. */
  private discTarget(t: Thing) {
    let best: { x: number; z: number } | null = null;
    let nearest = Infinity;
    const consider = (p: { x: number; y: number; z: number }) => {
      const along = inSight(t, t.vx, t.vz, p);
      if (along < nearest) [best, nearest] = [p, along];
    };
    for (const r of this.racers) if (r.id !== t.owner && !r.finished && r.knockLeft <= 0 && !this.friends(r.id, t.owner)) consider(r.vehicle.current.position);
    for (const o of this.things) if (o.age < Infinity && ((o.kind === 'drone' && o.target === t.owner) || (o.kind === 'disc' && o.owner !== t.owner && !this.friends(o.owner, t.owner)))) consider(o);
    return best as { x: number; z: number } | null;
  }

  /** Skims along the road, bending gently towards a target. A hop clears it. */
  private disc(t: Thing, dt: number) {
    const target = this.discTarget(t);
    const goal = target ?? this.track.poseAt(t.reach + 12 * t.dir, t.lane);
    const turn = (target ? DISC.aim : DISC.turn) * dt;
    t.heading += clamp(angleDelta(t.heading, Math.atan2(-(goal.x - t.x), -(goal.z - t.z))), -turn, turn);
    const speed = Math.hypot(t.vx, t.vz);
    t.vx = -Math.sin(t.heading) * speed;
    t.vz = -Math.cos(t.heading) * speed;
    t.x += t.vx * dt;
    t.z += t.vz * dt;
    t.reach = this.track.locate(t.x, t.y + 1, t.z).s;
    // Straight across gaps, not down into them.
    const floor = Math.max(this.track.heightAt(t.x, t.z, t.y + 2), this.track.poseAt(t.reach).y - 2.5) + 0.55;
    t.y += (floor - t.y) * Math.min(1, dt * 18);
    for (const racer of this.racers) {
      if (racer.id === t.owner || this.friends(racer.id, t.owner)) continue;
      const p = racer.vehicle.current.position;
      if (Math.hypot(p.x - t.x, p.z - t.z) > DISC.touch || Math.abs(p.y - t.y) > 3) continue;
      if (this.clearance(racer) > HOP.disc) {
        this.over(racer, t);
        continue;
      }
      if (Math.abs(p.y - t.y) > 2) continue;
      // Shove across the line of flight, to whichever side it was hit off-centre.
      const side = (p.x - t.x) * t.vz - (p.z - t.z) * t.vx >= 0 ? 1 : -1;
      this.strike(racer, t.owner, 'disc', { x: p.x - t.vz * side, z: p.z + t.vx * side });
      t.age = Infinity;
      return;
    }
    this.settle(t, DISC.touch);
    let crashed = t.age > DISC.life;
    this.track.collide(t.x, t.z, 0.4, t.y, () => (crashed = true));
    if (!crashed) return;
    this.emit({ type: 'pop', racer: t.owner, x: t.x, y: t.y, z: t.z, item: 'disc' });
    t.age = Infinity;
  }

  private drone(t: Thing, dt: number) {
    const racer = this.racers[t.target];
    // A decoy near its prey fools it.
    const lure = racer && this.things.find((o) => o.kind === 'decoy' && o.owner === racer.id && o.age < Infinity && Math.hypot(o.x - t.x, o.z - t.z) < 60);
    const prey = lure ?? racer?.vehicle.current.position;
    if (t.state === 0) {
      let goal = this.track.poseAt(t.reach + 13 * t.dir);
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
      t.reach = this.track.locate(t.x, t.y + 1, t.z).s;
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
    const ahead = dx * v.x + dz * v.z > 0;
    if (t.kind === 'drone' && t.target === racer.id && d < 120) {
      if (t.state === 1) offer('drone', 'Drone diving! Hop or swerve', 1);
      else offer('drone', ahead ? 'Drone ahead' : 'Drone behind you', 0.3 + 0.5 * (1 - d / 120));
    }
    if (t.kind === 'emp' && t.owner !== racer.id && d < EMP.radius + 8) offer('emp', 'EMP! Hop over the ripple', t.state === 1 ? 0.95 : 0.7);
    if (t.kind === 'disc' && t.owner !== racer.id && d < 55 && dx * (t.vx - v.x) + dz * (t.vz - v.z) < 0) offer('disc', ahead ? 'Disc ahead! Hop or swerve' : 'Disc behind! Hop or swerve', 0.5 + 0.5 * (1 - d / 55));
    if (t.kind === 'mine' && t.owner !== racer.id && ahead && d < 50) offer('mine', 'Mine ahead', 0.35 + 0.6 * (1 - d / 50));
    if (t.kind === 'scrap' && t.owner !== racer.id && ahead && d < 60) offer('scrap', 'Wreckage ahead', 0.35 + 0.6 * (1 - d / 60));
    if (t.kind === 'fire' && t.owner !== racer.id && ahead && d < 60) offer('fire', 'Fire ahead! Steer round or hop', 0.35 + 0.6 * (1 - d / 60));
    if (t.kind === 'decoy' && t.owner !== racer.id && ahead && d < 32) offer('decoy', 'Is that a hologram?', 0.25);
  }
  return worst;
}
