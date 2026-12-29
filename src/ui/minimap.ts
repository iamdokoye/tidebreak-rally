import type { Race } from '../race/race';
import { PAINT } from '../race/roster';
import type { CoralRun } from '../track/coralRun';

/** The track from above, with every racer on it. */
export class Minimap {
  private context: CanvasRenderingContext2D;
  private road = document.createElement('canvas');
  private scale = 1;
  private left = 0;
  private top = 0;

  constructor(private canvas: HTMLCanvasElement, track: CoralRun) {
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
    this.road.width = canvas.width;
    this.road.height = canvas.height;
    const c = this.road.getContext('2d')!;
    c.lineCap = c.lineJoin = 'round';
    const line = (width: number, style: string, xs: Float32Array, zs: Float32Array, closed: boolean, dash: number[] = []) => {
      c.beginPath();
      xs.forEach((px, i) => c.lineTo(this.left + px * this.scale, this.top + zs[i] * this.scale));
      if (closed) c.closePath();
      c.lineWidth = width;
      c.strokeStyle = style;
      c.setLineDash(dash);
      c.stroke();
    };
    for (const { ribbon } of track.shortcuts) line(5, 'rgb(255 250 240 / 0.7)', ribbon.x, ribbon.z, false, [4, 8]);
    line(18, 'rgb(74 47 29 / 0.7)', x, z, true);
    line(10, '#fffaf0', x, z, true);
    const start = track.poseAt(0);
    c.setLineDash([]);
    c.lineWidth = 6;
    c.strokeStyle = '#e8543f';
    c.beginPath();
    for (const side of [-1, 1]) c.lineTo(this.left + start.x * this.scale - start.dz * 11 * side, this.top + start.z * this.scale + start.dx * 11 * side);
    c.stroke();
  }

  draw(race: Race, me: number) {
    const c = this.context;
    c.clearRect(0, 0, this.canvas.width, this.canvas.height);
    c.drawImage(this.road, 0, 0);
    // The player last, so they are always on top.
    for (const r of [...race.racers.filter((o) => o.id !== me), race.racers[me]]) {
      const { x, z } = r.vehicle.current.position;
      c.beginPath();
      c.arc(this.left + x * this.scale, this.top + z * this.scale, r.id === me ? 13 : r.player ? 11 : 8, 0, 7);
      c.fillStyle = PAINT[r.id];
      c.fill();
      c.lineWidth = r.id === me ? 5 : 3;
      c.strokeStyle = r.id === me ? '#fffaf0' : '#4a2f1d';
      c.stroke();
    }
  }
}
