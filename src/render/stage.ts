import {
  ACESFilmicToneMapping, BackSide, Color, DataTexture, DirectionalLight, Fog, HemisphereLight, type Light, LinearFilter, LinearMipmapLinearFilter, Mesh, MeshBasicMaterial, PCFShadowMap, PlaneGeometry,
  PMREMGenerator, RepeatWrapping, RGBAFormat, Scene, ShaderMaterial, SphereGeometry, Vector3, WebGLRenderer, type PerspectiveCamera, type WebGLRenderTarget,
} from 'three';
import { config } from '../config';
import { lerp, seeded } from '../core/math';
import { Cinema } from './cinema';
import { GlowPipeline } from './glow';
import { GLOW_LAYER } from './materials';
import { Mirror } from './mirror';
import type { Quality } from './quality';
import type { Theme } from './themes';

const SHADOW_RANGE = 55;

/** Renderer, sky, sunlight and bounce light. */
export class Stage {
  readonly scene = new Scene();
  readonly renderer: WebGLRenderer;
  readonly pipeline = new GlowPipeline();
  readonly mirror = new Mirror();
  private sky = createSky(noiseTexture());
  private sun = new DirectionalLight();
  private fill = new HemisphereLight();
  private fog = new Fog(0xffffff);
  private fogBase = { near: 60, far: 1800 };
  private haze = new Color();
  private snowColor = new Color('#d8ecfc');
  private toSun = new Vector3(0, 1, 0);
  private lightRight = new Vector3();
  private lightUp = new Vector3();
  private bounce: WebGLRenderTarget | null = null;
  private exposure = 1;
  /** 1 as usual, lower while the lights are out. */
  dim = 1;
  /** 0 as usual, 1 during a blizzard whiteout. */
  whiteout = 0;
  private quality!: Quality;
  private scale = 1;
  private pixel = new Uint8Array(4);
  private width = 2;
  private height = 2;

  constructor(canvas: HTMLCanvasElement, quality: Quality, theme: Theme) {
    this.renderer = new WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    this.renderer.toneMapping = ACESFilmicToneMapping;
    this.renderer.shadowMap.type = PCFShadowMap;
    this.renderer.autoClear = false;
    this.renderer.setClearColor(0x000000, 0);

    this.scene.fog = this.fog;
    this.scene.add(this.fill);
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
    this.setTheme(theme);
    this.setQuality(quality);
  }

  /** Sun, sky and air of a map. Nothing here changes a shader. */
  setTheme(t: Theme) {
    this.toSun.copy(t.sun);
    this.lightRight.crossVectors(new Vector3(0, 1, 0), t.sun).normalize();
    this.lightUp.crossVectors(t.sun, this.lightRight);
    this.sun.color.set(t.sunColor);
    this.sun.intensity = t.sunPower;
    this.fill.color.set(t.fill[0]);
    this.fill.groundColor.set(t.fill[1]);
    this.fill.intensity = t.fill[2];
    this.haze.set(t.sky.haze);
    this.fogBase = { near: t.fog.near, far: t.fog.far };
    this.fog.near = t.fog.near;
    this.fog.far = t.fog.far;
    this.exposure = t.exposure;
    const u = this.sky.material.uniforms;
    for (const key of ['top', 'warm', 'haze', 'cloud', 'shade'] as const) u[key].value.set(t.sky[key]);
    u.clouds.value = t.sky.clouds;
    u.stars.value = t.sky.stars;
    u.sunColor.value.set(t.sunColor);
    u.sunDirection.value.copy(t.sun);
    this.pipeline.grade(t.grade);
    this.bounceLight(t);
  }

