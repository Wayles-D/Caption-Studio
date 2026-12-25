/**
 * BEAT-ASSISTED EDITING (V2.9.67) — the edits the beat tools make, worked out
 * from the beats on the timeline (shared/rhythm/rhythmGrid.js) and nothing
 * else, so the preview, the tests and any future caller get the same answer.
 * Pure: no state, no DOM. Every result is ordinary data the app already
 * stores (keyframe entries, layer spans, sound times, word indices), so what
 * a tool makes is edited afterwards with the usual tools.
 *
 *   pickBeats        which beats in a span a tool uses: every beat, every
 *                    2nd, or each bar start
 *   pictureSlots     one span per picture, beat to beat
 *   zoomKeyframes    the video punching in on each beat (scale keys)
 *   shakeKeyframes   the video shaking on each beat (position keys)
 *   flashKeyframes   a white layer flashing on each beat (opacity keys)
 *   keywordsOnBeats  the keywords said on a beat
 */

/** How often a tool acts, in the words the card shows. */
export const BEAT_EVERY = [
  { id: 'beat', label: 'Every beat' },
  { id: 'two', label: 'Every 2nd beat' },
  { id: 'bar', label: 'Each bar start' }
];
export const BEAT_STRENGTHS = [
  { id: 'subtle', label: 'Subtle' },
  { id: 'medium', label: 'Medium' },
  { id: 'strong', label: 'Strong' }
];
const ZOOM_AMOUNT = { subtle: 0.06, medium: 0.12, strong: 0.2 };
const SHAKE_AMOUNT = { subtle: 1.2, medium: 2.4, strong: 4 }; // % of the frame
const FLASH_AMOUNT = { subtle: 45, medium: 75, strong: 100 }; // opacity at the flash

/** How long a beat's hit lasts before things settle (seconds), never past half the gap to the next one. */
const HIT = 0.22;

const r3 = (v) => Math.round(v * 1000) / 1000;

/**
 * The beats a tool uses between start and end (timeline seconds), in time
 * order: every beat, every 2nd from the first one in the span, or each bar
 * start (the downbeats when the music showed them, else every 4th beat).
 * @returns {{time:number, strength:number}[]}
 */
export function pickBeats(beats, { start = 0, end = Infinity, every = 'beat' } = {}) {
  const inside = (beats || []).filter((b) => b && Number.isFinite(b.time) && b.time >= start - 1e-6 && b.time <= end + 1e-6);
  if (every === 'two') return inside.filter((_, i) => i % 2 === 0);
  if (every === 'bar') {
    const downs = inside.filter((b) => b.type === 'downbeat');
    return downs.length ? downs : inside.filter((_, i) => i % 4 === 0);
  }
  return inside;
}

/** How long each beat's hit can last: HIT, or less when the next picked beat comes sooner. */
function hitLengths(times) {
  return times.map((t, i) => {
    const gap = i < times.length - 1 ? times[i + 1] - t : Infinity;
    return Math.max(0.04, Math.min(HIT, gap * 0.6));
  });
}

/**
 * One span per picture: picture n from the n-th picked beat to the next (the
 * last to `end`). Stops when the pictures or the beats run out; with `loop`
 * the pictures repeat until the beats do.
 * @returns {{index:number, start:number, end:number}[]} index into the pictures
 */
export function pictureSlots(times, count, { end = Infinity, loop = false, minLength = 0.1 } = {}) {
  const out = [];
  if (!count) return out;
  for (let i = 0; i < times.length; i++) {
    if (!loop && i >= count) break;
    const s = times[i];
    const e = i < times.length - 1 ? times[i + 1] : Math.min(end, s + Math.max(0.5, i ? times[i] - times[i - 1] : 1));
    if (e - s < minLength) continue;
    out.push({ index: i % count, start: r3(s), end: r3(Math.min(e, end)) });
  }
  return out.filter((s) => s.end - s.start >= minLength);
}

/**
 * The video punching in on each beat: held at its own scale just before, in
 * at the beat, back out as the hit ends. `baseAt(t)` is the video's scale at
 * t before the edit, so a video already zoomed keeps its zoom between hits.
 * @returns keyframe entries { t, easing, values: { scale } } (timeline time)
 */
export function zoomKeyframes(times, { strength = 'medium', baseAt = () => 1 } = {}) {
  const k = ZOOM_AMOUNT[strength] ?? ZOOM_AMOUNT.medium;
  const lengths = hitLengths(times);
  return times.flatMap((t, i) => {
    const base = baseAt(t);
    return [
      { t: r3(Math.max(0, t - 0.04)), easing: 'linear', values: { scale: r3(base) } },
      { t: r3(t), easing: 'ease-out', values: { scale: r3(base * (1 + k)) } },
      { t: r3(t + lengths[i]), easing: 'ease-out', values: { scale: r3(base) } }
    ];
  });
}

