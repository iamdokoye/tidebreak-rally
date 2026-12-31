import { BufferGeometry, Float32BufferAttribute, Mesh, MeshBasicMaterial, type PerspectiveCamera, type Vector3 } from 'three';
import { clamp } from '../core/math';
import { palette } from '../render/palette';

/** Four corners of a square, 2 wide. */
function corners() {
  const at: number[] = [];
  const bar = (x0: number, y0: number, x1: number, y1: number) => at.push(x0, y0, 0, x1, y0, 0, x1, y1, 0, x0, y0, 0, x1, y1, 0, x0, y1, 0);
  const [long, thick] = [0.42, 0.1];
  for (const x of [-1, 1]) {
    for (const y of [-1, 1]) {
      bar(x, y, x - x * long, y - y * thick);
      bar(x, y, x - x * thick, y - y * long);
    }
  }
  return new BufferGeometry().setAttribute('position', new Float32BufferAttribute(at, 3));
}

/** Brackets round the car an item would go for. Only shows what the rules have already decided. */
export class TargetMark {
  readonly mesh: Mesh<BufferGeometry, MeshBasicMaterial>;
  private shown = 0;
  private id = -1;
  /** 1 on a new target, closing in to 0. */
  private snap = 0;

  /** `size` keeps two marks on one car apart. */
  constructor(tint: string = palette.cyan, private size = 1) {
    this.mesh = new Mesh(corners(), new MeshBasicMaterial({ color: tint, side: 2, transparent: true, opacity: 0, depthTest: false, depthWrite: false, fog: false }));
    this.mesh.renderOrder = 90;
    this.mesh.visible = false;
    this.mesh.frustumCulled = false;
  }

  update(at: Vector3 | null, id: number, camera: PerspectiveCamera, dt: number, reduced: boolean) {
    const { mesh } = this;
    this.shown = clamp(this.shown + (at ? dt : -dt) / 0.12, 0, 1);
    mesh.visible = this.shown > 0;
    if (!at) {
      this.id = -1;
      return;
    }
    if (id !== this.id) [this.id, this.snap] = [id, reduced ? 0 : 1];
    this.snap = Math.max(0, this.snap - dt / 0.18);
    const far = at.distanceTo(camera.position);
    mesh.position.set(at.x, at.y + 0.35, at.z);
    mesh.quaternion.copy(camera.quaternion);
    // Hugs the car up close, and never gets too small to see.
    mesh.scale.setScalar(this.size * Math.max(1.55, far * 0.032) * (1 + this.snap * 0.7));
    mesh.material.opacity = this.shown * 0.85;
  }
}
