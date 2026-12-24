/**
 * COPIES OF A PART (Motion Studio, V2.9.63) — After Effects' repeater: one
 * part drawn N times, in a line, a circle or a grid, each copy turned,
 * sized and faded a step further than the one before, and each able to WAIT
 * a moment behind the one before (so a moving part leaves a trail). The
 * copies follow everything the part does: its keyframes, its parts inside,
 * its effects. Nothing is duplicated in the scene: one setting.
 *
 *   node.repeat = {
 *     count     how many, the part itself included (2..40)
 *     layout    'line' | 'circle' | 'grid'
 *     x, y      line and grid: scene pixels from one copy to the next
 *     columns   grid: copies per row
 *     radius    circle: how far from the middle (the part's own position)
 *     orient    circle: each copy turns to face out
 *     rotate    degrees each copy turns more than the one before
 *     scale     each copy's size against the one before (1 = the same)
 *     fade      the last copy's opacity (0..1); the ones between in step
 *     delay     seconds each copy waits behind the one before
 *   }
 *
 * Pure. ./render.js draws the copies (copyTransforms gives where each one
 * goes); ./scene.js stretches the export's dense sampling by the waits.
 */

export const REPEAT_LAYOUTS = ['line', 'circle', 'grid'];
export const REPEAT_DEFAULTS = { count: 5, layout: 'line', x: 120, y: 0, columns: 3, radius: 220, orient: true, rotate: 0, scale: 1, fade: 1, delay: 0 };
export const MAX_COPIES = 40;

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const num = (v, fallback, lo, hi) => (v !== null && v !== '' && Number.isFinite(Number(v)) ? clamp(Number(v), lo, hi) : fallback);

/** A safe repeat setting, or null for none (fewer than two copies is none). */
export function normalizeRepeat(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const count = Math.round(num(raw.count, REPEAT_DEFAULTS.count, 1, MAX_COPIES));
  if (count < 2) return null;
  return {
    count,
    layout: REPEAT_LAYOUTS.includes(raw.layout) ? raw.layout : REPEAT_DEFAULTS.layout,
    x: num(raw.x, REPEAT_DEFAULTS.x, -10000, 10000),
    y: num(raw.y, REPEAT_DEFAULTS.y, -10000, 10000),
    columns: Math.round(num(raw.columns, REPEAT_DEFAULTS.columns, 1, MAX_COPIES)),
    radius: num(raw.radius, REPEAT_DEFAULTS.radius, 0, 10000),
    orient: raw.orient === undefined ? REPEAT_DEFAULTS.orient : !!raw.orient,
    rotate: num(raw.rotate, 0, -360, 360),
    scale: num(raw.scale, 1, 0.05, 3),
    fade: num(raw.fade, 1, 0, 1),
    delay: num(raw.delay, 0, 0, 10)
  };
}

/**
 * Copy i (0 = the part itself): where it goes in its parent's space
 * (`dx`, `dy`), how it turns and grows about its own middle (`rotation`
 * degrees, `scale`), its opacity and how long it waits (`wait` seconds).
 */
export function copyTransform(rep, i) {
  const n = rep.count;
  let dx = 0; let dy = 0; let turn = 0;
  if (rep.layout === 'circle') {
    const a = (2 * Math.PI * i) / n;
    dx = rep.radius * Math.sin(a); dy = -rep.radius * Math.cos(a);
    if (rep.orient) turn = (a * 180) / Math.PI;
  } else if (rep.layout === 'grid') {
    const cols = Math.max(1, rep.columns);
    dx = (i % cols) * rep.x; dy = Math.floor(i / cols) * rep.y;
  } else {
    dx = i * rep.x; dy = i * rep.y;
  }
  return {
    dx, dy,
    rotation: turn + i * rep.rotate,
    scale: rep.scale ** i,
    opacity: n > 1 ? 1 + (rep.fade - 1) * (i / (n - 1)) : 1,
    wait: i * rep.delay
  };
}

/** The longest wait of any copy: the export keeps sampling densely this long after anything moves. */
export const repeatTail = (rep) => (rep ? (rep.count - 1) * rep.delay : 0);
