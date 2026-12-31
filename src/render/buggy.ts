import { AdditiveBlending, CylinderGeometry, DoubleSide, Group, InstancedMesh, LatheGeometry, Matrix4, Mesh, MeshBasicMaterial, MeshStandardMaterial, Quaternion, TorusGeometry, Vector2, Vector3, type BufferGeometry, type Material } from 'three';
import { config, dimensions } from '../config';
import { lerp } from '../core/math';
import { STUN, type Vehicle } from '../physics/vehicle';
import { BUGGIES, DRIVERS } from '../race/roster';
import { carParts, wheelGeometry, wheelLook, type CarParts } from './cars';
import { coilGeometry, driverParts, type DriverParts } from './drivers';
import { merge, paint } from './geometry';
import { glows, toy } from './materials';
import { color, palette } from './palette';

const UP = new Vector3(0, 1, 0);
const FORWARD = new Vector3(0, 0, 1);
const SIDE = new Vector3(1, 0, 0);
const TUMBLE = new Vector3(1, 0.15, 0.35).normalize();

/** A part stretched between a point on the body and a point on the wheel hub. */
interface Link {
  mesh: Mesh;
  top: Vector3;
  hub: Vector3;
}

const shared: { arm?: BufferGeometry; coil?: BufferGeometry; wheel?: BufferGeometry; flame?: BufferGeometry; glass?: MeshStandardMaterial } = {};
const R = dimensions.wheelRadius;
const drivers = new Map<string, DriverParts>();
const driverFor = (id: string) => {
  let parts = drivers.get(id);
  if (!parts) drivers.set(id, (parts = driverParts(id)));
  return parts;
};
/** Near and far tyres for each car, built once. */
const tyres = new Map<string, [BufferGeometry, BufferGeometry]>();
const tyresFor = (id: string) => {
  let pair = tyres.get(id);
  if (!pair) tyres.set(id, (pair = [wheelGeometry(true, wheelLook(id), R), wheelGeometry(false, wheelLook(id), R)]));
  return pair;
};

