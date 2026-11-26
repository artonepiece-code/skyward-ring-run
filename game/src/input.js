// Keyboard and mouse. Keys are held for analog flight controls; the mouse steers while held down,
// relative to where the drag started, and the wheel trims the throttle. One-shot keys are queued
// for the loop to consume exactly once.
import { clamp } from './config.js';

const KEY_PITCH_UP = ['KeyW', 'ArrowUp'];
const KEY_PITCH_DOWN = ['KeyS', 'ArrowDown'];
const KEY_ROLL_LEFT = ['KeyA', 'ArrowLeft'];
const KEY_ROLL_RIGHT = ['KeyD', 'ArrowRight'];
const KEY_YAW_LEFT = ['KeyQ'];
const KEY_YAW_RIGHT = ['KeyE'];
const KEY_THROTTLE_UP = ['ShiftLeft', 'ShiftRight'];
const KEY_THROTTLE_DOWN = ['ControlLeft', 'ControlRight'];

const BLOCK_DEFAULT = new Set([
  'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space', 'KeyW', 'KeyA', 'KeyS', 'KeyD',
  'KeyQ', 'KeyE', 'ShiftLeft', 'ShiftRight', 'ControlLeft', 'ControlRight',
]);

export function createInput(canvas, onGesture) {
  const keys = new Set();
  const edges = new Set();
  const pointer = { down: false, id: null, startX: 0, startY: 0, x: 0, y: 0 };
  let wheelThrottle = 0;

  function unlock() {
    if (onGesture) onGesture();
  }

  function keyDown(event) {
    if (BLOCK_DEFAULT.has(event.code)) event.preventDefault();
    if (!event.repeat) edges.add(event.code);
    keys.add(event.code);
    unlock();
  }

  function keyUp(event) {
    keys.delete(event.code);
  }

  function pointerDown(event) {
    if (event.button !== 0) return;
    pointer.down = true;
    pointer.id = event.pointerId;
    pointer.startX = event.clientX;
    pointer.startY = event.clientY;
    pointer.x = event.clientX;
    pointer.y = event.clientY;
    canvas.setPointerCapture?.(event.pointerId);
    unlock();
  }

  function pointerMove(event) {
    if (!pointer.down || event.pointerId !== pointer.id) return;
    pointer.x = event.clientX;
    pointer.y = event.clientY;
  }

  function pointerUp(event) {
    if (event.pointerId !== pointer.id) return;
    pointer.down = false;
    pointer.id = null;
  }

  function wheel(event) {
    event.preventDefault();
    wheelThrottle = clamp(wheelThrottle - Math.sign(event.deltaY) * 0.09, -1, 1);
    unlock();
  }

  const held = (codes) => codes.some((code) => keys.has(code));

  window.addEventListener('keydown', keyDown);
  window.addEventListener('keyup', keyUp);
  window.addEventListener('blur', () => keys.clear());
  canvas.addEventListener('pointerdown', pointerDown);
  window.addEventListener('pointermove', pointerMove);
  window.addEventListener('pointerup', pointerUp);
  window.addEventListener('pointercancel', pointerUp);
  canvas.addEventListener('wheel', wheel, { passive: false });
  canvas.addEventListener('contextmenu', (event) => event.preventDefault());

  return {
    read() {
      let pitch = 0;
      let roll = 0;
      if (held(KEY_PITCH_UP)) pitch += 1;
      if (held(KEY_PITCH_DOWN)) pitch -= 1;
      if (held(KEY_ROLL_LEFT)) roll -= 1;
      if (held(KEY_ROLL_RIGHT)) roll += 1;

      let yaw = 0;
      if (held(KEY_YAW_LEFT)) yaw -= 1;
      if (held(KEY_YAW_RIGHT)) yaw += 1;

      if (pointer.down) {
        const width = Math.max(window.innerWidth, 320);
        const height = Math.max(window.innerHeight, 240);
        const mx = (pointer.x - pointer.startX) / (width * 0.2);
        const my = (pointer.y - pointer.startY) / (height * 0.2);
        roll += clamp(mx, -1, 1);
        pitch += clamp(-my, -1, 1);
      }

      let throttle = 0;
      if (held(KEY_THROTTLE_UP)) throttle += 1;
      if (held(KEY_THROTTLE_DOWN)) throttle -= 1;
      if (wheelThrottle !== 0) {
        throttle += wheelThrottle;
        wheelThrottle = 0;
      }

      return {
        pitch: clamp(pitch, -1, 1),
        roll: clamp(roll, -1, 1),
        yaw: clamp(yaw, -1, 1),
        throttle: clamp(throttle, -1, 1),
        brake: keys.has('Space'),
        pointerActive: pointer.down,
      };
    },
    take(code) {
      if (!edges.has(code)) return false;
      edges.delete(code);
      return true;
    },
    clearEdges() {
      edges.clear();
    },
  };
}
