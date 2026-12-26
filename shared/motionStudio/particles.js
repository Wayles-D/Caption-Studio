/**
 * PARTICLES (V2.9.85) — confetti, sparks, snow, smoke: one part that throws
 * out many small pieces.
 *
 *   node.particles = {
 *     shape: 'paper' | 'dot' | 'soft' | 'streak' | 'star' | 'heart' | 'bubble' | 'square',
 *     colors: ['#…'],
 *     mode: 'burst' (all at once) | 'stream' (keeps coming),
 *     count          burst: how many; stream: how many a second
 *     every          burst: again every so many seconds (0 = once)
 *     start, until   seconds of scene time (until 0 = to the end; streams only)
 *     already        a stream that is in full flow from the first frame (snow)
 *     life, size, sizeEnd (times its size at the end), speed, angle, spread (degrees; angle 0 = right, -90 = up)
 *     gravity, drag, wander, spin, areaW, areaH (where they start: a box round the part)
 *     vary           0..1, how different they are from each other
 *     twinkle, leave (they stay behind where they were made while the part moves), seed
 *   }
 *
 * There is no simulation to run: each piece's place is worked out from its
 * number and the time alone, so any frame can be drawn on its own, in any
 * order, and the export matches the preview. Lengths are scene pixels.
 */
import { random01, noise1 } from '../motion/noise.js';

export const PARTICLE_SHAPES = ['paper', 'dot', 'soft', 'streak', 'star', 'heart', 'bubble', 'square'];
/** At most this many a burst, a second, and on screen at once. */
export const PARTICLE_LIMITS = { burst: 500, rate: 200, alive: 700, colours: 6 };

export const PARTICLE_DEFAULTS = {
  shape: 'paper', colors: ['#FF4D6D', '#FFC93C', '#4DD0E1', '#7C5CFF', '#FFFFFF'], mode: 'burst', count: 190, every: 0, start: 0, until: 0, already: false,
  life: 3, size: 42, sizeEnd: 1, speed: 2700, angle: -90, spread: 100, gravity: 1500, drag: 2, wander: 60, spin: 360, areaW: 0, areaH: 0,
  vary: 0.6, twinkle: false, leave: false, seed: 1
};

// `place`: where it goes on the frame when it is added (shares of the width and height); `area`: shares too.
const look = (id, label, icon, settings, o = {}) => ({ id, label, icon, settings: { ...PARTICLE_DEFAULTS, ...settings }, ...o });
export const PARTICLE_LOOKS = [
  look('confetti', 'Confetti', 'party', {}, { place: [0.5, 0.62] }),
  look('sparks', 'Sparks', 'sparkles', { shape: 'streak', colors: ['#FFF3C4', '#FFC93C', '#FF8A1E'], count: 110, life: 1.2, size: 9, sizeEnd: 0.2, speed: 1500, spread: 360, gravity: 1300, drag: 2.2, wander: 0, spin: 0, vary: 0.8 }),
  look('fireworks', 'Fireworks', 'star', { shape: 'dot', colors: ['#FF4D6D', '#FFC93C', '#4DD0E1', '#B388FF'], count: 170, every: 1.4, life: 1.9, size: 26, sizeEnd: 0.2, speed: 1500, spread: 360, gravity: 420, drag: 2.4, wander: 0, spin: 0, vary: 0.85, twinkle: true }, { place: [0.5, 0.35] }),
  look('snow', 'Snow', 'snowflake', { shape: 'soft', colors: ['#FFFFFF'], mode: 'stream', count: 28, already: true, life: 9, size: 26, speed: 190, angle: 90, spread: 24, gravity: 0, drag: 0, wander: 70, spin: 0, vary: 0.75 }, { place: [0.5, -0.04], area: [1.15, 0] }),
  look('rain', 'Rain', 'rain', { shape: 'streak', colors: ['#CFE6FF'], mode: 'stream', count: 110, already: true, life: 1.5, size: 4, speed: 2300, angle: 97, spread: 2, gravity: 0, drag: 0, wander: 0, spin: 0, vary: 0.4 }, { place: [0.55, -0.06], area: [1.3, 0] }),
  look('smoke', 'Smoke', 'cloud', { shape: 'soft', colors: ['#D9DEE8', '#AEB6C4'], mode: 'stream', count: 16, life: 3.4, size: 150, sizeEnd: 3.2, speed: 260, angle: -90, spread: 34, gravity: -40, drag: 0.5, wander: 90, spin: 0, vary: 0.5 }, { place: [0.5, 0.8] }),
  look('embers', 'Embers', 'flame', { shape: 'dot', colors: ['#FF8A1E', '#FFC93C', '#FF4A1C'], mode: 'stream', count: 40, already: true, life: 5, size: 17, sizeEnd: 0.3, speed: 330, angle: -90, spread: 36, gravity: -30, drag: 0, wander: 110, spin: 0, vary: 0.8, twinkle: true }, { place: [0.5, 1.03], area: [1.1, 0] }),
  look('dust', 'Gold dust', 'sun', { shape: 'dot', colors: ['#FFE9B0', '#FFD166', '#FFFFFF'], mode: 'stream', count: 30, already: true, life: 5, size: 17, speed: 60, angle: -90, spread: 360, gravity: 0, drag: 0, wander: 90, spin: 0, vary: 0.8, twinkle: true }, { place: [0.5, 0.5], area: [1.1, 1.1] }),
  look('stars', 'Stars', 'star', { shape: 'star', colors: ['#FFD166', '#FFF3C4'], count: 46, life: 1.8, size: 60, sizeEnd: 0.2, speed: 1700, spread: 360, gravity: 500, drag: 2, wander: 0, spin: 220 }),
  look('hearts', 'Hearts', 'icon', { shape: 'heart', colors: ['#FF4D6D', '#FF8FA3', '#FFFFFF'], mode: 'stream', count: 9, life: 3.2, size: 92, sizeEnd: 0.7, speed: 430, angle: -90, spread: 46, gravity: -40, drag: 0.2, wander: 90, spin: 24 }, { place: [0.5, 0.85], area: [0.5, 0] }),
  look('bubbles', 'Bubbles', 'circle', { shape: 'bubble', colors: ['#BFE9FF', '#FFFFFF', '#E3D1FF'], mode: 'stream', count: 8, already: true, life: 7, size: 74, speed: 270, angle: -90, spread: 20, gravity: -8, drag: 0, wander: 90, spin: 0, vary: 0.7 }, { place: [0.5, 1.05], area: [1, 0] }),
  look('trail', 'Sparkle trail', 'animate', { shape: 'star', colors: ['#FFFFFF', '#FFD166', '#B388FF'], mode: 'stream', count: 70, life: 1.1, size: 46, sizeEnd: 0.1, speed: 120, spread: 360, gravity: 160, drag: 0, wander: 0, spin: 160, twinkle: true, leave: true })
];

