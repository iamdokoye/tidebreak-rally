import { chapterOpen, nextStage, stageOpen } from './championship/progress';
import { StageRun } from './championship/run';
import { BOSS, CHAPTERS, setup } from './championship/stages';
import { config, dimensions } from './config';
import { startLoop } from './core/loop';
import { Sound } from './audio/sound';
import { LocalDriver } from './input/driver';
import { blockBrowserGestures } from './input/touch';
import { noInput, type DriveInput } from './input/types';
import { entrant, GuestGame, HostGame, type Game } from './net/games';
import type { Player } from './net/protocol';
import { cleanCode, GuestRoom, HostRoom, type Lobby, type Room, type RoomEvents, type Ticket } from './net/room';
import type { CloudSync } from './net/cloud';
import { followSite, invitedTo, openCloud, playable } from './net/site';
import { ITEM_NAMES, warningFor, type Warning } from './race/items';
import { GhostRecorder, loadGhost, saveGhost, type GhostRun } from './race/ghost';
import { fillGrid, formatTime, keepCars, Race, seatOf, type RaceEvent } from './race/race';
import { overhead } from './race/knockout';
import { addTime, type Time } from './race/times';
import { PAINT, paintOf } from './race/roster';
import { alone, modeAfter, MODES, type Rules } from './race/rules';
import { openness } from './render/ground';
import { palette } from './render/palette';
import { QualityControl, type Quality } from './render/quality';
import { RaceView } from './render/raceView';
import { Scenery } from './render/scenery';
import { Stage } from './render/stage';
import { nextFrame, timeFrames, warmUp } from './render/warmUp';
import { altLight, themes, type Theme } from './render/themes';
import { MAPS, trackFor, type MapId } from './track/maps';
import { changes, DebugPanel, restoreTuning, tunable } from './ui/debugPanel';
import { Hud, ordinal } from './ui/hud';
import { gather, putBack } from './ui/save';
import { loadPlayer, loadProgress, loadRules, loadTunes, savePlayer, saveProgress, saveRules, saveTunes } from './ui/profile';
import { LoadingScreen } from './ui/loading';
import { Screens, seatRows } from './ui/screens';
import { SettingsStore } from './ui/settings';
import { SettingsMenu } from './ui/settingsMenu';

const find = <T extends HTMLElement>(selector: string) => document.querySelector<T>(selector)!;

restoreTuning();
const settings = new SettingsStore();
const player = loadPlayer();
/** This player's tuning of each car. */
const tunes = loadTunes();
/** What this player last chose. A guest's room uses the host's instead. */
const rules = loadRules();
/** Stars won in the championship. */
const stars = loadProgress();
/** While developing, `?unlock` opens everything and saves nothing. */
const practice = import.meta.env.DEV && new URLSearchParams(location.search).has('unlock');
if (practice) for (const list of Object.values(stars)) list.fill(1);
/** The map on screen. */
let map = rules.map;
/** The player's own car drives across the loading screen. */
const myPaint = () => PAINT[seatOf(0, 1, { ...rules, mode: 'coop' })];
const loader = new LoadingScreen(find('#loading'));
loader.start(map, myPaint());
// Shown before the work that follows, which holds the page still.
await nextFrame();
await nextFrame();
let track = trackFor(map);

// ---- Picture and sound -------------------------------------------------------

