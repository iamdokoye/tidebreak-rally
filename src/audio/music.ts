/**
 * "Coral Run", written for this game: twangy surf lead over an electronic beat.
 * Everything is synthesised, and scheduled a little ahead of the audio clock.
 */
const BPM = 156;
/** Semitones above E2, one per eighth note, `null` is a rest. Four sections of four bars. */
const R = null;
const LEAD: (number | null)[][] = [
  // Verse: a low, muttering run that keeps climbing back up to the fifth.
  [12, 12, 15, 12, 19, 17, 15, 14, 12, 12, 15, 12, 10, R, 10, 11, 12, 12, 15, 12, 19, 17, 20, 19, 17, 15, 14, 10, 12, R, R, R],
  // Lift: the same shape a fourth up, answering itself.
  [17, 17, 20, 17, 24, 22, 20, 19, 17, R, 15, R, 14, R, 15, 17, 19, 19, 22, 19, 26, 24, 22, 20, 19, 18, 19, R, 23, R, R, R],
  // Chorus: long bright notes over the beach.
  [24, R, R, 22, R, 19, R, R, 20, R, R, 19, R, 15, R, R, 22, R, R, 20, R, 17, R, 19, 20, 19, 17, 15, 14, R, 11, R],
  // Turnaround: a tumbling harmonic-minor fall.
  [24, 23, 24, 20, 23, 20, 19, 17, 20, 19, 20, 16, 19, 16, 15, 12, 15, 14, 15, 11, 14, 11, 8, 7, 12, R, 12, R, 12, R, R, R],
];
/** Chord root per bar, in semitones above E1, and whether it is minor. */
const CHORDS: [number, boolean][][] = [
  [[0, true], [0, true], [8, false], [10, false]],
  [[5, true], [5, true], [0, true], [7, false]],
  [[8, false], [10, false], [0, true], [7, false]],
  [[0, true], [5, true], [7, false], [0, true]],
];
const ORDER = [0, 0, 1, 2, 0, 1, 2, 3];

const hz = (semitones: number, base = 82.407) => base * 2 ** (semitones / 12);

export class Music {
  private playing = false;
  private step = 0;
  private nextTime = 0;
  private timer = 0;
  private pluck: AudioBuffer;
  private echo: DelayNode;
  /** 1 is normal speed; the last lap pushes it up. */
  tempo = 1;
  /** Menus get the backing only. */
  calm = false;

  constructor(private ctx: AudioContext, private out: AudioNode, private noise: AudioBuffer) {
    this.pluck = this.makePluck();
    // Slapback echo: the wet sound of surf guitar.
    this.echo = ctx.createDelay(1);
    this.echo.delayTime.value = 0.135;
    const feedback = ctx.createGain();
    feedback.gain.value = 0.34;
    const wet = ctx.createGain();
    wet.gain.value = 0.5;
    this.echo.connect(feedback).connect(this.echo);
    this.echo.connect(wet).connect(out);
  }

  /** One plucked string at E3, by feeding noise round a short loop. Other notes play it faster or slower. */
  private makePluck() {
    const { sampleRate } = this.ctx;
    const buffer = this.ctx.createBuffer(1, sampleRate, sampleRate);
    const d = buffer.getChannelData(0);
    const period = Math.round(sampleRate / 164.81);
    const loop = Float32Array.from({ length: period }, () => Math.random() * 2 - 1);
    for (let i = 0; i < d.length; i++) {
      const k = i % period;
      const v = loop[k];
      loop[k] = (v * 0.52 + loop[(k + 1) % period] * 0.48) * 0.9975;
      d[i] = Math.tanh(v * 1.6) * Math.min(1, (d.length - i) / 2000);
    }
    return buffer;
  }

  start(calm: boolean) {
    this.calm = calm;
    this.tempo = 1;
    this.step = 0;
    this.nextTime = this.ctx.currentTime + 0.08;
    if (this.playing) return;
    this.playing = true;
    this.timer = window.setInterval(() => this.schedule(), 60);
  }

  stop() {
    this.playing = false;
    clearInterval(this.timer);
  }

  private schedule() {
    const { currentTime } = this.ctx;
    if (this.nextTime < currentTime - 0.3) this.nextTime = currentTime + 0.05; // back from a hidden tab
    while (this.nextTime < currentTime + 0.22) {
      this.play(this.step, this.nextTime);
      this.nextTime += 30 / (BPM * this.tempo) / 2;
      this.step++;
    }
  }

