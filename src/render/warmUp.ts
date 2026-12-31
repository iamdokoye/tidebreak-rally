import type { InstancedMesh, Object3D } from 'three';
import type { Track } from '../track/track';
import type { RaceView } from './raceView';
import type { Scenery } from './scenery';
import type { Stage } from './stage';

/** The next frame, or soon after when the tab is hidden and frames have stopped. */
export const nextFrame = () =>
  new Promise<void>((resolve) => {
    const timer = setTimeout(resolve, 120);
    requestAnimationFrame(() => (clearTimeout(timer), resolve()));
  });

/**
 * Browsers build shaders and upload models the first time each is drawn, which
 * is what makes a game stutter early on. So draw everything once behind the
 * loading screen, including what is normally hidden: flames, shields, mines, drones.
 */
export async function warmUp(stage: Stage, scenery: Scenery, view: RaceView, track: Track, spots: number, progress: (share: number) => void) {
  const { camera } = view.chase;
  stage.mirror.strength = 1;
  progress(0.05);
  await nextFrame();
  await stage.compile(camera);
  progress(0.45);
  await nextFrame();

  const changed: { o: Object3D; visible: boolean; culled: boolean; count: number }[] = [];
  stage.scene.traverse((o) => {
    changed.push({ o, visible: o.visible, culled: o.frustumCulled, count: (o as InstancedMesh).count });
    o.visible = true;
    o.frustumCulled = false;
    if ((o as InstancedMesh).isInstancedMesh) (o as InstancedMesh).count = Math.max(1, (o as InstancedMesh).count);
  });
  const { cinema } = stage.pipeline;
  if (cinema) cinema.warm = true;
  stage.render(camera, 0);
  if (cinema) cinema.warm = false;
  for (const { o, visible, culled, count } of changed) {
    o.visible = visible;
    o.frustumCulled = culled;
    if ((o as InstancedMesh).isInstancedMesh) (o as InstancedMesh).count = count;
  }
  stage.finish();
  progress(0.7);
  await nextFrame();

  // Then a look at each part of the lap, as the race will see it.
  const { position, quaternion } = camera;
  const back = { p: position.clone(), q: quaternion.clone() };
  for (let i = 0; i < spots; i++) {
    lookFrom(track, view, (i / spots) * track.length);
    scenery.update(0, 1, camera, [], []);
    stage.focusShadows(camera.position);
    stage.render(camera, 0);
    stage.finish();
    progress(0.7 + (0.3 * (i + 1)) / spots);
    await nextFrame();
  }
  position.copy(back.p);
  quaternion.copy(back.q);
  camera.updateMatrixWorld();
}

function lookFrom(track: Track, view: RaceView, s: number) {
  const { camera } = view.chase;
  const at = track.poseAt(s);
  const to = track.poseAt(s + 25);
  camera.position.set(at.x, at.y + 3, at.z);
  camera.lookAt(to.x, to.y + 1, to.z);
  camera.updateMatrixWorld();
}

/**
 * Real milliseconds per frame, averaged over the busiest views. Waits for the graphics chip, not just the processor.
 * Other programs sharing the chip only ever add time, so each view counts its quickest frame.
 */
export async function timeFrames(stage: Stage, scenery: Scenery, view: RaceView, track: Track) {
  const { camera } = view.chase;
  // With reflections, or a level could be picked that only keeps up away from water.
  stage.mirror.strength = 1;
  const views = [track.length - 60, 380, 980];
  let total = 0;
  for (const s of views) {
    lookFrom(track, view, s);
    scenery.update(0, 1, camera, [], []);
    stage.focusShadows(camera.position);
    let best = Infinity;
    // The first is thrown away: it may still be building something. A chip that was idle also takes a while to reach full speed.
    const until = performance.now() + 250;
    for (let i = 0; i < 4 || (i < 12 && performance.now() < until); i++) {
      const start = performance.now();
      // Three at a time: the processor prepares one frame while the graphics chip draws the last, as in a race.
      for (let k = 0; k < 3; k++) stage.render(camera, i);
      stage.finish();
      if (i > 0) best = Math.min(best, (performance.now() - start) / 3);
    }
    total += best;
    await nextFrame();
  }
  return total / views.length;
}
