// Flight model and mission rules. Arcade aerodynamics with a real sense of energy: throttle sets
// thrust, bank turns the aircraft, pitch trades speed for height, and fuel and time turn the sortie
// into a run of decisions. The mission is a seeded slalom of eight gates ending at Farpoint runway.
import {
  DEG, FLIGHT, MISSION_SECONDS, RING_COUNT, RUNWAYS, angleDelta, clamp, wrapDeg,
} from './config.js';
import { createRandom } from './random.js';

export const EVENT_RING = 1;
export const EVENT_MISS = 2;
export const EVENT_CRASH = 4;
export const EVENT_LANDED = 8;
export const EVENT_TIMEOUT = 16;
export const EVENT_STALL = 32;

const UP = { x: 0, y: 1, z: 0 };
const GATE_POINTS = [
  { x: 6, y: 86, z: 430, r: 43 },
  { x: 124, y: 118, z: 660, r: 45 },
  { x: 48, y: 154, z: 885, r: 46 },
  { x: -138, y: 148, z: 1100, r: 45 },
  { x: -92, y: 110, z: 1335, r: 43 },
  { x: 112, y: 136, z: 1560, r: 46 },
  { x: 96, y: 86, z: 1825, r: 44 },
  { x: 6, y: 62, z: 2100, r: 43 },
];

function vec(x, y, z) {
  return { x, y, z };
}

function add(a, b, scale = 1) {
  return vec(a.x + b.x * scale, a.y + b.y * scale, a.z + b.z * scale);
}

function dot(a, b) {
  return a.x * b.x + a.y * b.y + a.z * b.z;
}

function normalize(v) {
  const len = Math.hypot(v.x, v.y, v.z) || 1;
  return vec(v.x / len, v.y / len, v.z / len);
}

export function forwardVector(yaw, pitch) {
  const cp = Math.cos(pitch);
  return vec(Math.sin(yaw) * cp, Math.sin(pitch), Math.cos(yaw) * cp);
}

/** The aircraft's own axes after yaw, pitch and roll. Positive roll banks right. */
export function flightBasis(state) {
  const forward = forwardVector(state.yaw, state.pitch);
  const right0 = normalize(vec(forward.z, 0, -forward.x));
  const up0 = normalize(vec(
    forward.y * right0.z - forward.z * right0.y,
    forward.z * right0.x - forward.x * right0.z,
    forward.x * right0.y - forward.y * right0.x,
  ));
  const cr = Math.cos(state.roll);
  const sr = Math.sin(state.roll);
  return {
    forward,
    right: normalize(vec(right0.x * cr - up0.x * sr, right0.y * cr - up0.y * sr, right0.z * cr - up0.z * sr)),
    up: normalize(vec(up0.x * cr + right0.x * sr, up0.y * cr + right0.y * sr, up0.z * cr + right0.z * sr)),
    right0,
    up0,
  };
}

export function headingDeg(state) {
  return wrapDeg(state.yaw / DEG);
}

export function nextRing(state) {
  return state.rings[state.nextRing] ?? null;
}

export function runwayAt(x, z) {
  for (const runway of RUNWAYS) {
    if (z >= runway.z0 && z <= runway.z1 && Math.abs(x - runway.x) <= runway.width * 0.5 + 2) return runway;
  }
  return null;
}

export function buildCourse(seed) {
  const rng = createRandom((seed ^ 0x2c1b3c6d) >>> 0);
  return GATE_POINTS.map((point, index) => {
    const next = GATE_POINTS[Math.min(GATE_POINTS.length - 1, index + 1)];
    const prev = GATE_POINTS[Math.max(0, index - 1)];
    const normal = normalize(vec(
      next.x - prev.x + (index === 0 ? 0 : 0),
      0,
      next.z - prev.z,
    ));
    const right = normalize(vec(UP.y * normal.z - UP.z * normal.y, UP.z * normal.x - UP.x * normal.z, UP.x * normal.y - UP.y * normal.x));
    const up = normalize(vec(
      normal.y * right.z - normal.z * right.y,
      normal.z * right.x - normal.x * right.z,
      normal.x * right.y - normal.y * right.x,
    ));
    return {
      index,
      x: point.x,
      y: point.y,
      z: point.z,
      r: point.r + rng.range(-1.2, 1.2),
      normal,
      right,
      up,
      passed: false,
      missed: false,
    };
  }).slice(0, RING_COUNT);
}

