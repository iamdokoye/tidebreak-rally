import type { PerspectiveCamera } from 'three';
import { config } from '../config';
import { clamp, lerp } from '../core/math';
import type { Vehicle } from '../physics/vehicle';
import type { Warning } from '../race/items';
import type { Race, RaceEvent } from '../race/race';
import type { SettingsStore } from '../ui/settings';
import { Music } from './music';
import { loadSamples, type SampleName } from './samples';

/** Loop volume and brightness of tyres on each surface. */
const ROLL = {
  packed: { volume: 0.16, tone: 520 }, deep: { volume: 0.26, tone: 300 }, wet: { volume: 0.2, tone: 900 },
  metal: { volume: 0.2, tone: 1700 }, water: { volume: 0.34, tone: 1200 }, flood: { volume: 0.4, tone: 1000 }, lava: { volume: 0.4, tone: 700 }, asphalt: { volume: 0.13, tone: 1000 }, ice: { volume: 0.14, tone: 1950 },
};

/** The first instant of a hit: a snap of noise at `snap` Hz, and for hard things a short ring at `ring` Hz. */
const CRACK = {
  disc: { snap: 5200, ring: 2900 }, drone: { snap: 3800, ring: 1700 }, mine: { snap: 2300, ring: 0 },
  emp: { snap: 6500, ring: 0 }, decoy: { snap: 4600, ring: 0 }, frost: { snap: 5800, ring: 3400 }, surge: { snap: 4200, ring: 2400 }, body: { snap: 3000, ring: 1250 }, wall: { snap: 2500, ring: 0 },
};
/** Seconds the weight of a hit trails its crack, so both are heard. */
const WEIGHT_LAG = 0.025;
/** Cracks closer together than this (s) blur into noise, so only a louder one gets through. */
const CRACK_GAP = 0.06;
/** Thumps closer together than this (s) share one level instead of adding up past full volume. */
const THUMP_GAP = 0.08;

interface Motor {
  low: OscillatorNode;
  high: OscillatorNode;
  filter: BiquadFilterNode;
  gain: GainNode;
  pan: StereoPannerNode;
}

/** Every sound is made in code: from oscillators and noise here, and the gritty ones by ZzFX. Nothing plays until the first tap or key press. */
export class Sound {
  private ctx: AudioContext | null = null;
  private master!: GainNode;
  private effects!: GainNode;
  private music!: GainNode;
  private band: Music | null = null;
  private noise!: AudioBuffer;
  /** Empty until they have loaded; plainer sounds stand in until then. */
  private samples = new Map<SampleName, AudioBuffer>();
  private motors: Motor[] = [];
  private roll!: { filter: BiquadFilterNode; gain: GainNode };
  private skid!: { filter: BiquadFilterNode; gain: GainNode };
  private jet!: { gain: GainNode };
  private cave!: GainNode;
  private sinceBeep = 0;
  private lastCrack = { at: -1, volume: 0 };
  private lastThump = { at: -1, volume: 0 };
  private wanted: 'menu' | 'race' | null = null;
  private seen = { landings: 0, hops: 0, boosts: 0, bumps: 0, level: 0, wet: false };
  muted = false;
  /** Muted by the page the game is shown in. */
  private silenced = false;

  constructor(private settings: SettingsStore) {
    settings.onChange(() => this.applyVolumes());
    const wake = () => this.unlock();
    for (const type of ['pointerdown', 'keydown', 'touchend']) window.addEventListener(type, wake, { passive: true });
    document.addEventListener('visibilitychange', () => {
      if (!this.ctx) return;
      if (document.hidden) void this.ctx.suspend();
      else void this.ctx.resume();
    });
  }

