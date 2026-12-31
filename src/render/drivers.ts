import { CapsuleGeometry, CatmullRomCurve3, ConeGeometry, CylinderGeometry, SphereGeometry, TorusGeometry, TubeGeometry, Vector3, type BufferGeometry } from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { bake, merge, paint } from './geometry';
import { palette } from './palette';

const box = (w: number, h: number, d: number, r: number, x: number, y: number, z: number) => new RoundedBoxGeometry(w, h, d, 2, r).translate(x, y, z);
const both = (make: (side: number) => BufferGeometry | BufferGeometry[]) => [-1, 1].flatMap(make);

/** A coil-over spring around its damper, one unit tall. */
export function coilGeometry() {
  const points = [];
  for (let i = 0; i <= 60; i++) points.push(new Vector3(Math.cos((i / 9) * Math.PI * 2) * 0.095, (i / 60) * 0.8 - 0.4, Math.sin((i / 9) * Math.PI * 2) * 0.095));
  return merge([paint(new TubeGeometry(new CatmullRomCurve3(points), 60, 0.024, 4), palette.coral), paint(new CylinderGeometry(0.035, 0.05, 1, 6), palette.metal)]);
}

export interface DriverParts {
  torso: BufferGeometry;
  /** Centred on the neck. */
  head: BufferGeometry;
  /** Hangs along -Y from the shoulder. */
  arm: BufferGeometry;
}

