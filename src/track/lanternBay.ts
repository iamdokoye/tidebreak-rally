import { SMALL_PALM } from './breakables';
import { seeded } from '../core/math';
import type { Node, SectionStyle } from './ribbon';
import { gapAt, node, SIZE, smooth, streets, type Layout, type Track } from './track';

const STYLES: Record<string, SectionStyle> = {
  quay: { surface: 'asphalt', walls: true },
  avenue: { surface: 'asphalt' },
  tunnel: { surface: 'asphalt', walls: true, roof: 'sealed' },
  highway: { surface: 'asphalt', walls: true, pier: true, floor: 2.2 },
  rooftop: { surface: 'asphalt', walls: true, pier: true, floor: 2.2 },
  oldTown: { surface: 'asphalt', cobbled: true },
  market: { surface: 'wet', cobbled: true },
  docks: { surface: 'metal', walls: true, pier: true, floor: -5 },
  scaffold: { surface: 'metal', pier: true, floor: 3.4 },
  garden: { surface: 'deep' },
};

/**
 * Along the harbour, five street corners in a row, flat out through the tunnel and up onto the rooftops. From roof to roof, down into
 * the market's zigzag, round the park, out to a hairpin on the docks and back.
 */
const MAIN: Node[] = streets([
  [-110, 214, 2.2, 7.2, 'quay'], [40, 214, 2.2, 7.2, 'quay'], [130, 214, 2.4, 6.8, 'avenue'],
  [160, 214, 2.6, 6.6, 'avenue', 23], [160, 144, 3.2, 6.8, 'avenue', 20], [218, 144, 3.6, 6.8, 'avenue', 20], [218, 80, 4, 6.8, 'avenue'],
  [218, 8, 4.6, 6.8, 'avenue', 20], [160, 8, 5, 6.8, 'avenue', 20],
  [160, -34, 5.4, 6.4, 'tunnel'], [172, -92, 6.4, 6.1, 'tunnel', 90], [160, -150, 7.6, 6.4, 'highway'],
  [160, -228, 11, 6.6, 'highway', 34], [84, -228, 15, 6.6, 'rooftop'], [-52, -228, 15.4, 6.6, 'rooftop'], [-84, -228, 9.6, 6.6, 'highway'], [-130, -228, 4.4, 6.4, 'oldTown'],
  [-212, -228, 3.8, 6.7, 'oldTown', 24], [-212, -148, 3.6, 6.6, 'market', 20], [-128, -148, 3.6, 6.6, 'market', 20], [-128, -70, 3.6, 6.6, 'market', 20], [-208, -70, 3.4, 6.6, 'oldTown', 20],
  [-208, 20, 3.2, 6.6, 'oldTown', 20], [-152, 20, 3.2, 6.6, 'oldTown', 20], [-152, 98, 3, 6.7, 'oldTown', 20], [-246, 98, 2.6, 6.4, 'docks'],
  [-284, 98, 2.6, 7, 'docks', 20], [-284, 140, 2.6, 7, 'docks', 20], [-214, 140, 2.6, 6.4, 'docks', 20], [-214, 178, 2.4, 6.6, 'quay'], [-214, 214, 2.2, 7, 'quay', 24],
]);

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

  // The buildings whose roofs the road runs over: one under each stretch between jumps, a little wider than the road.
  for (let i = 0; i < m.count; i++) {
    if (m.section[i] !== 'rooftop' || m.gap[i]) continue;
    let end = i;
    while (m.section[end + 1] === 'rooftop' && !m.gap[end + 1]) end++;
    const mid = (i + end) >> 1;
    let top = Infinity;
    for (let k = i; k <= end; k++) top = Math.min(top, m.y[k]);
    const y = track.terrain(m.x[mid], m.z[mid]);
    track.buildings.push({ x: m.x[mid], y, z: m.z[mid], hx: ((end - i) * m.step) / 2 + 0.4, hz: m.half[mid] + 2.4, height: top - 0.75 - y, turn: Math.atan2(-m.dx[mid], -m.dz[mid]) + Math.PI / 2, kind: 3 });
    i = end;
  }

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
    const place = { x, y, z, scale: 1, turn: Math.atan2(-m.dx[i], -m.dz[i]) + (side > 0 ? -Math.PI / 2 : Math.PI / 2) };
    track.lamps.push(place);
    if (!m.walls[i]) track.tough('lamp', place, 0.25, y + 7);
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
    else track.tough('trunk', place, 0.5, y + 8);
  };
  for (let i = 4; i < m.count; i += 8) {
    if (m.roof[i] || m.pier[i]) continue;
    for (const side of [-1, 1]) {
      const v = side * (m.half[i] + 3.6);
      palm(m.x[i] - m.dz[i] * v, m.z[i] + m.dx[i] * v);
    }
  }
  for (let k = 0; k < 500; k++) palm(-250 + random() * 600, -300 + random() * 560);
  for (const [s, v] of [[40, 12.6], [44, 12.6], [track.find(-168, -148), 11], [track.find(-160, -148), 11.5]] as [number, number][]) {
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
  // Roof to roof to roof, then off the last one and down to the market.
  gaps: [gapAt(66, -228, 18, 2, 17), gapAt(18, -228, 18, 2.2, 18), gapAt(-34, -228, 18, 2.2, 22)],
  shortcuts: [
    {
      // Up the scaffolding of a half-built tower, straight past three of the street corners.
      name: 'Scaffold Run',
      nodes: [node(160, 160, 0, 3.8, 'scaffold'), node(160, 134, 5.6, 3.5, 'scaffold'), node(160, 100, 8.4, 3.2, 'scaffold'), node(160, 54, 8.6, 3.2, 'scaffold'), node(160, 30, 7, 3.5, 'scaffold'), node(160, 3, 0, 3.8, 'scaffold')],
      gaps: [gapAt(160, 82, 13, 1.6, 16)],
    },
    {
      // Straight on through the soft flower beds of the park, over the fountain.
      name: 'Fountain Leap',
      nodes: [node(-208, 6, 0, 4.6, 'garden'), node(-208, 20, 4.4, 4, 'garden'), node(-209, 48, 5.2, 3.8, 'garden'), node(-213, 72, 4, 4.2, 'garden'), node(-222, 89, 2.8, 4.4, 'garden'), node(-234, 97, 0, 4.6, 'garden')],
      gaps: [gapAt(-209, 40, 12, 1.6, 13)],
    },
  ],
  land: (x, z, natural, beyond, inside) => {
    // Streets are level. Past the harbour wall the ground drops straight into the sea.
    const flat = Math.max(natural, inside ? 1.9 : natural);
    const seaward = !inside && (z > 150 || (x < -215 * SIZE && z > 60 * SIZE));
    return seaward ? flat - smooth(4.5, 13, beyond) * 8 : flat + Math.sin(x * 0.021 + z * 0.013) * 0.4 * smooth(10, 60, beyond);
  },
  // Off the line, into the tunnel, either side of the ramp to the roofs, past the market, and out of the hairpin.
  pads: (track) => {
    const jump = track.main.gaps[0].from * track.main.step;
    return [[90, 0], [track.find(162, -44), 0], [jump - 62, 3], [jump - 40, -3], [track.find(-208, -40), 0], [track.find(-240, 140), 0]];
  },
  capsules: [[70, 214], [218, 78], [170, -92], [-160, -228], [-170, -70], [-188, 98]],
  dress,
};