  private unlock() {
    if (this.ctx) {
      if (this.ctx.state === 'suspended' && !document.hidden) void this.ctx.resume();
      return;
    }
    if (typeof AudioContext === 'undefined') return;
    const ctx = (this.ctx = new AudioContext({ latencyHint: 'interactive' }));
    const limiter = ctx.createDynamicsCompressor();
    limiter.threshold.value = -10;
    limiter.ratio.value = 8;
    limiter.connect(ctx.destination);
    this.master = ctx.createGain();
    this.master.connect(limiter);
    this.effects = ctx.createGain();
    this.effects.connect(this.master);
    this.music = ctx.createGain();
    this.music.connect(this.master);

    this.noise = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
    const data = this.noise.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;

    // Echo that only opens up inside the cave and tunnel.
    this.cave = ctx.createGain();
    this.cave.gain.value = 0;
    const delay = ctx.createDelay(1);
    delay.delayTime.value = 0.17;
    const back = ctx.createGain();
    back.gain.value = 0.45;
    this.effects.connect(this.cave).connect(delay);
    delay.connect(back).connect(delay);
    delay.connect(this.master);

    this.roll = this.loop('bandpass', 500, 0.6);
    this.skid = this.loop('bandpass', 2300, 3);
    this.jet = this.loop('lowpass', 1500, 0.8);
    this.band = new Music(ctx, this.music, this.noise);
    this.applyVolumes();
    loadSamples(ctx).then((made) => (this.samples = made), (e) => console.warn('Simpler sounds in use:', e));
    if (this.wanted) this.band.start(this.wanted === 'menu');
  }

  private loop(type: BiquadFilterType, frequency: number, q: number) {
    const ctx = this.ctx!;
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    src.loop = true;
    const filter = ctx.createBiquadFilter();
    filter.type = type;
    filter.frequency.value = frequency;
    filter.Q.value = q;
    const gain = ctx.createGain();
    gain.gain.value = 0;
    src.connect(filter).connect(gain).connect(this.effects);
    src.start();
    return { filter, gain };
  }

  private motor(): Motor {
    const ctx = this.ctx!;
    const low = ctx.createOscillator();
    const high = ctx.createOscillator();
    low.type = 'sawtooth';
    high.type = 'triangle';
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    const gain = ctx.createGain();
    gain.gain.value = 0;
    const pan = ctx.createStereoPanner();
    low.connect(filter);
    high.connect(filter);
    filter.connect(gain).connect(pan).connect(this.effects);
    low.start();
    high.start();
    return { low, high, filter, gain, pan };
  }

  private applyVolumes() {
    if (!this.ctx) return;
    const { volumeMaster, volumeMusic, volumeEffects } = this.settings.values;
    const now = this.ctx.currentTime;
    // Squared, so the slider feels even to the ear.
    this.master.gain.setTargetAtTime(this.muted || this.silenced ? 0 : volumeMaster ** 2, now, 0.03);
    this.music.gain.setTargetAtTime(volumeMusic ** 2 * 0.8, now, 0.03);
    this.effects.gain.setTargetAtTime(volumeEffects ** 2, now, 0.03);
  }

  silence(on: boolean) {
    this.silenced = on;
    this.applyVolumes();
  }

  toggleMute() {
    this.muted = !this.muted;
    this.applyVolumes();
    return this.muted;
  }

  playMusic(what: 'menu' | 'race' | null) {
    this.wanted = what;
    if (what) this.band?.start(what === 'menu');
    else this.band?.stop();
  }

  finalLap() {
    if (this.band) this.band.tempo = 1.09;
  }

  /** Quieten the running sounds, for menus and pauses. */
  hush() {
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    for (const { gain } of [...this.motors, this.roll, this.skid, this.jet]) gain.gain.setTargetAtTime(0, now, 0.06);
  }