export function driverParts(id: string): DriverParts {
  const arm = (sleeve: string, hand: string) => merge([paint(new CapsuleGeometry(0.075, 0.3, 4, 8).translate(0, -0.18, 0), sleeve), paint(new SphereGeometry(0.095, 10, 8).translate(0, -0.4, 0), hand)]);
  const torso = (tint: string, extra: BufferGeometry[] = []) => merge([paint(new CapsuleGeometry(0.21, 0.26, 5, 12).translate(0, 0.42, 0.34), tint), ...extra]);
  if (id === 'sol') {
    return {
      torso: torso('#e8b23c', [paint(new TorusGeometry(0.17, 0.06, 6, 16).rotateX(Math.PI / 2).translate(0, 0.66, 0.34), palette.coral)]),
      head: merge([
        paint(new SphereGeometry(0.23, 16, 12).translate(0, 0.18, 0), '#a8693f'), paint(box(0.36, 0.09, 0.1, 0.04, 0, 0.21, -0.2), palette.dark),
        paint(new CylinderGeometry(0.52, 0.56, 0.05, 24).translate(0, 0.3, 0), '#f0d28a'), paint(new SphereGeometry(0.25, 14, 8, 0, 6.3, 0, 1.6).scale(1, 0.95, 1).translate(0, 0.31, 0), '#f0d28a'),
        paint(new TorusGeometry(0.25, 0.035, 6, 20).rotateX(Math.PI / 2).translate(0, 0.35, 0), palette.coral),
      ]),
      arm: arm('#e8b23c', '#a8693f'),
    };
  }
  if (id === 'pocket') {
    return {
      torso: merge([paint(box(0.46, 0.5, 0.36, 0.09, 0, 0.42, 0.34), '#38b0ab'), paint(box(0.3, 0.12, 0.05, 0.02, 0, 0.46, 0.15), palette.dark)]),
      head: merge([
        paint(box(0.5, 0.4, 0.4, 0.1, 0, 0.2, 0), palette.white), paint(box(0.4, 0.26, 0.04, 0.02, 0, 0.21, -0.2), palette.dark),
        ...both((s) => bake(paint(box(0.07, 0.11, 0.03, 0.012, s * 0.09, 0.22, -0.225), palette.cyan), 1.5, 1.5, 1.5)),
        paint(new CylinderGeometry(0.02, 0.02, 0.22, 6).translate(0.12, 0.48, 0), palette.metal), bake(paint(new SphereGeometry(0.05, 8, 6).translate(0.12, 0.6, 0), palette.coral), 1.2, 1.2, 1.2),
      ]),
      arm: arm(palette.metal, '#38b0ab'),
    };
  }
  if (id === 'nerry') {
    const frill = (i: number) => new ConeGeometry(0.075, 0.42, 6).translate(0, 0.32, 0).scale(1, 1, 0.5).rotateZ((i - 3) * 0.42).translate(0, 0.16, 0.08);
    return {
      torso: torso('#f0835f'),
      head: merge([
        paint(new SphereGeometry(0.25, 18, 12).scale(1, 0.92, 1.05).translate(0, 0.18, 0), '#45b9a8'), paint(new SphereGeometry(0.13, 12, 8).scale(1.3, 0.7, 1).translate(0, 0.1, -0.19), '#bfe8c0'),
        ...[0, 1, 2, 3, 4, 5, 6].map((i) => paint(frill(i), i % 2 ? palette.coral : '#ffb072')),
        ...both((s) => [paint(new SphereGeometry(0.085, 10, 8).translate(s * 0.13, 0.27, -0.17), palette.white), paint(new SphereGeometry(0.045, 8, 6).translate(s * 0.135, 0.28, -0.24), palette.dark)]),
      ]),
      arm: arm('#f0835f', '#45b9a8'),
    };
  }
  if (id === 'barnacle') {
    // A rusted iron helmet with a caged window, barnacles on top and a beard of kelp.
    const iron = '#7c5a48';
    const shells: [number, number, number, number][] = [[0.12, 0.47, 0.05, 0.07], [-0.02, 0.52, -0.06, 0.055], [0.2, 0.4, 0.14, 0.05], [-0.18, 0.43, 0.08, 0.06], [0.04, 0.5, 0.14, 0.045]];
    return {
      torso: torso('#3f4a3c', [paint(new TorusGeometry(0.24, 0.09, 8, 18).rotateX(Math.PI / 2).translate(0, 0.64, 0.34), iron), paint(box(0.16, 0.2, 0.06, 0.02, 0, 0.44, 0.12), '#c98f3d')]),
      head: merge([
        paint(box(0.62, 0.52, 0.56, 0.2, 0, 0.22, 0), iron), paint(new TorusGeometry(0.19, 0.045, 8, 20).translate(0, 0.24, -0.28), '#4a352c'),
        bake(paint(new SphereGeometry(0.18, 14, 10).scale(1, 1, 0.35).translate(0, 0.24, -0.26), '#9ff0c0'), 1.2, 1.2, 1.2),
        ...[-0.08, 0.08].map((x) => paint(box(0.03, 0.36, 0.03, 0.01, x, 0.24, -0.33), '#4a352c')), paint(box(0.36, 0.03, 0.03, 0.01, 0, 0.24, -0.33), '#4a352c'),
        ...shells.map(([x, y, z, r]) => paint(new ConeGeometry(r, r * 1.6, 7).translate(x, y, z), '#e8dcc4')),
        ...[-0.2, -0.1, 0, 0.1, 0.2].map((x, i) => paint(new ConeGeometry(0.06, 0.34 + (i % 2) * 0.1, 5).rotateX(Math.PI).translate(x, -0.1, -0.22), i % 2 ? '#4f7a3c' : '#6b9a48')),
      ]),
      arm: arm('#3f4a3c', iron),
    };
  }
  if (id === 'volt') {
    // Tram driver's peaked cap over a shock of white hair, with round lit goggles.
    const spike = (i: number) => new ConeGeometry(0.075, 0.42, 5).translate(0, 0.33, 0).rotateZ((i - 3.5) * 0.62).rotateX(0.35).translate(0, 0.14, 0.1);
    return {
      torso: torso('#31307a', [paint(new TorusGeometry(0.17, 0.05, 6, 16).rotateX(Math.PI / 2).translate(0, 0.66, 0.34), palette.gold), ...[0.36, 0.48, 0.6].map((y) => paint(new SphereGeometry(0.03, 8, 6).translate(0, y, 0.13), palette.gold))]),
      head: merge([
        paint(new SphereGeometry(0.23, 16, 12).translate(0, 0.17, 0), '#c98a68'), ...[0, 1, 2, 3, 4, 5, 6, 7].map((i) => paint(spike(i), i % 2 ? '#ffffff' : '#cfe4ff')),
        paint(new CylinderGeometry(0.29, 0.25, 0.15, 20).translate(0, 0.39, 0), '#31307a'), paint(new TorusGeometry(0.25, 0.03, 6, 20).rotateX(Math.PI / 2).translate(0, 0.33, 0), palette.gold),
        paint(box(0.34, 0.03, 0.18, 0.012, 0, 0.32, -0.27), palette.dark),
        ...both((s) => [paint(new TorusGeometry(0.075, 0.025, 6, 16).translate(s * 0.095, 0.2, -0.21), palette.metal), bake(paint(new SphereGeometry(0.07, 10, 8).scale(1, 1, 0.5).translate(s * 0.095, 0.2, -0.2), '#ffe45c'), 1.6, 1.6, 1.6)]),
        paint(box(0.12, 0.025, 0.03, 0.01, 0, 0.07, -0.22), '#b8325e'),
      ]),
      arm: arm('#31307a', palette.white),
    };
  }
  if (id === 'cinder') {
    // A smith's riveted mask with the forge showing through its slits, heavy brows, and a singed red braid.
    return {
      torso: torso('#54423f', [
        paint(box(0.4, 0.46, 0.08, 0.03, 0, 0.36, 0.12), '#8a5630'), paint(box(0.42, 0.07, 0.1, 0.02, 0, 0.3, 0.11), '#4b2f20'), paint(box(0.1, 0.08, 0.04, 0.015, 0, 0.3, 0.05), palette.gold),
        ...both((s) => paint(box(0.06, 0.3, 0.06, 0.02, s * 0.13, 0.62, 0.17), '#4b2f20')),
        ...both((s) => paint(new SphereGeometry(0.14, 12, 8).scale(1, 0.7, 1).translate(s * 0.24, 0.6, 0.34), palette.steel)),
      ]),
      head: merge([
        paint(new SphereGeometry(0.24, 18, 12).translate(0, 0.18, 0.02), '#7a4b38'),
        paint(new SphereGeometry(0.265, 20, 14, 0, Math.PI, 0.5, 2).rotateY(Math.PI).translate(0, 0.17, -0.02), '#4a4a55'),
        paint(box(0.4, 0.07, 0.1, 0.025, 0, 0.31, -0.23), '#33333d'), paint(box(0.05, 0.24, 0.06, 0.02, 0, 0.17, -0.285), '#33333d'),
        ...both((s) => bake(paint(box(0.12, 0.045, 0.04, 0.012, s * 0.1, 0.22, -0.265).rotateZ(s * 0.06), '#ffb04a'), 1.9, 1.3, 0.6)),
        ...[-0.09, -0.045, 0.045, 0.09].map((x) => bake(paint(box(0.018, 0.11, 0.03, 0.006, x, 0.06, -0.255), '#ff7a2a'), 1.7, 0.9, 0.4)),
        ...both((s) => [0.02, 0.32].map((y) => paint(new SphereGeometry(0.025, 6, 5).translate(s * 0.21, y, -0.15), palette.gold))),
        paint(new SphereGeometry(0.25, 14, 8, 0, 6.3, 0, 1.3).translate(0, 0.21, 0.04), '#a8371f'),
        ...[0, 1, 2, 3].map((i) => paint(new SphereGeometry(0.1 - i * 0.012, 9, 7).translate(0, 0.2 - i * 0.12, 0.29 + i * 0.03), i % 2 ? '#c4491f' : '#a8371f')),
        bake(paint(new SphereGeometry(0.05, 7, 5).translate(0, -0.27, 0.4), '#ff8a36'), 1.6, 0.9, 0.4),
      ]),
      arm: arm('#7a4b38', '#4b2f20'),
    };
  }
  if (id === 'plough') {
    // Heavy alpine parka with fur collar, frosted steel visor helmet, and glowing ice goggles.
    return {
      torso: torso('#2c5c7a', [
        paint(new TorusGeometry(0.24, 0.085, 8, 18).rotateX(Math.PI / 2).translate(0, 0.65, 0.34), '#eef6ff'),
        paint(box(0.36, 0.14, 0.1, 0.03, 0, 0.42, 0.13), '#d45a3a'),
      ]),
      head: merge([
        paint(new SphereGeometry(0.27, 18, 12).translate(0, 0.2, 0), '#d6e6f5'),
        paint(box(0.42, 0.14, 0.12, 0.04, 0, 0.22, -0.22), '#1b2c44'),
        ...both((s) => bake(paint(box(0.14, 0.075, 0.04, 0.015, s * 0.1, 0.22, -0.27), '#66f0ff'), 1.6, 1.6, 1.6)),
        paint(new CylinderGeometry(0.28, 0.3, 0.12, 16).translate(0, 0.38, 0.02), '#eef6ff'),
        paint(new ConeGeometry(0.12, 0.24, 6).rotateX(-0.4).translate(0, 0.48, -0.14), '#ff6a3c'),
      ]),
      arm: arm('#2c5c7a', '#eef6ff'),
    };
  }
  // Brindle: a round brass diving helmet.
  return {
    torso: torso('#4c7f94', [paint(new TorusGeometry(0.2, 0.06, 6, 18).rotateX(Math.PI / 2).translate(0, 0.66, 0.34), '#c98f3d')]),
    head: merge([
      paint(new SphereGeometry(0.29, 20, 14).translate(0, 0.2, 0), '#d9a14a'), paint(new TorusGeometry(0.16, 0.04, 8, 20).translate(0, 0.2, -0.25), '#a86f2c'),
      paint(new SphereGeometry(0.155, 14, 10).scale(1, 1, 0.45).translate(0, 0.2, -0.24), '#274653'),
      ...both((s) => paint(new CylinderGeometry(0.09, 0.09, 0.06, 12).rotateZ(Math.PI / 2).translate(s * 0.29, 0.2, 0), '#a86f2c')), paint(new CylinderGeometry(0.05, 0.05, 0.1, 10).translate(0, 0.52, 0), '#a86f2c'),
    ]),
    arm: arm('#4c7f94', '#d9a14a'),
  };
}
