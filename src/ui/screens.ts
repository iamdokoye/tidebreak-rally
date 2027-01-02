import { chapterOpen, currentChapter, nextStage, stageOpen, starsIn, wonDrivers, type Progress } from '../championship/progress';
import { BOSS, CHAPTERS, COMING, describe, starRules, tip } from '../championship/stages';
import { cleanCode } from '../net/room';
import { roomLink } from '../net/site';
import { cleanPlayer, SEATS, type Player } from '../net/protocol';
import { formatTime, seatOf, type Race } from '../race/race';
import { level, moved, nextPrice, PARTS, STATS, spare, STOCK, type Tune } from '../race/loadout';
import { BUGGIES, CLASSES, DRIVERS, PAINT, paintOf, type CarClass, type Stat } from '../race/roster';
import { alone, LEVELS, MODES, ROOM_MODES, SOLO, type Rules } from '../race/rules';
import { loadGhost } from '../race/ghost';
import { loadTimes, type Time } from '../race/times';
import { ITEM_NAMES } from '../race/items';
import { ITEM_ICONS } from './icons';
import type { Lobby } from '../net/room';
import { MAPS, type MapId } from '../track/maps';
import { ordinal } from './hud';

export type ScreenName = 'title' | 'home' | 'championship' | 'join' | 'help' | 'lobby' | 'results' | 'busy' | null;

export interface ScreenActions {
  race: () => void;
  /** Race a championship stage. */
  stage: (chapter: number, index: number) => void;
  /** Another chapter is being looked at. */
  chapter: (chapter: number) => void;
  host: () => void;
  join: (code: string) => void;
  /** Name, buggy or driver changed. */
  change: (player: Player) => void;
  /** A car was tuned. */
  tune: () => void;
  /** Map, mode or difficulty changed. */
  rules: (rules: Rules) => void;
  /** Rematch in the other mode. */
  swap: () => void;
  start: () => void;
  rematch: () => void;
  leave: () => void;
  settings: () => void;
  click: () => void;
}

export interface LobbyState {
  code: string;
  hosting: boolean;
  lobby: Lobby;
  rules: Rules;
}

function row(name: string, status: string, load: number, paint = 'transparent') {
  const li = document.createElement('li');
  const who = document.createElement('b');
  const what = document.createElement('small');
  who.textContent = name;
  what.textContent = status;
  li.append(who, what);
  li.classList.toggle('empty', load < 0);
  li.style.setProperty('--paint', paint);
  li.style.setProperty('--load', `${Math.max(0, load) * 100}%`);
  return li;
}
/** One line per person in the room, with how far they are, in the paint of their car. */
export function seatRows({ players, connecting }: Lobby, rules: Rules) {
  const people = players.map((p, i) => row(p.name || 'Racer', p.load < 0 ? 'Lost connection' : p.load < 1 ? `Loading ${Math.round(p.load * 100)}%` : 'Ready', p.load, PAINT[seatOf(i, players.length, rules)]));
  return [...people, ...Array.from({ length: connecting }, () => row('New player', 'Connecting…', 0))];
}

/** One line of a leaderboard. */
function timeRow(t: Time, i: number, mine: boolean) {
  const tr = document.createElement('tr');
  tr.classList.toggle('me', mine);
  tr.append(...[String(i + 1), t.name || 'Racer', BUGGIES[t.buggy].name, formatTime(t.time), t.bestLap ? formatTime(t.bestLap) : '–'].map((text) => Object.assign(document.createElement('td'), { textContent: text })));
  return tr;
}

/** A row of buttons where one is chosen. */
const choices = (key: keyof Rules, label: string, options: Record<string, { name: string }>) =>
  `<div class="choices" role="group" aria-label="${label}">${Object.entries(options).map(([id, o]) => `<button type="button" data-rule="${key}" data-value="${id}">${o.name}</button>`).join('')}</div>`;

const ARROW = '<svg viewBox="0 0 12 20" aria-hidden="true"><path d="M2 1l9 9-9 9h-1l3-9-3-9z" fill="currentColor"/></svg>';

