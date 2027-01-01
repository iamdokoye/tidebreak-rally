/**
 * Every tuning value in the game lives here.
 *
 * Each entry is t(default, min, max, label). `config` holds the live numbers
 * the game reads; the debug panel builds its sliders from `spec`.
 *
 * Units: metres, seconds, radians unless the label says otherwise. Forces are
 * per unit of mass (accelerations), so there is no separate mass to balance.
 */
interface Tunable {
  value: number;
  min: number;
  max: number;
  label: string;
}

const t = (value: number, min: number, max: number, label: string): Tunable => ({ value, min, max, label });

export const spec = {
  engine: {
    maxSpeed: t(45, 10, 80, 'Top speed (m/s)'),
    accel: t(20.5, 4, 50, 'Acceleration'),
    brake: t(46, 5, 90, 'Brake strength'),
    reverseSpeed: t(11, 2, 20, 'Reverse speed (m/s)'),
    coastDrag: t(6, 0, 20, 'Coasting slowdown'),
    response: t(90, 30, 800, 'How fast push and brakes build up'),
  },
  steering: {
    yawLow: t(2.3, 0.5, 5, 'Turn rate, slow (rad/s)'),
    yawHigh: t(1.2, 0.2, 3, 'Turn rate, top speed (rad/s)'),
    fullSteerSpeed: t(7, 1, 20, 'Speed for full turn rate'),
    sharpLow: t(12, 1, 25, 'Turn-in sharpness, slow'),
    sharpHigh: t(7.5, 1, 25, 'Turn-in sharpness, top speed'),
    pastLimit: t(1.12, 1, 2, 'Nose turns past what the tyres hold (x)'),
    inputRise: t(6.5, 1, 20, 'Key press ramp-up'),
    inputReturn: t(13, 1, 20, 'Key release return'),
  },
  grip: {
    lateral: t(20, 1, 30, 'Side grip'),
    limit: t(75, 20, 120, 'Most the tyres can hold'),
    speedKeep: t(0.45, 0, 1, 'Speed kept in turns'),
  },
  drift: {
    minSpeed: t(11, 2, 25, 'Min speed to drift'),
    hold: t(41, 15, 90, 'Tyre force when sliding'),
    peak: t(0.42, 0.1, 1, 'Slide angle for full force (rad)'),
    angle: t(0.76, 0.1, 1, 'Drift angle at full steer (rad)'),
    rest: t(0.72, 0, 1, 'Angle held with the wheel centred (share)'),
    out: t(0.6, 0.2, 0.9, 'Steering out that straightens the car (share)'),
    line: t(0.55, 0, 1, 'Steering tightens the line (x)'),
    wheelRate: t(5, 0.5, 20, 'Steering speed in a drift'),
    wheelReturn: t(4, 0.2, 20, 'Wheel centres in a drift'),
    swing: t(5.6, 2, 12, 'How eagerly the tail swings'),
    settle: t(1.05, 0.2, 1.5, 'How soon the swing settles'),
    swingForce: t(12, 3, 40, 'Most turning force on the body'),
    pivot: t(0.8, 0, 1, 'Tail swings, front holds the line'),
    transfer: t(1.6, 0, 3, 'Weight shift moves the tail'),
    catch: t(1.5, 0.5, 3, 'Tail is caught on exit (x)'),
    straighten: t(0.9, 0, 1, 'Nose follows travel on exit'),
    cancelAngle: t(0.1, 0, 0.4, 'Slide is over below (rad)'),
    speedKeep: t(0.9, 0, 1, 'Speed kept in drift'),
    enterRate: t(8, 1, 20, 'Tyres let go'),
    exitRate: t(6, 1, 20, 'Tyres bite again'),
  },
  /** What a car pays for a stat below the All-Rounder's, in full at the bottom of the bar. */
  weak: {
    pull: t(1.6, 0, 1.9, 'Slow car: the last of its speed comes slowly'),
    turnIn: t(0.25, 0, 0.9, 'Loose car: turns in late'),
    swingOn: t(0.55, 0, 0.95, 'Loose car: goes on turning after the wheel is let go'),
    hold: t(0.24, 0, 0.9, 'Loose car: runs wide'),
    settle: t(0.4, 0, 0.95, 'Bad drifter: the tail keeps swinging'),
    wander: t(0.4, 0, 1, 'Bad drifter: the angle wanders (rad)'),
    slide: t(0.3, 0, 0.9, 'Bad drifter: slides wide'),
    scrub: t(0.66, 0, 2, 'Bad drifter: loses speed in a slide'),
    fill: t(0.6, 0, 1, 'Bad drifter: slides fill less of the tank'),
    crash: t(0.45, 0, 0.9, 'Light car: speed lost hitting a car twice its weight'),
  },
  hop: {
    strength: t(10.3, 0, 14, 'Hop strength'),
    gravity: t(1, 0.4, 1, 'Gravity during a hop (x)'),
    turn: t(1.2, 0, 3, 'Turning during a hop (rad/s)'),
    reward: t(0.35, 0, 1.5, 'Boost for hopping an attack (thirds)'),
    airFree: t(0.55, 0, 2, 'Extra air time before it counts (s)'),
    tilt: t(0.2, 0, 0.6, 'Nose lift and dip (rad)'),
    cameraFollow: t(0.3, 0, 1, 'How much the camera rises too'),
  },
  boost: {
    fillTime: t(1.7, 0.4, 8, 'Drift time per third of the tank (s)'),
    angleBonus: t(0.9, 0, 2, 'Faster fill at wide angle'),
    airFill: t(0.45, 0, 2, 'Meter gained per second of air'),
    airFree: t(0.35, 0, 1, 'Air time before it counts (s)'),
    lavaDrain: t(1.6, 0, 6, 'Lava drains the tank by (/s)'),
    tankTime: t(4.4, 1, 12, 'Full tank lasts (s)'),
    minimum: t(0.08, 0, 0.5, 'Tank needed to light it (share)'),
    riseTime: t(0.7, 0.05, 2, 'Boost builds up over (s)'),
    fadeTime: t(1.3, 0.05, 3, 'Boost fades out over (s)'),
    padTime: t(0.9, 0.1, 3, 'Boost pad length (s)'),
    speed: t(1.32, 1, 2, 'Top speed while boosting (x)'),
    accel: t(30, 0, 90, 'Extra push while boosting'),
  },
  surfaces: {
    deepSpeed: t(0.68, 0.2, 1, 'Deep sand: top speed (x)'),
    deepGrip: t(0.8, 0.2, 1.5, 'Deep sand: grip (x)'),
    wetSpeed: t(0.98, 0.2, 1.3, 'Wet sand: top speed (x)'),
    wetGrip: t(0.5, 0.1, 1.5, 'Wet sand: grip (x)'),
    waterSpeed: t(0.78, 0.2, 1, 'Shallow water: top speed (x)'),
    floodSpeed: t(0.38, 0.2, 1, 'High tide: top speed (x)'),
    lavaSpeed: t(0.42, 0.2, 1, 'Lava: top speed (x)'),
    waterGrip: t(0.7, 0.1, 1.5, 'Shallow water: grip (x)'),
    metalSpeed: t(1.1, 0.5, 1.5, 'Boardwalk: top speed (x)'),
    metalGrip: t(1.05, 0.2, 1.5, 'Boardwalk: grip (x)'),
    asphaltSpeed: t(1.05, 0.5, 1.5, 'Asphalt: top speed (x)'),
    asphaltGrip: t(1.12, 0.2, 1.5, 'Asphalt: grip (x)'),
    iceSpeed: t(1.06, 0.5, 1.5, 'Ice: top speed (x)'),
    iceGrip: t(0.28, 0.08, 1.2, 'Ice: grip (x)'),
  },
  suspension: {
    stiffness: t(30, 10, 120, 'Spring stiffness'),
    damping: t(3.4, 0.5, 10, 'Damping'),
    restLength: t(0.62, 0.2, 0.8, 'Spring length'),
    travel: t(0.5, 0.1, 0.7, 'Travel before bump stop'),
    bumpStop: t(6, 1, 12, 'Bump stop hardness (x)'),
    bodyLean: t(0.68, 0, 1.5, 'Body roll'),
    rollGuard: t(70, 0, 200, 'Tip-over resistance'),
    squash: t(0.5, 0, 3, 'Landing squash'),
    squashSpeed: t(17, 5, 40, 'Squash bounce speed'),
  },
  air: {
    gravity: t(26, 8, 45, 'Gravity'),
    selfLevel: t(14, 0, 40, 'Self-levelling'),
    noseFollow: t(0.55, 0, 1, 'Nose follows arc'),
    damping: t(4, 0, 12, 'Tumble damping'),
    levelTime: t(0.5, 0, 1.5, 'Level out before landing (s)'),
    yawControl: t(0.8, 0, 3, 'Turning in air (rad/s)'),
    push: t(5, 0, 20, 'Sideways steer in air'),
  },
  reset: {
    delay: t(2, 0.5, 6, 'Auto reset after (s)'),
    margin: t(11, 0, 30, 'Allowed past track edge (m)'),
    depth: t(1.3, 0.6, 4, 'Water depth that respawns'),
  },
  race: {
    itemRespawn: t(3, 1, 15, 'Item capsule returns (s)'),
    spinTime: t(1.2, 0.3, 3, 'Spin-out length (s)'),
    empTime: t(1.5, 0.3, 4, 'EMP power cut (s)'),
    shieldTime: t(7, 1, 20, 'Shield length (s)'),
    surgeTime: t(5.5, 1, 12, 'Tide surge length (s)'),
    frostTime: t(1.4, 0.3, 4, 'Frost bomb chill (s)'),
    immuneTime: t(2, 0, 5, 'Safe after a hit (s)'),
    reload: t(0.3, 0, 2, 'Pause between items (s)'),
  },
  knockout: {
    leap: t(1.15, 0.8, 1.6, 'Hop strength where cars can be knocked out (x)'),
    reach: t(3.2, 0, 10, 'Predicted landing reach for warnings and computers (m)'),
    settle: t(10, 0, 30, 'Computers: first jumps are spread over (s)'),
    rest: t(10, 0, 30, 'Computers: between jumps (s)'),
    dodge: t(0.4, 0, 1, 'Computers get out from under a jump (x their dodging)'),
    bounce: t(8.5, 0, 16, 'Bounce off a flattened car (m/s)'),
    reward: t(1, 0, 3, 'Boost for a knockout (thirds)'),
    respawn: t(3, 1, 10, 'A flattened car is back after (s)'),
    grace: t(5, 0, 20, 'Nobody can be knocked out for the first (s)'),
  },
  hits: {
    mineUp: t(10, 0, 20, 'Mine: thrown up (m/s)'),
    minePush: t(8, 0, 25, 'Mine: thrown clear (m/s)'),
    droneUp: t(6.5, 0, 20, 'Drone: thrown up (m/s)'),
    dronePush: t(6, 0, 25, 'Drone: thrown clear (m/s)'),
    discUp: t(2.5, 0, 12, 'Disc: thrown up (m/s)'),
    discPush: t(12, 0, 25, 'Disc: shoved sideways (m/s)'),
    discTime: t(0.8, 0.2, 3, 'Disc: out of control (s)'),
    slide: t(0.22, 0, 1, 'Side grip after a hit (x)'),
    ram: t(1.7, 1, 4, 'Shove when boosting into someone (x)'),
    slowTime: t(0.3, 0, 1, 'Slow motion on a big hit (s)'),
    slowSpeed: t(0.3, 0.1, 1, 'Slow motion speed (x)'),
  },
  aiEasy: {
    pace: t(0.86, 0.5, 1.3, 'Top speed (x)'),
    corners: t(0.82, 0.5, 1.5, 'Corner speed (x)'),
    catchUp: t(0.09, 0, 0.3, 'Waits and catches up (x)'),
    charge: t(0.1, 0, 1, 'Meter gained in corners (per s)'),
    drifts: t(0.2, 0, 1, 'Chance to drift a corner'),
    dodge: t(0.12, 0, 1, 'Chance to hop an attack'),
    pounce: t(0.2, 0, 1, 'Chance to jump on a car in reach'),
    aim: t(0.2, 0, 1, 'Checks a shot before firing'),
    itemWait: t(10, 0, 15, 'Holds items up to (s)'),
    wander: t(0.5, 0, 1, 'Weaves across the road'),
    cuts: t(0, 0, 1, 'Chance to take a shortcut'),
  },
  aiMedium: {
    pace: t(0.96, 0.5, 1.3, 'Top speed (x)'),
    corners: t(1, 0.5, 1.5, 'Corner speed (x)'),
    catchUp: t(0.07, 0, 0.3, 'Waits and catches up (x)'),
    charge: t(0.3, 0, 1, 'Meter gained in corners (per s)'),
    drifts: t(0.6, 0, 1, 'Chance to drift a corner'),
    dodge: t(0.4, 0, 1, 'Chance to hop an attack'),
    pounce: t(0.45, 0, 1, 'Chance to jump on a car in reach'),
    aim: t(0.5, 0, 1, 'Checks a shot before firing'),
    itemWait: t(8, 0, 15, 'Holds items up to (s)'),
    wander: t(0.42, 0, 1, 'Weaves across the road'),
    cuts: t(0, 0, 1, 'Chance to take a shortcut'),
  },
  aiHard: {
    pace: t(1.02, 0.5, 1.3, 'Top speed (x)'),
    corners: t(1.12, 0.5, 1.5, 'Corner speed (x)'),
    catchUp: t(0.04, 0, 0.3, 'Waits and catches up (x)'),
    charge: t(0.42, 0, 1, 'Meter gained in corners (per s)'),
    drifts: t(0.9, 0, 1, 'Chance to drift a corner'),
    dodge: t(0.75, 0, 1, 'Chance to hop an attack'),
    pounce: t(0.8, 0, 1, 'Chance to jump on a car in reach'),
    aim: t(0.9, 0, 1, 'Checks a shot before firing'),
    itemWait: t(4, 0, 15, 'Holds items up to (s)'),
    wander: t(0.25, 0, 1, 'Weaves across the road'),
    cuts: t(0.7, 0, 1, 'Chance to take a shortcut'),
  },
  camera: {
    distance: t(6.1, 3, 16, 'Distance'),
    height: t(2.75, 1, 9, 'Height'),
    lookAhead: t(4.5, 0, 14, 'Look ahead'),
    lookInto: t(0.2, 0, 0.6, 'Look into corners'),
    yawSpring: t(9, 2, 25, 'Turn spring'),
    heightSpring: t(8, 2, 25, 'Height spring'),
    pullSpring: t(4.5, 1, 20, 'Distance spring'),
    driftSwing: t(0.88, 0, 1, 'Follow travel, not nose'),
    speedPull: t(1.6, 0, 6, 'Pull back at speed'),
    boostPull: t(1.3, 0, 6, 'Pull back on boost'),
    fov: t(60, 40, 95, 'Field of view (deg)'),
    fovSpeed: t(13, 0, 35, 'Extra FOV at speed (deg)'),
    fovBoost: t(14, 0, 40, 'Extra FOV on boost (deg)'),
    clearance: t(0.9, 0.3, 3, 'Height kept above ground'),
    shake: t(1, 0, 3, 'Camera shake'),
  },
  effects: {
    dustRate: t(55, 0, 200, 'Dust amount (per s)'),
    dustSize: t(1.5, 0.2, 5, 'Dust size'),
    sparkRate: t(110, 0, 300, 'Sparks (per s)'),
    trackOpacity: t(0.66, 0, 1, 'Tyre mark strength'),
    trackLife: t(14, 1, 60, 'Tyre marks fade after (s)'),
    bloom: t(0.55, 0, 2, 'Glow strength'),
    exposure: t(1.15, 0.4, 2.5, 'Exposure'),
    saturation: t(1.05, 0.6, 1.6, 'Saturation'),
  },
};

