import { lerp, seeded } from '../core/math';
import type { Gap, Node, SectionStyle } from './ribbon';
import { gapAt, node, SIZE, smooth, type Layout, type Track } from './track';

const STYLES: Record<string, SectionStyle> = {
  beach: { surface: 'packed' },
  grove: { surface: 'packed' },
  tunnel: { surface: 'packed', walls: true, roof: 'arches' },
  boardwalk: { surface: 'metal', walls: true, pier: true },
  jump: { surface: 'metal', pier: true },
  landing: { surface: 'packed' },
  cave: { surface: 'wet', walls: true, roof: 'sealed' },
  climb: { surface: 'packed' },
  dunes: { surface: 'packed' },
  planks: { surface: 'metal', pier: true },
  ridge: { surface: 'deep' },
};

const MAIN: Node[] = [
  node(-110, 236, 1.4, 10, 'beach'), node(-20, 238, 1.3, 10, 'beach'), node(80, 236, 1.5, 9.5, 'beach'), node(168, 228, 2.2, 9, 'beach'),
  node(222, 218, 3, 8.5, 'grove'), node(266, 197, 3.8, 8, 'grove'), node(290, 163, 4.2, 7.5, 'grove'), node(253, 121, 5.5, 7.5, 'grove'), node(216, 78, 6, 7.5, 'grove'), node(253, 34, 5, 7.5, 'grove'), node(290, -8, 5.5, 8, 'grove'),
  node(306, -52, 7, 8, 'tunnel'), node(308, -100, 8, 7.5, 'tunnel'), node(286, -150, 8, 7.5, 'tunnel'), node(240, -186, 6.5, 7, 'tunnel'),
  node(176, -205, 4.2, 6.2, 'boardwalk'), node(90, -209, 3.6, 6, 'boardwalk'), node(14, -199, 4, 6.5, 'boardwalk'),
  node(-44, -186, 4.6, 7.5, 'jump'), node(-128, -164, 3.4, 9, 'landing'),
  node(-184, -148, 2, 8, 'cave'), node(-240, -120, 0.4, 7, 'cave'), node(-278, -72, -0.2, 7, 'cave'), node(-288, -20, 0.3, 7.5, 'cave'),
  node(-274, 30, 3.5, 8, 'climb'), node(-232, 62, 9, 8, 'climb'), node(-180, 68, 15, 8, 'climb'),
  node(-126, 72, 20, 9, 'dunes'), node(-98, 106, 20, 9.5, 'dunes'), node(-126, 146, 16, 10, 'dunes'), node(-190, 166, 10, 10.5, 'dunes'), node(-256, 175, 5, 10.5, 'dunes'),
  node(-310, 177, 2.6, 10, 'dunes'), node(-338, 189, 1.9, 10, 'dunes'), node(-347, 212, 1.6, 10, 'beach'), node(-338, 236, 1.4, 10, 'beach'), node(-310, 247, 1.4, 10, 'beach'), node(-240, 243, 1.4, 10, 'beach'), node(-180, 237, 1.4, 10, 'beach'),
];

const MAIN_GAPS: Gap[] = [gapAt(-72, -179, 32, 4, 32)];

const SHORTCUTS: Layout['shortcuts'] = [
  {
    // Bare planks over the inlet, skipping a whole S-bend. No rails, and a missing section.
    name: 'Broken Pier',
    nodes: [node(287, 176, 0, 3.6, 'planks'), node(299, 140, 4.6, 3.4, 'planks'), node(304, 105, 4.8, 3.2, 'planks'), node(304, 62, 4.8, 3.2, 'planks'), node(301, 24, 5, 3.4, 'planks'), node(292, -10, 0, 3.6, 'planks')],
    gaps: [gapAt(304, 92, 13, 1.6, 15)],
  },
  {
    // Straight over the dune crest through soft sand, with a leap across the blowhole.
    name: 'Blowhole Leap',
    nodes: [node(-212, 65, 0, 4.4, 'ridge'), node(-184, 88, 16, 3.8, 'ridge'), node(-168, 116, 17.5, 3.8, 'ridge'), node(-162, 140, 15, 4.2, 'ridge'), node(-178, 162, 0, 4.8, 'ridge')],
    gaps: [gapAt(-170, 112, 14, 1.9, 15)],
  },
];

const bounds = { minX: -670, maxX: 640, minZ: -500, maxZ: 530, cell: 5 };

/** Gentle repeatable hills from a few rotated waves. */
const hills = (x: number, z: number) =>
  Math.sin(x * 0.021 + Math.sin(z * 0.017) * 1.7) * 0.5 + Math.sin(z * 0.034 - x * 0.012 + 1.3) * 0.32 + Math.sin(x * 0.071 + z * 0.058) * 0.18;

