/**
 * HANDMADE MOVEMENT (V2.9.122) — a whole scene moving as if every picture of
 * it had been laid out by hand and photographed.
 *
 *   scene.handmade = { fps, wobble }
 *     fps     pictures a second (the video's own frames, behind or inside it, are not touched)
 *     wobble  how far things shift between pictures: 0 none, 1 a little, 3 a lot
 *
 * Pure, and seeded by the part and the picture's number: the preview and the
 * export shift the same things by the same amounts.
 */
export const HANDMADE_DEFAULTS = { fps: 12, wobble: 1 };
const clamp = (v, lo, hi, d) => (Number.isFinite(Number(v)) && v !== null && v !== '' ? Math.max(lo, Math.min(hi, Number(v))) : d);

export function normalizeHandmade(raw) {
  if (raw === true) return { ...HANDMADE_DEFAULTS };
  if (!raw || typeof raw !== 'object') return null;
  return { fps: clamp(raw.fps, 4, 30, 12), wobble: clamp(raw.wobble, 0, 3, 1) };
}
/** The moment the picture on show at t was taken. */
export const handmadeTime = (hand, t) => (hand ? Math.floor(t * hand.fps + 1e-6) / hand.fps : t);

const hash = (s) => { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } h ^= h >>> 15; h = Math.imul(h, 0x2C1B3C6D); h ^= h >>> 12; h = Math.imul(h, 0x297A2D39); return (h ^ (h >>> 15)) >>> 0; };
/** How far a part has shifted at t: { x, y, rotation }. `u`: the scene's short side. It shifts every second picture, so it breathes and does not shake. */
export function handmadeShift(hand, id, t, u) {
  if (!hand?.wobble) return null;
  const h = hash(`${id}:${Math.floor((t * hand.fps) / 2 + 1e-6)}`); const n = (at) => ((h >>> at) & 1023) / 511.5 - 1;
  return { x: n(0) * u * 0.0012 * hand.wobble, y: n(10) * u * 0.0012 * hand.wobble, rotation: n(20) * 0.22 * hand.wobble };
}

/**
 * A line drawn afresh for every second picture, so its edge is alive: the path is walked
 * and each few steps of it lie up to `amount` off where they were. `m` measures the path
 * (svg-path-properties). One line only: a path of several pieces is left as it is.
 */
export function boiled(d, m, amount, hand, id, t) {
  if (!(amount > 0) || !m || (d.match(/[Mm]/g) || []).length !== 1) return d;
  const length = m.getTotalLength(); const n = Math.min(160, Math.max(6, Math.round(length / (amount * 9)))); if (!(length > 0)) return d;
  const key = `${id}:${Math.floor((t * (hand?.fps || 12)) / 2 + 1e-6)}`; const closed = /[Zz]\s*$/.test(d); const pts = [];
  for (let i = 0; i < (closed ? n : n + 1); i++) { const p = m.getPointAtLength((length * i) / n); const h = hash(`${key}:${i}`); pts.push([p.x + (((h & 1023) / 511.5) - 1) * amount, p.y + ((((h >>> 10) & 1023) / 511.5) - 1) * amount]); }
  const f = (v) => Math.round(v * 10) / 10; const mid = (a, b) => `${f((a[0] + b[0]) / 2)},${f((a[1] + b[1]) / 2)}`; const at = (p) => `${f(p[0])},${f(p[1])}`;
  if (closed) return `M${mid(pts[pts.length - 1], pts[0])}${pts.map((p, i) => `Q${at(p)} ${mid(p, pts[(i + 1) % pts.length])}`).join('')}Z`;
  return `M${at(pts[0])}${pts.slice(1, -1).map((p, i) => `Q${at(p)} ${mid(p, pts[i + 2])}`).join('')}L${at(pts[pts.length - 1])}`;
}
