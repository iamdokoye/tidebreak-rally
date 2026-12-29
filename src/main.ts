import { config, dimensions } from './config';
import { startLoop } from './core/loop';
import { Sound } from './audio/sound';
import { LocalDriver } from './input/driver';
import { blockBrowserGestures } from './input/touch';
import { noInput, type DriveInput } from './input/types';
import { entrant, GuestGame, HostGame, type Game } from './net/games';
import type { Player } from './net/protocol';
import { cleanCode, GuestRoom, HostRoom, type Room, type RoomEvents } from './net/room';
import { ITEM_NAMES, warningFor } from './race/items';
import { fillGrid, Race, type RaceEvent } from './race/race';
import { MODES, type Rules } from './race/rules';
import { openness } from './render/ground';
import { palette } from './render/palette';
import { QualityControl, type Quality } from './render/quality';
import { RaceView } from './render/raceView';
import { Scenery } from './render/scenery';
import { Stage } from './render/stage';
import { nextFrame, timeFrames, warmUp } from './render/warmUp';
import { CoralRun } from './track/coralRun';
import { changes, DebugPanel, restoreTuning } from './ui/debugPanel';
import { Hud } from './ui/hud';
import { loadPlayer, loadRules, savePlayer, saveRules } from './ui/profile';
import { Screens } from './ui/screens';
import { SettingsStore } from './ui/settings';
import { SettingsMenu } from './ui/settingsMenu';

const find = <T extends HTMLElement>(selector: string) => document.querySelector<T>(selector)!;

restoreTuning();
const settings = new SettingsStore();
const player = loadPlayer();
/** What this player last chose. A guest's room uses the host's instead. */
const rules = loadRules();
const track = new CoralRun();

// ---- Picture and sound -------------------------------------------------------

let view: RaceView | null = null;
const quality = new QualityControl(applyQuality, (scale) => stage.setScale(scale));
const stage = openStage();
const scenery = new Scenery(track);
stage.scene.add(scenery.group);
function openStage() {
  try {
    return new Stage(find<HTMLCanvasElement>('#view'), quality.level);
  } catch (e) {
    find('#loading span').textContent = 'This browser cannot show 3D graphics. Try an up-to-date Chrome, Safari, Edge or Firefox.';
    throw e;
  }
}
function applyQuality(q: Quality) {
  stage.setQuality(q);
  scenery.setQuality(q);
  view?.setQuality(q);
}
quality.choose(settings.values.quality);
const sound = new Sound(settings);
const hud = new Hud(find('#hud'), track);

// ---- State -------------------------------------------------------------------

/** The race on screen, or null in the menus. */
let game: Game | null = null;
let room: Room | null = null;
/** Behind the menus: the grid, parked. */
let parade: Race | null = null;
let time = 0;
let timeScale = 1;
let indoors = 0;
let finishedFor = 0;
let sinceResults = 0;
let attempt = 0;
const note = { text: '' };

/** Behind the loading screen nothing moves and nothing else is drawn. */
let loading = true;
function progress(share: number, text?: string) {
  find('#loading u').style.transform = `scaleX(${Math.max(0.03, share)})`;
  if (text) find('#loading span').textContent = text;
}
function cover(on: boolean) {
  loading = on;
  find('#loading').hidden = !on;
}

function show(race: Race, me: number, showroom: boolean) {
  const old = view;
  view = new RaceView(stage, scenery, race, me);
  view.showroom = showroom;
  view.setQuality(quality.level);
  view.rays.lines.visible = rays;
  old?.dispose(); // after the new one exists, so shared shaders are kept
  resize();
}
let rays = false;

function resize() {
  const { innerWidth: w, innerHeight: h } = window;
  stage.resize(w, h);
  if (!view) return;
  const { camera } = view.chase;
  if (view.showroom) {
    // Slide the buggy out from behind the menu panel.
    const tall = h > w;
    camera.setViewOffset(w, h, tall ? 0 : -w * 0.17, tall ? h * 0.24 : 0, w, h);
  } else camera.clearViewOffset();
  view.chase.resize(w, h);
}
window.addEventListener('resize', resize);

