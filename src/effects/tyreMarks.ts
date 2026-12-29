import { BufferAttribute, BufferGeometry, DynamicDrawUsage, Mesh, ShaderMaterial, Vector3 } from 'three';
import { config } from '../config';
import { clamp } from '../core/math';
import type { Vehicle } from '../physics/vehicle';
import { color, palette } from '../render/palette';

const SEGMENTS = 2600;
const WIDTH = 0.34;
const SPACING = 0.45;

interface Trail {
  wheel: number;
  active: boolean;
  last: Vector3;
  left: Vector3;
  right: Vector3;
  strength: number;
}

/** Grooves left in the sand by every buggy. They fade with age; the oldest are reused first. */
export class TyreMarks {
  readonly mesh: Mesh<BufferGeometry, ShaderMaterial>;
  private position = new Float32Array(SEGMENTS * 4 * 3);
  private born = new Float32Array(SEGMENTS * 4 * 2).fill(-1e6); // birth time, strength
  private next = 0;
  private trails: Trail[][];
  private along = new Vector3();
  private across = new Vector3();
  private left = new Vector3();
  private right = new Vector3();

  constructor(private vehicles: Vehicle[]) {
    this.trails = vehicles.map(() => [2, 3].map((wheel) => ({ wheel, active: false, last: new Vector3(), left: new Vector3(), right: new Vector3(), strength: 0 })));
    const geometry = new BufferGeometry();
    geometry.setAttribute('position', new BufferAttribute(this.position, 3).setUsage(DynamicDrawUsage));
    geometry.setAttribute('born', new BufferAttribute(this.born, 2).setUsage(DynamicDrawUsage));
    const index = new Uint32Array(SEGMENTS * 6);
    for (let i = 0; i < SEGMENTS; i++) index.set([0, 1, 2, 1, 3, 2].map((k) => k + i * 4), i * 6);
    geometry.setIndex(new BufferAttribute(index, 1));
    this.mesh = new Mesh(
      geometry,
      new ShaderMaterial({
        transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4, side: 2,
        uniforms: { now: { value: 0 }, life: { value: 1 }, opacity: { value: 1 }, tint: { value: color(palette.tyreMark) } },
        vertexShader: /* glsl */ `
          attribute vec2 born;
          uniform float now, life, opacity;
          varying float vOpacity;
          void main() {
            float age = clamp((now - born.x) / life, 0.0, 1.0);
            vOpacity = born.y * opacity * (1.0 - age) * (1.0 - age);
            // Faded marks collapse to nothing, so they cost no pixels.
            gl_Position = age >= 1.0 ? vec4(2.0, 2.0, 2.0, 1.0) : projectionMatrix * modelViewMatrix * vec4(position, 1.0);
          }`,
        fragmentShader: /* glsl */ `
          uniform vec3 tint;
          varying float vOpacity;
          void main() {
            gl_FragColor = vec4(tint, vOpacity);
            #include <tonemapping_fragment>
            #include <colorspace_fragment>
          }`,
      }),
    );
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 2;
  }

  update(time: number) {
    const u = this.mesh.material.uniforms;
    u.now.value = time;
    u.life.value = config.effects.trackLife;
    u.opacity.value = config.effects.trackOpacity;
  }

  /** Called once per physics step, so marks are evenly spaced at any frame rate. */
  step(time: number) {
    this.vehicles.forEach((vehicle, n) => {
      const speed = vehicle.velocity.length();
      const slide = clamp((Math.abs(vehicle.slipAngle) - 0.1) / 0.3, 0, 1);
      const soft = vehicle.surface === 'metal' || vehicle.surface === 'water' || vehicle.surface === 'asphalt' ? 0 : 0.28; // rolling still presses into sand
      const strength = speed > 4 ? Math.max(slide, vehicle.braking ? 0.8 : 0, soft) * (vehicle.surface === 'metal' ? 0.4 : 1) : 0;
      for (const trail of this.trails[n]) {
        const wheel = vehicle.wheels[trail.wheel];
        if (!wheel.grounded || strength < 0.05 || vehicle.surface === 'water') {
          trail.active = false;
          continue;
        }
        const at = wheel.contact;
        const moved = trail.active ? at.distanceTo(trail.last) : Infinity;
        if (moved < SPACING) continue;
        this.along.copy(vehicle.velocity).normalize();
        this.across.crossVectors(this.along, wheel.normal).normalize().multiplyScalar(WIDTH / 2);
        const left = this.left.copy(at).addScaledVector(wheel.normal, 0.045).sub(this.across);
        const right = this.right.copy(left).addScaledVector(this.across, 2);
        if (trail.active && moved < 3) this.write(trail.left, trail.right, left, right, trail.strength, strength, time);
        trail.active = true;
        trail.strength = strength;
        trail.last.copy(at);
        trail.left.copy(left);
        trail.right.copy(right);
      }
    });
  }

  private write(a: Vector3, b: Vector3, c: Vector3, d: Vector3, from: number, to: number, time: number) {
    const i = this.next * 4;
    this.next = (this.next + 1) % SEGMENTS;
    a.toArray(this.position, i * 3);
    b.toArray(this.position, i * 3 + 3);
    c.toArray(this.position, i * 3 + 6);
    d.toArray(this.position, i * 3 + 9);
    for (let k = 0; k < 4; k++) {
      this.born[(i + k) * 2] = time;
      this.born[(i + k) * 2 + 1] = k < 2 ? from : to;
    }
    const { position, born } = this.mesh.geometry.attributes;
    position.needsUpdate = born.needsUpdate = true;
  }
}
