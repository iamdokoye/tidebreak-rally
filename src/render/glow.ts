import {
  AdditiveBlending, Color, DepthTexture, type DirectionalLight, LinearSRGBColorSpace, Matrix4, Vector3, HalfFloatType, LinearFilter, Mesh, OrthographicCamera, PlaneGeometry, Scene, ShaderMaterial,
  Vector2, WebGLRenderTarget, type PerspectiveCamera, type WebGLRenderer,
} from 'three';
import { config } from '../config';
import type { Cinema } from './cinema';
import type { Grade } from './themes';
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
  /** Lens effects, once they have loaded. */
  cinema: Cinema | null = null;
  private main!: WebGLRenderTarget;
  get target() {
    return this.main;
  }
  private glow!: WebGLRenderTarget;
  private air: WebGLRenderTarget | null = null;
  private mips: WebGLRenderTarget[] = [];
  private flat = new Scene();
  private quad = new Mesh(new PlaneGeometry(2, 2));
  private lens = new OrthographicCamera();
  private down = new ShaderMaterial({
    depthTest: false, depthWrite: false, vertexShader,
    uniforms: { source: { value: null }, texel: { value: new Vector2() }, scene: { value: null }, hot: { value: 0 } },
    fragmentShader: /* glsl */ `
      uniform sampler2D source, scene; uniform vec2 texel; uniform float hot; varying vec2 vUv;
      void main() {
        vec4 c = texture2D(source, vUv) * 4.0;
        c += texture2D(source, vUv + texel) + texture2D(source, vUv - texel);
        c += texture2D(source, vUv + texel * vec2(1.0, -1.0)) + texture2D(source, vUv + texel * vec2(-1.0, 1.0));
        // The sun, and glints far brighter than any lit surface, spill over as well.
        if (hot > 0.0) c.rgb += min(max(texture2D(scene, vUv).rgb - 3.2, 0.0), 6.0) * hot * 8.0;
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
  /** Walks from the eye to whatever is behind each pixel and adds up the stretches of air the sun reaches. */
  private shafts = new ShaderMaterial({
    depthTest: false, depthWrite: false, vertexShader,
    defines: { STEPS: 10 },
    uniforms: {
      depth: { value: null }, sunMap: { value: null }, sunMatrix: { value: new Matrix4() }, back: { value: new Matrix4() }, eye: { value: new Vector3() },
      toSun: { value: new Vector3() }, sunColor: { value: new Color() }, air: { value: 1 },
    },
    fragmentShader: /* glsl */ `
      uniform sampler2D depth; uniform highp sampler2DShadow sunMap;
      uniform mat4 sunMatrix, back; uniform vec3 eye, toSun, sunColor; uniform float air;
      varying vec2 vUv;
      const float REACH = 72.0;
      void main() {
        vec4 p = back * vec4(vec3(vUv, texture2D(depth, vUv).r) * 2.0 - 1.0, 1.0);
        vec3 ray = p.xyz / p.w - eye;
        float far = length(ray);
        ray /= far;
        far = min(far, REACH);
        // A different start for each pixel in a small block; the block is averaged afterwards.
        float start = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
        float stride = far / float(STEPS);
        float sum = 0.0;
        for (int i = 0; i < STEPS; i++) {
          float t = (float(i) + start) * stride;
          vec3 at = eye + ray * t;
          vec3 s = (sunMatrix * vec4(at, 1.0)).xyz;
          vec2 off = abs(s.xy - 0.5);
          float inside = 1.0 - smoothstep(0.42, 0.5, max(off.x, off.y));
          float lit = mix(1.0, texture(sunMap, vec3(s.xy, s.z - 0.002)), inside);
          sum += lit * exp(-t * 0.018) * exp(-max(at.y - eye.y, 0.0) * 0.03);
        }
        float c = dot(ray, toSun);
        // Mostly towards the sun. Looking away from it the air stays clear, so darks stay dark.
        float phase = 0.012 + 0.11 * (1.0 - 0.5184) / pow(1.5184 - 1.44 * c, 1.5);
        gl_FragColor = vec4(sunColor * sum * stride * phase * air * 0.0052, 1.0);
      }`,
  });
  private combine = new ShaderMaterial({
    depthTest: false, depthWrite: false, vertexShader,
    uniforms: {
      scene: { value: null }, glow: { value: null }, strength: { value: 0 }, saturation: { value: 1 },
      heat: { value: new Vector2() }, heatAmount: { value: 0 }, time: { value: 0 }, aspect: { value: 1 }, texel: { value: new Vector2() }, smoothing: { value: 0 },
      shafts: { value: null }, shaftTexel: { value: new Vector2() }, shaftPower: { value: 0 },
      dark: { value: new Color() }, bright: { value: new Color() }, contrast: { value: 0 }, vignette: { value: 0 },
    },
    fragmentShader: /* glsl */ `
      uniform sampler2D scene, glow, shafts;
      uniform vec2 shaftTexel; uniform float shaftPower, contrast, vignette; uniform vec3 dark, bright;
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
        if (shaftPower > 0.0) c += shaftPower * 0.25 * (texture2D(shafts, vUv + shaftTexel).rgb + texture2D(shafts, vUv - shaftTexel).rgb
          + texture2D(shafts, vUv + shaftTexel * vec2(1.0, -1.0)).rgb + texture2D(shafts, vUv + shaftTexel * vec2(-1.0, 1.0)).rgb);
        gl_FragColor = vec4(max(c, 0.0), 1.0);
        #include <tonemapping_fragment>
        // Graded as the eye sees it: contrast around the middle, then a tint for the darks and one for the lights.
        vec3 g = pow(clamp(gl_FragColor.rgb, 0.0, 1.0), vec3(1.0 / 2.2));
        g = mix(g, g * g * (3.0 - 2.0 * g), contrast);
        float l = dot(g, vec3(0.2126, 0.7152, 0.0722));
        g += (dark - dot(dark, vec3(0.3333))) * (1.0 - l) * (1.0 - l) * 0.55;
        g *= mix(vec3(1.0), bright, l * l);
        // Dull colours gain more than vivid ones, so nothing turns to neon.
        float vivid = max(g.r, max(g.g, g.b)) - min(g.r, min(g.g, g.b));
        g = mix(vec3(l), g, 1.0 + (saturation - 1.0) * (1.6 - vivid));
        vec2 off = (vUv - 0.5) * vec2(mix(1.0, aspect, 0.4), 1.0);
        g *= 1.0 - vignette * smoothstep(0.12, 0.62, dot(off, off) * 1.35);
        // Half a step of noise hides banding in the sky.
        g += (fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453) - 0.5) / 255.0;
        gl_FragColor.rgb = pow(clamp(g, 0.0, 1.0), vec3(2.2));
        #include <colorspace_fragment>
      }`,
  });

  constructor() {
    this.quad.frustumCulled = false;
    this.flat.add(this.quad);
  }

  setSize(width: number, height: number, samples: number, steps: number) {
    this.dispose();
    this.cinema?.setSize(width, height);
    const options = { type: HalfFloatType, minFilter: LinearFilter, magFilter: LinearFilter };
    const depthTexture = new DepthTexture(width, height);
    this.main = new WebGLRenderTarget(width, height, { ...options, samples, depthTexture });
    this.glow = new WebGLRenderTarget(width, height, { ...options, depthTexture });
    if (steps > 0) {
      this.air = new WebGLRenderTarget(Math.ceil(width / 2), Math.ceil(height / 2), { ...options, depthBuffer: false });
      if (this.shafts.defines.STEPS !== steps) {
        this.shafts.defines.STEPS = steps;
        this.shafts.needsUpdate = true;
      }
    }
    for (let i = 0; i < LEVELS; i++) {
      const s = 2 ** (i + 1);
      this.mips.push(new WebGLRenderTarget(Math.max(2, Math.round(width / s)), Math.max(2, Math.round(height / s)), { ...options, depthBuffer: false }));
    }
  }

  dispose() {
    this.main?.dispose();
    this.main?.depthTexture?.dispose();
    this.glow?.dispose();
    this.air?.dispose();
    this.air = null;
    this.mips.forEach((m) => m.dispose());
    this.mips = [];
  }

  grade(g: Grade) {
    const u = this.combine.uniforms;
    u.dark.value.copy(new Color().setStyle(g.shadows, LinearSRGBColorSpace));
    u.bright.value.copy(new Color().setStyle(g.lights, LinearSRGBColorSpace));
    u.contrast.value = g.contrast;
    u.vignette.value = g.vignette;
    this.saturation = g.saturation;
    this.shafts.uniforms.air.value = g.air;
  }
  private saturation = 1;

  render(renderer: WebGLRenderer, scene: Scene, camera: PerspectiveCamera, time: number, sun: DirectionalLight) {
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

    const map = sun.shadow.map?.depthTexture;
    const lit = !!this.air && !!map && sun.castShadow;
    if (this.air && lit) {
      const a = this.shafts.uniforms;
      a.depth.value = this.main.depthTexture;
      a.sunMap.value = map;
      a.sunMatrix.value.copy(sun.shadow.matrix);
      a.back.value.multiplyMatrices(camera.matrixWorld, camera.projectionMatrixInverse);
      a.eye.value.setFromMatrixPosition(camera.matrixWorld);
      a.toSun.value.copy(sun.position).sub(sun.target.position).normalize();
      a.sunColor.value.copy(sun.color).multiplyScalar(sun.intensity);
      this.quad.material = this.shafts;
      renderer.setRenderTarget(this.air);
      renderer.render(this.flat, this.lens);
    }

    this.down.uniforms.scene.value = this.main.texture;
    this.down.uniforms.hot.value = 0.3;
    let from = this.glow;
    for (const mip of this.mips) {
      this.draw(renderer, this.down, from, mip);
      from = mip;
      this.down.uniforms.hot.value = 0;
    }
    for (let i = LEVELS - 1; i > 0; i--) this.draw(renderer, this.up, this.mips[i], this.mips[i - 1]);

    const u = this.combine.uniforms;
    u.scene.value = (this.cinema?.render(camera, this.main, time) ?? this.main).texture;
    u.glow.value = this.mips[0].texture;
    u.strength.value = config.effects.bloom;
    u.saturation.value = config.effects.saturation * this.saturation;
    u.shafts.value = this.air?.texture ?? null;
    if (this.air) u.shaftTexel.value.set(1 / this.air.width, 1 / this.air.height);
    u.shaftPower.value = lit ? 1 : 0;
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
