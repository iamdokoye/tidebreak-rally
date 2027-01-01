import { type Object3D,
  AdditiveBlending, BoxGeometry, BufferGeometry, CapsuleGeometry, Color, CylinderGeometry, DoubleSide, Euler, Group, IcosahedronGeometry, InstancedMesh, Matrix4,
  Mesh, MeshBasicMaterial, PlaneGeometry, Quaternion, SphereGeometry, Texture, TorusGeometry, Vector3, type Material, type PerspectiveCamera, type ShaderMaterial,
} from 'three';
import { dimensions } from '../config';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { damp, seeded } from '../core/math';
import { SIZE, type Track, type GroundHit, type Place } from '../track/track';
import type { Ribbon } from '../track/ribbon';
import { lump, merge, paint } from './geometry';
import { cityLights, createCity } from './city';
import { caveLights, createBarriers, createLand, createMarkings, createRoads, createShell, SEGMENTS, type CaveLight } from './ground';
import { glows, lamp, showRelief, toy, wind } from './materials';
import { color, palette } from './palette';
import * as props from './props';
import type { Quality } from './quality';
import { createBones, createSurf, createEdges, createStreetLines, Crabs, STANDS, Tide } from './roadside';
import { blobTexture } from './textures';
import { Cover } from './cover';
import { mirrored } from './mirror';
import { createLava, createSeams, Smoulder, Weights } from './volcano';
import type { Theme } from './themes';
import { Water } from './water';
import { Loose } from '../effects/loose';
import { Wrecks } from './wrecks';
import type { Breakage } from '../race/breakage';
import { BREAKS } from '../track/breakables';

interface Buoy {
  home: Vector3;
  push: Vector3;
  phase: number;
}

const FLIP = Math.PI;
/** Reused every frame, so nothing is left for the browser to clear away mid-race. */
const scratch = { m: new Matrix4(), q: new Quaternion(), e: new Euler(), p: new Vector3(), one: new Vector3() };

/** Everything that is not a racer: land, road, sea, structures, props and the far background. */
export class Scenery {
  readonly group = new Group();
  readonly contacts: ContactShadows;
  private water: Water;
  private fields: props.PropField[] = [];
  /** Street lamps: their posts and their lit heads. */
  private lamps: InstancedMesh[] = [];
  private buoys: Buoy[] = [];
  private buoyMeshes: InstancedMesh[];
  private buoyTints = [palette.coral, palette.cyan].map((c) => color(c).multiplyScalar(1.8));
  private drones: { home: Vector3; phase: number }[] = [];
  private droneMeshes: InstancedMesh[];
  private rotors: InstancedMesh;
  private turbines: Vector3[] = [];
  private capsules: InstancedMesh[];
  private pads: MeshBasicMaterial;
  private sinceSort = 1;
  private forward = new Vector3();
  private quality!: Quality;
  private moving: Crabs | Weights | null = null;
  private tides: Tide[] = [];
  private smoulder: Smoulder | null = null;
  private wrecks: Wrecks;
  /** Rigid bodies on this track. Does nothing until it is told to load. */
  readonly loose: Loose;
  private cover: Cover | null = null;
  /** Left out of reflections. */
  readonly unmirrored: Object3D[] = [];

