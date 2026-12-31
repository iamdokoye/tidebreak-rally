import { SMALL_PALM } from './breakables';
import { seeded } from '../core/math';
import type { Node, SectionStyle } from './ribbon';
import { gapAt, node, smooth, type Layout, type Track } from './track';

const STYLES: Record<string, SectionStyle> = {
  quay: { surface: 'asphalt', walls: true },
  avenue: { surface: 'asphalt' },
  tunnel: { surface: 'asphalt', walls: true, roof: 'sealed' },
  highway: { surface: 'asphalt', walls: true, pier: true, floor: 2.2 },
  canal: { surface: 'asphalt', walls: true, pier: true, floor: -5 },
  oldTown: { surface: 'asphalt', cobbled: true },
  market: { surface: 'wet', cobbled: true },
  docks: { surface: 'metal', walls: true, pier: true, floor: -5 },
  scaffold: { surface: 'metal', pier: true, floor: 3.4 },
  garden: { surface: 'deep' },
};

/** Along the harbour, up the avenue, through the hill, over the city on the highway, down through the old town and out across the docks. */
const MAIN: Node[] = [
  node(-196, 214, 2.2, 7.2, 'quay'), node(-120, 217, 2.2, 7.2, 'quay'), node(-40, 214, 2.2, 7.2, 'quay'), node(50, 214, 2.3, 7.2, 'quay'), node(140, 210, 2.5, 7.2, 'quay'), node(212, 196, 2.8, 6.8, 'quay'),
  node(262, 158, 3.2, 6.5, 'avenue'), node(277, 108, 3.6, 6.5, 'avenue'), node(262, 62, 4, 6.5, 'avenue'), node(226, 22, 4.6, 6.5, 'avenue'), node(222, -22, 5, 6.5, 'avenue'), node(256, -62, 5.4, 6.5, 'avenue'),
  node(286, -108, 6, 6.5, 'tunnel'), node(292, -158, 6.4, 6.1, 'tunnel'), node(266, -206, 6.4, 6.1, 'tunnel'),
  node(214, -232, 6.6, 6.5, 'highway'), node(150, -238, 9, 6.5, 'highway'), node(80, -233, 13.5, 6.5, 'highway'), node(10, -236, 16, 6.5, 'highway'),
  node(-40, -240, 17, 6.5, 'canal'), node(-124, -234, 15, 6.8, 'highway'), node(-196, -208, 14, 6.5, 'highway'), node(-242, -160, 11.5, 6.5, 'highway'), node(-246, -104, 7.6, 6.5, 'highway'),
  node(-214, -62, 4.6, 6.5, 'oldTown'), node(-164, -46, 3.6, 6.8, 'oldTown'), node(-108, -58, 3.2, 6.5, 'oldTown'), node(-52, -66, 3.2, 6.1, 'oldTown'), node(-6, -44, 3.4, 5.9, 'oldTown'),
  node(12, 2, 3.8, 5.9, 'market'), node(-8, 46, 3.8, 5.9, 'market'), node(-56, 62, 3.6, 5.9, 'oldTown'), node(-108, 58, 3.2, 6.1, 'oldTown'), node(-160, 64, 2.8, 6.1, 'oldTown'),
  node(-214, 80, 2.6, 6.1, 'docks'), node(-260, 110, 2.6, 6.1, 'docks'), node(-282, 154, 2.6, 6.5, 'docks'), node(-256, 198, 2.4, 6.8, 'docks'),
];

const bounds = { minX: -640, maxX: 640, minZ: -560, maxZ: 520, cell: 5 };