  /** One sixteenth note. */
  private play(step: number, t: number) {
    const inBar = step % 16;
    const bar = Math.floor(step / 16);
    const section = ORDER[Math.floor(bar / 4) % ORDER.length];
    const [root, minor] = CHORDS[section][bar % 4];
    const full = !this.calm;

    if (full) {
      if (inBar === 0 || inBar === 8 || (inBar === 10 && bar % 2)) this.kick(t);
      if (inBar === 4 || inBar === 12 || (inBar === 7 && bar % 4 === 3)) this.hit(t, 1900, 0.16, 0.34);
      if (bar % 8 === 7 && inBar >= 10) this.hit(t, 700 - inBar * 20, 0.12, 0.22); // tom-like roll into the next section
    }
    if (inBar % 2 === 0) this.hit(t, 8200, inBar % 4 === 2 ? 0.07 : 0.025, full ? 0.1 : 0.05);

    // Bass bounces between root, fifth and octave.
    if (inBar % 2 === 0) this.tone(t, hz(root + [0, 0, 12, 0, 7, 0, 12, 10][inBar / 2], 41.2), 0.13, 'sawtooth', full ? 0.26 : 0.16, 420);
    // Off-beat stabs.
    if (inBar === 4 || inBar === 12 || inBar === 14) {
      for (const n of [0, minor ? 3 : 4, 7]) this.tone(t, hz(root + n + 24, 41.2), 0.1, 'square', 0.032, 1900);
    }
    // High glassy arpeggio in the chorus.
    if (section === 2 && full) this.tone(t, hz(root + [0, 7, 12, minor ? 15 : 16][step % 4] + 36, 41.2), 0.07, 'triangle', 0.05, 6000);

    const note = LEAD[section][(bar % 4) * 8 + Math.floor(inBar / 2)];
    if (note === null || (this.calm && section !== 2)) return;
    // Double-picked in the busy sections, held in the chorus.
    const picked = section !== 2;
    if (!picked && inBar % 2) return;
    this.string(t, note, picked ? (inBar % 2 ? 0.17 : 0.26) : 0.34, picked ? 0.16 : 0.75);
  }

  private string(t: number, note: number, volume: number, length: number) {
    const src = this.ctx.createBufferSource();
    src.buffer = this.pluck;
    src.playbackRate.value = 2 ** ((note - 12) / 12);
    if (length > 0.4) {
      // Whammy-bar shimmer on held notes.
      src.detune.setValueAtTime(0, t);
      for (let k = 1; k < 7; k++) src.detune.linearRampToValueAtTime(k % 2 ? 24 : -24, t + 0.12 + k * 0.085);
    }
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(volume, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + length);
    src.connect(g);
    g.connect(this.out);
    g.connect(this.echo);
    src.start(t);
    src.stop(t + length + 0.05);
  }

  private tone(t: number, frequency: number, length: number, type: OscillatorType, volume: number, cutoff: number) {
    const o = this.ctx.createOscillator();
    const f = this.ctx.createBiquadFilter();
    const g = this.ctx.createGain();
    o.type = type;
    o.frequency.value = frequency;
    f.type = 'lowpass';
    f.frequency.setValueAtTime(cutoff * 2, t);
    f.frequency.exponentialRampToValueAtTime(cutoff, t + length);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(volume, t + 0.006);
    g.gain.exponentialRampToValueAtTime(0.0008, t + length + 0.05);
    o.connect(f).connect(g).connect(this.out);
    o.start(t);
    o.stop(t + length + 0.07);
  }

  private kick(t: number) {
    const o = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    o.frequency.setValueAtTime(150, t);
    o.frequency.exponentialRampToValueAtTime(44, t + 0.11);
    g.gain.setValueAtTime(0.6, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.2);
    o.connect(g).connect(this.out);
    o.start(t);
    o.stop(t + 0.22);
  }

  private hit(t: number, frequency: number, length: number, volume: number) {
    const src = this.ctx.createBufferSource();
    const f = this.ctx.createBiquadFilter();
    const g = this.ctx.createGain();
    src.buffer = this.noise;
    f.type = frequency > 5000 ? 'highpass' : 'bandpass';
    f.frequency.value = frequency;
    f.Q.value = 0.7;
    g.gain.setValueAtTime(volume, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + length);
    src.connect(f).connect(g).connect(this.out);
    src.start(t, Math.random() * 0.7);
    src.stop(t + length + 0.02);
  }
}