  constructor(private track: Track, readonly theme: Theme) {
    const city = theme.paved;
    const volcano = track.layout.lava === true;
    const frost = track.layout.id === 'frost';
    const lights = city ? cityLights(track) : volcano ? caveLights(track, 'tube', ['#ff5a1e', '#ff8a2e', '#ff4326']) : frost ? caveLights(track, 'glacier', ['#5ceeff', '#88f4ff', '#4ac4ff']) : caveLights(track);
    this.water = new Water(track, theme);
    this.group.add(this.water.mesh, createLand(track, theme), createRoads(track, lights, theme));
    if (city) {
      const { group, lamps } = createCity(track);
      this.lamps = lamps;
      this.group.add(group, createMarkings(track.main), createBarriers(track.main));
      const [a, b] = this.span('tunnel');
      this.group.add(createShell(track, a, b + 1, { height: 8.6, thick: 3, tint: '#8f857c', inner: '#cfc4b6', lights, sealed: true, smooth: true, solid: () => true }));
    } else if (volcano) {
      const [a, b] = this.span('tube');
      const [, , face, pale] = theme.stone;
      this.group.add(createShell(track, a, b + 1, { height: 9.5, thick: 5, tint: face, inner: pale, lights, sealed: true, solid: () => true }), createSeams(lights), createLava(track, theme));
      this.group.add((this.smoulder = new Smoulder(track, theme)).group);
    } else if (frost) {
      const [a, b] = this.span('glacier');
      this.group.add(createShell(track, a, b + 1, { height: 9.2, thick: 4.5, tint: '#6ca4c8', inner: '#9be4f5', lights, sealed: true, solid: () => true }));
    } else {
      this.addRock(lights);
      this.addShip();
      this.addDome();
    }
    this.group.add(createEdges(track, theme), createStreetLines(track));
    if (!city && !volcano && !frost) this.group.add(createBones(track, Math.round(track.find(118, -212) / track.main.step), 7, 5), createSurf(track, ...this.span('surf'), theme));
    if (track.movers.length) this.group.add((this.moving = volcano || frost ? new Weights(track) : new Crabs(track)).group);
    this.tides = (track.layout.tides ?? []).map((t) => new Tide(track, t.shortcut, theme));
    for (const tide of this.tides) this.group.add(tide.group);
    // In the city the ramps stand out on their own.
    this.addStructures();
    this.addBackground();
    this.loose = new Loose(track, theme.water.swell);
    this.wrecks = new Wrecks(track, this.loose);
    this.group.add(this.wrecks.group);

    if (theme.cover) this.group.add(...(this.cover = new Cover(track, theme.cover, this.water.heights)).meshes);
    this.unmirrored.push(this.water.mesh, ...(this.cover?.meshes ?? []));

    const random = seeded(5);
    const beside: Record<'grass' | 'shell' | 'post' | 'coral' | 'cyan', Place[]> = { grass: [], shell: [], post: [], coral: [], cyan: [] };
    const m = track.main;
    for (let i = 0; i < m.count; i++) {
      if (m.walls[i] || m.pier[i]) continue;
      const put = (list: Place[], beyond: number, scale: number, side = random() < 0.5 ? -1 : 1) => {
        const v = side * (m.half[i] + beyond);
        const x = m.x[i] - m.dz[i] * v;
        const z = m.z[i] + m.dx[i] * v;
        if (track.beyondRoads(x, z) < 1.2 || m.rise[side > 0 ? 1 : 0][i] > 0 || m.cobbled[i]) return;
        const y = track.heightAt(x, z);
        if (y > 0.25) list.push({ x, y: y - 0.03, z, scale, turn: random() * 6.28 });
      };
      for (let k = 0; k < 4 && !city && (!volcano || (m.y[i] < 9 && k < 2)) && !frost; k++) put(beside.grass, 2 + random() ** 1.6 * 15, 0.8 + random() * 0.9);
      if (!city && !volcano && !frost && random() < 0.4) put(beside.shell, 1.6 + random() * 7, 0.8 + random() * 1.2);
      if (!city && i % 5 === 0 && m.section[i] !== 'grove') put(beside.post, 2.6, 1, i % 10 ? -1 : 1);
      if (i % 18 === 0) for (const side of [-1, 1]) put(i % 36 ? beside.coral : beside.cyan, 3.3, 1.15, side);
    }
    const field = (places: Place[], near: BufferGeometry, far: BufferGeometry | null, sway = 0, options = {}, stone = 0) => {
      const f = new props.PropField(places, near, far, toy({ side: sway ? DoubleSide : 0, roughness: 0.85 }, undefined, sway, stone), options);
      f.addTo(this.group);
      this.fields.push(f);
      return f;
    };
    if (city) {
      // Flower beds beside the park's jump.
      const { ribbon } = track.shortcuts[1];
      for (let i = 4; i < ribbon.count - 4; i++) {
        for (const side of [-1, 1]) {
          const v = side * (ribbon.half[i] + 0.8 + random() * 5);
          const x = ribbon.x[i] - ribbon.dz[i] * v;
          const z = ribbon.z[i] + ribbon.dx[i] * v;
          if (track.locate(x, 1000, z).beyond > 0.5) beside.grass.push({ x, y: track.heightAt(x, z) - 0.03, z, scale: 0.9 + random() * 0.8, turn: random() * 6.28 });
        }
      }
    }
    for (const [name, places] of Object.entries(track.stands)) {
      const { near, far, sway = 0, reach, shadow, thin, plaster } = STANDS[name];
      const f = new props.PropField(places, near(), far ? far() : null, toy({ side: thin ? DoubleSide : 0, roughness: 0.85 }, undefined, sway, plaster ? -1 : 0), { reach, shadow });
      f.addTo(this.group);
      this.fields.push(f);
      if (name in BREAKS) this.wrecks.model(name, f.near.geometry, f.near.material as Material);
    }
    const palms = field(track.palms, props.palm(true), props.palm(false), 0.022);
    const rocks = field(track.rocks, props.rock(true, theme.stone[2]), props.rock(false, theme.stone[2]), 0, {}, 1.3);
    const huts = field(track.huts, props.hut(), null);
    const crates = field(track.crates, props.crate(), null, 0, { reach: 180 });
    for (const [kind, { near }] of Object.entries({ palm: palms, trunk: palms, rock: rocks, hut: huts })) this.wrecks.model(kind, near.geometry, near.material as Material);
    if (this.lamps.length) this.wrecks.model('lamp', this.lamps[0].geometry, this.lamps[0].material as Material);
    this.wrecks.model('crate', crates.near.geometry, crates.near.material as Material);
    field(beside.grass, props.grass(), null, 0.16, { reach: 75, shadow: false });
    field(beside.shell, props.shell(), null, 0, { reach: 55, shadow: false });
    field(beside.post, props.post(), null, 0, { reach: 140 });
    field(beside.coral, props.banner(palette.coral), null, 0.05, { reach: 230 });
    field(beside.cyan, props.banner('#28b7b5'), null, 0.05, { reach: 230 });

    for (let i = 0; i < m.count; i += 13) {
      if (m.walls[i] || m.pier[i] || m.gap[i]) continue;
      for (const side of [-1, 1]) {
        const v = side * (m.half[i] + 1.5);
        const x = m.x[i] - m.dz[i] * v;
        const z = m.z[i] + m.dx[i] * v;
        if (track.beyondRoads(x, z) > 1 && !m.cobbled[i] && !m.rise[side > 0 ? 1 : 0][i]) this.buoys.push({ home: new Vector3(x, track.heightAt(x, z) + 1.15, z), push: new Vector3(), phase: i * 0.7 + side });
      }
    }
    // The light band and the lift ring are the powered parts, so only they glow.
    this.buoyMeshes = this.movers(props.buoy(), props.buoyGlow(), this.buoys.length);
    this.buoys.forEach((_, i) => this.buoyMeshes[1].setColorAt(i, color(i % 2 ? palette.cyan : palette.coral).multiplyScalar(1.8)));

    for (let i = 20; i < m.count; i += 46) {
      const v = (i % 4 < 2 ? 1 : -1) * (m.half[i] + 4 + random() * 5);
      const x = m.x[i] - m.dz[i] * v;
      const z = m.z[i] + m.dx[i] * v;
      if (!m.roof[i]) this.drones.push({ home: new Vector3(x, m.y[i] + 5.5 + random() * 3, z), phase: random() * 9 });
    }
    this.droneMeshes = this.movers(props.drone(), props.droneGlow(), this.drones.length);
    this.drones.forEach((_, i) => this.droneMeshes[1].setColorAt(i, color(palette.cyan).multiplyScalar(1.7)));

    const { tower, rotor } = props.turbine();
    if (!city && !volcano) for (const [x, z] of [[470, 150], [500, 40], [520, -80], [380, -330], [250, -370], [80, -380], [-120, -370], [-430, -200], [-460, -60], [-470, 60], [-200, 400], [60, 420], [260, 390]]) this.turbines.push(new Vector3(x * SIZE, 0, z * SIZE));
    const towers = new InstancedMesh(tower, toy({ roughness: 0.5 }), Math.max(1, this.turbines.length));
    this.turbines.forEach((p, i) => towers.setMatrixAt(i, new Matrix4().makeTranslation(p.x, p.y, p.z)));
    this.rotors = new InstancedMesh(rotor, toy({ roughness: 0.5 }), Math.max(1, this.turbines.length));
    this.rotors.frustumCulled = false;
    towers.count = this.rotors.count = this.turbines.length;
    this.group.add(towers, this.rotors);

    this.capsules = this.addCapsules();
    this.pads = this.addPads();
    this.contacts = new ContactShadows(track);
    this.group.add(this.contacts.mesh);
  }

