// Boot and the one loop. Fixed 1/60 s flight steps, a renderer that paints the world behind the
// current screen, and the title, pause and results states. ?shot=name stages a deterministic frame
// for a screenshot; ?seed=N picks the world seed.
import {
  SCREEN, STEP, clamp,
} from './config.js';
import { createTerrain } from './terrain.js';
import {
  EVENT_CRASH, EVENT_LANDED, EVENT_MISS, EVENT_RING, EVENT_STALL, EVENT_TIMEOUT,
  createFlight, resetFlight, stepFlight,
} from './flight.js';
import { createRenderer } from './render.js';
import { createInput } from './input.js';
import { createAudio } from './audio.js';
import { stageShot } from './shots.js';

const params = new URLSearchParams(window.location.search);
const shot = params.get('shot');
const seedParam = Number.parseInt(params.get('seed') ?? '', 10);
const seed = Number.isInteger(seedParam) ? seedParam : 20261126;
const BEST_KEY = 'skyward.best';

const canvas = document.getElementById('game');
const statusLine = document.getElementById('status');
const boot = document.getElementById('boot');

window.addEventListener('error', (event) => {
  const message = event.message || 'Unknown error';
  statusLine.textContent = `Game error: ${message}`;
  document.body.dataset.error = message;
});
window.addEventListener('unhandledrejection', (event) => {
  const message = String(event.reason?.message || event.reason || 'Unhandled rejection');
  statusLine.textContent = `Game error: ${message}`;
  document.body.dataset.error = message;
});

const terrain = createTerrain(seed);
const flight = createFlight(terrain, seed);
const renderer = createRenderer(canvas, terrain, seed);
const audio = createAudio();
const input = createInput(canvas, () => audio.unlock());

let screen = SCREEN.TITLE;
let accumulator = 0;
let last = performance.now();
let lastStallChime = -10;
let best = readBest();

function readBest() {
  try {
    return Number.parseInt(window.localStorage.getItem(BEST_KEY) ?? '0', 10) || 0;
  } catch {
    return 0;
  }
}

function saveBest(value) {
  try {
    window.localStorage.setItem(BEST_KEY, String(value));
  } catch {
    // Private windows simply forget the best score.
  }
}

function announce(message) {
  statusLine.textContent = message;
}

function hideBoot() {
  if (boot) boot.classList.add('hidden');
}

function startMission() {
  resetFlight(flight, {});
  accumulator = 0;
  last = performance.now();
  screen = SCREEN.FLY;
  announce('Mission start. Clear eight gates, then land at Farpoint runway.');
}

function endMission() {
  screen = SCREEN.END;
  if (flight.score > best) {
    best = flight.score;
    saveBest(best);
  }
  if (flight.status === 'landed') {
    announce(`Landed at ${flight.landing?.runway ?? 'the runway'}. Score ${flight.score}.`);
  } else {
    announce(`${flight.reason} Score ${flight.score}.`);
  }
}

function handleEvents(events) {
  if (!events) return;
  if (events & EVENT_RING) {
    audio.chime('ring');
    announce(`Gate ${Math.min(flight.nextRing, flight.rings.length)} clear. Score ${flight.score}.`);
  }
  if (events & EVENT_MISS) {
    audio.chime('miss');
    announce(`Gate missed. Score ${flight.score}.`);
  }
  if (events & EVENT_CRASH) {
    audio.chime('crash');
    announce(`Crashed. ${flight.reason} Score ${flight.score}.`);
  }
  if (events & EVENT_LANDED) {
    audio.chime('land');
    announce(`Touchdown. Score ${flight.score}.`);
  }
  if (events & EVENT_TIMEOUT) {
    audio.chime('miss');
    announce(`Time expired. Score ${flight.score}.`);
  }
  if ((events & EVENT_STALL) && flight.time - lastStallChime > 2.5) {
    lastStallChime = flight.time;
    audio.chime('stall');
  }
}

