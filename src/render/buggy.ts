import { AdditiveBlending, ConeGeometry, CylinderGeometry, Group, Mesh, MeshBasicMaterial, Quaternion, TorusGeometry, Vector3, type BufferGeometry, type Material } from 'three';
import { config, dimensions } from '../config';
import { lerp } from '../core/math';
import { STUN, type Vehicle } from '../physics/vehicle';
import { BUGGIES, DRIVERS } from '../race/roster';
import { buggyParts, coilGeometry, driverParts, wheelGeometry } from './buggyModels';
import { merge, paint } from './geometry';
import { glows, toy } from './materials';
import { color, palette } from './palette';

const UP = new Vector3(0, 1, 0);
const FORWARD = new Vector3(0, 0, 1);

/** A part stretched between a point on the body and a point on the wheel hub. */
interface Link {
  mesh: Mesh;
  top: Vector3;
  hub: Vector3;
}

const shared: { tyre?: BufferGeometry; farTyre?: BufferGeometry; arm?: BufferGeometry; coil?: BufferGeometry } = {};

export type Mood = 'drive' | 'cheer';

/** One racer's buggy and driver, posed each frame between the last two physics steps. */
export class BuggyView {
  readonly group = new Group();
  readonly position = new Vector3();
  readonly rotation = new Quaternion();
  /** How much sky it sees, for the dim cave. */
  readonly open = { value: 1 };
  mood: Mood = 'drive';
  /** Everything but the wheels, so it can squash without them. */
  private body = new Group();
  /** Spins and flips the whole model without touching the physics. */
  private stunt = new Group();
  private wheels: { steer: Group; spin: Group; tyre: Mesh; links: Link[] }[] = [];
  private flames: Mesh;
  private flame = 0;
  private squash = 0;
  private squashSpeed = 0;
  private landings = 0;
  private driver = new Group();
  private head: Mesh;
  private arms: Mesh[] = [];
  private steering: Mesh;
  private brakeLights = new MeshBasicMaterial();
  private lights = new MeshBasicMaterial({ vertexColors: true });
  private brakeGlow = 0;
  private time = Math.random() * 10;
  private cheer = 0;
  private from = new Vector3();
  private along = new Vector3();
  private twist = new Quaternion();

