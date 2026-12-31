import { ConeGeometry, DoubleSide, Group, Mesh, MeshBasicMaterial, ShaderMaterial, SpotLight, Vector3 } from 'three';
import { TargetMark } from '../effects/targetMark';
import { targetOf } from '../race/items';
import { sampleGhost, type GhostRun } from '../race/ghost';
import { clamp } from '../core/math';
import { Debris } from '../effects/debris';
import { ItemViews } from '../effects/itemViews';
import { RacerEffects } from '../effects/racerEffects';
import { SpeedStreaks } from '../effects/screen';
import { SeaSpray } from '../effects/seaSpray';
import { TyreContact } from '../effects/tyreContact';
import { TyreMarks } from '../effects/tyreMarks';
import { WheelRays } from '../effects/wheelRays';
import { TELL } from '../race/boss';
import type { Race, RaceEvent } from '../race/race';
import { paintOf } from '../race/roster';
import { BuggyView, solidBuggy } from './buggy';
import { ChaseCamera } from './chaseCamera';
import { openness } from './ground';
import { glows, lamp } from './materials';
import { color, palette } from './palette';
import type { Quality } from './quality';
import type { Scenery } from './scenery';
import type { Stage } from './stage';
import { additive } from './scenery';

const TINT: Record<string, string> = { emp: palette.cyan, decoy: palette.cyan, shield: palette.cyan, frost: '#88f4ff', surge: palette.gold, mine: palette.coral, drone: palette.coral, disc: palette.coral, scrap: palette.gold, fire: palette.coral };

/** What flies off each thing: main colour, two more, how many bits and how big. */
const BITS: Record<string, [string, string, string, number, number]> = {
  crate: ['#c98f55', '#a8713c', '#fff3e0', 18, 1.5], pots: ['#c8693f', '#e08a58', '#6b8f4e', 14, 0.9], stall: ['#c98f55', '#e2583c', '#f3dcb8', 30, 1.9],
  barrel: ['#b8623f', '#5c4a42', '#8a4a30', 5, 1], drum: ['#3a8f95', '#d9d2c4', '#2c6f74', 3, 0.8], palm: ['#5f9a45', '#8fbf57', '#96633f', 14, 1.3],
  boat: ['#a8713c', '#fff3e0', '#c98f55', 10, 1.4], parasol: ['#e2583c', '#fff3e0', '#c98f55', 4, 0.9], nets: ['#a8713c', '#d9d2c4', '#7a5138', 6, 0.9], cone: ['#e2583c', '#fff3e0', '#e2583c', 0, 1],
  crab: ['#f3d6a4', '#e0b980', '#fff0d8', 8, 0.7],
};

/** Draws one race: every buggy, everything they kick up, and every item. */
export class RaceView {
  readonly group = new Group();
  readonly buggies: BuggyView[];
  readonly chase: ChaseCamera;
  readonly effects: RacerEffects;
  readonly rays: WheelRays;
  private items: ItemViews;
  private marks: TyreMarks;
  private contact: TyreContact;
  private debris: Debris;
  private spray: SeaSpray;
  private trail = 0;
  private streaks = new SpeedStreaks();
  private seen: { resets: number; landings: number };
  private at: Vector3[];
  private point = new Vector3();
  /** How far round the camera has drifted. */
  winding = 0;
  /** The arrow over a marked car or a boss. */
  private arrow = glows(new Mesh(new ConeGeometry(0.42, 0.8, 4).rotateX(Math.PI), lamp(palette.gold, 1.7))) as Mesh<ConeGeometry, MeshBasicMaterial>;
  /** Round whoever the front item would go for. */
  private lock = new TargetMark();
  /** Flattened cars: how long ago, and how fast they still slide. */
  private wrecks: ({ age: number; at: Vector3; slide: Vector3; gone: boolean } | null)[];
  /** Whose race the camera follows. Someone knocked out watches the best of the rest. */
  private eye: number;
  /** Seconds the boss's arrow stays red: a trick is coming. */
  private alarm = 0;
  /** Who the arrow is over, or -1. */
  mark = -1;
  /** The player's headlights, for when the street lights are cut. Only in races where that happens, as every light costs time. */
  private beam: SpotLight | null = null;
  /** Time trial ghost buggy, when racing a saved record. */
  private ghostView: { group: Group; material: ShaderMaterial; run: GhostRun } | null = null;
  /** Menus: circle the parked buggy. */
  showroom = false;
  /** The player asked for less flashing and bending of the picture. */
  private calm = false;