let view: RaceView | null = null;
const quality = new QualityControl(applyQuality, (scale) => stage.setScale(scale));
const stage = openStage();
let scenery = new Scenery(track, themes[map]);
stage.scene.add(scenery.group);
stage.mirror.hidden = scenery.unmirrored;
function openStage() {
  try {
    return new Stage(find<HTMLCanvasElement>('#view'), quality.level, themes[map]);
  } catch (e) {
    loader.fail('This browser cannot show 3D graphics. Try an up-to-date Chrome, Safari, Edge or Firefox.');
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
const hud = new Hud(find('#hud'));
hud.setTrack(track);

// ---- State -------------------------------------------------------------------

/** The race on screen, or null in the menus. */
let game: Game | null = null;
let room: Room | null = null;
/** The championship stage being raced, and how it is going. */
let attemptAt: { chapter: number; index: number; run: StageRun; stars: number | null; unsaved?: boolean } | null = null;
/** Time trial ghost recording and previous record for this track. */
let trialState: { recorder: GhostRecorder; best: GhostRun | null; saved: boolean; beat: number | null } | null = null;
/** The leaderboard after this race, and where it put the player. Only for full races on your own. */
let timed: { times: Time[]; rank: number } | null = null;
/** Behind the menus: the grid, parked. */
let parade: Race | null = null;
let time = 0;
let timeScale = 1;
/** Seconds left of the slow motion after a big hit. */
let impact = 0;
/** Online everyone shares one clock, so only a race on your own slows down. */
const pace = () => timeScale * (impact > 0 && !room ? config.hits.slowSpeed : 1);
let indoors = 0;
let finishedFor = 0;
let sinceResults = 0;
let attempt = 0;
const emptyLobby = (): Lobby => ({ players: [{ ...player, load: 1 }], connecting: 0, racing: false });
/** Who is in the room. */
let lobby = emptyLobby();
const note = { text: '' };

/** Behind the loading screen nothing moves and nothing else is drawn. */
let loading = true;
function progress(share: number, text?: string) {
  if (share < 1) room?.setLoad(share);
  loader.progress(share, text);
}
function cover(on: boolean) {
  loading = on;
  loader.show(on);
  if (!on) room?.setLoad(1);
  drawCrew();
}

/** Online, the loading screen shows how far everyone is. */
function drawCrew() {
  const { crew } = loader;
  crew.hidden = !loading || !room;
  if (!crew.hidden) crew.replaceChildren(...seatRows(lobby, room!.rules));
}

/** Swap the scene for another map's. Takes a second or so: only behind the loading screen. */
function useMap(next: MapId) {
  if (next === map) return;
  map = next;
  view?.dispose();
  view = null;
  scenery.dispose();
  track = trackFor(map);
  scenery = new Scenery(track, themes[map]);
  scenery.setQuality(quality.level);
  stage.scene.add(scenery.group);
  stage.mirror.hidden = scenery.unmirrored;
  light(themes[map]);
  hud.setTrack(track);
}
/** The hour of the day on screen. */
let lit = themes[map];
function light(theme: Theme) {
  if (theme === lit) return;
  lit = theme;
  stage.setTheme(theme);
  scenery.relight(theme);
}
const altLights = { coral: altLight('coral'), city: altLight('city'), ember: altLight('ember'), frost: altLight('frost') };

function show(race: Race, me: number, showroom: boolean, ghost: GhostRun | null = null) {
  const old = view;
  view = new RaceView(stage, scenery, race, me, ghost);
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
    // Between the two menu panels, or above them on an upright phone.
    camera.setViewOffset(w, h, 0, h * (h > w ? 0.33 : 0.03), w, h);
  } else camera.clearViewOffset();
  view.chase.resize(w, h);
}
window.addEventListener('resize', resize);

/** Park everyone on the grid behind the menu. */
function park(players: Player[] = [player], by: Rules = { ...rules, mode: 'coop' }) {
  let grid = fillGrid(players.map(entrant), 7, by);
  const seat = grid.findIndex((r) => r.player === player.id);
  const mine = seat < 0 ? grid.length - 1 : seat;
  if (parade && by.map === map) grid = keepCars(parade.racers, grid);
  // Same grid, same view: only the cars that changed are swapped, and everyone else stays put.
  if (parade && view?.showroom && by.map === map && parade.racers.length === grid.length && parade.rules.mode === by.mode && view.me === mine) {
    grid.forEach(({ buggy, driver, player: who, name }, i) => {
      Object.assign(parade!.racers[i], { player: who, name });
      view!.recast(i, buggy, driver);
    });
    return;
  }
  const winding = view?.showroom ? view.winding : 0;
  useMap(by.map);
  light(themes[map]);
  parade = new Race(track, grid, 7, by);
  show(parade, mine, true);
  view!.winding = winding;
  for (let i = 0; i < 40; i++) stepParade();
}
/** Maps whose race shaders and camera views have already been warmed up at the current quality level. */
const warmed = new Set<string>();
const warmKey = (id: MapId) => `${id}:${quality.level.name}`;

/** Park on another track behind the menu without triggering a loading screen. */
async function visit(players: Player[], by: Rules) {
  if (!opened) return;
  if (by.map === map) {
    park(players, by);
    if (!loading) room?.setLoad(1);
    return;
  }
  const mine = ++loads;
  await nextFrame();
  if (mine !== loads || game) return;
  park(players, by);
  if (!loading) room?.setLoad(1);
}
function stepParade() {
  parade!.clock = -dimensions.countdown;
  for (const r of parade!.racers) r.vehicle.step(noInput(), dimensions.timestep);
}

/** Why joining failed, if it did so before the first load was over. */
let failed = '';
function toMenu(error = '') {
  if (!opened) {
    attempt++;
    room = null;
    failed = error;
    return drawCrew();
  }
  const wasSolo = !!game && !room;
  const stageLeft = attemptAt;
  attempt++;
  stopLoading();
  game = null;
  room = null;
  attemptAt = null;
  trialState = null;
  hud.show(false);
  settingsMenu.setRacing(false);
  trouble(null);
  sound.hush();
  sound.playMusic('menu');
  if (location.hash) history.replaceState(null, '', location.pathname + location.search);
  lobby = emptyLobby();
  if (stageLeft && !error) {
    const { chapter, index, stars: won } = stageLeft;
    return screens.showChampionship(chapter, won ? undefined : index);
  }
  void visit([player], { ...rules, mode: 'coop' });
  screens.show(error ? 'join' : wasSolo ? 'home' : 'title', error);
}

function stopLoading() {
  loads++;
  if (opened) cover(false);
}
/** The first load is over. */
let opened = false;

function toLobby() {
  if (!opened) return drawCrew(); // the first load ends in the lobby
  stopLoading();
  game = null;
  hud.show(false);
  settingsMenu.setRacing(false);
  sound.hush();
  sound.playMusic('menu');
  parked = '';
  drawLobby();
  screens.show('lobby');
}
/** What the buggies behind the lobby were last drawn for. */
let parked = '';
function drawLobby() {
  screens.setLobby({ code: room!.code, hosting: room!.hosting, lobby, rules: { ...room!.rules } });
  // Loading news comes often; the scene only changes with the people or the track.
  const players = lobby.players.map(({ load: _, ...p }) => p);
  const now = JSON.stringify([players, room!.rules]);
  if (now === parked) return;
  parked = now;
  void visit(players, room!.rules);
}

async function begin(next: Game, at: typeof attemptAt = null) {
  const mine = ++loads;
  driver.touch.release();
  void goFullScreen(); // must happen inside the tap
  const nextMap = next.race.rules.map;
  const needWork = nextMap !== map || !warmed.has(warmKey(nextMap));
  let covered = false;
  const showLoader = () => {
    if (covered) return;
    covered = true;
    loader.start(nextMap, paintOf(next.race.racers[next.me]));
    cover(true);
  };
  sound.hush();
  screens.show(null);
  hud.show(false);
  if (needWork) {
    showLoader();
    await nextFrame();
    if (mine !== loads) return;
  }
  useMap(nextMap);
  quality.beforeRace();
  game = next;
  attemptAt = at;
  timed = null;
  const isTrial = !at && next.race.rules.mode === 'trial';
  trialState = isTrial ? { recorder: new GhostRecorder(), best: loadGhost(nextMap), saved: false, beat: null } : null;
  light(at?.run.stage.alt ? altLights[map] : themes[map]);
  parade = null;
  finishedFor = sinceResults = bossNews.left = 0;
  note.text = '';
  show(next.race, next.me, false, trialState?.best ?? null);
  view!.mark = at ? (at.index === BOSS ? 0 : at.run.mark) : -1;
  hud.setGoal(at?.run ?? null, trialState?.best ?? null);
  sound.forget(next.race.racers[next.me].vehicle);
  (document.activeElement as HTMLElement | null)?.blur();
  if (needWork) {
    await warmUp(stage, scenery, view!, track, 10, (share) => mine === loads && progress(share));
    if (mine !== loads) return;
    warmed.add(warmKey(nextMap));
  } else if (next.race.twist.trick === 'dark') {
    await stage.compile(view!.chase.camera);
    if (mine !== loads) return;
  }

  // Online, everyone starts together: whoever is quicker waits here.
  room?.setLoad(1);
  if (next instanceof GuestGame) next.loaded();
  const waited = performance.now();
  const waitingFor = () => (next instanceof HostGame ? next.waitingFor : next instanceof GuestGame && !next.started ? 'the host' : null);
  while (waitingFor() && performance.now() - waited < 25000) {
    showLoader();
    progress(1, `Waiting for ${waitingFor()}`);
    await nextFrame();
    if (mine !== loads) return;
  }
  loosen();
  sound.playMusic('race');
  hud.show(true);
  if (at) hud.say(at.run.text, 5);
  else if (next.race.stomps) hud.say('Hop onto a car to knock it out', 5);
  else if (trialState) hud.say(trialState.best ? `Beat your ghost (${formatTime(trialState.best.time)})` : 'Set your first ghost time!', 4);
  settingsMenu.setRacing(true, !room);
  view!.chase.snap();
  if (covered || loading) cover(false);
}
let loads = 0;
/** Rigid bodies for whatever gets broken. A big download, so only for devices with the power to use it, and never waited for. */
const loosen = () => quality.level.particles >= 0.6 && void scenery.loose.load();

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
    onLobby: live((news) => {
      lobby = news;
      heardLobby = true;
      if (!room) return;
      drawCrew();
      if (!game && screens.current === 'lobby') drawLobby();
      else if (!game && screens.current === 'busy') toLobby();
    }),
    onStart: live(() => (room && opened ? void begin(room.game!) : (startWaiting = true))),
    onEnd: live((reason) => (reason ? toMenu(reason) : toLobby())),
    onNotice: live((text) => {
      note.text = text;
      if (game) hud.say(text, 3);
    }),
    onTrouble: live(trouble),
  };
};
/** Messages can land in the moment between connecting and `join` returning. */
let heardLobby = false;
let startWaiting = false;

