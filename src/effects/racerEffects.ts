import { Group, InstancedMesh, Matrix4, MeshBasicMaterial, RingGeometry, type PerspectiveCamera, type Vector3 } from 'three';
import { config, dimensions } from '../config';
import { clamp } from '../core/math';
import type { Vehicle } from '../physics/vehicle';
import { chargeColors, color, palette } from '../render/palette';
import type { Track } from '../track/track';
import { Particles } from './particles';

const spread = () => Math.random() - 0.5;
const SPARKS = chargeColors.map((hex) => color(hex));
const DUST = color(palette.sand).lerp(color(palette.white), 0.25);
const DAMP = color(palette.wetSand);
const SPRAY = color('#e9fffb');
const RIPPLES = 40;

/** What each buggy kicks up: rooster tails, dust, spray, ripples, drift sparks and landing puffs. */
export class RacerEffects {
  readonly group = new Group();
  readonly dust = new Particles({ max: 1100, glow: false, gravity: 0, drag: 2.2, grow: [0.45, 1.75] });
  readonly tails = new Particles({ max: 700, glow: false, gravity: 11, drag: 0.7, grow: [0.5, 1.5] });
  readonly sparks = new Particles({ max: 800, glow: true, gravity: 16, drag: 0.6, grow: [1, 0.35] });
  private ripples = new InstancedMesh(
    new RingGeometry(0.94, 1, 32).rotateX(-Math.PI / 2),
    new MeshBasicMaterial({ color: '#f2fffc', transparent: true, opacity: 0.32, depthWrite: false }),
    RIPPLES,
  );
  private rings = Array.from({ length: RIPPLES }, () => ({ x: 0, z: 0, age: 9 }));
  private nextRing = 0;
  private state: { dust: number; spark: number; ring: number; landings: number; hops: number; level: number }[];
  private m = new Matrix4();
  /** Share of full particle counts, from the quality level. */
  amount = 1;

  constructor(private vehicles: Vehicle[], private track: Track) {
    this.state = vehicles.map((v) => ({ dust: 0, spark: 0, ring: 0, landings: v.landings, hops: v.hops, level: 1 }));
    this.ripples.frustumCulled = false;
    this.ripples.renderOrder = 2;
    this.group.add(this.dust.points, this.tails.points, this.sparks.points, this.ripples);
  }

  update(dt: number, camera: PerspectiveCamera, bufferHeight: number) {
    this.vehicles.forEach((v, i) => {
      const p = v.current.position;
      const d = Math.hypot(p.x - camera.position.x, p.z - camera.position.z);
      // Far racers get fewer particles; the pools are shared.
      const near = clamp(1.3 - d / 110, 0, 1) * this.amount;
      if (near > 0) this.kickUp(v, this.state[i], dt, near);
    });
    for (const pool of [this.dust, this.tails, this.sparks]) {
      pool.setView(bufferHeight, camera.fov);
      pool.update(dt);
    }
    this.rings.forEach((ring, i) => {
      ring.age += dt;
      const k = ring.age / 1.1;
      const size = k < 1 ? 0.5 + k * 2.6 : 0;
      this.ripples.setMatrixAt(i, this.m.makeScale(size, 1, size).setPosition(ring.x, dimensions.waterLevel + 0.03, ring.z));
    });
    this.ripples.instanceMatrix.needsUpdate = true;
  }

