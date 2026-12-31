import {
  BufferAttribute, BufferGeometry, Color, DataTexture, DoubleSide, IcosahedronGeometry, InstancedBufferAttribute, InstancedBufferGeometry, LinearFilter, Mesh, MeshLambertMaterial, RedFormat, Vector2, Vector3,
  type PerspectiveCamera, type Texture,
} from 'three';
import { seeded } from '../core/math';
import type { Track } from '../track/track';
import { merge, paint } from './geometry';
import { wind } from './materials';

/** What grows and lies about on open land. Heights in metres above the sea. */
export interface CoverLook {
  blades: [string, string];
  /** Where grass grows, and how much of the ground there it covers. */
  grass: [from: number, to: number, share: number];
  stone: string;
}

/** Metres across the patch of ground that is dressed. It travels with the camera. */
const ROOM = 84;
/** Metres per cell of the map of where nothing may grow. */
const CELL = 2;
const MOST = 9000;

const tuft = () => {
  const blades: BufferGeometry[] = [];
  for (let i = 0; i < 5; i++) {
    const [w, h, lean] = [0.05 + (i % 2) * 0.015, 0.42 + (i % 3) * 0.13, 0.1 + (i % 3) * 0.09];
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(new Float32Array([-w, 0, 0, w, 0, 0, -w * 0.7, h * 0.55, lean * 0.35, w * 0.7, h * 0.55, lean * 0.35, 0, h, lean]), 3));
    g.setAttribute('normal', new BufferAttribute(new Float32Array(15).fill(0).map((_, k) => (k % 3 === 1 ? 1 : 0)), 3));
    // Darker at the root, where blades shade each other.
    g.setAttribute('color', new BufferAttribute(new Float32Array([0.45, 0.45, 0.8, 0.8, 1.1].flatMap((v) => [v, v, v])), 3));
    g.setIndex([0, 1, 2, 1, 3, 2, 2, 3, 4]);
    blades.push(g.translate(0, 0, 0.06).rotateY(i * 2.4));
  }
  return merge(blades);
};
const pebble = () => merge([paint(new IcosahedronGeometry(0.13, 1).scale(1.25, 0.6, 1), '#ffffff')]);

/**
 * Thousands of tufts and stones that nobody ever placed. Each instance only has four random numbers; the graphics chip
 * works out where it stands from those, the camera, the height of the land and a map of the roads. Nothing is sorted or sent per frame.
 */
export class Cover {
  readonly meshes: Mesh<InstancedBufferGeometry, MeshLambertMaterial>[];
  private middle = { value: new Vector3() };
  private mask: DataTexture;
  private forward = new Vector3();

