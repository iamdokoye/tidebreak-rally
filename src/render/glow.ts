import {
  AdditiveBlending, DepthTexture, HalfFloatType, LinearFilter, Mesh, OrthographicCamera, PlaneGeometry, Scene, ShaderMaterial,
  Vector2, WebGLRenderTarget, type PerspectiveCamera, type WebGLRenderer,
} from 'three';
import { config } from '../config';
import { GLOW_LAYER } from './materials';

const LEVELS = 5;
const vertexShader = /* glsl */ `varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`;

/**
 * Draws the scene in high range, draws the glowing parts again on their own
 * (behind the same depth), blurs only those, and combines the two. Bright sand
 * and sky are never in the glow buffer, so they can never bloom.
 */
export class GlowPipeline {
  /** Heat shimmer: screen centre and strength. */
  readonly heat = { x: 0.5, y: 0.4, amount: 0 };
  private main!: WebGLRenderTarget;
  get target() {
    return this.main;
  }
  private glow!: WebGLRenderTarget;
  private mips: WebGLRenderTarget[] = [];
  private flat = new Scene();
  private quad = new Mesh(new PlaneGeometry(2, 2));
  private lens = new OrthographicCamera();
  private down = new ShaderMaterial({
    depthTest: false, depthWrite: false, vertexShader,
    uniforms: { source: { value: null }, texel: { value: new Vector2() } },
    fragmentShader: /* glsl */ `
      uniform sampler2D source; uniform vec2 texel; varying vec2 vUv;
      void main() {
        vec4 c = texture2D(source, vUv) * 4.0;
        c += texture2D(source, vUv + texel) + texture2D(source, vUv - texel);
        c += texture2D(source, vUv + texel * vec2(1.0, -1.0)) + texture2D(source, vUv + texel * vec2(-1.0, 1.0));
        gl_FragColor = min(c / 8.0, vec4(8.0));
      }`,
  });
  private up = new ShaderMaterial({
    depthTest: false, depthWrite: false, transparent: true, blending: AdditiveBlending, vertexShader,
    uniforms: { source: { value: null }, texel: { value: new Vector2() } },
    fragmentShader: /* glsl */ `
      uniform sampler2D source; uniform vec2 texel; varying vec2 vUv;
      void main() {
        vec3 c = vec3(0.0);
        for (int x = -1; x <= 1; x++) for (int y = -1; y <= 1; y++)
          c += texture2D(source, vUv + vec2(x, y) * texel).rgb * (x == 0 ? 2.0 : 1.0) * (y == 0 ? 2.0 : 1.0);
        gl_FragColor = vec4(c / 16.0, 1.0);
      }`,
  });
  private combine = new ShaderMaterial({
    depthTest: false, depthWrite: false, vertexShader,
    uniforms: {
      scene: { value: null }, glow: { value: null }, strength: { value: 0 }, saturation: { value: 1 },
      heat: { value: new Vector2() }, heatAmount: { value: 0 }, time: { value: 0 }, aspect: { value: 1 }, texel: { value: new Vector2() }, smoothing: { value: 0 },
    },
    fragmentShader: /* glsl */ `
      uniform sampler2D scene, glow;
      uniform float strength, saturation, heatAmount, time, aspect;
      uniform vec2 heat, texel;
      uniform float smoothing;
      float light(vec3 c) {
        float l = dot(c, vec3(0.299, 0.587, 0.114));
        return l / (1.0 + l);
      }
      // Finds edges from the brightness of the corners, then blurs along them. Far cheaper than multisampling.
      vec3 smoothed(vec2 uv) {
        vec3 middle = texture2D(scene, uv).rgb;
        if (smoothing < 0.5) return middle;
        float m = light(middle);
        float nw = light(texture2D(scene, uv + vec2(-0.5, -0.5) * texel * 1.6).rgb);
        float ne = light(texture2D(scene, uv + vec2(0.5, -0.5) * texel * 1.6).rgb);
        float sw = light(texture2D(scene, uv + vec2(-0.5, 0.5) * texel * 1.6).rgb);
        float se = light(texture2D(scene, uv + vec2(0.5, 0.5) * texel * 1.6).rgb);
        float low = min(m, min(min(nw, ne), min(sw, se)));
        float high = max(m, max(max(nw, ne), max(sw, se)));
        if (high - low < max(0.02, high * 0.09)) return middle;
        vec2 along = vec2((sw + se) - (nw + ne), (nw + sw) - (ne + se));
        float ease = max((nw + ne + sw + se) * 0.03, 0.008);
        along = clamp(along / (min(abs(along.x), abs(along.y)) + ease), -6.0, 6.0) * texel;
        vec3 a = 0.5 * (texture2D(scene, uv - along / 6.0).rgb + texture2D(scene, uv + along / 6.0).rgb);
        vec3 b = a * 0.5 + 0.25 * (texture2D(scene, uv - along * 0.5).rgb + texture2D(scene, uv + along * 0.5).rgb);
        float l = light(b);
        return l < low || l > high ? a : b;
      }
      varying vec2 vUv;
      void main() {
        vec2 d = (vUv - heat) * vec2(aspect, 1.0);
        float k = heatAmount * exp(-dot(d, d) * 90.0);
        vec2 uv = vUv + k * 0.0016 * vec2(sin(vUv.y * 190.0 - time * 21.0), cos(vUv.x * 150.0 + time * 17.0));
        vec3 c = smoothed(uv) + texture2D(glow, vUv).rgb * strength;
        float grey = dot(c, vec3(0.2126, 0.7152, 0.0722));
        gl_FragColor = vec4(max(mix(vec3(grey), c, saturation), 0.0), 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });

  constructor() {
    this.quad.frustumCulled = false;
    this.flat.add(this.quad);
  }

  setSize(width: number, height: number, samples: number) {
    this.dispose();
    const options = { type: HalfFloatType, minFilter: LinearFilter, magFilter: LinearFilter };
    const depthTexture = new DepthTexture(width, height);
    this.main = new WebGLRenderTarget(width, height, { ...options, samples, depthTexture });
    this.glow = new WebGLRenderTarget(width, height, { ...options, depthTexture });
    for (let i = 0; i < LEVELS; i++) {
      const s = 2 ** (i + 1);
      this.mips.push(new WebGLRenderTarget(Math.max(2, Math.round(width / s)), Math.max(2, Math.round(height / s)), { ...options, depthBuffer: false }));
    }
  }

  dispose() {
    this.main?.dispose();
    this.main?.depthTexture?.dispose();
    this.glow?.dispose();
    this.mips.forEach((m) => m.dispose());
    this.mips = [];
  }

  render(renderer: WebGLRenderer, scene: Scene, camera: PerspectiveCamera, time: number) {
    renderer.setRenderTarget(this.main);
    renderer.clear();
    renderer.render(scene, camera);

    renderer.setRenderTarget(this.glow);
    renderer.clearColor();
    camera.layers.set(GLOW_LAYER);
    const { shadowMap } = renderer;
    const auto = shadowMap.autoUpdate;
    shadowMap.autoUpdate = false;
    renderer.render(scene, camera);
    shadowMap.autoUpdate = auto;
    camera.layers.set(0);

    let from = this.glow;
    for (const mip of this.mips) {
      this.draw(renderer, this.down, from, mip);
      from = mip;
    }
    for (let i = LEVELS - 1; i > 0; i--) this.draw(renderer, this.up, this.mips[i], this.mips[i - 1]);

    const u = this.combine.uniforms;
    u.scene.value = this.main.texture;
    u.glow.value = this.mips[0].texture;
    u.strength.value = config.effects.bloom;
    u.saturation.value = config.effects.saturation;
    u.heat.value.set(this.heat.x, this.heat.y);
    u.heatAmount.value = this.heat.amount;
    u.time.value = time % 100;
    u.texel.value.set(1 / this.main.width, 1 / this.main.height);
    u.smoothing.value = this.main.samples > 0 ? 0 : 1;
    u.aspect.value = this.main.width / this.main.height;
    this.quad.material = this.combine;
    renderer.setRenderTarget(null);
    renderer.render(this.flat, this.lens);
  }

  private draw(renderer: WebGLRenderer, material: ShaderMaterial, from: WebGLRenderTarget, to: WebGLRenderTarget) {
    material.uniforms.source.value = from.texture;
    material.uniforms.texel.value.set(1 / from.width, 1 / from.height);
    this.quad.material = material;
    renderer.setRenderTarget(to);
    renderer.render(this.flat, this.lens);
  }
}