/** Park everyone on the grid behind the menu. */
function park(players: Player[] = [player], by: Rules = { ...rules, mode: 'coop' }) {
  parade = new Race(track, fillGrid(players.map(entrant), 7, by), 7, by);
  const mine = parade.racers.findIndex((r) => r.player === player.id);
  show(parade, mine < 0 ? parade.racers.length - players.length : mine, true);
  for (let i = 0; i < 40; i++) stepParade();
}
function stepParade() {
  parade!.clock = -dimensions.countdown;
  for (const r of parade!.racers) r.vehicle.step(noInput(), dimensions.timestep);
}

function toMenu(error = '') {
  attempt++;
  stopLoading();
  game = null;
  room = null;
  hud.show(false);
  settingsMenu.setRacing(false);
  trouble(null);
  sound.hush();
  sound.playMusic('menu');
  if (location.hash) history.replaceState(null, '', location.pathname + location.search);
  park();
  screens.show('home', error);
}

function stopLoading() {
  loads++;
  if (opened) cover(false);
}
/** The first load is over. */
let opened = false;

function toLobby(players: Player[]) {
  stopLoading();
  game = null;
  hud.show(false);
  settingsMenu.setRacing(false);
  sound.hush();
  sound.playMusic('menu');
  drawLobby(players);
  screens.show('lobby');
}
function drawLobby(players: Player[]) {
  screens.setLobby({ code: room!.code, hosting: room!.hosting, players, rules: { ...room!.rules } });
  park(players, room!.rules);
}

async function begin(next: Game) {
  const mine = ++loads;
  driver.touch.release();
  void goFullScreen(); // must happen inside the tap
  progress(0.03, 'Getting the beach ready');
  cover(true);
  sound.hush();
  screens.show(null);
  hud.show(false);
  await nextFrame();
  if (mine !== loads) return;
  quality.beforeRace();
  game = next;
  parade = null;
  finishedFor = sinceResults = 0;
  note.text = '';
  show(next.race, next.me, false);
  sound.forget(next.race.racers[next.me].vehicle);
  (document.activeElement as HTMLElement | null)?.blur();
  await warmUp(stage, scenery, view!, track, 10, (share) => mine === loads && progress(share));
  if (mine !== loads) return;

  // Online, both players start together: whoever is quicker waits here.
  if (next instanceof GuestGame) next.loaded();
  const waited = performance.now();
  const waitingFor = () => (next instanceof HostGame ? next.waitingFor : next instanceof GuestGame && !next.started ? 'the host' : null);
  while (waitingFor() && performance.now() - waited < 25000) {
    progress(1, `Waiting for ${waitingFor()}`);
    await nextFrame();
    if (mine !== loads) return;
  }
  sound.playMusic('race');
  hud.show(true);
  settingsMenu.setRacing(true);
  view!.chase.snap();
  cover(false);
}
let loads = 0;

function trouble(text: string | null) {
  const el = find('#trouble');
  el.hidden = !text;
  el.textContent = text ?? '';
}

// ---- Rooms -------------------------------------------------------------------

const roomEvents = (mine: number): RoomEvents => {
  const live = <A extends unknown[]>(run: (...args: A) => void) => (...args: A) => {
    if (mine === attempt) run(...args);
  };
  return {
    onLobby: live((players) => {
      if (!room) return void (waitingLobby = players);
      if (!game && screens.current === 'lobby') drawLobby(players);
      else if (!game && screens.current === 'busy') toLobby(players);
      lastPlayers = players;
    }),
    onStart: live(() => (room ? void begin(room.game!) : (startWaiting = true))),
    onEnd: live((reason) => (reason ? toMenu(reason) : toLobby(lastPlayers))),
    onNotice: live((text) => {
      note.text = text;
      if (game) hud.say(text, 3);
    }),
    onTrouble: live(trouble),
  };
};
/** Messages can land in the moment between connecting and `join` returning. */
let waitingLobby: Player[] | null = null;
let startWaiting = false;
let lastPlayers: Player[] = [player];