const HEX = /^#[0-9a-f]{6}$/i;
const num = (v, lo, hi, fallback) => { const n = v === null || v === '' ? NaN : Number(v); return Number.isFinite(n) ? Math.max(lo, Math.min(hi, n)) : fallback; };

/** Safe settings whatever is stored (missing ones take their defaults). */
export function normalizeParticles(raw) {
  const p = raw && typeof raw === 'object' ? raw : {};
  const d = { ...PARTICLE_DEFAULTS, ...(PARTICLE_LOOKS.find((l) => l.id === p.look)?.settings || {}) };
  const colors = (Array.isArray(p.colors) ? p.colors : []).filter((c) => typeof c === 'string' && HEX.test(c)).slice(0, PARTICLE_LIMITS.colours).map((c) => c.toUpperCase());
  const mode = p.mode === 'burst' || p.mode === 'stream' ? p.mode : d.mode;
  return {
    shape: PARTICLE_SHAPES.includes(p.shape) ? p.shape : d.shape,
    colors: colors.length ? colors : d.colors.slice(),
    mode,
    count: Math.round(num(p.count, 1, mode === 'burst' ? PARTICLE_LIMITS.burst : PARTICLE_LIMITS.rate, d.count)),
    every: num(p.every, 0, 60, d.every),
    start: num(p.start, 0, 36000, d.start), until: num(p.until, 0, 36000, d.until),
    already: typeof p.already === 'boolean' ? p.already : d.already,
    life: num(p.life, 0.1, 30, d.life), size: num(p.size, 1, 1000, d.size), sizeEnd: num(p.sizeEnd, 0, 10, d.sizeEnd),
    speed: num(p.speed, 0, 10000, d.speed), angle: num(p.angle, -3600, 3600, d.angle), spread: num(p.spread, 0, 360, d.spread),
    gravity: num(p.gravity, -10000, 10000, d.gravity), drag: num(p.drag, 0, 20, d.drag), wander: num(p.wander, 0, 2000, d.wander),
    spin: num(p.spin, 0, 3600, d.spin), areaW: num(p.areaW, 0, 10000, d.areaW), areaH: num(p.areaH, 0, 10000, d.areaH),
    vary: num(p.vary, 0, 1, d.vary),
    twinkle: typeof p.twinkle === 'boolean' ? p.twinkle : d.twinkle, leave: typeof p.leave === 'boolean' ? p.leave : d.leave,
    seed: Math.round(num(p.seed, 0, 1e6, d.seed))
  };
}

