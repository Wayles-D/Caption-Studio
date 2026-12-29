/**
 * A VALUE AS A LINE OVER TIME (V2.9.118): what the timeline's Curves view draws and drags
 * (src/components/motionStudio/MotionGraph.jsx). A number is drawn as itself; a colour, a shape or
 * words as steps from one key to the next, so their speed can be shaped too.
 */
import { getProp, setKeyEasing, moveKey, setValue, KEY_TOLERANCE } from './edit.js';
import { isKeyframed, evaluateProp, DEFAULT_KEY_EASING } from './props.js';
import { resolveEasing, bezierNear, cubicBezierSpec } from '../motion/easing.js';

/** { numeric, points: [{ t, v, e }] } for an animated setting; null for one that is not. */
export function graphOf(node, root) {
  const raw = getProp(node, root);
  if (!isKeyframed(raw) || !raw.k.length) return null;
  const numeric = raw.k.every((k) => Number.isFinite(k.v));
  return { numeric, points: raw.k.map((k, i) => ({ t: k.t, v: numeric ? k.v : i, e: k.e || DEFAULT_KEY_EASING })) };
}

/** The line between two keys: [[t, v], …]. */
export function segmentLine(a, b, count = 40) {
  const fn = resolveEasing(b.e);
  return Array.from({ length: count + 1 }, (_, i) => { const p = i / count; return [a.t + (b.t - a.t) * p, a.v + (b.v - a.v) * fn(p)]; });
}

/** The two handles of the line into `b`, as places on the graph; null for a jump, or where the value stays the same. */
export function segmentHandles(a, b) {
  const h = bezierNear(b.e);
  if (!h || Math.abs(b.v - a.v) < 1e-9 || !(b.t > a.t)) return null;
  const [x1, y1, x2, y2] = h; const at = (x, y) => ({ t: a.t + (b.t - a.t) * x, v: a.v + (b.v - a.v) * y });
  return [at(x1, y1), at(x2, y2)];
}

/** How far past its two values a handle may pull the line: one whole step either way. */
const PULL = 1;
/** One handle (0 or 1) of the line into `b` moved to a place on the graph: the curve that gives. */
export function pulledCurve(a, b, which, t, v) {
  const h = (bezierNear(b.e) || [0.33, 0, 0.67, 1]).slice();
  h[which * 2] = Math.max(0, Math.min(1, (t - a.t) / Math.max(1e-6, b.t - a.t)));
  h[which * 2 + 1] = Math.max(-PULL, Math.min(1 + PULL, (v - a.v) / (b.v - a.v || 1)));
  return cubicBezierSpec(...h);
}
export const setCurve = (scene, id, root, t, spec) => setKeyEasing(scene, id, root, t, spec);

/** A key moved on the graph, in time (never past its neighbours) and in value (numbers only). Returns { scene, t }. */
export function moveGraphKey(scene, node, root, from, { t = from, v = null, length = Infinity }) {
  const g = graphOf(node, root);
  const i = g ? g.points.findIndex((p) => Math.abs(p.t - from) < KEY_TOLERANCE) : -1;
  if (i < 0) return { scene, t: from };
  const step = KEY_TOLERANCE * 2;
  const lo = i > 0 ? g.points[i - 1].t + step : 0; const hi = i < g.points.length - 1 ? g.points[i + 1].t - step : length;
  const to = Math.round(Math.max(lo, Math.min(hi, t)) * 1000) / 1000;
  let next = moveKey(scene, node.id, root, from, to);
  if (g.numeric && Number.isFinite(v)) next = setValue(next, node.id, root, v, to);
  return { scene: next, t: to };
}

/** The least and most the lines reach, with a little room. */
export function graphRange(graphs) {
  let lo = Infinity; let hi = -Infinity;
  graphs.forEach((g) => g.points.forEach((p, i) => { const line = i ? segmentLine(g.points[i - 1], p, 24) : [[p.t, p.v]]; line.forEach(([, v]) => { lo = Math.min(lo, v); hi = Math.max(hi, v); }); }));
  if (!Number.isFinite(lo)) return [0, 1];
  const room = (hi - lo) * 0.14 || Math.max(1, Math.abs(hi) * 0.1);
  return [lo - room, hi + room];
}
export const valueNow = (node, root, t) => evaluateProp(getProp(node, root), t);
