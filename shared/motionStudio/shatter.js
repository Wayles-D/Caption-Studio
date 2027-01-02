/**
 * BREAK APART (V2.9.85) — any part (words, a logo, a picture, the video, a
 * whole group) cut into pieces that fly off, or fly in and come together.
 *
 *   node.shatter = { amount 0..1 (whole → gone, animatable), style, pieces, power, gravity, spin, seed }
 *   style: 'shards' (broken glass) | 'squares' | 'dust' (blown away from one side)
 *          | 'little' (many small ones of it, each whole: a ball into balls, a logo into logos)
 *
 * The part is drawn once as it is and the pieces are cut from that drawing.
 * Where each goes depends on its number and the amount alone, so running the
 * amount backwards puts the very same pieces together again.
 */
import { random01 } from '../motion/noise.js';

export const SHATTER_STYLES = [
  { id: 'shards', label: 'Shards' },
  { id: 'squares', label: 'Squares' },
  { id: 'dust', label: 'Dust' },
  // V2.9.150: many small ones of the thing itself, that hang in the air until they gather again.
  { id: 'little', label: 'Little ones' }
];
export const SHATTER_DEFAULTS = { amount: 0, style: 'shards', pieces: 120, power: 600, gravity: 500, spin: 240, seed: 1 };
export const SHATTER_LIMITS = { pieces: [4, 1500], power: [0, 5000], gravity: [-5000, 5000], spin: [0, 1440] };
/** How a style starts out when it is picked. */
export const SHATTER_LOOKS = {
  shards: { style: 'shards', pieces: 120, power: 600, gravity: 500, spin: 240 },
  squares: { style: 'squares', pieces: 200, power: 520, gravity: 0, spin: 120 },
  dust: { style: 'dust', pieces: 1100, power: 420, gravity: -160, spin: 90 },
  little: { style: 'little', pieces: 90, power: 900, gravity: 0, spin: 0 }
};

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const n = (v, [lo, hi], fallback) => (Number.isFinite(Number(v)) ? clamp(Number(v), lo, hi) : fallback);

/** The settings at one moment, safe; null when the part is whole. */
export function shatterAt(raw) {
  const amount = clamp(Number(raw?.amount) || 0, 0, 1);
  if (!raw || amount <= 0) return null;
  const s = { ...SHATTER_DEFAULTS, ...raw };
  return {
    amount, style: SHATTER_STYLES.some((x) => x.id === s.style) ? s.style : 'shards',
    pieces: Math.round(n(s.pieces, SHATTER_LIMITS.pieces, 120)), power: n(s.power, SHATTER_LIMITS.power, 600),
    gravity: n(s.gravity, SHATTER_LIMITS.gravity, 500), spin: n(s.spin, SHATTER_LIMITS.spin, 240), seed: Math.round(Number(s.seed) || 0)
  };
}

/**
 * Draws `img` (its w × h px, which sits at x0, y0 on the frame) in pieces.
 * `k`: frame pixels per scene pixel; `q`: the picture's pixels per frame pixel.
 */
