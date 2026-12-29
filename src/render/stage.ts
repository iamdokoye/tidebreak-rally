import {
  ACESFilmicToneMapping, BackSide, DirectionalLight, Fog, HemisphereLight, type Light, Mesh, MeshBasicMaterial, PCFShadowMap, PlaneGeometry,
  PMREMGenerator, Scene, ShaderMaterial, SphereGeometry, Vector3, WebGLRenderer, type PerspectiveCamera,
} from 'three';
import { config } from '../config';
import { GlowPipeline } from './glow';
import { GLOW_LAYER } from './materials';
import { color, palette } from './palette';
import type { Quality } from './quality';

/** Direction towards the low late-afternoon sun. */
export const SUN = new Vector3(-0.62, 0.4, 0.68).normalize();
export const FOG = { near: 90, far: 2000 };
const SHADOW_RANGE = 55;

/** Renderer, sky, sunlight and bounce light. */
export class Stage {
  readonly scene = new Scene();
  readonly renderer: WebGLRenderer;
  readonly pipeline = new GlowPipeline();
  private sky = createSky();
  private sun = new DirectionalLight(palette.sun, 4.2);
  private lightRight = new Vector3().crossVectors(new Vector3(0, 1, 0), SUN).normalize();
  private lightUp = new Vector3().crossVectors(SUN, this.lightRight);
  private quality!: Quality;
  private scale = 1;
  private pixel = new Uint8Array(4);
  private width = 2;
  private height = 2;

  constructor(canvas: HTMLCanvasElement, quality: Quality) {
    this.renderer = new WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    this.renderer.toneMapping = ACESFilmicToneMapping;
    this.renderer.shadowMap.type = PCFShadowMap;
    this.renderer.autoClear = false;
    this.renderer.setClearColor(0x000000, 0);

    this.scene.fog = new Fog(palette.haze, FOG.near, FOG.far);
    this.scene.add(new HemisphereLight('#d9d2ec', '#f2b878', 0.8));
    const { shadow } = this.sun;
    shadow.camera.left = shadow.camera.bottom = -SHADOW_RANGE;
    shadow.camera.right = shadow.camera.top = SHADOW_RANGE;
    shadow.camera.near = 1;
    shadow.camera.far = 260;
    shadow.bias = -0.0005;
    shadow.normalBias = 0.07;
    shadow.radius = 2.2;
    this.scene.add(this.sun, this.sun.target, this.sky);
    // Lit in the glow pass too: a different set of lights there would make every material re-check its shader twice a frame.
    for (const o of this.scene.children) if ((o as Light).isLight) o.layers.enable(GLOW_LAYER);
    this.scene.environment = this.bounceLight();
    this.scene.environmentIntensity = 0.55;
    this.setQuality(quality);
  }

  /** What shiny and shaded surfaces see: the sky above and warm sand below. */
  private bounceLight() {
    const room = new Scene();
    const sky = createSky(false);
    // Neutral-warm, or every shadow on the sand would turn green.
    sky.material.uniforms.top.value.set('#a3a9d6');
    sky.material.uniforms.haze.value.set('#e9d3c8');
    const sand = new Mesh(new PlaneGeometry(3000, 3000).rotateX(-Math.PI / 2), new MeshBasicMaterial({ color: '#d9a268' }));
    sand.position.y = -6;
    room.add(sky, sand);
    const maker = new PMREMGenerator(this.renderer);
    const { texture } = maker.fromScene(room, 0.03, 0.1, 2000);
    maker.dispose();
    return texture;
  }

  setQuality(q: Quality) {
    this.quality = q;
    const { shadowMap } = this.renderer;
    if (shadowMap.enabled !== q.shadows > 0) {
      shadowMap.enabled = q.shadows > 0;
      this.scene.traverse((o) => {
        const m = (o as Mesh).material;
        for (const material of Array.isArray(m) ? m : m ? [m] : []) material.needsUpdate = true;
      });
    }
    this.sun.castShadow = q.shadows > 0;
    if (q.shadows > 0 && this.sun.shadow.mapSize.x !== q.shadows) {
      this.sun.shadow.mapSize.set(q.shadows, q.shadows);
      this.sun.shadow.map?.dispose();
      this.sun.shadow.map = null;
    }
    this.resize(this.width, this.height);
  }

