import { Mesh, PlaneGeometry, ShaderMaterial } from 'three';
import { damp } from '../core/math';
import { additive } from '../render/scenery';

/** Light streaks racing in from the screen edges while boosting. Drawn in the scene, so every quality level has them. */
export class SpeedStreaks {
  readonly mesh: Mesh<PlaneGeometry, ShaderMaterial>;
  private level = 0;

  constructor() {
    const material = new ShaderMaterial({
      ...additive,
      depthTest: false,
      uniforms: { time: { value: 0 }, amount: { value: 0 }, aspect: { value: 1 } },
      vertexShader: /* glsl */ `varying vec2 vAt; void main() { vAt = position.xy; gl_Position = vec4(position.xy, 0.0, 1.0); }`,
      fragmentShader: /* glsl */ `
        uniform float time, amount, aspect;
        varying vec2 vAt;
        float hash(float n) { return fract(sin(n * 91.7) * 4375.5); }
        void main() {
          vec2 p = vAt * vec2(aspect, 1.0) - vec2(0.0, -0.1);
          float r = length(p);
          float a = atan(p.y, p.x) * 22.0;
          float id = floor(a);
          float across = abs(fract(a) - 0.5);
          float speed = 1.4 + hash(id) * 1.6;
          float along = fract(r * 0.55 - time * speed + hash(id + 7.0));
          float line = smoothstep(0.09, 0.0, across) * smoothstep(0.55, 1.0, along) * step(0.45, hash(id + 3.0));
          gl_FragColor = vec4(vec3(1.0, 0.95, 0.85) * line * smoothstep(0.55, 1.25, r) * amount * 0.4, 1.0);
        }`,
    });
    this.mesh = new Mesh(new PlaneGeometry(2, 2), material);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 100;
  }

  update(time: number, dt: number, boosting: boolean, aspect: number, reduced: boolean) {
    this.level += ((boosting ? (reduced ? 0.35 : 1) : 0) - this.level) * damp(boosting ? 8 : 4, dt);
    this.mesh.visible = this.level > 0.02;
    const u = this.mesh.material.uniforms;
    u.time.value = time % 100;
    u.amount.value = this.level;
    u.aspect.value = aspect;
  }
}

/** Gentle camera shake: decaying noise, never a hard cut. */
export class Shake {
  private power = 0;
  private time = 0;
  x = 0;
  y = 0;
  roll = 0;

  add(amount: number) {
    this.power = Math.min(1, Math.max(this.power, amount));
  }

  update(dt: number, scale: number) {
    this.time += dt;
    this.power *= Math.exp(-5.5 * dt);
    const k = this.power * this.power * scale;
    const t = this.time;
    this.x = (Math.sin(t * 47) + Math.sin(t * 71 + 1)) * 0.11 * k;
    this.y = (Math.sin(t * 53 + 2) + Math.sin(t * 83)) * 0.13 * k;
    this.roll = Math.sin(t * 41 + 4) * 0.018 * k;
  }
}