/** Little pictures of the maps, drawn here like everything else. */
const palm = (x: number, y: number, s: number) => `<path transform="translate(${x} ${y}) scale(${s})" d="M-1 0C0-9 1-16 4-22C-2-26-8-24-11-19C-9-27-3-30 3-27C1-32-4-34-8-33C-2-38 5-35 6-28C9-34 16-35 20-30C15-31 10-29 8-26C14-28 19-24 20-17C16-22 11-24 7-23C4-16 3-9 3 0Z"/>`;
const tower = (x: number, w: number, h: number) => `<path d="M${x} 60V${60 - h}h${w}V60z"/>`;
const MAP_ART: Record<MapId, string> = {
  coral: `<rect width="160" height="60" fill="#6b3f8f"/><path d="M0 14h160v30H0z" fill="#e8647a"/><path d="M0 28h160v16H0z" fill="#ff9d5c"/><circle cx="104" cy="38" r="13" fill="#ffe3a0"/><path d="M0 40h160v20H0z" fill="#2a8fa3"/><path d="M84 40h40l-8 3h-24zM92 46h26l-6 2h-14z" fill="#ffd58a"/><path d="M0 60V49C40 43 80 52 160 47V60z" fill="#7a4632"/><path d="M60 60C74 54 74 51 66 47h10C86 51 90 55 92 60z" fill="#d99a5e"/><g fill="#1d1430">${palm(20, 52, 1.1)}${palm(38, 54, 0.8)}${palm(142, 52, 1)}</g>`,
  ember: `<rect width="160" height="60" fill="#33264f"/><path d="M0 16h160v44H0z" fill="#6d3a5c"/><path d="M0 32h160v28H0z" fill="#c65a4c"/><path d="M82 16C74 8 84 4 78-2h28C98 5 108 9 100 16z" fill="#57425f"/><path d="M22 60C52 50 66 30 76 14h30C116 32 128 50 160 58V60z" fill="#2b2030"/><path d="M76 14h30l-4 5-6-2-5 4-6-4-5 2z" fill="#ff8a2e"/><path d="M89 19C86 28 94 32 88 41S96 52 92 60h9C102 52 93 48 95 41S91 29 93 19z" fill="#ff6a22"/><path d="M112 24C115 34 124 36 126 46S136 54 138 60h6C141 52 132 50 130 43S120 32 112 24z" fill="#ff6a22"/><path d="M0 60V50h7v-6h6v5h8v-9h7v8h6v7h9v5z" fill="#150f1a"/>`,
  city: `<rect width="160" height="60" fill="#1b1c4d"/><path d="M0 20h160v40H0z" fill="#4d3278"/><path d="M0 36h160v24H0z" fill="#b8507e"/><g fill="#2a2256">${tower(4, 14, 30)}${tower(24, 11, 40)}${tower(58, 13, 34)}${tower(92, 10, 46)}${tower(108, 16, 28)}${tower(140, 13, 38)}</g><g fill="#120f2b">${tower(14, 13, 22)}${tower(40, 16, 27)}${tower(74, 14, 21)}${tower(124, 14, 25)}${tower(150, 10, 18)}</g><path d="M27 26h2v3h-2zM31 32h2v3h-2zM61 32h2v3h-2zM66 38h2v3h-2zM95 20h2v3h-2zM98 29h2v3h-2zM113 38h2v3h-2zM144 28h2v3h-2zM45 38h2v3h-2zM50 43h2v3h-2zM128 40h2v3h-2z" fill="#ffd27a"/><path d="M0 60v-6h160v6z" fill="#0c0a1c"/><path d="M0 55C50 40 100 40 160 52" fill="none" stroke="#2ee6f0" stroke-width="2"/>`,
  frost: `<rect width="160" height="60" fill="#192858"/><path d="M0 16h160v30H0z" fill="#3a6096"/><path d="M0 34h160v26H0z" fill="#88c8e6"/><path d="M10 18C42 6 88 22 146 8" fill="none" stroke="#6af2d8" stroke-width="4" opacity=".5"/><path d="M0 60L34 22l22 18L92 12l34 28 20-14L160 40V60z" fill="#c8dff2"/><path d="M34 22l12 18H22zM92 12l18 28H74z" fill="#ffffff"/><path d="M0 60V46h160v14z" fill="#7cd8f0"/><path d="M16 52h44M82 56h56" stroke="#ffffff" stroke-width="2" opacity=".7"/>`,
};
const mapCards = `<div class="cards" role="group" aria-label="Track">${Object.entries(MAPS).map(([id, m]) => `<button type="button" data-rule="map" data-value="${id}"><svg viewBox="0 0 160 60" preserveAspectRatio="xMidYMid slice" aria-hidden="true">${MAP_ART[id as MapId]}</svg><b>${m.name}</b></button>`).join('')}</div>`;

const STAR = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 1.500l3.200 7 7.600.8-5.700 5.100 1.600 7.500L12 18l-6.700 3.900 1.600-7.500L1.200 9.300l7.600-.8z" fill="currentColor"/></svg>';
/** Three stars, some of them won. */
const stars = (won: number) => `<i class="stars" role="img" aria-label="${won} of 3 stars">${[1, 2, 3].map((n) => `<u${n <= won ? ' class="on"' : ''}>${STAR}</u>`).join('')}</i>`;

