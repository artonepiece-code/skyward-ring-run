// Deterministic screenshot scenes. Each one sets a real flight state, fills the contrail history
// and lets the normal renderer paint it; nothing is drawn specially for a screenshot.
import { resetFlight } from './flight.js';

const SCENES = {
  'chase-approach': {
    x: 0, y: 68, z: 240, yaw: 0.045, pitch: 0.028, roll: 0.055,
    speed: 82, throttle: 0.71, fuel: 86, clock: 24, score: 0,
    ringsPassed: 0, message: 'GATE 1 / 8 — LINE UP THE RING', messageTimer: 8,
  },
  'ring-bank': {
    x: 64, y: 126, z: 538, yaw: 0.17, pitch: 0.035, roll: 0.38,
    speed: 98, throttle: 0.82, fuel: 72, clock: 47, score: 560,
    ringsPassed: 1, message: 'GATE 2 — CENTRE IT', messageTimer: 8,
  },
  'cockpit-run': {
    x: 28, y: 149, z: 758, yaw: 0.05, pitch: 0.025, roll: -0.035,
    speed: 91, throttle: 0.66, fuel: 68, clock: 66, score: 1080,
    ringsPassed: 2, message: 'GATE 3 — WATCH THE RIDGE', messageTimer: 8, view: 'cockpit',
  },
  'dusk-landing': {
    x: 0, y: 47, z: 2418, yaw: 0.012, pitch: -0.035, roll: -0.02,
    speed: 62, throttle: 0.3, fuel: 44, clock: 196, score: 1810,
    ringsPassed: 8, message: 'CLEARED — FARPOINT RUNWAY AHEAD', messageTimer: 9, lighting: 'dusk',
  },
};

export function stageShot(name, state) {
  const scene = SCENES[name] ?? SCENES['chase-approach'];
  resetFlight(state, scene);
  if (scene.view === 'cockpit') state.view = 'cockpit';
  state.message = scene.message;
  state.messageTimer = scene.messageTimer;
  return state;
}
