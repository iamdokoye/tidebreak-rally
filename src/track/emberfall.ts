import { SMALL_PALM } from './breakables';
import { lerp, seeded } from '../core/math';
import type { Node, SectionStyle } from './ribbon';
import { gapAt, hopAt, node, SIZE, smooth, streets, type Layout, type Track } from './track';

const STYLES: Record<string, SectionStyle> = {
  forge: { surface: 'packed', cobbled: true, edge: ['stone', ''] },
  glass: { surface: 'packed' },
  ravine: { surface: 'packed', edge: ['cliff', 'cliff'] },
  // The way up: rock on the side of the mountain, open on the side of the drop.
  west: { surface: 'packed', edge: ['', 'cliff'] },
  east: { surface: 'packed', edge: ['cliff', ''] },
  // Its hairpins, with a wall round the outside.
  right: { surface: 'packed', edge: ['stone', ''] },
  left: { surface: 'packed', edge: ['', 'stone'] },
  crater: { surface: 'metal', walls: true, pier: true, floor: 26.5 },
  leap: { surface: 'metal', pier: true, floor: 26.5 },
  tube: { surface: 'wet', walls: true, roof: 'sealed' },
  columns: { surface: 'packed' },
  flow: { surface: 'packed' },
  rim: { surface: 'packed' },
};

/** The lake in the crater, well below the leap, and the pool one of the streams ends in. */
const LAKE = { x: -40, z: -20, radius: 66, level: 28 };
const POOL = { x: -146, z: 118, radius: 17, level: 8 };

/**
 * Past the smithies and along the black beach, then back and forth up the face of the volcano, each stretch above the last. Flat out along
 * the top one, clean over the crater, down through a lava tube and out through the columns.
 */
const MAIN: Node[] = streets([
  [-60, 238, 1.8, 6.4, 'glass'], [20, 246, 1.5, 6.4, 'glass', 150], [120, 238, 1.6, 6.4, 'glass', 150],
  [238, 238, 2.4, 6.2, 'glass', 30], [310, 188, 5, 6, 'ravine', 22], [250, 146, 7.4, 6, 'west', 40],
  [78, 146, 12, 6.2, 'right', 19], [78, 106, 13.6, 6.2, 'right', 19], [102, 106, 14.6, 5.8, 'east'],
  [238, 106, 18.4, 6.2, 'left', 20], [238, 64, 20.2, 6.2, 'left', 20], [210, 64, 21.2, 5.8, 'west'],
  [84, 64, 24.4, 6.2, 'right', 20], [84, 22, 26.2, 6.2, 'right', 20], [110, 22, 27, 5.8, 'east'],
  [242, 22, 30, 6.4, 'left', 20], [242, -20, 31.4, 6.4, 'left', 20], [214, -20, 32, 6, 'west'],
  [70, -20, 34.6, 6, 'west'], [22, -20, 35, 5.6, 'crater'], [-12, -20, 35, 5.6, 'leap'], [-64, -20, 33.4, 5.6, 'crater'], [-104, -20, 32, 5.8, 'columns'],
  [-170, -20, 28.4, 6, 'tube'], [-196, -20, 27, 6, 'tube', 34], [-232, 2.8, 24.4, 5.8, 'columns'], [-316, 56, 18.4, 5.8, 'columns', 24], [-206, 130, 12, 5.8, 'columns', 24], [-296, 200, 6, 6, 'columns', 22], [-262, 246, 3.2, 6.2, 'forge', 20], [-110, 240, 2, 6.2, 'glass'],
]);

/** The rim road, right round the lake on the far side. */
const RIM: [x: number, z: number][] = [[66, -20], [46, -27], [35, -48], [34, -76], [12, -100], [-38, -106], [-88, -99], [-114, -74], [-122, -46], [-138, -27], [-158, -20]];

/** Over the lip of the crater and down the face of the volcano: one to the pool, one to the beach. */
const STREAMS: { points: [x: number, z: number][]; width: number }[] = [
  { points: [[-56, 24], [-76, 50], [-88, 78], [-116, 100], [-140, 114]], width: 4.5 },
  { points: [[-14, 20], [4, 44], [30, 70], [34, 108], [20, 144], [26, 184]], width: 4.5 },
];
/** Metres to the nearest of some lines. */
const toLines = (lines: [number, number][][], x: number, z: number) => {
  let best = Infinity;
  for (const points of lines) {
    for (let i = 1; i < points.length; i++) {
      const [ax, az, bx, bz] = [...points[i - 1], ...points[i]].map((v) => v * SIZE);
      const k = Math.max(0, Math.min(1, ((x - ax) * (bx - ax) + (z - az) * (bz - az)) / ((bx - ax) ** 2 + (bz - az) ** 2)));
      best = Math.min(best, Math.hypot(x - lerp(ax, bx, k), z - lerp(az, bz, k)));
    }
  }
  return best;
};
const BEDS = STREAMS.map((s) => s.points);

