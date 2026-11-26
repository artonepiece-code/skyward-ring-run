// The world's shape: a seeded heightfield with a broad flying valley, two flat runways, a lake and
// mountain shoulders. Terrain is pre-sampled onto a fixed grid so height queries and the renderer
// are cheap and exactly repeatable from a seed.
import { RUNWAYS, WORLD, clamp, smoothstep } from './config.js';
import { createRandom, fbm } from './random.js';

const GRID_MIN = -2400;
const GRID_MAX = 2400;
const GRID_STEP = 20;
const GRID_N = Math.round((GRID_MAX - GRID_MIN) / GRID_STEP) + 1;

const MASSIFS = [
  { x: -1180, z: 880, r: 470, h: 205 },
  { x: 1260, z: 1320, r: 520, h: 225 },
  { x: -1420, z: 1980, r: 420, h: 185 },
  { x: 1460, z: 120, r: 390, h: 155 },
  { x: 980, z: 2380, r: 360, h: 140 },
];

function rawHeight(x, z, seed) {
  const broad = fbm(x * 0.00105, z * 0.00105, seed, 4);
  const detail = fbm(x * 0.0038 + 13, z * 0.0038 - 9, seed + 71, 3);
  const valley = Math.exp(-(x * x) / (445 * 445));

  let h = 30 + (broad - 0.5) * 58 + (detail - 0.5) * 15;
  h = h * (1 - 0.79 * valley) + 1.4 * valley;

  // Low rolling hills keep the valley floor from reading as a table.
  const rolling = fbm(x * 0.0022 + 71, z * 0.0022 - 53, seed + 43, 3);
  h += (rolling - 0.5) * 21 * (1 - 0.5 * valley);

  const shoulder = smoothstep(540, 1580, Math.abs(x));
  if (shoulder > 0) {
    const ridgeNoise = fbm(x * 0.00145 + 37, z * 0.00145 - 19, seed + 29, 4);
    const ridged = 1 - Math.abs(ridgeNoise * 2 - 1);
    h += shoulder * (32 + ridged * ridged * 285);
  }

  for (const massif of MASSIFS) {
    const dx = x - massif.x;
    const dz = z - massif.z;
    const fall = Math.exp(-(dx * dx + dz * dz) / (massif.r * massif.r));
    h += fall * massif.h;
  }

  const farRidge = smoothstep(2900, 4200, z);
  if (farRidge > 0) {
    h += farRidge * (120 + fbm(x * 0.0012 + 5, z * 0.0012, seed + 101, 4) * 210);
  }

  // A lake basin west of the course, drained by a river that wanders south.
  const lake = Math.exp(-((x + 430) * (x + 430) + (z - 885) * (z - 885)) / (315 * 315));
  h -= lake * 36;

  if (z > 1020 && z < 2460) {
    const riverX = -372 + Math.sin((z - 1020) / 235) * 116 + Math.sin((z - 1020) / 93) * 38;
    const d = Math.abs(x - riverX);
    h -= (1 - smoothstep(18, 82, d)) * 17;
  }

  // Both strips sit on levelled aprons so the ground reads as an airfield, not a slope.
  for (const runway of RUNWAYS) {
    const halfLength = (runway.z1 - runway.z0) * 0.5;
    const centerZ = (runway.z0 + runway.z1) * 0.5;
    const d = Math.max(Math.abs(x - runway.x) - runway.width * 0.9, Math.abs(z - centerZ) - halfLength, 0);
    const pad = 1 - smoothstep(0, 155, d);
    h = h * (1 - pad) + 0.42 * pad;
  }

  return h;
}

