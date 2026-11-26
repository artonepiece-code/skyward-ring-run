// The glass cockpit: a heads-up display over every view, and a lit analogue panel in cockpit view.
// Everything is drawn from live flight state, so the tapes, needles and warning lights answer the
// aircraft rather than acting as decoration.
import {
  COLORS, MISSION_SECONDS, clamp, metersToFeet, msToKnots, wrapDeg, angleDelta, DEG,
} from './config.js';
import { headingDeg, nextRing } from './flight.js';

const MONO = '"Cascadia Mono", "Consolas", "SFMono-Regular", monospace';
const SANS = '"Segoe UI", "Arial", sans-serif';

function roundRect(ctx, x, y, w, h, r) {
  const radius = Math.min(r, w * 0.5, h * 0.5);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.lineTo(x + w - radius, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + radius);
  ctx.lineTo(x + w, y + h - radius);
  ctx.quadraticCurveTo(x + w, y + h, x + w - radius, y + h);
  ctx.lineTo(x + radius, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - radius);
  ctx.lineTo(x, y + radius);
  ctx.quadraticCurveTo(x, y, x + radius, y);
  ctx.closePath();
}

function glowText(ctx, text, x, y, options = {}) {
  const {
    font = `600 16px ${SANS}`,
    color = COLORS.cream,
    align = 'left',
    baseline = 'alphabetic',
    glow = COLORS.cyan,
    blur = 8,
  } = options;
  ctx.save();
  ctx.font = font;
  ctx.textAlign = align;
  ctx.textBaseline = baseline;
  ctx.fillStyle = color;
  ctx.shadowColor = glow;
  ctx.shadowBlur = blur;
  ctx.fillText(text, x, y);
  ctx.restore();
}

function hudPanel(ctx, x, y, w, h, accent = COLORS.cyan, alpha = 0.72) {
  ctx.save();
  const gradient = ctx.createLinearGradient(x, y, x, y + h);
  gradient.addColorStop(0, `rgba(8, 20, 32, ${alpha})`);
  gradient.addColorStop(1, 'rgba(5, 12, 21, 0.42)');
  ctx.fillStyle = gradient;
  roundRect(ctx, x, y, w, h, 6);
  ctx.fill();
  ctx.strokeStyle = 'rgba(126, 214, 240, 0.22)';
  ctx.lineWidth = 1;
  ctx.stroke();
  ctx.fillStyle = accent;
  ctx.globalAlpha = 0.9;
  ctx.fillRect(x, y + 8, 2, h - 16);
  ctx.restore();
}

function headingTape(ctx, state, view, u) {
  const { width } = view;
  const tapeW = 468 * u;
  const cx = width * 0.5;
  const y = 18 * u;
  const tapeH = 54 * u;
  const heading = headingDeg(state);

  hudPanel(ctx, cx - tapeW * 0.5, y, tapeW, tapeH, COLORS.amber, 0.5);
  ctx.save();
  ctx.beginPath();
  roundRect(ctx, cx - tapeW * 0.5, y, tapeW, tapeH, 6);
  ctx.clip();

  const pxPerDeg = 3.9 * u;
  for (let offset = -62; offset <= 62; offset += 5) {
    const deg = heading + offset;
    const x = cx + (deg - heading) * pxPerDeg;
    const major = Math.round(deg) % 10 === 0;
    const left = Math.abs(deg - heading);
    ctx.globalAlpha = clamp(1.1 - left / 78, 0.28, 1);
    ctx.strokeStyle = major ? 'rgba(255, 226, 176, 0.95)' : 'rgba(172, 218, 234, 0.62)';
    ctx.lineWidth = major ? 1.5 : 1;
    ctx.beginPath();
    ctx.moveTo(x, y + 8 * u);
    ctx.lineTo(x, y + (major ? 20 : 15) * u);
    ctx.stroke();

    if (Math.round(deg) % 30 === 0) {
      const show = wrapDeg(Math.round(deg));
      const cardinal = show === 0 ? 'N' : show === 90 ? 'E' : show === 180 ? 'S' : show === 270 ? 'W' : String(show).padStart(3, '0');
      ctx.font = `700 ${12 * u}px ${MONO}`;
      ctx.fillStyle = cardinal.length === 1 ? COLORS.amber : 'rgba(224, 242, 248, 0.86)';
      ctx.textAlign = 'center';
      ctx.fillText(cardinal, x, y + 38 * u);
    }
  }
  ctx.restore();

  ctx.save();
  ctx.fillStyle = COLORS.amber;
  ctx.shadowColor = COLORS.amber;
  ctx.shadowBlur = 10;
  ctx.beginPath();
  ctx.moveTo(cx - 6 * u, y + tapeH);
  ctx.lineTo(cx + 6 * u, y + tapeH);
  ctx.lineTo(cx, y + tapeH - 8 * u);
  ctx.closePath();
  ctx.fill();
  ctx.restore();

  const boxW = 76 * u;
  const boxH = 22 * u;
  const boxX = cx - boxW * 0.5;
  const boxY = y + tapeH + 2 * u;
  ctx.save();
  ctx.fillStyle = 'rgba(6, 16, 26, 0.78)';
  roundRect(ctx, boxX, boxY, boxW, boxH, 4);
  ctx.fill();
  ctx.strokeStyle = 'rgba(255, 199, 94, 0.3)';
  ctx.stroke();
  ctx.restore();
  glowText(ctx, `${String(Math.round(wrapDeg(heading))).padStart(3, '0')}°`, cx, boxY + 16 * u, {
    font: `700 ${14 * u}px ${MONO}`, color: COLORS.amber, align: 'center', glow: COLORS.amberHot, blur: 6,
  });
}