  /** Resolution as a share of the quality level's. Cheap enough to change mid-race. */
  setScale(scale: number) {
    if (scale === this.scale) return;
    this.scale = scale;
    this.resize(this.width, this.height);
  }

  /** Build every shader now, for the same kind of target the race will draw to. */
  async compile(camera: PerspectiveCamera) {
    this.renderer.setRenderTarget(this.quality.bloom ? this.pipeline.target : null);
    const built = this.renderer.compileAsync(this.scene, camera);
    this.renderer.setRenderTarget(null);
    await built;
  }

  /** Wait until the graphics chip has really finished. */
  finish() {
    const gl = this.renderer.getContext();
    gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, this.pixel);
  }

  resize(width: number, height: number) {
    [this.width, this.height] = [width, height];
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, this.quality.pixelRatio) * this.scale);
    this.renderer.setSize(width, height, false);
    const { width: w, height: h } = this.renderer.domElement;
    if (this.quality.bloom) this.pipeline.setSize(w, h, this.quality.samples);
    else this.pipeline.dispose();
  }

  /** Keep the shadow area around the action. Moves in whole texels so shadow edges do not shimmer. */
  focusShadows(focus: Vector3) {
    const texel = (SHADOW_RANGE * 2) / Math.max(this.quality.shadows, 512);
    const r = Math.round(focus.dot(this.lightRight) / texel) * texel;
    const u = Math.round(focus.dot(this.lightUp) / texel) * texel;
    this.sun.target.position.copy(SUN).multiplyScalar(focus.dot(SUN)).addScaledVector(this.lightRight, r).addScaledVector(this.lightUp, u);
    this.sun.position.copy(this.sun.target.position).addScaledVector(SUN, 130);
  }

  render(camera: PerspectiveCamera, time: number) {
    this.renderer.toneMappingExposure = config.effects.exposure;
    this.sky.position.copy(camera.position);
    this.sky.material.uniforms.time.value = time;
    if (this.quality.bloom) {
      this.pipeline.render(this.renderer, this.scene, camera, time);
    } else {
      this.renderer.setRenderTarget(null);
      this.renderer.clear();
      this.renderer.render(this.scene, camera);
    }
  }
}

function createSky(disc = true) {
  const material = new ShaderMaterial({
    side: BackSide,
    depthWrite: false,
    uniforms: {
      time: { value: 0 },
      top: { value: color(palette.skyTop) },
      warm: { value: color(palette.skyHorizon) },
      haze: { value: color(palette.haze) },
      sunColor: { value: color(palette.sun) },
      sunDirection: { value: SUN },
    },
    vertexShader: /* glsl */ `
      varying vec3 vDirection;
      void main() {
        vDirection = position;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      uniform float time;
      uniform vec3 top, warm, haze, sunColor, sunDirection;
      varying vec3 vDirection;
      float puff(vec2 p) {
        return sin(p.x * 3.0 + sin(p.y * 5.0)) * 0.5 + sin(p.x * 7.0 + 1.7 + p.y * 9.0) * 0.28 + sin(p.x * 13.0 + 4.0) * 0.12;
      }
      void main() {
        vec3 d = normalize(vDirection);
        float h = clamp(d.y, 0.0, 1.0);
        // Warm around the sun, hazy blue away from it, meeting the fog colour at the horizon.
        float side = max(dot(normalize(d.xz + 1e-5), normalize(sunDirection.xz)), 0.0);
        vec3 low = mix(haze, warm, 0.25 + 0.75 * side * side);
        vec3 c = mix(mix(haze, low, smoothstep(0.0, 0.08, h)), top, 1.0 - exp(-h * 4.6));
        float cloud = smoothstep(0.2, 0.75, puff(vec2(atan(d.x, d.z) + time * 0.004, h * 6.0)));
        cloud *= smoothstep(0.1, 0.2, h) * (1.0 - smoothstep(0.26, 0.42, h));
        c = mix(c, vec3(1.0, 0.95, 0.88), cloud * 0.4);
        float s = max(dot(d, sunDirection), 0.0);
        c += sunColor * (pow(s, 10.0) * 0.2 + pow(s, 160.0) * 0.4 ${disc ? '+ smoothstep(0.9982, 0.9989, s) * 6.0' : ''});
        gl_FragColor = vec4(c, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  const sky = new Mesh(new SphereGeometry(1800, 32, 20), material);
  sky.frustumCulled = false;
  sky.renderOrder = -1;
  return sky;
}
