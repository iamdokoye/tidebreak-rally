import { Group, InstancedMesh, Matrix4, Quaternion, Vector3, type BufferGeometry, type Material } from 'three';
import type { Loose, Piece } from '../effects/loose';
import type { Breakage } from '../race/breakage';
import { BREAKS } from '../track/breakables';
import type { Place, Track } from '../track/track';

const UP = new Vector3(0, 1, 0);
const ROOM = 16;
const GROW = 0.5;
/** How long something knocked away lies there before it shrinks out of sight. */
const LIE = 3.2;
/** Longer when it is a rigid body, so there is time to run into it again. */
const LIE_LOOSE = 9;

type Style = 'tumble' | 'fall' | 'burst' | 'leap';
const STYLE: Record<string, Style> = { palm: 'fall', trunk: 'fall', pine: 'fall', lamp: 'fall', rock: 'burst', columns: 'burst', crystal: 'burst', hut: 'burst', crate: 'burst', pots: 'burst', stall: 'burst', fan0: 'leap', fan1: 'leap', fan2: 'leap' };

interface Wreck {
  k: number;
  kind: string;
  style: Style;
  place: Place;
  /** Its middle, for things that tumble. */
  at: Vector3;
  v: Vector3;
  axis: Vector3;
  spin: number;
  turn: Quaternion;
  angle: number;
  middle: number;
  /** Moved by Rapier, once that has loaded. */
  piece: Piece | null;
}

/** Things knocked over: they fly, fall or jump aside, lie there, and later grow back where they stood. */
export class Wrecks {
  readonly group = new Group();
  /** Places whose usual copy must not be drawn. */
  readonly hidden = new Set<Place>();
  private meshes = new Map<string, InstancedMesh>();
  private wrecks: Wreck[] = [];
  private m = new Matrix4();
  private q = new Quaternion();
  private p = new Vector3();
  private s = new Vector3();

  constructor(private track: Track, private loose: Loose) {}

  /** The model to use, shared with the ones left standing. */
  model(kind: string, geometry: BufferGeometry, material: Material) {
    const mesh = new InstancedMesh(geometry, material, ROOM);
    mesh.castShadow = mesh.receiveShadow = true;
    mesh.frustumCulled = false;
    mesh.count = 0;
    mesh.visible = false;
    this.meshes.set(kind, mesh);
    this.group.add(mesh);
  }

  /** `from` is where the car was. */
  smash(k: number, v: Vector3, from: { x: number; z: number }) {
    const { kind, place, tall, radius, mover, tough } = this.track.breakables[k];
    if (mover) return;
    const middle = tall * 0.45;
    const speed = Math.hypot(v.x, v.z);
    const side = Math.random() - 0.5;
    const push = 0.75 + Math.random() * 0.4;
    this.wrecks = this.wrecks.filter((w) => w.k !== k || this.release(w));
    this.wrecks.push({
      k, kind, style: STYLE[kind] ?? 'tumble', place, middle, angle: 0, piece: null,
      at: new Vector3(place.x, place.y + middle, place.z),
      v: new Vector3(v.x * push - v.z * side * 0.7, 2.5 + speed * (0.1 + Math.random() * 0.1), v.z * push + v.x * side * 0.7),
      // Falls or rolls the way it was pushed.
      axis: new Vector3(v.z, 0, -v.x).normalize(),
      spin: 1.4 + speed * (0.12 + Math.random() * 0.1),
      turn: new Quaternion().setFromAxisAngle(UP, place.turn),
    });
    // Tall things come down to the side of whoever drove through, not across the view ahead.
    if (tough && STYLE[kind] === 'fall') {
      const aside = (place.z - from.z) * v.x - (place.x - from.x) * v.z >= 0 ? 1 : -1;
      const wreck = this.wrecks[this.wrecks.length - 1];
      wreck.axis.applyAxisAngle(UP, -aside * 1.1);
    }
    // People dive out of its path, to whichever side they were on.
    const wreck = this.wrecks[this.wrecks.length - 1];
    if (wreck.style === 'leap') wreck.v.set(-v.z, 0, v.x).normalize().multiplyScalar(((place.z - from.z) * v.x - (place.x - from.x) * v.z >= 0 ? 1 : -1) * 2.8);
    if (wreck.style === 'tumble') {
      wreck.piece = this.loose.add({
        drum: { half: tall * 0.45, radius: Math.min(radius, tall * 0.7, 0.9) },
        at: wreck.at, v: wreck.v, turn: wreck.turn, spin: this.p.copy(wreck.axis).multiplyScalar(wreck.spin), bounce: 0.25,
      });
    }
    this.hidden.add(place);
  }