/** Buildings along every street, each square to the road and clear of all the others, then towers over the rest of the city. */
function dress(track: Track) {
  const random = seeded(2091);
  const m = track.main;

  const build = (x: number, z: number, hx: number, hz: number, height: number, turn: number, room: number) => {
    const cos = Math.cos(turn);
    const sin = Math.sin(turn);
    let low = Infinity;
    for (let i = 0; i < 16; i++) {
      // Points around its outline.
      const k = (i % 4) / 2 - 1;
      const [a, b] = [[k, -1], [1, k], [-k, 1], [-1, -k]][i >> 2];
      const px = x + a * hx * cos + b * hz * sin;
      const pz = z - a * hx * sin + b * hz * cos;
      const land = track.terrain(px, pz);
      low = Math.min(low, land);
      if (land < 0.9 || !track.clearOfRoads(px, pz, room)) return false;
    }
    const reach = Math.hypot(hx, hz);
    for (const o of track.buildings) if (Math.hypot(o.x - x, o.z - z) < (reach + Math.hypot(o.hx, o.hz)) * 0.86) return false;
    track.buildings.push({ x, y: low, z, hx, hz, height, turn, kind: Math.floor(random() * 3) });
    track.obstacles.push({ x, z, radius: reach, top: low + height, box: { x: hx, z: hz, cos, sin } });
    return true;
  };

  // Street fronts. Low beside the old town, tall along the avenue and the highway.
  for (const side of [-1, 1]) {
    for (let i = 0; i < m.count; i += 3) {
      if (m.roof[i]) continue;
      const old = m.section[i] === 'oldTown' || m.section[i] === 'market';
      const hx = 7 + random() * (old ? 4 : 7);
      const hz = 7 + random() * 5;
      const height = old ? 9 + random() * 11 : 18 + random() ** 1.6 * 58;
      const v = side * (m.half[i] + (old ? 4.6 : 5.6) + hz + random() * 1.4);
      const heading = Math.atan2(-m.dx[i], -m.dz[i]);
      build(m.x[i] - m.dz[i] * v, m.z[i] + m.dx[i] * v, hx, hz, height, heading + (side > 0 ? -Math.PI / 2 : Math.PI / 2), old ? 3.2 : 4.2);
    }
  }
  for (let tries = 0; tries < 2600; tries++) {
    const x = bounds.minX + random() * (bounds.maxX - bounds.minX);
    const z = bounds.minZ + random() * (bounds.maxZ - bounds.minZ);
    const size = 9 + random() * 8;
    build(x, z, size, size * (0.8 + random() * 0.4), 24 + random() ** 2 * 90, random() < 0.5 ? 0 : 0.3, 12);
  }

  // Street lamps on alternate sides, and palms between them where the pavement has room.
  for (let i = 0; i < m.count; i += 11) {
    if (m.roof[i] || m.gap[i] || m.gap[m.wrap(i + 4)] || m.gap[m.wrap(i - 4)]) continue;
    const side = (i / 11) % 2 ? 1 : -1;
    const v = side * (m.half[i] + (m.pier[i] ? 0.35 : 2.3));
    const x = m.x[i] - m.dz[i] * v;
    const z = m.z[i] + m.dx[i] * v;
    if (track.locate(x, 1000, z).beyond < 0.2) continue; // a shortcut's mouth
    const y = m.pier[i] ? m.y[i] - 0.3 : track.terrain(x, z);
    // Its arm reaches over the road.
    track.lamps.push({ x, y, z, scale: 1, turn: Math.atan2(-m.dx[i], -m.dz[i]) + (side > 0 ? -Math.PI / 2 : Math.PI / 2) });
    if (!m.walls[i]) track.obstacles.push({ x, z, radius: 0.25, top: y + 7 });
  }
  // Market stalls along the old streets, drums and cones wherever there is pavement.
  for (let i = 0; i < m.count; i += 5) {
    if (m.walls[i] || m.pier[i] || m.roof[i] || m.gap[i]) continue;
    const market = m.section[i] === 'market';
    for (const side of [-1, 1]) {
      const stall = m.cobbled[i] && random() < (market ? 0.75 : 0.22);
      const kind = stall ? 'stall' : ['cone', 'drum', 'drum'][Math.floor(random() * 3)];
      if (!stall && random() > 0.3) continue;
      const v = side * (m.half[i] + (stall ? 2.3 : 1.3));
      const [x, z] = [m.x[i] - m.dz[i] * v, m.z[i] + m.dx[i] * v];
      const solid = stall ? 1.3 : kind === 'drum' ? 0.55 : 0;
      if (track.beyondRoads(x, z) < 1 || !track.clearOfThings(x, z, solid + 0.2)) continue;
      track.stand(kind, x, z, { turn: Math.atan2(-m.dx[i], -m.dz[i]) + (side > 0 ? -Math.PI / 2 : Math.PI / 2), solid, tall: stall ? 2.7 : 1.3 });
    }
  }
  const palm = (x: number, z: number) => {
    const y = track.terrain(x, z);
    if (y < 1 || !track.clearOfRoads(x, z, 3) || !track.clearOfThings(x, z, 2.4)) return;
    // About half are young ones that snap; the rest are plainly bigger, and solid.
    const age = random();
    const place = { x, y, z, scale: age < 0.5 ? 0.5 + age * 0.5 : 1 + (age - 0.5) * 0.6, turn: random() * 6.28 };
    track.palms.push(place);
    if (place.scale < SMALL_PALM) track.breakable('palm', place, 0.4, 5 * place.scale);
    else track.obstacles.push({ x, z, radius: 0.5, top: y + 8 });
  };
  for (let i = 4; i < m.count; i += 8) {
    if (m.roof[i] || m.pier[i]) continue;
    for (const side of [-1, 1]) {
      const v = side * (m.half[i] + 3.6);
      palm(m.x[i] - m.dz[i] * v, m.z[i] + m.dx[i] * v);
    }
  }
  for (let k = 0; k < 500; k++) palm(-250 + random() * 600, -300 + random() * 560);
  for (const [s, v] of [[40, 12.6], [44, 12.6], [track.find(-160, 64) - 12, -11], [track.find(-160, 64) - 9, -12]] as [number, number][]) {
    const p = track.poseAt(s, v);
    const y = track.heightAt(p.x, p.z);
    const place = { x: p.x, y, z: p.z, scale: 1.3, turn: random() * 1.5 };
    track.crates.push(place);
    track.breakable('crate', place, 0.8, 1.4);
  }
}