const keys = (rows: [string, string][]) => rows.map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`).join('');
const KEYBOARD = keys([['W A S D', 'Drive'], ['Space', 'Drift'], ['Shift', 'Boost'], ['C', 'Hop'], ['E / X', 'Fire ahead / behind'], ['Z', 'Swap item'], ['Q / R', 'Look back / reset'], ['Esc / M', 'Settings / mute']]);
const THUMBS = keys([['Left thumb', 'Steer'], ['Drift, Boost', 'Hold them'], ['Hop', 'Jump over trouble'], ['Item / Back', 'Fire ahead / behind'], ['⇄', 'Swap item']]);
const GAMEPAD = keys([['RT / LT', 'Drive / brake'], ['A or RB', 'Drift'], ['B or LB', 'Boost'], ['Y', 'Hop'], ['X', 'Fire. Stick back: behind'], ['D-pad up', 'Swap item'], ['Back / Start', 'Reset / settings']]);
const ITEM_HELP = {
  emp: 'A ripple that stops engines. Hop over it.',
  drone: 'Hunts the next racer.',
  disc: 'Fast and straight. Hop or swerve.',
  mine: 'Drop it, or lob it ahead.',
  frost: 'Explodes in a wide icy blast. Hop to clear it.',
  surge: 'Turbo speed and invincibility. Ram rivals, trees and rocks aside.',
  decoy: 'A fake you that bursts when hit.',
  shield: 'Takes one hit for you.',
} as const;

/** The picker goes through the cars class by class. */
const KINDS = Object.keys(CLASSES) as CarClass[];
const LINE_UP = KINDS.flatMap((kind) => BUGGIES.map((_, i) => i).filter((i) => BUGGIES[i].kind === kind));

const BARS = [['speed', 'Speed'], ['accel', 'Acceleration'], ['grip', 'Grip'], ['drift', 'Drift'], ['weight', 'Weight'], ['boost', 'Boost']] as const;
const SEGMENTS = '<u></u>'.repeat(10);
const LABELS = Object.fromEntries(BARS) as Record<Stat, string>;
const TUNING = 'Take points from one stat to raise another. Levels 9 and 10 cost double.';
/** What a low stat does to the car, shown as it is taken down. */
const LOW: Record<Stat, string> = {
  speed: 'Low speed: others pull away on every straight.',
  accel: 'Low acceleration: takes far longer to reach top speed, and again after every hit.',
  grip: 'Low grip: turns in late, runs wide, then keeps on turning.',
  drift: 'Low drift: slides wobble, lose speed and fill less boost.',
  weight: 'Low weight: a crash throws you further and costs you speed.',
  boost: 'Low boost: a weaker push that runs out sooner.',
};

/** Light a bar up to `now`, to half a segment, and mark what tuning added or took. */
function fillBar(bar: Element, now: number, stock: number) {
  bar.querySelectorAll('u').forEach((u, i) => {
    u.classList.toggle('on', i < now);
    u.classList.toggle('half', now - i === 0.5);
    u.classList.toggle('more', i >= stock && i < now);
    u.classList.toggle('less', i < stock && i >= Math.floor(now));
  });
}

/** Menu, joining, lobby and results. The parked buggies behind them are the real 3D scene. */
export class Screens {
  current: ScreenName = null;
  private el: Record<string, HTMLElement> = {};
  private garage: HTMLElement;
  private lobby: LobbyState | null = null;
  /** What is picked on the championship screen. */
  private chapter: number;
  private stage: number;

  constructor(root: HTMLElement, private player: Player, private rules: Rules, private progress: Progress, private tunes: Tune[], private actions: ScreenActions) {
    this.chapter = currentChapter(progress);
    this.stage = nextStage(progress, this.chapter);
    root.innerHTML = `
      <div class="screen wide title" data-el="title" hidden>
        <div class="left">
          ${document.querySelector('#loading .logo')!.outerHTML}
          <nav>
            <button type="button" class="go" data-do="championship"><b>Championship</b><small>Clear the stages, beat the bosses</small></button>
            <button type="button" data-do="setup"><b>Quick race</b><small>Three laps against seven drivers</small></button>
            <button type="button" data-do="askJoin"><b>Play with friends</b><small>Private room for 2 to 8, co-op or versus</small></button>
            <button type="button" data-do="settings"><b>Settings</b></button>
            <button type="button" data-do="help"><b>How to play</b></button>
          </nav>
        </div>
      </div>

      <div class="screen wide" data-el="home" hidden>
        <div class="left">
          <section class="panel">
            <header><h2>Race setup</h2><button type="button" data-do="title">Back</button></header>
            <h3>Track</h3>${mapCards}
            <h3>Mode</h3>${choices('mode', 'Mode', SOLO)}<small data-el="soloBlurb"></small>
            <div data-el="soloLevel"><h3>Computer drivers</h3>${choices('level', 'Computer drivers', LEVELS)}</div>
            <div class="best" data-el="best" hidden><h3>Best times</h3><ol data-el="bestList"></ol></div>
            <button type="button" class="go" data-do="race">Race</button>
          </section>
        </div>
        <div class="right" data-el="homeGarage">
          <section class="panel garage" data-el="garage">
            <div class="choices kinds" role="group" aria-label="Kind of car">${KINDS.map((id) => `<button type="button" data-kind="${id}">${CLASSES[id]}</button>`).join('')}</div>
            <div class="picker big"><button type="button" data-pick="buggy" data-by="-1" aria-label="Previous car">${ARROW}</button>
              <div aria-live="polite"><h3 data-el="buggyCount"></h3><b data-el="buggy"></b></div>
              <button type="button" data-pick="buggy" data-by="1" aria-label="Next car">${ARROW}</button></div>
            <p class="perk"><b data-el="perk"></b><small data-el="cost"></small></p>
            <div class="bars">${BARS.map(([key, label]) => `<span>${label}</span><i data-bar="${key}">${SEGMENTS}</i>`).join('')}</div>
            <button type="button" class="stock" data-do="tuning" data-el="tuneButton">Tune this car</button>
            <small class="stock" data-el="tuneNote">Your tuning only counts in quick races so far.</small>
            <div class="tuner">
              <p aria-live="polite"><b data-el="points"></b><small data-el="tuneHint">${TUNING}</small></p>
              ${PARTS.map((part) => `<section role="group" aria-label="${part.name}"><h3>${part.name}</h3>${part.stats.map((stat) => `<div class="stat"><button type="button" data-stat="${stat}" data-by="-1" aria-label="Lower ${LABELS[stat].toLowerCase()}">−</button><div><span>${LABELS[stat]}<small data-price="${stat}"></small></span><i data-tune="${stat}" role="img">${SEGMENTS}</i></div><button type="button" data-stat="${stat}" data-by="1" aria-label="Raise ${LABELS[stat].toLowerCase()}">+</button></div>`).join('')}</section>`).join('')}
              <div class="row"><button type="button" data-do="stockTune" data-el="stockButton">Reset</button><button type="button" class="go" data-do="tuning">Done</button></div>
            </div>
            <div class="picker driver"><button type="button" data-pick="driver" data-by="-1" aria-label="Previous driver">${ARROW}</button>
              <div><h3>Driver (looks only)</h3><b data-el="driver"></b></div>
              <button type="button" data-pick="driver" data-by="1" aria-label="Next driver">${ARROW}</button></div>
            <label class="name"><h3>Your name</h3><input data-el="name" maxlength="12" autocomplete="off" spellcheck="false" enterkeyhint="done"></label>
          </section>
        </div>
      </div>

      <div class="screen wide championship" data-el="championship" hidden>
        <div class="left">
          <section class="panel">
            <header><h2>Championship</h2><button type="button" data-do="title">Back</button></header>
            <div class="cards" role="group" aria-label="Chapter">${CHAPTERS.map(({ map }, i) => `<button type="button" data-chapter="${i}"><svg viewBox="0 0 160 60" preserveAspectRatio="xMidYMid slice" aria-hidden="true">${MAP_ART[map]}</svg><b><span>${MAPS[map].name}</span><small></small></b></button>`).join('')}</div>
            <small class="coming">Still being built: ${COMING.join(', ')}.</small>
            <div class="stages" role="group" aria-label="Stage" data-el="stages"></div>
            <div class="brief" data-el="brief" aria-live="polite"></div>
            <button type="button" class="go" data-do="stage" data-el="stageButton">Race</button>
          </section>
        </div>
        <div class="right" data-el="championshipGarage"></div>
      </div>

      <div class="screen middle" data-el="join" hidden>
        <header><h2>Play with friends</h2><button type="button" data-do="title">Back</button></header>
        <div class="split">
          <div><h3>Start a room</h3>${choices('mode', 'Mode', ROOM_MODES)}<small data-mode-blurb></small>
            <button type="button" class="go" data-do="host">Create room</button></div>
          <div class="form"><label class="name"><h3>Or enter their code</h3><input class="code" data-el="code" maxlength="4" autocomplete="off" autocapitalize="characters" spellcheck="false" enterkeyhint="go"></label>
            <button type="button" class="go" data-do="join">Join room</button></div>
        </div>
        <p class="error" data-el="joinError" role="alert"></p>
      </div>

      <div class="screen middle help" data-el="help" hidden>
        <header><h2>How to play</h2><button type="button" data-do="title">Back</button></header>
        <p>Finish three laps first. <b>Drift</b> through corners and <b>jump</b> to fill the boost dial, then hold <b>boost</b> to burn it. Glowing capsules hold items, and you can carry three.</p>
        <p><b>Hop</b> onto a car to <b>knock it out</b> for three seconds and fill your boost. It works in every race once the first five seconds are over, and the others can do it to you. A shield saves you once. In co-op, friends are safe from each other.</p>
        <div class="split">
          <div>
            <h3>Controls</h3>
            <dl data-for="keyboard">${KEYBOARD}</dl><dl data-for="touch">${THUMBS}</dl><dl data-for="gamepad">${GAMEPAD}</dl>
          </div>
          <div><h3>Items</h3><ul class="items">${(Object.keys(ITEM_HELP) as (keyof typeof ITEM_HELP)[]).map((id) => `<li>${ITEM_ICONS[id]}<span><b>${ITEM_NAMES[id]}</b> ${ITEM_HELP[id]}</span></li>`).join('')}</ul></div>
        </div>
      </div>

      <div class="screen wide" data-el="lobby" hidden>
        <div class="left">
          <section class="panel">
            <h2>Room <span class="code" data-el="roomCode"></span></h2>
            <div class="row link" data-el="share"><button type="button" data-do="share" data-el="shareButton">Copy link</button><input data-el="linkText" aria-label="Room link" readonly hidden></div>
            <ul class="players" data-el="players"></ul>
            <div class="rules" data-el="lobbyRules"><h3>Track</h3>${mapCards}<h3>Mode</h3>${choices('mode', 'Mode', ROOM_MODES)}<small data-mode-blurb></small>
              <div data-el="lobbyLevel"><h3>Computer drivers</h3>${choices('level', 'Computer drivers', LEVELS)}</div></div>
            <button type="button" class="go" data-do="start" data-el="startButton">Start race</button>
            <p class="hint" data-el="lobbyHint"></p>
            <button type="button" data-do="leave">Leave room</button>
          </section>
        </div>
        <div class="right" data-el="lobbyGarage"></div>
      </div>

      <div class="screen middle narrow" data-el="busy" hidden><h2 data-el="busyText"></h2><button type="button" data-do="leave">Cancel</button></div>

      <div class="screen middle" data-el="results" hidden>
        <h2 data-el="resultTitle"></h2>
        <div class="verdict" data-el="verdict" hidden></div>
        <table data-el="raceTable"><thead><tr><th></th><th>Racer</th><th>Time</th><th>Best lap</th><th><abbr title="Knockouts">KOs</abbr></th></tr></thead><tbody data-el="rows"></tbody></table>
        <table class="times" data-el="times" hidden><thead><tr><th></th><th>Racer</th><th>Car</th><th>Time</th><th>Best lap</th></tr></thead><tbody data-el="timeRows"></tbody></table>
        <div class="row"><button type="button" class="go" data-do="rematch" data-el="rematchButton">Rematch</button><button type="button" data-do="swap" data-el="swapButton" hidden></button><button type="button" data-do="leave" data-el="leaveButton">Menu</button></div>
        <p class="hint" data-el="resultHint" role="status"></p>
      </div>`;
    root.querySelectorAll<HTMLElement>('[data-el]').forEach((el) => (this.el[el.dataset.el!] = el));
    this.garage = this.el.garage;

    const run: Record<string, () => void> = {
      race: actions.race, championship: () => this.showChampionship(), stage: () => actions.stage(this.chapter, this.stage), host: actions.host, start: actions.start, rematch: actions.rematch, swap: actions.swap, leave: actions.leave,
      askJoin: () => this.show('join'), join: () => join(), setup: () => this.show('home'), title: () => this.show('title'), help: () => this.show('help'), settings: actions.settings, tuning: () => this.openTuner(!this.garage.classList.contains('tuning')), stockTune: () => this.tune(STOCK), share: () => void this.share(),
    };
    root.addEventListener('click', (e) => {
      const button = (e.target as Element).closest('button');
      if (!button) return;
      actions.click();
      if (button.dataset.do) run[button.dataset.do]();
      if (button.dataset.rule) {
        Object.assign(this.rules, { [button.dataset.rule]: button.dataset.value });
        this.drawRules(this.rules);
        actions.rules({ ...this.rules });
      }
      if (button.dataset.chapter) {
        this.chapter = Number(button.dataset.chapter);
        this.stage = nextStage(this.progress, this.chapter);
        this.drawChampionship();
        actions.chapter(this.chapter);
      }
      if (button.dataset.stage) {
        this.stage = Number(button.dataset.stage);
        this.drawChampionship();
        this.el.stages.querySelector<HTMLElement>(`[data-stage="${this.stage}"]`)?.focus();
      }
      if (button.dataset.pick) {
        const key = button.dataset.pick as 'buggy' | 'driver';
        const order = key === 'buggy' ? LINE_UP : DRIVERS.map((_, i) => i).filter((i) => !DRIVERS[i].boss || wonDrivers(this.progress).includes(i));
        const at = order.indexOf(this.player[key]) + Number(button.dataset.by) + order.length;
        this.change({ [key]: order[at % order.length] });
      }
      if (button.dataset.stat) {
        const next = moved(this.player.buggy, this.tunes[this.player.buggy], button.dataset.stat as Stat, Number(button.dataset.by) as 1 | -1);
        if (next) this.tune(next, button.dataset.stat as Stat);
      }
      if (button.dataset.kind && button.dataset.kind !== BUGGIES[this.player.buggy].kind) this.change({ buggy: LINE_UP.find((i) => BUGGIES[i].kind === button.dataset.kind)! });
    });
    const name = this.el.name as HTMLInputElement;
    name.value = player.name === 'Racer' ? '' : player.name;
    name.placeholder = 'Racer';
    name.addEventListener('change', () => this.change({ name: name.value }));
    name.addEventListener('keydown', (e) => e.key === 'Enter' && name.blur());
    const code = this.el.code as HTMLInputElement;
    code.addEventListener('input', () => (code.value = cleanCode(code.value)));
    // Not a form: sites that show the game in a frame may block those.
    const join = () => {
      if (code.value.length === 4) actions.join(code.value);
      else this.el.joinError.textContent = 'Codes have four letters.';
    };
    code.addEventListener('keydown', (e) => e.key === 'Enter' && join());
    this.drawGarage();
    this.drawRules(rules);
  }

  private drawRules(rules: Rules) {
    const { mode } = rules;
    const solo = alone(rules);
    const roomMode = mode === 'trial' ? 'coop' : mode;
    document.querySelectorAll<HTMLElement>('[data-rule]').forEach((b) => {
      const active = this.el.home.contains(b) ? solo : { ...rules, mode: roomMode };
      b.setAttribute('aria-pressed', String(b.dataset.value === active[b.dataset.rule as keyof Rules]));
    });
    const best = solo.mode === 'trial' ? loadGhost(rules.map) : null;
    this.el.soloBlurb.textContent = best ? `${SOLO.trial.blurb} Best: ${formatTime(best.time)}.` : SOLO[solo.mode as keyof typeof SOLO].blurb;
    this.el.soloLevel.hidden = solo.mode === 'trial';
    this.drawBest(rules, solo.mode);
    document.querySelectorAll('[data-mode-blurb]').forEach((el) => (el.textContent = MODES[roomMode].blurb));
    this.el.lobbyLevel.hidden = !MODES[roomMode].computers;
  }

  /** The three fastest on the chosen track. */
  private drawBest(rules: Rules, mode: Rules['mode']) {
    const times = loadTimes(rules.map, mode === 'trial' ? 'trial' : 'race').slice(0, 3);
    this.el.best.hidden = times.length === 0;
    this.el.bestList.replaceChildren(...times.map((t) => {
      const li = document.createElement('li');
      li.append(Object.assign(document.createElement('b'), { textContent: formatTime(t.time) }), ` ${t.name || 'Racer'}`);
      return li;
    }));
  }

  show(name: ScreenName, error = '') {
    this.current = name;
    for (const key of ['title', 'home', 'championship', 'join', 'help', 'lobby', 'results', 'busy']) this.el[key].hidden = key !== name;
    this.el.joinError.textContent = error;
    if (name === 'home' || name === 'join') this.drawRules(this.rules);
    // One garage, moved to whichever screen is using it.
    if (name === 'home') this.el.homeGarage.append(this.garage);
    if (name === 'championship') this.el.championshipGarage.append(this.garage);
    if (name === 'lobby') this.el.lobbyGarage.append(this.garage);
    this.openTuner(false);
    document.body.dataset.screen = name ?? 'none';
    if (name === 'join' && matchMedia('(pointer: fine)').matches) this.el.code.focus();
  }

  /** Open the championship, on a given stage or the next one to clear. */
  showChampionship(chapter = this.chapter, stage?: number) {
    this.chapter = chapter;
    this.stage = stage ?? nextStage(this.progress, chapter);
    this.show('championship');
    this.drawChampionship();
    this.actions.chapter(chapter);
  }

  /** Stars, tuning or best times came in from another device. */
  refresh() {
    const { progress, chapter, stage } = this;
    const lost = !stageOpen(progress, chapter, stage);
    if (this.current !== 'championship' || lost) {
      this.chapter = currentChapter(progress);
      this.stage = nextStage(progress, this.chapter);
    }
    this.drawGarage();
    if (this.current === 'home') this.drawRules(this.rules);
    if (this.current === 'championship') {
      if (lost) this.showChampionship();
      else this.drawChampionship();
    }
  }

  private drawChampionship() {
    const { progress, chapter, stage } = this;
    const { map, stages, boss } = CHAPTERS[chapter];
    this.el.championship.querySelectorAll<HTMLButtonElement>('[data-chapter]').forEach((b, i) => {
      const open = chapterOpen(progress, i);
      b.disabled = !open;
      b.setAttribute('aria-pressed', String(i === chapter));
      b.querySelector('small')!.textContent = open ? `${starsIn(progress, CHAPTERS[i].map)} of ${CHAPTERS[i].stages.length * 3} stars` : `Beat ${CHAPTERS[i - 1].boss.title}`;
    });
    this.el.stages.innerHTML = stages.map((s, i) => {
      const open = stageOpen(progress, chapter, i);
      const won = progress[map][i];
      return `<button type="button" data-stage="${i}" class="${i === BOSS ? 'boss' : ''}" aria-pressed="${i === stage}" aria-label="${i === BOSS ? boss.title : `Stage ${i + 1}, ${s.name}`}${open ? `, ${won} of 3 stars` : ', locked'}"${open ? '' : ' disabled'}><b>${i === BOSS ? boss.title : i + 1}</b>${open ? stars(won) : '<i class="lock"></i>'}</button>`;
    }).join('');
    const picked = stages[stage];
    const laps = picked.dropEvery ? 'No lap limit' : picked.laps === 1 ? 'One lap' : `${picked.laps} laps`;
    const rivals = stage === BOSS ? 'one against one' : picked.goal.kind === 'time' ? 'on your own' : `${LEVELS[picked.level].name.toLowerCase()} drivers`;
    const won = progress[map][stage];
    this.el.brief.innerHTML = `<h3>${stage === BOSS ? 'Boss' : `Stage ${stage + 1}`}: ${picked.name}</h3><b>${describe(picked)}</b><p>${stage === BOSS ? boss.threat : tip(picked)} <span>${laps}, ${rivals}.</span></p>
      <ol>${starRules(picked).map((rule, i) => `<li class="${i < won ? 'on' : ''}">${STAR}${rule}</li>`).join('')}</ol>`;
    this.el.stageButton.textContent = stage === BOSS ? `Face ${boss.title}` : won ? 'Race again' : 'Race';
  }

  busy(text: string) {
    this.el.busyText.textContent = text;
    this.show('busy');
  }

  fillCode(code: string) {
    (this.el.code as HTMLInputElement).value = code;
  }

  setLobby(state: LobbyState) {
    this.lobby = state;
    const { lobby, hosting, code, rules } = state;
    const { players, connecting, racing } = lobby;
    this.drawRules(rules);
    this.el.lobbyRules.querySelectorAll('button').forEach((b) => (b.disabled = !hosting));
    this.el.roomCode.textContent = code;
    const free = SEATS - players.length - connecting;
    const open = Array.from({ length: Math.max(0, free) }, () => row('Open seat', '', -1));
    this.el.players.replaceChildren(...seatRows(lobby, rules), ...open);
    this.el.startButton.hidden = !hosting;
    const short = players.length < MODES[rules.mode].players;
    (this.el.startButton as HTMLButtonElement).disabled = short;
    this.el.lobbyHint.textContent = racing ? 'A race is on. You are in the next one.' : hosting ? (short ? 'Versus starts when a friend is here.' : players.length < 2 ? 'You can also start now against seven computers.' : players.some((p) => p.load < 1) || connecting ? 'The race waits for anyone still loading.' : '') : 'The host starts the race.';
    this.el.linkText.hidden = true;
    this.el.shareButton.textContent = 'share' in navigator && matchMedia('(pointer: coarse)').matches ? 'Share link' : 'Copy link';
  }

  setResults(race: Race, me: number, options: { title?: string; rematch: string; swap: string; canRematch: boolean; leave: string; hint: string; board?: { times: Time[]; rank: number }; stage?: { stars: number; goal: string; note: string } }) {
    this.el.resultTitle.textContent = options.title ?? this.verdict(race, me);
    const { stage } = options;
    this.el.verdict.hidden = !stage;
    if (stage) {
      const lines = [['b', stage.goal], ['small', stage.note]].filter(([, text]) => text).map(([tag, text]) => Object.assign(document.createElement(tag), { textContent: text }));
      // Drawn once: this runs again and again while others finish, and the stars pop in only the first time.
      if (this.el.verdict.dataset.stars !== `${stage.stars}${stage.goal}${stage.note}`) {
        this.el.verdict.dataset.stars = `${stage.stars}${stage.goal}${stage.note}`;
        this.el.verdict.innerHTML = stars(stage.stars);
        this.el.verdict.append(...lines);
      }
    }
    const { board } = options;
    this.el.times.hidden = !board;
    // Alone against the clock, the board says it all.
    this.el.raceTable.hidden = !!board;
    if (board) this.el.timeRows.replaceChildren(...board.times.map((t, i) => timeRow(t, i, i === board.rank)));
    this.el.swapButton.textContent = options.swap;
    this.el.swapButton.hidden = !options.swap;
    this.el.rows.replaceChildren(
      ...race.results().map((r, i) => {
        const tr = document.createElement('tr');
        tr.classList.toggle('me', r.id === me);
        const cells = [String(i + 1), r.name, r.out ? 'Out' : r.estimated ? `~${formatTime(r.time)}` : formatTime(r.time), r.bestLap ? formatTime(r.bestLap) : '–', String(r.knocks)];
        tr.append(...cells.map((text, k) => {
          const td = document.createElement('td');
          td.textContent = text;
          if (k === 1) td.style.setProperty('--paint', paintOf(r));
          return td;
        }));
        return tr;
      }),
    );
    const button = this.el.rematchButton as HTMLButtonElement;
    button.textContent = options.rematch;
    button.disabled = (this.el.swapButton as HTMLButtonElement).disabled = !options.canRematch;
    this.el.leaveButton.textContent = options.leave;
    this.el.resultHint.textContent = options.hint;
  }

  private verdict(race: Race, me: number) {
    const mine = race.racers[me];
    const winner = race.racers.find((r) => r.place === 1)!;
    if (race.rules.mode === 'trial') return `Finished in ${formatTime(mine.time)}`;
    if (winner === mine) return race.rules.mode === 'duel' ? 'You won the duel!' : 'You won!';
    if (race.rules.mode === 'duel') return `${winner.name} won the duel`;
    return race.friends(me, winner.id) ? `${winner.name} took 1st, you got ${ordinal(mine.place)}` : `You finished ${ordinal(mine.place)}`;
  }

  private change(change: Partial<Player>) {
    Object.assign(this.player, cleanPlayer({ ...this.player, ...change }));
    this.drawGarage();
    this.actions.change(this.player);
  }

  private drawGarage() {
    const buggy = BUGGIES[this.player.buggy];
    const driver = DRIVERS[this.player.driver];
    this.el.buggy.textContent = buggy.name;
    this.el.buggyCount.textContent = `Car ${LINE_UP.indexOf(this.player.buggy) + 1} of ${BUGGIES.length}`;
    this.el.perk.textContent = buggy.perk;
    this.el.cost.textContent = buggy.cost;
    this.garage.querySelectorAll<HTMLElement>('[data-kind]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.kind === buggy.kind)));
    this.el.driver.textContent = driver.name;
    // Rooms and the championship run every car as it comes.
    const quick = this.current !== 'lobby' && this.current !== 'championship';
    const tune = this.tunes[this.player.buggy];
    const isStock = tune.every((n) => n === 0);
    this.el.tuneButton.hidden = !quick;
    this.el.tuneButton.textContent = isStock ? 'Tune this car' : 'Change tuning';
    this.el.tuneNote.hidden = quick || isStock;
    const left = spare(this.player.buggy, tune);
    this.el.points.textContent = left > 0 ? `${left} ${left === 1 ? 'point' : 'points'} to spend` : isStock ? 'As it comes' : 'All points spent';
    this.el.stockButton.setAttribute('aria-disabled', String(isStock));
    for (const [key] of BARS) {
      const stock = buggy.bars[key];
      const now = level(this.player.buggy, tune, key);
      fillBar(this.garage.querySelector(`[data-bar="${key}"]`)!, quick ? now : stock, stock);
      const bar = this.garage.querySelector(`[data-tune="${key}"]`)!;
      fillBar(bar, now, stock);
      bar.setAttribute('aria-label', `${now} of 10${now === stock ? '' : `, was ${stock}`}`);
      const price = nextPrice(this.player.buggy, tune, key);
      this.garage.querySelector(`[data-price="${key}"]`)!.textContent = price > 1 ? `${price} points` : price === 0 ? 'Max' : '';
      // Not `disabled`, which would throw the keyboard off the button on the last step.
      this.garage.querySelectorAll<HTMLElement>(`[data-stat="${key}"]`).forEach((b) => b.setAttribute('aria-disabled', String(!moved(this.player.buggy, tune, key, Number(b.dataset.by) as 1 | -1))));
    }
  }

  private tune(tune: Tune, stat?: Stat) {
    this.tunes[this.player.buggy] = tune;
    this.el.tuneHint.textContent = stat && tune[STATS.indexOf(stat)] < 0 && level(this.player.buggy, tune, stat) < BUGGIES[0].bars[stat] ? LOW[stat] : TUNING;
    this.drawGarage();
    this.actions.tune();
  }

  /** Swap the car's description for the points, or back. */
  private openTuner(open: boolean) {
    const swapped = this.garage.classList.contains('tuning') !== open;
    const inside = this.garage.contains(document.activeElement);
    this.garage.classList.toggle('tuning', open);
    this.el.tuneHint.textContent = TUNING;
    this.garage.scrollTop = 0;
    this.drawGarage();
    // The button just pressed is gone, so move on to the one that undoes it.
    if (swapped && inside) this.garage.querySelector<HTMLElement>(open ? '.tuner .go' : '[data-el="tuneButton"]')?.focus({ preventScroll: true });
  }

  private async share() {
    if (!this.lobby) return;
    const url = roomLink(this.lobby.code);
    const button = this.el.shareButton;
    try {
      if ('share' in navigator && matchMedia('(pointer: coarse)').matches) {
        await navigator.share({ title: 'Tidebreak Rally', text: `Race me! Room ${this.lobby.code}`, url });
        return;
      }
      await navigator.clipboard.writeText(url);
      button.textContent = 'Copied';
      setTimeout(() => (button.textContent = 'Copy link'), 1500);
    } catch (e) {
      if ((e as Error).name === 'AbortError') return;
      // Copying is not allowed here, so show the link to copy by hand.
      const text = this.el.linkText as HTMLInputElement;
      text.value = url;
      text.hidden = false;
      text.select();
    }
  }
}
