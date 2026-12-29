import Peer, { type DataConnection } from 'peerjs';
import { cleanRules, defaultRules, MODES, type Rules } from '../race/rules';
import type { CoralRun } from '../track/coralRun';
import { applyTuning, changes, restoreTuning } from '../ui/debugPanel';
import { GuestGame, HostGame } from './games';
import { cleanPlayer, type Link, type Message, type Player } from './protocol';

/** No I, L or O, which are easy to misread. */
const LETTERS = 'ABCDEFGHJKMNPQRSTUVWXYZ';
const PREFIX = 'tidebreak-rally-1-';
const TIMEOUT = 5000;

export const makeCode = () => Array.from(crypto.getRandomValues(new Uint32Array(4)), (n) => LETTERS[n % LETTERS.length]).join('');
export const cleanCode = (text: string) => text.toUpperCase().replace(/[^A-Z]/g, '').slice(0, 4);
export const shareLink = (code: string) => `${location.origin}${location.pathname}#${code}`;

export interface RoomEvents {
  onLobby: (players: Player[], rules: Rules) => void;
  onStart: () => void;
  /** Back to the lobby or menu, with a reason to show. */
  onEnd: (reason: string) => void;
  onNotice: (text: string) => void;
  /** Connection trouble to show over the race, or null when it clears. */
  onTrouble: (text: string | null) => void;
}

/** Two data channels made to look like one: a strictly ordered one, and a fast one for moment-to-moment state. */
class PeerLink implements Link {
  onMessage: (m: Message) => void = () => {};
  onClose: () => void = () => {};
  private live: DataConnection | null = null;
  private closed = false;
  private heard = Date.now();
  private timer: number;

  constructor(private main: DataConnection) {
    this.listen(main);
    this.timer = window.setInterval(() => {
      this.send({ t: 'ping' });
      if (Date.now() - this.heard > TIMEOUT) this.end();
    }, 1000);
  }

  attach(live: DataConnection) {
    this.live = live;
    this.listen(live);
  }

  private listen(c: DataConnection) {
    c.on('data', (data) => {
      this.heard = Date.now();
      const m = data as Message;
      if (m && typeof m === 'object' && typeof m.t === 'string' && m.t !== 'ping') this.onMessage(m);
    });
    if (c === this.main) {
      c.on('close', () => this.end());
      c.on('error', () => this.end());
    }
  }

  send(m: Message, live = false) {
    const c = live && this.live?.open ? this.live : this.main;
    // Skip a stale snapshot instead of letting a slow connection fall further behind.
    if (live && (c.dataChannel?.bufferedAmount ?? 0) > 64_000) return;
    if (c.open) c.send(m);
  }

  private end() {
    if (this.closed) return;
    this.closed = true;
    clearInterval(this.timer);
    this.main.close();
    this.live?.close();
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
    case 'peer-unavailable': return 'No room with that code. Check it and try again.';
    case 'browser-incompatible': return 'This browser cannot play online.';
    case 'network': case 'server-error': case 'socket-error': case 'socket-closed': return 'Could not reach the matchmaking server. Check your connection.';
    default: return 'The connection failed. Try again.';
  }
};

const connectPeer = (id?: string) =>
  new Promise<Peer>((resolve, reject) => {
    const peer = id ? new Peer(id, { debug: 0 }) : new Peer({ debug: 0 });
    const timer = setTimeout(() => (peer.destroy(), reject({ type: 'network' })), 8000);
    peer.once('open', () => (clearTimeout(timer), resolve(peer)));
    peer.once('error', (e) => (clearTimeout(timer), peer.destroy(), reject(e)));
  });

/** The free matchmaking server drops the odd connection, so try a few times before giving up. */
async function openPeer(id?: string) {
  for (let tries = 1; ; tries++) {
    try {
      return await connectPeer(id);
    } catch (e) {
      const { type = '' } = e as { type?: string };
      if (tries === 3 || !['network', 'server-error', 'socket-error', 'socket-closed'].includes(type)) throw e;
      await new Promise((r) => setTimeout(r, 700 * tries));
    }
  }
}

/** The player who made the room. Their browser runs the race. */
export class HostRoom {
  readonly hosting = true;
  game: HostGame | null = null;
  guest: Player | null = null;
  private link: PeerLink | null = null;

  private constructor(readonly code: string, private peer: Peer, private track: CoralRun, public me: Player, public rules: Rules, private events: RoomEvents) {
    peer.on('connection', (c) => this.accept(c));
    // Losing the matchmaker does not touch a running race, but new or returning players need it.
    peer.on('disconnected', () => setTimeout(() => !peer.destroyed && peer.reconnect(), 1500));
    peer.on('error', () => {});
  }

  static async open(track: CoralRun, me: Player, rules: Rules, events: RoomEvents) {
    for (let tries = 0; ; tries++) {
      const code = makeCode();
      try {
        return new HostRoom(code, await openPeer(PREFIX + code), track, me, rules, events);
      } catch (e) {
        if ((e as { type?: string }).type !== 'unavailable-id' || tries > 4) throw new Error(describe(e as { type?: string }));
      }
    }
  }

  get guestHere() {
    return !!this.link;
  }

  get players() {
    if (!this.guest) return [this.me];
    // Two friends who both left the name blank still need telling apart.
    const same = this.guest.name === this.me.name;
    return [this.me, same ? { ...this.guest, name: `${this.guest.name.slice(0, 10)} 2` } : this.guest];
  }