  constructor(track: Track, look: CoverLook, heights: Texture) {
    this.mask = roads(track);
    const { minX, minZ, cell } = track.bounds;
    const uniforms = {
      wind, heights: { value: heights }, bare: { value: this.mask }, middle: this.middle, origin: { value: new Vector2(minX, minZ) },
      grid: { value: new Vector2(track.cols, track.rows) }, area: { value: new Vector2(this.mask.image.width as number, this.mask.image.height as number).multiplyScalar(CELL) },
    };
    const make = (shape: BufferGeometry, grass: boolean, seed: number) => {
      const random = seeded(seed);
      const g = new InstancedBufferGeometry();
      for (const [name, a] of Object.entries(shape.attributes)) g.setAttribute(name, a as BufferAttribute);
      g.setIndex(shape.index);
      g.setAttribute('chance', new InstancedBufferAttribute(Float32Array.from({ length: MOST * 4 }, () => random()), 4));
      g.instanceCount = 0;
      const material = new MeshLambertMaterial({ vertexColors: true, side: grass ? DoubleSide : 0 });
      const [low, high, share] = look.grass;
      const [a, b] = (grass ? look.blades : [look.stone, look.stone]).map((hex) => new Color(hex));
      material.onBeforeCompile = (shader) => {
        Object.assign(shader.uniforms, uniforms, { tintA: { value: a }, tintB: { value: b } });
        shader.vertexShader = shader.vertexShader
          .replace('#include <common>', `#include <common>
            attribute vec4 chance;
            uniform sampler2D heights, bare; uniform vec3 middle, tintA, tintB; uniform vec2 origin, grid, area; uniform float wind;`)
          .replace('#include <beginnormal_vertex>', `
            float turnBy = chance.w * 6.283;
            mat2 turned = mat2(cos(turnBy), sin(turnBy), -sin(turnBy), cos(turnBy));
            vec3 objectNormal = ${grass ? 'vec3(0.0, 1.0, 0.0)' : 'vec3(turned * normal.xz, normal.y).xzy'};`)
          .replace('#include <begin_vertex>', `
            vec2 spot = mod(chance.xy * ${ROOM.toFixed(1)} - middle.xz, ${ROOM.toFixed(1)}) - ${(ROOM / 2).toFixed(1)};
            float rim = max(abs(spot.x), abs(spot.y));
            spot += middle.xz;
            float ground = texture2D(heights, ((spot - origin) / ${cell.toFixed(1)} + 0.5) / grid).r;
            float free = 1.0 - smoothstep(0.15, 0.6, texture2D(bare, (spot - origin) / area).r);
            float patchy = sin(spot.x * 0.11 + sin(spot.y * 0.09) * 1.8) * sin(spot.y * 0.13 + sin(spot.x * 0.07) * 1.6) * 0.5 + 0.5;
            float size = free * smoothstep(${(ROOM / 2).toFixed(1)}, ${(ROOM * 0.33).toFixed(1)}, rim) * (0.55 + chance.z * 0.9);
            ${grass
              ? `size *= smoothstep(${low.toFixed(1)}, ${(low + 0.8).toFixed(1)}, ground) * (1.0 - smoothstep(${(high * 0.75).toFixed(1)}, ${high.toFixed(1)}, ground)) * smoothstep(${(1 - share).toFixed(2)}, ${(1.25 - share).toFixed(2)}, patchy + chance.z * 0.25);`
              : 'size *= smoothstep(0.35, 0.8, ground) * (0.4 + chance.z * chance.z * 1.6) * step(0.45, fract(chance.w * 7.0) * 0.5 + (1.0 - patchy) * 0.6);'}
            vec3 local = position * size;
            local.xz = turned * local.xz;
            ${grass ? 'local.xz += vec2(sin(wind * 1.9 + spot.x * 0.3 + spot.y * 0.2), cos(wind * 1.4 + spot.y * 0.35)) * 0.16 * position.y * size;' : ''}
            vec3 transformed = vec3(spot.x, ground - 0.03, spot.y) + local;`)
          .replace('#include <color_vertex>', '#include <color_vertex>\nvColor.rgb *= mix(tintA, tintB, chance.z) * (0.85 + 0.3 * fract(chance.w * 5.0));');
      };
      if (grass) {
        const before = material.onBeforeCompile;
        material.onBeforeCompile = (shader, renderer) => {
          before.call(material, shader, renderer);
          // Lit like the ground it stands on from either side, or half the blades would be black.
          shader.fragmentShader = shader.fragmentShader.replace('#include <normal_fragment_begin>', 'vec3 normal = normalize(vNormal);\nvec3 nonPerturbedNormal = normal;');
        };
      }
      material.customProgramCacheKey = () => `cover${grass}${low}/${high}/${share}/${cell}`;
      const mesh = new Mesh(g, material);
      mesh.frustumCulled = false;
      mesh.receiveShadow = true;
      return mesh;
    };
    this.meshes = [make(tuft(), true, 61), make(pebble(), false, 62)];
  }

  setCount(count: number) {
    this.meshes[0].geometry.instanceCount = Math.min(MOST, count);
    this.meshes[1].geometry.instanceCount = Math.min(MOST, Math.round(count * 0.35));
    for (const mesh of this.meshes) mesh.visible = count > 0;
  }

  update(camera: PerspectiveCamera) {
    camera.getWorldDirection(this.forward).setY(0).normalize();
    // Mostly ahead: nobody sees what is behind them.
    this.middle.value.copy(camera.position).addScaledVector(this.forward, ROOM * 0.36);
  }

  dispose() {
    this.mask.dispose();
  }
}

/** White where a road, a building, a lake or running lava is. */
function roads(track: Track) {
  const { minX, maxX, minZ, maxZ } = track.bounds;
  const cols = Math.ceil((maxX - minX) / CELL);
  const rows = Math.ceil((maxZ - minZ) / CELL);
  const data = new Uint8Array(cols * rows);
  const stamp = (x: number, z: number, radius: number) => {
    const [cx, cz, r] = [(x - minX) / CELL - 0.5, (z - minZ) / CELL - 0.5, radius / CELL];
    for (let j = Math.max(0, Math.floor(cz - r - 1)); j <= Math.min(rows - 1, cz + r + 1); j++) {
      for (let i = Math.max(0, Math.floor(cx - r - 1)); i <= Math.min(cols - 1, cx + r + 1); i++) {
        const k = j * cols + i;
        data[k] = Math.max(data[k], Math.max(0, Math.min(1, r - Math.hypot(i - cx, j - cz) + 0.7)) * 255);
      }
    }
  };
  for (const ribbon of track.ribbons) for (let i = 0; i < ribbon.count; i++) stamp(ribbon.x[i], ribbon.z[i], ribbon.half[i] + 1.2);
  for (const o of track.obstacles) stamp(o.x, o.z, o.radius * 0.8);
  for (const l of track.lakes) stamp(l.x, l.z, l.radius + 3);
  for (const { points, width } of track.streams) {
    points.forEach(([bx, bz], i) => {
      const [ax, az] = points[Math.max(0, i - 1)];
      const n = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az) / 2));
      for (let k = 0; k <= n; k++) stamp(ax + ((bx - ax) * k) / n, az + ((bz - az) * k) / n, width + 2);
    });
  }
  const texture = new DataTexture(data, cols, rows, RedFormat);
  texture.unpackAlignment = 1;
  texture.minFilter = texture.magFilter = LinearFilter;
  texture.needsUpdate = true;
  return texture;
}