  constructor(private stage: Stage, private scenery: Scenery, private race: Race, readonly me: number, ghost: GhostRun | null = null) {
    const vehicles = race.racers.map((r) => r.vehicle);
    this.wrecks = vehicles.map(() => null);
    this.eye = me;
    this.buggies = race.racers.map((r) => new BuggyView(r.vehicle, r.buggy, r.driver, paintOf(r)));
    this.at = this.buggies.map((b) => b.position);
    this.chase = new ChaseCamera(vehicles[me], this.buggies[me], race.track);
    this.effects = new RacerEffects(vehicles, race.track);
    this.items = new ItemViews(race.racers, race.track);
    this.debris = new Debris(race.track, scenery.loose);
    scenery.loose.setCars(vehicles.length);
    this.spray = new SeaSpray(race.track, scenery.theme.water.swell);
    this.marks = new TyreMarks(vehicles, scenery.theme);
    this.contact = new TyreContact(vehicles);
    this.rays = new WheelRays(vehicles[me]);
    this.group.add(...this.buggies.map((b) => b.group), this.effects.group, this.items.group, this.debris.mesh, this.spray.group, this.marks.mesh, this.contact.mesh, this.rays.lines, this.streaks.mesh, this.arrow, this.lock.mesh);
    if (race.twist.trick === 'dark') {
      const beam = (this.beam = glows(new SpotLight('#ffe9c4', 0, 38, 0.4, 0.9, 1)));
      this.group.add(beam, beam.target);
    }
    if (ghost) {
      const material = new ShaderMaterial({
        ...additive, side: DoubleSide,
        uniforms: { time: { value: 0 } },
        vertexShader: /* glsl */ `
          varying vec3 vN; varying vec3 vView; varying float vY;
          void main() { vec4 v = modelViewMatrix * vec4(position, 1.0); vN = normalMatrix * normal; vView = -v.xyz; vY = position.y; gl_Position = projectionMatrix * v; }`,
        fragmentShader: /* glsl */ `
          uniform float time; varying vec3 vN; varying vec3 vView; varying float vY;
          void main() {
            float edge = pow(1.0 - abs(dot(normalize(vN), normalize(vView))), 1.5);
            float scan = 0.72 + 0.28 * sin(vY * 36.0 - time * 10.0);
            gl_FragColor = vec4(vec3(0.18, 0.72, 0.92) * (0.14 + edge * 0.72) * scan, 1.0);
          }`,
      });
      const group = new Group();
      group.add(glows(new Mesh(solidBuggy(ghost.buggy, ghost.driver), material)));
      group.visible = false;
      this.group.add(group);
      this.ghostView = { group, material, run: ghost };
    }
    stage.scene.add(this.group);
    const mine = vehicles[me];
    this.seen = { resets: mine.resets, landings: mine.landings };
    this.buggies.forEach((b) => b.update(1, 0));
    this.chase.snap();
  }

  /** Put one racer in another car, leaving everything else as it is. */
  recast(i: number, buggy: number, driver: number) {
    const racer = this.race.racers[i];
    if (racer.buggy === buggy && racer.driver === driver) return;
    Object.assign(racer, { buggy, driver });
    const old = this.buggies[i];
    const next = (this.buggies[i] = new BuggyView(racer.vehicle, buggy, driver, paintOf(racer)));
    next.open.value = old.open.value;
    next.update(1, 0);
    next.settle();
    this.at[i] = next.position;
    if (i === this.me) this.chase.view = next;
    this.group.add(next.group);
    old.dispose();
  }

  setQuality(q: Quality) {
    this.effects.amount = this.spray.amount = q.particles;
  }

  step(time: number) {
    this.marks.step(time);
  }

