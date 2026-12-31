import { DataTexture, DataUtils, HalfFloatType, LinearFilter, Mesh, PlaneGeometry, RGFormat, ShaderMaterial, Vector2, type WebGLRenderer } from 'three';
import { dimensions } from '../config';
import type { Track } from '../track/track';
import { color } from './palette';
import type { Theme } from './themes';
import { MIRROR_GLSL, mirrored } from './mirror';
import { openness } from './ground';

/** The sea and the cave pools. Reads the island's heights, so depth colour and foam follow the real shoreline. */
export class Water {
  readonly mesh: Mesh<PlaneGeometry, ShaderMaterial>;

  /** Land heights and open sky, one texel per grid point. */
  readonly heights: DataTexture;
  /** Seconds since any of it was in view and not behind something. */
  unseen = 0;
  /** The graphics chip's answer to that arrives a frame or two after it is asked. */
  private asked: { gl: WebGL2RenderingContext; query: WebGLQuery } | null = null;
  private asking = false;

  constructor(track: Track, theme: Theme) {
    // Red: land height. Green: how much sky is overhead, so pools in the cave stay dark.
    const data = new Uint16Array(track.heights.length * 2);
    const m = track.main;
    track.heights.forEach((h, i) => {
      const x = track.bounds.minX + (i % track.cols) * track.bounds.cell;
      const z = track.bounds.minZ + Math.floor(i / track.cols) * track.bounds.cell;
      let open = 1;
      const near = track.nearestTo(x, z);
      if (m.roof[near] === 2) {
        if (Math.hypot(m.x[near] - x, m.z[near] - z) < m.half[near] + 5) open = openness(m, near);
      }
      data[i * 2] = DataUtils.toHalfFloat(h);
      data[i * 2 + 1] = DataUtils.toHalfFloat(open);
    });
    const heights = new DataTexture(data, track.cols, track.rows, RGFormat, HalfFloatType);
    heights.minFilter = heights.magFilter = LinearFilter;
    heights.needsUpdate = true;
    this.heights = heights;
    const material = new ShaderMaterial({
      transparent: true,
      uniforms: {
        ...mirrored,
        time: { value: 0 },
        heights: { value: heights },
        origin: { value: new Vector2(track.bounds.minX, track.bounds.minZ) },
        grid: { value: new Vector2(track.cols, track.rows) },
        shallow: { value: color(theme.water.shallow) },
        deep: { value: color(theme.water.deep) },
        horizon: { value: color(theme.sky.haze) },
        warm: { value: color(theme.sky.warm) },
        sky: { value: color(theme.sky.top) },
        sunColor: { value: color(theme.sunColor) },
        sunDirection: { value: theme.sun },
      },
      vertexShader: /* glsl */ `
        varying vec3 vWorld;
        void main() {
          vec4 w = modelMatrix * vec4(position, 1.0);
          vWorld = w.xyz;
          gl_Position = projectionMatrix * viewMatrix * w;
        }`,
      fragmentShader: /* glsl */ `
        uniform float time;
        uniform sampler2D heights;
        uniform vec2 origin, grid;
        uniform vec3 shallow, deep, horizon, warm, sky, sunColor, sunDirection;
        varying vec3 vWorld;
        ${MIRROR_GLSL}
        vec2 slope(vec2 p) {
          vec2 s = vec2(0.0);
          s += vec2(0.8, 0.6) * cos(dot(p, vec2(0.8, 0.6)) * 0.55 + time * 1.1) * 0.05;
          s += vec2(-0.5, 0.86) * cos(dot(p, vec2(-0.5, 0.86)) * 0.95 + time * 1.5) * 0.05;
          s += vec2(0.98, -0.2) * cos(dot(p, vec2(0.98, -0.2)) * 1.9 + time * 2.1 + sin(p.y * 0.4)) * 0.04;
          s += vec2(0.3, -0.95) * cos(dot(p, vec2(0.3, -0.95)) * 3.7 - time * 2.7 + sin(p.x * 0.7)) * 0.035;
          return s;
        }
        void main() {
          vec3 toEye = cameraPosition - vWorld;
          float dist = length(toEye);
          vec3 v = toEye / dist;
          float calm = exp(-dist * 0.006); // waves average out far away
          vec2 s = slope(vWorld.xz) * mix(0.25, 1.0, calm);
          vec3 n = normalize(vec3(-s.x, 1.0, -s.y));
          vec2 uv = ((vWorld.xz - origin) / ${track.bounds.cell.toFixed(1)} + 0.5) / grid;
          vec2 land = texture2D(heights, clamp(uv, 0.0, 1.0)).rg;
          float depth = ${dimensions.waterLevel.toFixed(2)} - land.r;

          vec3 c = mix(shallow, deep, smoothstep(0.3, 6.5, depth + s.x * 4.0));
          float fresnel = 0.03 + 0.75 * pow(1.0 - max(dot(n, v), 0.0), 4.5);
          float towards = max(dot(normalize(-v.xz), normalize(sunDirection.xz)), 0.0);
          // The real reflection where there is one, broken up by the waves; the colour of the sky elsewhere.
          vec4 seen = mirrorAt(vWorld, s * vec2(0.35, 0.5) * calm, 0.6);
          c = mix(c, mix(mix(sky, mix(horizon, warm, towards), 0.6), seen.rgb, seen.a), fresnel);
          float glint = pow(max(dot(n, normalize(v + sunDirection)), 0.0), 240.0);
          c += sunColor * glint * 1.8;

          // Two lines of foam rolling up the beach.
          float swell = 0.12 * sin(time * 0.9 + vWorld.x * 0.05 + vWorld.z * 0.04);
          float edge = depth + swell + s.x * 0.8;
          float foam = 1.0 - smoothstep(0.04, 0.2, edge);
          foam += (1.0 - smoothstep(0.0, 0.08, abs(edge - 0.55))) * 0.5;
          foam = clamp(foam, 0.0, 1.0) * calm;
          c = mix(c, vec3(1.0, 0.98, 0.94), foam * 0.9);

          float alpha = max(mix(0.35, 0.97, smoothstep(0.0, 2.8, depth)), foam * 0.9);
          c *= mix(vec3(0.10, 0.13, 0.17), vec3(1.0), land.g);
          alpha *= mix(0.75, 1.0, land.g);
          float haze = smoothstep(${theme.fog.near.toFixed(1)}, ${theme.fog.far.toFixed(1)}, dist);
          gl_FragColor = vec4(mix(c, horizon, haze), max(alpha, haze));
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    });
    this.mesh = new Mesh(new PlaneGeometry(5600, 5600).rotateX(-Math.PI / 2), material);
    this.mesh.position.y = dimensions.waterLevel;
    // It is see-through, so it is drawn after everything solid that could hide it.
    this.mesh.onBeforeRender = (renderer: WebGLRenderer) => {
      if (this.asked) return;
      const gl = renderer.getContext() as WebGL2RenderingContext;
      const query = gl.createQuery();
      if (!query) return;
      gl.beginQuery(gl.ANY_SAMPLES_PASSED_CONSERVATIVE, query);
      this.asked = { gl, query };
      this.asking = true;
    };
    this.mesh.onAfterRender = () => {
      if (this.asking) this.asked!.gl.endQuery(this.asked!.gl.ANY_SAMPLES_PASSED_CONSERVATIVE);
      this.asking = false;
    };
  }

  /** Another hour of the day. */
  relight(theme: Theme) {
    const u = (this.mesh.material as ShaderMaterial).uniforms;
    u.horizon.value.copy(color(theme.sky.haze));
    u.warm.value.copy(color(theme.sky.warm));
    u.sky.value.copy(color(theme.sky.top));
    u.sunColor.value.copy(color(theme.sunColor));
    u.sunDirection.value = theme.sun;
  }

  update(time: number, dt: number) {
    this.mesh.material.uniforms.time.value = time;
    // Still waiting for an answer says nothing either way.
    if (!this.asked) this.unseen += dt;
    else if (this.asked.gl.getQueryParameter(this.asked.query, this.asked.gl.QUERY_RESULT_AVAILABLE)) {
      this.unseen = this.asked.gl.getQueryParameter(this.asked.query, this.asked.gl.QUERY_RESULT) ? 0 : this.unseen + dt;
      this.forget();
    }
  }

  forget() {
    this.asked?.gl.deleteQuery(this.asked.query);
    this.asked = null;
  }
}