/** A flame's length in exhaust radii. */
const FLAME_LENGTH = 17;
/** A bright core in a coloured sheath, one exhaust radius wide where it leaves the hole and one unit long. */
const flameGeometry = () => {
  const lathe = (points: [r: number, z: number][]) => new LatheGeometry(points.map(([r, z]) => new Vector2(r, z)), 12).rotateX(Math.PI / 2);
  return merge([
    paint(lathe([[0.75, 0], [1.25, 0.07], [1.5, 0.18], [1.2, 0.42], [0.6, 0.75], [0, 1]]), palette.thrust, 1.4),
    paint(lathe([[0.45, 0], [0.8, 0.1], [0.65, 0.3], [0, 0.62]]), '#fff0fb', 1.5),
  ]);
};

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
  private shell: Mesh;
  /** The car near and far away. */
  private parts: [near: CarParts, far: CarParts];
  private glass: Mesh | null = null;
  private tyres: [BufferGeometry, BufferGeometry];
  /** Spins and flips the whole model without touching the physics. */
  private stunt = new Group();
  private wheels: { steer: Group; spin: Group; tyre: Mesh; links: Link[]; raise: number }[] = [];
  private flames: InstancedMesh;
  private flame = 0;
  /** 0 usually, 1 with the street lights cut: its own lights are then all there is to see of it. */
  night = 0;
  private squash = 0;
  private squashSpeed = 0;
  private landings = 0;
  private hops = 0;
  private driver = new Group();
  private head: Mesh;
  private arms: Mesh[] = [];
  private steering: Mesh;
  private brakeLights = new MeshBasicMaterial();
  private lights = new MeshBasicMaterial({ vertexColors: true });
  private brakeGlow = 0;
  private rock = 0;
  private time = Math.random() * 10;
  private cheer = 0;
  /** Seconds left of a celebratory arm-pump reaction (knockout, clean hop, surge, hit landed). */
  private celebrate = 0;
  private from = new Vector3();
  private along = new Vector3();
  private twist = new Quaternion();
  private place = new Matrix4();

  constructor(private vehicle: Vehicle, buggy: number, driver: number, tint: string) {
    const paintwork = toy({ roughness: 0.27, metalness: 0.18 }, this.open, 0, 0, 0.24, { value: color(tint) });
    // Dust clings to panels, but tyres turn, so it would show as a pale patch on them.
    const running = toy({ roughness: 0.27, metalness: 0.18 }, this.open, 0, 0, 0.12);
    const add = (geometry: BufferGeometry, material: Material, parent: Group = this.body) => {
      const mesh = new Mesh(geometry, material);
      mesh.receiveShadow = material === paintwork || material === running;
      // Small parts sit inside the body's own shadow.
      mesh.castShadow = mesh.receiveShadow && (parent === this.body || material === running);
      parent.add(mesh);
      return mesh;
    };
    const { id } = BUGGIES[buggy];
    this.parts = carParts(id);
    const [parts] = this.parts;
    this.tyres = tyresFor(id);
    this.shell = add(parts.body, paintwork);
    glows(add(parts.glow, this.lights));
    glows(add(parts.brakes, this.brakeLights));

    if (parts.glass) {
      shared.glass ??= new MeshStandardMaterial({ color: '#bfe6ee', roughness: 0.06, metalness: 0.2, transparent: true, opacity: 0.26, depthWrite: false, side: DoubleSide });
      this.glass = add(parts.glass, shared.glass);
    }

    const who = driverFor(DRIVERS[driver].id);
    const { seat } = parts;
    // Scaled about the seat, so a bigger driver still sits on it.
    this.driver.scale.setScalar(seat.size);
    this.driver.position.set(0, seat.y, seat.z + 0.34 * (1 - seat.size));
    add(who.torso, paintwork, this.driver);
    this.head = add(who.head, paintwork, this.driver);
    this.head.position.set(0, 0.68, 0.32);
    for (const s of [-1, 1]) {
      const arm = add(who.arm, paintwork, this.driver);
      arm.position.set(s * 0.25, 0.6, 0.28);
      this.arms.push(arm);
    }
    this.steering = add((shared.wheel ??= paint(new TorusGeometry(0.17, 0.035, 8, 24), palette.rubber)), paintwork, this.driver);
    this.steering.position.set(0, 0.46, -0.16);
    this.body.add(this.driver);
    this.stunt.add(this.body);
    this.group.add(this.stunt);

    // One flame for each hole. Each grows out of its own, so none leaves it as the boost builds up or dies down.
    this.flames = glows(
      new InstancedMesh(
        (shared.flame ??= flameGeometry()),
        new MeshBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.8, blending: AdditiveBlending, depthWrite: false }),
        parts.exhausts.length,
      ),
    );
    this.flames.frustumCulled = false;
    this.flames.visible = false;
    this.body.add(this.flames);

    shared.arm ??= paint(new CylinderGeometry(0.036, 0.036, 1, 6), palette.steel);
    shared.coil ??= coilGeometry();
    const look = wheelLook(id);
    for (const wheel of vehicle.wheels) {
      const steer = new Group();
      const spin = new Group();
      steer.position.copy(wheel.mount);
      const outside = Math.sign(wheel.mount.x);
      const tyre = add(this.tyres[0], running, spin);
      const [size, width] = wheel.front ? look.front : look.rear;
      tyre.scale.set(width, size, size);
      steer.add(spin);
      this.stunt.add(steer);
      // Swing arms and a coil spring, stretched between body and hub every frame.
      const { z: at } = wheel.mount;
      const inward = at < 0 ? 0.32 : -0.32;
      const link = (geometry: BufferGeometry, top: Vector3, hub: Vector3) => ({ mesh: add(geometry, paintwork, this.stunt), top, hub });
      this.wheels.push({
        steer, spin, tyre, raise: (size - 1) * R,
        links: [
          link(shared.arm, new Vector3(outside * 0.42, -0.16, at + inward), new Vector3(outside * 0.76, 0, at)),
          link(shared.arm, new Vector3(outside * 0.42, -0.16, at - inward), new Vector3(outside * 0.76, 0, at)),
          ...(look.covered ? [] : [link(shared.coil, new Vector3(outside * 0.5, 0.36, at), new Vector3(outside * 0.72, 0.06, at))]),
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

    // Spin-outs and the rock of a hop are pure show.
    const { stun, stunLeft } = vehicle;
    const spinning = stun === STUN.spin ? stunLeft / config.race.spinTime : 0;
    this.stunt.quaternion.setFromAxisAngle(UP, spinning ? (1 - (1 - spinning) ** 0.7) * Math.PI * 6 : 0);
    if (stun === STUN.launch) {
      // One heavy tumble while it is in the air. A full turn, so it lands as it left.
      const k = Math.min(1, (config.race.spinTime - stunLeft) / 0.8);
      this.stunt.quaternion.setFromAxisAngle(TUMBLE, Math.max(0, k * (2 - k)) * Math.PI * 2);
    } else if (stun === STUN.shove) {
      const k = Math.min(1, stunLeft / config.hits.discTime);
      this.stunt.quaternion.setFromAxisAngle(UP, Math.sin(k * Math.PI * 3) * 0.75 * k).multiply(this.twist.setFromAxisAngle(FORWARD, Math.sin(k * Math.PI * 2) * 0.3 * k));
    }
    // Nose up as it leaves, down as it falls, eased so a landing or a long drop never snaps it.
    const { strength, gravity, tilt } = config.hop;
    const k = vehicle.hopped ? Math.min(1, (vehicle.airTime * gravity * config.air.gravity) / (2 * strength)) : 0;
    this.rock += (Math.sin(k * Math.PI * 2) * tilt - this.rock) * Math.min(1, dt * 16);
    this.stunt.quaternion.multiply(this.twist.setFromAxisAngle(SIDE, this.rock));
    this.group.visible = !(vehicle.immuneLeft > 0 && vehicle.stunLeft === 0 && Math.sin(this.time * 26) > 0.55);

    const angle = lerp(previous.wheelAngle, current.wheelAngle, alpha);
    const detailed = distance < 26;
    this.shell.geometry = this.parts[detailed ? 0 : 1].body;
    if (this.glass) this.glass.visible = detailed;
    this.wheels.forEach(({ steer, spin, tyre, links, raise }, i) => {
      tyre.geometry = this.tyres[detailed ? 0 : 1];
      steer.position.y = raise + dimensions.mountY - config.suspension.restLength + lerp(previous.compression[i], current.compression[i], alpha);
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
    this.brakeLights.color.copy(BRAKE).multiplyScalar(off ? 0.1 : (0.5 + this.brakeGlow * 2) * (1 + this.night * 9));
    this.lights.color.setScalar(off ? 0.12 : (0.75 + vehicle.throttle * 0.35 + this.flame * 0.5) * (1 + this.night * 9));
    this.flame = vehicle.boost.power;
    this.flames.visible = this.flame > 0.02;
    if (this.flames.visible) this.animateFlames();
  }

  private animateFlames() {
    this.parts[0].exhausts.forEach(({ at, way, r }, i) => {
      const flicker = this.time * 60 + i * 1.7;
      const wide = r * (0.6 + 0.4 * this.flame);
      const long = r * FLAME_LENGTH * this.flame * (1 + 0.16 * Math.sin(flicker) + 0.1 * Math.sin(flicker * 2.3));
      this.flames.setMatrixAt(i, this.place.compose(at, this.twist.setFromUnitVectors(FORWARD, way), this.along.set(wide, wide, long)));
    });
    this.flames.instanceMatrix.needsUpdate = true;
  }

  /** Brief fist-pump reaction from the driver. */
  react(seconds = 1.4) {
    this.celebrate = Math.max(this.celebrate, seconds);
  }

  /** Steers with the wheel, throws both arms up to cheer, and flops about when hit. */
  private animateDriver(dt: number) {
    const { vehicle, time } = this;
    this.celebrate = Math.max(0, this.celebrate - dt);
    const ease = Math.min(1, dt * 8);
    const hit = vehicle.stunLeft > 0 ? 1 : 0;
    const happy = this.mood === 'cheer' || this.celebrate > 0 || (vehicle.hopped && vehicle.airTime > 0.08) ? 1 : 0;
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
    if (this.vehicle.hops !== this.hops) {
      this.hops = this.vehicle.hops;
      this.squashSpeed -= 3.4 * squash;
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

  /** Pressed flat by whoever landed on it, 0 to 1. The wheels stay on the ground. `at` is where the wreck has slid to. */
  flatten(k: number, at: Vector3, height: number) {
    const y = 1 - 0.66 * k;
    this.stunt.scale.set(1 + 0.3 * k, y, 1 + 0.18 * k);
    this.position.copy(at);
    this.group.position.copy(at);
    this.group.position.y -= height * (1 - y);
    this.flames.visible = false;
    this.group.visible = true;
  }

  /** Restore normal scale after respawning from a flatten. */
  unflatten() {
    this.stunt.scale.set(1, 1, 1);
  }

  /** Drop onto its springs, for a car that has just been picked. */
  settle() {
    this.squashSpeed += 3.2;
  }

  dispose() {
    this.group.removeFromParent();
    this.flames.dispose();
    // The models are shared by everyone in the same car, so they stay.
    const materials = new Set<Material>();
    this.group.traverse((o) => o instanceof Mesh && materials.add(o.material as Material));
    for (const m of materials) if (m !== shared.glass) m.dispose();
  }
}
const BRAKE = color(palette.coral);

/** A whole buggy with its driver as one shape, for holograms. */
export function solidBuggy(buggy: number, driver: number): BufferGeometry {
  const parts = carParts(BUGGIES[buggy].id)[1];
  const { y, size } = parts.seat;
  const who = driverParts(DRIVERS[driver].id);
  const tyre = wheelGeometry(false, wheelLook(BUGGIES[buggy].id), R);
  return merge([
    parts.body.clone(), who.torso.scale(size, size, size).translate(0, y, 0), who.head.translate(0, 0.68, 0.32).scale(size, size, size).translate(0, y, 0),
    ...[[-1, -1], [1, -1], [-1, 1], [1, 1]].map(([x, z]) => tyre.clone().translate(x * dimensions.wheelX, -0.32, z * dimensions.wheelZ)),
  ]);
}