/** A look's settings for a scene of this size, with where it goes. */
export function particlesFromLook(id, { width = 1080, height = 1920 } = {}) {
  const l = PARTICLE_LOOKS.find((x) => x.id === id) || PARTICLE_LOOKS[0];
  const k = Math.min(width, height) / 1080;
  const s = { ...l.settings, colors: l.settings.colors.slice() };
  if (k !== 1) ['size', 'speed', 'gravity', 'wander'].forEach((f) => { s[f] = Math.round(s[f] * k * 10) / 10; });
  // Falling and rising things cross the whole frame, whatever its shape.
  if (l.place && (l.place[1] < 0 || l.place[1] > 1) && s.speed > 0) s.life = Math.round(Math.max(0.5, (height * 1.15) / s.speed / (1 - s.vary * 0.25)) * 10) / 10;
  if (l.area) { s.areaW = Math.round(l.area[0] * width); s.areaH = Math.round(l.area[1] * height); }
  const [px, py] = l.place || [0.5, 0.5];
  return { particles: normalizeParticles(s), x: Math.round(px * width), y: Math.round(py * height), label: l.label };
}

/** When anything can be moving: { start, end } in scene time (end may be Infinity). */
export function particleSpan(p) {
  if (p.mode === 'burst') return { start: p.start, end: p.every > 0 ? Infinity : p.start + p.life + 0.1 };
  return { start: p.already ? 0 : p.start, end: p.until > 0 ? Math.max(p.start, p.until) + p.life : Infinity };
}

/** Every piece alive at scene time t: [{ i, born, age }], oldest first. */
export function liveParticles(p, t) {
  const out = [];
  if (p.mode === 'burst') {
    if (t < p.start) return out;
    const round = p.every > 0 ? Math.floor((t - p.start) / p.every) : 0;
    const back = p.every > 0 ? Math.ceil(p.life / p.every) : 0;
    for (let r = Math.max(0, round - back); r <= round; r++) {
      const at = p.start + r * p.every;
      for (let j = 0; j < p.count; j++) {
        const i = r * PARTICLE_LIMITS.burst + j;
        // Not quite all in the same instant: it reads as a pop, not a ring.
        const born = at + random01(i, p.seed + 11) * 0.06;
        if (t >= born && t - born < lifeOf(p, i)) out.push({ i, born, age: t - born });
      }
    }
  } else {
    const first = p.already ? -Infinity : 0;
    const last = p.until > 0 ? (p.until - p.start) * p.count : Infinity;
    const from = Math.max(first, Math.floor((t - p.life - p.start) * p.count));
    const to = Math.min(last, Math.floor((t - p.start) * p.count));
    for (let i = from; i <= to; i++) {
      const born = p.start + (i + random01(i, p.seed + 11) * 0.9) / p.count;
      if (t >= born && t - born < lifeOf(p, i)) out.push({ i, born, age: t - born });
    }
  }
  return out.length > PARTICLE_LIMITS.alive ? out.slice(out.length - PARTICLE_LIMITS.alive) : out;
}
const lifeOf = (p, i) => p.life * (1 - p.vary * 0.5 * random01(i, p.seed + 1));

/** One piece at its age: where it is from its start, its size, turn, flip, opacity, and which way it is going. */
export function particleState(p, i, age) {
  const s = p.seed;
  const u = age / lifeOf(p, i);
  const size = p.size * (1 - p.vary * 0.75 * random01(i, s + 2));
  // In a stream the bigger ones (nearer) go faster, so a fall has depth; a burst fills its middle too.
  const speed = p.speed * (p.mode === 'stream' ? 1 - p.vary * 0.7 * random01(i, s + 2) : 1 - p.vary * 0.95 * random01(i, s + 3));
  const a = ((p.angle + (random01(i, s + 4) - 0.5) * p.spread) * Math.PI) / 180;
  const vx = Math.cos(a) * speed; const vy = Math.sin(a) * speed;
  const d = p.drag;
  const slowed = d > 0.001 ? (1 - Math.exp(-d * age)) / d : age;
  const fallen = d > 0.001 ? (age - slowed) / d : (age * age) / 2;
  const w = p.wander * Math.min(1, age);
  const x = (random01(i, s + 5) - 0.5) * p.areaW + vx * slowed + (w ? noise1(age * 0.7 + 3, s + i * 2 + 101) * w : 0);
  const y = (random01(i, s + 6) - 0.5) * p.areaH + vy * slowed + p.gravity * fallen + (w ? noise1(age * 0.6 + 7, s + i * 2 + 102) * w * 0.4 : 0);
  const keep = d > 0.001 ? Math.exp(-d * age) : 1;
  let opacity = Math.min(1, u / 0.06) * Math.min(1, (1 - u) / 0.25);
  if (p.twinkle) opacity *= 0.55 + 0.45 * Math.sin(age * (6 + random01(i, s + 7) * 10) + i);
  return {
    x, y, opacity,
    size: size * (1 + (p.sizeEnd - 1) * u),
    turn: random01(i, s + 8) * 360 + (random01(i, s + 9) - 0.5) * 2 * p.spin * age,
    flip: Math.cos(age * (4 + random01(i, s + 10) * 9) + i),
    vx: vx * keep, vy: vy * keep + p.gravity * slowed,
    colour: p.colors[Math.floor(random01(i, s + 12) * p.colors.length)] || p.colors[0]
  };
}

