import type { ChromaticAberrationEffect, DepthOfFieldEffect, EffectPass, ShockWaveEffect } from 'postprocessing';
import { HalfFloatType, LinearFilter, Vector3, WebGLRenderTarget, type PerspectiveCamera, type WebGLRenderer } from 'three';

/** One lens effect, drawn only while there is something to see. */
interface Step {
  pass: EffectPass;
  active: () => boolean;
  sized: boolean;
}

/**
 * Lens effects from the Postprocessing library, between the finished scene and its grading: a shallow focus on
 * the parked or finished car, ripples of air from blasts, and colour fringes under boost. Racing along with none
 * of these going on, it draws nothing at all.
 */
export class Cinema {
  /** What to focus on, or null for everything sharp. */
  readonly subject = new Vector3();
  focused = false;
  /** Extra fringing from boost, 0 to 1. */
  rush = 0;
  /** Draw every effect once, so their shaders are built behind the loading screen. */
  warm = false;
  private jolt = 0;
  private blur = 0;
  private spare: WebGLRenderTarget[] = [];
  private steps: Step[];
  private size = { width: 2, height: 2 };
  private last = 0;

  static async open(renderer: WebGLRenderer, camera: PerspectiveCamera) {
    const lib = await import('postprocessing');
    const focus = new lib.DepthOfFieldEffect(camera, { focusRange: 20, bokehScale: 0, resolutionScale: 0.5 });
    const ripple = new lib.ShockWaveEffect(camera, new Vector3(), { speed: 1.5, maxRadius: 0.55, waveSize: 0.24, amplitude: 0.045 });
    const fringe = new lib.ChromaticAberrationEffect({ radialModulation: true, modulationOffset: 0.18 });
    return new Cinema(renderer, focus, ripple, fringe, [focus, ripple, fringe].map((effect) => new lib.EffectPass(camera, effect)));
  }

  private constructor(private renderer: WebGLRenderer, private focus: DepthOfFieldEffect, private ripple: ShockWaveEffect, private fringe: ChromaticAberrationEffect, passes: EffectPass[]) {
    for (const pass of passes) pass.initialize(renderer, false, HalfFloatType);
    // `active` is there on the effect, but left out of its types.
    const rippling = ripple as unknown as { active: boolean };
    const active = [() => this.blur > 0.02, () => rippling.active, () => this.strength > 0.0002];
    this.steps = passes.map((pass, i) => ({ pass, active: active[i], sized: false }));
    focus.target = this.subject;
  }

  /** A blast at a point in the world. */
  blast(at: { x: number; y: number; z: number }, power = 1) {
    this.ripple.position.set(at.x, at.y, at.z);
    this.ripple.amplitude = 0.045 * power;
    this.ripple.explode();
  }

  /** The player was hit. */
  knock(power: number) {
    this.jolt = Math.max(this.jolt, power);
  }

  private get strength() {
    return this.rush * 0.0022 + this.jolt * 0.0075;
  }

  setSize(width: number, height: number) {
    this.size = { width, height };
    for (const target of this.spare) target.dispose();
    this.spare = [];
    for (const step of this.steps) step.sized = false;
  }

  /** Returns the picture to go on with: `source` itself when there is nothing to do. */
  render(camera: PerspectiveCamera, source: WebGLRenderTarget, time: number): WebGLRenderTarget {
    const dt = Math.min(0.1, Math.max(0, time - this.last));
    this.last = time;
    this.jolt *= Math.exp(-4.5 * dt);
    this.blur += ((this.focused ? 1 : 0) - this.blur) * (1 - Math.exp(-4 * dt));
    this.focus.bokehScale = this.blur * 2.4;
    this.fringe.offset.set(this.strength, this.strength * 0.6);
    let from = source;
    this.steps.forEach((step) => {
      if (!this.warm && !step.active()) {
        // Focus keeps eight pictures of its own; hand that memory back while racing.
        if (step.sized) step.pass.setSize(2, 2);
        step.sized = false;
        return;
      }
      if (!step.sized) step.pass.setSize(this.size.width, this.size.height);
      step.sized = true;
      step.pass.mainCamera = camera;
      step.pass.setDepthTexture(source.depthTexture!);
      const to = this.target(from === this.spare[0] ? 1 : 0);
      step.pass.render(this.renderer, from, to, dt);
      from = to;
    });
    return from;
  }

  private target(i: number) {
    return (this.spare[i] ??= new WebGLRenderTarget(this.size.width, this.size.height, { type: HalfFloatType, minFilter: LinearFilter, magFilter: LinearFilter, depthBuffer: false }));
  }

  dispose() {
    for (const { pass } of this.steps) pass.dispose();
    for (const target of this.spare) target.dispose();
    this.spare = [];
  }
}