  /** Free everything, before another map takes its place. */
  dispose() {
    this.water.forget();
    this.loose.dispose();
    this.group.removeFromParent();
    this.group.traverse((o) => {
      const { geometry, material } = o as Partial<Mesh>;
      geometry?.dispose();
      for (const one of Array.isArray(material) ? material : material ? [material] : []) {
        for (const value of Object.values(one)) if (value instanceof Texture) value.dispose();
        for (const u of Object.values((one as ShaderMaterial).uniforms ?? {})) if (u.value instanceof Texture) u.value.dispose();
        one.dispose();
      }
      if (o instanceof InstancedMesh) o.dispose();
    });
  }

  setQuality(q: Quality) {
    this.quality = q;
    showRelief(q.detail);
    this.cover?.setCount(q.cover);
    this.sinceSort = 1;
  }

  /** Knock over one of the track's breakable things, hit at this speed. */
  smash(k: number, v: Vector3, from: { x: number; z: number }) {
    this.wrecks.smash(k, v, from);
    this.moving?.smash(k, v);
    this.contacts.stand(this.track.breakables[k].place, false);
    this.showLamps();
    this.sinceSort = 1;
  }

  /** Only the lamps that have not been driven through. */
  private showLamps() {
    const { m, q, p, one } = scratch;
    for (const mesh of this.lamps) {
      this.track.lamps.forEach((l, i) => mesh.setMatrixAt(i, m.compose(p.set(l.x, l.y, l.z), q.setFromAxisAngle(UP, l.turn), one.setScalar(this.wrecks.hidden.has(l) ? 0 : 1))));
      mesh.instanceMatrix.needsUpdate = true;
    }
    one.setScalar(1);
  }

  /** The light has changed; what reflects it has to know. */
  relight(theme: Theme) {
    this.water.relight(theme);
    this.smoulder?.relight(theme);
  }

  update(time: number, dt: number, camera: PerspectiveCamera, racers: Vector3[], capsules: number[], breakage: Breakage | null = null) {
    wind.value = time;
    if (breakage && this.wrecks.update(dt, breakage)) {
      this.sinceSort = 1;
      this.contacts.refresh(this.wrecks.hidden);
      this.showLamps();
    }
    this.moving?.update(camera, this.quality.far, dt, breakage);
    for (const tide of this.tides) tide.update(time);
    this.smoulder?.update(time, camera, this.quality.particles);
    this.water.update(time, dt, camera);
    this.cover?.update(camera);
    this.level(camera);
    this.sinceSort += Math.max(dt, 1 / 120);
    if (this.sinceSort > 0.12) {
      this.sinceSort = 0;
      camera.getWorldDirection(this.forward);
      this.forward.y = 0;
      this.forward.normalize();
      for (const field of this.fields) field.update(camera, this.forward, this.quality, this.wrecks.hidden);
    }
    this.moveBuoys(time, dt, racers, camera);

    const { m, q, e, p } = scratch;
    const one = scratch.one.set(1, 1, 1);
    let shown = 0;
    this.drones.forEach(({ home, phase }, i) => {
      if (!this.near(home, camera, 1)) return;
      p.copy(home);
      p.x += Math.sin(time * 0.6 + phase) * 1.2;
      p.y += Math.sin(time * 1.3 + phase) * 0.5;
      // Each one films whichever racer it was following, turning to keep them in frame.
      const star = racers[i % Math.max(1, racers.length)] ?? camera.position;
      const flat = Math.hypot(star.x - p.x, star.z - p.z);
      q.setFromEuler(e.set(-Math.atan2(p.y - star.y, Math.max(flat, 4)) * 0.8, Math.atan2(p.x - star.x, p.z - star.z), 0, 'YXZ'));
      m.compose(p, q, one);
      for (const mesh of this.droneMeshes) mesh.setMatrixAt(shown, m);
      shown++;
    });
    for (const mesh of this.droneMeshes) mesh.count = shown;
    shown = 0;
    this.turbines.forEach((at, i) => {
      q.setFromEuler(e.set(0, 0, time * (0.5 + (i % 3) * 0.12) + i));
      this.rotors.setMatrixAt(i, m.compose(p.set(at.x, 26, at.z - 2), q, one));
    });
    this.track.capsuleSpots.forEach((spot, i) => {
      if (!this.near(spot, camera, 0.7)) return;
      const there = capsules[i] === 0 ? 1 : Math.max(0.001, 0.35 - (capsules[i] ?? 0));
      q.setFromEuler(e.set(0.25, time * 1.6 + i, 0));
      m.compose(p.set(spot.x, spot.y + 1.15 + Math.sin(time * 2 + i) * 0.14, spot.z), q, one.set(there, there, there));
      for (const mesh of this.capsules) mesh.setMatrixAt(shown, m);
      shown++;
      one.set(1, 1, 1);
    });
    for (const mesh of this.capsules) mesh.count = shown;
    for (const mesh of [...this.droneMeshes, this.rotors, ...this.capsules]) mesh.instanceMatrix.needsUpdate = true;
    this.pads.color.setScalar(1.35 + 0.45 * Math.sin(time * 7));
  }