  /** What shiny and shaded surfaces see: the sky above and warm ground below. */
  private bounceLight(t: Theme) {
    const room = new Scene();
    const sky = createSky(null);
    const u = sky.material.uniforms;
    u.top.value.set(t.bounce.top);
    u.haze.value.set(t.bounce.haze);
    u.warm.value.set(t.sky.warm);
    u.sunColor.value.set(t.sunColor);
    u.sunDirection.value.copy(t.sun);
    const ground = new Mesh(new PlaneGeometry(3000, 3000).rotateX(-Math.PI / 2), new MeshBasicMaterial({ color: t.bounce.ground }));
    ground.position.y = -6;
    room.add(sky, ground);
    const maker = new PMREMGenerator(this.renderer);
    const before = this.bounce;
    this.bounce = maker.fromScene(room, 0.03, 0.1, 2000);
    maker.dispose();
    before?.dispose();
    for (const mesh of [sky, ground]) {
      mesh.geometry.dispose();
      mesh.material.dispose();
    }
    this.scene.environment = this.bounce.texture;
    this.scene.environmentIntensity = t.bounce.power;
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
    // Only levels with the full pipeline have a use for lens effects, so others never download them.
    if (this.quality.bloom && !this.pipeline.cinema) {
      this.pipeline.cinema = await Cinema.open(this.renderer, camera).catch((e) => (console.warn('No lens effects:', e), null));
      this.resize(this.width, this.height);
    }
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
    this.mirror.setSize(w, h, this.quality.mirror);
    if (this.quality.bloom) this.pipeline.setSize(w, h, this.quality.samples, this.quality.shadows ? this.quality.shafts : 0);
    else this.pipeline.dispose();
  }

  /** Keep the shadow area around the action. Moves in whole texels so shadow edges do not shimmer. */
  focusShadows(focus: Vector3) {
    const texel = (SHADOW_RANGE * 2) / Math.max(this.quality.shadows, 512);
    const r = Math.round(focus.dot(this.lightRight) / texel) * texel;
    const u = Math.round(focus.dot(this.lightUp) / texel) * texel;
    this.sun.target.position.copy(this.toSun).multiplyScalar(focus.dot(this.toSun)).addScaledVector(this.lightRight, r).addScaledVector(this.lightUp, u);
    this.sun.position.copy(this.sun.target.position).addScaledVector(this.toSun, 130);
  }

  render(camera: PerspectiveCamera, time: number) {
    this.renderer.toneMappingExposure = config.effects.exposure * this.exposure * this.dim;
    // Drawn straight to the screen, fog is mixed in after exposure, so it has to be dimmed itself.
    this.fog.near = lerp(this.fogBase.near, 5, this.whiteout);
    this.fog.far = lerp(this.fogBase.far, 72, this.whiteout);
    this.fog.color.copy(this.haze).lerp(this.snowColor, this.whiteout * 0.88).multiplyScalar(this.quality.bloom ? 1 : this.dim);
    this.sky.position.copy(camera.position);
    this.sky.material.uniforms.time.value = time;
    // Up to three pictures of the same moment: where everything stands is worked out once for all of them.
    this.scene.updateMatrixWorld();
    this.scene.matrixWorldAutoUpdate = false;
    this.mirror.render(this.renderer, this.scene, camera);
    if (this.quality.bloom) {
      this.pipeline.render(this.renderer, this.scene, camera, time, this.sun);
    } else {
      this.renderer.setRenderTarget(null);
      this.renderer.clear();
      this.renderer.render(this.scene, camera);
    }
    this.scene.matrixWorldAutoUpdate = true;
  }
}

/** Tiling smooth noise, four sizes of it in one texture. */
function noiseTexture() {
  const size = 256;
  const data = new Uint8Array(size * size * 4);
  const random = seeded(41);
  for (let channel = 0; channel < 4; channel++) {
    const cells = 16 << channel;
    const grid = Float32Array.from({ length: cells * cells }, random);
    const at = (x: number, y: number) => grid[(y % cells) * cells + (x % cells)];
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const [u, v] = [(x / size) * cells, (y / size) * cells];
        const [i, j] = [Math.floor(u), Math.floor(v)];
        const ease = (k: number) => k * k * (3 - 2 * k);
        const [a, b] = [ease(u - i), ease(v - j)];
        const value = lerp(lerp(at(i, j), at(i + 1, j), a), lerp(at(i, j + 1), at(i + 1, j + 1), a), b);
        data[(y * size + x) * 4 + channel] = value * 255;
      }
    }
  }
  const texture = new DataTexture(data, size, size, RGBAFormat);
  texture.wrapS = texture.wrapT = RepeatWrapping;
  texture.minFilter = LinearMipmapLinearFilter;
  texture.magFilter = LinearFilter;
  texture.generateMipmaps = true;
  texture.needsUpdate = true;
  return texture;
}

