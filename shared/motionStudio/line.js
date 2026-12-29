/**
 * LINES THAT CHANGE ALONG THEIR LENGTH (V2.9.117):
 *
 *   stroke.gradient = { type, colors, angle, …, along }
 *     along: true   the colours run from the line's start to its end, round every bend
 *     (left out)    the gradient lies across the shape, as a fill's does (./gradient.js)
 *   stroke.taperStart, stroke.taperEnd   0..1: the share of the line that thins to a point at each
 *     end. taperEnd 1: thick at the start, a point at the end
 *
 * Both follow the stretch that is drawn (trimStart..trimEnd), so a line drawing itself on keeps its
 * point at the front. One draw for the preview and the export; a line with neither is stroked by the
 * canvas as it always was.
 */
import { mixColours } from '../keyframes.js';

const HEX6 = /^#[0-9a-f]{6}$/i;
const share = (v) => Math.max(0, Math.min(1, Number(v) || 0));

export const TAPER_DEFAULTS = { taperStart: 0, taperEnd: 0 };

/** Whether a stroke needs this drawing. */
export const isShapedLine = (stroke) => !!(stroke?.gradient?.along || share(stroke?.taperStart) > 0 || share(stroke?.taperEnd) > 0);

/** The colour `u` of the way (0..1) through a list of evenly spaced colours. */
export function colourAt(colors, u) {
  const list = Array.isArray(colors) && colors.length ? colors : ['#FFFFFF'];
  const at = share(u) * (list.length - 1); const i = Math.min(list.length - 2, Math.floor(at));
  if (list.length < 2) return list[0];
  return HEX6.test(list[i]) && HEX6.test(list[i + 1]) ? mixColours(list[i], list[i + 1], at - i) : list[Math.round(at)];
}

/** How thick the line is `u` of the way through, as a share of its width. */
export function taperAt(u, start, end) {
  const a = share(start); const b = share(end);
  return Math.min(1, a > 0 ? u / a : 1, b > 0 ? (1 - u) / b : 1);
}

const TRACKS = new Map();
/** A path's points, a few pixels apart: [{ x, y, nx, ny, s }] with the direction across it. `along(d, share)` is ./scene.js pointAlong. */
function trackOf(d, length, along) {
  let pts = TRACKS.get(d);
  if (!pts) {
    const n = Math.max(12, Math.min(480, Math.ceil(length / 5)));
    pts = Array.from({ length: n + 1 }, (_, i) => { const p = along(d, i / n); const a = (p.angle * Math.PI) / 180; return { x: p.x, y: p.y, nx: -Math.sin(a), ny: Math.cos(a), s: (length * i) / n }; });
    if (TRACKS.size > 120) TRACKS.clear();
    TRACKS.set(d, pts);
  }
  return pts;
}

/** The points of a track between two lengths, its ends cut exactly there. */
function stretch(pts, lo, hi) {
  const cut = (s) => {
    let i = 1; while (i < pts.length - 1 && pts[i].s < s) i += 1;
    const a = pts[i - 1]; const b = pts[i]; const p = b.s > a.s ? share((s - a.s) / (b.s - a.s)) : 0; const m = (k) => a[k] + (b[k] - a[k]) * p;
    return { x: m('x'), y: m('y'), nx: p < 0.5 ? a.nx : b.nx, ny: p < 0.5 ? a.ny : b.ny, s };
  };
  return [cut(lo), ...pts.filter((p) => p.s > lo + 1e-3 && p.s < hi - 1e-3), cut(hi)];
}

/**
 * Draws it in the matrix already set. `pieces`: [{ d, length }] (each outline of the path), drawn from
 * `from` to `to` in px along all of them in turn. `dot1`: how big one pixel of the canvas is in the line's own space.
 */
export function drawShapedLine(ctx, pieces, stroke, from, to, along, paint = null, dot1 = 1) {
  const total = pieces.reduce((n, p) => n + p.length, 0);
  const whole = to - from;
  if (!(whole > 0) || !(total > 0)) return;
  const half = Number(stroke.width) / 2;
  const colors = stroke.gradient?.along ? stroke.gradient.colors : null;
  if (!colors) ctx.fillStyle = paint || stroke.color;
  const round = stroke.cap ? stroke.cap === 'round' : true;
  const dot = (p, r) => { if (r > 0.05) { ctx.beginPath(); ctx.arc(p.x, p.y, r, 0, Math.PI * 2); ctx.fill(); } };
  let at = 0;
  pieces.forEach((piece) => {
    for (const lap of [-total, 0, total]) {
      const lo = Math.max(from + lap, at) - at; const hi = Math.min(to + lap, at + piece.length) - at;
      if (hi - lo <= 0.01) continue;
      const pts = stretch(trackOf(piece.d, piece.length, along), lo, hi);
      const u = (p) => share((p.s + at - lap - from) / whole);
      const thick = (p) => half * taperAt(u(p), stroke.taperStart, stroke.taperEnd);
      if (colors) ctx.fillStyle = colourAt(colors, u(pts[0]));
      if (round) dot(pts[0], thick(pts[0]));
      for (let i = 1; i < pts.length; i += 1) {
        const a = pts[i - 1]; const b = pts[i]; const ra = thick(a); const rb = thick(b);
        if (colors) ctx.fillStyle = colourAt(colors, (u(a) + u(b)) / 2);
        // Each bit runs a hair into the next, so no seam shows between them.
        const len = Math.hypot(b.x - a.x, b.y - a.y) || 1; const over = i < pts.length - 1 ? Math.min(3, (1.2 * dot1) / len) : 0;
        const ex = b.x + (b.x - a.x) * over; const ey = b.y + (b.y - a.y) * over;
        ctx.beginPath();
        ctx.moveTo(a.x + a.nx * ra, a.y + a.ny * ra); ctx.lineTo(ex + b.nx * rb, ey + b.ny * rb);
        ctx.lineTo(ex - b.nx * rb, ey - b.ny * rb); ctx.lineTo(a.x - a.nx * ra, a.y - a.ny * ra);
        ctx.closePath(); ctx.fill();
        // A corner: rounded over, where the bits on either side would leave a notch.
        if (i < pts.length - 1 && a.nx * b.nx + a.ny * b.ny < 0.985) { dot(a, ra); dot(b, rb); }
      }
      if (round) dot(pts[pts.length - 1], thick(pts[pts.length - 1]));
    }
    at += piece.length;
  });
}
