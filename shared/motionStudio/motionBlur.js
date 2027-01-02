/**
 * MOTION BLUR (Motion Studio, V2.9.64) — a part that moves fast leaves a soft
 * streak, the way a real camera's shutter does (After Effects' motion blur):
 * the part is drawn at several moments across the time the shutter is open
 * and the drawings averaged.
 *
 *   node.motionBlur = { shutter, samples }
 *     shutter  how long the shutter is open, in degrees of a frame at 30 fps
 *              (180 = half a frame, the film look; 720 = two frames)
 *     samples  the most drawings averaged (more = smoother, slower): as many
 *              are used as the distance it travels needs (blurSteps), so a
 *              slow part costs a few and a fast one is never left as ghosts
 *
 * A fixed 30 fps frame keeps the preview and the export the same whatever
 * the export's own frame rate. Only where the part (or what carries it) is
 * moving is anything averaged: a still part is drawn once, exactly as before.
 */
import { sceneMotionSpans } from './scene.js';

export const BLUR_FRAME = 1 / 30;
export const BLUR_AMOUNTS = [
  { id: 'light', label: 'Light', shutter: 90 },
  { id: 'normal', label: 'Normal', shutter: 180 },
  { id: 'strong', label: 'Strong', shutter: 360 },
  { id: 'extra', label: 'Extra', shutter: 720 }
];
export const BLUR_QUALITIES = [
  { id: 'quick', label: 'Quick', samples: 8 },
  { id: 'smooth', label: 'Smooth', samples: 32 }
];
export const MOTION_BLUR_DEFAULTS = { shutter: 180, samples: 32 };
/** About one drawing every this many pixels of travel: below it the steps blend. */
const STEP_PX = 2.5;

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

/** A safe setting, or null for none. */
export function normalizeMotionBlur(raw) {
  if (!raw) return null;
  const r = raw === true ? MOTION_BLUR_DEFAULTS : raw;
  if (typeof r !== 'object') return null;
  const shutter = Number.isFinite(Number(r.shutter)) ? clamp(Number(r.shutter), 10, 720) : MOTION_BLUR_DEFAULTS.shutter;
  const samples = Number.isFinite(Number(r.samples)) ? Math.round(clamp(Number(r.samples), 2, 64)) : MOTION_BLUR_DEFAULTS.samples;
  return { shutter, samples };
}

/**
 * How many drawings a part needs: its travel across the open shutter, in
 * pixels on the frame (`travel`), one drawing every few pixels, at least 3,
 * at most the setting's samples.
 */
export function blurSteps(blur, travel) {
  if (!Number.isFinite(travel)) return blur.samples;
  return Math.max(3, Math.min(blur.samples, Math.ceil(travel / STEP_PX) + 1));
}

/** The moments to draw at scene time t: centred on t across the open shutter (n of them, else samples). */
export function blurMoments(blur, t, n = blur.samples) {
  const open = (blur.shutter / 360) * BLUR_FRAME;
  return Array.from({ length: n }, (_, i) => Math.round((t + open * (i / (n - 1) - 0.5)) * 1e6) / 1e6);
}

const spansCache = new WeakMap();
/**
 * Where a part can change: its own keys, its parts inside, and what carries
 * it (its parents, a path it rides, a shape it is seen through).
 */
function partSpans(scene, id) {
  let byId = spansCache.get(scene);
  if (!byId) { byId = new Map(); spansCache.set(scene, byId); }
  if (byId.has(id)) return byId.get(id);
  const nodes = new Map(scene.nodes.map((n) => [n.id, n]));
  const keep = new Set();
  const addUp = (nid, hops = 0) => {
    const n = nodes.get(nid);
    if (!n || keep.has(nid) || hops > 64) return;
    keep.add(nid);
    if (n.parent) addUp(n.parent, hops + 1);
    if (n.follow?.target) addUp(n.follow.target, hops + 1);
    if (n.react?.target) addUp(n.react.target, hops + 1);
    if (n.matte) addUp(n.matte, hops + 1);
  };
  addUp(id);
  const addDown = (nid) => scene.nodes.forEach((n) => { if (n.parent === nid && !keep.has(n.id)) { keep.add(n.id); addDown(n.id); } });
  addDown(id);
  // Code can read any part: a part with code anywhere counts as moving while it is on.
  // A camera moves everything it sees (V2.9.65).
  const spans = sceneMotionSpans({ nodes: scene.nodes.filter((n) => keep.has(n.id) || n.code || n.kind === 'camera') });
  byId.set(id, spans);
  return spans;
}

/** Whether a part may move while the shutter is open around t. */
export function blurNeeded(scene, id, blur, t) {
  const open = (blur.shutter / 360) * BLUR_FRAME;
  const from = t - open / 2; const to = t + open / 2;
  return partSpans(scene, id).some((s) => s.end >= from && s.start <= to);
}