export const lanternBay: Layout = {
  id: 'city',
  bounds,
  styles: STYLES,
  nodes: MAIN,
  gaps: [gapAt(-68, -240, 34, 3.6, 34)],
  shortcuts: [
    {
      // Up the scaffolding of a half-built tower, straight past the avenue's S-bend.
      name: 'Scaffold Run',
      nodes: [node(276, 100, 0, 3.8, 'scaffold'), node(279, 58, 6.6, 3.5, 'scaffold'), node(278, 22, 8.6, 3.3, 'scaffold'), node(277, -18, 8.6, 3.3, 'scaffold'), node(278, -56, 7.4, 3.5, 'scaffold'), node(285, -96, 0, 3.8, 'scaffold')],
      gaps: [gapAt(278, 12, 13, 1.6, 15)],
    },
    {
      // Through the soft flower beds of the park, over the fountain.
      name: 'Fountain Leap',
      nodes: [node(-76, -62, 0, 4.6, 'garden'), node(-60, -34, 4.4, 4, 'garden'), node(-54, -2, 5.8, 3.8, 'garden'), node(-55, 30, 4.8, 4.2, 'garden'), node(-72, 60, 0, 4.8, 'garden')],
      gaps: [gapAt(-54, -4, 13, 1.7, 14)],
    },
  ],
  land: (x, z, natural, beyond, inside) => {
    // Streets are level. Past the harbour wall the ground drops straight into the sea.
    const flat = Math.max(natural, inside ? 1.9 : natural);
    const seaward = !inside && (z > 150 || (x < -230 && z > 60));
    return seaward ? flat - smooth(4.5, 13, beyond) * 8 : flat + Math.sin(x * 0.021 + z * 0.013) * 0.4 * smooth(10, 60, beyond);
  },
  pads: (track) => {
    const jump = track.main.gaps[0].from * track.main.step;
    return [[150, 0], [jump - 56, -3], [jump - 56, 3], [track.find(150, -238), 0], [track.find(-242, -160), 3], [track.find(-262, 112), 0]];
  },
  capsules: [[20, 214], [270, 84], [288, -146], [90, -234], [-200, -206], [-108, -58], [-130, 60]],
  dress,
};
