/**
 * ANIMATED PROPERTIES (Motion Studio, V2.10) — every property of every node
 * is one of:
 *
 *   a fixed value                 12, '#ff3366', { type: 'ellipse', w: 40 }
 *   keyframes                     { k: [{ t, v, e }] }   t: seconds (scene time),
 *                                 v: the value, e: the easing INTO this key
 *                                 (any shared/motion/easing.js spec: names,
 *                                 cubic-bezier(…), spring(…), steps(n))
 *   (stage 4) an expression       { expr: '…' } — code, run in a sandbox
 *
 * evaluateProp(prop, t) is pure: the same value at the same time, every time,
 * in the preview and in the export.
 *
 * What interpolates: numbers (overshooting with a springy easing), colours,
 * shape specs (a morph — same-kind specs blend their sizes, different kinds
 * morph their outlines; see ./paths.js), gradients with as many colours as
 * each other (./gradient.js), and objects of numbers. Anything
 * else (text, a source) holds until the next key.
 */
import { applyEasing, isEasing } from '../motion/easing.js';
import { mixColours } from '../keyframes.js';

export const DEFAULT_KEY_EASING = 'cubic-in-out';

export const isKeyframed = (prop) => !!prop && typeof prop === 'object' && Array.isArray(prop.k);

/** Keyframes, cleaned: finite times, sorted, one per time. */
export function normalizeKeys(prop) {
  if (!isKeyframed(prop)) return prop;
  const keys = prop.k
    .filter((key) => key && Number.isFinite(Number(key.t)) && key.v !== undefined)
    .map((key) => ({ t: Number(key.t), v: key.v, ...(key.e && isEasing(key.e) ? { e: key.e } : {}) }))
    .sort((a, b) => a.t - b.t)
    .filter((key, i, all) => i === 0 || key.t !== all[i - 1].t);
  return keys.length ? { k: keys } : undefined;
}

const HEX = /^#[0-9a-f]{6}$/i;
// A gradient names its kind in `type` too, but it is colours, never an outline to morph.
const isSpec = (v) => !!v && typeof v === 'object' && typeof v.type === 'string' && !Array.isArray(v.colors);

/**
 * A value between `a` and `b` at eased progress `p`. `morph(a, b, p)` blends
 * two shape specs (the scene supplies it: it knows how to read glyphs).
 */
export function interpolateValue(a, b, p, morph) {
  if (typeof a === 'number' && typeof b === 'number') return a + (b - a) * p;
  if (typeof a === 'string' && typeof b === 'string' && HEX.test(a) && HEX.test(b)) return mixColours(a, b, Math.max(0, Math.min(1, p)));
  if (isSpec(a) && isSpec(b)) {
    // Two icons of different names morph; the same icon only changes size.
    if (a.type === b.type && a.type !== 'svg' && a.type !== 'glyph' && (a.type !== 'icon' || a.name === b.name)) return blendObject(a, b, p);
    return morph ? morph(a, b, p) : (p < 0.5 ? a : b);
  }
  // Two lists of the same length blend item by item (a gradient's colours).
  if (Array.isArray(a) && Array.isArray(b) && a.length === b.length) return p >= 1 ? b : a.map((v, i) => interpolateValue(v, b[i], p));
  if (a && b && typeof a === 'object' && typeof b === 'object' && !Array.isArray(a) && !Array.isArray(b)) return blendObject(a, b, p);
  return p < 1 ? a : b;
}

function blendObject(a, b, p) {
  const out = { ...a };
  Object.keys(b).forEach((key) => {
    out[key] = key in a ? interpolateValue(a[key], b[key], p) : b[key];
  });
  return out;
}

/** The value of a property at scene time `t`. */
export function evaluateProp(prop, t, morph) {
  if (!isKeyframed(prop)) return prop;
  const keys = prop.k;
  if (!keys.length) return undefined;
  if (t <= keys[0].t) return keys[0].v;
  const last = keys[keys.length - 1];
  if (t >= last.t) return last.v;
  let i = 1;
  while (i < keys.length && keys[i].t < t) i++;
  const a = keys[i - 1]; const b = keys[i];
  const span = b.t - a.t;
  const p = span > 0 ? applyEasing((t - a.t) / span, b.e || DEFAULT_KEY_EASING) : 1;
  return interpolateValue(a.v, b.v, p, morph);
}

/** The times a property changes over — [first key, last key] — or null if it is fixed. */
export function propSpan(prop) {
  if (!isKeyframed(prop) || prop.k.length < 2) return null;
  return { start: prop.k[0].t, end: prop.k[prop.k.length - 1].t };
}

/** A keyframed property from pairs: keys([[0, 1], [0.5, 2, 'spring(0.4)']]). */
export const keys = (list) => ({ k: list.map(([t, v, e]) => ({ t, v, ...(e ? { e } : {}) })) });
