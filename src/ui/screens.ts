import { cleanCode, shareLink } from '../net/room';
import { cleanPlayer, type Player } from '../net/protocol';
import { formatTime, type Race } from '../race/race';
import { BUGGIES, DRIVERS, PAINT } from '../race/roster';
import { LEVELS, MODES, type Level, type Mode, type Rules } from '../race/rules';
import { ordinal } from './hud';

export type ScreenName = 'home' | 'join' | 'lobby' | 'results' | 'busy' | null;

export interface ScreenActions {
  race: () => void;
  host: () => void;
  join: (code: string) => void;
  /** Name, buggy or driver changed. */
  change: (player: Player) => void;
  /** Mode or difficulty changed. */
  rules: (rules: Rules) => void;
  /** Rematch in the other mode. */
  swap: () => void;
  start: () => void;
  rematch: () => void;
  leave: () => void;
  click: () => void;
}

export interface LobbyState {
  code: string;
  hosting: boolean;
  players: Player[];
  rules: Rules;
}

/** A row of buttons where one is chosen. */
const choices = (key: 'mode' | 'level', label: string, options: Record<string, { name: string }>) =>
  `<div class="choices" role="group" aria-label="${label}">${Object.entries(options).map(([id, o]) => `<button type="button" data-rule="${key}" data-value="${id}">${o.name}</button>`).join('')}</div>`;

const BARS = [['speed', 'Speed'], ['accel', 'Acceleration'], ['handling', 'Handling'], ['weight', 'Weight']] as const;

/** Menu, joining, lobby and results. The parked buggies behind them are the real 3D scene. */
export class Screens {
  current: ScreenName = null;
  private el: Record<string, HTMLElement> = {};
  private garage: HTMLElement;
  private lobby: LobbyState | null = null;