  /** Once per frame while racing. */
  update(race: Race, me: number, camera: PerspectiveCamera, warning: Warning | null, indoors: number, dt: number) {
    const v = race.racers[me].vehicle;
    this.noticeMoments(v);
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    const to = (p: AudioParam, value: number, speed = 0.05) => p.setTargetAtTime(value, now, speed);
    race.racers.forEach((r, i) => {
      const m = (this.motors[i] ??= this.motor());
      const car = r.vehicle;
      const speed = clamp(Math.abs(car.forwardSpeed) / config.engine.maxSpeed, 0, 1.5);
      const load = car.throttle * (car.stunLeft > 0 ? 0 : 1);
      // An electric whine that climbs with speed; lifting off or flying lets it sing higher.
      const pitch = 62 + speed * 170 + load * 14 + (car.groundedWheels === 0 ? 38 : 0) + car.boost.power * 45;
      to(m.low.frequency, pitch * (1 + i * 0.013));
      to(m.high.frequency, pitch * 3.01);
      to(m.filter.frequency, 380 + speed * 1500 + load * 500);
      const { x, z } = car.current.position;
      const at = this.place(x, z, camera);
      to(m.gain.gain, ((r.out && race.knockout) || r.knockLeft > 0 ? 0 : i === me ? 0.1 : 0.075 * at.near) * (0.45 + 0.35 * load + 0.35 * speed));
      to(m.pan.pan, i === me ? 0 : at.pan);
    });
    const speed = clamp(v.speed / config.engine.maxSpeed, 0, 1.4);
    const down = v.groundedWheels / 4;
    const surface = ROLL[v.surface];
    to(this.roll.gain.gain, surface.volume * speed * down * (1.25 + v.cornering * 0.6));
    to(this.roll.filter.frequency, surface.tone * (0.6 + speed * 0.7));
    const slide = Math.max(clamp((Math.abs(v.slipAngle) - 0.12) / 0.5, 0, 1), v.driftAmount * 0.4) * down * clamp(speed * 2, 0, 1);
    // Tyres scrub in a hard turn, well before they slide.
    const scrub = Math.max(0, v.cornering - 0.45) * (v.surface === 'asphalt' || v.surface === 'metal' ? 0.13 : 0.06);
    to(this.skid.gain.gain, Math.max(slide * (v.surface === 'metal' ? 0.24 : 0.17), scrub));
    to(this.skid.filter.frequency, v.surface === 'metal' ? 3100 : 1500 + v.boost.level * 350);
    to(this.jet.gain.gain, v.boost.power * 0.42, 0.07);
    to(this.cave.gain, indoors * 0.55, 0.2);

    this.sinceBeep += dt;
    if (warning && warning.urgency > 0.3 && this.sinceBeep > lerp(0.62, 0.1, warning.urgency)) {
      this.sinceBeep = 0;
      this.tone(warning.item === 'drone' ? 980 : warning.item === 'emp' ? 560 : warning.item === 'disc' ? 1240 : 740, 0.06, 'square', 0.09);
    }
  }

  /** Things the player's own buggy did since the last frame. */
  private noticeMoments(v: Vehicle) {
    const s = this.seen;
    const wet = (v.surface === 'water' || v.surface === 'flood' || v.surface === 'lava') && v.groundedWheels > 0;
    if (v.landings !== s.landings && v.landingSpeed > 2.5) {
      const hard = clamp(v.landingSpeed / 14, 0.2, 1);
      this.thump(130, 0.16, 0.5 * hard);
      this.hiss(v.surface === 'metal' ? 1500 : 480, 0.2, 0.34 * hard);
    }
    if (v.hops !== s.hops) this.sweep(240, 520, 0.12, 'triangle', 0.24);
    if (v.boosts !== s.boosts) {
      this.sweep(160, 900, 0.34, 'sawtooth', 0.12);
      if (!this.sample('nitro', 0.34)) this.hiss(2400, 0.4, 0.3);
    }
    if (v.bumps !== s.bumps) {
      this.crack('wall', 0.4);
      this.thump(180, 0.12, 0.5, 0, WEIGHT_LAG);
    }
    if (wet && !s.wet && !this.sample('splash', 0.36)) this.hiss(1100, 0.45, 0.42);
    const level = Math.floor(v.boost.stored + 0.001);
    if (level > s.level) this.tone([0, 520, 660, 880][level] ?? 880, 0.14, 'triangle', 0.24);
    this.seen = { landings: v.landings, hops: v.hops, boosts: v.boosts, bumps: v.bumps, level, wet };
  }

  /** Forget the last race, so counters starting over make no noise. */
  forget(v: Vehicle) {
    this.seen = { landings: v.landings, hops: v.hops, boosts: v.boosts, bumps: v.bumps, level: Math.floor(v.boost.stored), wet: false };
  }