  /** Whether anything on screen reflects: a wet street always does, the sea only where it can be seen. */
  get reflects() {
    return this.theme.paved || this.water.unseen < 0.4;
  }

  /** Where reflections are true: at sea level, or in the city on the street in front of the camera. */
  private level(camera: PerspectiveCamera) {
    if (!this.theme.paved) return void (mirrored.mirrorLevel.value = dimensions.waterLevel);
    const m = this.track.main;
    const i = m.wrap(m.nearest(camera.position.x + this.forward.x * 14, camera.position.z + this.forward.z * 14));
    mirrored.mirrorLevel.value += (m.y[i] - mirrored.mirrorLevel.value) * 0.2;
  }

  /** Worth drawing: within a share of the draw distance and not behind the camera. */
  private near(at: { x: number; z: number }, camera: PerspectiveCamera, share: number) {
    const dx = at.x - camera.position.x;
    const dz = at.z - camera.position.z;
    const d = Math.hypot(dx, dz);
    return d < this.quality.far * share && (d < 25 || dx * this.forward.x + dz * this.forward.z > d * 0.2);
  }

  private movers(body: BufferGeometry, glow: BufferGeometry, count: number) {
    const bodies = new InstancedMesh(body, toy({ roughness: 0.4 }), count);
    bodies.castShadow = true;
    const lights = glows(new InstancedMesh(glow, new MeshBasicMaterial(), count));
    bodies.frustumCulled = lights.frustumCulled = false;
    this.group.add(bodies, lights);
    return [bodies, lights];
  }

  /** Buoys bob, and swing out of the way of anything that brushes past. */
  private moveBuoys(time: number, dt: number, racers: Vector3[], camera: PerspectiveCamera) {
    let shown = 0;
    const { m, q, p } = scratch;
    const tilt = scratch.e.set(0, 0, 0, 'XYZ');
    const one = scratch.one.set(1, 1, 1);
    this.buoys.forEach((buoy, i) => {
      if (!this.near(buoy.home, camera, 0.6)) return;
      for (const racer of racers) {
        const dx = buoy.home.x + buoy.push.x - racer.x;
        const dz = buoy.home.z + buoy.push.z - racer.z;
        const dist = Math.hypot(dx, dz) || 1;
        if (dist > 2) continue;
        buoy.push.x += (dx / dist) * (2 - dist);
        buoy.push.z += (dz / dist) * (2 - dist);
      }
      buoy.push.multiplyScalar(1 - damp(2.5, dt));
      p.copy(buoy.home).add(buoy.push);
      p.y += Math.sin(time * 1.7 + buoy.phase) * 0.12;
      q.setFromEuler(tilt.set(buoy.push.z * 0.35 + Math.sin(time + buoy.phase) * 0.06, 0, -buoy.push.x * 0.35));
      m.compose(p, q, one);
      for (const mesh of this.buoyMeshes) mesh.setMatrixAt(shown, m);
      this.buoyMeshes[1].setColorAt(shown++, this.buoyTints[i % 2]);
    });
    for (const mesh of this.buoyMeshes) {
      mesh.count = shown;
      mesh.instanceMatrix.needsUpdate = true;
    }
    this.buoyMeshes[1].instanceColor!.needsUpdate = true;
  }

  // ---- Building ----------------------------------------------------------

  private solid(geometry: BufferGeometry, options: Parameters<typeof toy>[0] = {}, stone = 0) {
    const mesh = new Mesh(geometry, toy(options, undefined, 0, stone));
    mesh.castShadow = mesh.receiveShadow = true;
    this.group.add(mesh);
    return mesh;
  }

  private span(name: string): [number, number] {
    const list = this.track.main.section;
    return [list.indexOf(name), list.lastIndexOf(name)];
  }

  /** Every stretch of a section that comes up more than once. */
  private runs(name: string) {
    const { section } = this.track.main;
    const found: [number, number][] = [];
    section.forEach((s, i) => {
      if (s !== name) return;
      if (section[i - 1] === name) found[found.length - 1][1] = i;
      else found.push([i, i]);
    });
    return found;
  }

  private addRock(lights: CaveLight[]) {
    const { track } = this;
    const [a, b] = this.span('tunnel');
    // Two arches with open sky between them, and windows out to sea.
    this.group.add(
      createShell(track, a - 1, b + 2, {
        height: 9, thick: 3.6, tint: palette.rock, inner: '#d79a6c', lights: [], sealed: false,
        solid: (r, j) => {
          const third = Math.floor((b - a) / 2 / 2);
          const into = r % third;
          const roof = into > 5;
          const low = j < 3 || j >= SEGMENTS - 3;
          const window = into > 11 && into < 15 && (j === 2 || j === 3 || j === 4);
          return !window && (roof || low);
        },
      }),
    );
    const [c, d] = this.span('cave');
    this.group.add(createShell(track, c - 2, d + 3, { height: 9.5, thick: 5, tint: '#b87a52', inner: '#8d6a63', lights, sealed: true, solid: () => true }));

    const branch: BufferGeometry[] = [];
    for (let i = 0; i < 6; i++) {
      const tall = 0.8 + (i % 3) * 0.5;
      branch.push(new CapsuleGeometry(0.13 + (i % 2) * 0.05, tall, 4, 8).translate(0, tall / 2, 0).rotateZ(0.25 + (i % 3) * 0.25).rotateY(i * 1.1));
    }
    const coral = glows(new InstancedMesh(merge(branch), new MeshBasicMaterial(), lights.length));
    lights.forEach((l, i) => {
      coral.setMatrixAt(i, new Matrix4().makeRotationY(i * 1.7).scale(new Vector3(1.1, 1.1, 1.1)).setPosition(l.x, l.y - 0.6, l.z));
      coral.setColorAt(i, l.tint.clone().multiplyScalar(1.5));
    });
    this.group.add(coral);

    // Cliffs stand well back from the road, where nobody can reach them.
    const random = seeded(31);
    const cliffs: BufferGeometry[] = [];
    for (let tries = 0; cliffs.length < 44 && tries < 5000; tries++) {
      const x = (-400 + random() * 780) * SIZE;
      const z = (-290 + random() * 590) * SIZE;
      const size = 7 + random() * 9;
      const y = track.terrain(x, z);
      if (y < 0.5 || track.beyondRoads(x, z) < size + 11) continue;
      const g = lump(new IcosahedronGeometry(size, 4), size * 0.3, 2.4 / size).scale(1, 1.1 + random() * 0.6, 1).translate(x, y - size * 0.3, z);
      cliffs.push(paint(g, random() < 0.5 ? palette.rock : '#d49a68'));
    }
    this.solid(merge(cliffs), { roughness: 0.95 }, 0.55);
  }