export type Group = keyof typeof spec;
type Values = { [G in Group]: { [K in keyof (typeof spec)[G]]: number } };

const readDefaults = (): Values => {
  const out: Record<string, Record<string, number>> = {};
  for (const [group, entries] of Object.entries(spec)) {
    out[group] = {};
    for (const [key, entry] of Object.entries(entries)) out[group][key] = (entry as Tunable).value;
  }
  return out as Values;
};

/** Live values. Read these at the point of use so slider changes apply at once. */
export const config: Values = readDefaults();

/** Fixed dimensions that shape the model as well as the physics; not sliders. */
export const dimensions = {
  timestep: 1 / 60,
  maxStepsPerFrame: 6,
  wheelRadius: 0.46,
  wheelX: 0.98,
  wheelZ: 1.25,
  /** Suspension mounts sit above the centre of mass, which keeps the long-travel buggy low. */
  mountY: 0.1,
  /** Half extents of the solid body, relative to its centre of mass. */
  body: { x: 0.85, bottom: -0.28, top: 1.0, z: 1.6 },
  inertia: { x: 1.2, y: 1.5, z: 0.55 },
  waterLevel: 0,
  laps: 3,
  /** Everyone on the grid, players and computers together. */
  racers: 8,
  itemSlots: 3,
  countdown: 3.5,
} as const;

/** Player settings: the defaults for the in-game settings menu. */
export const settingDefaults = {
  /** Touch pad and gamepad stick. */
  steerSensitivity: 1,
  tilt: false,
  tiltSensitivity: 1,
  autoAccelerate: true,
  floatingPad: true,
  swapSides: false,
  buttonSize: 1,
  /** Extra distance of the touch controls from the bottom edge, in pixels. */
  raise: 0,
  reduceFlashes: false,
  /** auto, low, medium, high, ultra */
  quality: 'auto',
  volumeMaster: 0.8,
  volumeMusic: 0.55,
  volumeEffects: 0.85,
};
export type Settings = typeof settingDefaults;

/** Input feel that is not worth a slider. */
export const inputFeel = {
  padRange: 62,
  padDeadZone: 0.06,
  tiltFullLock: 24,
  tiltDeadZone: 1.5,
  stickDeadZone: 0.14,
  /** How far outside a touch button still counts, so one thumb can hold two neighbours. */
  buttonSlop: 14,
} as const;
