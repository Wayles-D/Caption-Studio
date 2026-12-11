/**
 * SHAPES AS DATA (Motion Studio, V2.10) — every shape a node can be, as a
 * plain, serializable spec that becomes SVG path data. Being data (not
 * drawing code) is what lets a shape be keyframed, MORPHED into any other
 * shape, followed as a motion path, measured and trimmed.
 *
 * Specs, all centred on (0, 0) in scene pixels:
 *   { type: 'ellipse', w, h }
 *   { type: 'rect', w, h, r }                 r: corner radius (px)
 *   { type: 'polygon', sides, w, h }          regular polygon in a w × h box
 *   { type: 'star', points, w, h, inner }     inner: 0..1 of the outer radius
 *   { type: 'line', x1, y1, x2, y2 }          an open path (for motion paths, strokes)
 *   { type: 'svg', d }                        any SVG path
 *   { type: 'glyph', char, font, size }       a letter's own outline (./glyphs.js)
 *
 * Curves are written as cubic béziers, so every spec is a path flubber can
 * morph and svg-path-properties can measure.
 */
// flubber ships ES modules to the bundler (named exports only) and CommonJS
// to Node (one default object): the namespace import reads both.
import * as flubberModule from 'flubber';

const flubber = flubberModule.interpolate ? flubberModule : flubberModule.default;

const K = 0.5522847498; // a circle as four cubic béziers
const n = (v) => (Math.round(v * 1000) / 1000).toString();

function ellipseD(w, h) {
  const rx = Math.max(0, w) / 2; const ry = Math.max(0, h) / 2;
  const kx = rx * K; const ky = ry * K;
  return `M${n(rx)},0C${n(rx)},${n(ky)} ${n(kx)},${n(ry)} 0,${n(ry)}C${n(-kx)},${n(ry)} ${n(-rx)},${n(ky)} ${n(-rx)},0`
    + `C${n(-rx)},${n(-ky)} ${n(-kx)},${n(-ry)} 0,${n(-ry)}C${n(kx)},${n(-ry)} ${n(rx)},${n(-ky)} ${n(rx)},0Z`;
}

function rectD(w, h, r = 0) {
  const x = -w / 2; const y = -h / 2;
  const rr = Math.max(0, Math.min(r || 0, w / 2, h / 2));
  if (!rr) return `M${n(x)},${n(y)}H${n(x + w)}V${n(y + h)}H${n(x)}Z`;
  const k = rr * (1 - K);
  return `M${n(x + rr)},${n(y)}H${n(x + w - rr)}C${n(x + w - k)},${n(y)} ${n(x + w)},${n(y + k)} ${n(x + w)},${n(y + rr)}`
    + `V${n(y + h - rr)}C${n(x + w)},${n(y + h - k)} ${n(x + w - k)},${n(y + h)} ${n(x + w - rr)},${n(y + h)}`
    + `H${n(x + rr)}C${n(x + k)},${n(y + h)} ${n(x)},${n(y + h - k)} ${n(x)},${n(y + h - rr)}`
    + `V${n(y + rr)}C${n(x)},${n(y + k)} ${n(x + k)},${n(y)} ${n(x + rr)},${n(y)}Z`;
}

function polyD(points) {
  return `${points.map(([x, y], i) => `${i ? 'L' : 'M'}${n(x)},${n(y)}`).join('')}Z`;
}

function polygonD(sides, w, h) {
  const s = Math.max(3, Math.round(sides || 3));
  return polyD(Array.from({ length: s }, (_, i) => {
    const a = -Math.PI / 2 + (i * 2 * Math.PI) / s;
    return [Math.cos(a) * w / 2, Math.sin(a) * h / 2];
  }));
}

function starD(points, w, h, inner = 0.45) {
  const p = Math.max(3, Math.round(points || 5));
  return polyD(Array.from({ length: p * 2 }, (_, i) => {
    const a = -Math.PI / 2 + (i * Math.PI) / p;
    const k = i % 2 ? Math.max(0.05, Math.min(1, inner)) : 1;
    return [Math.cos(a) * k * w / 2, Math.sin(a) * k * h / 2];
  }));
}

/**
 * The SVG path data of a spec. `sources.glyph(char, font, size)` resolves a
 * glyph's outline (centred); without it a glyph is drawn as a dot-sized circle.
 */
