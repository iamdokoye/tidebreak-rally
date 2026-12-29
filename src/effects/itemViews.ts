import {
  BoxGeometry, BufferGeometry, Color, ConeGeometry, CylinderGeometry, DoubleSide, Group, IcosahedronGeometry, Mesh, MeshBasicMaterial, RingGeometry, ShaderMaterial,
  SphereGeometry, TorusGeometry,
} from 'three';
import { CarriedItems } from './carried';
import { DRONE, EMP, MINE, type Thing } from '../race/items';
import { config } from '../config';
import type { Racer } from '../race/race';
import { solidBuggy, type BuggyView } from '../render/buggy';
import { merge, paint } from '../render/geometry';
import { glows, lamp, toy } from '../render/materials';
import { palette } from '../render/palette';
import * as props from '../render/props';
import { additive } from '../render/scenery';
import type { Track } from '../track/track';

/** Reusable models for one kind of thing, all built before the race starts. */
class Pool<T extends { group: Group }> {
  private free: T[];
  private used = new Map<number, T>();
  constructor(group: Group, count: number, make: () => T) {
    this.free = Array.from({ length: count }, make);
    for (const one of this.free) {
      one.group.visible = false;
      group.add(one.group);
    }
  }
  show(id: number): T | undefined {
    let one = this.used.get(id);
    if (!one && (one = this.free.pop())) this.used.set(id, one);
    if (one) one.group.visible = true;
    return one;
  }
  keep(ids: Set<number>) {
    for (const [id, one] of this.used) {
      if (ids.has(id)) continue;
      one.group.visible = false;
      this.used.delete(id);
      this.free.push(one);
    }
  }
}

const flatRing = (inner: number, outer: number) => new RingGeometry(inner, outer, 56).rotateX(-Math.PI / 2);
const glowing = (geometry: BufferGeometry, tint: string, opacity = 1) =>
  glows(new Mesh(geometry, new MeshBasicMaterial({ ...additive, color: new Color(tint).multiplyScalar(1.5), opacity, side: DoubleSide })));