export function createTerrain(seed) {
  const s = seed >>> 0;
  const heights = new Float32Array(GRID_N * GRID_N);
  for (let iz = 0; iz < GRID_N; iz += 1) {
    const z = GRID_MIN + iz * GRID_STEP;
    for (let ix = 0; ix < GRID_N; ix += 1) {
      const x = GRID_MIN + ix * GRID_STEP;
      let h = rawHeight(x, z, s);
      if (h < -1.15) h = -1.15;
      heights[iz * GRID_N + ix] = h;
    }
  }

  function sample(x, z) {
    const fx = clamp((x - GRID_MIN) / GRID_STEP, 0, GRID_N - 1.001);
    const fz = clamp((z - GRID_MIN) / GRID_STEP, 0, GRID_N - 1.001);
    const ix = Math.floor(fx);
    const iz = Math.floor(fz);
    const tx = fx - ix;
    const tz = fz - iz;
    const i0 = iz * GRID_N + ix;
    const a = heights[i0];
    const b = heights[i0 + 1];
    const c = heights[i0 + GRID_N];
    const d = heights[i0 + GRID_N + 1];
    const top = a + (b - a) * tx;
    const bottom = c + (d - c) * tx;
    return top + (bottom - top) * tz;
  }

  function normalAt(x, z, out = { x: 0, y: 1, z: 0 }) {
    const span = 9;
    const hl = sample(x - span, z);
    const hr = sample(x + span, z);
    const hd = sample(x, z - span);
    const hu = sample(x, z + span);
    let nx = hl - hr;
    let ny = span * 2;
    let nz = hd - hu;
    const len = Math.hypot(nx, ny, nz) || 1;
    out.x = nx / len;
    out.y = ny / len;
    out.z = nz / len;
    return out;
  }

  const rng = createRandom((s ^ 0x51ed270b) >>> 0);
  const trees = [];
  const rocks = [];
  const islands = [];
  for (let attempt = 0; attempt < 7600; attempt += 1) {
    const x = rng.range(-1750, 1750);
    const z = rng.range(-600, 3000);
    const h = sample(x, z);
    if (h < 2.4 || h > 150) continue;
    const n = normalAt(x, z);
    if (n.y < 0.78) continue;
    let clear = true;
    for (const runway of RUNWAYS) {
      if (Math.abs(x - runway.x) < runway.width * 0.9 + 55 && z > runway.z0 - 120 && z < runway.z1 + 120) clear = false;
    }
    if (!clear) continue;
    const kind = h > 70 || rng.chance(0.28) ? 0 : 1;
    trees.push({
      x, z, h,
      kind,
      scale: rng.range(0.62, 1.55),
      tone: rng.range(-0.13, 0.13),
    });
    if (trees.length >= 1750) break;
  }

  for (let attempt = 0; attempt < 900 && rocks.length < 170; attempt += 1) {
    const x = rng.range(-1700, 1700);
    const z = rng.range(-400, 2800);
    const h = sample(x, z);
    if (h < 35 || h > 190) continue;
    rocks.push({ x, z, h, scale: rng.range(0.8, 2.4), tone: rng.range(-0.1, 0.12) });
  }

  const gatePts = [
    [6, 86, 430], [124, 118, 660], [48, 154, 885], [-138, 148, 1100],
    [-92, 110, 1335], [112, 136, 1560], [96, 86, 1825], [6, 62, 2100],
  ];
  for (let attempt = 0; attempt < 120 && islands.length < WORLD.islandCount; attempt += 1) {
    const x = rng.range(-520, 520);
    const z = rng.range(420, 2300);
    const y = rng.range(118, 210);
    const scale = rng.range(0.85, 1.35);
    let clear = Math.abs(x) > 170 || y > 165;
    for (const [gx, gy, gz] of gatePts) {
      const d = Math.hypot(x - gx, y - gy, z - gz);
      if (d < 120 * scale) clear = false;
    }
    if (!clear) continue;
    islands.push({
      x, y, z, scale,
      yaw: rng.range(-0.8, 0.8),
      house: rng.chance(0.75),
      waterfall: rng.chance(0.7),
      vines: rng.int(3, 6),
      hue: rng.range(-0.08, 0.08),
    });
  }

  return {
    seed: s,
    gridMin: GRID_MIN,
    gridStep: GRID_STEP,
    heightAt: sample,
    normalAt,
    trees,
    rocks,
    islands,
  };
}