/** Palms, rocks, huts and crates. */
function dress(track: Track) {
  const random = seeded(2106);
  const m = track.main;
  // Beside the road first, dense in the grove, then sparser over the whole island.
  const palm = (x: number, z: number, room: number) => {
    const y = track.terrain(x, z);
    if (y < 0.6 || !track.clearOfRoads(x, z, room) || !track.clearOfThings(x, z, 3.2)) return;
    track.palms.push({ x, y, z, scale: 0.85 + random() * 0.6, turn: random() * 6.28 });
    track.obstacles.push({ x, z, radius: 0.5, top: y + 8 });
  };
  for (let i = 0; i < m.count; i++) {
    const section = m.section[i];
    if (m.walls[i] || m.pier[i]) continue;
    const tries = section === 'grove' ? 3 : random() < 0.35 ? 1 : 0;
    for (let k = 0; k < tries; k++) {
      const v = (random() < 0.5 ? -1 : 1) * (m.half[i] + 4 + random() * (section === 'grove' ? 20 : 26));
      palm(m.x[i] - m.dz[i] * v, m.z[i] + m.dx[i] * v, 3.4);
    }
  }
  const scatter = (count: number, add: (x: number, z: number) => boolean) => {
    for (let placed = 0, tries = 0; placed < count && tries < count * 40; tries++) {
      if (add(lerp(bounds.minX, bounds.maxX, random()), lerp(bounds.minZ, bounds.maxZ, random()))) placed++;
    }
  };
  scatter(140, (x, z) => (palm(x, z, 8), track.terrain(x, z) > 0.6));
  scatter(160, (x, z) => {
    const y = track.terrain(x, z);
    const scale = 1.2 + random() ** 2 * 5;
    if (y < -1.5 || !track.clearOfRoads(x, z, 5 + scale) || !track.clearOfThings(x, z, scale + 2)) return false;
    track.rocks.push({ x, y, z, scale, turn: random() * 6.28 });
    track.obstacles.push({ x, z, radius: scale * 0.95, top: y + scale * 0.85 });
    return true;
  });
  const hut = (s: number, v: number) => {
    const p = track.poseAt(s, v);
    const y = track.terrain(p.x, p.z);
    if (y < -1 || !track.clearOfThings(p.x, p.z, 5)) return;
    track.huts.push({ x: p.x, y, z: p.z, scale: 1, turn: p.heading + (v > 0 ? -Math.PI / 2 : Math.PI / 2) });
    track.obstacles.push({ x: p.x, z: p.z, radius: 3.4, top: y + 6 });
  };
  for (const [s, v] of [[42, -23], [87, -24], [146, -23], [180, 22], [224, -25], [300, 23], [462, -22], [784, 22], [track.length - 98, -23], [track.length - 154, -24], [track.length - 266, 23]]) hut(s, v);

  // Loose crates mark the risky lines' entrances and dress the beach.
  for (const [s, v] of [[28, 15.5], [31, 17], [168, -16], [track.length - 56, 15.5], [track.length - 210, -16.5], [353, 14.5]]) {
    const p = track.poseAt(s, v);
    const y = track.heightAt(p.x, p.z);
    if (!track.clearOfThings(p.x, p.z, 1.4)) continue;
    track.crates.push({ x: p.x, y, z: p.z, scale: 1.3, turn: random() * 1.5 });
    track.obstacles.push({ x: p.x, z: p.z, radius: 0.95, top: y + 1.4 });
  }
}

export const coralRun: Layout = {
  id: 'coral',
  bounds,
  styles: STYLES,
  nodes: MAIN,
  gaps: MAIN_GAPS,
  shortcuts: SHORTCUTS,
  land: (x, z, natural, beyond, inside) =>
    inside
      ? natural + hills(x, z) * 3 * smooth(4, 40, beyond) + smooth(10, 70, beyond) * 2
      : natural + hills(x, z) * smooth(8, 30, beyond) - Math.max(0, beyond - 13) * 0.21,
  // Where speed matters: off the line, into the jump, out of the cave, and on the sprint.
  pads: (track) => {
    const jump = track.main.gaps[0].from * track.main.step;
    return [[150 * SIZE, 0], [jump - 56, -3], [jump - 56, 3], [track.find(-276, 24), 0], [track.find(-160, 158), -4], [track.find(-256, 176), 4]];
  },
  capsules: [[60, 237], [236, 56], [310, -116], [100, -209], [-205, -139], [-110, 128], [-285, 176]],
  dress,
};
