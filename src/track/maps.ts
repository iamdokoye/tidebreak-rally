import { coralRun } from './coralRun';
import { emberfall } from './emberfall';
import { frosthollow } from './frosthollow';
import { lanternBay } from './lanternBay';
import { Track } from './track';

/** Every map. A new one is a layout, a theme in `render/themes.ts`, and an entry here. */
export const MAPS = {
  coral: { name: 'Coral Run', blurb: 'Village streets, jungle, a sea cave and a road that climbs over itself. Mind the tide, and the crabs.', layout: coralRun },
  city: { name: 'Lantern Bay', blurb: 'Harbour city at dusk. A highway over the rooftops, a tunnel and wet market streets.', layout: lanternBay },
  ember: { name: 'Emberfall', blurb: 'Up a volcano, over the lava in its crater and back down across your own road. The lava channels open and close, so look before you turn in.', layout: emberfall },
  frost: { name: 'Frosthollow', blurb: 'Frozen lake, glowing ice cave and ski village. Ice has little grip — hold your slides and watch the shortcut across the lake.', layout: frosthollow },
} as const;
export type MapId = keyof typeof MAPS;

const built = new Map<MapId, Track>();

/** Working out the land takes a moment, so each map is built once and kept. */
export function trackFor(id: MapId): Track {
  let track = built.get(id);
  if (!track) built.set(id, (track = new Track(MAPS[id].layout)));
  return track;
}