async function openRoom(text: string, open: (events: RoomEvents) => Promise<Room>) {
  const mine = ++attempt;
  heardLobby = startWaiting = false;
  screens.busy(text);
  try {
    const made = await open(roomEvents(mine));
    if (mine !== attempt) return made.leave(); // cancelled meanwhile
    room = made;
    history.replaceState(null, '', `#${made.code}`);
    remembered(made instanceof HostRoom ? made.ticket : null);
    if (made instanceof HostRoom) lobby = made.lobby;
    if (startWaiting && opened) return void begin(made.game!);
    if (made.hosting || heardLobby) toLobby();
  } catch (e) {
    if (mine === attempt) toMenu(e instanceof Error ? e.message : 'The connection failed. Try again.');
  }
}

const roomRules = () => ({ ...rules, mode: rules.mode === 'trial' ? 'coop' : rules.mode });
const joinRoom = (code: string) => {
  const ticket = remembered();
  if (ticket?.code === code) return openRoom(`Reopening ${code}…`, (events) => HostRoom.reopen(ticket, player, roomRules(), events));
  return openRoom(`Joining ${code}…`, (events) => GuestRoom.join(code, player, events, (text) => opened && screens.current === 'busy' && screens.busy(text)));
};
// Closing or reloading the page frees the seat at once.
window.addEventListener('pagehide', (e) => e.persisted || room?.leave());