export function drawPieces(ctx, img, w, h, { x0 = 0, y0 = 0, k = 1, q = 1, shatter: s, before = null }) {
  if (s.amount >= 1) return;
  if (s.style === 'little') { drawLittle(ctx, img, w, h, { x0, y0, k, q, s, before }); return; }
  const cols = Math.max(1, Math.round(Math.sqrt((s.pieces * w) / Math.max(1, h)))); const rows = Math.max(1, Math.round(s.pieces / cols));
  const cw = w / cols; const ch = h / rows;
  const alpha = ctx.globalAlpha;
  const shards = s.style === 'shards';
  const dust = s.style === 'dust';
  // Shards: the grid's corners pushed about, each cell cut in two.
  const corner = (c, r) => {
    const edgeX = c === 0 || c === cols; const edgeY = r === 0 || r === rows; const id = r * 4099 + c;
    return [(c + (edgeX ? 0 : (random01(id, s.seed + 21) - 0.5) * 0.8)) * cw, (r + (edgeY ? 0 : (random01(id, s.seed + 22) - 0.5) * 0.8)) * ch];
  };
  // A hair over each cut, so no seams show while the pieces are still together.
  const lap = s.amount < 0.12 ? 0.6 : 0;
  const piece = (id, cx, cy, draw) => {
    const rnd = (j) => random01(id, s.seed + j);
    const across = cx / w;
    // Dust leaves from one side to the other; the rest all go together, the middle a touch first.
    const wait = dust ? across * 0.6 + rnd(31) * 0.12 : rnd(31) * 0.12;
    const p = clamp((s.amount - wait * (dust ? 1 : 0.6)) / (1 - (dust ? 0.72 : 0.072)), 0, 1);
    if (p >= 1) return;
    const gone = 1 - (1 - p) * (1 - p);
    let dx; let dy;
    if (dust) { const a = -0.5 + (rnd(32) - 0.5) * 1.5; const d = s.power * (0.35 + rnd(33)) * p; dx = Math.cos(a) * d + Math.sin(p * 5 + rnd(34) * 6) * s.power * 0.07 * p; dy = Math.sin(a) * d + s.gravity * p * p; }
    else {
      const ox = cx - w / 2; const oy = cy - h / 2; const far = Math.hypot(w, h) / 2 || 1;
      const a = Math.atan2(oy, ox) + (rnd(32) - 0.5) * 1.1; const d = s.power * (0.35 + rnd(33) * 0.8 + (Math.hypot(ox, oy) / far) * 0.5) * gone;
      dx = Math.cos(a) * d; dy = Math.sin(a) * d + s.gravity * p * p;
    }
    const size = dust ? 1 - p * 0.75 : 1 - p * 0.35;
    ctx.save();
    ctx.globalAlpha = alpha * (dust ? 1 - p * p : Math.min(1, (1 - p) / 0.45));
    ctx.translate(x0 + cx / q + dx * k, y0 + cy / q + dy * k);
    if (p > 0) ctx.rotate((((rnd(35) - 0.5) * 2 * s.spin * p) * Math.PI) / 180);
    ctx.scale(size / q, size / q);
    draw(cx, cy);
    ctx.restore();
  };
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const id = r * cols + c;
      if (!shards) {
        const sx = Math.floor(c * cw); const sy = Math.floor(r * ch);
        const sw = Math.min(w, Math.ceil((c + 1) * cw)) - sx; const sh = Math.min(h, Math.ceil((r + 1) * ch)) - sy;
        if (sw > 0 && sh > 0) piece(id, sx + sw / 2, sy + sh / 2, () => ctx.drawImage(img, sx, sy, sw, sh, -sw / 2, -sh / 2, sw, sh));
        continue;
      }
      const [A, B, C, D] = [corner(c, r), corner(c + 1, r), corner(c + 1, r + 1), corner(c, r + 1)];
      (random01(id, s.seed + 23) < 0.5 ? [[A, B, C], [A, C, D]] : [[A, B, D], [B, C, D]]).forEach((tri, half) => {
        const cx = (tri[0][0] + tri[1][0] + tri[2][0]) / 3; const cy = (tri[0][1] + tri[1][1] + tri[2][1]) / 3;
        piece(id * 2 + half, cx, cy, () => {
          ctx.beginPath();
          tri.forEach(([x, y]) => { const l = Math.hypot(x - cx, y - cy) || 1; ctx.lineTo((x - cx) * (1 + lap / l), (y - cy) * (1 + lap / l)); });
          ctx.closePath(); ctx.clip();
          const xs = tri.map((v) => v[0]); const ys = tri.map((v) => v[1]);
          const sx = clamp(Math.floor(Math.min(...xs)) - 1, 0, w); const sy = clamp(Math.floor(Math.min(...ys)) - 1, 0, h);
          const sw = clamp(Math.ceil(Math.max(...xs)) + 1, 0, w) - sx; const sh = clamp(Math.ceil(Math.max(...ys)) + 1, 0, h) - sy;
          if (sw > 0 && sh > 0) ctx.drawImage(img, sx, sy, sw, sh, sx - cx, sy - cy, sw, sh);
        });
      });
    }
  }
}

/** Where little one `i` is when the burst is at `amount`, from the middle, in scene pixels. */
function littleAt(i, s, amount) {
  const rnd = (j) => random01(i, s.seed + j);
  const a = i * 2.39996 + (rnd(41) - 0.5) * 0.9; const far = s.power * (0.22 + 0.78 * Math.sqrt(rnd(42)));
  return [Math.cos(a) * far * amount, Math.sin(a) * far * amount + s.gravity * amount * amount];
}

/**
 * The thing burst into many of itself. It shrinks away as they come out, they
 * stay as long as the amount does, and come back into it as the amount falls.
 * `before`: the amount a moment ago, for the streak a fast one leaves.
 */
function drawLittle(ctx, img, w, h, { x0, y0, k, q, s, before }) {
  const cx = x0 + w / q / 2; const cy = y0 + h / q / 2; const a = s.amount; const alpha = ctx.globalAlpha;
  const fade = a > 0.94 ? (1 - a) / 0.06 : 1;
  const whole = 1 - clamp(a / 0.1, 0, 1);
  const put = (x, y, size, turn, along, stretch, show) => {
    ctx.save(); ctx.globalAlpha = alpha * show; ctx.translate(x, y);
    if (stretch > 1.01) { ctx.rotate(along); ctx.scale(stretch, 1); ctx.rotate(-along); }
    if (turn) ctx.rotate((turn * Math.PI) / 180);
    ctx.scale(size / q, size / q); ctx.drawImage(img, 0, 0, w, h, -w / 2, -h / 2, w, h); ctx.restore();
  };
  const out = clamp(a / 0.07, 0, 1);
  const px = Math.max(w, h) / q;
  for (let i = 0; i < s.pieces; i += 1) {
    const r = random01(i, s.seed + 43); const size = (0.05 + 0.33 * r * r * r) * (0.3 + 0.7 * out);
    const [x, y] = littleAt(i, s, a);
    let along = 0; let stretch = 1;
    if (before !== null) { const [bx, by] = littleAt(i, s, before); const gone = Math.hypot(x - bx, y - by) * k; along = Math.atan2(y - by, x - bx); stretch = 1 + Math.min(6, gone / Math.max(1, px * size)); }
    put(cx + x * k, cy + y * k, size, s.spin * a * (random01(i, s.seed + 44) - 0.5) * 2, along, stretch, fade * out / Math.sqrt(stretch));
  }
  if (whole > 0) put(cx, cy, whole, 0, 0, 1, fade);
}
