import Peer, { type DataConnection } from 'peerjs';
import { cleanRules, defaultRules, MODES, type Rules } from '../race/rules';
import { trackFor } from '../track/maps';
import { applyTuning, changes, restoreTuning, tunable } from '../ui/debugPanel';
import { GuestGame, HostGame } from './games';
import { cleanPlayer, cleanSeat, decode, encodeInputs, encodeSnap, SEATS, type Link, type Message, type Player, type Seat } from './protocol';

/** No I, L or O, which are easy to misread. */
const LETTERS = 'ABCDEFGHJKMNPQRSTUVWXYZ';
const PREFIX = 'tidebreak-rally-13-';
/** Seconds of silence before a player counts as gone. */
const TIMEOUT = 5;
/** The same while the line itself is up: their page is only busy, as a phone is for many seconds while it loads a track. */
const BUSY = 25;
/** How long someone may take to connect before the lobby stops expecting them. */
const PATIENCE = 15000;
/** The matchmaker forgets a page it has not heard from for a minute. */
const NAP = 30000;

/**
 * How two browsers find a way to each other. STUN tells each its public address. When neither network lets the
 * other in, as on much mobile data, only a relay (TURN) helps. `relay/worker.js` hands out passes to one, and its
 * address is set at build time. Only one of the two players needs the relay for the connection to work.
 */
const env = import.meta.env;
const STUN: RTCIceServer = { urls: ['stun:stun.l.google.com:19302', 'stun:stun.cloudflare.com:3478'] };
const PASS_LIFE = 3 * 3600_000;
let pass: { servers: RTCIceServer[]; until: number } | null = null;

export async function iceServers(now = Date.now()): Promise<RTCIceServer[]> {
  if (!env.VITE_RELAY_URL) return [STUN];
  if (pass && pass.until > now) return pass.servers;
  try {
    const reply = await fetch(env.VITE_RELAY_URL, { signal: AbortSignal.timeout(4000) });
    const { iceServers: list } = (await reply.json()) as { iceServers: RTCIceServer[] };
    if (!reply.ok || !Array.isArray(list)) throw new Error('No relay pass');
    pass = { servers: [STUN, ...list.filter((s) => s.credential)], until: now + PASS_LIFE };
    return pass.servers;
  } catch {
    return [STUN]; // most pairs still connect without it
  }
}
/** `?relayonly` on the dev server refuses every direct route, to prove the relay works. */
const iceTransportPolicy = env.DEV && new URLSearchParams(location.search).has('relayonly') ? 'relay' : 'all';

/**
 * A timeout that stands still while this page is frozen, as loading does to it for seconds at a time. What arrived
 * meanwhile is only read afterwards, so by the clock an answer that came at once would look too late.
 */
function awakeTimeout(run: () => void, ms: number) {
  let last = Date.now();
  const timer = setInterval(() => {
    const now = Date.now();
    ms -= Math.min(now - last, 200);
    last = now;
    if (ms > 0) return;
    clearInterval(timer);
    run();
  }, 100);
  return () => clearInterval(timer);
}

export const makeCode = () => Array.from(crypto.getRandomValues(new Uint32Array(4)), (n) => LETTERS[n % LETTERS.length]).join('');
export const cleanCode = (text: string) => text.toUpperCase().replace(/[^A-Z]/g, '').slice(0, 4);

export interface Lobby {
  players: Seat[];
  /** People whose connection is still being made. */
  connecting: number;
  /** A race is on that some of them are not in. */
  racing: boolean;
}

export interface RoomEvents {
  onLobby: (lobby: Lobby) => void;
  onStart: () => void;
  /** Back to the lobby or menu, with a reason to show. */
  onEnd: (reason: string) => void;
  onNotice: (text: string) => void;
  /** Connection trouble to show over the race, or null when it clears. */
  onTrouble: (text: string | null) => void;
}

/**
 * Two channels over one connection: a strictly ordered one, and a fast one for moment-to-moment state,
 * where a lost message is skipped instead of holding up the newer ones behind it.
 */
class PeerLink implements Link {
  onMessage: (m: Message) => void = () => {};
  onClose: () => void = () => {};
  /** Which racer the other end is, for the size of what it is sent. */
  racer = 0;
  private live: RTCDataChannel | null = null;
  private closed = false;
  private heard = Date.now();
  /** Seconds since then that this page was awake for. */
  private silent = 0;
  private timer: number;

