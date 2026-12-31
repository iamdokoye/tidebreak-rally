import { glows } from '../render/materials';
import { BufferAttribute, BufferGeometry, DynamicDrawUsage, Points, ShaderMaterial, type Color } from 'three';

export interface ParticleLook {
  max: number;
  /** Crisp with a hot core, for sparks; otherwise soft and dusty. */
  glow: boolean;
  gravity: number;
  drag: number;
  /** Size at birth and death, as multiples of the emitted size. */
  grow: [number, number];
}

/** A fixed pool of camera-facing dots, drawn in one call. The oldest are reused first. */
export class Particles {
  readonly points: Points;
  private position: Float32Array;
  private look: Float32Array; // size, opacity
  private colors: Float32Array;
  private velocity: Float32Array;
  private born: Float32Array; // size, opacity
  private age: Float32Array;
  private life: Float32Array;
  private next = 0;
  private alive = 0;
  private material: ShaderMaterial;

  constructor(private style: ParticleLook) {
    const n = style.max;
    this.position = new Float32Array(n * 3);
    this.look = new Float32Array(n * 2);
    this.colors = new Float32Array(n * 3);
    this.velocity = new Float32Array(n * 3);
    this.born = new Float32Array(n * 2);
    this.age = new Float32Array(n).fill(1);
    this.life = new Float32Array(n).fill(1);
    const geometry = new BufferGeometry();
    geometry.setAttribute('position', new BufferAttribute(this.position, 3).setUsage(DynamicDrawUsage));
    geometry.setAttribute('look', new BufferAttribute(this.look, 2).setUsage(DynamicDrawUsage));
    geometry.setAttribute('tint', new BufferAttribute(this.colors, 3).setUsage(DynamicDrawUsage));
    this.material = new ShaderMaterial({
      transparent: true,
      depthWrite: false,
      uniforms: { scale: { value: 1 } },
      vertexShader: /* glsl */ `
        attribute vec2 look;
        attribute vec3 tint;
        uniform float scale;
        varying float vOpacity;
        varying vec3 vTint;
        void main() {
          vec4 view = modelViewMatrix * vec4(position, 1.0);
          vTint = tint;
          vOpacity = look.y * smoothstep(0.8, 3.0, -view.z);
          gl_PointSize = look.x * scale / max(-view.z, 0.1);
          gl_Position = projectionMatrix * view;
          // Test depth as if slightly nearer, so puffs are not sliced off where they meet the sand.
          vec4 nearer = projectionMatrix * vec4(view.xy, view.z + min(${style.glow ? '0.3' : '1.5'}, -view.z * 0.4), 1.0);
          gl_Position.z = nearer.z / nearer.w * gl_Position.w;
        }`,
      fragmentShader: /* glsl */ `
        varying float vOpacity;
        varying vec3 vTint;
        void main() {
          float r = length(gl_PointCoord * 2.0 - 1.0);
          float a = smoothstep(1.0, ${style.glow ? '0.6' : '0.25'}, r) * vOpacity;
          if (a < 0.004) discard;
          ${style.glow ? 'vec3 c = mix(vTint * 1.7, vec3(1.6), smoothstep(0.4, 0.0, r) * 0.75);' : 'vec3 c = vTint * (1.14 - gl_PointCoord.y * gl_PointCoord.y * 0.5);'}
          gl_FragColor = vec4(c, a);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    });
    this.points = new Points(geometry, this.material);
    this.points.frustumCulled = false;
    this.points.renderOrder = style.glow ? 4 : 3;
    if (style.glow) glows(this.points);
  }

  /** Dots are sized in pixels, so they need the drawing-buffer height and lens. */
  setView(bufferHeight: number, fovDegrees: number) {
    this.material.uniforms.scale.value = bufferHeight / (2 * Math.tan((fovDegrees * Math.PI) / 360));
  }

  emit(x: number, y: number, z: number, vx: number, vy: number, vz: number, size: number, opacity: number, life: number, tint: Color) {
    const i = this.next;
    this.next = (this.next + 1) % this.style.max;
    // Written one by one: this runs hundreds of times a second and must not make garbage.
    const a = i * 3;
    this.position[a] = x;
    this.position[a + 1] = y;
    this.position[a + 2] = z;
    this.velocity[a] = vx;
    this.velocity[a + 1] = vy;
    this.velocity[a + 2] = vz;
    this.colors[a] = tint.r;
    this.colors[a + 1] = tint.g;
    this.colors[a + 2] = tint.b;
    this.born[i * 2] = size;
    this.born[i * 2 + 1] = opacity;
    this.alive = Math.max(this.alive, i + 1);
    this.age[i] = 0;
    this.life[i] = life;
  }

  update(dt: number) {
    const { max, gravity, drag, grow, glow } = this.style;
    const slow = Math.exp(-drag * dt);
    let last = 0;
    for (let i = 0; i < Math.min(max, this.alive); i++) {
      if (this.age[i] >= this.life[i]) {
        this.look[i * 2 + 1] = 0;
        continue;
      }
      last = i + 1;
      this.age[i] += dt;
      const k = Math.min(1, this.age[i] / this.life[i]);
      this.velocity[i * 3 + 1] -= gravity * dt;
      for (let a = 0; a < 3; a++) {
        this.velocity[i * 3 + a] *= slow;
        this.position[i * 3 + a] += this.velocity[i * 3 + a] * dt;
      }
      this.look[i * 2] = this.born[i * 2] * (grow[0] + (grow[1] - grow[0]) * Math.sqrt(k));
      this.look[i * 2 + 1] = this.born[i * 2 + 1] * (glow ? 1 - k ** 4 : (1 - k) * Math.min(1, k * 8));
    }
    const idle = last === 0 && this.alive === 0;
    this.alive = last;
    this.points.visible = last > 0;
    this.points.geometry.setDrawRange(0, last);
    if (idle) return;
    for (const name of ['position', 'look', 'tint']) this.points.geometry.attributes[name].needsUpdate = true;
  }
}
