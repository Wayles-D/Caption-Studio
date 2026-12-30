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
 *   { type: 'icon', name, size }              a library icon, drawn as lines (V2.9.66)
 *
 * Curves are written as cubic béziers, so every spec is a path flubber can
 * morph and svg-path-properties can measure.
 */
// flubber ships ES modules to the bundler (named exports only) and CommonJS
// to Node (one default object): the namespace import reads both.
import * as flubberModule from 'flubber';
import { keywordIconPaths } from '../motion/keywordIcons.js';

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
    case 'icon': return iconD(String(spec.name || ''), num(spec.size, 200));
    default: return '';
  }
}

const num = (v, fallback) => (Number.isFinite(Number(v)) ? Number(v) : fallback);

/** Whether a spec's path is closed (a fillable area) rather than a line. */
export const isClosedSpec = (spec) => spec?.type !== 'line' && spec?.type !== 'icon' && !(spec?.type === 'svg' && !/z\s*$/i.test(spec.d || ''));

/** The w × h box of a spec, for its size and for rolling (its radius). */
export function specSize(spec, sources = {}) {
  if (!spec) return { w: 0, h: 0 };
  if (spec.type === 'line') return { w: Math.abs(num(spec.x2, 100) - num(spec.x1, 0)), h: Math.abs(num(spec.y2, 0) - num(spec.y1, 0)) };
  if (spec.type === 'glyph') {
    const g = sources.glyph?.(spec.char, spec.font, num(spec.size, 100));
    return g ? { w: g.w, h: g.h } : { w: num(spec.size, 100) * 0.16, h: num(spec.size, 100) * 0.16 };
  }
  if (spec.type === 'svg') return boundsOfD(spec.d);
  if (spec.type === 'icon') return { w: num(spec.size, 200), h: num(spec.size, 200) };
  return { w: num(spec.w, 100), h: num(spec.h, num(spec.w, 100)) };
}

const BOUNDS = new Map(); // path data → bounds (asked for on every frame)
/**
 * Rough bounds of SVG path data, from its coordinates (good for sizes and
 * fits). Paths with one-number or relative commands (a rounded rectangle's H
 * and V) are written out as plain points first: read as pairs, they measured
 * every rounded rectangle as a square, and a picture inside one was cropped
 * to that square (V2.9.82).
 */
export function boundsOfD(d) {
  const key = String(d || '');
  const known = BOUNDS.get(key);
  if (known) return { ...known };
  const plain = /[a-bd-y]/i.test(key.replace(/[MLCZ]|e[-+]?\d/g, '')) || /[mlc]/.test(key) ? absolutePath(key) : key;
  const nums = plain.match(/-?\d*\.?\d+(?:e[-+]?\d+)?/gi)?.map(Number) || [];
  if (nums.length < 2) return { w: 0, h: 0, x: 0, y: 0 };
  let x0 = Infinity; let x1 = -Infinity; let y0 = Infinity; let y1 = -Infinity;
  for (let i = 0; i + 1 < nums.length; i += 2) {
    x0 = Math.min(x0, nums[i]); x1 = Math.max(x1, nums[i]);
    y0 = Math.min(y0, nums[i + 1]); y1 = Math.max(y1, nums[i + 1]);
  }
  const out = { w: x1 - x0, h: y1 - y0, x: x0, y: y0 };
  if (BOUNDS.size > 400) BOUNDS.clear();
  BOUNDS.set(key, out);
  return { ...out };
}

// --- Any SVG path as absolute lines and cubics (V2.9.66) ----------------------------

/**
 * SVG path data rewritten with absolute coordinates, lines and cubic béziers
 * only (M, L, C, Z), every point scaled by `k` and moved by (dx, dy): what
 * bounds, measuring, trimming and morphing all read. Relative commands,
 * H/V, S/Q/T curves and arcs are all turned into those.
 */
export function absolutePath(d, k = 1, dx = 0, dy = 0) {
  const tokens = String(d || '').match(/[a-df-z]|-?(?:\d*\.\d+|\d+\.?)(?:e[-+]?\d+)?/gi) || [];
  const out = [];
  const P = (x, y) => `${n(x * k + dx)},${n(y * k + dy)}`;
  let i = 0; let cmd = ''; let x = 0; let y = 0; let sx = 0; let sy = 0;
  let cx = null; let cy = null; let qx = null; let qy = null; // last cubic / quadratic control (for S and T)
  const num = () => Number(tokens[i++]);
  const more = () => i < tokens.length && !/^[a-z]$/i.test(tokens[i]);
  while (i < tokens.length) {
    if (/^[a-z]$/i.test(tokens[i])) cmd = tokens[i++];
    else if (!cmd) { i += 1; continue; }
    const rel = cmd === cmd.toLowerCase(); const C = cmd.toUpperCase();
    const bx = rel ? x : 0; const by = rel ? y : 0;
    if (C === 'Z') { out.push('Z'); x = sx; y = sy; cx = cy = qx = qy = null; continue; }
    if (!more()) { cmd = ''; continue; } // a command with nothing after it
    switch (C) {
      case 'M': x = bx + num(); y = by + num(); sx = x; sy = y; out.push(`M${P(x, y)}`); cmd = rel ? 'l' : 'L'; cx = cy = qx = qy = null; break;
      case 'L': x = bx + num(); y = by + num(); out.push(`L${P(x, y)}`); cx = cy = qx = qy = null; break;
      case 'H': x = bx + num(); out.push(`L${P(x, y)}`); cx = cy = qx = qy = null; break;
      case 'V': y = (rel ? y : 0) + num(); out.push(`L${P(x, y)}`); cx = cy = qx = qy = null; break;
      case 'C': {
        const x1 = bx + num(); const y1 = by + num(); const x2 = bx + num(); const y2 = by + num(); x = bx + num(); y = by + num();
        out.push(`C${P(x1, y1)} ${P(x2, y2)} ${P(x, y)}`); cx = x2; cy = y2; qx = qy = null; break;
      }
      case 'S': {
        const x1 = cx === null ? x : 2 * x - cx; const y1 = cy === null ? y : 2 * y - cy;
        const x2 = bx + num(); const y2 = by + num(); x = bx + num(); y = by + num();
        out.push(`C${P(x1, y1)} ${P(x2, y2)} ${P(x, y)}`); cx = x2; cy = y2; qx = qy = null; break;
      }
      case 'Q': case 'T': {
        let x1; let y1;
        if (C === 'Q') { x1 = bx + num(); y1 = by + num(); } else { x1 = qx === null ? x : 2 * x - qx; y1 = qy === null ? y : 2 * y - qy; }
        const ex = bx + num(); const ey = by + num();
        out.push(`C${P(x + (2 / 3) * (x1 - x), y + (2 / 3) * (y1 - y))} ${P(ex + (2 / 3) * (x1 - ex), ey + (2 / 3) * (y1 - ey))} ${P(ex, ey)}`);
        x = ex; y = ey; qx = x1; qy = y1; cx = cy = null; break;
      }
      case 'A': {
        const rx = Math.abs(num()); const ry = Math.abs(num()); const rot = num(); const large = num(); const sweep = num();
        const ex = bx + num(); const ey = by + num();
        arcToCubics(x, y, rx, ry, rot, large, sweep, ex, ey).forEach(([a, b, c, e, f, g]) => out.push(`C${P(a, b)} ${P(c, e)} ${P(f, g)}`));
        x = ex; y = ey; cx = cy = qx = qy = null; break;
      }
      default: i += 1;
    }
  }
  return out.join('');
}

