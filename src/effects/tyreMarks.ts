import { BufferAttribute, BufferGeometry, Color, DynamicDrawUsage, Mesh, ShaderMaterial, Vector3 } from 'three';
import { config } from '../config';
import { clamp } from '../core/math';
import type { Vehicle } from '../physics/vehicle';
import { color } from '../render/palette';
import type { Theme } from '../render/themes';

const SEGMENTS = 5200;
/** Groove and the sand pushed up on either side of it. */
const WIDTH = 0.52;
const SPACING = 0.9;

interface Trail {
  wheel: number;
  active: boolean;
  last: Vector3;
  left: Vector3;
  right: Vector3;
  strength: number;
}

const HARD = ['metal', 'asphalt'];
const LIQUID = ['water', 'flood', 'lava'];

/** Grooves pressed into sand, and rubber laid on hard roads, by every buggy. The harder a tyre works, the darker its mark. They fade with age; the oldest are reused first. */
export class TyreMarks {
  readonly mesh: Mesh<BufferGeometry, ShaderMaterial>;
  private position = new Float32Array(SEGMENTS * 4 * 3);
  private born = new Float32Array(SEGMENTS * 4 * 2).fill(-1e6); // birth time, strength
  /** Which edge of the mark, and whether it is rubber (1) or a groove (0). */
  private look = new Float32Array(SEGMENTS * 4 * 2);
  private next = 0;
  private trails: Trail[][];
  private along = new Vector3();
  private across = new Vector3();
  private left = new Vector3();
  private right = new Vector3();

  constructor(private vehicles: Vehicle[], theme: Theme) {
    this.trails = vehicles.map(() => [2, 3].map((wheel) => ({ wheel, active: false, last: new Vector3(), left: new Vector3(), right: new Vector3(), strength: 0 })));
    const geometry = new BufferGeometry();
    geometry.setAttribute('position', new BufferAttribute(this.position, 3).setUsage(DynamicDrawUsage));
    geometry.setAttribute('born', new BufferAttribute(this.born, 2).setUsage(DynamicDrawUsage));
    for (let i = 0; i < SEGMENTS * 4; i++) this.look[i * 2] = i % 2 ? 1 : -1;
    geometry.setAttribute('look', new BufferAttribute(this.look, 2).setUsage(DynamicDrawUsage));
    const ground = color(theme.road.packed);
    const index = new Uint32Array(SEGMENTS * 6);
    for (let i = 0; i < SEGMENTS; i++) index.set([0, 1, 2, 1, 3, 2].map((k) => k + i * 4), i * 6);
    geometry.setIndex(new BufferAttribute(index, 1));
    this.mesh = new Mesh(
      geometry,
      new ShaderMaterial({
        transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4, side: 2,
        uniforms: { now: { value: 0 }, life: { value: 1 }, opacity: { value: 1 }, groove: { value: ground.clone().multiply(new Color(0.16, 0.085, 0.07)) }, ridge: { value: ground.clone().multiplyScalar(0.62) } },
        vertexShader: /* glsl */ `
          attribute vec2 born, look;
          varying vec2 vLook;
          uniform float now, life, opacity;
          varying float vOpacity;
          void main() {
            vLook = look;
            float age = clamp((now - born.x) / life, 0.0, 1.0);
            vOpacity = born.y * opacity * (1.0 - age) * (1.0 - age);
            // Faded marks collapse to nothing, so they cost no pixels.
            gl_Position = age >= 1.0 ? vec4(2.0, 2.0, 2.0, 1.0) : projectionMatrix * modelViewMatrix * vec4(position, 1.0);
          }`,
        fragmentShader: /* glsl */ `
          uniform vec3 groove, ridge;
          varying vec2 vLook;
          varying float vOpacity;
          void main() {
            float across = abs(vLook.x);
            // Sand: dark at the bottom, with pale rims thrown up beside it. Rubber: a flat dark band.
            float rim = smoothstep(0.66, 0.8, across) * (1.0 - vLook.y);
            float edge = 1.0 - smoothstep(mix(0.8, 0.5, vLook.y), mix(1.0, 0.72, vLook.y), across);
            vec3 c = mix(mix(groove, ridge, rim), vec3(0.018, 0.016, 0.02), vLook.y);
            gl_FragColor = vec4(c, vOpacity * edge * (1.0 - rim * 0.72));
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
      const slide = Math.max(clamp((Math.abs(vehicle.slipAngle) - 0.1) / 0.3, 0, 1), vehicle.driftAmount * 0.6);
      const hard = HARD.includes(vehicle.surface);
      const { cornering } = vehicle;
      // Rolling presses into sand by itself; tarmac only takes rubber from a tyre that is working.
      const rolling = hard ? 0.1 + Math.max(0, cornering - 0.3) * 0.75 : 0.5 + cornering * 0.35;
      const strength = speed > 4 && !LIQUID.includes(vehicle.surface) ? Math.max(slide, vehicle.braking ? 0.85 : 0, rolling) * (vehicle.surface === 'metal' ? 0.45 : 1) : 0;
      for (const trail of this.trails[n]) {
        const wheel = vehicle.wheels[trail.wheel];
        if (!wheel.grounded || strength < 0.05) {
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
        if (trail.active && moved < 3) this.write(trail.left, trail.right, left, right, trail.strength, strength, time, hard ? 1 : 0);
        trail.active = true;
        trail.strength = strength;
        trail.last.copy(at);
        trail.left.copy(left);
        trail.right.copy(right);
      }
    });
  }

  private write(a: Vector3, b: Vector3, c: Vector3, d: Vector3, from: number, to: number, time: number, rubber: number) {
    const i = this.next * 4;
    this.next = (this.next + 1) % SEGMENTS;
    a.toArray(this.position, i * 3);
    b.toArray(this.position, i * 3 + 3);
    c.toArray(this.position, i * 3 + 6);
    d.toArray(this.position, i * 3 + 9);
    for (let k = 0; k < 4; k++) {
      this.born[(i + k) * 2] = time;
      this.born[(i + k) * 2 + 1] = k < 2 ? from : to;
      this.look[(i + k) * 2 + 1] = rubber;
    }
    // Send only what is new to the graphics chip.
    for (const name of ['position', 'born', 'look']) {
      const attribute = this.mesh.geometry.attributes[name] as BufferAttribute;
      attribute.addUpdateRange(i * attribute.itemSize, 4 * attribute.itemSize);
      attribute.needsUpdate = true;
    }
  }
}