  handle(e: RaceEvent, me: number, camera: PerspectiveCamera, driver = 0) {
    if (!this.ctx) return;
    const mine = e.racer === me;
    if (e.type === 'count') return this.tone(440, 0.16, 'square', 0.16);
    if (e.type === 'go') return [880, 1108, 1318].forEach((f) => this.tone(f, 0.5, 'square', 0.09));
    if (e.type === 'lap') return mine ? [0, 5, 9].forEach((n, i) => this.tone(587 * 2 ** (n / 12), 0.14, 'triangle', 0.22, i * 0.08)) : undefined;
    if (e.type === 'finish') {
      if (mine) {
        [0, 4, 7, 12, 7, 12, 16].forEach((n, i) => this.tone(523 * 2 ** (n / 12), 0.22, 'triangle', 0.24, i * 0.11));
        this.bark(driver, 'cheer', 0.18, 0);
      }
      return;
    }
    const { near, pan } = this.place(e.x, e.z, camera);
    const v = mine ? 1 : near;
    if (v < 0.03) return;
    switch (e.type) {
      case 'pickup': if (mine && !this.sample('pickup', 0.26)) [0, 7, 12].forEach((n, i) => this.tone(740 * 2 ** (n / 12), 0.09, 'triangle', 0.2, i * 0.05)); break;
      case 'use':
        if (e.item === 'shield') this.sweep(300, 1200, 0.4, 'sine', 0.24 * v, pan);
        if (e.item === 'surge') {
          [0, 4, 7, 12, 16].forEach((n, i) => this.tone(523 * 2 ** (n / 12), 0.28, 'triangle', 0.22 * v, i * 0.045, pan));
          this.sweep(240, 1320, 0.55, 'sawtooth', 0.16 * v, pan);
          if (mine) this.bark(driver, 'hype', 0.18, pan);
        }
        if (e.item === 'frost') {
          this.sweep(960, 420, 0.22, 'triangle', 0.26 * v, pan);
          this.hiss(4800, 0.26, 0.22 * v, pan);
        }
        if (e.item === 'emp') this.sweep(90, 700, 0.7, 'sawtooth', 0.2 * v, pan);
        if (e.item === 'decoy') [0, 3, 0, 6].forEach((n, i) => this.tone(900 * 2 ** (n / 12), 0.05, 'square', 0.1 * v, i * 0.05, pan));
        if (e.item === 'mine') this.sweep(500, 180, 0.2, 'sine', 0.3 * v, pan);
        if (e.item === 'disc') {
          this.sweep(420, 1500, 0.16, 'triangle', 0.26 * v, pan);
          this.hiss(4200, 0.35, 0.28 * v, pan);
        }
        if (e.item === 'drone') this.sweep(220, 640, 0.5, 'square', 0.1 * v, pan);
        break;
      case 'pulse': this.sweep(1400, 60, 0.6, 'sawtooth', 0.32 * v, pan); this.hiss(3000, 0.5, 0.3 * v, pan); break;
      case 'bounce': this.sweep(320, 200, 0.1, 'sine', 0.22 * v, pan); break;
      case 'knock': {
        // Metal folding under a heavy thump, loud for the two it happened to, and a rising ring for whoever did it.
        const loud = mine || e.by === me ? 1 : v;
        this.crack('body', loud, pan);
        this.thump(58, 0.5, loud, pan);
        this.hiss(1300, 0.35, 0.5 * loud, pan, WEIGHT_LAG);
        this.sweep(mine ? 420 : 760, 60, mine ? 0.9 : 0.45, 'sawtooth', 0.2 * loud, pan, WEIGHT_LAG);
        if (e.by === me) {
          [0, 4, 7, 12].forEach((n, i) => this.tone(587 * 2 ** (n / 12), 0.16, 'triangle', 0.24, 0.08 + i * 0.06));
          this.bark(driver, 'cheer', 0.16, 0);
        } else if (mine) this.bark(driver, 'ouch', 0.18, 0);
        break;
      }
      case 'drop': this.sweep(520, 70, 0.7, 'sawtooth', 0.26 * Math.max(v, 0.5), pan); break;
      case 'dark': this.thump(60, 0.6, 0.9, 0); this.sweep(900, 40, 1.1, 'sawtooth', 0.16, 0); break;
      case 'snow': this.hiss(2400, 1.4, 0.42, 0); this.sweep(620, 180, 1.2, 'sine', 0.14, 0); break;
      case 'dodge':
        if (!mine) break;
        this.hiss(5200, 0.22, 0.22, pan);
        [0, 5, 12].forEach((n, i) => this.tone(660 * 2 ** (n / 12), 0.12, 'triangle', 0.2, i * 0.045, pan));
        this.bark(driver, 'hype', 0.14, pan);
        break;
      // The same two notes before every trick, wherever the boss is.
      case 'tell': [0, 1].forEach((i) => this.tone(i ? 392 : 523, 0.2, 'square', 0.1, i * 0.22)); break;
      case 'phase': this.thump(80, 0.5, 0.7, 0); this.sweep(180, 520, 0.7, 'sawtooth', 0.12, 0); break;
      case 'dive': this.sweep(1500, 420, 0.75, 'square', 0.13 * (mine ? 1 : v), pan); break;
      case 'blast':
        if (e.item === 'frost') {
          this.crack('frost', 0.85 * v, pan);
          this.hiss(4200, 0.55, 0.55 * v, pan, WEIGHT_LAG);
          [0, 7, 14].forEach((n, i) => this.tone(1180 * 2 ** (n / 12), 0.12, 'sine', 0.14 * v, i * 0.03, pan));
          break;
        }
        this.crack(e.item === 'drone' ? 'drone' : 'mine', 0.7 * v, pan);
        this.thump(90, 0.4, 0.95 * v, pan, WEIGHT_LAG);
        if (!this.sample('blast', 0.7 * v, pan, WEIGHT_LAG)) this.hiss(700, 0.55, 0.6 * v, pan, WEIGHT_LAG);
        break;
      case 'hit':
        if (e.item && e.item !== 'none' && e.item !== 'shield') this.crack(e.item === 'scrap' || e.item === 'fire' ? 'body' : e.item, 0.7 * v, pan);
        this.sweep(700, 110, 0.5, 'sawtooth', 0.22 * v, pan, WEIGHT_LAG);
        if (e.item !== 'emp') {
          this.thump(70, 0.35, 0.8 * v, pan, WEIGHT_LAG);
          this.hiss(1900, 0.3, 0.4 * v, pan, WEIGHT_LAG);
        } else this.sample('zap', 0.34 * v, pan, WEIGHT_LAG);
        if (mine) this.bark(driver, 'ouch', 0.16, 0);
        else if (e.by === me) this.bark(driver, 'hype', 0.14, 0);
        break;
      case 'clash': this.thump(240, 0.2, 0.5 * v, pan); [0, 7, 12].forEach((n, i) => this.tone(980 * 2 ** (n / 12), 0.16, 'triangle', 0.17 * v, i * 0.04, pan)); break;
      case 'block': [0, 7].forEach((n) => this.tone(1200 * 2 ** (n / 12), 0.3, 'sine', 0.2 * v, 0, pan)); break;
      case 'pop': this.sweep(1200, 300, 0.22, 'square', 0.1 * v, pan); break;
      case 'smash': {
        const size = e.size ?? 0;
        if (!size) this.sweep(520, 900, 0.14, 'triangle', 0.1 * v, pan); // someone jumping clear
        else {
          this.crack('body', (0.18 + size) * v, pan);
          // Bigger things break lower.
          if (!this.sample('crunch', (0.22 + size) * v, pan, 0, 1.25 - size * 2)) this.hiss(2600 - size * 5000, 0.14 + size, (0.2 + size) * v, pan);
          this.thump(230 - size * 400, 0.12 + size * 0.4, (0.2 + size * 1.6) * v, pan, WEIGHT_LAG);
        }
        break;
      }
      case 'bump': {
        const force = e.n ?? 5;
        const hard = clamp(force / 14, 0.15, 0.6) * v;
        // Nudges in a pack stay a soft thud.
        if (force >= 6) this.crack('body', 0.5 * Math.min(force / 14, 1) * v, pan);
        this.thump(150, 0.11, hard, pan, WEIGHT_LAG);
        break;
      }
    }
  }