  constructor(private main: DataConnection) {
    main.on('data', (data) => {
      this.hear();
      const m = data as Message;
      if (m && typeof m === 'object' && typeof m.t === 'string' && m.t !== 'ping') this.onMessage(m);
    });
    main.on('close', () => this.end());
    main.on('error', () => this.end());
    // Agreed in advance on both sides, so it needs no second connection to be set up.
    this.live = main.peerConnection.createDataChannel('live', { negotiated: true, id: 100, ordered: false, maxRetransmits: 0 });
    this.live.binaryType = 'arraybuffer';
    this.live.onmessage = ({ data }) => {
      this.hear();
      const m = data instanceof ArrayBuffer ? decode(data) : null;
      if (m) this.onMessage(m);
    };
    this.timer = window.setInterval(() => {
      this.send({ t: 'ping' });
      const up = ['connected', 'completed'].includes(main.peerConnection?.iceConnectionState);
      if (++this.silent > (up ? BUSY : TIMEOUT)) this.end();
    }, 1000);
  }

  private hear() {
    this.heard = Date.now();
    this.silent = 0;
  }

  /** Heard from in the last moments. */
  get lively() {
    return !this.closed && Date.now() - this.heard < 2500;
  }

  send(m: Message, live = false) {
    if (!live) {
      if (this.main.open) this.main.send(m);
      return;
    }
    // Skip a stale snapshot instead of letting a slow connection fall further behind.
    if (this.live?.readyState !== 'open' || this.live.bufferedAmount > 8_000) return;
    if (m.t === 'snap') this.live.send(encodeSnap(m, this.racer));
    else if (m.t === 'input') this.live.send(encodeInputs(m));
  }

  private end() {
    if (this.closed) return;
    this.closed = true;
    clearInterval(this.timer);
    this.live?.close();
    this.main.close();
    this.onClose();
  }

  /** Replaced by a newer connection from the same player: go quietly. */
  drop() {
    this.onClose = this.onMessage = () => {};
    this.end();
  }

  close() {
    this.onClose = () => {};
    if (this.main.open) this.main.send({ t: 'bye' } satisfies Message);
    setTimeout(() => this.end(), 100);
  }
}

const describe = (error: { type?: string }) => {
  switch (error.type) {
    case 'peer-unavailable': return 'No room answers to that code. Check it, and that the host still has the game open.';
    case 'blocked': return 'Found the room, but one of your networks blocks direct play. Try the same Wi-Fi, or switch between Wi-Fi and mobile data.';
    case 'full': return 'That room is full.';
    case 'browser-incompatible': return 'This browser cannot play online.';
    case 'network': case 'server-error': case 'socket-error': case 'socket-closed': return 'Could not reach the matchmaking server. Check your connection.';
    default: return 'The connection failed. Try again.';
  }
};

const connectPeer = async (id?: string, key: string = crypto.randomUUID()) => {
  const options = { debug: 0, token: key, config: { iceServers: await iceServers(), iceTransportPolicy } };
  return new Promise<Peer>((resolve, reject) => {
    const peer = id ? new Peer(id, options) : new Peer(options);
    const failed = (e: { type?: string }) => {
      stop();
      peer.destroy();
      reject(e);
    };
    const stop = awakeTimeout(() => failed({ type: 'network' }), 8000);
    peer.once('error', failed);
    peer.once('open', () => {
      stop();
      // From here on an error is a hiccup to recover from. Left in place, this would close the room at the first one.
      peer.off('error', failed);
      resolve(peer);
    });
  });
};

/** The free matchmaking server drops the odd connection, so try a few times before giving up. */
async function openPeer(id?: string, key?: string) {
  for (let tries = 1; ; tries++) {
    try {
      return await connectPeer(id, key);
    } catch (e) {
      const { type = '' } = e as { type?: string };
      if (tries === 3 || !['network', 'server-error', 'socket-error', 'socket-closed'].includes(type)) throw e;
      await new Promise((r) => setTimeout(r, 700 * tries));
    }
  }
}

/** Stay findable: the matchmaker forgets a page that slept, as phones do while the code is being sent to a friend. */
function stayListed(peer: Peer) {
  const again = () => {
    if (peer.disconnected && !peer.destroyed) peer.reconnect();
  };
  peer.on('disconnected', () => setTimeout(again, 1500));
  let hidden = 0;
  const awake = () => {
    if (document.hidden) return void (hidden = Date.now());
    // After a long sleep the line can look open though the matchmaker has hung up. Players already here are not touched.
    if (hidden && Date.now() - hidden > NAP && peer.open) peer.disconnect();
    hidden = 0;
    again();
  };
  document.addEventListener('visibilitychange', awake);
  window.addEventListener('online', again);
  peer.on('close', () => {
    document.removeEventListener('visibilitychange', awake);
    window.removeEventListener('online', again);
  });
}