  /** One-off moments: impacts, puffs and shake. Sound and messages are handled elsewhere. */
  handle(e: RaceEvent) {
    const mine = e.racer === this.me;
    const { effects, chase } = this;
    const d = this.point.set(e.x, e.y, e.z).distanceTo(chase.camera.position);
    const felt = clamp(1.2 - d / 45, 0, 1);
    const tint = TINT[e.item ?? 'emp'];
    // Far-off blasts would only smear the horizon.
    const { cinema } = this.stage.pipeline;
    const ripple = (power: number) => d < 70 && !this.calm && cinema?.blast(e, power);
    switch (e.type) {
      case 'pickup': effects.burst(e.x, e.y, e.z, palette.cyan, 16, 6); break;
      case 'use':
        if (e.item === 'surge') {
          effects.burst(e.x, e.y + 0.6, e.z, palette.gold, 42, 13);
          effects.burst(e.x, e.y + 0.6, e.z, palette.thrust, 30, 11);
          this.buggies[e.racer]?.react(2);
        }
        break;
      case 'pulse': effects.burst(e.x, e.y + 0.6, e.z, palette.cyan, 50, 15); chase.shake.add(felt * 0.6); ripple(1.2); break;
      case 'blast':
        effects.burst(e.x, e.y + 0.5, e.z, e.item === 'frost' ? '#88f4ff' : palette.coral, 60, 14);
        if (e.item === 'frost') effects.burst(e.x, e.y + 0.7, e.z, '#ffffff', 36, 12);
        else effects.boom(e.x, e.y, e.z);
        chase.shake.add(felt);
        ripple(1);
        break;
      case 'hit':
        effects.burst(e.x, e.y + 0.6, e.z, tint, 34, 9);
        if (e.item !== 'emp') {
          effects.burst(e.x, e.y + 0.4, e.z, palette.gold, 40, 13);
          this.debris.scatter(e.x, e.y, e.z, this.race.racers[e.racer].vehicle.velocity, color(paintOf(this.race.racers[e.racer])), Math.round((e.item === 'disc' ? 7 : 14) * Math.max(0.4, effects.amount)));
        }
        if (e.by !== undefined && e.by >= 0) this.buggies[e.by]?.react(1.1);
        if (mine) {
          chase.shake.add(1);
          if (!this.calm) cinema?.knock(1);
        }
        break;
      case 'clash': effects.burst(e.x, e.y + 0.3, e.z, palette.gold, 46, 12); effects.burst(e.x, e.y + 0.3, e.z, tint, 24, 7); chase.shake.add(felt * 0.5); break;
      case 'block': effects.burst(e.x, e.y + 0.6, e.z, palette.cyan, 50, 11); if (mine) chase.shake.add(0.5); break;
      case 'dodge': {
        // Under the wheels and going along with the car, so the road ahead stays clear.
        const { velocity } = this.race.racers[e.racer].vehicle;
        effects.burst(e.x, e.y - 0.7, e.z, palette.cyan, mine ? 34 : 14, 13, velocity);
        if (mine) effects.burst(e.x, e.y - 0.7, e.z, palette.gold, 18, 16, velocity);
        this.buggies[e.racer]?.react(1.2);
        break;
      }
      case 'tell': this.alarm = TELL; break;
      case 'phase': effects.burst(e.x, e.y + 1.2, e.z, palette.coral, 60, 12); break;
      case 'pop': effects.burst(e.x, e.y + 0.6, e.z, tint, 30, 6); break;
      case 'bounce': effects.burst(e.x, e.y + 0.2, e.z, palette.gold, 6, 4); break;
      case 'smash': {
        const { kind } = this.race.track.breakables[e.n!];
        const speed = new Vector3(e.v?.[0] ?? 0, 0, e.v?.[1] ?? 0);
        this.scenery.smash(e.n!, speed, e);
        const bits = BITS[kind];
        if (!bits || felt <= 0) break;
        const [a, b, c, count, size] = bits;
        this.debris.scatter(e.x, e.y, e.z, speed, color(a), Math.round(count * Math.max(0.5, effects.amount)), [color(a), color(b), color(c)], size);
        effects.burst(e.x, e.y + 0.3, e.z, '#e8c79a', 8 + Math.round((e.size ?? 0) * 60), 7);
        if (mine) chase.shake.add(0.12 + (e.size ?? 0) * 2);
        break;
      }
      case 'knock': {
        const speed = new Vector3(e.v?.[0] ?? 0, 0, e.v?.[1] ?? 0);
        this.wrecks[e.racer] = { age: 0, at: this.buggies[e.racer].position.clone(), slide: speed, gone: false };
        effects.burst(e.x, e.y + 0.5, e.z, palette.gold, 60, 15, speed);
        effects.burst(e.x, e.y + 0.3, e.z, '#e8c79a', 40, 11, speed);
        this.debris.scatter(e.x, e.y, e.z, speed, color(paintOf(this.race.racers[e.racer])), Math.round(20 * Math.max(0.4, effects.amount)));
        if (e.by !== undefined && e.by >= 0) this.buggies[e.by]?.react(1.6);
        if (mine || e.by === this.me) chase.shake.add(1);
        else chase.shake.add(felt * 0.4);
        ripple(0.7);
        break;
      }
      case 'drop': effects.burst(e.x, e.y + 0.6, e.z, palette.gold, 40, 12); effects.boom(e.x, e.y, e.z); break;
      case 'bump': effects.burst(e.x, e.y, e.z, palette.gold, Math.min(e.n ?? 4, 14), 6); if (mine || e.by === this.me) chase.shake.add(0.4); break;
    }
  }