  click() {
    this.tone(620, 0.05, 'triangle', 0.16);
  }

  /** Stylized character vocal chirp unique to each driver's pitch. */
  private bark(driver: number, mood: 'cheer' | 'hype' | 'ouch', volume: number, pan = 0) {
    if (!this.ctx) return;
    const base = [340, 440, 560, 490, 260, 420, 310, 285][driver % 8];
    const wave: OscillatorType = driver === 2 ? 'square' : 'triangle';
    if (mood === 'cheer') {
      this.sweep(base, base * 1.48, 0.11, wave, volume, pan, 0.02);
      this.sweep(base * 1.25, base * 1.85, 0.16, wave, volume, pan, 0.14);
    } else if (mood === 'hype') {
      this.sweep(base * 0.95, base * 1.55, 0.13, wave, volume, pan, 0.01);
    } else {
      this.sweep(base * 1.2, base * 0.62, 0.18, wave, volume, pan, 0.02);
    }
  }

  private place(x: number, z: number, camera: PerspectiveCamera) {
    const dx = x - camera.position.x;
    const dz = z - camera.position.z;
    const d = Math.hypot(dx, dz);
    const right = camera.matrixWorld.elements;
    return { near: 1 / (1 + (d / 16) ** 2), pan: clamp(((dx * right[0] + dz * right[2]) / Math.max(d, 6)) * 0.8, -1, 1) };
  }