export function pathData(spec, sources = {}) {
  if (!spec || typeof spec !== 'object') return '';
  switch (spec.type) {
    case 'ellipse': return ellipseD(num(spec.w, 100), num(spec.h, num(spec.w, 100)));
    case 'rect': return rectD(num(spec.w, 100), num(spec.h, 100), num(spec.r, 0));
    case 'polygon': return polygonD(spec.sides, num(spec.w, 100), num(spec.h, num(spec.w, 100)));
    case 'star': return starD(spec.points, num(spec.w, 100), num(spec.h, num(spec.w, 100)), num(spec.inner, 0.45));
    case 'line': return `M${n(num(spec.x1, 0))},${n(num(spec.y1, 0))}L${n(num(spec.x2, 100))},${n(num(spec.y2, 0))}`;
    case 'svg': return typeof spec.d === 'string' ? spec.d : '';
    case 'glyph': {
      const d = sources.glyph?.(spec.char, spec.font, num(spec.size, 100))?.d;
      return d || ellipseD(num(spec.size, 100) * 0.16, num(spec.size, 100) * 0.16);
    }
    default: return '';
  }
}

const num = (v, fallback) => (Number.isFinite(Number(v)) ? Number(v) : fallback);

/** Whether a spec's path is closed (a fillable area) rather than a line. */
export const isClosedSpec = (spec) => spec?.type !== 'line' && !(spec?.type === 'svg' && !/z\s*$/i.test(spec.d || ''));

/** The w × h box of a spec, for its size and for rolling (its radius). */
export function specSize(spec, sources = {}) {
  if (!spec) return { w: 0, h: 0 };
  if (spec.type === 'line') return { w: Math.abs(num(spec.x2, 100) - num(spec.x1, 0)), h: Math.abs(num(spec.y2, 0) - num(spec.y1, 0)) };
  if (spec.type === 'glyph') {
    const g = sources.glyph?.(spec.char, spec.font, num(spec.size, 100));
    return g ? { w: g.w, h: g.h } : { w: num(spec.size, 100) * 0.16, h: num(spec.size, 100) * 0.16 };
  }
  if (spec.type === 'svg') return boundsOfD(spec.d);
  return { w: num(spec.w, 100), h: num(spec.h, num(spec.w, 100)) };
}

/** Rough bounds of SVG path data, from its coordinates (good for sizes and fits). */
export function boundsOfD(d) {
  const nums = String(d || '').match(/-?\d*\.?\d+(?:e[-+]?\d+)?/gi)?.map(Number) || [];
  if (nums.length < 2) return { w: 0, h: 0, x: 0, y: 0 };
  let x0 = Infinity; let x1 = -Infinity; let y0 = Infinity; let y1 = -Infinity;
  for (let i = 0; i + 1 < nums.length; i += 2) {
    x0 = Math.min(x0, nums[i]); x1 = Math.max(x1, nums[i]);
    y0 = Math.min(y0, nums[i + 1]); y1 = Math.max(y1, nums[i + 1]);
  }
  return { w: x1 - x0, h: y1 - y0, x: x0, y: y0 };
}

// --- Morphing ----------------------------------------------------------------------

const MORPHS = new Map();
const subpaths = (d) => String(d).match(/[Mm][^Mm]*/g) || [];

/**
 * A morph between two paths at `t` (0..1; easing may overshoot a little, so
 * t is held to [0, 1]): any shape into any shape — one outline into another,
 * a letter with several outlines into one shape. Built once per pair, cached.
 */
export function morphPath(fromD, toD, t) {
  const k = Math.max(0, Math.min(1, t));
  if (k <= 0) return fromD;
  if (k >= 1) return toD;
  const key = `${fromD}|${toD}`;
  let fn = MORPHS.get(key);
  if (!fn) {
    fn = buildMorph(fromD, toD);
    if (MORPHS.size > 300) MORPHS.clear();
    MORPHS.set(key, fn);
  }
  return fn(k);
}

function buildMorph(fromD, toD) {
  const a = subpaths(fromD); const b = subpaths(toD);
  const opts = { maxSegmentLength: 3 };
  try {
    if (a.length <= 1 && b.length <= 1) return flubber.interpolate(fromD, toD, opts);
    if (a.length > 1 && b.length === 1) { const parts = flubber.combine(a, toD, { ...opts, single: true }); return parts; }
    if (a.length === 1 && b.length > 1) { const parts = flubber.separate(fromD, b, { ...opts, single: true }); return parts; }
    const all = flubber.interpolateAll(a.slice(0, Math.min(a.length, b.length)), b.slice(0, Math.min(a.length, b.length)), { ...opts, single: true });
    return all;
  } catch {
    // Paths flubber cannot read: switch at the half-way point.
    return (t) => (t < 0.5 ? fromD : toD);
  }
}