function stageTitleScene() {
  resetFlight(flight, {
    x: -36, y: 118, z: 930, yaw: 0.28, pitch: 0.025, roll: 0.04,
    speed: 92, throttle: 0.7, fuel: 78, clock: 58, score: 1480,
    ringsPassed: 3,
  });
  flight.messageTimer = 0;
  screen = SCREEN.TITLE;
}

function togglePause() {
  if (screen === SCREEN.FLY) {
    screen = SCREEN.PAUSED;
    announce('Paused.');
  } else if (screen === SCREEN.PAUSED) {
    screen = SCREEN.FLY;
    last = performance.now();
    accumulator = 0;
    announce('Flight resumed.');
  }
}

function frame(now) {
  const dt = Math.min(0.12, Math.max(0, (now - last) / 1000));
  last = now;

  if (input.take('KeyM')) {
    const muted = audio.toggleMute();
    announce(muted ? 'Sound muted.' : 'Sound on.');
  }

  if (screen === SCREEN.TITLE) {
    if (input.take('Enter') || input.take('NumpadEnter') || input.take('Space')) {
      startMission();
    } else {
      flight.time += dt * 0.65;
      flight.camera.yaw = flight.yaw + Math.sin(flight.time * 0.13) * 0.22;
      flight.camera.pitch = flight.pitch + Math.sin(flight.time * 0.08) * 0.012;
      flight.camera.roll = flight.roll + Math.sin(flight.time * 0.11) * 0.04;
      renderer.draw(flight, SCREEN.TITLE);
      hideBoot();
      requestAnimationFrame(frame);
      return;
    }
  }

  if (screen === SCREEN.FLY || screen === SCREEN.PAUSED) {
    if (input.take('KeyP') || input.take('Escape')) {
      togglePause();
    }
    if (input.take('KeyC')) {
      flight.view = flight.view === 'chase' ? 'cockpit' : 'chase';
      announce(flight.view === 'chase' ? 'Chase view.' : 'Cockpit view.');
    }
    if (input.take('KeyR')) {
      startMission();
    }
  }

  if (screen === SCREEN.FLY) {
    const controls = input.read();
    accumulator = Math.min(accumulator + dt, STEP * 8);
    let events = 0;
    while (accumulator >= STEP) {
      events |= stepFlight(flight, STEP, controls);
      accumulator -= STEP;
    }
    handleEvents(events);
    if (flight.over) endMission();
    renderer.draw(flight, SCREEN.FLY);
    audio.update(flight);
  } else if (screen === SCREEN.PAUSED) {
    renderer.draw(flight, SCREEN.PAUSED);
    audio.update(flight);
    if (input.take('Enter')) togglePause();
  } else if (screen === SCREEN.END) {
    flight.time += dt * 0.5;
    if (input.take('Enter') || input.take('NumpadEnter') || input.take('KeyR')) {
      startMission();
    } else {
      renderer.draw(flight, SCREEN.END);
      audio.update(flight);
    }
  }

  hideBoot();
  requestAnimationFrame(frame);
}

window.__skyward = {
  flight,
  terrain,
  renderer,
  stageShot: (name) => {
    stageShot(name, flight);
    renderer.draw(flight, SCREEN.FLY);
    return flight;
  },
};

if (shot) {
  stageShot(shot, flight);
  let painted = 0;
  const paintShot = () => {
    renderer.draw(flight, SCREEN.FLY);
    painted += 1;
    if (painted < 2) {
      requestAnimationFrame(paintShot);
    } else {
      window.__shotReady = true;
      statusLine.textContent = `Screenshot ready: ${shot}`;
      hideBoot();
    }
  };
  requestAnimationFrame(paintShot);
} else {
  stageTitleScene();
  requestAnimationFrame((now) => {
    last = now;
    frame(now);
  });
}

// Keep the module's exports useful for a quick console poke while developing.
export { clamp };