  private send(source: AudioScheduledSourceNode, node: AudioNode, volume: number, length: number, delay: number, pan: number, attack = 0.008) {
    const ctx = this.ctx!;
    const t = ctx.currentTime + delay;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(Math.max(volume, 0.0002), t + attack);
    g.gain.exponentialRampToValueAtTime(0.0002, t + length);
    const p = ctx.createStereoPanner();
    p.pan.value = pan;
    node.connect(g).connect(p).connect(this.effects);
    source.start(t);
    source.stop(t + length + 0.02);
  }

  /** Returns false while it is still being made. `rate` is its pitch, which also varies a little each time. */
  private sample(name: SampleName, volume: number, pan = 0, delay = 0, rate = 1) {
    const buffer = this.samples.get(name);
    if (!this.ctx || !buffer) return false;
    const src = this.ctx.createBufferSource();
    src.buffer = buffer;
    src.playbackRate.value = Math.max(0.5, rate) * (0.94 + Math.random() * 0.12);
    const g = this.ctx.createGain();
    g.gain.value = volume;
    const p = this.ctx.createStereoPanner();
    p.pan.value = pan;
    src.connect(g).connect(p).connect(this.effects);
    src.start(this.ctx.currentTime + delay);
    return true;
  }

  private tone(frequency: number, length: number, type: OscillatorType, volume: number, delay = 0, pan = 0) {
    if (!this.ctx) return;
    const o = this.ctx.createOscillator();
    o.type = type;
    o.frequency.value = frequency;
    this.send(o, o, volume, length, delay, pan);
  }

  private sweep(from: number, to: number, length: number, type: OscillatorType, volume: number, pan = 0, delay = 0) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime + delay;
    const o = this.ctx.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(from, t);
    o.frequency.exponentialRampToValueAtTime(to, t + length);
    this.send(o, o, volume, length, delay, pan);
  }

  private thump(frequency: number, length: number, volume: number, pan = 0, delay = 0) {
    if (!this.ctx) return;
    const at = this.ctx.currentTime + delay;
    const playing = at - this.lastThump.at < THUMP_GAP ? this.lastThump.volume : 0;
    if (volume <= playing) return;
    this.lastThump = { at, volume };
    // Only what a harder hit adds, so the sum is as loud as the hardest one alone.
    this.sweep(frequency, frequency * 0.35, length, 'sine', volume - playing, pan, delay);
  }

  /** Short and bright, on the very frame of the hit. It is over before the thump is at full weight. */
  private crack(what: keyof typeof CRACK, volume: number, pan = 0) {
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    if (now - this.lastCrack.at < CRACK_GAP && volume <= this.lastCrack.volume) return;
    this.lastCrack = { at: now, volume };
    const { snap, ring } = CRACK[what];
    const src = this.ctx.createBufferSource();
    src.buffer = this.noise;
    const f = this.ctx.createBiquadFilter();
    f.type = 'highpass';
    f.frequency.value = snap;
    src.connect(f);
    this.send(src, f, volume, 0.04, 0, pan, 0.001);
    if (!ring) return;
    const o = this.ctx.createOscillator();
    o.type = 'triangle';
    o.frequency.value = ring;
    this.send(o, o, volume * 0.35, 0.09, 0, pan, 0.001);
  }

  private hiss(frequency: number, length: number, volume: number, pan = 0, delay = 0) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime + delay;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noise;
    src.loop = true;
    const f = this.ctx.createBiquadFilter();
    f.type = 'bandpass';
    f.Q.value = 0.6;
    f.frequency.setValueAtTime(frequency, t);
    f.frequency.exponentialRampToValueAtTime(Math.max(80, frequency * 0.45), t + length);
    src.connect(f);
    this.send(src, f, volume, length, delay, pan);
  }
}