export function createFlight(terrain, seed) {
  const rng = createRandom((seed ^ 0x7f4a7c15) >>> 0);
  const state = {
    seed,
    rng,
    terrain,
    pos: vec(0, FLIGHT.startAltitude, 120),
    prevPos: vec(0, FLIGHT.startAltitude, 120),
    yaw: 0,
    pitch: 0.012,
    roll: -0.06,
    pitchVel: 0,
    rollVel: 0,
    speed: 74,
    throttle: 0.72,
    fuel: 100,
    clock: 0,
    time: 0,
    score: 0,
    combo: 0,
    bestCombo: 0,
    rings: buildCourse(seed),
    nextRing: 0,
    status: 'fly',
    over: false,
    reason: '',
    landing: null,
    message: 'CLEAR THE EIGHT GATES',
    messageTimer: 5,
    warning: '',
    view: 'chase',
    lighting: 'day',
    camera: { yaw: 0, pitch: 0.012, roll: -0.06 },
    history: [],
    trailTimer: 0,
    particles: [],
    verticalSpeed: 0,
    gLoad: 1,
    shake: 0,
  };
  return state;
}

export function snapCamera(state) {
  state.camera.yaw = state.yaw;
  state.camera.pitch = state.pitch;
  state.camera.roll = state.roll;
}

export function setRingProgress(state, count, missed = 0) {
  for (let index = 0; index < state.rings.length; index += 1) {
    state.rings[index].passed = index < count;
    state.rings[index].missed = index >= count && index < count + missed;
  }
  state.nextRing = Math.min(state.rings.length, count + missed);
}

export function resetFlight(state, options = {}) {
  state.pos = vec(options.x ?? 0, options.y ?? FLIGHT.startAltitude, options.z ?? 120);
  state.prevPos = vec(state.pos.x, state.pos.y, state.pos.z);
  state.yaw = options.yaw ?? 0;
  state.pitch = options.pitch ?? 0.012;
  state.roll = options.roll ?? -0.06;
  state.pitchVel = 0;
  state.rollVel = 0;
  state.speed = options.speed ?? 74;
  state.throttle = options.throttle ?? 0.72;
  state.fuel = options.fuel ?? 100;
  state.clock = options.clock ?? 0;
  state.time = options.time ?? 0;
  state.score = options.score ?? 0;
  state.combo = 0;
  state.bestCombo = 0;
  state.rings = buildCourse(state.seed);
  state.nextRing = 0;
  state.status = 'fly';
  state.over = false;
  state.reason = '';
  state.landing = null;
  state.message = options.message ?? 'CLEAR THE EIGHT GATES';
  state.messageTimer = options.messageTimer ?? 5;
  state.warning = '';
  state.view = options.view ?? 'chase';
  state.lighting = options.lighting ?? 'day';
  state.history = [];
  state.trailTimer = 0;
  state.particles = [];
  state.verticalSpeed = 0;
  state.gLoad = 1;
  state.shake = 0;
  state.comboPopupText = '';
  state.comboPopupTimer = 0;
  state.comboPopupDuration = 1.2;
  state.rng = createRandom((state.seed ^ 0x7f4a7c15) >>> 0);
  snapCamera(state);
  if (options.ringsPassed) setRingProgress(state, options.ringsPassed, options.ringsMissed ?? 0);
  if (options.score) state.score = options.score;
  seedHistory(state, options.historySeconds ?? 2.2);
}

/** Fill the contrail behind the aircraft so a staged still frame has a lived-in sky. */
export function seedHistory(state, seconds) {
  const basis = flightBasis(state);
  const samples = Math.floor(seconds / 0.06);
  const speed = state.speed;
  for (let index = samples; index >= 1; index -= 1) {
    const back = speed * 0.06 * index;
    const drift = Math.sin(index * 0.2) * index * 0.11;
    state.history.push({
      l: {
        x: state.pos.x - basis.forward.x * back + basis.right.x * -7.6 + basis.up.x * 0.3 + drift,
        y: state.pos.y - basis.forward.y * back + basis.right.y * -7.6 + basis.up.y * 0.3,
        z: state.pos.z - basis.forward.z * back + basis.right.z * -7.6 + basis.up.z * 0.3,
      },
      r: {
        x: state.pos.x - basis.forward.x * back + basis.right.x * 7.6 + basis.up.x * 0.3 - drift,
        y: state.pos.y - basis.forward.y * back + basis.right.y * 7.6 + basis.up.y * 0.3,
        z: state.pos.z - basis.forward.z * back + basis.right.z * 7.6 + basis.up.z * 0.3,
      },
    });
  }
}

