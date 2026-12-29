import { coralRun } from './coralRun';
import { lanternBay } from './lanternBay';
import { Track } from './track';

/** Every map. A new one is a layout, a theme in `render/themes.ts`, and an entry here. */
export const MAPS = {
  coral: { name: 'Coral Run', blurb: 'Sandy coast, late afternoon. Dunes, a sea cave and a leap over a wreck.', layout: coralRun },
  city: { name: 'Lantern Bay', blurb: 'Harbour city at dusk. A highway over the rooftops, a tunnel and wet market streets.', layout: lanternBay },
} as const;
export type MapId = keyof typeof MAPS;

const built = new Map<MapId, Track>();

/** Working out the land takes a moment, so each map is built once and kept. */
export function trackFor(id: MapId): Track {
  let track = built.get(id);
  if (!track) built.set(id, (track = new Track(MAPS[id].layout)));
  return track;
}