function createSky(noise: DataTexture | null) {
  const material = new ShaderMaterial({
    side: BackSide,
    depthWrite: false,
    uniforms: {
      time: { value: 0 },
      top: { value: new Color() },
      warm: { value: new Color() },
      haze: { value: new Color() },
      cloud: { value: new Color() },
      shade: { value: new Color() },
      clouds: { value: 0 },
      stars: { value: 0 },
      sunColor: { value: new Color() },
      sunDirection: { value: new Vector3(0, 1, 0) },
      noise: { value: noise },
    },
    vertexShader: /* glsl */ `
      varying vec3 vDirection;
      void main() {
        vDirection = position;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        gl_Position.z = gl_Position.w; // as far away as anything can be
      }`,
    fragmentShader: /* glsl */ `
      uniform float time, clouds, stars;
      uniform vec3 top, warm, haze, cloud, shade, sunColor, sunDirection;
      uniform sampler2D noise;
      varying vec3 vDirection;
      float cover(vec2 p) {
        vec4 big = texture2D(noise, p * 0.035);
        vec4 fine = texture2D(noise, p * 0.13 + big.rg * 0.05);
        return big.r * 0.5 + big.g * 0.22 + fine.g * 0.15 + fine.b * 0.08 + fine.a * 0.05;
      }
      void main() {
        vec3 d = normalize(vDirection);
        float h = clamp(d.y, 0.0, 1.0);
        // Warm around the sun, hazy away from it, meeting the fog colour at the horizon.
        float side = max(dot(normalize(d.xz + 1e-5), normalize(sunDirection.xz)), 0.0);
        vec3 low = mix(haze, warm, 0.2 + 0.8 * side * side);
        vec3 c = mix(mix(haze, low, smoothstep(0.0, 0.07, h)), top, 1.0 - exp(-h * 4.2));
        float s = max(dot(d, sunDirection), 0.0);
        c += sunColor * (pow(s, 8.0) * 0.16 + pow(s, 120.0) * 0.4 ${noise ? '+ smoothstep(0.9986, 0.9991, s) * 7.0' : ''});
        ${noise ? `if (h > 0.015) {
          // A flat layer of cloud seen from below, so it shrinks and thins towards the horizon.
          vec2 p = d.xz / (h + 0.16) * 3.2 + time * 0.012;
          float thick = cover(p);
          float amount = smoothstep(1.0 - clouds, 1.22 - clouds, thick);
          // Thinner towards the sun means lit.
          float lit = clamp((thick - cover(p + normalize(sunDirection.xz) * 0.55)) * 3.2 + 0.55, 0.0, 1.0);
          vec3 body = mix(shade, cloud, lit) + sunColor * pow(s, 14.0) * 0.5 * (1.0 - amount * 0.6);
          if (stars > 0.0) {
            vec2 cell = floor(d.xz / (h + 0.4) * 90.0);
            float pick = fract(sin(dot(cell, vec2(127.1, 311.7))) * 43758.5);
            vec2 off = fract(d.xz / (h + 0.4) * 90.0) - 0.5;
            c += step(0.985, pick) * smoothstep(0.28, 0.0, length(off)) * smoothstep(0.25, 0.7, h) * stars * 0.8;
          }
          c = mix(c, body, amount * smoothstep(0.015, 0.16, h) * 0.88);
        }` : ''}
        gl_FragColor = vec4(c, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  const sky = new Mesh(new SphereGeometry(1800, 32, 20), material);
  sky.frustumCulled = false;
  // After everything solid, so clouds are only worked out where sky really shows.
  sky.renderOrder = 1;
  return sky;
}