  update(alpha: number, dt: number, time: number, reduced: boolean) {
    this.calm = reduced;
    const { race, stage, chase } = this;
    const m = race.track.main;
    const camera = chase.camera;
    race.racers.forEach((r, i) => {
      const view = this.buggies[i];
      // The city's tunnel is lit all the way through.
      const sky = Math.max(openness(m, Math.round(r.vehicle.s / m.step)), this.scenery.theme.paved ? 0.45 : 0);
      view.open.value += (sky - view.open.value) * Math.min(1, dt * 6);
      if ((r.out && race.knockout) || r.knockLeft > 0) this.wreck(i, dt);
      else {
        if (this.wrecks[i]) {
          this.wrecks[i] = null;
          view.unflatten();
        }
        view.group.visible = !r.out || i === this.me;
        view.mood = r.finished ? 'cheer' : 'drive';
        view.update(alpha, dt, view.position.distanceTo(camera.position));
      }
      const p = view.position;
      const q = view.rotation;
      const turn = Math.atan2(2 * (q.w * q.y + q.x * q.z), 1 - 2 * (q.x * q.x + q.y * q.y));
      this.scenery.contacts.follow(i, p.x, p.y, p.z, turn, 1.5, 2.3);
      this.contact.follow(i, p, q, view.group.visible);
    });

    this.chooseEye();
    const vehicle = race.racers[this.eye].vehicle;
    if (vehicle.resets !== this.seen.resets) {
      this.seen.resets = vehicle.resets;
      chase.snap();
    }
    if (vehicle.landings !== this.seen.landings) {
      this.seen.landings = vehicle.landings;
      if (vehicle.landingSpeed > 6) chase.shake.add(clamp((vehicle.landingSpeed - 6) / 14, 0, 0.7));
    }
    // After finishing, drift slowly around the buggy.
    this.winding = race.racers[this.eye].finished || this.showroom ? this.winding + dt * (this.showroom ? 0.22 : 0.35) : 0;
    chase.orbit = this.winding;
    chase.update(dt, reduced ? 0.2 : 1);

    const marked = race.racers[this.mark];
    this.arrow.visible = !!marked && !marked.finished;
    this.alarm = Math.max(0, this.alarm - dt);
    // Steady red with reduced flashing, otherwise three beats.
    const red = this.alarm > 0 && (reduced || Math.sin((this.alarm / TELL) * Math.PI * 6) > -0.3);
    this.arrow.material.color.set(red ? '#ff1a10' : palette.gold).multiplyScalar(1.7);
    if (marked) {
      const p = this.buggies[this.mark].position;
      // Bigger far away, so it can still be found.
      const far = p.distanceTo(camera.position);
      this.arrow.scale.setScalar(clamp(far / 22, 0.8, 4) * (this.alarm > 0 ? 1.4 : 1));
      this.arrow.position.set(p.x, p.y + 2.5 + far * 0.012 + (reduced ? 0 : Math.sin(time * 4) * 0.15), p.z);
      this.arrow.rotation.y = time * 2;
    }
    const mine = race.racers[this.me];
    const prey = this.showroom || mine.finished || race.phase !== 'racing' ? null : targetOf(mine, mine.items[0], chase.behind ? -1 : 1, race.racers, (a, b) => race.friends(a, b));
    this.lock.update(prey && this.buggies[prey.id].group.visible ? this.buggies[prey.id].position : null, prey?.id ?? -1, camera, dt, reduced);
    // By equal steps to the eye, so the lights die away and do not snap off.
    stage.dim = (reduced ? 0.09 : 0.035) ** race.dark;
    stage.whiteout = race.whiteout * (reduced ? 0.55 : 1);
    for (const view of this.buggies) view.night = race.dark;
    if (this.ghostView) {
      const pose = this.showroom ? null : sampleGhost(this.ghostView.run, race.clock);
      this.ghostView.group.visible = !!pose;
      if (pose) {
        this.ghostView.group.position.set(pose.x, pose.y, pose.z);
        this.ghostView.group.rotation.y = pose.yaw;
        this.ghostView.material.uniforms.time.value = time % 100;
      }
    }
    if (this.beam) {
      // Everything else is dimmed by the camera, so the beam has to outshine that.
      const { position: p, rotation: q } = this.buggies[this.me];
      this.beam.intensity = (race.dark * 42) / stage.dim;
      this.beam.position.set(0, 1.9, -1.4).applyQuaternion(q).add(p);
      this.beam.target.position.set(0, -0.6, -15).applyQuaternion(q).add(p);
    }

    const { effects } = this;
    effects.update(dt, camera, stage.renderer.domElement.height);
    this.items.update(race.items.things, time, reduced, this.buggies);
    this.scenery.loose.step(dt, time, this.buggies.map((b) => (b.group.visible ? b : null)));
    this.debris.update(dt);
    this.spray.update(time, dt, camera, vehicle, stage.renderer.domElement.height);
    // Discs throw sparks where they skim the ground.
    for (this.trail += dt * 60; this.trail >= 1; this.trail--) {
      for (const t of race.items.things) if (t.kind === 'disc') effects.burst(t.x, t.y - 0.3, t.z, palette.coral, 1, 2.5);
    }
    this.marks.update(time);
    this.rays.update();
    const boosting = vehicle.boost.power;
    this.streaks.update(time, dt, boosting, camera.aspect, reduced);
    const { heat, cinema } = stage.pipeline;
    if (cinema) {
      cinema.rush = reduced ? 0 : boosting;
      // The car is all there is to look at in the menus and once it is home.
      cinema.focused = this.showroom || race.racers[this.eye].finished;
      cinema.subject.copy(this.buggies[this.eye].position);
    }
    heat.amount += (boosting - heat.amount) * Math.min(1, dt * 8);
    this.point.set(0, 0.2, 2.8).applyQuaternion(this.buggies[this.eye].rotation).add(this.buggies[this.eye].position).project(camera);
    heat.x = this.point.x * 0.5 + 0.5;
    heat.y = this.point.y * 0.5 + 0.5;

    this.scenery.update(time, dt, camera, this.at, race.items.capsules, race.breakage);
    // Fades in rather than popping, and costs nothing at all while no water is in sight.
    stage.mirror.strength = this.scenery.reflects ? Math.min(1, stage.mirror.strength + dt * 6) : 0;
    stage.focusShadows(this.buggies[this.eye].position);
  }

