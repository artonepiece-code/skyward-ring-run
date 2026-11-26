// The Canvas 2D pseudo-3D renderer. World points are rotated into a camera basis and projected
// with a perspective divide; terrain is a painter-sorted heightfield, and the aircraft is a small
// hand-built polygon model. No WebGL, no images, no network: every pixel comes from this file.
import {
  CAMERA, COLORS, DEG, RUNWAYS, SCREEN, clamp, lerp, smoothstep,
} from './config.js';
import { createRandom, hash2i } from './random.js';
import { flightBasis, headingDeg, nextRing } from './flight.js';
import { drawEndScreen, drawHudForFrame, drawPauseScreen, drawTitleScreen } from './hud.js';

const UP = { x: 0, y: 1, z: 0 };

const PALETTES = {
  day: {
    sky: [[9, 32, 58], [42, 100, 136], [151, 194, 210], [246, 219, 178]],
    haze: [199, 220, 226],
    sun: [255, 247, 220],
    sunGlow: [255, 220, 150],
    cloud: [255, 255, 255],
    cloudShade: [211, 226, 232],
    sunDir: [-0.5, 0.62, 0.6],
    mist: 1,
  },
  dusk: {
    sky: [[7, 11, 28], [44, 34, 70], [150, 82, 94], [249, 171, 110]],
    haze: [216, 164, 134],
    sun: [255, 226, 175],
    sunGlow: [255, 145, 82],
    cloud: [255, 222, 203],
    cloudShade: [190, 138, 132],
    sunDir: [-0.34, 0.12, 0.93],
    mist: 0.88,
  },
};

const GROUND = {
  grass: [[78, 112, 63], [92, 125, 71], [70, 104, 59]],
  field: [[123, 143, 73], [151, 139, 83], [97, 128, 65], [166, 152, 98], [113, 135, 71]],
  rock: [[104, 101, 94], [121, 113, 102], [91, 91, 86]],
  snow: [229, 237, 241],
  water: [36, 99, 126],
};

function v(x, y, z) {
  return { x, y, z };
}

function dot(a, b) {
  return a.x * b.x + a.y * b.y + a.z * b.z;
}

function normalize(vec) {
  const len = Math.hypot(vec.x, vec.y, vec.z) || 1;
  return v(vec.x / len, vec.y / len, vec.z / len);
}

function cross(a, b) {
  return v(a.y * b.z - a.z * b.y, a.z * b.x - a.x * b.z, a.x * b.y - a.y * b.x);
}

function forwardFrom(yaw, pitch) {
  const cp = Math.cos(pitch);
  return v(Math.sin(yaw) * cp, Math.sin(pitch), Math.cos(yaw) * cp);
}

function basisFrom(yaw, pitch, roll) {
  const forward = forwardFrom(yaw, pitch);
  const right0 = normalize(v(forward.z, 0, -forward.x));
  const up0 = normalize(cross(forward, right0));
  const cr = Math.cos(roll);
  const sr = Math.sin(roll);
  return {
    forward,
    right: normalize(v(right0.x * cr - up0.x * sr, right0.y * cr - up0.y * sr, right0.z * cr - up0.z * sr)),
    up: normalize(v(up0.x * cr + right0.x * sr, up0.y * cr + right0.y * sr, up0.z * cr + right0.z * sr)),
    right0,
    up0,
  };
}

function makeClouds(seed) {
  const rng = createRandom((seed ^ 0xab1c93d7) >>> 0);
  const clouds = [];
  for (let index = 0; index < 28; index += 1) {
    clouds.push({
      azimuth: rng.range(-Math.PI, Math.PI),
      elevation: rng.range(0.05, 0.36),
      distance: rng.range(2600, 6200),
      width: rng.range(210, 560),
      height: rng.range(0.38, 0.56),
      alpha: rng.range(0.42, 0.82),
      flip: rng.int(0, 1) === 1,
      variant: rng.int(0, 2),
    });
  }
  return clouds.sort((a, b) => b.distance - a.distance);
}