/** What a host needs to open the same room again after a reload. The matchmaker gives a code back only to its key. */
export interface Ticket {
  code: string;
  key: string;
}

/**
 * One tab at a time may host a code, since a copied tab carries the same ticket. The browser lets go of it when the
 * page goes away, however that happens. Gives a way to let go sooner, or null if another tab has it.
 */
function claim(code: string): Promise<(() => void) | null> {
  if (!navigator.locks) return Promise.resolve(() => {});
  return new Promise((resolve) => {
    // The page before a reload may take a moment to let go.
    navigator.locks
      .request(PREFIX + code, { signal: AbortSignal.timeout(1500) }, () => new Promise<void>((release) => resolve(release)))
      .catch(() => resolve(null));
  });
}

interface Member {
  player: Player;
  /** Null while they are cut off; their seat is held during a race. */
  link: PeerLink | null;
  load: number;
}

/** The player who made the room. Their browser runs the race. */
export class HostRoom {
  readonly hosting = true;
  game: HostGame | null = null;
  private guests = new Map<string, Member>();
  private arriving = new Set<DataConnection>();
  private load = 1;

  private constructor(readonly ticket: Ticket, private peer: Peer, public me: Player, public rules: Rules, private events: RoomEvents, private release: () => void) {
    peer.on('connection', (c) => this.accept(c));
    // Losing the matchmaker does not touch a running race, but new or returning players need it.
    stayListed(peer);
    peer.on('error', () => {});
  }

  get code() {
    return this.ticket.code;
  }

  static async open(me: Player, rules: Rules, events: RoomEvents) {
    for (let tries = 0; ; tries++) {
      try {
        return await HostRoom.at({ code: makeCode(), key: crypto.randomUUID() }, me, rules, events);
      } catch (e) {
        if ((e as { type?: string }).type !== 'unavailable-id' || tries > 4) throw new Error(describe(e as { type?: string }));
      }
    }
  }

  /** The room this page hosted before it was reloaded, as phones do to pages left in the background. */
  static async reopen(ticket: Ticket, me: Player, rules: Rules, events: RoomEvents): Promise<Room> {
    try {
      return await HostRoom.at(ticket, me, rules, events);
    } catch (e) {
      // Another tab is hosting it: this one is a copy, and joins like anyone else.
      if ((e as { type?: string }).type === 'unavailable-id') return GuestRoom.join(ticket.code, me, events);
      throw new Error(describe(e as { type?: string }));
    }
  }

  private static async at(ticket: Ticket, me: Player, rules: Rules, events: RoomEvents) {
    const release = await claim(ticket.code);
    if (!release) throw { type: 'unavailable-id' };
    try {
      return new HostRoom(ticket, await openPeer(PREFIX + ticket.code, ticket.key), me, rules, events, release);
    } catch (e) {
      release();
      throw e;
    }
  }

  /** Guests connected right now. */
  get company() {
    return [...this.guests.values()].filter((g) => g.link).length;
  }

  get players(): Seat[] {
    const seats: Seat[] = [{ ...this.me, load: this.load }];
    for (const { player, link, load } of this.guests.values()) {
      // Friends who left the name blank still need telling apart.
      let name = player.name;
      for (let n = 2; seats.some((s) => s.name === name); n++) name = `${player.name.slice(0, 10)} ${n}`;
      seats.push({ ...player, name, load: link ? load : -1 });
    }
    return seats;
  }

  get lobby(): Lobby {
    return { players: this.players, connecting: this.arriving.size, racing: !!this.game };
  }

  private accept(c: DataConnection) {
    this.arriving.add(c);
    this.tell();
    const arrived = () => this.arriving.delete(c) && this.tell();
    setTimeout(arrived, PATIENCE);
    c.on('close', arrived);
    c.on('error', arrived);
    c.on('open', () => {
      const link = new PeerLink(c);
      link.onClose = arrived;
      link.onMessage = (m) => {
        if (m.t !== 'hello') return;
        this.arriving.delete(c);
        this.seat(link, cleanPlayer(m.player), m.back === true);
      };
    });
  }

