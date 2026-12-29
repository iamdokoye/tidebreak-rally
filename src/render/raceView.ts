import { Group, Vector3 } from 'three';
import { clamp } from '../core/math';
import { Debris } from '../effects/debris';
import { ItemViews } from '../effects/itemViews';
import { RacerEffects } from '../effects/racerEffects';
import { SpeedStreaks } from '../effects/screen';
import { TyreMarks } from '../effects/tyreMarks';
import { WheelRays } from '../effects/wheelRays';
import type { Race, RaceEvent } from '../race/race';
import { PAINT } from '../race/roster';
import { BuggyView } from './buggy';
import { ChaseCamera } from './chaseCamera';
import { openness } from './ground';
import { color, palette } from './palette';
import type { Quality } from './quality';
import type { Scenery } from './scenery';
import type { Stage } from './stage';

const TINT: Record<string, string> = { emp: palette.cyan, decoy: palette.cyan, shield: palette.cyan, mine: palette.coral, drone: palette.coral, disc: palette.coral };

/** Draws one race: every buggy, everything they kick up, and every item. */
export class RaceView {
  readonly group = new Group();
  readonly buggies: BuggyView[];
  readonly chase: ChaseCamera;
  readonly effects: RacerEffects;
  readonly rays: WheelRays;
  private items: ItemViews;
  private marks: TyreMarks;
  private debris: Debris;
  private trail = 0;
  private streaks = new SpeedStreaks();
  private seen: { resets: number; landings: number };
  private at: Vector3[];
  private point = new Vector3();
  private winding = 0;
  /** Menus: circle the parked buggy. */
  showroom = false;

  constructor(private stage: Stage, private scenery: Scenery, private race: Race, readonly me: number) {
    const vehicles = race.racers.map((r) => r.vehicle);
    this.buggies = race.racers.map((r) => new BuggyView(r.vehicle, r.buggy, r.driver, PAINT[r.id]));
    this.at = this.buggies.map((b) => b.position);
    this.chase = new ChaseCamera(vehicles[me], this.buggies[me], race.track);
    this.effects = new RacerEffects(vehicles, race.track);
    this.items = new ItemViews(race.racers, race.track);
    this.debris = new Debris(race.track);
    this.marks = new TyreMarks(vehicles);
    this.rays = new WheelRays(vehicles[me]);
    this.group.add(...this.buggies.map((b) => b.group), this.effects.group, this.items.group, this.debris.mesh, this.marks.mesh, this.rays.lines, this.streaks.mesh);
    stage.scene.add(this.group);
    const mine = vehicles[me];
    this.seen = { resets: mine.resets, landings: mine.landings };
    this.buggies.forEach((b) => b.update(1, 0));
    this.chase.snap();
  }

  setQuality(q: Quality) {
    this.effects.amount = q.particles;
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
    switch (e.type) {
      case 'pickup': effects.burst(e.x, e.y, e.z, palette.cyan, 16, 6); break;
      case 'pulse': effects.burst(e.x, e.y + 0.6, e.z, palette.cyan, 50, 15); chase.shake.add(felt * 0.6); break;
      case 'blast': effects.burst(e.x, e.y + 0.5, e.z, palette.coral, 60, 14); effects.boom(e.x, e.y, e.z); chase.shake.add(felt); break;
      case 'hit':
        effects.burst(e.x, e.y + 0.6, e.z, tint, 34, 9);
        if (e.item !== 'emp') {
          effects.burst(e.x, e.y + 0.4, e.z, palette.gold, 40, 13);
          this.debris.scatter(e.x, e.y, e.z, this.race.racers[e.racer].vehicle.velocity, color(PAINT[e.racer]), Math.round((e.item === 'disc' ? 7 : 14) * Math.max(0.4, effects.amount)));
        }
        if (mine) chase.shake.add(1);
        break;
      case 'clash': effects.burst(e.x, e.y + 0.3, e.z, palette.gold, 46, 12); effects.burst(e.x, e.y + 0.3, e.z, tint, 24, 7); chase.shake.add(felt * 0.5); break;
      case 'block': effects.burst(e.x, e.y + 0.6, e.z, palette.cyan, 50, 11); if (mine) chase.shake.add(0.5); break;
      case 'pop': effects.burst(e.x, e.y + 0.6, e.z, tint, 30, 6); break;
      case 'bounce': effects.burst(e.x, e.y + 0.2, e.z, palette.gold, 6, 4); break;
      case 'bump': effects.burst(e.x, e.y, e.z, palette.gold, Math.min(e.n ?? 4, 14), 6); if (mine || e.by === this.me) chase.shake.add(0.4); break;
    }
  }