function leave() {
  if (!room) return toMenu();
  if (game && room instanceof HostRoom) {
    room.toLobby();
    return toLobby();
  }
  const leaving = room;
  remembered(null);
  toMenu();
  leaving.leave();
}

function rematch() {
  if (room instanceof HostRoom) room.start();
  else if (room) {
    room.askAgain();
    asked = true;
    sinceResults = 9;
  } else if (!attemptAt) solo();
  else if (attemptAt.stars && attemptAt.index < BOSS) enter(attemptAt.chapter, attemptAt.index + 1);
  else if (attemptAt.stars && chapterOpen(stars, attemptAt.chapter + 1)) enter(attemptAt.chapter + 1, nextStage(stars, attemptAt.chapter + 1));
  else restart();
}
/** The same race again. */
function restart() {
  if (attemptAt) enter(attemptAt.chapter, attemptAt.index);
  else if (!room) solo();
}

/** Race one stage of the championship. */
function enter(chapter: number, index: number) {
  if (!stageOpen(stars, chapter, index)) return;
  const { rules: by, twist } = setup(CHAPTERS[chapter], index);
  const next = new HostGame(trackFor(by.map), [{ ...player }], changes(), by, twist);
  void begin(next, { chapter, index, run: new StageRun(CHAPTERS[chapter].stages[index], next.race, next.me), stars: null });
}