  /** Always false, for use while filtering. */
  private release(w: Wreck) {
    if (w.piece) this.loose.remove(w.piece);
    w.piece = null;
    return false;
  }

  /** Returns whether something is standing again, so its usual copy can be drawn. */
  update(dt: number, breakage: Breakage) {
    const count = new Map<string, number>();
    const before = this.wrecks.length;
    this.wrecks = this.wrecks.filter((w) => {
      const t = breakage.since(w.k);
      if (t < 0) this.hidden.delete(w.place);
      else if (this.pose(w, t, dt)) {
        const n = count.get(w.kind) ?? 0;
        if (n < ROOM) {
          this.meshes.get(w.kind)?.setMatrixAt(n, this.m);
          count.set(w.kind, n + 1);
        }
      }
      return t >= 0 || this.release(w);
    });
    for (const [kind, mesh] of this.meshes) {
      mesh.count = count.get(kind) ?? 0;
      mesh.visible = mesh.count > 0;
      if (mesh.visible) mesh.instanceMatrix.needsUpdate = true;
    }
    return this.wrecks.length < before;
  }

  /** Leaves the pose in `m`. False when there is nothing to draw just now. */
  private pose(w: Wreck, t: number, dt: number): boolean {
    const { place } = w;
    const left = BREAKS[w.kind].back - t;
    if (w.style === 'leap') {
      // Away from the car's path and, once it is quiet, back again.
      const k = Math.min(1, t / 0.32, left / 0.45);
      const out = k * (2 - k);
      this.p.set(place.x + w.v.x * out, place.y + Math.sin(k * Math.PI) * 0.9, place.z + w.v.z * out);
      this.m.compose(this.p, w.turn, this.s.setScalar(place.scale));
      return true;
    }
    if (left < GROW) {
      this.release(w);
      const k = 1 - left / GROW;
      this.m.compose(this.p.set(place.x, place.y, place.z), this.q.setFromAxisAngle(UP, place.turn), this.s.setScalar(place.scale * Math.max(0.01, k * (1.6 - 0.6 * k))));
      return true;
    }
    const lie = w.piece ? LIE_LOOSE : LIE;
    if (w.style === 'burst' || t > lie + 0.4) return this.release(w);
    const size = place.scale * Math.min(1, Math.max(0.01, (lie + 0.4 - t) / 0.4));
    if (w.piece) {
      const { body } = w.piece;
      w.turn.copy(body.rotation());
      w.at.copy(body.translation());
      this.p.set(0, -w.middle, 0).applyQuaternion(w.turn).add(w.at);
      this.m.compose(this.p, w.turn, this.s.setScalar(size));
      return true;
    }
    if (w.style === 'fall') {
      w.spin += Math.sin(w.angle + 0.1) * 7 * dt;
      w.angle += w.spin * dt;
      if (w.angle > 1.5) {
        w.angle = 1.5;
        w.spin *= -0.25;
      }
      this.q.setFromAxisAngle(w.axis, w.angle).multiply(w.turn);
      this.m.compose(this.p.set(place.x, place.y + 0.15, place.z), this.q, this.s.setScalar(size));
      return true;
    }
    w.v.y -= 22 * dt;
    w.at.addScaledVector(w.v, dt);
    w.turn.premultiply(this.q.setFromAxisAngle(w.axis, w.spin * dt)).normalize();
    const floor = this.track.heightAt(w.at.x, w.at.z, w.at.y + 0.5) + w.middle * 0.7;
    if (w.at.y < floor) {
      w.at.y = floor;
      if (w.v.y < 0) {
        w.v.set(w.v.x * 0.65, w.v.y < -2 ? w.v.y * -0.35 : 0, w.v.z * 0.65);
        w.spin *= 0.65;
      }
    }
    this.p.set(0, -w.middle, 0).applyQuaternion(w.turn).add(w.at);
    this.m.compose(this.p, w.turn, this.s.setScalar(size));
    return true;
  }
}