  /** Rails, legs, gates and signs. */
  private addStructures() {
    const { track } = this;
    const m = track.main;
    const solid: BufferGeometry[] = [];
    const light: BufferGeometry[] = [];
    const at = (ribbon: Ribbon, i: number, v: number, y: number): [number, number, number] => {
      const k = ribbon.wrap(i);
      return [ribbon.x[k] - ribbon.dz[k] * v, ribbon.y[k] + y, ribbon.z[k] + ribbon.dx[k] * v];
    };
    const city = this.theme.paved;
    const volcano = track.layout.lava === true;
    const frost = track.layout.id === 'frost';
    const frame = volcano ? '#4d434b' : palette.white;
    for (const ribbon of track.ribbons) {
      for (let i = 2; i < ribbon.count - 2; i += 6) {
        if (!ribbon.pier[i] || ribbon.gap[i] || ribbon.surface[i] === 'asphalt') continue;
        for (const side of [-1, 1]) {
          const [x, y, z] = at(ribbon, i, side * (ribbon.half[i] - 0.4), -0.4);
          const bottom = Math.min(track.terrain(x, z) - 1, y - 1);
          const below = track.locate(x, bottom, z);
          if (ribbon === m && below.beyond < 1.5 && Math.abs(below.s - i * m.step) > 100) continue; // another road passes below
          solid.push(paint(new CylinderGeometry(0.22, 0.3, y - bottom, 8).translate(x, (y + bottom) / 2, z), city ? palette.metal : volcano ? '#4d434b' : frost ? '#7a96b2' : palette.trunk));
          if (ribbon !== m || volcano || frost) continue;
          solid.push(paint(new CylinderGeometry(0.42, 0.42, 0.5, 10).translate(x, 0.1, z), palette.white));
        }
      }
    }
    const [from] = this.span('boardwalk');
    const rails = city ? [] : volcano ? this.runs('crater') : frost ? [] : [this.span('boardwalk'), this.span('bridge')];
    for (const [from, to] of rails) for (const side of [-1, 1]) {
      for (const h of [0.55, 1.05]) {
        const line: [number, number, number][] = [];
        for (let i = from; i <= to; i += 4) line.push(at(m, i, side * (m.half[i] + 0.12), h));
        if (line.length < 2) continue;
        solid.push(paint(props.pipe(line, h > 1 ? 0.1 : 0.06, 7, line.length * 3), h > 1 ? frame : palette.metal));
      }
      for (let i = from; i <= to; i += 2) {
        const [x, y, z] = at(m, i, side * (m.half[i] + 0.12), 0.5);
        solid.push(paint(new CylinderGeometry(0.07, 0.07, 1.1, 6).translate(x, y, z), palette.metal));
        if (i % 4 === 0) light.push(paint(new SphereGeometry(0.11, 8, 6).translate(x, y + 0.72, z), i % 8 ? palette.cyan : palette.coral, 1.6));
      }
    }
    /** An arch over the road with a powered light band. */
    const gate = (i: number, tint: string, height = 7.5) => {
      const w = m.half[m.wrap(i)] + 1.5;
      const curve: [number, number, number][] = [];
      for (let k = 0; k <= 12; k++) {
        const a = (k / 12) * Math.PI;
        const [x, y, z] = at(m, i, -Math.cos(a) * w, Math.sin(a) ** 0.55 * height - 0.8);
        curve.push([x, y, z]);
      }
      solid.push(paint(props.pipe(curve, 0.42, 12, 48), frame));
      const inner = curve.map(([x, y, z]): [number, number, number] => [x + (m.x[m.wrap(i)] - x) * 0.055, y - 0.42, z + (m.z[m.wrap(i)] - z) * 0.055]);
      light.push(paint(props.pipe(inner.slice(1, -1), 0.07, 6, 48), tint, 1.7));
    };
    gate(0, palette.coral, 8.5);
    if (city) {
      m.gaps.forEach((g, k) => gate(g.from - 2, k % 2 ? palette.cyan : palette.coral, 8.5));
      for (const [x, z] of [[100, 214], [160, -170], [-150, -228], [-250, 98], [-250, 140]]) gate(Math.round(track.find(x, z) / m.step), x < -200 ? palette.cyan : palette.coral, 8.5);
    } else if (volcano) {
      const lip = m.gaps[0].from;
      for (const i of [lip - 56, lip - 28, lip, m.gaps[0].to + 6]) gate(i, palette.coral, 9);
      for (const [x, z] of [[-196, 238], [200, 146], [130, 106], [150, 64], [-251, 165]]) gate(Math.round(track.find(x, z) / m.step), palette.gold);
    } else if (frost) {
      // One over each bump, like the gates of a ski run, and a few on the bends.
      m.hops.forEach((i, k) => gate(i, k % 2 ? palette.cyan : palette.coral, 9));
      for (const [x, z] of [[212, -181], [250, 92], [-20, 214], [-304, 84], [-150, -146]]) gate(Math.round(track.find(x, z) / m.step), palette.cyan);
    } else {
      const [jumpFrom] = this.span('jump');
      for (const i of [from + 6, from + 28, from + 50, jumpFrom + 4]) gate(i, i === jumpFrom + 4 ? palette.coral : palette.cyan);
      const over = this.span('bridge');
      for (const i of over) gate(i, palette.coral, 9);
      for (const [x, z] of [[124, 150], [-232, 92]]) gate(Math.round(track.find(x, z) / m.step), palette.coral);
    }

    // Start line: chequers on the ground and the name overhead.
    for (let k = 0; k < 22; k++) {
      for (const row of [0, 1]) {
        const p = track.poseAt(row * 1 + 0.5, -11 + k + 0.5);
        const tile = new PlaneGeometry(1, 1).rotateX(-Math.PI / 2).rotateY(p.heading).translate(p.x, p.y + 0.05, p.z);
        solid.push(paint(tile, (k + row) % 2 ? palette.white : palette.dark));
      }
    }
    const board = (text: string, s: number, v: number, y: number, w: number, h: number, bg: string, lift?: number) => {
      const p = track.poseAt(s, v);
      const base = lift ?? (v ? track.heightAt(p.x, p.z) : p.y);
      const backing = new RoundedBoxGeometry(w + 0.5, h + 0.5, 0.4, 3, 0.18).rotateY(p.heading + FLIP).translate(p.x, base + y, p.z);
      solid.push(paint(backing, palette.white));
      for (const face of [0, FLIP]) {
        const mesh = new Mesh(new PlaneGeometry(w, h), props.sign(text, w, h, bg));
        mesh.rotation.y = p.heading + face;
        mesh.position.set(p.x + Math.sin(p.heading + face) * 0.23, base + y, p.z + Math.cos(p.heading + face) * 0.23);
        this.group.add(mesh);
      }
      if (v) for (const x of [-w * 0.35, w * 0.35]) solid.push(paint(new CylinderGeometry(0.13, 0.13, y + 0.6, 8).translate(p.x + Math.cos(p.heading) * x, base + y / 2 - 0.3, p.z - Math.sin(p.heading) * x), palette.trunk));
    };
    board('TIDEBREAK RALLY', 0.2, 0, 9.5, 12, 2.1, '#e8543f');
    // Arrows round the outside of every bend too tight to take without drifting, facing whoever is coming.
    for (let i = 0; i < m.count; i++) {
      const way = Math.sign(m.curvature[i]);
      let end = i;
      let turned = 0;
      while (end < m.count && m.curvature[end] * way > 1 / 60) turned += Math.abs(m.curvature[end++]) * m.step;
      if (turned > 0.9) {
        for (const share of [0.35, 0.6, 0.85]) {
          const k = Math.round(i + (end - i) * share);
          // As seen from a little way back along the road.
          const from = m.wrap(k - 14);
          const v = -way * (m.half[k] + (m.walls[k] ? 0.9 : 2.6));
          const [x, z] = [m.x[k] - m.dz[k] * v, m.z[k] + m.dx[k] * v];
          if (m.roof[k] || track.locate(x, 1000, z).beyond < 0.5) continue;
          const y = (m.pier[k] ? m.y[k] : track.heightAt(x, z)) + (m.rise[way > 0 ? 0 : 1][k] || (m.walls[k] ? 1 : 0));
          const turn = Math.atan2(m.x[from] - x, m.z[from] - z);
          const mesh = new Mesh(new PlaneGeometry(3.4, 1.5), props.sign(way > 0 ? '>>>' : '<<<', 3.4, 1.5, '#e8543f'));
          mesh.position.set(x + Math.sin(turn) * 0.16, y + 1.7, z + Math.cos(turn) * 0.16);
          mesh.rotation.y = turn;
          this.group.add(mesh);
          solid.push(paint(new RoundedBoxGeometry(3.8, 1.9, 0.25, 2, 0.1).rotateY(turn).translate(x, y + 1.7, z), palette.white));
          for (const leg of [-1.2, 1.2]) solid.push(paint(new CylinderGeometry(0.09, 0.09, 1.6, 6).translate(x + Math.cos(turn) * leg, y + 0.4, z - Math.sin(turn) * leg), palette.metal));
        }
      }
      i = Math.max(i, end);
    }
    this.solid(merge(solid), { roughness: 0.5 });
    this.group.add(glows(new Mesh(merge(light), new MeshBasicMaterial({ vertexColors: true }))));
  }