/** The stage is over: keep the stars, once. */
function settle(at: NonNullable<typeof attemptAt>) {
  if (at.stars !== null) return at.stars;
  at.stars = at.run.stars;
  const list = stars[CHAPTERS[at.chapter].map];
  if (at.stars > list[at.index]) {
    list[at.index] = at.stars;
    if (!practice) at.unsaved = !saveProgress(stars);
    cloud?.keep();
  }
  return at.stars;
}
let asked = false;

/** On your own: a race against the computers, or a time trial. */
const solo = () => void begin(new HostGame(trackFor(rules.map), [{ ...player, tune: tunes[player.buggy] }], changes(), alone(rules)));

/** Host only: go again in the next mode along. */
function swapMode() {
  if (attemptAt) return restart();
  if (!(room instanceof HostRoom)) return;
  Object.assign(rules, room.rules, { mode: modeAfter(room.rules.mode) });
  saveRules(rules);
  room.setRules({ ...rules });
  room.start();
}

const screens = new Screens(find('#screens'), player, rules, stars, tunes, {
  race: solo,
  stage: enter,
  chapter: (chapter) => void visit([player], { ...rules, mode: 'coop', map: CHAPTERS[chapter].map }),
  rules: (next) => {
    saveRules(next);
    if (room instanceof HostRoom) room.setRules(next);
    else if (!room && next.map !== map) void visit([player], { ...next, mode: 'coop' });
  },
  swap: swapMode,
  host: () => void openRoom('Creating a room…', (events) => HostRoom.open(player, roomRules(), events)),
  join: (code) => void joinRoom(code),
  tune: () => {
    saveTunes(tunes);
    cloud?.keep();
  },
  change: (p) => {
    savePlayer(p);
    if (room) room.update({ ...p });
    else void visit([player], { ...rules, mode: 'coop', map });
  },
  start: () => room instanceof HostRoom && room.start(),
  rematch,
  leave,
  settings: () => settingsMenu.toggle(true),
  click: () => sound.click(),
});

/** On OpenGame, stars, tuning and best times follow the player to other devices. */
let cloud: CloudSync | null = null;
async function syncSaves() {
  if (practice) return;
  cloud = await openCloud({
    read: () => gather(stars, tunes),
    write: (save, all) => {
      putBack(save, stars, tunes, all);
      screens.refresh();
    },
  });
  await cloud?.load();
}
const synced = syncSaves().catch(() => {});

// ---- Input -------------------------------------------------------------------

const racing = () => !!game && screens.current !== 'results';
const driver = new LocalDriver(
  find('#touch'),
  settings,
  {
    menu: () => settingsMenu.toggle(),
    reset: () => racing() && !settingsMenu.isOpen && game!.respawn(),
    tuning: () => tunable && togglePanel(),
    help: () => hud.toggleKeys(),
    mute: () => hud.say(sound.toggleMute() ? 'Sound off' : 'Sound on'),
  },
  () => racing() && !settingsMenu.isOpen,
  () => (document.body.dataset.device = driver.device),
);
const togglePanel = () => {
  if (room && !room.hosting) hud.say('Only the host can change the tuning');
  else panel?.toggle();
};
const settingsMenu: SettingsMenu = new SettingsMenu(find('#menu'), settings, driver.tilt, {
  reset: () => game?.respawn(),
  tuning: tunable ? togglePanel : null,
  quit: leave,
  restart,
  onToggle: () => driver.touch.release(),
});
document.body.dataset.device = driver.device;
blockBrowserGestures();

const panel = tunable ? new DebugPanel(() => game?.race.racers[game.me].vehicle ?? null, {
  setRays: (visible) => {
    rays = visible;
    if (view) view.rays.lines.visible = visible;
  },
  setSlowMotion: (scale) => (timeScale = scale),
}) : null;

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
  warmed.clear();
  quality.choose((shownQuality = settings.values.quality));
  if (quality.automatic) void measure();
});
document.body.classList.toggle('calm', settings.values.reduceFlashes);

// ---- Running -----------------------------------------------------------------

const portrait = matchMedia('(orientation: portrait)');
const busy = () => settingsMenu.isOpen || (driver.device === 'touch' && portrait.matches);
/** Only a race without anyone else in it can wait. */
const paused = () => !!game && !room && (busy() || sitePaused);
let sitePaused = false;
followSite({ pause: (on) => (sitePaused = on), mute: (on) => sound.silence(on) });