  constructor(root: HTMLElement, private player: Player, private rules: Rules, private actions: ScreenActions) {
    root.innerHTML = `
      <div class="screen side" data-el="home" hidden>
        <h1>Tidebreak <br>Rally</h1>
        <div data-el="homeGarage">
          <div class="garage" data-el="garage">
            <label class="name">Your name<input data-el="name" maxlength="12" autocomplete="off" spellcheck="false" enterkeyhint="done"></label>
            <div class="picker"><button type="button" data-pick="buggy" data-by="-1" aria-label="Previous buggy">‹</button>
              <div><b data-el="buggy"></b><small data-el="buggyBlurb"></small></div>
              <button type="button" data-pick="buggy" data-by="1" aria-label="Next buggy">›</button></div>
            <div class="bars">${BARS.map(([key, label]) => `<span>${label}</span><i data-bar="${key}"><u></u></i>`).join('')}</div>
            <div class="picker"><button type="button" data-pick="driver" data-by="-1" aria-label="Previous driver">‹</button>
              <div><b data-el="driver"></b><small data-el="driverBlurb"></small></div>
              <button type="button" data-pick="driver" data-by="1" aria-label="Next driver">›</button></div>
          </div>
        </div>
        <div class="rules"><span>Computer drivers</span>${choices('level', 'Computer drivers', LEVELS)}</div>
        <button type="button" class="go" data-do="race">Race</button>
        <div class="row"><button type="button" data-do="host">Create room</button><button type="button" data-do="askJoin">Join room</button></div>
        <p class="error" data-el="error" role="alert"></p>
      </div>

      <div class="screen side" data-el="join" hidden>
        <h2>Join a room</h2>
        <form data-el="joinForm">
          <label class="name">Room code<input class="code" data-el="code" maxlength="4" autocomplete="off" autocapitalize="characters" spellcheck="false" enterkeyhint="go"></label>
          <button class="go">Join</button>
        </form>
        <button type="button" data-do="home">Back</button>
        <p class="error" data-el="joinError" role="alert"></p>
      </div>

      <div class="screen side" data-el="lobby" hidden>
        <h2>Room <span class="code" data-el="roomCode"></span></h2>
        <div class="row link" data-el="share"><button type="button" data-do="share" data-el="shareButton">Copy link</button></div>
        <ul class="players" data-el="players"></ul>
        <div class="rules" data-el="lobbyRules">${choices('mode', 'Mode', MODES)}<small data-el="modeBlurb"></small>
          <div data-el="lobbyLevel"><span>Computer drivers</span>${choices('level', 'Computer drivers', LEVELS)}</div></div>
        <div data-el="lobbyGarage"></div>
        <button type="button" class="go" data-do="start" data-el="startButton">Start race</button>
        <p class="hint" data-el="lobbyHint"></p>
        <button type="button" data-do="leave">Leave room</button>
      </div>

      <div class="screen side" data-el="busy" hidden><h2 data-el="busyText"></h2><button type="button" data-do="leave">Cancel</button></div>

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
      askJoin: () => this.show('join'), home: () => this.show('home'), share: () => void this.share(),
    };
    root.addEventListener('click', (e) => {
      const button = (e.target as Element).closest('button');
      if (!button) return;
      actions.click();
      if (button.dataset.do) run[button.dataset.do]();
      if (button.dataset.rule) {
        Object.assign(this.rules, button.dataset.rule === 'mode' ? { mode: button.dataset.value as Mode } : { level: button.dataset.value as Level });
        this.drawRules(this.rules);
        actions.rules({ ...this.rules });
      }
      if (button.dataset.pick) {
        const key = button.dataset.pick as 'buggy' | 'driver';
        const count = key === 'buggy' ? BUGGIES.length : DRIVERS.length;
        this.change({ [key]: (this.player[key] + Number(button.dataset.by) + count) % count });
      }
    });
    const name = this.el.name as HTMLInputElement;
    name.value = player.name === 'Racer' ? '' : player.name;
    name.placeholder = 'Racer';
    name.addEventListener('change', () => this.change({ name: name.value }));
    name.addEventListener('keydown', (e) => e.key === 'Enter' && name.blur());
    const code = this.el.code as HTMLInputElement;
    code.addEventListener('input', () => (code.value = cleanCode(code.value)));
    this.el.joinForm.addEventListener('submit', (e) => {
      e.preventDefault();
      if (code.value.length === 4) actions.join(code.value);
      else this.el.joinError.textContent = 'Codes have four letters.';
    });
    this.drawGarage();
    this.drawRules(rules);
  }

  private drawRules({ mode, level }: Rules) {
    document.querySelectorAll<HTMLElement>('[data-rule]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.value === (b.dataset.rule === 'mode' ? mode : level))));
    this.el.modeBlurb.textContent = MODES[mode].blurb;
    this.el.lobbyLevel.hidden = !MODES[mode].computers;
  }

  show(name: ScreenName, error = '') {
    this.current = name;
    for (const key of ['home', 'join', 'lobby', 'results', 'busy']) this.el[key].hidden = key !== name;
    this.el.error.textContent = this.el.joinError.textContent = error;
    if (name === 'home') this.drawRules(this.rules);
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
    const { players, hosting, code, rules } = state;
    this.drawRules(rules);
    this.el.lobbyRules.querySelectorAll('button').forEach((b) => (b.disabled = !hosting));
    this.el.roomCode.textContent = code;
    this.el.players.replaceChildren(
      ...[0, 1].map((i) => {
        const li = document.createElement('li');
        const p = players[i];
        const who = document.createElement('b');
        who.textContent = p ? p.name : 'Waiting for a friend…';
        li.classList.toggle('empty', !p);
        // Humans take the last places on the grid.
        li.style.setProperty('--paint', p ? PAINT[(MODES[rules.mode].computers ? PAINT.length - players.length : 0) + i] : 'transparent');
        const what = document.createElement('small');
        what.textContent = p ? `${BUGGIES[p.buggy].name}, ${DRIVERS[p.driver].name}` : 'Share the code or link';
        li.append(who, what);
        return li;
      }),
    );
    this.el.startButton.hidden = !hosting;
    const short = players.length < MODES[rules.mode].players;
    (this.el.startButton as HTMLButtonElement).disabled = short;
    this.el.lobbyHint.textContent = hosting ? (short ? 'A duel starts when your friend is here.' : players.length < 2 ? 'You can also start now against the computer.' : '') : 'The host starts the race.';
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
    this.el.buggyBlurb.textContent = buggy.blurb;
    this.el.driver.textContent = driver.name;
    this.el.driverBlurb.textContent = driver.blurb;
    for (const [key] of BARS) this.garage.querySelector<HTMLElement>(`[data-bar="${key}"] u`)!.style.width = `${buggy.bars[key] * 20}%`;
  }

  private async share() {
    if (!this.lobby) return;
    const url = shareLink(this.lobby.code);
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
      if ((e as Error).name !== 'AbortError') window.prompt('Copy this link:', url);
    }
  }
}