// --- Drawing --------------------------------------------------------------------------------

const TAU = Math.PI * 2;
function starPath(ctx) {
  ctx.beginPath();
  for (let i = 0; i < 10; i++) { const a = (i * Math.PI) / 5 - Math.PI / 2; const r = i % 2 ? 0.21 : 0.5; ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r); }
  ctx.closePath();
}
function heartPath(ctx) {
  ctx.beginPath(); ctx.moveTo(0, 0.45);
  ctx.bezierCurveTo(-0.72, -0.02, -0.46, -0.56, 0, -0.22);
  ctx.bezierCurveTo(0.46, -0.56, 0.72, -0.02, 0, 0.45);
  ctx.closePath();
}
const rgba = (hex, a) => `rgba(${parseInt(hex.slice(1, 3), 16)}, ${parseInt(hex.slice(3, 5), 16)}, ${parseInt(hex.slice(5, 7), 16)}, ${a})`;

/**
 * Draws the pieces alive at scene time t in the part's own space. `from(born)`
 * gives where the part was when a piece was made (a matrix from then to now),
 * for pieces that are left behind.
 */
export function drawParticles(ctx, p, t, from = null) {
  const alpha = ctx.globalAlpha;
  const soft = new Map();
  for (const { i, born, age } of liveParticles(p, t)) {
    const q = particleState(p, i, age);
    if (!(q.opacity > 0.004) || !(q.size > 0.05)) continue;
    ctx.save();
    const m = from ? from(born) : null;
    if (m) ctx.transform(m[0], m[1], m[2], m[3], m[4], m[5]);
    ctx.globalAlpha = alpha * Math.max(0, Math.min(1, q.opacity)) * (p.shape === 'soft' && p.sizeEnd > 1.5 ? 0.45 : 1);
    ctx.translate(q.x, q.y);
    if (p.shape === 'streak') {
      // As long as the way it goes in a moment, so a faster one is longer.
      const v = Math.hypot(q.vx, q.vy) || 1; const len = Math.max(q.size, v * 0.035);
      ctx.lineCap = 'round'; ctx.lineWidth = q.size; ctx.strokeStyle = q.colour;
      ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo((-q.vx / v) * len, (-q.vy / v) * len); ctx.stroke();
      ctx.restore(); continue;
    }
    if (p.spin > 0) ctx.rotate((q.turn * Math.PI) / 180);
    ctx.scale(q.size, q.size);
    ctx.fillStyle = q.colour;
    if (p.shape === 'paper') { ctx.scale(1, Math.max(0.08, Math.abs(q.flip))); if (q.flip < 0) ctx.globalAlpha *= 0.78; ctx.fillRect(-0.5, -0.3, 1, 0.6); }
    else if (p.shape === 'square') ctx.fillRect(-0.5, -0.5, 1, 1);
    else if (p.shape === 'star') { starPath(ctx); ctx.fill(); }
    else if (p.shape === 'heart') { heartPath(ctx); ctx.fill(); }
    else if (p.shape === 'bubble') {
      ctx.beginPath(); ctx.arc(0, 0, 0.47, 0, TAU);
      ctx.fillStyle = rgba(q.colour, 0.14); ctx.fill();
      ctx.lineWidth = 0.05; ctx.strokeStyle = rgba(q.colour, 0.85); ctx.stroke();
      ctx.beginPath(); ctx.arc(-0.17, -0.19, 0.08, 0, TAU); ctx.fillStyle = rgba('#FFFFFF', 0.9); ctx.fill();
    } else if (p.shape === 'soft') {
      if (!soft.has(q.colour)) { const g = ctx.createRadialGradient(0, 0, 0, 0, 0, 0.5); g.addColorStop(0, rgba(q.colour, 1)); g.addColorStop(0.45, rgba(q.colour, 0.5)); g.addColorStop(1, rgba(q.colour, 0)); soft.set(q.colour, g); }
      ctx.fillStyle = soft.get(q.colour); ctx.fillRect(-0.5, -0.5, 1, 1);
    } else { ctx.beginPath(); ctx.arc(0, 0, 0.5, 0, TAU); ctx.fill(); }
    ctx.restore();
  }
}