let boostHeld = false;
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
    if (input.item && mine.items.length === 0) hud.say('No item. Drive through a capsule');
    const { boost } = mine.vehicle;
    if (input.boost && !boostHeld && !boost.active && boost.stored < config.boost.minimum * 3) hud.say('Drift or jump to fill the meter');
  }
  boostHeld = !!input?.boost;
  const from = game.race.events.length;
  game.step(dt, input);
  if (attemptAt && attemptAt.stars === null) {
    const { run } = attemptAt;
    const before = run.met;
    run.step(game.race.events.slice(from), dt);
    if (!before && run.met && run.stage.goal.kind !== 'clean') {
      hud.shout('Goal!', 1.2);
      sound.finalLap();
    }
    // Kept the moment it is over, in case the page is closed on the results.
    if (mine.finished) settle(attemptAt);
  }
  const { mode, map: raced } = game.race.rules;
  if (!timed && !room && !attemptAt && mine.finished && (mode === 'trial' || mode === 'coop')) {
    timed = addTime(raced, mode === 'trial' ? 'trial' : 'race', { time: mine.time, bestLap: mine.bestLap, buggy: mine.buggy, driver: mine.driver, name: player.name, at: Date.now() });
    cloud?.keep();
  }
  if (trialState) {
    trialState.recorder.step(game.race.clock, mine);
    if (mine.finished && !trialState.saved) {
      trialState.saved = true;
      const run = trialState.recorder.finish(mine);
      if (!trialState.best || run.time < trialState.best.time) {
        trialState.beat = trialState.best ? trialState.best.time - run.time : 0;
        saveGhost(game.race.rules.map, run);
      }
    }
  }
  if (document.hidden) game.takeEvents(); // nobody to show them to
  view?.step(time);
}

/** What a boss has just started doing differently. */
const bossNews = { text: '', left: 0 };
/** A trick on its way comes before everything; news of a new one waits for a quiet moment. Neither can be pushed aside by a pickup. */
function bossWarning(race: Race, other: Warning | null): Warning | null {
  if (race.boss?.state === 'tell') return { item: 'none', text: race.boss.tell, urgency: 1 };
  // Someone in the air above you.
  const above = race.stomps && race.clock > config.knockout.grace ? overhead(race.racers[game!.me], race.racers, (a, b) => race.friends(a, b)) : 0;
  if (above > (other?.urgency ?? 0) - 0.2 && above > 0) return { item: 'none', text: 'Look out above! Swerve or brake', urgency: above };
  return other ?? (bossNews.left > 0 ? { item: 'none', text: bossNews.text, urgency: 0.2 } : null);
}

const HIT_TINT: Record<string, string> = { emp: palette.cyan, decoy: palette.cyan, frost: '#88f4ff', surge: palette.gold, mine: palette.coral, drone: palette.coral, disc: palette.coral, scrap: palette.gold, fire: palette.coral };

