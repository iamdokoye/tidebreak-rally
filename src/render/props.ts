import {
  BoxGeometry, BufferGeometry, CanvasTexture, CapsuleGeometry, CatmullRomCurve3, ConeGeometry, CylinderGeometry, IcosahedronGeometry,
  InstancedMesh, LatheGeometry, Matrix4, MeshBasicMaterial, PlaneGeometry, Quaternion, SphereGeometry, SRGBColorSpace, TorusGeometry, TubeGeometry,
  Vector2, Vector3, type Group, type Material, type PerspectiveCamera,
} from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import type { Place } from '../track/track';
import { lump, merge, paint } from './geometry';
import { palette } from './palette';
import type { Quality } from './quality';

const UP = new Vector3(0, 1, 0);
export const pipe = (points: [number, number, number][], radius: number, sides = 8, steps = 24) =>
  new TubeGeometry(new CatmullRomCurve3(points.map((p) => new Vector3(...p)), false, 'catmullrom', 0.2), steps, radius, sides);

/**
 * Many copies of one prop, drawn at two levels of detail. Which copy uses which
 * level is decided a few times a second from the camera position.
 */
export class PropField {
  readonly near: InstancedMesh;
  private far: InstancedMesh | null;
  private matrices: Matrix4[];
  private reach: number;

  /** `reach` is the draw distance, or a share of the quality level's when 1 or less. */
  constructor(private places: Place[], near: BufferGeometry, far: BufferGeometry | null, material: Material, options: { reach?: number; shadow?: boolean } = {}) {
    this.reach = options.reach ?? 1;
    this.near = new InstancedMesh(near, material, Math.max(places.length, 1));
    this.near.castShadow = options.shadow ?? true;
    this.near.receiveShadow = true;
    this.far = far && new InstancedMesh(far, material, Math.max(places.length, 1));
    for (const mesh of [this.near, this.far]) if (mesh) mesh.frustumCulled = false;
    const q = new Quaternion();
    this.matrices = places.map((p) =>
      new Matrix4().compose(new Vector3(p.x, p.y, p.z), q.setFromAxisAngle(UP, p.turn).clone(), new Vector3(p.scale, p.scale, p.scale)),
    );
  }

  addTo(group: Group) {
    group.add(this.near);
    if (this.far) group.add(this.far);
  }

  update(camera: PerspectiveCamera, forward: Vector3, quality: Quality, hidden: ReadonlySet<Place>) {
    const reach = this.reach <= 1 ? this.reach * quality.far : this.reach * Math.min(1, quality.far / 420);
    let near = 0;
    let far = 0;
    const { x, z } = camera.position;
    for (let i = 0; i < this.places.length; i++) {
      const p = this.places[i];
      if (hidden.has(p)) continue;
      const dx = p.x - x;
      const dz = p.z - z;
      const d = Math.hypot(dx, dz);
      // Keep a margin behind the camera, for shadows and quick turns.
      if (d > reach || (d > 30 && dx * forward.x + dz * forward.z < d * 0.25)) continue;
      if (!this.far || d < quality.near) this.near.setMatrixAt(near++, this.matrices[i]);
      else this.far.setMatrixAt(far++, this.matrices[i]);
    }
    this.near.count = near;
    this.near.instanceMatrix.needsUpdate = true;
    if (this.far) {
      this.far.count = far;
      this.far.instanceMatrix.needsUpdate = true;
    }
  }
}

export function palm(detailed: boolean): BufferGeometry {
  const parts: BufferGeometry[] = [];
  const top = new Vector3(1.1, 6.6, 0);
  const spine = new CatmullRomCurve3([new Vector3(0, -0.6, 0), new Vector3(0.15, 2, 0), new Vector3(0.5, 4.4, 0), top]);
  const rings = detailed ? 10 : 3;
  // Stacked rounded segments read as a toy palm trunk.
  for (let i = 0; i < rings; i++) {
    const at = spine.getPoint((i + 0.5) / rings);
    const r = 0.4 - (i / rings) * 0.18;
    const ring = new CylinderGeometry(r * 1.12, r * 0.86, (7.2 / rings) * 1.03, detailed ? 9 : 5);
    parts.push(paint(ring.translate(at.x, at.y, at.z), detailed && i % 2 ? palette.trunk : '#96633f'));
  }
  const leaves = detailed ? 9 : 6;
  for (let i = 0; i < leaves; i++) {
    const leaf = detailed ? new SphereGeometry(1, 9, 5) : new SphereGeometry(1, 5, 2);
    leaf.scale(1.7, 0.1, 0.52).translate(1.6, 0, 0);
    const p = leaf.attributes.position;
    for (let v = 0; v < p.count; v++) {
      const x = p.getX(v);
      p.setY(v, p.getY(v) + 0.55 * x - 0.27 * x * x - Math.abs(p.getZ(v)) * 0.35); // arch and fold
    }
    leaf.computeVertexNormals();
    leaf.rotateY((i / leaves) * Math.PI * 2 + (i % 2) * 0.15).scale(1, i % 2 ? 1 : 1.35, 1).translate(top.x, top.y + 0.1, top.z);
    parts.push(paint(leaf, i % 2 ? palette.leaf : palette.leafLight));
  }
  if (detailed) {
    for (const [x, z] of [[0.3, 0.2], [-0.25, 0.25], [0, -0.32]]) {
      parts.push(paint(new SphereGeometry(0.24, 8, 6).translate(top.x + x, top.y - 0.15, top.z + z), palette.trunk));
    }
  }
  return merge(parts);
}