  constructor(private vehicle: Vehicle, buggy: number, driver: number, tint: string) {
    const paintwork = toy({ roughness: 0.36 }, this.open);
    const add = (geometry: BufferGeometry, material: Material, parent: Group = this.body) => {
      const mesh = new Mesh(geometry, material);
      mesh.castShadow = mesh.receiveShadow = material === paintwork;
      parent.add(mesh);
      return mesh;
    };
    const parts = buggyParts(BUGGIES[buggy].id, tint);
    add(parts.body, paintwork);
    glows(add(parts.glow, this.lights));
    glows(add(parts.brakes, this.brakeLights));

    const who = driverParts(DRIVERS[driver].id);
    this.driver.position.y = parts.seatY;
    add(who.torso, paintwork, this.driver);
    this.head = add(who.head, paintwork, this.driver);
    this.head.position.set(0, 0.68, 0.32);
    for (const s of [-1, 1]) {
      const arm = add(who.arm, paintwork, this.driver);
      arm.position.set(s * 0.25, 0.6, 0.28);
      this.arms.push(arm);
    }
    this.steering = add(paint(new TorusGeometry(0.17, 0.035, 6, 18), palette.rubber), paintwork, this.driver);
    this.steering.position.set(0, 0.46, -0.16);
    this.body.add(this.driver);
    this.stunt.add(this.body);
    this.group.add(this.stunt);

    const { x, y, z } = parts.thrusters;
    const cone = (r: number, l: number, s: number) => new ConeGeometry(r, l, 12, 1, true).rotateX(Math.PI / 2).translate(s * x, y, l / 2);
    this.flames = glows(
      add(
        merge([-1, 1].flatMap((s) => [paint(cone(0.17, 1.7, s), palette.cyan, 1.3), paint(cone(0.09, 1.05, s), '#ffffff', 1.4)])),
        new MeshBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.8, blending: AdditiveBlending, depthWrite: false }),
      ),
    );
    this.flames.position.z = z;

    shared.tyre ??= wheelGeometry();
    shared.farTyre ??= wheelGeometry(false);
    shared.arm ??= paint(new CylinderGeometry(0.045, 0.045, 1, 7), palette.metal);
    shared.coil ??= coilGeometry();
    for (const wheel of vehicle.wheels) {
      const steer = new Group();
      const spin = new Group();
      steer.position.copy(wheel.mount);
      const outside = Math.sign(wheel.mount.x);
      const tyre = add(shared.tyre, paintwork, spin);
      steer.add(spin);
      this.stunt.add(steer);
      // Swing arms and a coil spring, stretched between body and hub every frame.
      const { z: at } = wheel.mount;
      const inward = at < 0 ? 0.32 : -0.32;
      const link = (geometry: BufferGeometry, top: Vector3, hub: Vector3) => ({ mesh: add(geometry, paintwork, this.stunt), top, hub });
      this.wheels.push({
        steer, spin, tyre,
        links: [
          link(shared.arm, new Vector3(outside * 0.42, -0.16, at + inward), new Vector3(outside * 0.76, 0, at)),
          link(shared.arm, new Vector3(outside * 0.42, -0.16, at - inward), new Vector3(outside * 0.76, 0, at)),
          link(shared.coil, new Vector3(outside * 0.5, 0.36, at), new Vector3(outside * 0.72, 0.06, at)),
        ],
      });
    }
  }

  /** `distance` is how far the camera is; small moving parts are dropped far away. */
  update(alpha: number, dt: number, distance = 0) {
    const { vehicle } = this;
    const { previous, current } = vehicle;
    this.time += dt;
    this.position.lerpVectors(previous.position, current.position, alpha).add(vehicle.drawOffset);
    this.rotation.slerpQuaternions(previous.rotation, current.rotation, alpha);
    this.group.position.copy(this.position);
    this.group.quaternion.copy(this.rotation);

    // Spin-outs and tricks are pure show.
    const spinning = vehicle.stun === STUN.spin ? vehicle.stunLeft / config.race.spinTime : 0;
    const trick = vehicle.trickLeft > 0 ? 1 - vehicle.trickLeft / config.hop.trickTime : 0;
    this.stunt.quaternion.setFromAxisAngle(UP, spinning ? (1 - (1 - spinning) ** 0.7) * Math.PI * 6 : 0);
    if (trick) this.stunt.quaternion.multiply(this.twist.setFromAxisAngle(FORWARD, trick * Math.PI * 2 * (vehicle.steer < 0 ? 1 : -1)));
    this.group.visible = !(vehicle.immuneLeft > 0 && vehicle.stunLeft === 0 && Math.sin(this.time * 26) > 0.55);

    const angle = lerp(previous.wheelAngle, current.wheelAngle, alpha);
    const detailed = distance < 34;
    this.wheels.forEach(({ steer, spin, tyre, links }, i) => {
      tyre.geometry = detailed ? shared.tyre! : shared.farTyre!;
      steer.position.y = dimensions.mountY - config.suspension.restLength + lerp(previous.compression[i], current.compression[i], alpha);
      for (const { mesh, top, hub } of links) {
        mesh.visible = detailed;
        if (!detailed) continue;
        const from = this.from.copy(top);
        const along = this.along.set(hub.x, hub.y + steer.position.y, hub.z).sub(from);
        const length = along.length();
        mesh.position.copy(from).addScaledVector(along, 0.5);
        mesh.quaternion.setFromUnitVectors(UP, along.divideScalar(length));
        mesh.scale.y = length;
      }
      if (vehicle.wheels[i].front) steer.rotation.y = -angle;
      spin.rotation.x = -lerp(previous.spin[i], current.spin[i], alpha);
    });
    this.animateSquash(dt);
    this.animateDriver(dt);

    const off = vehicle.stun === STUN.emp && Math.sin(this.time * 47) > -0.3;
    this.brakeGlow += ((vehicle.braking ? 1 : 0) - this.brakeGlow) * Math.min(1, dt * 18);
    this.brakeLights.color.copy(BRAKE).multiplyScalar(off ? 0.1 : 0.5 + this.brakeGlow * 2);
    this.lights.color.setScalar(off ? 0.12 : 0.75 + vehicle.throttle * 0.35 + this.flame * 0.5);
    this.flame += ((vehicle.boost.active ? 1 : 0) - this.flame) * Math.min(1, dt * 14);
    this.flames.visible = this.flame > 0.02;
    const flicker = this.time * 60;
    this.flames.scale.set(this.flame, this.flame, this.flame * (1 + 0.16 * Math.sin(flicker) + 0.1 * Math.sin(flicker * 2.3)));
  }

  /** Steers with the wheel, throws both arms up to cheer, and flops about when hit. */
  private animateDriver(dt: number) {
    const { vehicle, time } = this;
    const ease = Math.min(1, dt * 8);
    const hit = vehicle.stunLeft > 0 ? 1 : 0;
    const happy = this.mood === 'cheer' || vehicle.trickLeft > 0 ? 1 : 0;
    this.cheer += (happy - this.cheer) * ease;
    this.driver.rotation.z += (vehicle.steer * 0.16 + hit * Math.sin(time * 19) * 0.25 - this.driver.rotation.z) * ease;
    this.driver.rotation.x += (hit * 0.25 - this.cheer * 0.08 - this.driver.rotation.x) * ease;
    this.head.rotation.set(hit * Math.sin(time * 23) * 0.5, -vehicle.steer * 0.45 + hit * Math.sin(time * 17) * 0.8, this.cheer * Math.sin(time * 9) * 0.2);
    this.steering.rotation.set(-0.45, 0, -vehicle.steer * 1.4);
    this.arms.forEach((arm, i) => {
      const side = i ? 1 : -1;
      const up = Math.max(this.cheer, hit * 0.8);
      const wave = Math.sin(time * 11 + i * 1.5) * 0.3 * up;
      arm.rotation.set(lerp(1.35 + side * vehicle.steer * 0.3, 2.75 + wave, up), 0, lerp(-side * 0.32, side * 0.45 + wave * 0.6, up));
    });
  }

  /** The shell flattens on landing and springs back, like a rubber toy. */
  private animateSquash(dt: number) {
    const { squash, squashSpeed } = config.suspension;
    if (this.vehicle.landings !== this.landings) {
      this.landings = this.vehicle.landings;
      this.squashSpeed += Math.min(this.vehicle.landingSpeed, 14) * 0.42 * squash;
    }
    for (let left = dt; left > 0; left -= 1 / 120) {
      const h = Math.min(left, 1 / 120);
      this.squashSpeed += (-squashSpeed * squashSpeed * this.squash - 0.75 * squashSpeed * this.squashSpeed) * h;
      this.squash = Math.max(-0.3, Math.min(0.4, this.squash + this.squashSpeed * h));
    }
    const y = 1 - this.squash;
    this.body.scale.set(1 + this.squash * 0.45, y, 1 + this.squash * 0.3);
    this.body.position.y = dimensions.body.bottom * (1 - y); // squash down onto the floor pan
  }

  dispose() {
    this.group.removeFromParent();
    this.group.traverse((o) => {
      if (!(o instanceof Mesh)) return;
      if (!Object.values(shared).includes(o.geometry)) o.geometry.dispose();
      (o.material as Material).dispose();
    });
  }
}
const BRAKE = color(palette.coral);

/** A whole buggy with its driver as one shape, for holograms. */
export function solidBuggy(buggy: number, driver: number): BufferGeometry {
  const parts = buggyParts(BUGGIES[buggy].id, palette.cyan);
  const who = driverParts(DRIVERS[driver].id);
  const tyre = wheelGeometry();
  return merge([
    parts.body, who.torso.translate(0, parts.seatY, 0), who.head.translate(0, 0.68 + parts.seatY, 0.32),
    ...[[-1, -1], [1, -1], [-1, 1], [1, 1]].map(([x, z]) => tyre.clone().translate(x * dimensions.wheelX, -0.32, z * dimensions.wheelZ)),
  ]);
}
