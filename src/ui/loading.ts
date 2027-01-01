import { themes } from '../render/themes';
import { MAPS, type MapId } from '../track/maps';

const TIPS = [
  'Drift through corners to fill the boost dial, then hold boost to burn it.',
  'Jumps fill the boost dial too.',
  'Hop onto a rival car to flatten it and put it out for a few seconds.',
  'A shield saves you from one landing.',
  'Glowing capsules hold items. You can carry three at once.',
];
const MAP_TIPS: Record<MapId, string[]> = {
  coral: ['Mind the tide, and the crabs.', 'The hairpin on the cliffs is walled. The jungle bends are not.', 'Save some boost for the surf.'],
  city: ['Drift every street corner: they are too tight to steer round flat out.', 'Three gaps between the rooftops. Keep your speed up.'],
  ember: ['The lava channels open and close, so look before you turn in.', 'The crater needs full speed. Too slow? Take the Rim Road round it.'],
  frost: ['There is a hairpin right after the glacier, so slow down before you see daylight.', 'Ice has little grip, so hold one long drift round the lake.', 'There is a quicker way through a crack in the ice, but it is narrow and has a hole in it.'],
};

/** What is behind the loading screen, and how far along it is. The artwork and layout live in `index.html`, so it shows before any script has arrived. */
export class LoadingScreen {
  readonly crew: HTMLElement;
  private status: HTMLElement;
  private art: HTMLImageElement;
  private map: MapId | null = null;
  private turn = Math.floor(Math.random() * 12);

  constructor(private root: HTMLElement) {
    this.crew = root.querySelector('ol')!;
    this.status = root.querySelector('[role=status]')!;
    this.art = root.querySelector('.art')!;
  }

  /** Back to the start line, for a load of this track. */
  start(map: MapId, paint: string) {
    const { root } = this;
    root.dataset.map = map;
    root.style.setProperty('--paint', paint);
    if (this.map !== map) {
      this.map = map;
      this.art.src = `./loading/${map}.webp`;
    }
    root.querySelector('h1')!.textContent = MAPS[map].name;
    this.status.textContent = themes[map].loading;
    const tips = [...MAP_TIPS[map], ...TIPS];
    root.querySelector('.tip')!.textContent = tips[this.turn++ % tips.length];
    // The car is put back at once instead of reversing there.
    root.classList.add('reset');
    this.progress(0);
    void root.offsetWidth;
    root.classList.remove('reset');
  }

  progress(share: number, text?: string) {
    this.root.style.setProperty('--p', `${share}`);
    this.root.querySelector('output')!.textContent = `${Math.round(share * 100)}`;
    if (text) this.status.textContent = text;
  }

  fail(text: string) {
    this.root.classList.add('failed');
    this.status.textContent = text;
  }

  show(on: boolean) {
    this.root.hidden = !on;
  }
}
