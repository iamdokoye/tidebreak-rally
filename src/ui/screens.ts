import { cleanCode } from '../net/room';
import { roomLink } from '../net/site';
import { cleanPlayer, SEATS, type Player } from '../net/protocol';
import { computersFor, formatTime, type Race } from '../race/race';
import { BUGGIES, CLASSES, DRIVERS, PAINT, type CarClass } from '../race/roster';
import { LEVELS, MODES, type Rules } from '../race/rules';
import { ITEM_NAMES } from '../race/items';
import { ITEM_ICONS } from './icons';
import type { Lobby } from '../net/room';
import { MAPS, type MapId } from '../track/maps';
import { ordinal } from './hud';

export type ScreenName = 'title' | 'home' | 'join' | 'help' | 'lobby' | 'results' | 'busy' | null;

export interface ScreenActions {
  race: () => void;
  host: () => void;
  join: (code: string) => void;
  /** Name, buggy or driver changed. */
  change: (player: Player) => void;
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
/** One line per person in the room, with how far they are. `first` is the first player's place on the grid. */
export function seatRows({ players, connecting }: Lobby, first = 0) {
  const people = players.map((p, i) => row(p.name || 'Racer', p.load < 0 ? 'Lost connection' : p.load < 1 ? `Loading ${Math.round(p.load * 100)}%` : 'Ready', p.load, PAINT[first + i]));
  return [...people, ...Array.from({ length: connecting }, () => row('New player', 'Connecting…', 0))];
}

/** A row of buttons where one is chosen. */
const choices = (key: keyof Rules, label: string, options: Record<string, { name: string }>) =>
  `<div class="choices" role="group" aria-label="${label}">${Object.entries(options).map(([id, o]) => `<button type="button" data-rule="${key}" data-value="${id}">${o.name}</button>`).join('')}</div>`;

const ARROW = '<svg viewBox="0 0 12 20" aria-hidden="true"><path d="M2 1l9 9-9 9h-1l3-9-3-9z" fill="currentColor"/></svg>';

/** Little pictures of the two maps, drawn here like everything else. */
const palm = (x: number, y: number, s: number) => `<path transform="translate(${x} ${y}) scale(${s})" d="M-1 0C0-9 1-16 4-22C-2-26-8-24-11-19C-9-27-3-30 3-27C1-32-4-34-8-33C-2-38 5-35 6-28C9-34 16-35 20-30C15-31 10-29 8-26C14-28 19-24 20-17C16-22 11-24 7-23C4-16 3-9 3 0Z"/>`;
const tower = (x: number, w: number, h: number) => `<path d="M${x} 60V${60 - h}h${w}V60z"/>`;
const MAP_ART: Record<MapId, string> = {
  coral: `<rect width="160" height="60" fill="#6b3f8f"/><path d="M0 14h160v30H0z" fill="#e8647a"/><path d="M0 28h160v16H0z" fill="#ff9d5c"/><circle cx="104" cy="38" r="13" fill="#ffe3a0"/><path d="M0 40h160v20H0z" fill="#2a8fa3"/><path d="M84 40h40l-8 3h-24zM92 46h26l-6 2h-14z" fill="#ffd58a"/><path d="M0 60V49C40 43 80 52 160 47V60z" fill="#7a4632"/><path d="M60 60C74 54 74 51 66 47h10C86 51 90 55 92 60z" fill="#d99a5e"/><g fill="#1d1430">${palm(20, 52, 1.1)}${palm(38, 54, 0.8)}${palm(142, 52, 1)}</g>`,
  city: `<rect width="160" height="60" fill="#1b1c4d"/><path d="M0 20h160v40H0z" fill="#4d3278"/><path d="M0 36h160v24H0z" fill="#b8507e"/><g fill="#2a2256">${tower(4, 14, 30)}${tower(24, 11, 40)}${tower(58, 13, 34)}${tower(92, 10, 46)}${tower(108, 16, 28)}${tower(140, 13, 38)}</g><g fill="#120f2b">${tower(14, 13, 22)}${tower(40, 16, 27)}${tower(74, 14, 21)}${tower(124, 14, 25)}${tower(150, 10, 18)}</g><path d="M27 26h2v3h-2zM31 32h2v3h-2zM61 32h2v3h-2zM66 38h2v3h-2zM95 20h2v3h-2zM98 29h2v3h-2zM113 38h2v3h-2zM144 28h2v3h-2zM45 38h2v3h-2zM50 43h2v3h-2zM128 40h2v3h-2z" fill="#ffd27a"/><path d="M0 60v-6h160v6z" fill="#0c0a1c"/><path d="M0 55C50 40 100 40 160 52" fill="none" stroke="#2ee6f0" stroke-width="2"/>`,
};
const mapCards = `<div class="cards" role="group" aria-label="Track">${Object.entries(MAPS).map(([id, m]) => `<button type="button" data-rule="map" data-value="${id}"><svg viewBox="0 0 160 60" preserveAspectRatio="xMidYMid slice" aria-hidden="true">${MAP_ART[id as MapId]}</svg><b>${m.name}</b></button>`).join('')}</div>`;

const keys = (rows: [string, string][]) => rows.map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`).join('');
const KEYBOARD = keys([['W A S D', 'Drive'], ['Space', 'Drift'], ['Shift', 'Boost'], ['C', 'Hop'], ['E / X', 'Fire ahead / behind'], ['Z', 'Swap item'], ['Q / R', 'Look back / reset'], ['Esc / M', 'Settings / mute']]);
const THUMBS = keys([['Left thumb', 'Steer'], ['Drift, Boost', 'Hold them'], ['Hop', 'Jump over trouble'], ['Item / Back', 'Fire ahead / behind'], ['⇄', 'Swap item']]);
const GAMEPAD = keys([['RT / LT', 'Drive / brake'], ['A or RB', 'Drift'], ['B or LB', 'Boost'], ['Y', 'Hop'], ['X', 'Fire. Stick back: behind'], ['D-pad up', 'Swap item'], ['Back / Start', 'Reset / settings']]);
const ITEM_HELP = {
  emp: 'A ripple that stops engines. Hop over it.',
  drone: 'Hunts the next racer.',
  disc: 'Fast and straight. Hop or swerve.',
  mine: 'Drop it, or lob it ahead.',
  decoy: 'A fake you that bursts when hit.',
  shield: 'Takes one hit for you.',
} as const;

/** The picker goes through the cars class by class. */
const KINDS = Object.keys(CLASSES) as CarClass[];
const LINE_UP = KINDS.flatMap((kind) => BUGGIES.map((_, i) => i).filter((i) => BUGGIES[i].kind === kind));

const BARS = [['speed', 'Speed'], ['accel', 'Acceleration'], ['handling', 'Handling'], ['weight', 'Weight'], ['boost', 'Boost']] as const;

/** Menu, joining, lobby and results. The parked buggies behind them are the real 3D scene. */
export class Screens {
  current: ScreenName = null;
  private el: Record<string, HTMLElement> = {};
  private garage: HTMLElement;
  private lobby: LobbyState | null = null;

  constructor(root: HTMLElement, private player: Player, private rules: Rules, private actions: ScreenActions) {
    root.innerHTML = `
      <div class="screen wide title" data-el="title" hidden>
        <div class="left">
          ${document.querySelector('#loading svg')!.outerHTML}
          <nav>
            <button type="button" class="go" data-do="setup"><b>Play vs computer</b><small>Three laps against seven drivers</small></button>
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
            <h3>Computer drivers</h3>${choices('level', 'Computer drivers', LEVELS)}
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
            <div class="bars">${BARS.map(([key, label]) => `<span>${label}</span><i data-bar="${key}">${'<u></u>'.repeat(5)}</i>`).join('')}</div>
            <div class="picker"><button type="button" data-pick="driver" data-by="-1" aria-label="Previous driver">${ARROW}</button>
              <div><h3>Driver (looks only)</h3><b data-el="driver"></b></div>
              <button type="button" data-pick="driver" data-by="1" aria-label="Next driver">${ARROW}</button></div>
            <label class="name"><h3>Your name</h3><input data-el="name" maxlength="12" autocomplete="off" spellcheck="false" enterkeyhint="done"></label>
          </section>
        </div>
      </div>