function makeAircraftModel() {
  const faces = [];
  const push = (pts, color, glass = false) => faces.push({ pts, color, glass });

  const sections = [
    { z: -7.1, rx: 0.22, ry: 0.3, color: [56, 69, 82] },
    { z: -6.3, rx: 0.5, ry: 0.62, color: [247, 239, 220] },
    { z: -4.4, rx: 0.9, ry: 0.92, color: [247, 239, 220] },
    { z: -2.2, rx: 1.08, ry: 1.05, color: [247, 239, 220] },
    { z: -1.1, rx: 1.12, ry: 1.1, color: [36, 49, 63] },
    { z: -0.35, rx: 1.14, ry: 1.12, color: [36, 49, 63] },
    { z: 1.6, rx: 1.17, ry: 1.14, color: [247, 239, 220] },
    { z: 4.6, rx: 0.98, ry: 1.0, color: [205, 58, 50] },
    { z: 6.3, rx: 0.6, ry: 0.66, color: [205, 58, 50] },
  ];
  const sides = 8;
  for (let s = 0; s < sections.length - 1; s += 1) {
    const a = sections[s];
    const b = sections[s + 1];
    for (let i = 0; i < sides; i += 1) {
      const a0 = (i / sides) * Math.PI * 2;
      const a1 = ((i + 1) / sides) * Math.PI * 2;
      const p0 = v(Math.cos(a0) * a.rx, Math.sin(a0) * a.ry, a.z);
      const p1 = v(Math.cos(a1) * a.rx, Math.sin(a1) * a.ry, a.z);
      const p2 = v(Math.cos(a1) * b.rx, Math.sin(a1) * b.ry, b.z);
      const p3 = v(Math.cos(a0) * b.rx, Math.sin(a0) * b.ry, b.z);
      push([p0, p1, p2, p3], b.color);
    }
  }

  // Spinner cone.
  const tip = v(0, 0, 7.35);
  for (let i = 0; i < sides; i += 1) {
    const a0 = (i / sides) * Math.PI * 2;
    const a1 = ((i + 1) / sides) * Math.PI * 2;
    push([
      v(Math.cos(a0) * 0.45, Math.sin(a0) * 0.5, 6.35),
      v(Math.cos(a1) * 0.45, Math.sin(a1) * 0.5, 6.35),
      tip,
    ], [255, 199, 94]);
  }

  // Main wing, with a touch of dihedral and tapered tips.
  const wing = [
    v(0.4, -0.18, -1.75), v(9.1, 0.12, -0.1), v(9.1, 0.16, 0.72), v(0.4, -0.14, 1.45),
  ];
  push(wing, [208, 62, 54]);
  push(wing.map((p) => v(p.x, p.y - 0.2, p.z)).reverse(), [158, 44, 39]);
  push([v(-0.4, -0.18, -1.75), v(-9.1, 0.12, -0.1), v(-9.1, 0.16, 0.72), v(-0.4, -0.14, 1.45)], [208, 62, 54]);
  push([v(-0.4, -0.18, -1.75), v(-9.1, 0.12, -0.1), v(-9.1, 0.16, 0.72), v(-0.4, -0.14, 1.45)].map((p) => v(p.x, p.y - 0.2, p.z)).reverse(), [158, 44, 39]);

  // Wingtip stripes.
  push([v(8.2, 0.14, -0.05), v(9.12, 0.16, -0.08), v(9.12, 0.18, 0.7), v(8.2, 0.16, 0.62)], [247, 239, 220]);
  push([v(-8.2, 0.14, -0.05), v(-9.12, 0.16, -0.08), v(-9.12, 0.18, 0.7), v(-8.2, 0.16, 0.62)], [247, 239, 220]);

  // Tailplane.
  push([v(0.2, 0.05, -6.35), v(3.9, 0.16, -6.0), v(3.9, 0.16, -5.35), v(0.2, 0.05, -5.05)], [208, 62, 54]);
  push([v(-0.2, 0.05, -6.35), v(-3.9, 0.16, -6.0), v(-3.9, 0.16, -5.35), v(-0.2, 0.05, -5.05)], [208, 62, 54]);

  // Fin and rudder: two shaded faces give the tail real thickness.
  for (const side of [-1, 1]) {
    const x = side * 0.09;
    push([v(x, 0.55, -5.15), v(x, 2.85, -6.0), v(x, 2.85, -6.55), v(x, 0.55, -6.95)], side < 0 ? [158, 44, 39] : [211, 64, 55]);
    push([v(x * 1.02, 0.62, -6.72), v(x * 1.02, 2.7, -6.42), v(x * 1.02, 2.7, -6.58), v(x * 1.02, 0.62, -6.9)], [247, 239, 220]);
  }

  // Canopy: four dark panes over a cream frame, tall enough to read at chase distance.
  push([v(0.72, 0.78, 2.55), v(0.56, 1.62, 1.05), v(0, 1.72, 0.2), v(0, 1.2, 2.72)], [30, 62, 84], true);
  push([v(-0.72, 0.78, 2.55), v(-0.56, 1.62, 1.05), v(0, 1.72, 0.2), v(0, 1.2, 2.72)], [24, 52, 72], true);
  push([v(0.72, 0.78, 2.55), v(0.56, 1.62, 1.05), v(0.58, 1.5, 0.15), v(0.78, 0.72, 1.2)], [46, 92, 116], true);
  push([v(-0.72, 0.78, 2.55), v(-0.56, 1.62, 1.05), v(-0.58, 1.5, 0.15), v(-0.78, 0.72, 1.2)], [40, 82, 106], true);
  // Frame highlights along the canopy sill.
  push([v(0.78, 0.7, 1.2), v(0.58, 1.46, 0.2), v(0.5, 1.4, 0.1), v(0.68, 0.66, 1.05)], [247, 239, 220]);

  // Engine exhaust and a warm cowl ring.
  push([v(0.7, -0.42, 4.9), v(1.16, -0.6, 5.5), v(1.16, -0.38, 5.9), v(0.7, -0.25, 5.4)], [74, 78, 82]);
  push([v(-0.7, -0.42, 4.9), v(-1.16, -0.6, 5.5), v(-1.16, -0.38, 5.9), v(-0.7, -0.25, 5.4)], [74, 78, 82]);

  return faces;
}

