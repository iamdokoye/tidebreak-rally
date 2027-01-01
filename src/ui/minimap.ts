import type { Race } from '../race/race';
import { paintOf } from '../race/roster';
import { MODES } from '../race/rules';
import type { Track } from '../track/track';

/** The track from above, with every racer on it. */
export class Minimap {
  private context: CanvasRenderingContext2D;
  private road = document.createElement('canvas');
  /** Dashed lines for the shortcuts, apart so that they can be left out. */
  private cuts = document.createElement('canvas');
  private scale = 1;
  private left = 0;
  private top = 0;

  constructor(private canvas: HTMLCanvasElement, track: Track) {
    const pad = 14;
    canvas.width = 400;
    canvas.height = 280;
    this.context = canvas.getContext('2d')!;
    const { x, z } = track.main;
    const minX = Math.min(...x);
    const maxX = Math.max(...x);
    const minZ = Math.min(...z);
    const maxZ = Math.max(...z);
    this.scale = Math.min((canvas.width - pad * 2) / (maxX - minX), (canvas.height - pad * 2) / (maxZ - minZ));
    this.left = canvas.width / 2 - ((minX + maxX) / 2) * this.scale;
    this.top = canvas.height / 2 - ((minZ + maxZ) / 2) * this.scale;

    // The road never changes, so draw it once.
    const layer = (on: HTMLCanvasElement) => {
      on.width = canvas.width;
      on.height = canvas.height;
      const context = on.getContext('2d')!;
      context.lineCap = context.lineJoin = 'round';
      return context;
    };
    const c = layer(this.road);
    const line = (c: CanvasRenderingContext2D, width: number, style: string, xs: Float32Array, zs: Float32Array, closed: boolean, dash: number[] = []) => {
      c.beginPath();
      xs.forEach((px, i) => c.lineTo(this.left + px * this.scale, this.top + zs[i] * this.scale));
      if (closed) c.closePath();
      c.lineWidth = width;
      c.strokeStyle = style;
      c.setLineDash(dash);
      c.stroke();
    };
    const under = layer(this.cuts);
    for (const { ribbon } of track.shortcuts) line(under, 5, 'rgb(46 230 240 / 0.8)', ribbon.x, ribbon.z, false, [4, 8]);
    line(c, 20, 'rgb(18 15 36 / 0.8)', x, z, true);
    line(c, 8, '#f6f3ff', x, z, true);
    const start = track.poseAt(0);
    c.setLineDash([]);
    c.lineWidth = 6;
    c.strokeStyle = '#ff6a3c';
    c.beginPath();
    for (const side of [-1, 1]) c.lineTo(this.left + start.x * this.scale - start.dz * 11 * side, this.top + start.z * this.scale + start.dx * 11 * side);
    c.stroke();
  }

  draw(race: Race, me: number, stage = false) {
    const c = this.context;
    c.clearRect(0, 0, this.canvas.width, this.canvas.height);
    // Shown on Easy, and with no computer drivers, but never in a championship stage. Otherwise they are yours to find: nothing on the track points them out.
    if (!stage && (race.rules.level === 'easy' || !MODES[race.rules.mode].computers)) c.drawImage(this.cuts, 0, 0);
    c.drawImage(this.road, 0, 0);
    // The player last, so they are always on top.
    for (const r of [...race.racers.filter((o) => o.id !== me && !o.out && o.knockLeft <= 0), race.racers[me]]) {
      if (r.knockLeft > 0) continue;
      const { x, z } = r.vehicle.current.position;
      c.beginPath();
      c.arc(this.left + x * this.scale, this.top + z * this.scale, r.id === me ? 13 : r.player ? 11 : 8, 0, 7);
      c.fillStyle = paintOf(r);
      c.fill();
      c.lineWidth = r.id === me ? 5 : 3;
      c.strokeStyle = r.id === me ? '#ffffff' : '#120f24';
      c.stroke();
    }
  }
}
