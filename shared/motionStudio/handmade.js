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