function altitudePanel(ctx, state, view, u) {
  const x = 24 * u;
  const y = 96 * u;
  const w = 158 * u;
  const h = 94 * u;
  hudPanel(ctx, x, y, w, h, COLORS.cyan);
  glowText(ctx, 'ALTITUDE', x + 14 * u, y + 20 * u, { font: `600 ${10 * u}px ${MONO}`, color: 'rgba(160, 204, 219, 0.72)', blur: 4 });
  const feet = Math.round(metersToFeet(state.pos.y));
  glowText(ctx, String(feet), x + 14 * u, y + 56 * u, { font: `700 ${31 * u}px ${MONO}`, color: COLORS.cream, glow: COLORS.cyan, blur: 10 });
  glowText(ctx, 'FT', x + 14 * u, y + 74 * u, { font: `600 ${10 * u}px ${MONO}`, color: COLORS.cyan, blur: 5 });
  const vs = Math.round(metersToFeet(state.verticalSpeed) * 60);
  glowText(ctx, `${vs >= 0 ? '+' : ''}${vs} FPM`, x + 14 * u, y + 88 * u, {
    font: `600 ${10 * u}px ${MONO}`, color: vs < -900 ? COLORS.red : 'rgba(160, 204, 219, 0.72)', blur: 4,
  });

  // Vertical tape with a moving bug.
  const tx = x + w - 28 * u;
  const ty = y + 14 * u;
  const th = h - 24 * u;
  ctx.save();
  ctx.strokeStyle = 'rgba(126, 214, 240, 0.3)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(tx, ty);
  ctx.lineTo(tx, ty + th);
  ctx.stroke();
  for (let i = 0; i <= 10; i += 1) {
    const tyy = ty + (i / 10) * th;
    ctx.globalAlpha = i % 5 === 0 ? 0.8 : 0.35;
    ctx.beginPath();
    ctx.moveTo(tx - 4 * u, tyy);
    ctx.lineTo(tx, tyy);
    ctx.stroke();
  }
  const bug = ty + th - clamp(feet / 9000, 0, 1) * th;
  ctx.fillStyle = COLORS.amber;
  ctx.shadowColor = COLORS.amber;
  ctx.shadowBlur = 7;
  ctx.beginPath();
  ctx.moveTo(tx - 6 * u, bug);
  ctx.lineTo(tx - 12 * u, bug - 4 * u);
  ctx.lineTo(tx - 12 * u, bug + 4 * u);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

function speedPanel(ctx, state, view, u) {
  const w = 152 * u;
  const x = view.width - 24 * u - w;
  const y = 96 * u;
  const h = 94 * u;
  hudPanel(ctx, x, y, w, h, COLORS.cyan);
  glowText(ctx, 'AIRSPEED', x + 14 * u, y + 20 * u, { font: `600 ${10 * u}px ${MONO}`, color: 'rgba(160, 204, 219, 0.72)', blur: 4 });
  const knots = Math.round(msToKnots(state.speed));
  glowText(ctx, String(knots), x + 14 * u, y + 56 * u, { font: `700 ${31 * u}px ${MONO}`, color: COLORS.cream, glow: COLORS.cyan, blur: 10 });
  glowText(ctx, 'KT', x + 14 * u, y + 74 * u, { font: `600 ${10 * u}px ${MONO}`, color: COLORS.cyan, blur: 5 });
  glowText(ctx, `M ${(state.speed / 340).toFixed(2)}`, x + 14 * u, y + 88 * u, { font: `600 ${10 * u}px ${MONO}`, color: 'rgba(160, 204, 219, 0.72)', blur: 4 });

  // Round airspeed gauge, lit and live.
  const gx = x + w - 37 * u;
  const gy = y + h * 0.5;
  const r = 25 * u;
  ctx.save();
  ctx.beginPath();
  ctx.arc(gx, gy, r, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(4, 10, 17, 0.86)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(134, 232, 255, 0.3)';
  ctx.stroke();
  const start = Math.PI * 0.75;
  const sweep = Math.PI * 1.5;
  for (let i = 0; i <= 10; i += 1) {
    const a = start + (i / 10) * sweep;
    const major = i % 5 === 0;
    ctx.strokeStyle = major ? COLORS.amber : 'rgba(190, 226, 238, 0.45)';
    ctx.beginPath();
    ctx.moveTo(gx + Math.cos(a) * (r - 3 * u), gy + Math.sin(a) * (r - 3 * u));
    ctx.lineTo(gx + Math.cos(a) * (r - (major ? 9 : 6) * u), gy + Math.sin(a) * (r - (major ? 9 : 6) * u));
    ctx.stroke();
  }
  const angle = start + clamp(knots / 260, 0, 1) * sweep;
  ctx.strokeStyle = COLORS.amber;
  ctx.shadowColor = COLORS.amber;
  ctx.shadowBlur = 7;
  ctx.lineWidth = 2 * u;
  ctx.beginPath();
  ctx.moveTo(gx, gy);
  ctx.lineTo(gx + Math.cos(angle) * (r - 8 * u), gy + Math.sin(angle) * (r - 8 * u));
  ctx.stroke();
  ctx.fillStyle = COLORS.cream;
  ctx.beginPath();
  ctx.arc(gx, gy, 2.5 * u, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

function missionPanel(ctx, state, view, u) {
  const x = 24 * u;
  const y = 20 * u;
  const w = 286 * u;
  const h = 60 * u;
  hudPanel(ctx, x, y, w, h, COLORS.amber, 0.66);
  glowText(ctx, 'SKYWARD // RING RUN', x + 14 * u, y + 18 * u, { font: `700 ${10 * u}px ${MONO}`, color: COLORS.amber, blur: 5 });
  glowText(ctx, String(state.score).padStart(6, '0'), x + 14 * u, y + 44 * u, { font: `700 ${24 * u}px ${MONO}`, color: COLORS.cream, glow: COLORS.amber, blur: 8 });
  glowText(ctx, 'SCORE', x + 128 * u, y + 43 * u, { font: `600 ${9 * u}px ${MONO}`, color: 'rgba(184, 214, 225, 0.62)', blur: 4 });
  const gates = Math.min(state.nextRing + 1, state.rings.length);
  glowText(ctx, `GATE ${gates}/${state.rings.length}`, x + w - 14 * u, y + 26 * u, {
    font: `700 ${11 * u}px ${MONO}`, color: COLORS.cyan, align: 'right', blur: 5,
  });
  glowText(ctx, state.combo > 1 ? `COMBO x${state.combo}` : 'COMBO —', x + w - 14 * u, y + 44 * u, {
    font: `600 ${10 * u}px ${MONO}`, color: state.combo > 1 ? COLORS.amber : 'rgba(184, 214, 225, 0.5)', align: 'right', blur: 4,
  });
}

function comboPopup(ctx, state, view, u) {
  if (state.comboPopupTimer <= 0 || state.over) return;
  const t = state.comboPopupTimer;
  const alpha = clamp(t / 0.25, 0, 1) * clamp((state.comboPopupDuration - (state.comboPopupDuration - t)) / 0.3, 0, 1);
  const y = view.height * 0.17 - (1 - clamp(t / state.comboPopupDuration, 0, 1)) * 18 * u;
  ctx.save();
  ctx.globalAlpha = clamp(alpha, 0, 1);
  const text = state.comboPopupText;
  ctx.font = `800 ${28 * u}px ${MONO}`;
  const w = ctx.measureText(text).width + 34 * u;
  const h = 40 * u;
  const x = view.width * 0.5 - w * 0.5;
  ctx.fillStyle = 'rgba(6, 16, 28, 0.72)';
  roundRect(ctx, x, y - 28 * u, w, h, 8);
  ctx.fill();
  ctx.strokeStyle = 'rgba(255, 199, 94, 0.45)';
  ctx.lineWidth = 1.5;
  ctx.stroke();
  glowText(ctx, text, view.width * 0.5, y, {
    font: `800 ${28 * u}px ${MONO}`, color: COLORS.amber, align: 'center', glow: COLORS.amberHot, blur: 18,
  });
  ctx.restore();
}

function sortiePanel(ctx, state, view, u) {
  const w = 224 * u;
  const x = view.width - 24 * u - w;
  const y = 20 * u;
  const h = 60 * u;
  hudPanel(ctx, x, y, w, h, state.clock > MISSION_SECONDS - 30 ? COLORS.red : COLORS.cyan, 0.66);
  const remaining = Math.max(0, MISSION_SECONDS - state.clock);
  const minutes = Math.floor(remaining / 60);
  const seconds = Math.floor(remaining % 60);
  glowText(ctx, 'TIME', x + 14 * u, y + 18 * u, { font: `600 ${9 * u}px ${MONO}`, color: 'rgba(184, 214, 225, 0.6)', blur: 4 });
  glowText(ctx, `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`, x + 14 * u, y + 43 * u, {
    font: `700 ${21 * u}px ${MONO}`, color: remaining < 30 ? COLORS.red : COLORS.cream, blur: 7,
  });
  glowText(ctx, `FUEL ${Math.round(state.fuel)}%`, x + w - 14 * u, y + 24 * u, {
    font: `600 ${10 * u}px ${MONO}`, color: state.fuel < 15 ? COLORS.red : COLORS.cyan, align: 'right', blur: 4,
  });
  const barW = 84 * u;
  const bx = x + w - 14 * u - barW;
  const by = y + 34 * u;
  ctx.fillStyle = 'rgba(255, 255, 255, 0.09)';
  ctx.fillRect(bx, by, barW, 5 * u);
  ctx.fillStyle = state.fuel < 15 ? COLORS.red : COLORS.amber;
  ctx.shadowColor = ctx.fillStyle;
  ctx.shadowBlur = 5;
  ctx.fillRect(bx, by, barW * (state.fuel / 100), 5 * u);
  ctx.shadowBlur = 0;
  glowText(ctx, `WIND 240/${Math.round(6 + state.speed * 0.09)}`, x + w - 14 * u, y + 52 * u, {
    font: `600 ${9 * u}px ${MONO}`, color: 'rgba(184, 214, 225, 0.55)', align: 'right', blur: 3,
  });
}

function throttleCard(ctx, state, view, u) {
  const x = 24 * u;
  const y = view.height - 96 * u;
  const w = 236 * u;
  const h = 72 * u;
  hudPanel(ctx, x, y, w, h, COLORS.amber, 0.5);
  glowText(ctx, 'THROTTLE', x + 14 * u, y + 18 * u, { font: `600 ${9 * u}px ${MONO}`, color: 'rgba(184, 214, 225, 0.6)', blur: 3 });
  glowText(ctx, `${Math.round(state.throttle * 100)}%`, x + w - 14 * u, y + 19 * u, {
    font: `700 ${13 * u}px ${MONO}`, color: COLORS.cream, align: 'right', blur: 5,
  });
  const bx = x + 14 * u;
  const by = y + 30 * u;
  const bw = w - 28 * u;
  ctx.fillStyle = 'rgba(255, 255, 255, 0.08)';
  ctx.fillRect(bx, by, bw, 7 * u);
  const grad = ctx.createLinearGradient(bx, 0, bx + bw, 0);
  grad.addColorStop(0, '#3fb9d8');
  grad.addColorStop(0.6, '#ffc75e');
  grad.addColorStop(1, '#ff8a4c');
  ctx.fillStyle = grad;
  ctx.shadowColor = COLORS.amber;
  ctx.shadowBlur = 6;
  ctx.fillRect(bx, by, bw * state.throttle, 7 * u);
  ctx.shadowBlur = 0;
  glowText(ctx, 'SHIFT / CTRL   •   WHEEL', x + 14 * u, y + 56 * u, {
    font: `600 ${9 * u}px ${MONO}`, color: 'rgba(184, 214, 225, 0.5)', blur: 3,
  });
  glowText(ctx, state.view === 'chase' ? 'C  COCKPIT VIEW' : 'C  CHASE VIEW', x + w - 14 * u, y + 56 * u, {
    font: `600 ${9 * u}px ${MONO}`, color: COLORS.cyan, align: 'right', blur: 4,
  });
}

function navCard(ctx, state, view, u) {
  const w = 250 * u;
  const x = view.width - 24 * u - w;
  const bottles = state.view === 'cockpit' ? 132 : 96;
  const y = view.height - bottles * u;
  const h = (bottles - 24) * u;
  hudPanel(ctx, x, y, w, h, COLORS.cyan, 0.52);
  const gate = nextRing(state);
  const target = gate
    ? { x: gate.x, y: gate.y, z: gate.z, label: `GATE ${gate.index + 1}`, sub: `${Math.round(gate.r * 2)} M APERTURE` }
    : { x: 0, y: 6, z: 2685, label: 'FARPOINT', sub: 'RUNWAY 27 • LAND' };
  const dist = Math.hypot(target.x - state.pos.x, target.z - state.pos.z);
  glowText(ctx, gate ? 'NEXT GATE' : 'FINAL', x + 14 * u, y + 18 * u, { font: `600 ${9 * u}px ${MONO}`, color: 'rgba(184, 214, 225, 0.6)', blur: 3 });
  glowText(ctx, target.label, x + 14 * u, y + 40 * u, { font: `700 ${17 * u}px ${MONO}`, color: gate ? COLORS.amber : COLORS.green, blur: 7 });
  glowText(ctx, dist > 1000 ? `${(dist / 1000).toFixed(2)} KM` : `${Math.round(dist)} M`, x + w - 14 * u, y + 40 * u, {
    font: `700 ${15 * u}px ${MONO}`, color: COLORS.cream, align: 'right', blur: 5,
  });
  glowText(ctx, target.sub, x + 14 * u, y + 59 * u, { font: `600 ${9 * u}px ${MONO}`, color: 'rgba(184, 214, 225, 0.5)', blur: 3 });

  // A compact bearing arrow toward the target, relative to the nose.
  const bearing = Math.atan2(target.x - state.pos.x, target.z - state.pos.z);
  const rel = wrapDeg((bearing - state.yaw) / DEG);
  const cx = x + w - 26 * u;
  const cy = y + h - 24 * u;
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(rel * DEG);
  ctx.fillStyle = COLORS.cyan;
  ctx.shadowColor = COLORS.cyan;
  ctx.shadowBlur = 5;
  ctx.beginPath();
  ctx.moveTo(0, -13 * u);
  ctx.lineTo(6 * u, -3 * u);
  ctx.lineTo(2 * u, -3 * u);
  ctx.lineTo(2 * u, 10 * u);
  ctx.lineTo(-2 * u, 10 * u);
  ctx.lineTo(-2 * u, -3 * u);
  ctx.lineTo(-6 * u, -3 * u);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
  glowText(ctx, 'TARGET', cx - 23 * u, cy + 3 * u, { font: `600 ${8 * u}px ${MONO}`, color: 'rgba(184, 214, 225, 0.45)', align: 'right', blur: 2 });
}

function reticle(ctx, state, view, u) {
  const cx = view.width * 0.5;
  const cy = view.height * 0.46;
  ctx.save();
  ctx.strokeStyle = 'rgba(220, 247, 255, 0.62)';
  ctx.lineWidth = 1.3;
  ctx.shadowColor = COLORS.cyan;
  ctx.shadowBlur = 6;

  // Bank scale.
  const r = 48 * u;
  ctx.beginPath();
  ctx.arc(cx, cy, r, -Math.PI * 0.72, -Math.PI * 0.28);
  ctx.stroke();
  for (let angle = -50; angle <= 50; angle += 25) {
    const a = -Math.PI * 0.5 + angle * DEG;
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(a) * r, cy + Math.sin(a) * r);
    ctx.lineTo(cx + Math.cos(a) * (r + (angle === 0 ? 8 : 5) * u), cy + Math.sin(a) * (r + (angle === 0 ? 8 : 5) * u));
    ctx.stroke();
  }
  ctx.fillStyle = COLORS.amber;
  const bankAngle = -Math.PI * 0.5 + clamp(state.roll / DEG, -55, 55) * DEG;
  ctx.beginPath();
  ctx.moveTo(cx + Math.cos(bankAngle) * (r + 2 * u), cy + Math.sin(bankAngle) * (r + 2 * u));
  ctx.lineTo(cx + Math.cos(bankAngle) * (r + 9 * u) + 4 * u, cy + Math.sin(bankAngle) * (r + 9 * u) + 4 * u);
  ctx.lineTo(cx + Math.cos(bankAngle) * (r + 9 * u) - 4 * u, cy + Math.sin(bankAngle) * (r + 9 * u) + 4 * u);
  ctx.closePath();
  ctx.fill();

  // Aircraft symbol and flight-path dot.
  ctx.strokeStyle = 'rgba(230, 252, 255, 0.9)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(cx, cy, 4 * u, 0, Math.PI * 2);
  ctx.moveTo(cx - 26 * u, cy);
  ctx.lineTo(cx - 12 * u, cy);
  ctx.moveTo(cx + 12 * u, cy);
  ctx.lineTo(cx + 26 * u, cy);
  ctx.moveTo(cx, cy - 4 * u);
  ctx.lineTo(cx, cy - 13 * u);
  ctx.stroke();
  ctx.restore();
}

function warningText(ctx, state, view, u) {
  if (!state.warning || state.over) return;
  const blink = Math.sin(state.time * 12) > -0.25;
  if (!blink) return;
  const color = state.warning === 'PULL UP' ? COLORS.red : COLORS.amber;
  glowText(ctx, state.warning, view.width * 0.5, view.height * 0.24, {
    font: `700 ${22 * u}px ${MONO}`, color, align: 'center', glow: color, blur: 16,
  });
}

function messageLine(ctx, state, view, u) {
  if (state.messageTimer <= 0 || state.over) return;
  const cockpit = state.view === 'cockpit';
  const y = view.height * (cockpit ? 0.655 : 0.825);
  const alpha = clamp(state.messageTimer, 0, 1);
  ctx.save();
  ctx.globalAlpha = alpha;
  const font = `700 ${15 * u}px ${MONO}`;
  ctx.font = font;
  const boxW = ctx.measureText(state.message).width + 30 * u;
  const boxH = 26 * u;
  ctx.fillStyle = 'rgba(4, 11, 18, 0.62)';
  roundRect(ctx, view.width * 0.5 - boxW * 0.5, y - 18 * u, boxW, boxH, 5);
  ctx.fill();
  ctx.strokeStyle = 'rgba(255, 199, 94, 0.22)';
  ctx.lineWidth = 1;
  ctx.stroke();
  glowText(ctx, state.message, view.width * 0.5, y, {
    font, color: COLORS.amber, align: 'center', glow: COLORS.amberHot, blur: 12,
  });
  ctx.restore();
}

function targetBracket(ctx, state, view, u) {
  const gate = nextRing(state);
  if (!gate) return;
  const p = view.project({ x: gate.x, y: gate.y, z: gate.z });
  if (!p || p.depth <= 0) return;
  const size = clamp(p.scale * gate.r * 1.35, 26 * u, 120 * u);
  ctx.save();
  ctx.translate(p.x, p.y);
  ctx.strokeStyle = 'rgba(255, 199, 94, 0.9)';
  ctx.lineWidth = 1.5;
  ctx.shadowColor = COLORS.amber;
  ctx.shadowBlur = 8;
  const arm = size * 0.42;
  const gap = size * 0.55;
  for (const [sx, sy] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
    ctx.beginPath();
    ctx.moveTo(sx * gap, sy * gap - sy * arm);
    ctx.lineTo(sx * gap, sy * gap);
    ctx.lineTo(sx * gap - sx * arm, sy * gap);
    ctx.stroke();
  }
  ctx.restore();
  glowText(ctx, `${Math.round(Math.hypot(gate.x - state.pos.x, gate.z - state.pos.z))} M`, p.x, p.y - size * 0.62, {
    font: `600 ${10 * u}px ${MONO}`, color: COLORS.amber, align: 'center', blur: 6,
  });
}

function drawDial(ctx, cx, cy, r, options) {
  const {
    label, value, unit, min, max, needle, majorEvery, minorEvery,
    format = (v) => (typeof v === 'number' ? String(Math.round(v)) : String(v)),
    card = false, heading = 0, pitch = 0, roll = 0, kind = 'speed',
  } = options;
  ctx.save();
  ctx.translate(cx, cy);

  // Bezel shadow and glass.
  ctx.beginPath();
  ctx.arc(0, 0, r, 0, Math.PI * 2);
  ctx.fillStyle = '#05090f';
  ctx.shadowColor = 'rgba(0, 0, 0, 0.8)';
  ctx.shadowBlur = 14;
  ctx.fill();
  ctx.shadowBlur = 0;

  ctx.beginPath();
  ctx.arc(0, 0, r - 3, 0, Math.PI * 2);
  const face = ctx.createRadialGradient(-r * 0.2, -r * 0.32, r * 0.1, 0, 0, r);
  face.addColorStop(0, '#17232f');
  face.addColorStop(0.62, '#0b1520');
  face.addColorStop(1, '#071019');
  ctx.fillStyle = face;
  ctx.fill();
  ctx.strokeStyle = 'rgba(155, 210, 226, 0.28)';
  ctx.lineWidth = 1.2;
  ctx.stroke();

  if (kind === 'attitude') {
    ctx.save();
    ctx.beginPath();
    ctx.arc(0, 0, r - 7, 0, Math.PI * 2);
    ctx.clip();
    ctx.rotate(-roll);
    ctx.translate(0, clamp(pitch * 1.6, -1, 1) * (r * 0.9));
    ctx.fillStyle = '#2f6c98';
    ctx.fillRect(-r, -r * 2, r * 2, r * 2);
    ctx.fillStyle = '#6b4a2f';
    ctx.fillRect(-r, 0, r * 2, r * 2);
    ctx.strokeStyle = 'rgba(247, 239, 220, 0.9)';
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.moveTo(-r, 0);
    ctx.lineTo(r, 0);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(247, 239, 220, 0.35)';
    ctx.lineWidth = 1;
    for (let step = -3; step <= 3; step += 1) {
      if (step === 0) continue;
      const y = step * r * 0.22;
      ctx.beginPath();
      ctx.moveTo(-r * 0.3, y);
      ctx.lineTo(r * 0.3, y);
      ctx.stroke();
    }
    ctx.restore();

    ctx.strokeStyle = COLORS.amber;
    ctx.lineWidth = 2.2;
    ctx.shadowColor = COLORS.amber;
    ctx.shadowBlur = 7;
    ctx.beginPath();
    ctx.moveTo(-r * 0.42, 0);
    ctx.lineTo(-r * 0.18, 0);
    ctx.moveTo(r * 0.18, 0);
    ctx.lineTo(r * 0.42, 0);
    ctx.arc(0, 0, 2.6, 0, Math.PI * 2);
    ctx.stroke();
    ctx.shadowBlur = 0;

    // Fixed bank pointer above the horizon.
    ctx.fillStyle = COLORS.amber;
    const bankA = -Math.PI * 0.5 + clamp(roll / DEG, -60, 60) * DEG;
    ctx.beginPath();
    ctx.moveTo(Math.cos(bankA) * (r - 7), Math.sin(bankA) * (r - 7));
    ctx.lineTo(Math.cos(bankA) * (r - 14) + 4, Math.sin(bankA) * (r - 14) + 4);
    ctx.lineTo(Math.cos(bankA) * (r - 14) - 4, Math.sin(bankA) * (r - 14) + 4);
    ctx.closePath();
    ctx.fill();
  } else if (card) {
    ctx.save();
    ctx.rotate(-heading * DEG);
    for (let deg = 0; deg < 360; deg += 5) {
      const a = deg * DEG - Math.PI * 0.5;
      const major = deg % 30 === 0;
      ctx.strokeStyle = major ? 'rgba(247, 239, 220, 0.8)' : 'rgba(160, 200, 216, 0.35)';
      ctx.lineWidth = major ? 1.3 : 0.8;
      ctx.beginPath();
      ctx.moveTo(Math.cos(a) * (r - 6), Math.sin(a) * (r - 6));
      ctx.lineTo(Math.cos(a) * (r - (major ? 13 : 10)), Math.sin(a) * (r - (major ? 13 : 10)));
      ctx.stroke();
      if (deg % 90 === 0) {
        const cardinal = ['N', 'E', 'S', 'W'][deg / 90];
        ctx.fillStyle = cardinal === 'N' ? COLORS.amber : 'rgba(226, 241, 246, 0.8)';
        ctx.font = `700 ${Math.round(r * 0.27)}px ${MONO}`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(cardinal, Math.cos(a) * (r - 26), Math.sin(a) * (r - 26));
      }
    }
    ctx.restore();

    // Fixed lubber line and aircraft silhouette.
    ctx.strokeStyle = COLORS.amber;
    ctx.shadowColor = COLORS.amber;
    ctx.shadowBlur = 6;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(0, -r + 6);
    ctx.lineTo(0, -r + 16);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(0, -r * 0.12);
    ctx.lineTo(-r * 0.2, 0);
    ctx.lineTo(0, r * 0.12);
    ctx.lineTo(r * 0.2, 0);
    ctx.closePath();
    ctx.stroke();
    ctx.shadowBlur = 0;
  } else {
    const start = Math.PI * 0.75;
    const sweep = Math.PI * 1.5;
    for (let v = min; v <= max + 0.001; v += minorEvery) {
      const t = (v - min) / (max - min);
      const a = start + t * sweep;
      const major = Math.abs(v % majorEvery) < 0.001;
      ctx.strokeStyle = major ? 'rgba(247, 239, 220, 0.82)' : 'rgba(160, 200, 216, 0.34)';
      ctx.lineWidth = major ? 1.4 : 0.8;
      ctx.beginPath();
      ctx.moveTo(Math.cos(a) * (r - 7), Math.sin(a) * (r - 7));
      ctx.lineTo(Math.cos(a) * (r - (major ? 15 : 11)), Math.sin(a) * (r - (major ? 15 : 11)));
      ctx.stroke();
      if (major && (max - min) / majorEvery <= 14) {
        ctx.fillStyle = 'rgba(226, 241, 246, 0.72)';
        ctx.font = `600 ${Math.max(7, Math.round(r * 0.12))}px ${MONO}`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(String(Math.round(v / (max > 2000 ? 1000 : 1))), Math.cos(a) * (r - 25), Math.sin(a) * (r - 25));
      }
    }
    const t = clamp((needle - min) / (max - min), 0, 1);
    const a = start + t * sweep;
    ctx.strokeStyle = COLORS.amber;
    ctx.shadowColor = COLORS.amber;
    ctx.shadowBlur = 8;
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(Math.cos(a) * (r - 12), Math.sin(a) * (r - 12));
    ctx.stroke();
    ctx.fillStyle = COLORS.cream;
    ctx.beginPath();
    ctx.arc(0, 0, 3, 0, Math.PI * 2);
    ctx.fill();
    ctx.shadowBlur = 0;
  }

  // Glass reflection.
  ctx.beginPath();
  ctx.arc(0, 0, r - 4, -Math.PI * 0.95, -Math.PI * 0.45);
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.09)';
  ctx.lineWidth = 3;
  ctx.stroke();

  ctx.restore();

  glowText(ctx, label, cx, cy + r + 14, {
    font: `600 ${Math.max(7, r * 0.15)}px ${MONO}`, color: 'rgba(166, 204, 219, 0.62)', align: 'center', blur: 3,
  });
  glowText(ctx, `${format(value)}${unit ? ` ${unit}` : ''}`, cx, cy + r + 28, {
    font: `700 ${Math.max(9, r * 0.19)}px ${MONO}`, color: COLORS.cream, align: 'center', glow: COLORS.cyan, blur: 5,
  });
}

export function drawInstrumentPanel(ctx, state, view, u) {
  const { width, height } = view;
  const panelTop = height * 0.695;
  const panelH = height - panelTop;
  ctx.save();

  // Dashboard body with a worn matt finish.
  const body = ctx.createLinearGradient(0, panelTop, 0, height);
  body.addColorStop(0, '#1b2833');
  body.addColorStop(0.08, '#101a24');
  body.addColorStop(1, '#070d13');
  ctx.fillStyle = body;
  ctx.beginPath();
  ctx.moveTo(0, panelTop + 18 * u);
  ctx.quadraticCurveTo(width * 0.5, panelTop - 10 * u, width, panelTop + 18 * u);
  ctx.lineTo(width, height);
  ctx.lineTo(0, height);
  ctx.closePath();
  ctx.fill();

  // Glare shield lip.
  ctx.strokeStyle = 'rgba(134, 232, 255, 0.18)';
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  ctx.moveTo(0, panelTop + 18 * u);
  ctx.quadraticCurveTo(width * 0.5, panelTop - 10 * u, width, panelTop + 18 * u);
  ctx.stroke();

  const dialR = Math.min(66 * u, height * 0.098);
  const cy = panelTop + panelH * 0.47;
  const xs = [width * 0.17, width * 0.385, width * 0.615, width * 0.83];

  drawDial(ctx, xs[0], cy, dialR, {
    label: 'AIRSPEED', value: Math.round(msToKnots(state.speed)), unit: 'KT',
    min: 0, max: 260, minorEvery: 10, majorEvery: 40, needle: msToKnots(state.speed),
  });
  drawDial(ctx, xs[1], cy, dialR, {
    label: 'ATTITUDE', value: `${state.pitch / DEG >= 0 ? '+' : ''}${Math.round(state.pitch / DEG)}°`,
    unit: 'PITCH', kind: 'attitude', pitch: state.pitch / DEG, roll: state.roll / DEG,
    min: 0, max: 1, needle: 0, minorEvery: 1, majorEvery: 1,
  });
  drawDial(ctx, xs[2], cy, dialR, {
    label: 'ALTITUDE', value: Math.round(metersToFeet(state.pos.y)), unit: 'FT',
    min: 0, max: 9000, minorEvery: 250, majorEvery: 1000, needle: metersToFeet(state.pos.y),
  });
  drawDial(ctx, xs[3], cy, dialR, {
    label: 'HEADING', value: String(Math.round(headingDeg(state))).padStart(3, '0'), unit: '°',
    card: true, heading: headingDeg(state), min: 0, max: 360, needle: headingDeg(state), minorEvery: 1, majorEvery: 1,
  });

  // Throttle and fuel strip on the far left of the panel.
  const stripX = width * 0.055;
  const stripTop = panelTop + panelH * 0.26;
  const stripH = panelH * 0.54;
  const drawStrip = (x, label, fraction, color, value) => {
    glowText(ctx, label, x, stripTop - 10 * u, { font: `600 ${8 * u}px ${MONO}`, color: 'rgba(170, 204, 216, 0.62)', align: 'center', blur: 2 });
    ctx.fillStyle = 'rgba(255, 255, 255, 0.08)';
    ctx.fillRect(x - 4 * u, stripTop, 8 * u, stripH);
    const grad = ctx.createLinearGradient(0, stripTop + stripH, 0, stripTop);
    grad.addColorStop(0, color[0]);
    grad.addColorStop(1, color[1]);
    ctx.fillStyle = grad;
    ctx.shadowColor = color[1];
    ctx.shadowBlur = 6;
    ctx.fillRect(x - 4 * u, stripTop + stripH * (1 - fraction), 8 * u, stripH * fraction);
    ctx.shadowBlur = 0;
    glowText(ctx, value, x, stripTop + stripH + 13 * u, { font: `700 ${9 * u}px ${MONO}`, color: COLORS.cream, align: 'center', blur: 3 });
  };
  drawStrip(stripX, 'THR', state.throttle, ['#2b7992', '#7fe7ff'], `${Math.round(state.throttle * 100)}%`);
  drawStrip(width - stripX, 'FUEL', state.fuel / 100, ['#8a4a2a', '#ffc75e'], `${Math.round(state.fuel)}%`);

  // Annunciator lights above the dials.
  const lights = [
    { label: 'MASTER', on: state.warning !== '' || state.over, color: COLORS.red },
    { label: 'GEAR', on: true, color: COLORS.green },
    { label: 'FLAPS 10', on: state.speed < 90, color: COLORS.amber },
    { label: 'FUEL PUMP', on: state.fuel > 8, color: COLORS.cyan },
  ];
  const lightW = 70 * u;
  const totalW = lights.length * lightW + (lights.length - 1) * 8 * u;
  let lx = (width - totalW) * 0.5;
  const ly = panelTop + panelH * 0.13;
  for (const light of lights) {
    ctx.fillStyle = light.on ? light.color : 'rgba(255, 255, 255, 0.05)';
    ctx.globalAlpha = light.on ? 0.22 : 0.08;
    roundRect(ctx, lx, ly, lightW, 18 * u, 2);
    ctx.fill();
    ctx.globalAlpha = 1;
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.09)';
    ctx.stroke();
    glowText(ctx, light.label, lx + lightW * 0.5, ly + 12 * u, {
      font: `600 ${7.5 * u}px ${MONO}`, color: light.on ? light.color : 'rgba(200, 220, 228, 0.3)', align: 'center', blur: light.on ? 5 : 0,
    });
    lx += lightW + 8 * u;
  }

  // Rivets and a faint reflection to sell the metal.
  for (let index = 0; index < 16; index += 1) {
    const rx = 24 * u + ((index * 97) % Math.max(1, width - 48 * u));
    const ry = panelTop + panelH - 9 * u - (index % 2) * 5 * u;
    ctx.fillStyle = 'rgba(255, 255, 255, 0.10)';
    ctx.beginPath();
    ctx.arc(rx, ry, 1.2 * u, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

function cockpitGlare(ctx, state, view, u) {
  const { width, height } = view;
  ctx.save();
  // Canopy bows and A-pillars.
  ctx.fillStyle = 'rgba(5, 9, 14, 0.88)';
  ctx.beginPath();
  ctx.moveTo(0, height * 0.08);
  ctx.quadraticCurveTo(width * 0.18, height * 0.02, width * 0.36, 0);
  ctx.lineTo(0, 0);
  ctx.closePath();
  ctx.fill();
  ctx.beginPath();
  ctx.moveTo(width, height * 0.08);
  ctx.quadraticCurveTo(width * 0.82, height * 0.02, width * 0.64, 0);
  ctx.lineTo(width, 0);
  ctx.closePath();
  ctx.fill();

  // Left and right canopy rails.
  const rail = ctx.createLinearGradient(0, 0, width * 0.18, 0);
  rail.addColorStop(0, 'rgba(4, 8, 13, 0.82)');
  rail.addColorStop(1, 'rgba(4, 8, 13, 0)');
  ctx.fillStyle = rail;
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.lineTo(width * 0.15, 0);
  ctx.lineTo(width * 0.05, height * 0.64);
  ctx.lineTo(0, height * 0.7);
  ctx.closePath();
  ctx.fill();
  const rail2 = ctx.createLinearGradient(width, 0, width * 0.82, 0);
  rail2.addColorStop(0, 'rgba(4, 8, 13, 0.82)');
  rail2.addColorStop(1, 'rgba(4, 8, 13, 0)');
  ctx.fillStyle = rail2;
  ctx.beginPath();
  ctx.moveTo(width, 0);
  ctx.lineTo(width * 0.85, 0);
  ctx.lineTo(width * 0.95, height * 0.64);
  ctx.lineTo(width, height * 0.7);
  ctx.closePath();
  ctx.fill();

  // Thin frame highlight and sun glint.
  ctx.strokeStyle = 'rgba(134, 232, 255, 0.16)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(width * 0.15, 0);
  ctx.lineTo(width * 0.05, height * 0.64);
  ctx.moveTo(width * 0.85, 0);
  ctx.lineTo(width * 0.95, height * 0.64);
  ctx.stroke();
  ctx.fillStyle = 'rgba(255, 255, 255, 0.035)';
  ctx.beginPath();
  ctx.moveTo(width * 0.58, 0);
  ctx.lineTo(width * 0.74, 0);
  ctx.lineTo(width * 0.6, height * 0.36);
  ctx.lineTo(width * 0.5, height * 0.24);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

export function drawHud(ctx, state, screen, view) {
  const u = clamp(view.height / 720, 0.72, 1.7);
  if (screen === 1) {
    headingTape(ctx, state, view, u);
    missionPanel(ctx, state, view, u);
    sortiePanel(ctx, state, view, u);
    altitudePanel(ctx, state, view, u);
    speedPanel(ctx, state, view, u);
    if (state.view !== 'cockpit') {
      throttleCard(ctx, state, view, u);
      navCard(ctx, state, view, u);
    }
    reticle(ctx, state, view, u);
    targetBracket(ctx, state, view, u);
    comboPopup(ctx, state, view, u);
    warningText(ctx, state, view, u);
    messageLine(ctx, state, view, u);
  }
}

export function drawTitleScreen(ctx, state, view) {
  const u = clamp(view.height / 720, 0.72, 1.7);
  const { width, height } = view;
  const grad = ctx.createLinearGradient(0, 0, 0, height);
  grad.addColorStop(0, 'rgba(3, 8, 14, 0.15)');
  grad.addColorStop(0.42, 'rgba(3, 8, 14, 0.5)');
  grad.addColorStop(1, 'rgba(3, 8, 14, 0.92)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, width, height);

  const cx = width * 0.5;
  glowText(ctx, 'SKYWARD', cx, height * 0.31, {
    font: `800 ${Math.round(84 * u)}px ${SANS}`, color: '#f7efdc', align: 'center', glow: '#79d7f2', blur: 26,
  });
  ctx.save();
  ctx.strokeStyle = 'rgba(255, 199, 94, 0.8)';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(cx - 160 * u, height * 0.345);
  ctx.lineTo(cx - 50 * u, height * 0.345);
  ctx.moveTo(cx + 50 * u, height * 0.345);
  ctx.lineTo(cx + 160 * u, height * 0.345);
  ctx.stroke();
  ctx.restore();
  glowText(ctx, 'R I N G   R U N', cx, height * 0.388, {
    font: `700 ${Math.round(25 * u)}px ${MONO}`, color: COLORS.amber, align: 'center', glow: COLORS.amberHot, blur: 14,
  });
  glowText(ctx, 'Eight gates. One lake valley. One runway waiting at Farpoint.', cx, height * 0.44, {
    font: `500 ${Math.round(14 * u)}px ${SANS}`, color: 'rgba(214, 236, 244, 0.78)', align: 'center', blur: 4,
  });

  const pulse = 0.55 + 0.45 * Math.sin(state.time * 3.2);
  ctx.save();
  ctx.globalAlpha = pulse;
  glowText(ctx, 'PRESS ENTER TO FLY', cx, height * 0.52, {
    font: `700 ${Math.round(18 * u)}px ${MONO}`, color: COLORS.cyan, align: 'center', glow: COLORS.cyan, blur: 16,
  });
  ctx.restore();

  // Controls, in two tidy columns.
  const panelW = Math.min(760 * u, width - 48 * u);
  const panelX = (width - panelW) * 0.5;
  const panelY = height * 0.6;
  const panelH = 128 * u;
  hudPanel(ctx, panelX, panelY, panelW, panelH, COLORS.amber, 0.72);
  const rowsA = [
    ['W / S', 'PITCH — CLIMB / DIVE'],
    ['A / D', 'ROLL — BANK LEFT / RIGHT'],
    ['Q / E', 'RUDDER'],
    ['SHIFT / CTRL', 'THROTTLE'],
  ];
  const rowsB = [
    ['MOUSE', 'HOLD + DRAG TO STEER'],
    ['SPACE', 'AIRBRAKE FOR LANDING'],
    ['C', 'CHASE / COCKPIT VIEW'],
    ['P / M', 'PAUSE / MUTE'],
  ];
  const colW = panelW * 0.46;
  rowsA.forEach(([key, text], index) => {
    const yy = panelY + 24 * u + index * 24 * u;
    glowText(ctx, key, panelX + 20 * u, yy, { font: `700 ${10 * u}px ${MONO}`, color: COLORS.amber, blur: 4 });
    glowText(ctx, text, panelX + 124 * u, yy, { font: `500 ${9 * u}px ${MONO}`, color: 'rgba(210, 232, 240, 0.7)', blur: 2 });
  });
  rowsB.forEach(([key, text], index) => {
    const yy = panelY + 24 * u + index * 24 * u;
    glowText(ctx, key, panelX + colW + 20 * u, yy, { font: `700 ${10 * u}px ${MONO}`, color: COLORS.amber, blur: 4 });
    glowText(ctx, text, panelX + colW + 124 * u, yy, { font: `500 ${9 * u}px ${MONO}`, color: 'rgba(210, 232, 240, 0.7)', blur: 2 });
  });

  glowText(ctx, 'Fly clean. Centre the gates. Grease the landing.', cx, height * 0.96, {
    font: `500 ${Math.round(11 * u)}px ${SANS}`, color: 'rgba(180, 214, 226, 0.55)', align: 'center', blur: 2,
  });
}

export function drawEndScreen(ctx, state, view) {
  const u = clamp(view.height / 720, 0.72, 1.7);
  const { width, height } = view;
  ctx.fillStyle = 'rgba(3, 8, 14, 0.72)';
  ctx.fillRect(0, 0, width, height);

  const panelW = Math.min(620 * u, width - 48 * u);
  const panelH = 424 * u;
  const x = (width - panelW) * 0.5;
  const y = (height - panelH) * 0.5;
  hudPanel(ctx, x, y, panelW, panelH, state.status === 'landed' ? COLORS.green : COLORS.red, 0.92);

  const landed = state.status === 'landed';
  const heading = landed ? 'MISSION COMPLETE' : state.status === 'timeout' ? 'OUT OF TIME' : 'AIRFRAME LOST';
  const color = landed ? COLORS.green : COLORS.red;
  glowText(ctx, heading, width * 0.5, y + 58 * u, {
    font: `800 ${30 * u}px ${SANS}`, color, align: 'center', glow: color, blur: 18,
  });
  glowText(ctx, state.reason, width * 0.5, y + 90 * u, {
    font: `500 ${11 * u}px ${SANS}`, color: 'rgba(220, 238, 244, 0.74)', align: 'center', blur: 3,
  });

  glowText(ctx, 'FINAL SCORE', width * 0.5, y + 138 * u, {
    font: `600 ${10 * u}px ${MONO}`, color: 'rgba(180, 212, 224, 0.62)', align: 'center', blur: 3,
  });
  glowText(ctx, String(state.score), width * 0.5, y + 186 * u, {
    font: `800 ${46 * u}px ${MONO}`, color: COLORS.cream, align: 'center', glow: COLORS.amber, blur: 18,
  });

  const rows = [
    ['GATES CLEARED', `${Math.min(state.nextRing, state.rings.length)} / ${state.rings.length}`],
    ['BEST COMBO', state.bestCombo > 0 ? `x${state.bestCombo}` : '—'],
    ['FUEL REMAINING', `${Math.round(state.fuel)}%`],
    ['TIME REMAINING', `${Math.max(0, MISSION_SECONDS - Math.round(state.clock))} S`],
  ];
  if (state.landing) {
    rows.push(['LANDING', `${state.landing.grade}  •  ${state.landing.runway}`]);
    rows.push(['TOUCHDOWN', `${Math.round(state.landing.speedKt)} KT  /  ${Math.round(state.landing.descent * 196.85)} FPM`]);
  }
  rows.forEach(([label, value], index) => {
    const yy = y + 222 * u + index * 24 * u;
    glowText(ctx, label, x + 54 * u, yy, { font: `600 ${10 * u}px ${MONO}`, color: 'rgba(184, 214, 225, 0.6)', blur: 2 });
    glowText(ctx, value, x + panelW - 54 * u, yy, { font: `700 ${11 * u}px ${MONO}`, color: COLORS.cream, align: 'right', blur: 4 });
  });

  const pulse = 0.55 + 0.45 * Math.sin(state.time * 3.2);
  ctx.save();
  ctx.globalAlpha = pulse;
  glowText(ctx, 'ENTER  FLY AGAIN', width * 0.5, y + panelH - 30 * u, {
    font: `700 ${15 * u}px ${MONO}`, color: COLORS.cyan, align: 'center', glow: COLORS.cyan, blur: 12,
  });
  ctx.restore();
}

export function drawPauseScreen(ctx, view) {
  const u = clamp(view.height / 720, 0.72, 1.7);
  ctx.fillStyle = 'rgba(3, 8, 14, 0.55)';
  ctx.fillRect(0, 0, view.width, view.height);
  glowText(ctx, 'PAUSED', view.width * 0.5, view.height * 0.45, {
    font: `800 ${40 * u}px ${SANS}`, color: COLORS.cream, align: 'center', glow: COLORS.cyan, blur: 20,
  });
  glowText(ctx, 'P TO RESUME', view.width * 0.5, view.height * 0.52, {
    font: `600 ${13 * u}px ${MONO}`, color: COLORS.cyan, align: 'center', blur: 8,
  });
}

export function drawHudForFrame(ctx, state, screen, view) {
  if (state.view === 'cockpit') {
    drawInstrumentPanel(ctx, state, view, clamp(view.height / 720, 0.72, 1.7));
    cockpitGlare(ctx, state, view, clamp(view.height / 720, 0.72, 1.7));
  }
  drawHud(ctx, state, screen, view);
}
