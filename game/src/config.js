// Shared tuning for Skyward: Ring Run. One unit is one metre; world +z is the course direction,
// +x is right and +y is up. The HUD converts to feet, knots and degrees.
export const TITLE = 'SKYWARD';
export const SUBTITLE = 'RING RUN';
export const STEP = 1 / 60;
export const DEG = Math.PI / 180;
export const MISSION_SECONDS = 300;
export const RING_COUNT = 8;

export const SCREEN = { TITLE: 0, FLY: 1, PAUSED: 2, END: 3 };

export const RUNWAYS = [
  { name: 'HARBOR STRIP', code: '27', x: 0, z0: -10, z1: 340, width: 34, y: 0.75, heading: 0 },
  { name: 'FARPOINT', code: '27', x: 0, z0: 2500, z1: 2870, width: 38, y: 0.75, heading: 0 },
];

export const FLIGHT = {
  minSpeed: 34,
  maxSpeed: 188,
  cruiseSpeed: 96,
  startAltitude: 58,
  maxThrottle: 1,
  thrust: 16.5,
  drag: 0.00112,
  gravity: 9.81,
  pitchRate: 0.95,
  rollRate: 2.35,
  maxPitch: 46 * DEG,
  maxRoll: 74 * DEG,
  stallSpeed: 42,
  fuelBurnIdle: 0.035,
  fuelBurnFull: 0.3,
  terrainClearance: 2.4,
};

export const CAMERA = {
  fov: 64 * DEG,
  chaseDistance: 21.5,
  chaseHeight: 6.4,
  chaseLookAhead: 30,
  cockpitHeight: 1.18,
  cockpitForward: 0.55,
  near: 0.45,
  farFog: 1180,
};

export const WORLD = {
  islandCount: 5,
  companionOffset: { x: -6.8, y: -2.2, z: -8.5 },
};

export const COLORS = {
  ink: '#050b14',
  panel: 'rgba(7, 17, 28, 0.78)',
  panelEdge: 'rgba(126, 214, 240, 0.26)',
  cyan: '#86e8ff',
  amber: '#ffc75e',
  amberHot: '#ffb23e',
  green: '#79f2b0',
  red: '#ff6b5e',
  cream: '#f7efdc',
  hudDim: 'rgba(183, 219, 233, 0.58)',
  thaiGold: '#d8b060',
  thaiRoof: '#6b2f2a',
};

export const clamp = (value, lo, hi) => (value < lo ? lo : value > hi ? hi : value);
export const lerp = (a, b, t) => a + (b - a) * t;
export const smoothstep = (edge0, edge1, value) => {
  const t = clamp((value - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
};
export const wrapDeg = (deg) => ((deg % 360) + 360) % 360;
export const angleDelta = (a, b) => {
  let d = wrapDeg(a) - wrapDeg(b);
  if (d > 180) d -= 360;
  if (d < -180) d += 360;
  return d;
};
export const metersToFeet = (m) => m * 3.28084;
export const msToKnots = (mps) => mps * 1.94384;