/** An SVG arc as cubic béziers (the SVG spec's centre parameterisation, at most 90° each). */
function arcToCubics(x1, y1, rx, ry, angle, large, sweep, x2, y2) {
  if (!rx || !ry || (x1 === x2 && y1 === y2)) return [[x1, y1, x2, y2, x2, y2]];
  const phi = (angle * Math.PI) / 180; const cos = Math.cos(phi); const sin = Math.sin(phi);
  const dx = (x1 - x2) / 2; const dy = (y1 - y2) / 2;
  const x1p = cos * dx + sin * dy; const y1p = -sin * dx + cos * dy;
  const lambda = (x1p * x1p) / (rx * rx) + (y1p * y1p) / (ry * ry);
  if (lambda > 1) { rx *= Math.sqrt(lambda); ry *= Math.sqrt(lambda); }
  const sign = large === sweep ? -1 : 1;
  const sq = Math.max(0, (rx * rx * ry * ry - rx * rx * y1p * y1p - ry * ry * x1p * x1p) / (rx * rx * y1p * y1p + ry * ry * x1p * x1p));
  const coef = sign * Math.sqrt(sq);
  const cxp = (coef * rx * y1p) / ry; const cyp = (-coef * ry * x1p) / rx;
  const cx = cos * cxp - sin * cyp + (x1 + x2) / 2; const cy = sin * cxp + cos * cyp + (y1 + y2) / 2;
  const ang = (ux, uy, vx, vy) => { const a = Math.atan2(ux * vy - uy * vx, ux * vx + uy * vy); return a; };
  const t1 = ang(1, 0, (x1p - cxp) / rx, (y1p - cyp) / ry);
  let dt = ang((x1p - cxp) / rx, (y1p - cyp) / ry, (-x1p - cxp) / rx, (-y1p - cyp) / ry);
  if (!sweep && dt > 0) dt -= 2 * Math.PI; else if (sweep && dt < 0) dt += 2 * Math.PI;
  const segs = Math.max(1, Math.ceil(Math.abs(dt) / (Math.PI / 2)));
  const step = dt / segs; const kk = (4 / 3) * Math.tan(step / 4);
  const point = (t) => [cx + rx * Math.cos(t) * cos - ry * Math.sin(t) * sin, cy + rx * Math.cos(t) * sin + ry * Math.sin(t) * cos];
  const deriv = (t) => [-rx * Math.sin(t) * cos - ry * Math.cos(t) * sin, -rx * Math.sin(t) * sin + ry * Math.cos(t) * cos];
  const out = [];
  for (let s = 0; s < segs; s += 1) {
    const a = t1 + s * step; const b = a + step;
    const [ax, ay] = point(a); const [bx2, by2] = point(b); const [dax, day] = deriv(a); const [dbx, dby] = deriv(b);
    out.push([ax + kk * dax, ay + kk * day, bx2 - kk * dbx, by2 - kk * dby, bx2, by2]);
  }
  return out;
}

const ICON_PATHS = new Map();
/** A library icon (../motion/keywordIcons.js, Lucide's, drawn on a 24-unit grid) as one path, `size` across, centred. */
function iconD(name, size) {
  const key = `${name}|${size}`;
  if (!ICON_PATHS.has(key)) {
    const k = size / 24;
    const d = keywordIconPaths(name).map((p) => absolutePath(p, k, -12 * k, -12 * k)).join('');
    if (ICON_PATHS.size > 300) ICON_PATHS.clear();
    ICON_PATHS.set(key, d);
  }
  return ICON_PATHS.get(key);
}

// --- Morphing ----------------------------------------------------------------------

const MORPHS = new Map();
const subpaths = (d) => String(d).match(/[Mm][^Mm]*/g) || [];

/** A path's separate outlines, each with absolute commands only (V2.9.66). */
export const outlinesOf = (d) => subpaths(absolutePath(d));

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
