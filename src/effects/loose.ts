import type { RigidBody, World } from '@dimforge/rapier3d-compat';
import { Quaternion, Vector3 } from 'three';
import { dimensions } from '../config';
import { clamp } from '../core/math';
import { seaAt } from '../render/waves';
import type { Ribbon } from '../track/ribbon';
import type { Track } from '../track/track';

type Rapier = typeof import('@dimforge/rapier3d-compat');

const GROUND = 1;
const CARS = 2;
const LOOSE = 4;
const groups = (is: number, meets: number) => (is << 16) | meets;
/** Newly broken things pass through cars and each other this long (s), or they would burst apart where they overlap. */
const FREE = 0.22;
const GRAVITY = 24;
/** A car that moves further than this (m) in a frame was put back, not driven. */
const JUMP = 9;
/** A gap (m) kept round loose things. Without it a flat side sliding over the road's triangles sticks, and cars drive through it. */
const SKIN = 0.03;

let engine: Promise<Rapier | null> | null = null;
/** Rapier is a large download, so it is only fetched once something needs it. */
const fetchEngine = () => (engine ??= import('@dimforge/rapier3d-compat').then(async (rapier) => (await rapier.init(), rapier)).catch((e) => {
  console.warn('Loose things will move more simply:', e);
  engine = null;
  return null;
}));

export interface Thing {
  /** Half extents of a box, or a cylinder standing up. */
  box?: [x: number, y: number, z: number];
  drum?: { half: number; radius: number };
  at: Vector3;
  v: Vector3;
  spin: Vector3;
  turn?: Quaternion;
  bounce?: number;
}

export interface Piece {
  body: RigidBody;
  age: number;
}

/**
 * Rapier's world of loose things on one track: debris, barrels, drums. They land on the real road, land and rocks,
 * pile up, float, and are shoved about by cars. Nothing here ever moves a car: a race has to replay the same
 * on every player's machine, and these are only for show.
 */
export class Loose {
  private rapier: Rapier | null = null;
  private world: World | null = null;
  private cars: RigidBody[] = [];
  private count = 0;
  private pieces = new Set<Piece>();
  /** The cars have moved while nothing was loose, so they are put in place and not swept there. */
  private stale = true;
  /** What a Tide surge can smash out of the way. */
  private tough: { k: number; collider: ReturnType<World['createCollider']> }[] = [];
  private gone = false;
  private sea = { height: 0, pinch: 0 };
  private loading: Promise<void> | null = null;

  constructor(private track: Track, private swell: number) {}

  /** Until this is done, and if it fails, `add` returns null and things move the simple way. */
  load() {
    return (this.loading ??= fetchEngine().then((rapier) => {
      if (!rapier) this.loading = null;
      else if (!this.gone) this.build(rapier);
    }));
  }

  get ready() {
    return !!this.world;
  }

  get size() {
    return this.pieces.size;
  }