const bounds = { minX: -640, maxX: 620, minZ: -540, maxZ: 560, cell: 5 };
const ridges = (x: number, z: number) =>
  Math.sin(x * 0.024 + Math.sin(z * 0.019) * 1.6) * 0.5 + Math.sin(z * 0.037 - x * 0.015 + 1.3) * 0.32 + Math.sin(x * 0.083 + z * 0.067) * 0.18;

function dress(track: Track) {
  const random = seeded(3107);
  const m = track.main;
  const beside = (i: number, side: number, beyond: number) => {
    const k = m.wrap(i);
    const v = side * (m.half[k] + beyond);
    return { x: m.x[k] - m.dz[k] * v, z: m.z[k] + m.dx[k] * v, turn: Math.atan2(-m.dx[k], -m.dz[k]) + (side > 0 ? -Math.PI / 2 : Math.PI / 2) };
  };
  const at = (x: number, z: number) => Math.round(track.find(x, z) / m.step);
  const risen = (i: number, side: number) => m.rise[side > 0 ? 1 : 0][m.wrap(i)] > 0;
  /** Nothing stands in the lake or in running lava. */
  const dry = (x: number, z: number) => track.lakeAt(x, z) === -Infinity && !track.inStream(x, z);

  // ---- The smithies: workshops with open furnaces on both sides of the street.
  const smithy = (i: number, side: number, beyond: number, lift: number, scale: number) => {
    const p = beside(i, side, beyond + 4 * scale);
    if (!track.clearOfThings(p.x, p.z, 4.6 * scale) || !track.clearOfRoads(p.x, p.z, beyond)) return false;
    const y = m.y[m.wrap(i)] + lift;
    (track.stands[`smithy${Math.floor(random() * 2)}`] ??= []).push({ x: p.x, y, z: p.z, scale, turn: p.turn + Math.PI });
    track.obstacles.push({ x: p.x, z: p.z, radius: 6 * scale, top: y + 8 * scale, box: { x: 4.4 * scale, z: 4 * scale, cos: Math.cos(p.turn), sin: Math.sin(p.turn) } });
    return true;
  };
  const from = m.section.indexOf('forge');
  const to = m.section.lastIndexOf('forge');
  for (let i = from + 3; i < to - 4; i++) if (smithy(i, -1, 2.6 + random() * 0.8, 2.3, 1 + random() * 0.15)) i += 4;
  for (let i = from + 5; i < to - 5; i++) if (random() < 0.5 && smithy(i, 1, 2.4 + random(), -0.1, 0.95 + random() * 0.15)) i += 4;
  const small = (kind: string, i: number, side: number, beyond: number, solid: number, scale = 1, tall = 1.3) => {
    const p = beside(i, side, beyond);
    if (risen(i, side) || !dry(p.x, p.z) || track.beyondRoads(p.x, p.z) < beyond * 0.6 || !track.clearOfThings(p.x, p.z, solid + 0.1)) return;
    const y = track.heightAt(p.x, p.z);
    if (y > 0.25) track.stand(kind, p.x, p.z, { y, scale, turn: p.turn + (random() - 0.5) * 0.7, solid, tall });
  };
  for (let i = from + 2; i < to; i += 5) small(['ingots', 'coal', 'barrel', 'ingots'][Math.floor(random() * 4)], i, 1, 1.5 + random() * 0.7, 0.75, 0.95 + random() * 0.25);
  for (let i = 0; i < m.count; i += 4) {
    if (m.walls[i] || m.pier[i] || m.gap[i]) continue;
    for (const side of [-1, 1]) {
      if (random() < 0.09) small('ingots', i, side, 1.7 + random(), 0.75, 0.95 + random() * 0.2);
      if (random() < 0.07) small('coal', i, side, 1.9 + random(), 0.9, 1);
      if (random() < 0.12) for (const k of [0, 1]) small('barrel', i + k, side, 1.6 + k * 1.1, 0.55, 0.9 + random() * 0.25);
    }
  }
  for (let i = -34; i < 20; i++) for (const row of [0, 1]) if (random() < 0.7) small(`fan${Math.floor(random() * 3)}`, i, -1, 3.4 + row * 1.3 + random() * 0.4, 0.3, 0.9 + random() * 0.2, 1.8);

  // ---- Black six-sided columns, packed in clumps close to the road, tallest away from it.
  const clump = (x: number, z: number, scale: number, room: number) => {
    const y = track.terrain(x, z);
    if (y < 0.4 || !dry(x, z) || !track.clearOfRoads(x, z, room + scale * 1.5) || !track.clearOfThings(x, z, scale * 1.5)) return false;
    track.stand('columns', x, z, { y: y - 0.4, scale, turn: random() * 6.28, solid: 1.75, tall: 3.4 });
    return true;
  };
  for (let i = 0; i < m.count; i++) {
    if (m.walls[i] || m.pier[i] || m.cobbled[i]) continue;
    const thick = m.section[i] === 'columns';
    for (const side of [-1, 1]) {
      if (random() > (thick ? 0.5 : 0.1)) continue;
      const beyond = (risen(i, side) ? 13 : 2.4) + random() ** 1.5 * 24;
      const scale = 0.8 + random() * 0.6 + beyond * 0.055;
      const p = beside(i, side, beyond + scale * 1.8);
      clump(p.x, p.z, scale, 1.8);
    }
  }
  // Burnt trees on the slopes, green palms along the beach.
  const tree = (x: number, z: number, room: number) => {
    const y = track.terrain(x, z);
    if (y < 0.6 || y > 32 || !dry(x, z) || !track.clearOfRoads(x, z, room) || !track.clearOfThings(x, z, 2)) return false;
    if (y > 4.5) {
      track.stand('snag', x, z, { y, scale: 0.75 + random() * 0.5, turn: random() * 6.28, solid: 0.35, tall: 4.5 });
      return true;
    }
    // About half are young ones that snap; the rest are plainly bigger, and solid.
    const age = random();
    const place = { x, y, z, scale: age < 0.5 ? 0.5 + age * 0.5 : 1.05 + (age - 0.5) * 0.7, turn: random() * 6.28 };
    track.palms.push(place);
    if (place.scale < SMALL_PALM) track.breakable('palm', place, 0.4, 5 * place.scale);
    else track.tough('trunk', place, 0.5, y + 8);
    return true;
  };
  for (let i = 0; i < m.count; i += 2) {
    if (m.walls[i] || m.pier[i] || m.cobbled[i] || random() > 0.55) continue;
    const side = random() < 0.5 ? -1 : 1;
    const p = beside(i, side, (risen(i, side) ? 14 : 3) + random() * 20);
    tree(p.x, p.z, 2.4);
  }
  const scatter = (count: number, add: (x: number, z: number) => boolean) => {
    for (let placed = 0, tries = 0; placed < count && tries < count * 40; tries++) {
      if (add(lerp(bounds.minX, bounds.maxX, random()), lerp(bounds.minZ, bounds.maxZ, random()))) placed++;
    }
  };
  scatter(110, (x, z) => tree(x, z, 7));
  scatter(150, (x, z) => clump(x, z, 1.4 + random() ** 2 * 3.4, 5));
  scatter(150, (x, z) => {
    const y = track.terrain(x, z);
    const scale = 1 + random() ** 2 * 4;
    if (y < -1.5 || !dry(x, z) || !track.clearOfRoads(x, z, 3 + scale) || !track.clearOfThings(x, z, scale + 1)) return false;
    // On a steep slope a boulder would hang in the air.
    if (Math.hypot(track.terrain(x + scale, z) - track.terrain(x - scale, z), track.terrain(x, z + scale) - track.terrain(x, z - scale)) > scale * 0.9) return false;
    const place = { x, y, z, scale, turn: random() * 6.28 };
    track.rocks.push(place);
    track.tough('rock', place, scale * 0.95, y + scale * 0.85);
    return true;
  });
  // Crates mark the way into every other line.
  for (const cut of track.shortcuts) {
    const i = m.wrap(Math.round(cut.fromS / m.step) - 9);
    for (const side of [-1, 1]) {
      const p = beside(i, side, 2.2);
      if (risen(i, side) || !track.clearOfThings(p.x, p.z, 1.4) || track.beyondRoads(p.x, p.z) < 1.5) continue;
      const place = { x: p.x, y: track.heightAt(p.x, p.z), z: p.z, scale: 1.3, turn: random() * 1.5 };
      track.crates.push(place);
      track.breakable('crate', place, 0.8, 1.4);
    }
  }
  // Foundry weights swing across the road from gantries.
  for (const [x, z, period, phase] of [[-170, 238, 5.2, 0], [160, 106, 4.6, 1.5], [-251, 165, 5, 3]]) track.movers.push({ kind: 'weight', s: at(x, z) * m.step, reach: 6.4, period, phase, radius: 1.15, height: 2.4 });
}