  /** The wrecked hover-ship lies across the gap: low in the middle, both ends reared up beside the road. */
  private addShip() {
    const m = this.track.main;
    const gap = m.gaps[0];
    const mid = this.track.poseAt(((gap.from + gap.to) / 2) * m.step);
    const parts: BufferGeometry[] = [];
    const light: BufferGeometry[] = [];
    const hull = (side: number) => {
      const place = (g: BufferGeometry) => g.rotateZ(side * 0.3).translate(side * 25, 4.6, side * 2);
      const body = new CapsuleGeometry(6, 22, 10, 26).rotateZ(Math.PI / 2).scale(1, 0.62, 0.8);
      const p = body.attributes.position;
      for (let i = 0; i < p.count; i++) {
        // Torn edge where the hull snapped.
        if (p.getX(i) * side < -9) p.setX(i, -side * (9 + 1.4 * Math.abs(Math.sin(p.getY(i) * 2.3 + p.getZ(i) * 1.7))));
      }
      body.computeVertexNormals();
      parts.push(place(paint(body, palette.white)));
      parts.push(place(paint(new TorusGeometry(4.35, 0.5, 8, 30).scale(1, 0.88, 1).rotateY(Math.PI / 2).translate(side * 3, 0, 0), palette.coral)));
      parts.push(place(paint(new SphereGeometry(3.4, 18, 12).scale(1.5, 0.8, 0.9).translate(side * 9, 2.4, 0), '#2f6f86')));
      for (const z of [-1, 1]) {
        parts.push(place(paint(new CylinderGeometry(1.7, 2.1, 4.6, 18).rotateZ(Math.PI / 2).translate(side * 1, -1, z * 5.2), palette.metal)));
        light.push(place(paint(new TorusGeometry(1.5, 0.16, 8, 22).rotateY(Math.PI / 2).translate(side * 3.45, -1, z * 5.2), side > 0 ? palette.cyan : palette.coral, side > 0 ? 1.5 : 0.7)));
      }
      parts.push(place(paint(new RoundedBoxGeometry(5, 5.4, 0.5, 3, 0.2).rotateZ(side * -0.4).translate(side * 12, 4.4, 0), palette.coral)));
    };
    hull(-1);
    hull(1);
    for (let i = 0; i < 9; i++) {
      parts.push(paint(new RoundedBoxGeometry(3.2, 0.35, 2.4, 2, 0.12).rotateX(i * 1.1).rotateZ(i * 0.7).translate((i - 4) * 3, 1.2 + (i % 3) * 0.4, ((i * 7) % 11) - 5), i % 3 ? palette.white : palette.metal));
    }
    const ship = this.solid(merge(parts), { roughness: 0.45 });
    const glow = glows(new Mesh(merge(light), new MeshBasicMaterial({ vertexColors: true })));
    this.group.add(glow);
    for (const mesh of [ship, glow]) {
      mesh.position.set(mid.x, 0, mid.z);
      mesh.scale.setScalar(1.2);
      mesh.rotation.y = mid.heading;
    }
  }