function spawnBurst(state, center, count, palette, speed = 12) {
  const rng = state.rng;
  for (let index = 0; index < count; index += 1) {
    const theta = rng.range(0, Math.PI * 2);
    const phi = rng.range(-0.8, 0.8);
    const v = rng.range(speed * 0.35, speed);
    state.particles.push({
      x: center.x,
      y: center.y,
      z: center.z,
      vx: Math.cos(theta) * Math.cos(phi) * v,
      vy: Math.sin(phi) * v,
      vz: Math.sin(theta) * Math.cos(phi) * v,
      life: rng.range(0.55, 1.25),
      maxLife: 1.25,
      size: rng.range(0.7, 2.2),
      color: palette[index % palette.length],
    });
  }
}

function updateParticles(state, dt) {
  const list = state.particles;
  for (let index = list.length - 1; index >= 0; index -= 1) {
    const p = list[index];
    p.life -= dt;
    if (p.life <= 0) {
      list.splice(index, 1);
      continue;
    }
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    p.z += p.vz * dt;
    p.vy -= 7 * dt;
    p.vx *= 1 - dt * 0.8;
    p.vz *= 1 - dt * 0.8;
  }
}

function pushHistory(state) {
  state.trailTimer -= 1 / 60;
  if (state.trailTimer > 0) return;
  state.trailTimer = 0.06;
  const basis = flightBasis(state);
  state.history.push({
    l: add(add(state.pos, basis.right, -7.6), basis.up, 0.3),
    r: add(add(state.pos, basis.right, 7.6), basis.up, 0.3),
  });
  if (state.history.length > 64) state.history.shift();
}

function finish(state, status, reason) {
  state.over = true;
  state.status = status;
  state.reason = reason;
}