  /** A car that is out: flattened where it was hit, sliding to a stop, then gone in a puff. */
  private wreck(i: number, dt: number) {
    const view = this.buggies[i];
    // Dropped out for being last, or news of the blow has not come through yet.
    const w = (this.wrecks[i] ??= { age: 0, at: view.position.clone(), slide: new Vector3(), gone: false });
    w.age += dt;
    const { vehicle } = this.race.racers[i];
    w.at.addScaledVector(w.slide, dt);
    w.slide.multiplyScalar(Math.exp(-2.4 * dt));
    const floor = this.race.track.surfaceHeight(w.at.x, w.at.y + 1, w.at.z) + vehicle.rideHeight;
    w.at.y += (floor - w.at.y) * Math.min(1, dt * 14);
    // Pressed flat at once, with a little spring in it.
    const k = Math.min(1, w.age / 0.07);
    view.flatten(this.race.racers[i].by < 0 ? 0 : k * (1 - 0.18 * Math.exp(-w.age * 6) * Math.sin(w.age * 26)), w.at, vehicle.rideHeight);
    if (w.age > 1.6 && !w.gone) {
      w.gone = true;
      this.effects.burst(w.at.x, w.at.y, w.at.z, '#e8c79a', 30, 7);
    }
    // Your own stays until the camera leaves it.
    if (w.gone && i !== this.eye) view.group.visible = false;
  }

  /** Once your own car is out, watch whoever is in front, and move on when they go too. */
  private chooseEye() {
    const { racers, knockout } = this.race;
    if (!knockout || !racers[this.eye].out || (this.wrecks[this.eye]?.age ?? 0) < 2.4) return;
    const next = racers.filter((r) => !r.out).sort((a, b) => a.place - b.place)[0];
    if (!next) return;
    this.eye = next.id;
    this.winding = 0;
    this.seen = { resets: next.vehicle.resets, landings: next.vehicle.landings };
    this.chase.follow(next.vehicle, this.buggies[next.id]);
  }

  dispose() {
    this.debris.dispose();
    this.group.removeFromParent();
    this.buggies.forEach((b) => b.dispose());
    this.group.traverse((o) => {
      const mesh = o as { geometry?: { dispose(): void }; material?: { dispose(): void } };
      mesh.geometry?.dispose();
      mesh.material?.dispose?.();
    });
    this.stage.pipeline.heat.amount = 0;
    this.stage.dim = 1;
    this.stage.whiteout = 0;
    this.buggies.forEach((_, i) => this.scenery.contacts.hide(i));
  }
}