  update(alpha: number, dt: number, time: number, reduced: boolean) {
    const { race, stage, chase } = this;
    const m = race.track.main;
    const camera = chase.camera;
    race.racers.forEach((r, i) => {
      const view = this.buggies[i];
      // The city's tunnel is lit all the way through.
      const sky = Math.max(openness(m, Math.round(r.vehicle.s / m.step)), this.scenery.theme.paved ? 0.45 : 0);
      view.open.value += (sky - view.open.value) * Math.min(1, dt * 6);
      view.mood = r.finished ? 'cheer' : 'drive';
      view.update(alpha, dt, view.position.distanceTo(camera.position));
      const p = view.position;
      const q = view.rotation;
      const turn = Math.atan2(2 * (q.w * q.y + q.x * q.z), 1 - 2 * (q.x * q.x + q.y * q.y));
      this.scenery.contacts.follow(i, p.x, p.y, p.z, turn, 1.5, 2.3);
    });

    const vehicle = race.racers[this.me].vehicle;
    if (vehicle.resets !== this.seen.resets) {
      this.seen.resets = vehicle.resets;
      chase.snap();
    }
    if (vehicle.landings !== this.seen.landings) {
      this.seen.landings = vehicle.landings;
      if (vehicle.landingSpeed > 6) chase.shake.add(clamp((vehicle.landingSpeed - 6) / 14, 0, 0.7));
    }
    // After finishing, drift slowly around the buggy.
    this.winding = race.racers[this.me].finished || this.showroom ? this.winding + dt * (this.showroom ? 0.22 : 0.35) : 0;
    chase.orbit = this.winding;
    chase.update(dt, reduced ? 0.2 : 1);

    const { effects } = this;
    effects.update(dt, camera, stage.renderer.domElement.height);
    this.items.update(race.items.things, time, reduced, this.buggies);
    this.debris.update(dt);
    // Discs throw sparks where they skim the ground.
    for (this.trail += dt * 60; this.trail >= 1; this.trail--) {
      for (const t of race.items.things) if (t.kind === 'disc') effects.burst(t.x, t.y - 0.3, t.z, palette.coral, 1, 2.5);
    }
    this.marks.update(time);
    this.rays.update();
    const boosting = vehicle.boost.power;
    this.streaks.update(time, dt, boosting, camera.aspect, reduced);
    const { heat } = stage.pipeline;
    heat.amount += (boosting - heat.amount) * Math.min(1, dt * 8);
    this.point.set(0, 0.2, 2.8).applyQuaternion(this.buggies[this.me].rotation).add(this.buggies[this.me].position).project(camera);
    heat.x = this.point.x * 0.5 + 0.5;
    heat.y = this.point.y * 0.5 + 0.5;

    this.scenery.update(time, dt, camera, this.at, race.items.capsules);
    stage.focusShadows(this.buggies[this.me].position);
  }

  dispose() {
    this.group.removeFromParent();
    this.buggies.forEach((b) => b.dispose());
    this.group.traverse((o) => {
      const mesh = o as { geometry?: { dispose(): void }; material?: { dispose(): void } };
      mesh.geometry?.dispose();
      mesh.material?.dispose?.();
    });
    this.stage.pipeline.heat.amount = 0;
    this.buggies.forEach((_, i) => this.scenery.contacts.hide(i));
  }
}
