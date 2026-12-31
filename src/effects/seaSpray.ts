import { Group, type PerspectiveCamera } from 'three';
import { dimensions } from '../config';
import type { Vehicle } from '../physics/vehicle';
import { color } from '../render/palette';
import { seaAt } from '../render/waves';
import type { Track } from '../track/track';
import { Particles } from './particles';

const FOAM = color('#f4fffd');
const WIND = { x: 4.6, z: 3.9 };
/** Metres above the sea below which waves still reach a deck. */
const REACH = 6.5;
const spread = () => Math.random() - 0.5;

/** What the wind and the piers tear off the sea: mist blown from breaking crests, and plumes thrown up beside low decks. */
export class SeaSpray {
  readonly group = new Group();
  private mist = new Particles({ max: 420, glow: false, gravity: 0.7, drag: 0.5, grow: [0.45, 2.2] });
  private drops = new Particles({ max: 420, glow: false, gravity: 13, drag: 0.35, grow: [1, 0.55] });
  private sea = { height: 0, pinch: 0 };
  private tries = 0;
  private untilPlume = 0.5;
  /** Share of full particle counts, from the quality level. */
  amount = 1;

  constructor(private track: Track, private swell: number) {
    this.group.add(this.mist.points, this.drops.points);
  }

  update(time: number, dt: number, camera: PerspectiveCamera, vehicle: Vehicle, bufferHeight: number) {
    if (dt > 0) {
      this.crests(time, dt, camera);
      this.untilPlume -= dt;
      if (this.untilPlume <= 0) this.untilPlume = this.plume(time, vehicle) ? 0.22 + Math.random() * 0.4 : 0.05;
    }
    for (const pool of [this.mist, this.drops]) {
      pool.setView(bufferHeight, camera.fov);
      pool.update(dt);
    }
  }

  private depth(x: number, z: number) {
    return dimensions.waterLevel - this.track.terrain(x, z);
  }

  private sealed(x: number, z: number) {
    const { main } = this.track;
    return main.roof[this.track.nearestTo(x, z)] > 0;
  }

  /** Looks at random spots of sea in view, and lets go of a little mist wherever a wave is breaking. */
  private crests(time: number, dt: number, camera: PerspectiveCamera) {
    const e = camera.matrixWorld.elements;
    const heading = Math.atan2(-e[10], -e[8]);
    for (this.tries += dt * 1500 * this.amount; this.tries >= 1; this.tries--) {
      const far = 9 + Math.random() ** 1.5 * 85;
      const angle = heading + spread() * 1.7;
      const x = camera.position.x + Math.cos(angle) * far;
      const z = camera.position.z + Math.sin(angle) * far;
      const depth = this.depth(x, z);
      if (depth < 0.25) continue;
      const { height, pinch } = seaAt(x, z, time, depth, this.swell, this.sea);
      const surf = depth < 1.3 && Math.random() < 0.07 * this.swell;
      if ((pinch < 0.62 && !surf) || this.sealed(x, z)) continue;
      const gust = 0.7 + Math.random() * 0.6;
      this.mist.emit(
        x, dimensions.waterLevel + height + 0.15, z,
        WIND.x * gust + spread(), (surf ? 0.5 : 1.1) + Math.random() * 0.9, WIND.z * gust + spread(),
        surf ? 0.7 : 1 + Math.random() * 0.9, surf ? 0.16 : 0.2, 0.9 + Math.random() * 0.8, FOAM,
      );
    }
  }

  /** A wave hitting the legs of a low deck somewhere ahead. Returns whether there was one. */
  private plume(time: number, vehicle: Vehicle) {
    const { main } = this.track;
    const i = main.wrap(Math.round((vehicle.s + 12 + Math.random() * 70) / main.step));
    if (!main.pier[i] || main.roof[i] || main.y[i] > dimensions.waterLevel + REACH) return false;
    const v = (Math.random() < 0.5 ? -1 : 1) * (main.half[i] + 1.3 + Math.random() * 0.9);
    const x = main.x[i] - main.dz[i] * v;
    const z = main.z[i] + main.dx[i] * v;
    const depth = this.depth(x, z);
    if (depth < 1.2) return false;
    const { height } = seaAt(x, z, time, depth, this.swell, this.sea);
    if (height < 0.12 * this.swell) return false;
    // Just enough to show over the edge of the deck.
    const up = Math.sqrt(2 * 13 * (main.y[i] - dimensions.waterLevel + 0.8 + Math.random() * 1.8));
    const out = Math.sign(v);
    const [ox, oz] = [-main.dz[i] * out, main.dx[i] * out];
    const y = dimensions.waterLevel + height;
    for (let k = 0; k < 34 * this.amount; k++) {
      const f = 0.45 + Math.random() * 0.6;
      const along = spread() * 5;
      this.drops.emit(
        x + main.dx[i] * along * 0.4, y, z + main.dz[i] * along * 0.4,
        ox * (0.6 + Math.random() * 1.6) + main.dx[i] * along * 0.5, up * f, oz * (0.6 + Math.random() * 1.6) + main.dz[i] * along * 0.5,
        0.16 + Math.random() * 0.26, 0.75, 0.9 + Math.random() * 0.5, FOAM,
      );
    }
    for (let k = 0; k < 9 * this.amount; k++) {
      this.mist.emit(x + spread() * 1.5, y + 0.3, z + spread() * 1.5, ox * 1.4 + spread() * 2, up * (0.35 + Math.random() * 0.45), oz * 1.4 + spread() * 2, 1.3 + Math.random(), 0.24, 0.9 + Math.random() * 0.7, FOAM);
    }
    return true;
  }
}