export function createRenderer(canvas, terrain, seed) {
  const ctx = canvas.getContext('2d', { alpha: false });
  const clouds = makeClouds(seed);
  const planeModel = makeAircraftModel();
  const colorCache = new Map();
  const cloudSpriteCache = new Map();
  let width = 1;
  let height = 1;
  let dpr = 1;
  let camera = null;

  function cloudSprite(pal, variant) {
    const key = `${pal.cloud.join(',')}|${pal.cloudShade.join(',')}|${variant}`;
    let sprite = cloudSpriteCache.get(key);
    if (sprite) return sprite;

    sprite = document.createElement('canvas');
    sprite.width = 320;
    sprite.height = 180;
    const g = sprite.getContext('2d');
    const rng = createRandom((0x51f15e + variant * 7919) >>> 0);
    const baseY = 126;

    // A soft shadow under the cloud gives it volume against the sky.
    g.save();
    g.translate(160, baseY + 16);
    g.scale(1, 0.24);
    const shadow = g.createRadialGradient(0, 0, 0, 0, 0, 150);
    shadow.addColorStop(0, `rgba(${pal.cloudShade.join(',')},0.42)`);
    shadow.addColorStop(1, `rgba(${pal.cloudShade.join(',')},0)`);
    g.fillStyle = shadow;
    g.beginPath();
    g.arc(0, 0, 150, 0, Math.PI * 2);
    g.fill();
    g.restore();

    const puffs = [];
    for (let index = 0; index < 7; index += 1) {
      const t = (index + 0.5) / 7;
      puffs.push({
        x: clamp(52 + t * 216 + rng.range(-10, 10), 40, 280),
        y: baseY - 4 - Math.sin(t * Math.PI) * 19 + rng.range(-6, 6),
        r: 24 + Math.sin(t * Math.PI) * 29 + rng.range(-5, 5),
      });
    }
    for (let index = 0; index < 5; index += 1) {
      puffs.push({
        x: 98 + rng.range(0, 124),
        y: baseY - 30 - rng.range(0, 20),
        r: 20 + rng.range(0, 17),
      });
    }
    puffs.sort((a, b) => a.y - b.y);
    for (const puff of puffs) {
      const grad = g.createRadialGradient(
        puff.x - puff.r * 0.28, puff.y - puff.r * 0.34, puff.r * 0.1,
        puff.x, puff.y, puff.r,
      );
      grad.addColorStop(0, `rgba(${pal.cloud.join(',')},0.96)`);
      grad.addColorStop(0.55, `rgba(${pal.cloud.join(',')},0.62)`);
      grad.addColorStop(1, `rgba(${pal.cloud.join(',')},0)`);
      g.fillStyle = grad;
      g.beginPath();
      g.arc(puff.x, puff.y, puff.r, 0, Math.PI * 2);
      g.fill();
    }

    // Warm shade along the underside only.
    g.globalCompositeOperation = 'source-atop';
    const shade = g.createLinearGradient(0, 66, 0, 150);
    shade.addColorStop(0, `rgba(${pal.cloudShade.join(',')},0)`);
    shade.addColorStop(1, `rgba(${pal.cloudShade.join(',')},0.7)`);
    g.fillStyle = shade;
    g.fillRect(0, 0, 320, 180);
    g.globalCompositeOperation = 'source-over';

    cloudSpriteCache.set(key, sprite);
    return sprite;
  }

  function resize() {
    const nextDpr = Math.min(window.devicePixelRatio || 1, 2);
    const nextWidth = Math.max(320, canvas.clientWidth || window.innerWidth);
    const nextHeight = Math.max(240, canvas.clientHeight || window.innerHeight);
    if (nextWidth === width && nextHeight === height && nextDpr === dpr) return;
    width = nextWidth;
    height = nextHeight;
    dpr = nextDpr;
    canvas.width = Math.round(width * dpr);
    canvas.height = Math.round(height * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  function makeCamera(state) {
    if (state.view === 'cockpit') {
      const basis = flightBasis(state);
      const pos = {
        x: state.pos.x + basis.up.x * CAMERA.cockpitHeight + basis.forward.x * CAMERA.cockpitForward,
        y: state.pos.y + basis.up.y * CAMERA.cockpitHeight + basis.forward.y * CAMERA.cockpitForward,
        z: state.pos.z + basis.up.z * CAMERA.cockpitHeight + basis.forward.z * CAMERA.cockpitForward,
      };
      const view = basisFrom(state.yaw, state.pitch - 0.025, state.roll);
      return { pos, ...view, focal: (height * 0.5) / Math.tan(CAMERA.fov * 0.5) };
    }
    const yaw = state.camera.yaw;
    const pitch = state.camera.pitch;
    const bank = state.camera.roll * 0.55;
    const f = forwardFrom(yaw, pitch);
    const right0 = normalize(v(f.z, 0, -f.x));
    const up0 = normalize(cross(f, right0));
    const pos = {
      x: state.pos.x - f.x * CAMERA.chaseDistance + up0.x * CAMERA.chaseHeight,
      y: state.pos.y - f.y * CAMERA.chaseDistance + up0.y * CAMERA.chaseHeight,
      z: state.pos.z - f.z * CAMERA.chaseDistance + up0.z * CAMERA.chaseHeight,
    };
    const shake = state.shake * (Math.sin(state.time * 31) * 0.35 + Math.sin(state.time * 17.3) * 0.2);
    const target = {
      x: state.pos.x + f.x * CAMERA.chaseLookAhead,
      y: state.pos.y + f.y * CAMERA.chaseLookAhead + 1.8,
      z: state.pos.z + f.z * CAMERA.chaseLookAhead,
    };
    const forward = normalize(v(target.x - pos.x, target.y - pos.y + shake, target.z - pos.z));
    const right = normalize(cross(UP, forward));
    const up = normalize(cross(forward, right));
    const cr = Math.cos(bank);
    const sr = Math.sin(bank);
    return {
      pos,
      forward,
      right: normalize(v(right.x * cr - up.x * sr, right.y * cr - up.y * sr, right.z * cr - up.z * sr)),
      up: normalize(v(up.x * cr + right.x * sr, up.y * cr + right.y * sr, up.z * cr + right.z * sr)),
      focal: (height * 0.5) / Math.tan(CAMERA.fov * 0.5),
    };
  }

  function toCam(p, cam) {
    const dx = p.x - cam.pos.x;
    const dy = p.y - cam.pos.y;
    const dz = p.z - cam.pos.z;
    return {
      x: dx * cam.right.x + dy * cam.right.y + dz * cam.right.z,
      y: dx * cam.up.x + dy * cam.up.y + dz * cam.up.z,
      z: dx * cam.forward.x + dy * cam.forward.y + dz * cam.forward.z,
    };
  }

  function projectCam(p, cam) {
    if (p.z <= CAMERA.near) return null;
    return {
      x: width * 0.5 + (p.x / p.z) * cam.focal,
      y: height * 0.5 - (p.y / p.z) * cam.focal,
      scale: cam.focal / p.z,
      depth: p.z,
    };
  }

  function projectWorld(p) {
    if (!camera) return null;
    return projectCam(toCam(p, camera), camera);
  }

  function clipNear(points, near) {
    const out = [];
    const count = points.length;
    for (let index = 0; index < count; index += 1) {
      const a = points[index];
      const b = points[(index + 1) % count];
      const aIn = a.z > near;
      const bIn = b.z > near;
      if (aIn) out.push(a);
      if (aIn !== bIn) {
        const t = (near - a.z) / (b.z - a.z);
        out.push({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, z: near });
      }
    }
    return out;
  }

  function screenPolygon(points, cam) {
    const camPts = points.map((p) => toCam(p, cam));
    const clipped = clipNear(camPts, CAMERA.near);
    if (clipped.length < 3) return null;
    const screen = [];
    for (const p of clipped) {
      const s = projectCam(p, cam);
      if (s) screen.push(s);
    }
    return screen.length >= 3 ? screen : null;
  }

  function fillWorldPoly(points, fill, cam, alpha = 1, stroke = null, strokeWidth = 1) {
    const poly = screenPolygon(points, cam);
    if (!poly) return;
    ctx.beginPath();
    ctx.moveTo(poly[0].x, poly[0].y);
    for (let index = 1; index < poly.length; index += 1) ctx.lineTo(poly[index].x, poly[index].y);
    ctx.closePath();
    ctx.globalAlpha = alpha;
    ctx.fillStyle = fill;
    ctx.fill();
    if (stroke) {
      ctx.strokeStyle = stroke;
      ctx.lineWidth = strokeWidth;
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
  }

  function fogged(rgb, shade, fog, fogRgb, alpha = 1) {
    const qs = Math.round(shade * 20) / 20;
    const qf = Math.round(fog * 20) / 20;
    const key = `${rgb[0]},${rgb[1]},${rgb[2]}|${qs}|${qf}|${alpha}`;
    let style = colorCache.get(key);
    if (!style) {
      const r = Math.round((rgb[0] * qs) * (1 - qf) + fogRgb[0] * qf);
      const g = Math.round((rgb[1] * qs) * (1 - qf) + fogRgb[1] * qf);
      const b = Math.round((rgb[2] * qs) * (1 - qf) + fogRgb[2] * qf);
      style = alpha >= 1 ? `rgb(${clamp(r, 0, 255)},${clamp(g, 0, 255)},${clamp(b, 0, 255)})`
        : `rgba(${clamp(r, 0, 255)},${clamp(g, 0, 255)},${clamp(b, 0, 255)},${alpha})`;
      colorCache.set(key, style);
    }
    return style;
  }

  function drawSky(state, pal, cam) {
    const grad = ctx.createLinearGradient(0, 0, 0, height);
    grad.addColorStop(0, `rgb(${pal.sky[0].join(',')})`);
    grad.addColorStop(0.48, `rgb(${pal.sky[1].join(',')})`);
    grad.addColorStop(0.76, `rgb(${pal.sky[2].join(',')})`);
    grad.addColorStop(1, `rgb(${pal.sky[3].join(',')})`);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, width, height);

    const sunDir = normalize(v(pal.sunDir[0], pal.sunDir[1], pal.sunDir[2]));
    const sunWorld = {
      x: cam.pos.x + sunDir.x * 9000,
      y: cam.pos.y + sunDir.y * 9000,
      z: cam.pos.z + sunDir.z * 9000,
    };
    const sun = projectWorld(sunWorld);
    if (sun && sun.depth > 0) {
      const radius = Math.max(90, height * 0.22);
      const glow = ctx.createRadialGradient(sun.x, sun.y, 0, sun.x, sun.y, radius);
      glow.addColorStop(0, `rgba(${pal.sun.join(',')},0.95)`);
      glow.addColorStop(0.12, `rgba(${pal.sunGlow.join(',')},0.55)`);
      glow.addColorStop(0.42, `rgba(${pal.sunGlow.join(',')},0.16)`);
      glow.addColorStop(1, `rgba(${pal.sunGlow.join(',')},0)`);
      ctx.fillStyle = glow;
      ctx.fillRect(sun.x - radius, sun.y - radius, radius * 2, radius * 2);
      ctx.beginPath();
      ctx.arc(sun.x, sun.y, Math.max(12, height * 0.028), 0, Math.PI * 2);
      ctx.fillStyle = `rgb(${pal.sun.join(',')})`;
      ctx.shadowColor = `rgb(${pal.sunGlow.join(',')})`;
      ctx.shadowBlur = 40;
      ctx.fill();
      ctx.shadowBlur = 0;
    }

    for (const cloud of clouds) {
      const rel = ((cloud.azimuth - cam.forwardAzimuth + Math.PI * 3) % (Math.PI * 2)) - Math.PI;
      if (Math.abs(rel) > 1.05) continue;
      const dir = v(
        Math.sin(cloud.azimuth) * Math.cos(cloud.elevation),
        Math.sin(cloud.elevation),
        Math.cos(cloud.azimuth) * Math.cos(cloud.elevation),
      );
      const world = {
        x: cam.pos.x + dir.x * cloud.distance,
        y: cam.pos.y + dir.y * cloud.distance,
        z: cam.pos.z + dir.z * cloud.distance,
      };
      const camPoint = toCam(world, cam);
      if (camPoint.z <= CAMERA.near) continue;
      const p = projectCam(camPoint, cam);
      if (!p) continue;
      const w = cloud.width * p.scale * 1.5;
      const h = w * cloud.height;
      if (w < 3) continue;
      const alpha = cloud.alpha * clamp(1 - Math.abs(rel) / 1.15, 0, 1);
      const sprite = cloudSprite(pal, cloud.variant);
      ctx.save();
      ctx.globalAlpha = clamp(alpha, 0, 1);
      if (cloud.flip) {
        ctx.translate(p.x, p.y);
        ctx.scale(-1, 1);
        ctx.drawImage(sprite, -w * 0.5, -h * 0.5, w, h);
      } else {
        ctx.drawImage(sprite, p.x - w * 0.5, p.y - h * 0.5, w, h);
      }
      ctx.restore();
    }
  }

  function drawSkyline(state, pal, cam, distance, tint, snow, alpha) {
    const yaw = Math.atan2(cam.forward.x, cam.forward.z);
    const half = 0.92;
    const samples = 150;
    const points = [];
    for (let index = 0; index <= samples; index += 1) {
      const angle = yaw - half + (index / samples) * half * 2;
      const x = cam.pos.x + Math.sin(angle) * distance;
      const z = cam.pos.z + Math.cos(angle) * distance;
      const h = terrain.heightAt(x, z);
      const p = projectWorld({ x, y: h, z });
      if (p && p.depth > 0) points.push({ p, h });
    }
    if (points.length < 3) return;
    const grad = ctx.createLinearGradient(0, height * 0.2, 0, height * 0.75);
    grad.addColorStop(0, `rgba(${snow.join(',')},${alpha * 0.16})`);
    grad.addColorStop(0.32, `rgba(${tint.join(',')},${alpha})`);
    grad.addColorStop(1, `rgba(${pal.haze.join(',')},${alpha * 0.5})`);
    ctx.beginPath();
    ctx.moveTo(points[0].p.x, height);
    for (const point of points) ctx.lineTo(point.p.x, point.p.y);
    ctx.lineTo(points[points.length - 1].p.x, height);
    ctx.closePath();
    ctx.fillStyle = grad;
    ctx.fill();
  }

  function terrainColor(state, x, z, h, slope, shade, dist, pal) {
    let rgb;
    const seed = terrain.seed;
    if (h < -0.85) {
      const glint = 0.86 + 0.14 * Math.sin(x * 0.045 + z * 0.031 + state.time * 0.25);
      rgb = GROUND.water;
      shade = glint;
    } else if (h > 172 && slope < 0.62) {
      rgb = GROUND.snow;
      shade = 0.86 + 0.18 * shade;
    } else if (slope > 0.34 || h > 142) {
      const rockPick = hash2i(Math.floor(x / 55), Math.floor(z / 55), seed + 5);
      rgb = GROUND.rock[Math.floor(rockPick * GROUND.rock.length) % GROUND.rock.length];
    } else if (h < 92 && slope < 0.22 && Math.abs(x) < 1150) {
      const field = hash2i(Math.floor(x / 95), Math.floor(z / 78), seed + 19);
      rgb = GROUND.field[Math.floor(field * GROUND.field.length) % GROUND.field.length];
      shade *= 0.94 + 0.12 * hash2i(Math.floor(x / 30), Math.floor(z / 30), seed + 31);
    } else {
      const grassPick = hash2i(Math.floor(x / 48), Math.floor(z / 48), seed + 3);
      rgb = GROUND.grass[Math.floor(grassPick * GROUND.grass.length) % GROUND.grass.length];
    }
    const fog = smoothstep(520, 1320, dist) * pal.mist;
    return fogged(rgb, shade, fog, pal.haze);
  }

  function drawTerrain(state, pal, cam) {
    const step = 28;
    const radius = 1120;
    const centerX = Math.round(cam.pos.x / step) * step;
    const centerZ = Math.round(cam.pos.z / step) * step;
    const span = Math.ceil(radius / step);
    const cells = [];
    const fwdAz = Math.atan2(cam.forward.x, cam.forward.z);
    const sun = normalize(v(pal.sunDir[0], pal.sunDir[1], pal.sunDir[2]));

    for (let dz = -span; dz <= span; dz += 1) {
      const z0 = centerZ + dz * step;
      for (let dx = -span; dx <= span; dx += 1) {
        const x0 = centerX + dx * step;
        const cx = x0 + step * 0.5;
        const cz = z0 + step * 0.5;
        const dist = Math.hypot(cx - cam.pos.x, cz - cam.pos.z);
        if (dist > radius) continue;
        const bearing = Math.atan2(cx - cam.pos.x, cz - cam.pos.z);
        let rel = bearing - fwdAz;
        rel = ((rel + Math.PI * 3) % (Math.PI * 2)) - Math.PI;
        if (Math.abs(rel) > 1.05) continue;

        const h00 = terrain.heightAt(x0, z0);
        const h10 = terrain.heightAt(x0 + step, z0);
        const h11 = terrain.heightAt(x0 + step, z0 + step);
        const h01 = terrain.heightAt(x0, z0 + step);
        const h = (h00 + h10 + h11 + h01) * 0.25;
        const nx = h00 + h01 - h10 - h11;
        const nz = h00 + h10 - h01 - h11;
        const normal = normalize(v(nx, step * 2, nz));
        const shade = clamp(0.46 + dot(normal, sun) * 0.66, 0.36, 1.16);
        const slope = 1 - normal.y;
        cells.push({
          d: dist,
          pts: [
            { x: x0, y: h00, z: z0 },
            { x: x0 + step, y: h10, z: z0 },
            { x: x0 + step, y: h11, z: z0 + step },
            { x: x0, y: h01, z: z0 + step },
          ],
          color: terrainColor(state, cx, cz, h, slope, shade, dist, pal),
          water: h < -0.85,
        });
      }
    }
    cells.sort((a, b) => b.d - a.d);

    const waterStyle = fogged(GROUND.water, 0.95, 0.1, pal.haze);
    for (const cell of cells) {
      const style = cell.water ? waterStyle : cell.color;
      fillWorldPoly(cell.pts, style, cam, 1, style, 0.9);
    }
  }

  function drawScenery(state, pal, cam) {
    const items = [];
    for (const tree of terrain.trees) {
      const dist = Math.hypot(tree.x - cam.pos.x, tree.z - cam.pos.z);
      if (dist > 700) continue;
      const p = projectWorld({ x: tree.x, y: tree.h, z: tree.z });
      if (!p || p.depth <= 0) continue;
      items.push({ dist, kind: 'tree', tree, p });
    }
    for (const rock of terrain.rocks) {
      const dist = Math.hypot(rock.x - cam.pos.x, rock.z - cam.pos.z);
      if (dist > 500) continue;
      const p = projectWorld({ x: rock.x, y: rock.h, z: rock.z });
      if (!p || p.depth <= 0) continue;
      items.push({ dist, kind: 'rock', rock, p });
    }
    items.sort((a, b) => b.dist - a.dist);
    for (const item of items) {
      const p = item.p;
      if (item.kind === 'rock') {
        const size = clamp(p.scale * item.rock.scale * 5.2, 0.8, 26);
        const fog = smoothstep(220, 520, item.dist) * 0.55;
        const style = fogged([94, 90, 84], 0.88 + item.rock.tone, fog, pal.haze);
        ctx.fillStyle = style;
        ctx.beginPath();
        ctx.moveTo(p.x - size, p.y);
        ctx.lineTo(p.x - size * 0.58, p.y - size * 0.6);
        ctx.lineTo(p.x + size * 0.12, p.y - size * 0.78);
        ctx.lineTo(p.x + size * 0.8, p.y - size * 0.28);
        ctx.lineTo(p.x + size, p.y);
        ctx.closePath();
        ctx.fill();
        ctx.fillStyle = fogged([140, 134, 124], 0.95, fog, pal.haze);
        ctx.beginPath();
        ctx.ellipse(p.x - size * 0.15, p.y - size * 0.52, size * 0.3, size * 0.14, -0.35, 0, Math.PI * 2);
        ctx.fill();
        continue;
      }
      const tree = item.tree;
      const treeHeight = (tree.kind === 0 ? 15 : 11) * tree.scale;
      const top = projectWorld({ x: tree.x, y: tree.h + treeHeight, z: tree.z });
      if (!top) continue;
      const baseY = p.y;
      const topY = top.y;
      const crown = Math.max(1.5, (baseY - topY) * (tree.kind === 0 ? 0.62 : 0.55));
      const widthPx = clamp(p.scale * tree.scale * (tree.kind === 0 ? 3.2 : 4.2), 0.8, 42);
      const fog = smoothstep(260, 680, item.dist) * 0.55;
      const green = tree.kind === 0 ? [37, 70, 45] : [52, 82, 47];
      const style = fogged(green, 0.55 + tree.tone + clamp(-tree.h / 500, -0.1, 0.1), fog, pal.haze);
      ctx.fillStyle = style;
      if (tree.kind === 0) {
        ctx.beginPath();
        ctx.moveTo(p.x, topY);
        ctx.lineTo(p.x + widthPx, topY + crown);
        ctx.lineTo(p.x + widthPx * 0.35, topY + crown);
        ctx.lineTo(p.x + widthPx * 0.7, topY + crown * 1.4);
        ctx.lineTo(p.x - widthPx * 0.7, topY + crown * 1.4);
        ctx.lineTo(p.x - widthPx * 0.35, topY + crown);
        ctx.lineTo(p.x - widthPx, topY + crown);
        ctx.closePath();
        ctx.fill();
      } else {
        ctx.beginPath();
        ctx.ellipse(p.x, topY + crown * 0.55, widthPx, crown * 0.85, 0, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.strokeStyle = fogged([72, 54, 38], 0.8, fog, pal.haze);
      ctx.lineWidth = Math.max(0.6, widthPx * 0.1);
      ctx.beginPath();
      ctx.moveTo(p.x, baseY);
      ctx.lineTo(p.x, topY + crown * 0.9);
      ctx.stroke();
    }
  }

  function runwayQuad(runway, cx, cz, w, l, y) {
    const hd = runway.heading * DEG;
    const fx = Math.sin(hd);
    const fz = Math.cos(hd);
    const rx = Math.cos(hd);
    const rz = -Math.sin(hd);
    return [
      { x: cx + rx * w * 0.5 + fx * l * 0.5, y, z: cz + rz * w * 0.5 + fz * l * 0.5 },
      { x: cx - rx * w * 0.5 + fx * l * 0.5, y, z: cz - rz * w * 0.5 + fz * l * 0.5 },
      { x: cx - rx * w * 0.5 - fx * l * 0.5, y, z: cz - rz * w * 0.5 - fz * l * 0.5 },
      { x: cx + rx * w * 0.5 - fx * l * 0.5, y, z: cz + rz * w * 0.5 - fz * l * 0.5 },
    ];
  }

  function drawRunway(state, pal, cam, runway) {
    const centerZ = (runway.z0 + runway.z1) * 0.5;
    const length = runway.z1 - runway.z0;
    const y = runway.y;
    const dist = Math.hypot(runway.x - cam.pos.x, centerZ - cam.pos.z);
    if (dist > 1500) return;

    fillWorldPoly(runwayQuad(runway, runway.x, centerZ, runway.width + 12, length + 16, y - 0.08), '#3c423f', cam);
    fillWorldPoly(runwayQuad(runway, runway.x, centerZ, runway.width, length, y), '#2b3136', cam);
    fillWorldPoly(runwayQuad(runway, runway.x, centerZ, runway.width - 1.4, length - 2, y + 0.01), '#31383d', cam);

    // Edge lines.
    for (const side of [-1, 1]) {
      fillWorldPoly(runwayQuad(runway, runway.x + side * (runway.width * 0.5 - 1.1), centerZ, 0.8, length - 8, y + 0.03), 'rgba(238,238,226,0.85)', cam);
    }
    // Centreline dashes.
    for (let z = runway.z0 + 24; z < runway.z1 - 20; z += 30) {
      fillWorldPoly(runwayQuad(runway, runway.x, z, 1.1, 14, y + 0.03), 'rgba(240,238,222,0.9)', cam);
    }
    // Threshold piano keys at both ends.
    for (const end of [runway.z0 + 16, runway.z1 - 16]) {
      const sign = end < centerZ ? 1 : -1;
      for (let index = -3; index <= 3; index += 1) {
        if (index === 0) continue;
        fillWorldPoly(runwayQuad(runway, runway.x + index * 4.2, end + sign * 7, 2.1, 13, y + 0.035), 'rgba(242,240,224,0.9)', cam);
      }
    }
    // Touchdown bars.
    for (const offset of [-11, 11]) {
      for (const z of [runway.z0 + 75, runway.z0 + 140]) {
        fillWorldPoly(runwayQuad(runway, runway.x + offset, z, 2.4, 16, y + 0.035), 'rgba(238,236,220,0.72)', cam);
      }
    }

    // Runway number and name.
    const threshold = projectWorld({ x: runway.x, y: y + 0.1, z: runway.z0 + 44 });
    if (threshold && threshold.depth > 0 && threshold.depth < 900) {
      const size = clamp(threshold.scale * 9, 8, 54);
      ctx.save();
      ctx.font = `800 ${size}px "Segoe UI", Arial, sans-serif`;
      ctx.fillStyle = 'rgba(242,240,224,0.9)';
      ctx.textAlign = 'center';
      ctx.fillText(runway.code, threshold.x, threshold.y);
      ctx.restore();
    }
    const label = projectWorld({ x: runway.x + runway.width * 0.5 + 16, y: y + 1, z: runway.z0 + 30 });
    if (label && label.depth > 0 && label.depth < 520) {
      const size = clamp(label.scale * 4.2, 7, 22);
      glowGroundText(ctx, runway.name, label.x, label.y, size, pal);
    }

    // Edge and threshold lights.
    for (let z = runway.z0 + 20; z < runway.z1 - 10; z += 32) {
      for (const side of [-1, 1]) {
        const p = projectWorld({ x: runway.x + side * (runway.width * 0.5 + 1.4), y: y + 0.7, z });
        if (!p || p.depth <= 0) continue;
        drawLight(p, z % 64 === 0 ? '#ffd27a' : '#e9fbff', p.depth < 420 ? 3.2 : 1.7);
      }
    }
    for (let index = -4; index <= 4; index += 1) {
      const p = projectWorld({ x: runway.x + index * 4.2, y: y + 0.7, z: runway.z0 - 2 });
      if (!p || p.depth <= 0) continue;
      drawLight(p, '#77ffb2', p.depth < 600 ? 4.2 : 2.2);
    }
    // Approach light bars leading in.
    for (let step = 1; step <= 8; step += 1) {
      const z = runway.z0 - step * 24;
      for (const side of [-1, 1]) {
        const p = projectWorld({ x: runway.x + side * 2.2, y: y + 0.5, z });
        if (!p || p.depth <= 0) continue;
        drawLight(p, step % 2 === 0 ? '#ffd27a' : '#f4fbff', p.depth < 700 ? 3 : 1.4);
      }
    }
  }

  function glowGroundText(context, text, x, y, size, pal) {
    context.save();
    context.font = `700 ${size}px ${'"Cascadia Mono", "Consolas", monospace'}`;
    context.textAlign = 'center';
    context.fillStyle = `rgba(${pal.haze.join(',')},0.92)`;
    context.shadowColor = '#86e8ff';
    context.shadowBlur = 6;
    context.fillText(text, x, y);
    context.restore();
  }

  function drawLight(p, color, radius) {
    ctx.globalAlpha = 0.22;
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(p.x, p.y, radius * 2.4, 0, Math.PI * 2);
    ctx.fill();
    ctx.globalAlpha = 1;
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(p.x, p.y, radius, 0, Math.PI * 2);
    ctx.fill();
  }

  function drawBox(cam, pal, cx, cz, w, d, h, baseY, wall, roof) {
    const x0 = cx - w * 0.5;
    const x1 = cx + w * 0.5;
    const z0 = cz - d * 0.5;
    const z1 = cz + d * 0.5;
    const y0 = baseY;
    const y1 = baseY + h;
    const corners = [
      { x: x0, y: y0, z: z0 }, { x: x1, y: y0, z: z0 }, { x: x1, y: y0, z: z1 }, { x: x0, y: y0, z: z1 },
      { x: x0, y: y1, z: z0 }, { x: x1, y: y1, z: z0 }, { x: x1, y: y1, z: z1 }, { x: x0, y: y1, z: z1 },
    ];
    const faces = [
      { idx: [4, 5, 6, 7], shade: 1.0, color: roof },
      { idx: [0, 1, 5, 4], shade: 0.68, color: wall },
      { idx: [3, 2, 6, 7], shade: 0.82, color: wall },
      { idx: [0, 3, 7, 4], shade: 0.6, color: wall },
      { idx: [1, 2, 6, 5], shade: 0.9, color: wall },
    ];
    for (const face of faces) {
      const pts = face.idx.map((i) => corners[i]);
      fillWorldPoly(pts, fogged(face.color, face.shade, 0, pal.haze), cam);
    }
    return { x0, x1, z0, z1, y1 };
  }

  function drawAirfield(state, pal, cam) {
    for (const runway of RUNWAYS) drawRunway(state, pal, cam, runway);

    // A hangar, a control tower and a windsock anchor the home strip.
    const hangar = drawBox(cam, pal, -62, 128, 34, 46, 11, 0.45, [106, 118, 118], [62, 76, 80]);
    fillWorldPoly([
      { x: hangar.x1 + 0.08, y: 1.4, z: 111 },
      { x: hangar.x1 + 0.08, y: 9.2, z: 111 },
      { x: hangar.x1 + 0.08, y: 9.2, z: 145 },
      { x: hangar.x1 + 0.08, y: 1.4, z: 145 },
    ], fogged([48, 60, 66], 0.9, 0, pal.haze), cam);
    drawBox(cam, pal, 64, 82, 8, 8, 15, 0.4, [142, 148, 142], [80, 92, 96]);
    drawBox(cam, pal, 64, 82, 11, 11, 4, 15.4, [92, 160, 178], [46, 74, 84]);

    const pole = projectWorld({ x: -34, y: 0.5, z: 58 });
    const sock = projectWorld({ x: -34, y: 6.2, z: 58 });
    if (pole && sock) {
      ctx.strokeStyle = 'rgba(226, 234, 230, 0.8)';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(pole.x, pole.y);
      ctx.lineTo(sock.x, sock.y);
      ctx.stroke();
      const dir = Math.sin(state.time * 0.7) * 4;
      ctx.fillStyle = '#ff8a4c';
      ctx.beginPath();
      ctx.moveTo(sock.x, sock.y);
      ctx.lineTo(sock.x + 18 + dir, sock.y - 6);
      ctx.lineTo(sock.x + 18 + dir, sock.y + 5);
      ctx.closePath();
      ctx.fill();
    }
  }

  function drawRing(ctx, state, ring, cam, pal, alpha = 1) {
    const points = [];
    const segments = 40;
    for (let index = 0; index < segments; index += 1) {
      const a = (index / segments) * Math.PI * 2;
      points.push({
        x: ring.x + ring.right.x * Math.cos(a) * ring.r + ring.up.x * Math.sin(a) * ring.r,
        y: ring.y + ring.right.y * Math.cos(a) * ring.r + ring.up.y * Math.sin(a) * ring.r,
        z: ring.z + ring.right.z * Math.cos(a) * ring.r + ring.up.z * Math.sin(a) * ring.r,
      });
    }
    const poly = screenPolygon(points, cam);
    if (!poly) return;
    const isNext = ring.index === state.nextRing;
    const color = ring.passed ? '#79f2b0' : isNext ? '#ffc75e' : '#86e8ff';
    const pulse = isNext ? 0.75 + 0.25 * Math.sin(state.time * 4) : 1;
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.beginPath();
    ctx.moveTo(poly[0].x, poly[0].y);
    for (let index = 1; index < poly.length; index += 1) ctx.lineTo(poly[index].x, poly[index].y);
    ctx.closePath();
    ctx.fillStyle = ring.passed ? 'rgba(121,242,176,0.035)' : isNext ? 'rgba(255,199,94,0.05)' : 'rgba(134,232,255,0.035)';
    ctx.fill();
    ctx.strokeStyle = color;
    ctx.shadowColor = color;
    ctx.shadowBlur = (isNext ? 22 : 8) * alpha;
    const baseWidth = clamp((poly[0].depth || 200) * 0.02, 2, 9);
    ctx.globalAlpha = 0.2 * pulse * alpha;
    ctx.lineWidth = baseWidth * 3.4;
    ctx.stroke();
    ctx.globalAlpha = 0.6 * pulse * alpha;
    ctx.lineWidth = baseWidth * 1.5;
    ctx.stroke();
    ctx.globalAlpha = 1 * alpha;
    ctx.lineWidth = Math.max(1.2, baseWidth * 0.5);
    ctx.stroke();
    ctx.restore();

    // Four gate ticks, drawn outward from the rim.
    const centre = projectWorld({ x: ring.x, y: ring.y, z: ring.z });
    if (centre) {
      const ticks = [[0, 1], [1, 0], [0, -1], [-1, 0]];
      for (const [du, dv] of ticks) {
        const inner = projectWorld({
          x: ring.x + ring.right.x * du * ring.r + ring.up.x * dv * ring.r,
          y: ring.y + ring.right.y * du * ring.r + ring.up.y * dv * ring.r,
          z: ring.z + ring.right.z * du * ring.r + ring.up.z * dv * ring.r,
        });
        const outer = projectWorld({
          x: ring.x + ring.right.x * du * ring.r * 1.14 + ring.up.x * dv * ring.r * 1.14,
          y: ring.y + ring.right.y * du * ring.r * 1.14 + ring.up.y * dv * ring.r * 1.14,
          z: ring.z + ring.right.z * du * ring.r * 1.14 + ring.up.z * dv * ring.r * 1.14,
        });
        if (!inner || !outer) continue;
        ctx.strokeStyle = color;
        ctx.globalAlpha = 0.8 * alpha;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(inner.x, inner.y);
        ctx.lineTo(outer.x, outer.y);
        ctx.stroke();
      }
      ctx.globalAlpha = 1;
      if (isNext && centre.depth > 0) {
        const radiusPx = centre.scale * ring.r;
        const size = clamp(radiusPx * 0.17, 11, 22);
        const labelX = clamp(centre.x, 70, width - 70);
        const labelY = Math.max(size + 8, centre.y - radiusPx - 12);
        ctx.save();
        ctx.font = `700 ${size}px "Cascadia Mono", Consolas, monospace`;
        ctx.textAlign = 'center';
        ctx.lineWidth = Math.max(3, size * 0.32);
        ctx.strokeStyle = 'rgba(6, 16, 26, 0.66)';
        ctx.strokeText(`GATE ${ring.index + 1}`, labelX, labelY);
        ctx.fillStyle = '#ffc75e';
        ctx.shadowColor = '#ffc75e';
        ctx.shadowBlur = 10;
        ctx.fillText(`GATE ${ring.index + 1}`, labelX, labelY);
        ctx.restore();
      }
    }
  }

  function drawRings(state, pal, cam) {
    const visible = [];
    for (const ring of state.rings) {
      if (ring.index > state.nextRing + 1) continue;
      if (ring.passed) continue;
      const dist = Math.hypot(ring.x - cam.pos.x, ring.z - cam.pos.z);
      if (dist > 2800) continue;
      visible.push({ dist, ring });
    }
    visible.sort((a, b) => b.dist - a.dist);
    for (const item of visible) {
      const alpha = item.ring.index === state.nextRing ? 1 : 0.15;
      drawRing(ctx, state, item.ring, cam, pal, alpha);
    }
  }

  function drawTrails(state, cam, pal) {
    if (state.history.length < 2) return;
    ctx.save();
    ctx.lineCap = 'round';
    for (const side of ['l', 'r']) {
      for (let index = 1; index < state.history.length; index += 1) {
        const a = projectWorld(state.history[index - 1][side]);
        const b = projectWorld(state.history[index][side]);
        if (!a || !b) continue;
        const t = index / state.history.length;
        ctx.globalAlpha = t * 0.26;
        ctx.strokeStyle = '#eafcff';
        ctx.lineWidth = 1 + t * 1.6;
        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
        ctx.stroke();
      }
    }
    ctx.restore();
  }

  function drawParticles(state, cam) {
    for (const p of state.particles) {
      const s = projectWorld(p);
      if (!s) continue;
      const alpha = clamp(p.life / p.maxLife, 0, 1);
      const size = clamp(s.scale * p.size, 0.6, 7);
      ctx.globalAlpha = alpha;
      ctx.fillStyle = p.color;
      ctx.beginPath();
      ctx.arc(s.x, s.y, size, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  }

  function shadePlaneColor(rgb, shade, glass) {
    const style = fogged(rgb, shade, 0, PALETTES.day.haze, glass ? 0.82 : 1);
    return style;
  }

  function drawAircraft(state, cam, pal) {
    const basis = flightBasis(state);
    const toWorld = (p) => ({
      x: state.pos.x + basis.right.x * p.x + basis.up.x * p.y + basis.forward.x * p.z,
      y: state.pos.y + basis.right.y * p.x + basis.up.y * p.y + basis.forward.y * p.z,
      z: state.pos.z + basis.right.z * p.x + basis.up.z * p.y + basis.forward.z * p.z,
    });
    const sun = normalize(v(pal.sunDir[0], pal.sunDir[1], pal.sunDir[2]));

    // Ground shadow, faded with height.
    const ground = terrain.heightAt(state.pos.x, state.pos.z);
    const altitude = state.pos.y - ground;
    if (altitude < 110) {
      const shadowPoint = projectWorld({ x: state.pos.x, y: ground + 0.15, z: state.pos.z });
      if (shadowPoint && shadowPoint.depth > 0) {
        const rx = clamp(shadowPoint.scale * 10, 2, 38);
        ctx.globalAlpha = clamp(0.32 - altitude / 460, 0.03, 0.32);
        ctx.fillStyle = '#04120d';
        ctx.beginPath();
        ctx.ellipse(shadowPoint.x, shadowPoint.y, rx, rx * 0.3, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.globalAlpha = 1;
      }
    }

    const drawList = [];
    for (const face of planeModel) {
      const world = face.pts.map(toWorld);
      const centroid = world.reduce((acc, p) => {
        acc.x += p.x / world.length;
        acc.y += p.y / world.length;
        acc.z += p.z / world.length;
        return acc;
      }, { x: 0, y: 0, z: 0 });
      const camPoint = toCam(centroid, cam);
      if (camPoint.z < CAMERA.near + 0.2) continue;
      const normal = normalize(cross(
        v(world[1].x - world[0].x, world[1].y - world[0].y, world[1].z - world[0].z),
        v(world[2].x - world[0].x, world[2].y - world[0].y, world[2].z - world[0].z),
      ));
      const shade = clamp(0.62 + Math.abs(dot(normal, sun)) * 0.48, 0.5, 1.15);
      drawList.push({ world, depth: camPoint.z, style: shadePlaneColor(face.color, shade, face.glass) });
    }
    drawList.sort((a, b) => b.depth - a.depth);
    for (const face of drawList) fillWorldPoly(face.world, face.style, cam);

    // Propeller disc and blades.
    const nose = toWorld({ x: 0, y: 0, z: 7.15 });
    const propPoints = [];
    for (let index = 0; index < 24; index += 1) {
      const a = (index / 24) * Math.PI * 2;
      propPoints.push({
        x: nose.x + basis.right.x * Math.cos(a) * 2.75 + basis.up.x * Math.sin(a) * 2.75,
        y: nose.y + basis.right.y * Math.cos(a) * 2.75 + basis.up.y * Math.sin(a) * 2.75,
        z: nose.z + basis.right.z * Math.cos(a) * 2.75 + basis.up.z * Math.sin(a) * 2.75,
      });
    }
    fillWorldPoly(propPoints, 'rgba(230,247,255,0.12)', cam, 0.9, 'rgba(230,247,255,0.24)', 1);
    const spin = state.time * (8 + state.throttle * 42);
    for (const blade of [0, Math.PI]) {
      const a = spin + blade;
      const tip = projectWorld({
        x: nose.x + basis.right.x * Math.cos(a) * 2.7 + basis.up.x * Math.sin(a) * 2.7,
        y: nose.y + basis.right.y * Math.cos(a) * 2.7 + basis.up.y * Math.sin(a) * 2.7,
        z: nose.z + basis.right.z * Math.cos(a) * 2.7 + basis.up.z * Math.sin(a) * 2.7,
      });
      const hub = projectWorld(nose);
      if (!tip || !hub) continue;
      ctx.strokeStyle = 'rgba(245, 250, 252, 0.28)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(hub.x, hub.y);
      ctx.lineTo(tip.x, tip.y);
      ctx.stroke();
    }

    // Navigation lights.
    const lights = [
      { local: { x: -9.2, y: 0.2, z: 0.2 }, color: '#ff5a4e' },
      { local: { x: 9.2, y: 0.2, z: 0.2 }, color: '#5affa2' },
      { local: { x: 0, y: 2.9, z: -6.2 }, color: '#f4fbff' },
    ];
    for (const light of lights) {
      const p = projectWorld(toWorld(light.local));
      if (!p || p.depth <= 0) continue;
      ctx.globalAlpha = 0.25;
      ctx.fillStyle = light.color;
      ctx.beginPath();
      ctx.arc(p.x, p.y, 5, 0, Math.PI * 2);
      ctx.fill();
      ctx.globalAlpha = 1;
      ctx.beginPath();
      ctx.arc(p.x, p.y, 2, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  function draw(state, screen) {
    resize();
    const pal = PALETTES[state.lighting] ?? PALETTES.day;
    const cam = makeCamera(state);
    cam.forwardAzimuth = Math.atan2(cam.forward.x, cam.forward.z);
    camera = cam;
    colorCache.clear();

    drawSky(state, pal, cam);
    drawSkyline(state, pal, cam, 2450, [132, 156, 168], [244, 248, 250], 0.78);
    drawSkyline(state, pal, cam, 1520, [91, 121, 113], [230, 238, 240], 0.9);
    drawTerrain(state, pal, cam);
    drawScenery(state, pal, cam);
    drawAirfield(state, pal, cam);
    drawRings(state, pal, cam);
    drawTrails(state, cam, pal);
    drawParticles(state, cam);
    if (state.view === 'chase') drawAircraft(state, cam, pal);

    const view = { width, height, project: projectWorld, state };
    if (screen === SCREEN.TITLE) {
      drawTitleScreen(ctx, state, view);
    } else if (screen === SCREEN.END) {
      drawHudForFrame(ctx, state, SCREEN.FLY, view);
      drawEndScreen(ctx, state, view);
    } else if (screen === SCREEN.PAUSED) {
      drawHudForFrame(ctx, state, SCREEN.FLY, view);
      drawPauseScreen(ctx, view);
    } else {
      drawHudForFrame(ctx, state, screen, view);
    }
  }

  resize();
  return { draw, resize, project: projectWorld, get width() { return width; }, get height() { return height; } };
}