async function openRoom(text: string, open: (events: RoomEvents) => Promise<Room>) {
  const mine = ++attempt;
  waitingLobby = null;
  startWaiting = false;
  screens.busy(text);
  try {
    const opened = await open(roomEvents(mine));
    if (mine !== attempt) return opened.leave(); // cancelled meanwhile
    room = opened;
    history.replaceState(null, '', `#${opened.code}`);
    remembered(opened.hosting ? '' : opened.code);
    if (startWaiting) return void begin(opened.game!);
    lastPlayers = waitingLobby ?? [player];
    if (opened.hosting || waitingLobby) toLobby(lastPlayers);
  } catch (e) {
    if (mine === attempt) toMenu(e instanceof Error ? e.message : 'The connection failed. Try again.');
  }
}

const joinRoom = (code: string) => openRoom(`Joining ${code}…`, (events) => GuestRoom.join(code, track, player, events));

function leave() {
  remembered('');
  if (!room) return toMenu();
  if (game && room instanceof HostRoom) {
    room.toLobby();
    return toLobby(room.players);
  }
  const leaving = room;
  toMenu();
  leaving.leave();
}

function rematch() {
  if (room instanceof HostRoom) room.start();
  else if (room) {
    room.askAgain();
    asked = true;
    sinceResults = 9;
  } else solo();
}
let asked = false;

/** On your own there is only one way to race: against everyone. */
const solo = () => void begin(new HostGame(track, [{ ...player }], changes(), { ...rules, mode: 'coop' }));

/** Host only: go again in the other mode. */
function swapMode() {
  if (!(room instanceof HostRoom)) return;
  Object.assign(rules, room.rules, { mode: otherMode(room.rules) });
  saveRules(rules);
  room.setRules({ ...rules });
  room.start();
}
const otherMode = (now: Rules) => (now.mode === 'coop' ? 'duel' : 'coop');

const screens = new Screens(find('#screens'), player, rules, {
  race: solo,
  rules: (next) => {
    saveRules(next);
    if (room instanceof HostRoom) room.setRules(next);
  },
  swap: swapMode,
  host: () => void openRoom('Creating a room…', (events) => HostRoom.open(track, player, { ...rules }, events)),
  join: (code) => void joinRoom(code),
  change: (p) => {
    savePlayer(p);
    if (room) room.update({ ...p });
    else park();
  },
  start: () => room instanceof HostRoom && room.start(),
  rematch,
  leave,
  click: () => sound.click(),
});

// ---- Input -------------------------------------------------------------------

const racing = () => !!game && screens.current !== 'results';
const driver = new LocalDriver(
  find('#touch'),
  settings,
  {
    menu: () => settingsMenu.toggle(),
    reset: () => racing() && !settingsMenu.isOpen && game!.respawn(),
    tuning: () => togglePanel(),
    help: () => hud.toggleKeys(),
    mute: () => hud.say(sound.toggleMute() ? 'Sound off' : 'Sound on'),
  },
  () => racing() && !settingsMenu.isOpen,
  () => (document.body.dataset.device = driver.device),
);
const settingsMenu: SettingsMenu = new SettingsMenu(find('#menu'), settings, driver.tilt, {
  reset: () => game?.respawn(),
  tuning: () => togglePanel(),
  quit: leave,
  onToggle: () => driver.touch.release(),
});
document.body.dataset.device = driver.device;
blockBrowserGestures();

const panel = new DebugPanel(() => game?.race.racers[game.me].vehicle ?? null, {
  setRays: (visible) => {
    rays = visible;
    if (view) view.rays.lines.visible = visible;
  },
  setSlowMotion: (scale) => (timeScale = scale),
});
function togglePanel() {
  if (room && !room.hosting) hud.say('Only the host can change the tuning');
  else panel.toggle();
}