function announce(e: RaceEvent) {
  const { race, me } = game!;
  if (e.type === 'count') hud.shout(String(e.n), 0.95);
  if (e.type === 'go') hud.shout('Go!', 0.9);
  const heavy = e.type === 'hit' && (e.item === 'mine' || e.item === 'drone');
  if (heavy && !settings.values.reduceFlashes && (e.racer === me || (e.by === me && race.racers[e.racer].vehicle.current.position.distanceTo(race.racers[me].vehicle.current.position) < 45))) impact = config.hits.slowTime;
  if (e.type === 'drop' && !attemptAt?.run.lost) hud.say(e.racer === me ? 'You were last' : `${race.racers[e.racer].name} is out`);
  if (e.type === 'knock') {
    if ((e.racer === me || e.by === me) && !settings.values.reduceFlashes) impact = config.hits.slowTime;
    const [top, under] = [race.racers[e.by!].name, race.racers[e.racer].name];
    if (e.by === me) {
      hud.shout('Knockout!', 1.3);
      hud.say(`You flattened ${under}`, 2.4);
    } else if (e.racer === me) {
      hud.shout('Flattened!', 2.4);
      hud.say(`${top} landed on you. Back in ${config.knockout.respawn}s`, 2.6);
      hud.hit(palette.coral);
    } else hud.say(`${top} flattened ${under}`);
  }
  if (e.type === 'dark') hud.say(`${race.racers[e.racer].name} cut the lights!`, 2);
  if (e.type === 'snow') hud.say(`${race.racers[e.racer].name} stirred up a whiteout!`, 2);
  if (e.type === 'phase' && race.boss) Object.assign(bossNews, { text: race.boss.news(e.n!), left: 4 });
  if (e.type === 'clash') {
    const what = ITEM_NAMES[e.item ?? 'mine'].toLowerCase();
    if (e.racer === me) hud.say(`Blocked a ${what}`);
    else if (e.by === me) hud.say(`${race.racers[e.racer].name} blocked your ${what}`);
  }
  if (e.racer !== me) {
    if (e.by === me && e.type === 'hit') hud.say(`You hit ${race.racers[e.racer].name}`);
    return;
  }
  if (e.type === 'lap') {
    if (e.n === race.laps) {
      hud.shout('Final lap', 1.4);
      sound.finalLap();
    } else hud.shout(`Lap ${e.n}`, 1.1);
  }
  if (e.type === 'use' && e.item === 'surge') hud.shout('Tide surge!', 1.2);
  if (e.type === 'finish') hud.shout(trialState?.beat !== null && trialState?.beat !== undefined ? 'New record!' : 'Finish!', 2.4);
  if (e.type === 'drop') hud.shout(attemptAt?.run.lost || 'Out!', 2.4);
  if (e.type === 'block') hud.say('Shield blocked it');
  if (e.type === 'dodge') hud.say('Clean hop! Boost up');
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
  const waiting = room instanceof HostRoom && room.company > 0 && race.phase !== 'done';
  const guest = room instanceof GuestRoom;
  const swap = room instanceof HostRoom && room.company > 0 ? `${MODES[modeAfter(room.rules.mode)].name} next` : '';
  if (attemptAt) {
    const { chapter, index, run } = attemptAt;
    const won = settle(attemptAt);
    const boss = index === BOSS;
    const { boss: who } = CHAPTERS[chapter];
    const nextUp = CHAPTERS[chapter + 1];
    return screens.setResults(race, me, {
      title: won ? (boss ? `${who.title} is beaten!` : 'Stage cleared!') : 'Not this time',
      stage: {
        stars: won,
        goal: won ? (boss ? `${who.prize}.` : run.text) : run.trouble,
        note: won ? (boss ? (nextUp ? `${MAPS[nextUp.map].name} is open.` : 'That is every track there is so far.') : index === BOSS - 1 ? `${who.title} is waiting.` : '') : `Needed: ${run.text}`,
      },
      rematch: !won ? 'Try again' : !boss ? (index === BOSS - 1 ? 'Face the boss' : 'Next stage') : nextUp ? 'Next track' : 'Race again',
      swap: won && !(boss && !nextUp) ? 'Race again' : '',
      canRematch: true, leave: 'Stages', hint: attemptAt.unsaved ? 'This browser could not save your stars. They count until you close the page.' : '',
    });
  }
  const others = race.racers.filter((r) => r.player && r.id !== me && !r.finished);
  const trialTitle = trialState && race.racers[me].finished
    ? trialState.beat !== null ? (trialState.beat > 0 ? `New record! (-${trialState.beat.toFixed(2)} s)` : 'First ghost saved!') : `Finished in ${formatTime(race.racers[me].time)}`
    : undefined;
  const trialHint = trialState && trialState.best && trialState.beat === null
    ? `Record to beat: ${formatTime(trialState.best.time)} (+${(race.racers[me].time - trialState.best.time).toFixed(2)} s)`
    : '';
  const timeHint = timed && !trialState && timed.rank >= 0 ? `${timed.rank === 0 ? 'Your fastest' : `Your ${ordinal(timed.rank + 1)} fastest`} race on ${MAPS[race.rules.map].name}.` : '';
  screens.setResults(race, me, {
    board: trialState && timed ? timed : undefined,
    title: trialTitle ?? (race.racers[me].finished ? undefined : 'Race over'),
    swap,
    rematch: guest ? (asked ? 'Asked' : 'Ask for a rematch') : 'Rematch',
    canRematch: !waiting && !asked && !(room instanceof HostRoom && !room.canStart),
    leave: guest ? 'Leave room' : room ? 'Lobby' : 'Menu',
    hint: trialHint || (others.length && race.phase !== 'done' ? (others.length > 1 ? `${others.length} players are still racing.` : `${others[0].name} is still racing.`) : note.text || timeHint || (guest ? 'The host starts the next race.' : '')),
  });
}