const rippleMaterial = () =>
  new ShaderMaterial({
    ...additive, side: DoubleSide,
    uniforms: { time: { value: 0 }, power: { value: 1 } },
    vertexShader: /* glsl */ `varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: /* glsl */ `
      uniform float time, power; varying vec2 vUv;
      void main() {
        float arc = abs(sin(vUv.x * 190.0 + sin(vUv.y * 9.0 + time * 30.0) * 2.0));
        float k = pow(1.0 - vUv.y, 2.0) + smoothstep(0.9, 1.0, arc) * (1.0 - vUv.y) * 0.8;
        gl_FragColor = vec4(vec3(0.25, 1.3, 1.5) * k * power, 1.0);
      }`,
  });

const hologram = () =>
  new ShaderMaterial({
    ...additive, side: DoubleSide,
    uniforms: { time: { value: 0 }, calm: { value: 0 } },
    vertexShader: /* glsl */ `
      uniform float time, calm; varying vec3 vNormal2; varying vec3 vView; varying float vY; attribute vec3 color; varying vec3 vTint;
      void main() {
        // Every second or so, slices of the picture jump sideways.
        float beat = step(0.86, fract(time * 0.9)) * (1.0 - calm * 0.7);
        vec3 p = position;
        p.x += beat * 0.4 * sin(floor(position.y * 7.0) * 12.9 + floor(time * 24.0) * 7.0);
        vec4 v = modelViewMatrix * vec4(p, 1.0);
        vNormal2 = normalMatrix * normal; vView = -v.xyz; vY = position.y; vTint = color;
        gl_Position = projectionMatrix * v;
      }`,
    fragmentShader: /* glsl */ `
      uniform float time; varying vec3 vNormal2; varying vec3 vView; varying float vY; varying vec3 vTint;
      void main() {
        float edge = pow(1.0 - abs(dot(normalize(vNormal2), normalize(vView))), 1.6);
        float scan = 0.65 + 0.35 * sin(vY * 60.0 - time * 14.0);
        gl_FragColor = vec4((vTint * 0.16 + vec3(0.05, 0.42, 0.5) * (0.12 + edge * 0.75)) * scan, 1.0);
      }`,
  });

const shieldMaterial = () =>
  new ShaderMaterial({
    ...additive, side: DoubleSide,
    uniforms: { time: { value: 0 }, power: { value: 1 } },
    vertexShader: /* glsl */ `
      varying vec3 vP; varying vec3 vN; varying vec3 vView;
      void main() { vec4 v = modelViewMatrix * vec4(position, 1.0); vP = normalize(position); vN = normalMatrix * normal; vView = -v.xyz; gl_Position = projectionMatrix * v; }`,
    fragmentShader: /* glsl */ `
      uniform float time, power; varying vec3 vP; varying vec3 vN; varying vec3 vView;
      float hex(vec2 p) {
        p.x *= 1.1547; p.y += mod(floor(p.x), 2.0) * 0.5;
        p = abs(fract(p) - 0.5);
        return abs(max(p.x * 1.5 + p.y, p.y * 2.0) - 1.0);
      }
      void main() {
        vec2 uv = vec2(atan(vP.z, vP.x) * 2.6, vP.y * 5.5);
        float cell = smoothstep(0.14, 0.0, hex(uv));
        float edge = pow(1.0 - abs(dot(normalize(vN), normalize(vView))), 2.2);
        float wave = smoothstep(0.25, 0.0, abs(fract(vP.y * 0.5 - time * 0.6) - 0.5));
        gl_FragColor = vec4(vec3(0.2, 1.0, 1.05) * (cell * (0.22 + wave * 0.8) + edge * 0.8) * power, 1.0);
      }`,
  });

/** Draws every item: warnings first, then the thing itself. Impacts are in `RaceView`. */
export class ItemViews {
  readonly group = new Group();
  private emps: Pool<{ group: Group; wall: Mesh<BufferGeometry, ShaderMaterial>; charge: Mesh }>;
  private mines: Pool<{ group: Group; ball: Group; light: Mesh<BufferGeometry, MeshBasicMaterial>; ring: Mesh<BufferGeometry, MeshBasicMaterial> }>;
  private drones: Pool<{ group: Group; craft: Group; mark: Mesh<BufferGeometry, MeshBasicMaterial> }>;
  private discs: Pool<{ group: Group; plate: Group }>;
  private carried: CarriedItems;
  private decoys: { group: Group; material: ShaderMaterial }[];
  private shields: Mesh<SphereGeometry, ShaderMaterial>[];

  constructor(private racers: Racer[], private track: Track) {
    this.emps = new Pool(this.group, 5, () => {
      const group = new Group();
      const wall = glows(new Mesh<BufferGeometry, ShaderMaterial>(new CylinderGeometry(1, 1, 1.6, 72, 1, true).translate(0, 0.3, 0), rippleMaterial()));
      const charge = glowing(new TorusGeometry(1, 0.05, 6, 48).rotateX(Math.PI / 2), palette.cyan);
      group.add(wall, charge);
      return { group, wall, charge };
    });
    this.mines = new Pool(this.group, 14, () => {
      const group = new Group();
      const ball = new Group();
      const spikes = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, 0, 1], [0, 0, -1], [0.7, 0.7, 0], [-0.7, 0.7, 0], [0, 0.7, 0.7], [0, 0.7, -0.7]].map(([x, y, z]) =>
        paint(new ConeGeometry(0.1, 0.34, 8).rotateZ(Math.atan2(-x, y)).rotateX(z ? Math.atan2(z, Math.max(y, 0.001)) : 0).translate(x * 0.66, y * 0.66, z * 0.66), palette.metal));
      const shell = new Mesh(merge([paint(new IcosahedronGeometry(0.58, 3), '#2d6f7c'), ...spikes]), toy({ roughness: 0.4 }));
      shell.castShadow = true;
      const light = glows(new Mesh<BufferGeometry, MeshBasicMaterial>(new TorusGeometry(0.59, 0.06, 6, 28).rotateX(Math.PI / 2), lamp(palette.coral, 1.8)));
      ball.add(shell, light);
      const ring = glowing(flatRing(MINE.trigger - 0.16, MINE.trigger), palette.coral, 0.5) as Mesh<BufferGeometry, MeshBasicMaterial>;
      group.add(ball, ring);
      return { group, ball, light, ring };
    });
    this.drones = new Pool(this.group, 6, () => {
      const group = new Group();
      const craft = new Group();
      const body = new Mesh(props.drone(), toy({ roughness: 0.4, color: '#ffb7a8' }));
      body.castShadow = true;
      craft.add(body, glows(new Mesh(props.droneGlow(), lamp(palette.coral, 2))));
      craft.scale.setScalar(1.15);
      const mark = glowing(merge([flatRing(DRONE.blast - 0.25, DRONE.blast), flatRing(0.4, 0.7)]), palette.coral, 0.9) as Mesh<BufferGeometry, MeshBasicMaterial>;
      group.add(craft, mark);
      return { group, craft, mark };
    });
    this.discs = new Pool(this.group, 12, () => {
      const group = new Group();
      const plate = new Group();
      const body = new Mesh(merge([paint(new CylinderGeometry(0.62, 0.74, 0.16, 28), palette.white), paint(new CylinderGeometry(0.26, 0.4, 0.16, 20).translate(0, 0.14, 0), '#2d6f7c')]), toy({ roughness: 0.35 }));
      body.castShadow = true;
      plate.add(body, glows(new Mesh(new TorusGeometry(0.74, 0.085, 8, 32).rotateX(Math.PI / 2), lamp(palette.coral, 2))));
      plate.add(glows(new Mesh(new BoxGeometry(0.9, 0.05, 0.12).translate(0, 0.24, 0), lamp(palette.coral, 1.6))));
      plate.scale.setScalar(1.25);
      group.add(plate);
      return { group, plate };
    });
    this.carried = new CarriedItems(racers.length);
    this.group.add(this.carried.group);
    this.decoys = racers.map((r) => {
      const group = new Group();
      const material = hologram();
      const mesh = glows(new Mesh(solidBuggy(r.buggy, r.driver), material));
      group.add(mesh);
      group.visible = false;
      this.group.add(group);
      return { group, material };
    });
    const ball = new SphereGeometry(2.15, 36, 24).scale(1, 0.8, 1.12);
    this.shields = racers.map(() => {
      const mesh = glows(new Mesh(ball, shieldMaterial()));
      mesh.visible = false;
      this.group.add(mesh);
      return mesh;
    });
  }

  update(things: Thing[], time: number, reduced: boolean, buggies: BuggyView[]) {
    this.carried.update(this.racers, buggies, time);
    const ids = new Set(things.map((t) => t.id));
    this.emps.keep(ids);
    this.mines.keep(ids);
    this.drones.keep(ids);
    this.discs.keep(ids);
    this.decoys.forEach((d) => (d.group.visible = false));
    const flash = (rate: number) => (reduced ? 0.8 : 0.35 + 0.65 * Math.max(0, Math.sin(time * rate)));
    for (const t of things) {
      if (t.kind === 'emp') {
        const v = this.emps.show(t.id);
        if (!v) continue;
        v.group.position.set(t.x, t.y, t.z);
        v.charge.visible = t.state === 0;
        v.wall.visible = t.state === 1;
        const k = t.clock / EMP.charge;
        v.charge.scale.setScalar(3.4 - 2.2 * k + Math.sin(time * 40) * (reduced ? 0 : 0.12));
        v.wall.scale.set(Math.max(t.reach, 0.1), 1, Math.max(t.reach, 0.1));
        v.wall.material.uniforms.time.value = time % 50;
        v.wall.material.uniforms.power.value = (1 - (t.reach / EMP.radius) ** 3) * (reduced ? 0.5 : 1);
      } else if (t.kind === 'mine') {
        const v = this.mines.show(t.id);
        if (!v) continue;
        v.group.position.set(t.x, t.y, t.z);
        v.ball.rotation.set(t.age * (t.state ? 0.6 : 5), t.age * 0.8, 0);
        const armed = t.state > 0 && (t.state === 2 || t.clock > MINE.arm);
        v.light.material.color.set(palette.coral).multiplyScalar(1.9 * flash(t.state === 2 ? 50 : armed ? 9 : 4));
        v.ball.scale.setScalar(t.state === 2 ? 1 + t.clock * 1.6 : 1);
        v.ring.visible = armed;
        v.ring.position.y = this.track.heightAt(t.x, t.z, t.y + 0.5) - t.y + 0.12;
        v.ring.material.opacity = 0.25 + 0.4 * flash(t.state === 2 ? 50 : 6);
      } else if (t.kind === 'drone') {
        const v = this.drones.show(t.id);
        if (!v) continue;
        v.group.position.set(t.x, t.y, t.z);
        v.craft.rotation.set(t.state ? -0.9 : -0.25, t.heading, Math.sin(time * 5) * 0.1, 'YXZ');
        // A target on the ground shows exactly where it will come down.
        v.mark.visible = t.state === 1;
        if (t.state === 1) {
          const left = DRONE.dive - t.clock;
          const x = t.vx * left;
          const z = t.vz * left;
          v.mark.position.set(x, this.track.heightAt(t.x + x, t.z + z, t.y + 1) - t.y + 0.15, z);
          v.mark.scale.setScalar(1 + left * 0.8);
          v.mark.rotation.y = time * 3;
        }
      } else if (t.kind === 'disc') {
        const v = this.discs.show(t.id);
        if (!v) continue;
        v.group.position.set(t.x, t.y, t.z);
        v.plate.rotation.set(Math.sin(t.age * 9) * 0.07, t.age * 22, 0);
      } else {
        const v = this.decoys[t.owner];
        v.group.visible = true;
        v.group.position.set(t.x, t.y, t.z);
        v.group.rotation.y = t.heading;
        v.material.uniforms.time.value = time % 100;
        v.material.uniforms.calm.value = reduced ? 1 : 0;
      }
    }
    this.racers.forEach((r, i) => {
      const mesh = this.shields[i];
      mesh.visible = r.shield > 0;
      if (!mesh.visible) return;
      const p = r.vehicle.current.position;
      const q = r.vehicle.previous.position;
      mesh.position.set((p.x + q.x) / 2, (p.y + q.y) / 2 + 0.25, (p.z + q.z) / 2);
      mesh.quaternion.copy(r.vehicle.current.rotation);
      const u = mesh.material.uniforms;
      u.time.value = time % 100;
      const grow = Math.min(1, (config.race.shieldTime - r.shield) * 5);
      mesh.scale.setScalar(0.4 + 0.6 * grow);
      // Blinks as it runs out.
      u.power.value = r.shield < 1.5 ? flash(14) : 0.9;
    });
  }
}
