import { BufferAttribute, BufferGeometry, LineBasicMaterial, LineSegments, Vector3 } from 'three';
import type { Vehicle } from '../physics/vehicle';

/** Debug overlay: suspension rays, plus arrows for travel (blue) and nose direction (red). */
export class WheelRays {
  readonly lines: LineSegments;
  private position = new Float32Array(6 * 2 * 3);
  private colors = new Float32Array(6 * 2 * 3);
  private from = new Vector3();
  private to = new Vector3();

  constructor(private vehicle: Vehicle) {
    const geometry = new BufferGeometry();
    geometry.setAttribute('position', new BufferAttribute(this.position, 3));
    geometry.setAttribute('color', new BufferAttribute(this.colors, 3));
    this.lines = new LineSegments(geometry, new LineBasicMaterial({ vertexColors: true, depthTest: false, transparent: true }));
    this.lines.frustumCulled = false;
    this.lines.renderOrder = 10;
    this.lines.visible = false;
  }

  update() {
    if (!this.lines.visible) return;
    const { position, rotation } = this.vehicle.current;
    this.vehicle.wheels.forEach((wheel, i) => {
      this.from.copy(wheel.mount).applyQuaternion(rotation).add(position);
      if (wheel.grounded) this.to.copy(wheel.contact);
      else this.to.set(0, -1, 0).applyQuaternion(rotation).add(this.from);
      this.set(i, wheel.grounded ? [0, 1, 0.3] : [1, 0.8, 0]);
    });
    this.from.copy(position);
    this.to.copy(position).addScaledVector(this.vehicle.velocity, 0.15);
    this.set(4, [0.1, 0.4, 1]);
    this.to.set(0, 0, -4).applyQuaternion(rotation).add(position);
    this.set(5, [1, 0.15, 0.1]);
    this.lines.geometry.attributes.position.needsUpdate = true;
    this.lines.geometry.attributes.color.needsUpdate = true;
  }

  private set(i: number, rgb: number[]) {
    this.from.toArray(this.position, i * 6);
    this.to.toArray(this.position, i * 6 + 3);
    this.colors.set([...rgb, ...rgb], i * 6);
  }
}