      <div class="screen middle" data-el="join" hidden>
        <header><h2>Play with friends</h2><button type="button" data-do="title">Back</button></header>
        <div class="split">
          <div><h3>Start a room</h3>${choices('mode', 'Mode', MODES)}<small data-mode-blurb></small>
            <button type="button" class="go" data-do="host">Create room</button></div>
          <div class="form"><label class="name"><h3>Or enter their code</h3><input class="code" data-el="code" maxlength="4" autocomplete="off" autocapitalize="characters" spellcheck="false" enterkeyhint="go"></label>
            <button type="button" class="go" data-do="join">Join room</button></div>
        </div>
        <p class="error" data-el="joinError" role="alert"></p>
      </div>

      <div class="screen middle help" data-el="help" hidden>
        <header><h2>How to play</h2><button type="button" data-do="title">Back</button></header>
        <p>Finish three laps first. <b>Drift</b> through corners and <b>jump</b> to fill the boost dial, then hold <b>boost</b> to burn it. Glowing capsules hold items, and you can carry three.</p>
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
            <div class="rules" data-el="lobbyRules"><h3>Track</h3>${mapCards}<h3>Mode</h3>${choices('mode', 'Mode', MODES)}<small data-mode-blurb></small>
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
        <table><thead><tr><th></th><th>Racer</th><th>Time</th><th>Best lap</th></tr></thead><tbody data-el="rows"></tbody></table>
        <div class="row"><button type="button" class="go" data-do="rematch" data-el="rematchButton">Rematch</button><button type="button" data-do="swap" data-el="swapButton" hidden></button><button type="button" data-do="leave" data-el="leaveButton">Menu</button></div>
        <p class="hint" data-el="resultHint" role="status"></p>
      </div>`;
    root.querySelectorAll<HTMLElement>('[data-el]').forEach((el) => (this.el[el.dataset.el!] = el));
    this.garage = this.el.garage;

    const run: Record<string, () => void> = {
      race: actions.race, host: actions.host, start: actions.start, rematch: actions.rematch, swap: actions.swap, leave: actions.leave,
      askJoin: () => this.show('join'), join: () => join(), setup: () => this.show('home'), title: () => this.show('title'), help: () => this.show('help'), settings: actions.settings, share: () => void this.share(),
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
      if (button.dataset.pick) {
        const key = button.dataset.pick as 'buggy' | 'driver';
        const order = key === 'buggy' ? LINE_UP : DRIVERS.map((_, i) => i);
        const at = order.indexOf(this.player[key]) + Number(button.dataset.by) + order.length;
        this.change({ [key]: order[at % order.length] });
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
    document.querySelectorAll<HTMLElement>('[data-rule]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.value === rules[b.dataset.rule as keyof Rules])));
    document.querySelectorAll('[data-mode-blurb]').forEach((el) => (el.textContent = MODES[mode].blurb));
    this.el.lobbyLevel.hidden = !MODES[mode].computers;
  }

  show(name: ScreenName, error = '') {
    this.current = name;
    for (const key of ['title', 'home', 'join', 'help', 'lobby', 'results', 'busy']) this.el[key].hidden = key !== name;
    this.el.joinError.textContent = error;
    if (name === 'home' || name === 'join') this.drawRules(this.rules);
    // One garage, moved to whichever screen is using it.
    if (name === 'home') this.el.homeGarage.append(this.garage);
    if (name === 'lobby') this.el.lobbyGarage.append(this.garage);
    document.body.dataset.screen = name ?? 'none';
    if (name === 'join' && matchMedia('(pointer: fine)').matches) this.el.code.focus();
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
    this.el.players.replaceChildren(...seatRows(lobby, computersFor(players.length, rules)), ...open);
    this.el.startButton.hidden = !hosting;
    const short = players.length < MODES[rules.mode].players;
    (this.el.startButton as HTMLButtonElement).disabled = short;
    this.el.lobbyHint.textContent = racing ? 'A race is on. You are in the next one.' : hosting ? (short ? 'Versus starts when a friend is here.' : players.length < 2 ? 'You can also start now against seven computers.' : players.some((p) => p.load < 1) || connecting ? 'The race waits for anyone still loading.' : '') : 'The host starts the race.';
    this.el.linkText.hidden = true;
    this.el.shareButton.textContent = 'share' in navigator && matchMedia('(pointer: coarse)').matches ? 'Share link' : 'Copy link';
  }

  setResults(race: Race, me: number, options: { title?: string; rematch: string; swap: string; canRematch: boolean; leave: string; hint: string }) {
    this.el.resultTitle.textContent = options.title ?? this.verdict(race, me);
    this.el.swapButton.textContent = options.swap;
    this.el.swapButton.hidden = !options.swap;
    this.el.rows.replaceChildren(
      ...race.results().map((r, i) => {
        const tr = document.createElement('tr');
        tr.classList.toggle('me', r.id === me);
        const cells = [String(i + 1), r.name, r.estimated ? `~${formatTime(r.time)}` : formatTime(r.time), r.bestLap ? formatTime(r.bestLap) : '–'];
        tr.append(...cells.map((text, k) => {
          const td = document.createElement('td');
          td.textContent = text;
          if (k === 1) td.style.setProperty('--paint', PAINT[r.id]);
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
    for (const [key] of BARS) this.garage.querySelectorAll(`[data-bar="${key}"] u`).forEach((u, i) => u.classList.toggle('on', i < buggy.bars[key]));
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