/** Browsers only allow these from a tap, so they are tried on every start and quietly skipped otherwise. */
async function goFullScreen() {
  if (driver.device !== 'touch') return;
  try {
    if (settings.values.tilt) {
      const problem = await settingsMenu.setTilt(true);
      if (problem) hud.say(problem, 4);
    }
    if (!document.fullscreenElement) await document.documentElement.requestFullscreen?.({ navigationUI: 'hide' });
    await (screen.orientation as ScreenOrientation & { lock?: (o: string) => Promise<void> }).lock?.('landscape');
  } catch {
    // iPhones offer neither; the game still fills the page.
  }
}

let shownQuality = settings.values.quality;
settings.onChange(() => {
  document.body.classList.toggle('calm', settings.values.reduceFlashes);
  if (settings.values.quality === shownQuality) return;
  quality.choose((shownQuality = settings.values.quality));
  if (quality.automatic) void measure();
});
document.body.classList.toggle('calm', settings.values.reduceFlashes);

// ---- Running -----------------------------------------------------------------

const portrait = matchMedia('(orientation: portrait)');
const busy = () => settingsMenu.isOpen || (driver.device === 'touch' && portrait.matches);
/** Only a race without anyone else in it can wait. */
const paused = () => !!game && !room && busy();

function readInput(): DriveInput | null {
  const input = driver.read();
  if (document.hidden) return null;
  return busy() ? noInput() : input;
}

function step(dt: number) {
  if (loading) return;
  if (parade) stepParade();
  if (!game) return;
  const input = readInput();
  const mine = game.race.racers[game.me];
  if (input && racing() && game.race.phase === 'racing') {
    if (input.item && mine.item === 'none') hud.say('No item. Drive through a capsule');
    if (input.boost && mine.vehicle.boost.stored < 1 && !mine.vehicle.boost.active) hud.say('Drift or jump to fill the meter');
  }
  game.step(dt, input);
  if (document.hidden) game.takeEvents(); // nobody to show them to
  view?.step(time);
}

const HIT_TINT: Record<string, string> = { emp: palette.cyan, decoy: palette.cyan, mine: palette.coral, drone: palette.coral };

function announce(e: RaceEvent) {
  const { race, me } = game!;
  if (e.type === 'count') hud.shout(String(e.n), 0.95);
  if (e.type === 'go') hud.shout('Go!', 0.9);
  if (e.racer !== me) {
    if (e.by === me && e.type === 'hit') hud.say(`You hit ${race.racers[e.racer].name}`);
    return;
  }
  if (e.type === 'lap') {
    if (e.n === dimensions.laps) {
      hud.shout('Final lap', 1.4);
      sound.finalLap();
    } else hud.shout(`Lap ${e.n}`, 1.1);
  }
  if (e.type === 'finish') hud.shout('Finish!', 2.4);
  if (e.type === 'block') hud.say('Shield blocked it');
  if (e.type === 'hit') {
    const by = e.by !== undefined && e.by !== me && e.by >= 0 ? race.racers[e.by].name : null;
    hud.hit(HIT_TINT[e.item ?? 'mine']);
    hud.say(`${ITEM_NAMES[e.item ?? 'mine']}${by ? ` from ${by}` : ''}`);
  }
}