export function stepFlight(state, dt, controls) {
  state.time += dt;
  updateParticles(state, dt);
  state.messageTimer = Math.max(0, state.messageTimer - dt);
  state.comboPopupTimer = Math.max(0, state.comboPopupTimer - dt);

  if (state.over) return 0;

  let events = 0;
  state.clock += dt;
  state.prevPos = vec(state.pos.x, state.pos.y, state.pos.z);
  const prevY = state.pos.y;

  // Throttle and fuel.
  if (controls.throttle) state.throttle = clamp(state.throttle + controls.throttle * dt * 0.6, 0, 1);
  if (state.fuel <= 0) state.throttle = 0;
  const engine = state.fuel > 0 ? state.throttle : 0;
  state.fuel = Math.max(0, state.fuel - dt * (FLIGHT.fuelBurnIdle + FLIGHT.fuelBurnFull * state.throttle));

  const authority = clamp(state.speed / 72, 0.4, 1.18) * (state.fuel > 0 ? 1 : 0.72);

  // Pitch: stick input sets a rate, with a little inertia.
  const pitchTarget = controls.pitch * FLIGHT.pitchRate * authority;
  state.pitchVel += (pitchTarget - state.pitchVel) * Math.min(1, dt * 6.5);
  state.pitch += state.pitchVel * dt;

  // Stall: below flying speed the nose falls and the wings rock.
  if (state.speed < FLIGHT.stallSpeed) {
    const severity = (FLIGHT.stallSpeed - state.speed) / FLIGHT.stallSpeed;
    state.pitch -= dt * severity * 0.95;
    state.roll += Math.sin(state.time * 8.3) * dt * severity * 0.85;
    state.shake = Math.max(state.shake, severity);
    if (!state.warning) {
      state.warning = 'STALL';
      events |= EVENT_STALL;
    }
  }

  // Roll: bank, then level off when the stick is centred.
  const rollTarget = controls.roll * FLIGHT.rollRate * authority;
  state.rollVel += (rollTarget - state.rollVel) * Math.min(1, dt * 8);
  if (Math.abs(controls.roll) < 0.05) {
    state.rollVel += (-state.roll * 1.7 - state.rollVel) * Math.min(1, dt * 2.1);
  }
  state.roll += state.rollVel * dt;
  state.roll = clamp(state.roll, -FLIGHT.maxRoll, FLIGHT.maxRoll);
  state.pitch = clamp(state.pitch, -FLIGHT.maxPitch, FLIGHT.maxPitch);

  // A banked wing turns the aeroplane; rudder trims the nose.
  const bankTurn = (Math.tan(state.roll) * FLIGHT.gravity) / Math.max(state.speed, 38);
  state.yaw += (bankTurn * 1.18 + controls.yaw * 0.42 * authority) * dt;
  state.yaw = ((state.yaw + Math.PI * 2) % (Math.PI * 2));
  if (state.yaw > Math.PI) state.yaw -= Math.PI * 2;

  // Energy: thrust minus drag, gravity along the flight path, and airbrake.
  const drag = FLIGHT.drag * state.speed * state.speed
    + Math.abs(controls.pitch) * 1.25
    + (controls.brake ? 8.4 : 0);
  const gravityAlong = FLIGHT.gravity * Math.sin(state.pitch);
  state.speed += (engine * FLIGHT.thrust - drag - gravityAlong) * dt;
  state.speed = clamp(state.speed, 30, FLIGHT.maxSpeed);

  const forward = forwardVector(state.yaw, state.pitch);
  state.pos.x += forward.x * state.speed * dt;
  state.pos.y += forward.y * state.speed * dt;
  state.pos.z += forward.z * state.speed * dt;

  // In a bank the lift vector tilts, so a level tug costs height.
  state.pos.y -= (1 - Math.cos(state.roll)) * state.speed * 0.2 * dt;
  state.pos.y += Math.sin(state.time * 1.9) * 0.025;

  state.verticalSpeed = (state.pos.y - prevY) / dt;
  state.gLoad = 1 + Math.abs(state.pitchVel) * 1.7 + Math.abs(state.rollVel) * 0.35;
  state.shake = Math.max(0, state.shake - dt * 1.8);

  // Gates: detect the exact frame the aircraft crosses the ring plane.
  const gate = state.rings[state.nextRing];
  if (gate) {
    const before = dot(vec(state.prevPos.x - gate.x, state.prevPos.y - gate.y, state.prevPos.z - gate.z), gate.normal);
    const after = dot(vec(state.pos.x - gate.x, state.pos.y - gate.y, state.pos.z - gate.z), gate.normal);
    if (before < 0 && after >= 0) {
      const t = before / (before - after);
      const cx = state.prevPos.x + (state.pos.x - state.prevPos.x) * t;
      const cy = state.prevPos.y + (state.pos.y - state.prevPos.y) * t;
      const cz = state.prevPos.z + (state.pos.z - state.prevPos.z) * t;
      const dx = cx - gate.x;
      const dy = cy - gate.y;
      const dz = cz - gate.z;
      const radial = Math.hypot(dot(vec(dx, dy, dz), gate.right), dot(vec(dx, dy, dz), gate.up));
      if (radial <= gate.r * 0.98) {
        gate.passed = true;
        const centre = 1 - radial / gate.r;
        const gain = 100 + Math.round(centre * 70) + state.combo * 15 + Math.round(clamp(state.speed - 55, 0, 60) * 0.45);
        state.score += gain;
        state.combo += 1;
        state.bestCombo = Math.max(state.bestCombo, state.combo);
        state.message = gate.index === state.rings.length - 1
          ? 'ALL GATES CLEAR — LAND AT FARPOINT'
          : `GATE ${gate.index + 1} CLEAR  +${gain}`;
        state.messageTimer = 3.2;
        state.comboPopupText = state.combo > 1 ? `COMBO x${state.combo}  +${gain}` : `RING CLEAR  +${gain}`;
        state.comboPopupTimer = 1.2;
        state.comboPopupDuration = 1.2;
        spawnBurst(state, { x: gate.x, y: gate.y, z: gate.z }, 34, ['#86e8ff', '#ffc75e', '#ffffff'], 15);
        state.nextRing += 1;
        events |= EVENT_RING;
      } else {
        gate.missed = true;
        state.combo = 0;
        state.message = `GATE ${gate.index + 1} MISSED`;
        state.messageTimer = 3;
        state.nextRing += 1;
        events |= EVENT_MISS;
      }
    } else if (after > 90) {
      gate.missed = true;
      state.combo = 0;
      state.nextRing += 1;
      state.message = `GATE ${gate.index + 1} MISSED`;
      state.messageTimer = 3;
      events |= EVENT_MISS;
    }
  }

  // Ground contact, landing and crashes.
  const ground = state.terrain.heightAt(state.pos.x, state.pos.z);
  const clearance = state.pos.y - ground;
  const runway = runwayAt(state.pos.x, state.pos.z);
  if (clearance <= 2.35) {
    if (runway) {
      const descent = state.verticalSpeed;
      const speedKt = state.speed * 1.94384;
      const headingError = Math.abs(angleDelta(headingDeg(state), runway.heading));
      const centred = Math.abs(state.pos.x - runway.x);
      if (descent > -8.5 && speedKt < 168 && headingError < 42 && centred < runway.width * 0.5) {
        const centreBonus = Math.max(0, 150 - centred * 7);
        const softBonus = Math.max(0, 150 - Math.abs(descent + 1.8) * 20);
        const speedBonus = Math.max(0, 100 - Math.max(0, speedKt - 78) * 2.6);
        const bonus = 220 + Math.round(centreBonus + softBonus + speedBonus);
        state.score += bonus;
        state.landing = {
          runway: runway.name,
          centred,
          descent,
          speedKt,
          bonus,
          grade: bonus >= 580 ? 'S' : bonus >= 500 ? 'A' : bonus >= 410 ? 'B' : 'C',
        };
        state.score += Math.round((MISSION_SECONDS - state.clock) * 3 + state.fuel * 4);
        state.message = runway.name === 'FARPOINT' ? 'TOUCHDOWN — MISSION COMPLETE' : 'TOUCHDOWN AT HARBOR STRIP';
        finish(state, 'landed', state.nextRing >= state.rings.length ? 'All gates cleared and a clean landing.' : 'Landed before clearing every gate.');
        state.shake = 0.7;
        spawnBurst(state, { x: state.pos.x, y: ground + 0.6, z: state.pos.z }, 26, ['#cfd8d2', '#9aa9a2', '#f7efdc'], 7);
        events |= EVENT_LANDED;
      } else {
        finish(state, 'crashed', descent <= -8.5 ? 'Hard landing: the gear folded.' : 'Touched down misaligned or too fast.');
        state.shake = 1;
        spawnBurst(state, { x: state.pos.x, y: ground + 1, z: state.pos.z }, 54, ['#ff8a4c', '#ffc75e', '#4a4f53'], 13);
        events |= EVENT_CRASH;
      }
    } else {
      const water = ground < -1;
      finish(state, 'crashed', water ? 'Ditched into the lake.' : 'Flew into the terrain.');
      state.shake = 1;
      spawnBurst(state, { x: state.pos.x, y: ground + 1, z: state.pos.z }, 58, water ? ['#9fe8ff', '#dff8ff', '#5fb8d8'] : ['#ff8a4c', '#ffc75e', '#4a4f53'], 13);
      events |= EVENT_CRASH;
    }
  }

  if (!state.over && state.clock >= MISSION_SECONDS) {
    finish(state, 'timeout', 'The sun set before the course was finished.');
    events |= EVENT_TIMEOUT;
  }

  state.warning = '';
  if (state.speed < FLIGHT.stallSpeed + 3 && !state.over) state.warning = 'STALL';
  else if (state.fuel < 14 && !state.over) state.warning = 'LOW FUEL';
  else if (clearance < 24 && state.verticalSpeed < -5 && !state.over) state.warning = 'PULL UP';

  pushHistory(state);

  // Chase camera lags the aircraft slightly, which makes the airframe feel weighted.
  const cam = state.camera;
  const yawDelta = angleDelta(state.yaw / DEG, cam.yaw / DEG) * DEG;
  cam.yaw += yawDelta * Math.min(1, dt * 4.2);
  cam.pitch += (state.pitch - cam.pitch) * Math.min(1, dt * 5);
  cam.roll += (state.roll - cam.roll) * Math.min(1, dt * 4.4);

  return events;
}

/** Points on the runway centreline for the landing director, in world space. */
export function landingGlidePoint(state, ahead = 90) {
  const target = RUNWAYS[1];
  return { x: target.x, y: target.y, z: Math.min(target.z1, state.pos.z + ahead) };
}