  private addBackground() {
    const random = seeded(88);
    const land: BufferGeometry[] = [];
    for (let i = 0; i < 17; i++) {
      const a = (i / 17) * Math.PI * 2 + random() * 0.2;
      const r = (640 + random() * 420) * SIZE;
      const size = (45 + random() * 75) * 1.25;
      const [x, z] = [Math.cos(a) * r, Math.sin(a) * r];
      const tall = 0.85 + random() * 0.6;
      // Round weathered hills, or the cones of older volcanoes.
      const peak = this.track.layout.lava || this.track.layout.id === 'frost'
        ? lump(new CylinderGeometry(size * 0.3, size * 1.9, size * 1.5, 26, 9), size * 0.16, 3.4 / size).scale(1.2, tall, 1).translate(x, size * 0.55 * tall, z)
        : lump(new IcosahedronGeometry(size, 4), size * 0.4, 2.2 / size).scale(1.7, tall, 1.3).translate(x, -size * 0.42, z);
      const p = peak.attributes.position;
      const colors = paint(peak, palette.rock).attributes.color;
      const c = new Color();
      for (let v = 0; v < p.count; v++) {
        const y = p.getY(v);
        c.set(this.theme.hills[y < 5 ? 0 : y < size * 0.3 ? 1 : 2]);
        colors.setXYZ(v, c.r, c.g, c.b);
      }
      land.push(peak);
    }
    this.group.add(new Mesh(merge(land), toy({ roughness: 1 }, undefined, 0, 0.12)));

    // Sky-city: white discs and towers held up by glowing lift rings.
    const city: BufferGeometry[] = [];
    const lift: BufferGeometry[] = [];
    for (const [cx, cy, cz, size] of this.theme.paved ? [[-560, 300, -820, 1.25], [420, 380, -1080, 0.9], [980, 300, 260, 1], [-980, 330, 420, 0.7]] : [[1470, 230, -56, 1.35], [1620, 310, 266, 0.8], [1260, 350, -364, 0.6], [-1370, 290, -460, 1.1]]) {
      const add = (g: BufferGeometry, tint: string) => city.push(paint(g.scale(size, size, size).translate(cx, cy, cz), tint));
      add(new SphereGeometry(110, 36, 14).scale(1, 0.2, 1), palette.white);
      add(new CylinderGeometry(116, 116, 7, 40), palette.metal);
      add(new CylinderGeometry(60, 12, 46, 28).translate(0, -36, 0), palette.white);
      for (let i = 0; i < 17; i++) {
        const a = i * 2.4;
        const r = 14 + Math.sqrt(i) * 20;
        const h = 135 - r * 0.9 + random() * 40;
        add(new CapsuleGeometry(8 + random() * 6, h, 5, 12).translate(Math.cos(a) * r, h / 2 + 8, Math.sin(a) * r), i % 5 ? palette.white : '#f0b79e');
      }
      for (const [r, y] of [[118, -2], [34, -48]]) lift.push(paint(new TorusGeometry(r, 2.2, 6, 48).rotateX(Math.PI / 2).translate(0, y, 0).scale(size, size, size).translate(cx, cy, cz), palette.cyan, 1.5));
    }
    this.group.add(new Mesh(merge(city), toy({ roughness: 0.6 })), glows(new Mesh(merge(lift), new MeshBasicMaterial({ vertexColors: true }))));

  }

  private addDome() {
    // The half-sunken research dome, in the lagoon beside the boardwalk.
    const dome: BufferGeometry[] = [paint(new TorusGeometry(17, 1.3, 10, 48).rotateX(Math.PI / 2).translate(0, 0.6, 0), palette.white)];
    for (let i = 0; i < 6; i++) {
      const rib: [number, number, number][] = [];
      for (let k = 0; k <= 10; k++) rib.push([Math.cos((k / 10) * Math.PI) * 16.6, Math.sin((k / 10) * Math.PI) * 14.6, 0]);
      dome.push(paint(props.pipe(rib, 0.42, 7, 30).rotateY((i / 6) * Math.PI), palette.white));
    }
    dome.push(paint(new CylinderGeometry(3, 3.6, 9, 16).translate(3, 3, -2), palette.metal), paint(new SphereGeometry(2.6, 16, 12).translate(-5, 4, 3), palette.coral));
    const domeMesh = this.solid(merge(dome), { roughness: 0.45 });
    const glass = new Mesh(new SphereGeometry(16.3, 36, 14, 0, Math.PI * 2, 0, Math.PI / 2).scale(1, 0.88, 1), toy({ vertexColors: false, color: '#8fdcd8', transparent: true, opacity: 0.34, roughness: 0.08, side: DoubleSide }));
    const core = glows(new Mesh(new SphereGeometry(1.8, 16, 12).translate(3, 8.8, -2), lamp(palette.cyan, 1.8)));
    for (const mesh of [domeMesh, glass, core]) {
      mesh.position.set(-52 * SIZE, -1.4, -156 * SIZE);
      mesh.scale.setScalar(1.25);
      mesh.rotation.z = 0.09;
    }
    this.group.add(glass, core);
  }