export const emberfall: Layout = {
  id: 'ember',
  bounds,
  styles: STYLES,
  nodes: MAIN,
  gaps: [hopAt(60, 243, 1.5), gapAt(-12, -20, 34, 4.2, 56), hopAt(176, 64, 1.8)],
  shortcuts: [
    {
      // Two channels straight down through the zigzag. When lava fills one, the other has cooled.
      name: 'Upper Channel',
      nodes: [node(-234, 4, 0, 5, 'flow'), node(-246, 18, 22.4, 5.2, 'flow'), node(-248, 44, 19.6, 5.4, 'flow'), node(-241, 76, 16, 5.4, 'flow'), node(-233, 100, 13.4, 5.2, 'flow'), node(-226, 119, 0, 5, 'flow')],
      pads: [50, 110],
      gaps: [],
    },
    {
      name: 'Lower Channel',
      nodes: [node(-284, 78, 0, 5, 'flow'), node(-270, 91, 15, 5.2, 'flow'), node(-264, 113, 13, 5.4, 'flow'), node(-264, 140, 10.6, 5.4, 'flow'), node(-269, 166, 8.2, 5.2, 'flow'), node(-281, 189, 0, 5, 'flow')],
      pads: [50, 110],
      gaps: [],
    },
    {
      // For anyone who would rather not jump.
      name: 'Rim Road',
      detour: true,
      nodes: RIM.map(([x, z], i) => node(x, z, 34.6 - i * 0.42, i === 0 || i === RIM.length - 1 ? 4.6 : 5.4, 'rim')),
      gaps: [],
    },
  ],
  tides: [{ shortcut: 0, period: 56, first: 4 }, { shortcut: 1, period: 56, first: 32 }],
  lava: true,
  lakes: [LAKE, POOL],
  streams: STREAMS,
  land: (x, z, natural, beyond, inside) => {
    const [cx, cz] = [x - LAKE.x * SIZE, z - LAKE.z * SIZE];
    const d = Math.hypot(cx, cz);
    const pool = Math.hypot(x - POOL.x * SIZE, z - POOL.z * SIZE);
    if (pool < POOL.radius + 10) return lerp(POOL.level - 1.6, natural, smooth(POOL.radius - 4, POOL.radius + 8, pool));
    const rough = ridges(x, z) * 3 * smooth(5, 40, beyond);
    const out = Math.max(0, d - LAKE.radius);
    const flow = d < 340 ? toLines(BEDS, x, z) : Infinity;
    // The volcano: a bowl of lava, flanks that fall away to the roads around it, and what is left of the peak standing in broken horns wherever no road goes.
    const around = Math.atan2(cz, cx);
    const jag = 0.78 + 0.16 * Math.sin(around * 5 + 1) + 0.12 * Math.sin(around * 13) + 0.05 * Math.sin(around * 29 + d * 0.1);
    const horn = 40 * jag * smooth(2, 26, out) * (1 - smooth(26, 118, out)) ** 1.3 * smooth(9, 44, beyond) * smooth(7, 30, flow) * smooth(26, 64, d < 260 ? toLines([RIM], x, z) : 260);
    const flank = LAKE.level + 6 - out * 0.24;
    let h = lerp(natural, Math.max(natural, flank), smooth(8, 46, beyond)) + horn;
    // Each stream runs in a bed of its own, always downhill.
    h = lerp(Math.min(h, LAKE.level - 0.5 - out * 0.11), h, Math.max(smooth(5, 15, flow), 1 - smooth(8, 20, beyond)));
    if (d < LAKE.radius + 14) return lerp(LAKE.level - 1.6, h, smooth(LAKE.radius - 5, LAKE.radius + 9, d));
    return inside ? h + rough : Math.max(natural + rough - Math.max(0, beyond - 16) * 0.2, flank + rough - 2 + horn);
  },
  pads: (track) => {
    const jump = track.main.gaps[0].from * track.main.step;
    return [[60, 0], [track.find(170, 146), 0], [jump - 92, -2.6], [jump - 92, 2.6], [track.find(-140, -20), 0], [track.find(-140, 238), 0]];
  },
  capsules: [[150, 236], [170, 146], [150, 106], [140, 64], [160, 22], [150, -20], [-238, 7], [-200, 238]],
  dress,
};