  private accept(c: DataConnection) {
    if (c.label === 'live') {
      c.on('open', () => (this.link && c.peer === this.linkPeer ? this.link.attach(c) : c.close()));
      return;
    }
    c.on('open', () => {
      const link = new PeerLink(c);
      link.onMessage = (m) => m.t === 'hello' && this.seat(link, c.peer, cleanPlayer(m.player));
    });
  }
  private linkPeer = '';

  private seat(link: PeerLink, peer: string, player: Player) {
    if (player.id === this.me.id) player.id += '2';
    // One seat. It is held for the same player during a race, and free to anyone in the lobby.
    const taken = this.guest && this.guest.id !== player.id && (this.link || this.game);
    if (taken) {
      link.send({ t: 'full' });
      link.close();
      return;
    }
    const returning = this.guest?.id === player.id;
    if (this.link !== link) this.link?.drop();
    this.link = link;
    this.linkPeer = peer;
    this.guest = player;
    link.onMessage = (m) => this.link === link && this.receive(m);
    link.onClose = () => this.link === link && this.lost();
    this.tell();
    if (this.game && returning) {
      this.game.connect(player.id, link);
      this.events.onNotice(`${player.name} is back`);
    } else {
      this.events.onNotice(`${player.name} joined`);
    }
  }

  private receive(m: Message) {
    if (m.t === 'hello') {
      this.guest = { ...cleanPlayer(m.player), id: this.guest!.id };
      this.tell();
    } else if (m.t === 'again') this.events.onNotice(`${this.guest?.name} wants a rematch`);
    else if (m.t === 'bye') this.lost(true);
    else this.game?.receive(m);
  }

  private lost(left = false) {
    const name = this.guest?.name ?? 'Your friend';
    if (left) this.link?.close();
    this.link = null;
    this.game?.disconnect();
    if (!this.game) this.guest = null;
    this.events.onNotice(this.game ? `${name} ${left ? 'left' : 'lost connection'}. The computer is driving for them` : `${name} left`);
    this.tell();
  }

  private tell() {
    this.link?.send({ t: 'lobby', players: this.players, rules: this.rules, racing: !!this.game });
    this.events.onLobby(this.players, this.rules);
  }

  /** New look or name from the lobby. */
  update(me: Player) {
    this.me = me;
    this.tell();
  }

  setRules(rules: Rules) {
    this.rules = rules;
    this.tell();
  }

  /** A duel needs two. */
  get canStart() {
    return (this.link ? 2 : 1) >= MODES[this.rules.mode].players;
  }

  /** Start, or start again. */
  start() {
    if (!this.canStart) return null;
    if (this.guest && !this.link) this.guest = null; // never came back
    this.game = new HostGame(this.track, this.players, changes(), { ...this.rules });
    if (this.guest && this.link) this.game.connect(this.guest.id, this.link);
    this.events.onStart();
    return this.game;
  }

  toLobby() {
    this.game = null;
    if (!this.link) this.guest = null;
    this.link?.send({ t: 'menu' });
    this.tell();
  }

  leave() {
    this.link?.close();
    setTimeout(() => this.peer.destroy(), 250);
  }
}

/** The player who joined with a code. */
export class GuestRoom {
  readonly hosting = false;
  rules = defaultRules();
  game: GuestGame | null = null;
  private link: PeerLink | null = null;
  private left = false;

  private constructor(readonly code: string, private peer: Peer, private track: CoralRun, public me: Player, private events: RoomEvents) {
    peer.on('disconnected', () => setTimeout(() => !peer.destroyed && peer.reconnect(), 1500));
  }

  static async join(code: string, track: CoralRun, me: Player, events: RoomEvents) {
    let peer: Peer | null = null;
    try {
      peer = await openPeer();
      const room = new GuestRoom(code, peer, track, me, events);
      await room.connect();
      return room;
    } catch (e) {
      peer?.destroy();
      throw e instanceof Error && !('type' in e) ? e : new Error(describe(e as { type?: string }));
    }
  }

  private connect() {
    return new Promise<void>((resolve, reject) => {
      const { peer } = this;
      const id = PREFIX + this.code;
      const main = peer.connect(id, { reliable: true, serialization: 'json', label: 'main' });
      const fail = (e: { type?: string }) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        peer.off('error', fail);
        reject(e);
      };
      const timer = setTimeout(() => (main.close(), fail({ type: 'timeout' })), 10000);
      let settled = false;
      peer.on('error', fail);
      main.on('open', () => {
        if (settled) return main.close(); // too late, another try is under way
        settled = true;
        clearTimeout(timer);
        peer.off('error', fail);
        peer.on('error', () => {});
        const link = new PeerLink(main);
        this.link = link;
        link.onMessage = (m) => this.link === link && this.receive(m);
        link.onClose = () => void (this.link === link && this.lost());
        link.send({ t: 'hello', player: this.me });
        const live = peer.connect(id, { reliable: false, serialization: 'json', label: 'live' });
        live.on('open', () => link.attach(live));
        resolve();
      });
    });
  }

  private receive(m: Message) {
    switch (m.t) {
      case 'lobby': this.events.onLobby(m.players.map(cleanPlayer), (this.rules = cleanRules(m.rules))); break;
      case 'full': this.finish('That room is full.'); break;
      case 'start':
        applyTuning(m.tuning);
        this.game = new GuestGame(this.track, m, this.link!);
        this.events.onTrouble(null);
        this.events.onStart();
        break;
      case 'menu': this.game = null; this.events.onEnd(''); break;
      case 'bye': this.finish('The host closed the room.'); break;
      default: this.game?.receive(m);
    }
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