  private seat(link: PeerLink, player: Player, back: boolean) {
    // A copied browser tab carries the same id. A dropped player's old link has gone quiet, or they say so.
    while (player.id === this.me.id || (!back && this.guests.get(player.id)?.link?.lively)) player.id += '2';
    const known = this.guests.get(player.id);
    if (!known && this.guests.size >= SEATS - 1) {
      link.send({ t: 'full' });
      link.close();
      return this.tell();
    }
    const { id } = player;
    known?.link?.drop();
    const member: Member = { player, link, load: 0 };
    this.guests.set(id, member);
    const current = () => this.guests.get(id)?.link === link;
    link.onMessage = (m) => current() && this.receive(id, m);
    link.onClose = () => current() && this.lost(id);
    this.tell();
    if (this.game?.has(id)) this.enter(id, link);
    else if (back) link.send({ t: 'menu' }); // the race they were in is over, or went with a reload of this page
    this.events.onNotice(`${this.nameOf(id)} ${known ? 'is back' : 'joined'}`);
  }

  private nameOf(id: string) {
    return this.players.find((p) => p.id === id)?.name ?? 'A player';
  }

  private enter(id: string, link: PeerLink) {
    link.racer = this.game!.race.racers.findIndex((r) => r.player === id);
    this.game!.connect(id, link);
  }

  private receive(id: string, m: Message) {
    const guest = this.guests.get(id)!;
    if (m.t === 'hello') {
      guest.player = { ...cleanPlayer(m.player), id };
      this.tell();
    } else if (m.t === 'load') {
      guest.load = cleanSeat({ load: m.share }).load;
      this.tell();
    } else if (m.t === 'again') this.events.onNotice(`${this.nameOf(id)} wants a rematch`);
    else if (m.t === 'bye') this.lost(id, true);
    else this.game?.receive(id, m);
  }

  private lost(id: string, left = false) {
    const name = this.nameOf(id);
    const guest = this.guests.get(id)!;
    if (left) guest.link?.close();
    guest.link = null;
    const driving = this.game?.has(id);
    this.game?.disconnect(id);
    if (!driving) this.guests.delete(id);
    this.events.onNotice(driving ? `${name} ${left ? 'left' : 'lost connection'}. The computer is driving for them` : `${name} left`);
    this.tell();
  }

  private tell() {
    const { lobby } = this;
    for (const { link } of this.guests.values()) link?.send({ t: 'lobby', rules: this.rules, ...lobby });
    this.events.onLobby(lobby);
  }

  /** New look or name from the lobby. */
  update(me: Player) {
    this.me = me;
    this.tell();
  }

  /** How far this browser is with loading, for everyone's lobby. */
  setLoad(share: number) {
    if (!worthTelling(this.load, share)) return;
    this.load = share;
    this.tell();
  }

  setRules(rules: Rules) {
    this.rules = rules;
    this.tell();
  }

  /** Versus needs two. */
  get canStart() {
    return this.company + 1 >= MODES[this.rules.mode].players;
  }

  /** Those who never came back give up their seats. */
  private clear() {
    for (const [id, { link }] of this.guests) if (!link) this.guests.delete(id);
  }

  /** Start, or start again, with everyone in the room. */
  start() {
    if (!this.canStart) return null;
    this.clear();
    this.load = 0;
    for (const guest of this.guests.values()) guest.load = 0;
    this.game = new HostGame(trackFor(this.rules.map), this.players, changes(), { ...this.rules });
    for (const [id, { link }] of this.guests) this.enter(id, link!);
    this.events.onStart();
    this.tell();
    return this.game;
  }

  toLobby() {
    this.game = null;
    this.clear();
    for (const { link } of this.guests.values()) link?.send({ t: 'menu' });
    this.tell();
  }

  leave() {
    for (const { link } of this.guests.values()) link?.close();
    this.release();
    setTimeout(() => this.peer.destroy(), 250);
  }
}

const worthTelling = (was: number, now: number) => now !== was && (now >= 1 || now < was || now - was >= 0.1);

/** A player who joined with a code. */
export class GuestRoom {
  readonly hosting = false;
  rules = defaultRules();
  game: GuestGame | null = null;
  private link: PeerLink | null = null;
  private left = false;
  private load = 0;
  private been = false;

  private constructor(readonly code: string, private peer: Peer, public me: Player, private events: RoomEvents) {
    stayListed(peer);
    peer.on('error', () => {});
  }

