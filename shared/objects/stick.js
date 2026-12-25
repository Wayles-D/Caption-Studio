/**
 * STICK TO AN OBJECT (V2.9.69) — a text, picture, shape or graphic that moves
 * (and grows) with something tracked in Objects (shared/objects/tracking.js).
 *
 * The track is BAKED into the layer's own position (and scale) keyframes, the
 * way editors apply tracking data: nothing new is drawn, the preview and the
 * export already play keyframes the same, and the diamonds can be fixed by
 * hand afterwards. Sticking again (after re-tracking) replaces them.
 *
 *   samples   the object at moments across the layer: { t, box } where t is
 *             the keyframe time to write and box is the object on the canvas
 *             as fractions { cx, cy, size } (size: the square root of its
 *             area, so it grows evenly whichever way it turns), or null where
 *             the object is not seen (no key is written there; the layer
 *             holds or glides across, as keyframes do)
 *   anchor    the moment it was stuck: the layer's own { x, y, scale } then
 *             (x, y in % of the canvas) and the object's box then. The layer
 *             keeps that place relative to the object.
 *   follow    'position'  moves with it
 *             'size'      moves with it, and grows and shrinks with it (its
 *                         distance from the object's centre too)
 *
 * The keys are thinned (simplifyKeys): a key is kept only where leaving it
 * out would put the layer more than a hair (0.15% of the canvas, 0.5% of its
 * size) from where the object puts it.
 */

export const STICK_FOLLOW = [
  { id: 'position', label: 'Position' },
  { id: 'size', label: 'Position and size' }
];
export const STICK_STEP = 1 / 15;
const POSITION_TOLERANCE = 0.15;
const SCALE_TOLERANCE = 0.005;

/** A video-space box as the canvas sees it: corners from coordinates.js's videoBoxToComposition → { cx, cy, size } (fractions). */
export function boxOnCanvas(corners) {
  if (!corners || corners.length !== 4) return null;
  const cx = corners.reduce((s, c) => s + c.x, 0) / 4;
  const cy = corners.reduce((s, c) => s + c.y, 0) / 4;
  const d = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
  const size = Math.sqrt(d(corners[0], corners[1]) * d(corners[1], corners[2]));
  return size > 0 ? { cx, cy, size } : null;
}

/** The layer's place for one object box: { positionX, positionY, scale? }. */
export function stuckValues(box, anchor, follow = 'position') {
  const grow = follow === 'size' ? box.size / anchor.box.size : 1;
  const dx = anchor.x - anchor.box.cx * 100;
  const dy = anchor.y - anchor.box.cy * 100;
  const values = { positionX: box.cx * 100 + dx * grow, positionY: box.cy * 100 + dy * grow };
  if (follow === 'size') values.scale = anchor.scale * grow;
  return values;
}

/**
 * Only the keys that matter: one stretch at a time (Ramer–Douglas–Peucker on
 * time), a key kept where a straight glide between its neighbours would miss
 * by more than the tolerance. A gap (null box) always splits the stretch.
 */
export function simplifyKeys(keys) {
  if (keys.length <= 2) return keys;
  const off = (a, b, k) => {
    const f = (k.t - a.t) / (b.t - a.t || 1);
    const at = (p) => a.values[p] + (b.values[p] - a.values[p]) * f;
    const pos = Math.max(Math.abs(at('positionX') - k.values.positionX), Math.abs(at('positionY') - k.values.positionY)) / POSITION_TOLERANCE;
    const sc = k.values.scale != null ? Math.abs(at('scale') - k.values.scale) / (SCALE_TOLERANCE * Math.max(0.05, k.values.scale)) : 0;
    return Math.max(pos, sc);
  };
  const keep = new Set([0, keys.length - 1]);
  const stack = [[0, keys.length - 1]];
  while (stack.length) {
    const [i, j] = stack.pop();
    let worst = 0;
    let at = -1;
    for (let k = i + 1; k < j; k++) {
      const e = off(keys[i], keys[j], keys[k]);
      if (e > worst) { worst = e; at = k; }
    }
    if (worst > 1 && at > 0) { keep.add(at); stack.push([i, at], [at, j]); }
  }
  return keys.filter((_, i) => keep.has(i));
}

/** The keyframes for every sample: linear between them (the track is already smooth), thinned per seen stretch. */
export function stickKeyframes(samples, anchor, follow = 'position') {
  const out = [];
  let run = [];
  const flush = () => { out.push(...simplifyKeys(run)); run = []; };
  for (const s of samples || []) {
    if (!s?.box || !(s.box.size > 0)) { flush(); continue; }
    run.push({ t: s.t, easing: 'linear', values: stuckValues(s.box, anchor, follow) });
  }
  flush();
  return out;
}

/** The properties a stick writes, so sticking again replaces only those. */
export const stuckProperties = (follow) => (follow === 'size' ? ['positionX', 'positionY', 'scale'] : ['positionX', 'positionY']);

/**
 * Existing keyframes with the stuck properties taken out between `from` and
 * `to` (keyframe times), the new keys merged in; an entry left with no values
 * goes. Keys outside the stuck stretch, and every other property, stay.
 */
export function replaceStuckKeys(existing, added, properties, from, to) {
  const kept = (existing || []).map((k) => {
    if (k.t < from - 1e-6 || k.t > to + 1e-6) return k;
    const values = { ...k.values };
    properties.forEach((p) => delete values[p]);
    return Object.keys(values).length ? { ...k, values } : null;
  }).filter(Boolean);
  const merged = [...kept];
  for (const a of added) {
    const near = merged.findIndex((k) => Math.abs(k.t - a.t) < 1e-4);
    if (near >= 0) merged[near] = { ...merged[near], easing: a.easing, values: { ...merged[near].values, ...a.values } };
    else merged.push(a);
  }
  return merged.sort((a, b) => a.t - b.t);
}