  private kickUp(v: Vehicle, s: (typeof this.state)[number], dt: number, near: number) {
    const speed = v.velocity.length();
    const slide = clamp(Math.abs(v.slipAngle) / 0.5, 0, 1) * clamp(speed / 12, 0, 1);
    const wet = v.surface === 'water' || v.current.position.y - v.rideHeight < dimensions.waterLevel - 0.02;
    if (v.landings !== s.landings || v.hops !== s.hops) {
      const hard = v.hops !== s.hops ? 0.6 : clamp(v.landingSpeed / 11, 0, 1);
      s.landings = v.landings;
      s.hops = v.hops;
      for (const wheel of v.wheels) {
        for (let i = 0; i < hard * 13 * near; i++) {
          if (wet) this.throw(v, wheel.contact, SPRAY, 2 + hard * 2, 0.55);
          else this.puff(v, wheel.contact, v.surface === 'wet' ? DAMP : DUST, 1 + hard * 2.6, 0.28 + hard * 0.25);
        }
      }
    }
    if (v.groundedWheels > 0 && speed > 3) {
      const loose = { packed: 1, deep: 2.4, wet: 0.5, metal: 0.12, water: 2, asphalt: 0.16 }[v.surface];
      s.dust += config.effects.dustRate * dt * near * (0.3 * clamp(speed / 20, 0, 1) + slide * 1.4 + v.boost.power * 0.5) * loose;
      for (; s.dust >= 1; s.dust--) {
        const wheel = v.wheels[Math.random() < 0.5 ? 2 : 3];
        if (!wheel.grounded) continue;
        if (wet) this.throw(v, wheel.contact, SPRAY, 1 + speed * 0.05, 0.5);
        else {
          this.puff(v, wheel.contact, v.surface === 'wet' ? DAMP : DUST, 1 + slide * 1.2, 0.2 + slide * 0.28);
          if (v.surface !== 'metal' && v.surface !== 'asphalt' && speed > 14 && Math.random() < 0.6) this.throw(v, wheel.contact, v.surface === 'wet' ? DAMP : DUST, 0.7 + speed * 0.03, 0.75);
        }
      }
      if (wet) {
        s.ring += speed * dt * 0.35;
        if (s.ring > 1) {
          s.ring = 0;
          const ring = this.rings[(this.nextRing = (this.nextRing + 1) % RIPPLES)];
          [ring.x, ring.z, ring.age] = [v.current.position.x, v.current.position.z, 0];
        }
      }
    }
    // Sparks while drifting. The colour is the meter segment being filled.
    const { level } = v.boost;
    if (v.drifting && v.groundedWheels > 0) {
      if (level > s.level) for (let i = 0; i < 26 * near; i++) this.spark(v, level, 1.7);
      s.spark += config.effects.sparkRate * dt * near * (0.45 + level * 0.28);
      for (; s.spark >= 1; s.spark--) this.spark(v, level, 1);
    }
    s.level = level;
  }

  private puff(v: Vehicle, at: Vector3, tint: typeof DUST, force: number, opacity: number) {
    this.dust.emit(
      at.x + spread() * 0.5, at.y + 0.15, at.z + spread() * 0.5,
      v.velocity.x * 0.22 + spread() * 3 * force, 0.8 + Math.random() * 1.3 * force, v.velocity.z * 0.22 + spread() * 3 * force,
      config.effects.dustSize, opacity, 0.55 + Math.random() * 0.65, tint,
    );
  }

  /** Grains or drops flung up and back off the tyre: the rooster tail. */
  private throw(v: Vehicle, at: Vector3, tint: typeof DUST, force: number, opacity: number) {
    this.tails.emit(
      at.x + spread() * 0.3, Math.max(at.y, dimensions.waterLevel - 1) + 0.1, at.z + spread() * 0.3,
      v.velocity.x * 0.3 + spread() * 2 * force, 2.5 + Math.random() * 3 * force, v.velocity.z * 0.3 + spread() * 2 * force,
      0.24 + Math.random() * 0.3, opacity, 0.45 + Math.random() * 0.4, tint,
    );
  }

  private spark(v: Vehicle, level: number, force: number) {
    const wheel = v.wheels[Math.random() < 0.5 ? 2 : 3];
    if (!wheel.grounded) return;
    const p = wheel.contact;
    this.sparks.emit(
      p.x + spread() * 0.3, p.y + 0.12, p.z + spread() * 0.3,
      v.velocity.x * 0.45 + spread() * 7 * force, 2 + Math.random() * 4.5 * force, v.velocity.z * 0.45 + spread() * 7 * force,
      (0.2 + level * 0.06) * (0.7 + Math.random() * 0.6), 1, 0.25 + Math.random() * 0.3, SPARKS[level],
    );
  }

  /** A ball of sparks, for impacts. */
  burst(x: number, y: number, z: number, tint: string, count: number, force: number) {
    const c = (this.tints[tint] ??= color(tint));
    for (let i = 0; i < count * this.amount; i++) {
      const a = Math.random() * 6.28;
      const up = Math.random();
      this.sparks.emit(x, y, z, Math.cos(a) * force * (1 - up * 0.6), up * force * 1.1, Math.sin(a) * force * (1 - up * 0.6), 0.3 + Math.random() * 0.35, 1, 0.3 + Math.random() * 0.5, c);
    }
  }

  /** A big puff or splash, whichever the ground there calls for. */
  boom(x: number, y: number, z: number) {
    const sea = this.track.terrain(x, z) < dimensions.waterLevel && y < 1;
    for (let i = 0; i < 46 * this.amount; i++) {
      const a = Math.random() * 6.28;
      const f = 3 + Math.random() * 8;
      const pool = i % 2 ? this.dust : this.tails;
      pool.emit(x, y + 0.3, z, Math.cos(a) * f, 2 + Math.random() * 9, Math.sin(a) * f, i % 2 ? 2.4 : 0.5, 0.6, 0.6 + Math.random() * 0.6, sea ? SPRAY : DUST);
    }
  }
  private tints: Record<string, typeof DUST> = {};
}