/**
 * The video shaking on each beat: a few quick jolts that die away, held a
 * little closer while it shakes so no edge shows. `baseAt(property, t)` is
 * the value before the edit.
 * @returns keyframe entries { t, easing, values: { positionX, positionY, scale } }
 */
export function shakeKeyframes(times, { strength = 'medium', baseAt = (p) => (p === 'scale' ? 1 : 0) } = {}) {
  const a = SHAKE_AMOUNT[strength] ?? SHAKE_AMOUNT.medium;
  const lengths = hitLengths(times);
  // Right-up, left-down, right, left, settle: each smaller than the last.
  const path = [[1, -0.6], [-0.8, 0.7], [0.5, -0.4], [-0.25, 0.2]];
  return times.flatMap((t, i) => {
    const x0 = baseAt('positionX', t); const y0 = baseAt('positionY', t); const s0 = baseAt('scale', t);
    const closer = r3(s0 * (1 + a / 50));
    const step = lengths[i] / (path.length + 1);
    return [
      { t: r3(Math.max(0, t - 0.03)), easing: 'linear', values: { positionX: r3(x0), positionY: r3(y0), scale: r3(s0) } },
      ...path.map(([dx, dy], j) => ({ t: r3(t + step * j), easing: 'linear', values: { positionX: r3(x0 + dx * a), positionY: r3(y0 + dy * a), scale: closer } })),
      { t: r3(t + lengths[i]), easing: 'ease-out', values: { positionX: r3(x0), positionY: r3(y0), scale: r3(s0) } }
    ];
  });
}

/**
 * A white layer flashing on each beat: clear, bright at the beat, fading as
 * the hit ends. Times are the LAYER's own (seconds from `layerStart`).
 * @returns keyframe entries { t, easing, values: { opacity } }
 */
export function flashKeyframes(times, layerStart, { strength = 'medium' } = {}) {
  const peak = FLASH_AMOUNT[strength] ?? FLASH_AMOUNT.medium;
  const lengths = hitLengths(times);
  const list = [{ t: 0, easing: 'linear', values: { opacity: 0 } }];
  times.forEach((t, i) => {
    const at = t - layerStart;
    if (at > 0.03) list.push({ t: r3(at - 0.02), easing: 'linear', values: { opacity: 0 } });
    list.push({ t: r3(Math.max(0, at)), easing: 'linear', values: { opacity: peak } });
    list.push({ t: r3(at + lengths[i]), easing: 'ease-out', values: { opacity: 0 } });
  });
  // One entry a moment: a later one wins where two land together.
  const byTime = new Map();
  list.forEach((k) => byTime.set(k.t, k));
  return [...byTime.values()].sort((x, y) => x.t - y.t);
}

/**
 * The keywords said on a beat: a keyword whose start is within `tolerance`
 * seconds of a picked beat. Their timing is never changed: the caller gives
 * them a stronger motion as they are said.
 * @param {{start:number, isKeyword?:boolean}[]} words  the transcript (index = word index)
 * @returns {number[]} word indices
 */
export function keywordsOnBeats(words, times, { start = 0, end = Infinity, tolerance = 0.12, keywordsOnly = true } = {}) {
  const out = [];
  (words || []).forEach((w, i) => {
    if (!w || !Number.isFinite(w.start) || w.start < start - 1e-6 || w.start > end + 1e-6) return;
    if (keywordsOnly && !w.isKeyword) return;
    if (times.some((t) => Math.abs(t - w.start) <= tolerance)) out.push(i);
  });
  return out;
}

/**
 * Keyframe entries merged into an existing list: a new entry replaces any
 * value of the same property within `window` seconds of it, so running a tool
 * twice does not pile keys on keys. Entries left empty go.
 */
export function mergeKeyframes(existing, added, window = 0.02) {
  let list = (Array.isArray(existing) ? existing : []).map((k) => ({ ...k, values: { ...k.values } }));
  added.forEach((a) => {
    const props = Object.keys(a.values);
    list = list.map((k) => {
      if (Math.abs(k.t - a.t) > window || Math.abs(k.t - a.t) < 1e-6) return k;
      const values = { ...k.values };
      props.forEach((p) => delete values[p]);
      return { ...k, values };
    }).filter((k) => Object.keys(k.values).length);
    const same = list.find((k) => Math.abs(k.t - a.t) < 1e-6);
    if (same) { same.values = { ...same.values, ...a.values }; same.easing = a.easing || same.easing; } else list.push({ t: a.t, easing: a.easing, values: { ...a.values } });
  });
  return list.sort((x, y) => x.t - y.t);
}
