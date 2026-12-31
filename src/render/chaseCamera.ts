import { PerspectiveCamera, Quaternion, Vector3 } from 'three';
import { config } from '../config';
import { angleDelta, clamp, damp, lerp, Spring } from '../core/math';
import type { Vehicle } from '../physics/vehicle';
import { Shake } from '../effects/screen';
import type { Track } from '../track/track';

/**
 * Sprung chase camera. The springs act on angle, height and distance rather than
 * on raw position, so the buggy never judders in frame at high speed.
 */
export class ChaseCamera {
  readonly camera = new PerspectiveCamera(60, 1, 0.3, 3400);
  private yaw = new Spring();
  private height = new Spring();
  private distance = new Spring();
  private look = new Spring();
  private fov = new Spring();
  /** Extra height needed to see over ground between the camera and the buggy. */
  private lift = 0;
  private forward = new Vector3();
  private target = new Vector3();
  readonly shake = new Shake();
  /** Look back, held by a key. */
  behind = false;
  /** Extra turn around the buggy, for the finish. */
  orbit = 0;

  constructor(
    private vehicle: Vehicle,
    /** What it follows. */
    public view: { position: Vector3; rotation: Quaternion },
    private track: Track,
  ) {}

  resize(width: number, height: number) {
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
  }

  /** Watch another car. */
  follow(vehicle: Vehicle, view: ChaseCamera['view']) {
    [this.vehicle, this.view] = [vehicle, view];
    this.snap();
  }

  /** Cut straight to the right place, after a respawn. */
  snap() {
    this.forward.set(0, 0, -1).applyQuaternion(this.vehicle.current.rotation);
    this.yaw.snap(Math.atan2(-this.forward.x, -this.forward.z));
    this.height.snap(this.vehicle.current.position.y);
    this.distance.snap(config.camera.distance);
    this.look.snap(0);
    this.fov.snap(config.camera.fov);
    this.lift = 0;
  }

  update(dt: number, shakeScale = 1) {
    const c = config.camera;
    const { velocity, boost } = this.vehicle;
    const p = this.view.position;
    const ground = Math.hypot(velocity.x, velocity.z);
    const speed = clamp(ground / config.engine.maxSpeed, 0, 1);

    // Between the nose and the direction of travel, so drifts show the buggy's flank.
    this.forward.set(0, 0, -1).applyQuaternion(this.view.rotation);
    let want = Math.atan2(-this.forward.x, -this.forward.z);
    if (this.vehicle.forwardSpeed > 3) {
      const travel = Math.atan2(-velocity.x, -velocity.z);
      want += angleDelta(want, travel) * c.driftSwing * clamp((ground - 3) / 6, 0, 1);
    }
    const yaw = this.yaw.update(this.yaw.value + angleDelta(this.yaw.value, want), c.yawSpring, dt) + this.orbit;
    // Stay low while the buggy hops, so it is seen to leave the ground.
    const above = this.vehicle.hopped ? clamp(p.y - this.vehicle.rideHeight - this.groundAt(p.x, p.z, p.y), 0, 3) : 0;
    const height = this.height.update(p.y - above * (1 - config.hop.cameraFollow), c.heightSpring, dt);
    const back = this.distance.update(c.distance + c.speedPull * speed + c.boostPull * boost.power, c.pullSpring, dt);

    const side = this.behind ? -1 : 1;
    const position = this.camera.position.set(p.x + Math.sin(yaw) * back * side, height + c.height, p.z + Math.cos(yaw) * back * side);
    this.keepClear(position, p, dt);

    // Turn the gaze into the corner, further than the camera itself has swung.
    // In a drift it follows the road being taken, not the nose, which swings from side to side.
    const turning = clamp(lerp(this.vehicle.angular.y, this.yaw.velocity, this.vehicle.driftAmount), -1.6, 1.6) * speed;
    const gaze = yaw + this.look.update(turning * c.lookInto, 5, dt);
    this.target.set(p.x - Math.sin(gaze) * c.lookAhead * side, (height + p.y) / 2 + 0.5, p.z - Math.cos(gaze) * c.lookAhead * side);
    this.shake.update(dt, c.shake * shakeScale);
    this.target.y += this.shake.y;
    this.camera.lookAt(this.target);
    this.camera.translateX(this.shake.x);
    this.camera.rotateZ(this.shake.roll);

    // Tall screens see less to the sides, so widen them.
    const tall = clamp(1.2 - this.camera.aspect, 0, 0.7) * 28;
    const fov = c.fov + c.fovSpeed * speed * speed + c.fovBoost * boost.power;
    this.camera.fov = this.fov.update(fov, 6, dt) + tall;
    this.camera.updateProjectionMatrix();
  }

  /** Never inside a rock, trunk, ramp or the ground, and never with ground hiding the buggy. */
  private keepClear(camera: Vector3, buggy: Vector3, dt: number) {
    const { clearance } = config.camera;
    this.track.collide(camera.x, camera.z, 0.6, Math.min(camera.y - 0.4, buggy.y + 1), (nx, nz, depth) => {
      camera.x += nx * depth;
      camera.z += nz * depth;
    });

    let lift = 0;
    for (const f of [0.4, 0.6, 0.8]) {
      const top = this.groundAt(buggy.x + (camera.x - buggy.x) * f, buggy.z + (camera.z - buggy.z) * f, buggy.y + 2) + 0.3;
      lift = Math.max(lift, buggy.y + (top - buggy.y) / f - camera.y);
    }
    this.lift += (Math.min(lift, 6) - this.lift) * damp(9, dt);
    camera.y += this.lift;

    // Whatever the springs say, stay above what is directly below, near clip plane included.
    for (const [dx, dz] of [[0, 0], [0.4, 0], [-0.4, 0], [0, 0.4], [0, -0.4]]) {
      camera.y = Math.max(camera.y, this.groundAt(camera.x + dx, camera.z + dz, camera.y) + clearance);
    }
  }

  /** What is underfoot at about this height, so a deck overhead is not mistaken for ground. Never below the sea. */
  private groundAt(x: number, z: number, y: number) {
    return Math.max(0.1, this.track.heightAt(x, z, y));
  }
}