  private addCapsules() {
    const count = this.track.capsuleSpots.length;
    const shell = new InstancedMesh(new CapsuleGeometry(0.52, 0.5, 6, 18), toy({ vertexColors: false, color: '#d9fffb', transparent: true, opacity: 0.38, roughness: 0.05 }), count);
    const caps = new InstancedMesh(merge([-1, 1].map((s) => paint(new CylinderGeometry(0.56, 0.5, 0.16, 18).translate(0, s * 0.42, 0), palette.white))), toy({ roughness: 0.4 }), count);
    caps.castShadow = true;
    const core = glows(new InstancedMesh(merge([paint(new IcosahedronGeometry(0.26, 0), palette.coral, 1.8), paint(new TorusGeometry(0.4, 0.035, 6, 22).rotateX(1.2), palette.cyan, 1.8)]), new MeshBasicMaterial({ vertexColors: true }), count));
    for (const mesh of [shell, caps, core]) mesh.frustumCulled = false;
    this.group.add(core, caps, shell);
    return [core, caps, shell];
  }

  private addPads() {
    const base: BufferGeometry[] = [];
    const light: BufferGeometry[] = [];
    for (const pad of this.track.pads) {
      const place = (g: BufferGeometry) => g.rotateX(Math.atan(pad.slope)).rotateY(pad.heading).translate(pad.x, pad.y + 0.04, pad.z);
      base.push(place(paint(new RoundedBoxGeometry(3.6, 0.12, 4.6, 2, 0.05), palette.white)));
      for (let k = 0; k < 3; k++) {
        for (const s of [-1, 1]) light.push(place(paint(new BoxGeometry(1.5, 0.05, 0.42).rotateY(s * 0.6).translate(s * 0.58, 0.075, 1.4 - k * 1.3), palette.cyan)));
      }
    }
    this.solid(merge(base), { roughness: 0.4 });
    const material = new MeshBasicMaterial({ vertexColors: true });
    this.group.add(glows(new Mesh(merge(light), material)));
    return material;
  }
}

/** Soft dark blobs under things, so nothing looks like it floats. The first few follow the racers. */
export class ContactShadows {
  readonly mesh: InstancedMesh;
  private hit: GroundHit = { height: 0, normal: new Vector3(), surface: 'packed' };
  private m = new Matrix4();
  private q = new Quaternion();
  private p = new Vector3();
  private s = new Vector3();
  private turned = new Quaternion();

  /** Which blob belongs to what, so it can go when the thing does. */
  private blobs = new Map<Place, { i: number; m: Matrix4 }>();
  private gone = new Set<Place>();

  constructor(private track: Track, private moving = 10) {
    const still: [number, number, number][] = [
      ...track.palms.map((p): [number, number, number] => [p.x, p.z, 1.5 * p.scale]),
      ...track.rocks.map((p): [number, number, number] => [p.x, p.z, 1.55 * p.scale]),
      ...track.huts.map((p): [number, number, number] => [p.x, p.z, 5]),
      ...track.crates.map((p): [number, number, number] => [p.x, p.z, 1.3]),
      ...track.capsuleSpots.map((p): [number, number, number] => [p.x, p.z, 0.8]),
    ];
    const material = new MeshBasicMaterial({ color: '#4a2a18', map: blobTexture(), transparent: true, opacity: 0.55, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 });
    this.mesh = new InstancedMesh(new PlaneGeometry(2, 2).rotateX(-Math.PI / 2), material, moving + still.length);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 1;
    still.forEach(([x, z, r], i) => this.place(moving + i, x, 1000, z, r, r, 0));
    [...track.palms, ...track.rocks, ...track.huts, ...track.crates].forEach((place, i) => {
      const m = new Matrix4();
      this.mesh.getMatrixAt(moving + i, m);
      this.blobs.set(place, { i: moving + i, m });
    });
    for (let i = 0; i < moving; i++) this.hide(i);
  }

  stand(place: Place, standing: boolean) {
    const blob = this.blobs.get(place);
    if (!blob) return;
    if (standing) {
      this.gone.delete(place);
      this.mesh.setMatrixAt(blob.i, blob.m);
      this.mesh.instanceMatrix.needsUpdate = true;
    } else {
      this.gone.add(place);
      this.hide(blob.i);
    }
  }

  /** Bring back the ones whose thing is standing again. */
  refresh(down: ReadonlySet<Place>) {
    for (const place of [...this.gone]) if (!down.has(place)) this.stand(place, true);
  }

  /** `size` is half the width and half the length. Shrinks and fades out with height. */
  follow(i: number, x: number, y: number, z: number, turn: number, width: number, length: number) {
    if (i >= this.moving) return;
    this.track.ground(x, y, z, this.hit);
    const k = Math.max(0, 1 - (y - this.hit.height) / 7);
    if (k === 0) this.hide(i);
    else this.place(i, x, y, z, width * k, length * k, turn);
    this.mesh.instanceMatrix.needsUpdate = true;
  }

  hide(i: number) {
    this.mesh.setMatrixAt(i, this.m.makeScale(0, 0, 0));
    this.mesh.instanceMatrix.needsUpdate = true;
  }

  private place(i: number, x: number, y: number, z: number, width: number, length: number, turn: number) {
    this.track.ground(x, y, z, this.hit);
    this.q.setFromUnitVectors(UP, this.hit.normal).multiply(this.turned.setFromAxisAngle(UP, turn));
    this.mesh.setMatrixAt(i, this.m.compose(this.p.set(x, this.hit.height + 0.05, z), this.q, this.s.set(width, 1, length)));
  }
}
const UP = new Vector3(0, 1, 0);

export const additive = { transparent: true, depthWrite: false, blending: AdditiveBlending } as const;