export const rock = (detailed: boolean, tint: string = palette.rock) => paint(lump(new IcosahedronGeometry(1, detailed ? 4 : 1), 0.3, 1.6).scale(1, 0.85, 1), tint);

/** A beach hut whose curved roof is a solar sail. Faces -Z. */
export function hut(): BufferGeometry {
  const sail = new PlaneGeometry(8.4, 6.4, 12, 8).rotateX(-Math.PI / 2);
  const p = sail.attributes.position;
  for (let i = 0; i < p.count; i++) p.setY(i, 4.3 + 0.09 * p.getX(i) ** 2 - 0.05 * p.getZ(i) ** 2 + p.getZ(i) * -0.16);
  sail.computeVertexNormals();
  const under = sail.clone();
  under.setIndex([...under.index!.array].reverse());
  under.computeVertexNormals();
  const ribs = [-2.6, 0, 2.6].map((z) =>
    pipe([[-4.2, 4.38 + 0.09 * 17.6 - 0.05 * z * z - z * 0.16, z], [0, 4.36 - 0.05 * z * z - z * 0.16, z], [4.2, 4.38 + 0.09 * 17.6 - 0.05 * z * z - z * 0.16, z]], 0.07, 6, 14));
  return merge([
    paint(new CylinderGeometry(3.3, 3.5, 0.6, 24).translate(0, 0.1, 0), '#d9b487'),
    paint(new RoundedBoxGeometry(4.6, 2.7, 3.6, 4, 0.55).translate(0, 1.7, 0.3), palette.white),
    paint(new RoundedBoxGeometry(2.9, 1.1, 0.4, 3, 0.18).translate(-0.3, 2.0, -1.42), '#6b4a36'),
    paint(new RoundedBoxGeometry(3.3, 0.16, 0.8, 2, 0.07).translate(-0.3, 1.38, -1.7), palette.coral),
    paint(new RoundedBoxGeometry(0.9, 1.9, 0.2, 3, 0.09).translate(1.6, 1.3, -1.46), '#3f8f8a'),
    ...[[-3.6, -2.4], [3.6, -2.4], [-3.6, 2.6], [3.6, 2.6]].map(([x, z]) => paint(pipe([[x * 0.8, 0, z], [x * 0.95, 3, z], [x, 5.1 - z * 0.16, z]], 0.1, 7, 10), palette.trunk)),
    paint(sail, '#274f78'),
    paint(under, '#e8c79a'),
    ...ribs.map((r) => paint(r, palette.white)),
  ]);
}

export function crate(): BufferGeometry {
  const parts = [paint(new RoundedBoxGeometry(1, 1, 1, 2, 0.08).translate(0, 0.5, 0), '#c98f55')];
  for (const y of [0.1, 0.9]) parts.push(paint(new RoundedBoxGeometry(1.08, 0.14, 1.08, 2, 0.04).translate(0, y, 0), palette.white));
  parts.push(paint(new BoxGeometry(0.34, 0.34, 1.05).translate(0, 0.5, 0), palette.coral));
  return merge(parts);
}

export function grass(): BufferGeometry {
  const blades = [];
  for (let i = 0; i < 9; i++) {
    const a = i * 2.4;
    const lean = 0.18 + (i % 3) * 0.14;
    const blade = new ConeGeometry(0.055, 0.7 + (i % 4) * 0.16, 3).translate(0, 0.36, 0).rotateZ(-lean).translate(0.1, 0, 0).rotateY(a);
    blades.push(paint(blade, i % 3 ? palette.grass : '#c6c06a'));
  }
  return merge(blades);
}

export function shell(): BufferGeometry {
  const fan = new SphereGeometry(0.22, 12, 6, 0, Math.PI * 2, 0, Math.PI / 2).scale(1, 0.45, 0.85);
  const p = fan.attributes.position;
  for (let i = 0; i < p.count; i++) p.setY(i, p.getY(i) * (1 + 0.22 * Math.cos(Math.atan2(p.getZ(i), p.getX(i)) * 11)));
  fan.computeVertexNormals();
  return merge([paint(fan, '#ffd9cb'), paint(new SphereGeometry(0.06, 6, 5).translate(-0.2, 0.03, 0), palette.coral)]);
}

/** Leaning wooden post with rope wrapping. */
export const post = () =>
  merge([
    paint(new CylinderGeometry(0.11, 0.15, 1.5, 8).translate(0, 0.6, 0), palette.trunk),
    paint(new TorusGeometry(0.14, 0.05, 6, 12).rotateX(Math.PI / 2).translate(0, 1.05, 0), palette.white),
    paint(new CylinderGeometry(0.13, 0.11, 0.1, 8).translate(0, 1.38, 0), palette.coral),
  ]);