  private build(rapier: Rapier) {
    this.rapier = rapier;
    const world = (this.world = new rapier.World({ x: 0, y: -GRAVITY, z: 0 }));
    const { track } = this;
    const { bounds, cols, rows, heights } = track;
    const fixed = (desc: InstanceType<Rapier['ColliderDesc']>) => world.createCollider(desc.setCollisionGroups(groups(GROUND, LOOSE)).setFriction(0.9));
    const field = new Float32Array(cols * rows);
    for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) field[c * rows + r] = heights[r * cols + c];
    const size = { x: (cols - 1) * bounds.cell, y: 1, z: (rows - 1) * bounds.cell };
    // Otherwise things sliding along catch on the seams between triangles.
    fixed(rapier.ColliderDesc.heightfield(rows - 1, cols - 1, field, size, rapier.HeightFieldFlags.FIX_INTERNAL_EDGES).setTranslation(bounds.minX + size.x / 2, 0, bounds.minZ + size.z / 2));
    for (const ribbon of track.ribbons) {
      const { points, faces } = roadMesh(track, ribbon);
      fixed(rapier.ColliderDesc.trimesh(points, faces, rapier.TriMeshFlags.FIX_INTERNAL_EDGES));
    }
    for (const o of track.obstacles) {
      const base = track.terrain(o.x, o.z) - 1;
      const half = Math.max(0.2, (o.top - base) / 2);
      const desc = o.box ? rapier.ColliderDesc.cuboid(o.box.x, half, o.box.z) : rapier.ColliderDesc.cylinder(half, o.radius);
      if (o.box) {
        const turn = Math.atan2(o.box.sin, o.box.cos);
        desc.setRotation({ x: 0, y: Math.sin(turn / 2), z: 0, w: Math.cos(turn / 2) });
      }
      const collider = fixed(desc.setTranslation(o.x, base + half, o.z));
      if (o.k !== undefined) this.tough.push({ k: o.k, collider });
    }
    this.setCars(this.count);
  }

  /** How many cars there are to be shoved by. */
  setCars(count: number) {
    this.count = count;
    this.stale = true;
    const { world, rapier } = this;
    if (!world || !rapier) return;
    for (const body of this.cars) world.removeRigidBody(body);
    const { x, z, top } = dimensions.body;
    const bottom = -0.5; // down to the axles, so low things are pushed and not run over
    this.cars = Array.from({ length: count }, () => {
      const body = world.createRigidBody(rapier.RigidBodyDesc.kinematicPositionBased().setTranslation(0, -500, 0));
      world.createCollider(rapier.ColliderDesc.cuboid(x + 0.2, (top - bottom) / 2, z).setTranslation(0, (top + bottom) / 2, 0).setCollisionGroups(groups(CARS, LOOSE)).setFriction(0.3), body);
      return body;
    });
  }

  add({ box, drum, at, v, spin, turn, bounce = 0.35 }: Thing): Piece | null {
    const { world, rapier } = this;
    if (!world || !rapier) return null;
    const desc = rapier.RigidBodyDesc.dynamic().setTranslation(at.x, at.y, at.z).setLinvel(v.x, v.y, v.z).setAngvel(spin).setLinearDamping(0.12).setAngularDamping(0.5);
    if (turn) desc.setRotation(turn);
    const body = world.createRigidBody(desc);
    const shape = box ? rapier.ColliderDesc.cuboid(...box) : rapier.ColliderDesc.cylinder(drum!.half, drum!.radius);
    world.createCollider(shape.setContactSkin(SKIN).setRestitution(bounce).setFriction(0.7).setCollisionGroups(groups(LOOSE, GROUND)), body);
    const piece = { body, age: 0 };
    this.pieces.add(piece);
    return piece;
  }

  remove(piece: Piece) {
    if (this.pieces.delete(piece)) this.world?.removeRigidBody(piece.body);
  }

  /** `cars` are where they are drawn; one that is null cannot be touched. */
  step(dt: number, time: number, cars: ({ position: Vector3; rotation: Quaternion } | null)[]) {
    const { world } = this;
    if (!world || dt <= 0) return;
    // Costs nothing while nothing is loose.
    if (this.pieces.size === 0) return void (this.stale = true);
    this.cars.forEach((body, i) => {
      const car = cars[i];
      const p = car?.position ?? NOWHERE;
      const was = body.translation();
      if (this.stale || Math.hypot(was.x - p.x, was.y - p.y, was.z - p.z) > JUMP) {
        body.setTranslation(p, false);
        if (car) body.setRotation(car.rotation, false);
      }
      body.setNextKinematicTranslation(p);
      if (car) body.setNextKinematicRotation(car.rotation);
    });
    this.stale = false;
    for (const { k, collider } of this.tough) if (collider.isEnabled() === this.track.isDown(k)) collider.setEnabled(!collider.isEnabled());
    for (const piece of this.pieces) {
      const before = piece.age;
      piece.age += dt;
      if (before < FREE && piece.age >= FREE) piece.body.collider(0).setCollisionGroups(groups(LOOSE, GROUND | CARS | LOOSE));
      if (!piece.body.isSleeping()) this.float(piece.body, dt, time);
    }
    world.timestep = Math.min(dt, 1 / 30);
    world.step();
  }

  private float(body: RigidBody, dt: number, time: number) {
    const p = body.translation();
    if (p.y > dimensions.waterLevel + 1.6) return;
    const depth = dimensions.waterLevel - this.track.terrain(p.x, p.z);
    if (depth < 0.2) return;
    const sunk = clamp(dimensions.waterLevel + seaAt(p.x, p.z, time, depth, this.swell, this.sea).height + 0.15 - p.y, 0, 0.6);
    if (sunk === 0) return;
    const v = body.linvel();
    const keep = Math.exp(-2.6 * dt);
    body.setLinvel({ x: v.x * keep, y: v.y * keep + sunk * GRAVITY * 3.4 * dt, z: v.z * keep }, true);
    const w = body.angvel();
    const calm = Math.exp(-1.8 * dt);
    body.setAngvel({ x: w.x * calm, y: w.y * calm, z: w.z * calm }, true);
  }

  dispose() {
    this.gone = true;
    this.pieces.clear();
    this.cars = [];
    this.tough = [];
    this.world?.free();
    this.world = null;
  }
}
const NOWHERE = new Vector3(0, -500, 0);

/** The road, its shoulders, and whatever walls or rails stand beside it. */
function roadMesh(track: Track, ribbon: Ribbon) {
  const points: number[] = [];
  const faces: number[] = [];
  const across = 7; // back of the left wall, shoulder, edge, middle, edge, shoulder, wall
  for (let i = 0; i < ribbon.count; i++) {
    const half = ribbon.half[i];
    const put = (v: number, y: number) => points.push(ribbon.x[i] - ribbon.dz[i] * v, y, ribbon.z[i] + ribbon.dx[i] * v);
    const wall = (side: 0 | 1) => (ribbon.rise[side][i] > 0.8 ? ribbon.rise[side][i] : ribbon.walls[i] ? 1.1 : 0);
    const shoulder = (v: number) => (ribbon.pier[i] ? ribbon.height(i, Math.sign(v) * half) : track.terrain(ribbon.x[i] - ribbon.dz[i] * v, ribbon.z[i] + ribbon.dx[i] * v));
    const [left, right] = [wall(0), wall(1)];
    put(-half - 0.35, ribbon.height(i, -half) + left);
    put(left || ribbon.pier[i] ? -half - 0.3 : -half - 3, left ? ribbon.height(i, -half) : shoulder(-half - 3));
    put(-half, ribbon.height(i, -half));
    put(0, ribbon.height(i, 0));
    put(half, ribbon.height(i, half));
    put(right || ribbon.pier[i] ? half + 0.3 : half + 3, right ? ribbon.height(i, half) : shoulder(half + 3));
    put(half + 0.35, ribbon.height(i, half) + right);
    const next = i + 1 < ribbon.count ? i + 1 : ribbon.closed ? 0 : -1;
    if (next < 0 || ribbon.isGap(i) || ribbon.isGap(next)) continue;
    for (let k = 0; k < across - 1; k++) {
      if ((k === 0 && !left) || (k === across - 2 && !right)) continue;
      const [a, b, c, d] = [i * across + k, i * across + k + 1, next * across + k, next * across + k + 1];
      // Facing up and in: from behind, a side with no wall lets things through.
      faces.push(a, b, c, b, d, c);
    }
  }
  return { points: new Float32Array(points), faces: new Uint32Array(faces) };
}
