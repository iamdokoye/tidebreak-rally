import type { Rules } from '../race/rules';
import { themes } from '../render/themes';
import { MAPS, type MapId } from '../track/maps';

const TIPS = [
  'Drift through corners to fill the boost dial, then hold boost to burn it.',
  'Jumps fill the boost dial too.',
  'Glowing capsules hold items. You can carry three at once.',
];
const MAP_TIPS: Record<MapId, string[]> = {
  coral: ['Mind the tide, and the crabs.'],
  city: ['There is a highway over the rooftops and a tunnel under them.'],
  ember: ['The lava channels open and close, so look before you turn in.'],
  frost: ['Ice has little grip — hold your drift and cut across the frozen lake.'],
};
const KNOCKOUT = ['Hop onto a rival car to flatten and knock it out.', 'A shield saves you from one landing.', 'Lie low for too long and the car in last place drops out.'];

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
  start(map: MapId, paint: string, mode?: Rules['mode']) {
    const { root } = this;
    root.dataset.map = map;
    root.style.setProperty('--paint', paint);
    if (this.map !== map) {
      this.map = map;
      this.art.src = `./loading/${map}.webp`;
    }
    root.querySelector('h1')!.textContent = MAPS[map].name;
    this.status.textContent = themes[map].loading;
    const tips = mode === 'knockout' ? KNOCKOUT : [...MAP_TIPS[map], ...TIPS];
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