function updateResults(dt: number) {
  const { race, me } = game!;
  if (!race.racers[me].finished && race.phase !== 'done') return;
  finishedFor += dt;
  if (finishedFor < 2.8) return;
  if (screens.current !== 'results') {
    asked = false;
    sinceResults = 9;
    hud.show(false);
    settingsMenu.setRacing(false);
    screens.show('results');
  }
  sinceResults += dt;
  if (sinceResults < 0.4) return;
  sinceResults = 0;
  const waiting = room instanceof HostRoom && room.guestHere && race.phase !== 'done';
  const guest = room instanceof GuestRoom;
  const swap = room instanceof HostRoom && room.guestHere ? `${MODES[otherMode(room.rules)].name} next` : '';
  const other = race.racers.find((r) => r.player && r.id !== me && !r.finished);
  screens.setResults(race, me, {
    title: race.racers[me].finished ? undefined : 'Race over',
    swap,
    rematch: guest ? (asked ? 'Asked' : 'Ask for a rematch') : 'Rematch',
    canRematch: !waiting && !asked && !(room instanceof HostRoom && !room.canStart),
    leave: guest ? 'Leave room' : room ? 'Lobby' : 'Menu',
    hint: other && race.phase !== 'done' ? `${other.name} is still racing.` : note.text || (guest ? 'The host starts the next race.' : ''),
  });
}

function render(alpha: number, frameDt: number, realDt: number) {
  const dt = paused() ? 0 : frameDt * timeScale;
  time += dt;
  driver.poll();
  if (!view || loading) return;
  if (game) {
    const { race, me } = game;
    const friends = (a: number, b: number) => race.friends(a, b);
    for (const e of game.takeEvents()) {
      if (e.type === 'count' && screens.current === 'results') continue;
      view.handle(e);
      sound.handle(e, me, view.chase.camera);
      announce(e);
    }
    view.chase.behind = driver.lookingBack;
    const warning = race.racers[me].finished ? null : warningFor(race.racers[me], race.items.things, friends);
    const m = track.main;
    indoors += (1 - openness(m, Math.round(race.racers[me].vehicle.s / m.step)) - indoors) * Math.min(1, dt * 4);
    if (paused()) sound.hush();
    else sound.update(race, me, view.chase.camera, warning, indoors, dt);
    hud.update(race, me, warning, dt);
    updateResults(dt);
    if (game instanceof GuestGame && find('#trouble').hidden && game.silence > 1.2) hud.say('Waiting for the host…', 0.4);
  }
  view?.update(paused() ? 1 : alpha, dt, time, settings.values.reduceFlashes);
  panel.update(realDt);
  if (game && !paused()) quality.update(realDt);
  stage.render(view.chase.camera, time);
}

startLoop(step, render, () => (paused() ? 0 : timeScale), () => !!room && !!game);

// A shared link opens ready to join. A guest who reloads goes straight back in.
const RETURN = 'tidebreak.room';
function followLink(first: boolean) {
  const code = cleanCode(location.hash);
  if (first) toMenu();
  if (code.length !== 4 || code === room?.code || game) return;
  if (first && remembered() === code) return void joinRoom(code);
  screens.fillCode(code);
  screens.show('join');
}
function remembered(code?: string) {
  try {
    if (code !== undefined) sessionStorage.setItem(RETURN, code);
    return sessionStorage.getItem(RETURN);
  } catch {
    return null;
  }
}
window.addEventListener('hashchange', () => followLink(false));

/** Time this device and settle on a quality level. */
async function measure() {
  if (!quality.automatic || !view) return;
  await quality.pick(matchMedia('(pointer: coarse)').matches ? 20 : 11, () => timeFrames(stage, scenery, view!, track));
}
async function open() {
  park();
  await warmUp(stage, scenery, view!, track, 14, (share) => progress(share * 0.7));
  await measure();
  progress(0.8);
  // The chosen level may use different shaders.
  await warmUp(stage, scenery, view!, track, 4, (share) => progress(0.8 + share * 0.2));
  opened = true;
  followLink(true);
}
void open();

if (import.meta.env.DEV || new URLSearchParams(location.search).has('debug')) {
  // For the browser console. `advance` plays the game forward without waiting for real time.
  const advance = (seconds: number) => {
    for (let t = 0; t < seconds; t += dimensions.timestep) {
      if (!paused()) step(dimensions.timestep);
      render(1, dimensions.timestep, dimensions.timestep);
    }
  };
  Object.assign(window, { rally: { track, stage, scenery, driver, settings, quality, sound, config, advance, get game() { return game; }, get room() { return room; }, get view() { return view; } } });
}