/** Tall feather flag. */
export function banner(tint: string): BufferGeometry {
  const cloth = new PlaneGeometry(1.15, 3.4, 4, 8).translate(0.6, 2.9, 0);
  const p = cloth.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i);
    const y = p.getY(i);
    p.setZ(i, Math.sin(x * 4 + y) * 0.1);
    if (y > 3.9) p.setX(i, x * (1 - (y - 3.9) * 0.6));
  }
  cloth.computeVertexNormals();
  const painted = paint(cloth.toNonIndexed(), tint);
  const { position, color: tints } = painted.attributes;
  for (let i = 0; i < position.count; i += 3) {
    const middle = (position.getX(i) + position.getX(i + 1) + position.getX(i + 2)) / 3;
    if (middle < 0.32) for (let k = 0; k < 3; k++) tints.setXYZ(i + k, 0.96, 0.9, 0.8); // pale band by the pole
  }
  return merge([painted, paint(pipe([[0, 0, 0], [0, 2.5, 0], [0.12, 4.4, 0], [0.7, 4.95, 0]], 0.045, 6, 12), palette.metal)]);
}

export const buoy = () =>
  merge([
    paint(new CapsuleGeometry(0.4, 0.45, 5, 16), palette.white),
    paint(new CylinderGeometry(0.3, 0.2, 0.2, 14).translate(0, -0.6, 0), palette.metal),
    paint(new CylinderGeometry(0.05, 0.05, 0.4, 6).translate(0, 0.78, 0), palette.metal),
    paint(new SphereGeometry(0.1, 8, 6).translate(0, 1.0, 0), palette.white),
  ]);
export const buoyGlow = () =>
  merge([new TorusGeometry(0.43, 0.07, 6, 20).rotateX(Math.PI / 2), new TorusGeometry(0.24, 0.05, 6, 16).rotateX(Math.PI / 2).translate(0, -0.68, 0)]);

/** Spectator drone: a round camera body with four ducted fans. Looks along -Z. */
export const drone = () =>
  merge([
    paint(new SphereGeometry(0.5, 16, 12).scale(1, 0.8, 1), palette.white),
    paint(new CylinderGeometry(0.24, 0.28, 0.24, 14).rotateX(Math.PI / 2).translate(0, 0, -0.46), palette.dark),
    paint(new TorusGeometry(0.5, 0.06, 6, 20).rotateX(Math.PI / 2), palette.coral),
    ...[[-1, -1], [1, -1], [-1, 1], [1, 1]].flatMap(([x, z]) => [
      paint(pipe([[0, 0, 0], [x * 0.75, 0.1, z * 0.75]], 0.05, 6, 3), palette.metal),
      paint(new TorusGeometry(0.33, 0.07, 6, 16).rotateX(Math.PI / 2).translate(x * 0.8, 0.12, z * 0.8), palette.white),
    ]),
  ]);
export const droneGlow = () =>
  merge([
    new SphereGeometry(0.15, 10, 8).translate(0, 0, -0.55),
    ...[[-1, -1], [1, -1], [-1, 1], [1, 1]].map(([x, z]) => new CylinderGeometry(0.24, 0.24, 0.02, 14).translate(x * 0.8, 0.1, z * 0.8)),
  ]);

export function turbine() {
  const tower = new LatheGeometry([[1.8, -4], [1.7, 0], [1.1, 1.5], [0.8, 14], [0.6, 26], [0, 26]].map(([x, y]) => new Vector2(x, y)), 14);
  const blade = (i: number) =>
    new SphereGeometry(1, 8, 6).scale(0.55, 6.2, 0.16).translate(0, 6.4, 0).rotateY(0.35).rotateZ((i / 3) * Math.PI * 2);
  return {
    tower: merge([
      paint(tower, palette.white),
      paint(new TorusGeometry(2.6, 0.6, 8, 24).rotateX(Math.PI / 2).translate(0, 0.2, 0), palette.coral),
      paint(new CapsuleGeometry(0.9, 2, 6, 12).rotateX(Math.PI / 2).translate(0, 26, 0.4), palette.metal),
    ]),
    rotor: merge([0, 1, 2].map((i) => paint(blade(i), palette.white)).concat(paint(new SphereGeometry(1, 12, 8), palette.coral))),
  };
}

export function sign(text: string, width: number, height: number, background: string, ink = '#fffaf0') {
  const canvas = document.createElement('canvas');
  canvas.height = 128;
  canvas.width = Math.round((128 * width) / height);
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = background;
  ctx.fillRect(0, 0, canvas.width, 128);
  ctx.fillStyle = ink;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  let size = 88;
  const font = () => (ctx.font = `800 ${size}px ui-rounded, "SF Pro Rounded", system-ui, sans-serif`);
  font();
  while (ctx.measureText(text).width > canvas.width - 50 && size > 20) {
    size -= 4;
    font();
  }
  ctx.fillText(text, canvas.width / 2, 68);
  const map = new CanvasTexture(canvas);
  map.colorSpace = SRGBColorSpace;
  map.anisotropy = 4;
  return new MeshBasicMaterial({ map });
}