function render(alpha: number, frameDt: number, realDt: number) {
  const dt = paused() ? 0 : frameDt * pace();
  impact = Math.max(0, impact - realDt);
  time += dt;
  driver.poll();
  if (!view || loading) return;
  if (game) {
    const { race, me } = game;
    const friends = (a: number, b: number) => race.friends(a, b);
    for (const e of game.takeEvents()) {
      if (e.type === 'count' && screens.current === 'results') continue;
      view.handle(e);
      sound.handle(e, me, view.chase.camera, race.racers[me].driver);
      announce(e);
    }
    view.chase.behind = driver.lookingBack;
    const warning = race.racers[me].finished ? null : warningFor(race.racers[me], race.items.things, friends);
    const shown = race.racers[me].finished ? null : bossWarning(race, warning);
    const m = track.main;
    indoors += (1 - openness(m, Math.round(race.racers[me].vehicle.s / m.step)) - indoors) * Math.min(1, dt * 4);
    if (paused()) sound.hush();
    else sound.update(race, me, view.chase.camera, race.stomps ? shown : warning, indoors, dt);
    if (!warning) bossNews.left -= dt;
    hud.update(race, me, shown, dt);
    updateResults(dt);
    if (game instanceof GuestGame && find('#trouble').hidden && game.silence > 1.2) hud.say('Waiting for the host…', 0.4);
  }
  view?.update(paused() ? 1 : alpha, dt, time, settings.values.reduceFlashes);
  panel?.update(realDt);
  if (game && !paused()) quality.update(realDt);
  stage.render(view.chase.camera, time);
}

startLoop(step, render, () => (paused() ? 0 : pace()), () => !!room && !!game);

// A shared link joins its room, and so does a guest who reloads. A host who reloads opens theirs again.
const RETURN = 'tidebreak.hosting';
function followLink(invite = '') {
  const code = cleanCode(invite || location.hash);
  if (code.length !== 4 || code === room?.code || game) return;
  screens.fillCode(code);
  void joinRoom(code);
}
/** The room this tab hosts, kept for a reload. */
function remembered(ticket?: Ticket | null): Ticket | null {
  try {
    if (ticket !== undefined) sessionStorage.setItem(RETURN, JSON.stringify(ticket));
    return JSON.parse(sessionStorage.getItem(RETURN) ?? 'null');
  } catch {
    return null;
  }
}
window.addEventListener('hashchange', () => opened && followLink());

/** Time this device and settle on a quality level. */
async function measure() {
  if (!quality.automatic || !view) return;
  await quality.pick(matchMedia('(pointer: coarse)').matches ? 20 : 13, async () => {
    const ms = await timeFrames(stage, scenery, view!, track);
    if (import.meta.env.DEV) console.info(`${quality.level.name}: ${ms.toFixed(1)} ms`);
    return ms;
  });
}
async function open() {
  park();
  // Join while the track loads, so the room can see who is on their way.
  void invitedTo().then(followLink);
  await warmUp(stage, scenery, view!, track, 14, (share) => progress(share * 0.7));
  await measure();
  progress(0.8);
  // The chosen level may use different shaders.
  await warmUp(stage, scenery, view!, track, 4, (share) => progress(0.8 + share * 0.2));
  warmed.add(warmKey(map));
  await invitedTo();
  // A slow connection holds the menu a moment at most. What comes later is put in when it does.
  await Promise.race([synced, new Promise((done) => setTimeout(done, 3000))]);
  opened = true;
  loosen();
  if (startWaiting && room?.game) void begin(room.game);
  else if (room) toLobby();
  else if (failed) toMenu(failed);
  else if (screens.current === 'busy') cover(false); // still knocking
  else toMenu();
  playable();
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
  Object.assign(window, { rally: { get track() { return track; }, stage, get scenery() { return scenery; }, driver, settings, quality, sound, config, advance, get game() { return game; }, get room() { return room; }, get attempt() { return attemptAt; }, enter, get view() { return view; } } });
}
