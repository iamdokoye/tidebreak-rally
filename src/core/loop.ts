import { dimensions } from '../config';

/**
 * Runs `step` at a fixed rate and `render` once per display frame.
 * `alpha` is how far the display is between the last two physics steps.
 * While the page is out of sight the display stops; if `keepGoing` says so, steps carry on from a worker's timer.
 */
export function startLoop(
  step: (dt: number) => void,
  render: (alpha: number, frameDt: number, realDt: number) => void,
  timeScale = () => 1,
  keepGoing = () => false,
) {
  const dt = dimensions.timestep;
  let last = performance.now();
  let accumulator = 0;
  let lastFrame = last;

  const run = (now: number, most: number) => {
    const realDt = Math.max(0, now - last) / 1000;
    // After a stall (tab hidden, long GC) drop the lost time instead of racing to catch up.
    const frameDt = Math.min(realDt, most);
    last = Math.max(last, now);
    accumulator += frameDt * timeScale();
    while (accumulator >= dt) {
      step(dt);
      accumulator -= dt;
    }
    return { frameDt, realDt };
  };
  const frame = (now: number) => {
    lastFrame = performance.now();
    const { frameDt, realDt } = run(now, dt * dimensions.maxStepsPerFrame);
    render(accumulator / dt, frameDt, realDt);
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);

  // Page timers slow to once a second in hidden tabs. Worker timers do not.
  const url = URL.createObjectURL(new Blob(['setInterval(() => postMessage(0), 40)'], { type: 'text/javascript' }));
  const clock = new Worker(url);
  clock.onmessage = () => {
    // Covered windows slow down too, without counting as hidden.
    if (performance.now() - lastFrame > 150 && keepGoing()) run(performance.now(), 0.5);
  };
}