  static async join(code: string, me: Player, events: RoomEvents, onTry: (text: string) => void = () => {}) {
    let peer: Peer | null = null;
    try {
      peer = await openPeer();
      const room = new GuestRoom(code, peer, me, events);
      for (let tries = 1; ; tries++) {
        try {
          await room.connect();
          return room;
        } catch (e) {
          // The host may be in another app, sending the code. They are findable again once they look back.
          if ((e as { type?: string }).type !== 'peer-unavailable' || tries === 5) throw e;
          onTry(`Waiting for the host of ${code}…`);
          await new Promise((r) => setTimeout(r, 2000));
        }
      }
    } catch (e) {
      peer?.destroy();
      throw e instanceof Error && !('type' in e) ? e : new Error(describe(e as { type?: string }));
    }
  }

  private connect() {
    return new Promise<void>((resolve, reject) => {
      const { peer } = this;
      const main = peer.connect(PREFIX + this.code, { reliable: true, serialization: 'json', label: 'main' });
      if (!main) return reject({ type: 'network' });
      let settled = false;
      const settle = () => {
        settled = true;
        stop();
        peer.off('error', fail);
      };
      const fail = (e: { type?: string }) => {
        // One address the browser cannot use is no reason to stop: there are others, and the timeout for when none works.
        if (settled || e.type === 'webrtc') return;
        settle();
        // The host answered, so it is the way between the two networks that failed.
        const answered = !!main.peerConnection?.remoteDescription;
        main.close();
        reject(answered ? { type: 'blocked' } : e);
      };
      const late = () => fail({ type: 'peer-unavailable' });
      // A host who is there answers in a moment; finding a way between the networks can take longer.
      let stop = awakeTimeout(() => {
        if (main.peerConnection?.remoteDescription) stop = awakeTimeout(late, 10000);
        else late();
      }, 4000);
      peer.on('error', fail);
      main.on('error', fail);
      main.on('open', () => {
        if (settled) return main.close(); // too late, another try is under way
        settle();
        const link = new PeerLink(main);
        this.link = link;
        link.onMessage = (m) => this.link === link && this.receive(m);
        link.onClose = () => void (this.link === link && this.lost());
        link.send({ t: 'hello', player: this.me, back: this.been });
        link.send({ t: 'load', share: this.load });
        this.been = true;
        resolve();
      });
    });
  }

  private receive(m: Message) {
    switch (m.t) {
      case 'lobby':
        if (!Array.isArray(m.players)) return;
        this.rules = cleanRules(m.rules);
        this.events.onLobby({ players: m.players.slice(0, SEATS).map(cleanSeat), connecting: Number(m.connecting) || 0, racing: m.racing === true });
        break;
      case 'full': this.finish('That room is full.'); break;
      case 'start':
        if (tunable) applyTuning(m.tuning);
        this.load = 0;
        this.game = new GuestGame(trackFor(cleanRules(m.rules).map), m, this.link!);
        this.events.onTrouble(null);
        this.events.onStart();
        break;
      case 'menu': this.game = null; this.events.onTrouble(null); this.events.onEnd(''); break;
      case 'bye': this.finish('The host closed the room.'); break;
      default: this.game?.receive(m);
    }
  }

  setLoad(share: number) {
    if (!worthTelling(this.load, share)) return;
    this.load = share;
    this.link?.send({ t: 'load', share });
  }

  /** Dropped: keep trying for half a minute, since the host holds the seat. */
  private async lost() {
    this.link = null;
    for (let i = 0; i < 6 && !this.left; i++) {
      this.events.onTrouble('Connection lost. Reconnecting…');
      try {
        if (this.peer.disconnected && !this.peer.destroyed) this.peer.reconnect();
        await this.connect();
        if (!this.game) this.events.onTrouble(null);
        return;
      } catch {
        await new Promise((r) => setTimeout(r, 2000));
      }
    }
    this.finish('Lost the connection to the host.');
  }

  private finish(reason: string) {
    if (this.left) return;
    this.leave();
    this.events.onTrouble(null);
    this.game = null;
    this.events.onEnd(reason);
  }

  update(me: Player) {
    this.me = me;
    this.link?.send({ t: 'hello', player: me });
  }

  askAgain() {
    this.link?.send({ t: 'again' });
  }

  leave() {
    this.left = true;
    restoreTuning();
    this.link?.close();
    setTimeout(() => this.peer.destroy(), 250);
  }
}
export type Room = HostRoom | GuestRoom;
