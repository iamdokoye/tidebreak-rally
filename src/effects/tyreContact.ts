import { DynamicDrawUsage, InstancedBufferAttribute, InstancedMesh, Matrix4, PlaneGeometry, Quaternion, ShaderMaterial, Vector3 } from 'three';
import { config, dimensions } from '../config';
import { clamp } from '../core/math';
import type { Vehicle } from '../physics/vehicle';

/** Four tyres and the floor pan. */
const EACH = 5;

/**
 * Where the car meets the road: a tight, dark patch under each tyre and a softer one under the floor.
 * Each gets darker and broader with the weight on it, so the outside tyres visibly take the load in a turn.
 */
export class TyreContact {
  readonly mesh: InstancedMesh<PlaneGeometry, ShaderMaterial>;
  private load: InstancedBufferAttribute;
  private m = new Matrix4();
  private p = new Vector3();
  private s = new Vector3();

  constructor(private vehicles: Vehicle[]) {
    const count = vehicles.length * EACH;
    const geometry = new PlaneGeometry(2, 2).rotateX(-Math.PI / 2);
    this.load = new InstancedBufferAttribute(new Float32Array(count), 1).setUsage(DynamicDrawUsage);
    geometry.setAttribute('load', this.load);
    this.mesh = new InstancedMesh(
      geometry,
      new ShaderMaterial({
        transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -5, polygonOffsetUnits: -5,
        vertexShader: /* glsl */ `
          attribute float load;
          varying float vLoad;
          varying vec2 vAt;
          void main() {
            vLoad = load;
            vAt = position.xz;
            gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.0);
          }`,
        fragmentShader: /* glsl */ `
          varying float vLoad;
          varying vec2 vAt;
          void main() {
            // Squarer than a circle, like the footprint of a car.
            vec2 q = vAt * vAt;
            float k = 1.0 - smoothstep(0.42, 1.0, sqrt(sqrt(dot(q, q))));
            // Shade keeps a little of the sky's blue; pure black would look like a hole.
            gl_FragColor = vec4(vec3(0.012, 0.01, 0.018), k * vLoad);
            #include <tonemapping_fragment>
            #include <colorspace_fragment>
          }`,
      }),
      count,
    );
    this.mesh.instanceMatrix.setUsage(DynamicDrawUsage);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 2;
  }

  /** Placed from the drawn pose, not the physics step, so it never slips against the car. */
  follow(i: number, position: Vector3, rotation: Quaternion, shown: boolean) {
    const vehicle = this.vehicles[i];
    const { suspension, air } = config;
    const rest = air.gravity / (4 * suspension.stiffness);
    const low = dimensions.mountY - suspension.restLength - dimensions.wheelRadius + 0.04;
    let sum = 0;
    vehicle.wheels.forEach(({ mount, grounded }, k) => {
      const squeeze = vehicle.current.compression[k];
      const weight = shown && grounded ? clamp(squeeze / rest, 0, 2) : 0;
      sum += weight;
      const size = weight > 0 ? 0.85 + weight * 0.2 : 0;
      this.put(i * EACH + k, position, rotation, mount.x, low + squeeze, mount.z, 0.52 * size, 1.05 * size, clamp(0.5 + weight * 0.32, 0, 0.95));
    });
    const [a, b, c, d] = vehicle.current.compression;
    const on = sum > 0 ? 1 : 0;
    this.put(i * EACH + 4, position, rotation, 0, low + (a + b + c + d) / 4, 0, 1.75 * on, 2.75 * on, clamp(sum * 0.18, 0, 0.72));
    this.load.needsUpdate = this.mesh.instanceMatrix.needsUpdate = true;
  }

  private put(at: number, position: Vector3, rotation: Quaternion, x: number, y: number, z: number, width: number, length: number, load: number) {
    this.p.set(x, y, z).applyQuaternion(rotation).add(position);
    this.mesh.setMatrixAt(at, this.m.compose(this.p, rotation, this.s.set(width, 1, length)));
    this.load.setX(at, load);
  }
}
