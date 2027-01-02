/**
 * A WORD MOVED BY HAND (V2.9.147): someone drags a caption word across the
 * video with a finger, and the word makes that same journey: the same line, the
 * same speed, the same pauses. Nothing to set.
 *
 *   finger samples ─► buildWordPath ─► captionTransforms['w<n>'].path ─► wordPathAt
 *
 * The preview and the export both draw the word where wordPathAt says, so they
 * cannot disagree. Pure: no DOM, no state.
 *
 *   path
 *   ├── pts      [[x, y], …] every STEP seconds, how far the word is from its
 *   │            own place in the caption, in the 330-wide box every word
 *   │            offset is kept in (captionGraphics.js's wordOffsetToCanvasPx)
 *   ├── dur      how long the hand took, glide to rest included
 *   ├── speed    1 as drawn; less is slower, more is faster
 *   ├── enters   it came from somewhere else: not on screen until it sets off
 *   ├── leaves   it ended off the picture: gone once it gets there
 *   ├── behind   'auto' | 'all' | 'none': passes behind the person and comes
 *   │            out again | behind them to the end | always in front
 *   ├── trackKey whose mask it goes behind (shared/objects/occlusion.js)
 *   ├── spans    [[from, to], …] the parts of the journey spent behind them,
 *   │            as shares of it (0–1), so they keep their place at any speed
 *   └── rest     whether it is still behind them once it has arrived
 *
 * TIMES are the caption's own (the original video's): the journey starts as
 * the word is said, sooner if the caption would end first, and is played
 * faster only when the whole caption is shorter than the drag.
 */
import { CAPTIONS_BEHIND_ID } from './objects/occlusion.js';

export const PATH_STEP = 1 / 30;
export const MAX_PATH_SECONDS = 6;
export const PATH_SPEEDS = [0.3, 3];
export const PATH_BEHIND = ['auto', 'all', 'none'];
/** The box's width, which every offset is measured in (captionGraphics.js's PHONE_FRAME_CSS_WIDTH). */
const BOX = 330;
/** How quickly the word settles after the finger lets go (per second): nearly there in a third of a second, and it eases in. */
const SETTLE = 15;
/** Less than this is a finger holding still. */
const STILL = 5;
/** The hand's shake, smoothed out over this long either side (seconds). */
const STEADY = 0.045;

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const num = (v, d = 0) => (Number.isFinite(+v) && v !== null && v !== '' ? +v : d);
const round = (v) => Math.round(v * 10) / 10;

/** A stored path made whole, or null when there is none. */
export function normalizeWordPath(raw) {
  if (!raw || typeof raw !== 'object' || !Array.isArray(raw.pts)) return null;
  const pts = raw.pts.filter((p) => Array.isArray(p) && p.length === 2 && p.every(Number.isFinite));
  if (pts.length < 2) return null;
  return {
    pts,
    dur: clamp(num(raw.dur, (pts.length - 1) * PATH_STEP), 0.05, MAX_PATH_SECONDS + 2),
    speed: clamp(num(raw.speed, 1), ...PATH_SPEEDS),
    enters: !!raw.enters,
    leaves: !!raw.leaves,
    behind: PATH_BEHIND.includes(raw.behind) ? raw.behind : 'auto',
    trackKey: typeof raw.trackKey === 'string' && raw.trackKey ? raw.trackKey : null,
    spans: (Array.isArray(raw.spans) ? raw.spans : []).filter((s) => Array.isArray(s) && s.length === 2 && s.every(Number.isFinite) && s[1] > s[0]),
    rest: !!raw.rest
  };
}

const known = new WeakMap();
/** The path of word `wordIndex` in a caption-transform map, or null. Remembered per stored object: it is asked every frame. */
export function wordPathOf(transforms, wordIndex) {
  const raw = wordIndex == null ? null : transforms?.[`w${wordIndex}`]?.path;
  if (!raw || typeof raw !== 'object') return null;
  if (!known.has(raw)) known.set(raw, normalizeWordPath(raw));
  return known.get(raw);
}

// --- From a finger to a path -------------------------------------------------------------

/** Where the finger was at `t`, straight between its samples. */
function fingerAt(samples, t) {
  if (t <= samples[0].t) return samples[0];
  for (let i = 1; i < samples.length; i++) {
    const a = samples[i - 1];
    const b = samples[i];
    if (t <= b.t) {
      const k = b.t > a.t ? (t - a.t) / (b.t - a.t) : 1;
      return { x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k };
    }
  }
  return samples[samples.length - 1];
}

/**
 * The path a finger drew.
 *
 * @param {{t:number,x:number,y:number}[]} samples  the finger, seconds and box units from the frame's top left
 * @param {{x:number,y:number,width:number,height:number}} home  the word where the caption puts it (its centre and size), same units
 * @param {number} frameHeight  the frame's height in box units (its width is always 330)
 * @returns the path's pts, dur, enters and leaves, or null for a press that went nowhere
 */
export function buildWordPath(samples, home, frameHeight) {
  const list = (samples || []).filter((s) => [s?.t, s?.x, s?.y].every(Number.isFinite)).sort((a, b) => a.t - b.t);
  if (list.length < 2) return null;
  const far = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
  const first = list[0];
  if (!list.some((s) => far(s, first) > 10)) return null;

  // Holding still before setting off, and after arriving, is not part of it
  // (a finger that holds still trembles: on a phone a screen pixel is two of these).
  const last = list[list.length - 1];
  const setsOff = list.findIndex((s) => far(s, first) > STILL);
  let arrives = list.length - 1;
  while (arrives > 0 && far(list[arrives], last) <= STILL) arrives -= 1;
  const held = list[Math.max(0, setsOff - 1)];
  const from = held.t;
  const to = Math.min(list[Math.min(list.length - 1, arrives + 1)].t, from + MAX_PATH_SECONDS);

  // Picked up on the word itself, it is carried from there; picked up anywhere
  // else, the word comes from under the finger.
  const grabX = Math.max(home.width / 2, 22);
  const grabY = Math.max(home.height / 2, 22);
  const onWord = Math.abs(first.x - home.x) <= grabX && Math.abs(first.y - home.y) <= grabY;
  const hold = onWord ? { x: held.x - home.x, y: held.y - home.y } : { x: 0, y: 0 };
  const at = (t) => { const p = fingerAt(list, t); return { x: p.x - hold.x - home.x, y: p.y - hold.y - home.y }; };

  const count = Math.max(2, Math.ceil((to - from) / PATH_STEP) + 1);
  let pts = Array.from({ length: count }, (_, i) => at(Math.min(to, from + i * PATH_STEP)));

  // The hand's shake: an average over the moments around each one, less and
  // less towards the two ends, which stay exactly where the finger was.
  const reach = Math.max(1, Math.round((STEADY * 2) / PATH_STEP));
  const steady = pts.map((_, i) => {
    const r = Math.min(reach, i, pts.length - 1 - i);
    let x = 0; let y = 0; let w = 0;
    for (let j = -r; j <= r; j++) {
      const k = Math.exp(-((j * PATH_STEP) ** 2) / (2 * STEADY * STEADY));
      x += pts[i + j].x * k; y += pts[i + j].y * k; w += k;
    }
    return { x: x / w, y: y / w };
  });
  pts = steady;

  // Dropped near its own place in the caption, it lands exactly on it.
  const end = pts[pts.length - 1];
  const roamed = !onWord || pts.some((p) => Math.hypot(p.x, p.y) > 60);
  const homeward = roamed && Math.abs(end.x) <= Math.max(14, home.width * 0.3) && Math.abs(end.y) <= Math.max(14, home.height * 0.6);
  if (homeward) {
    pts = pts.map((p, i) => { const k = (i / (pts.length - 1)) ** 2; return { x: p.x - end.x * k, y: p.y - end.y * k }; });
  }

  // Begun or ended at the edge of the picture: it comes from, or goes on,
  // right off it, in the direction it was already going.
  const outside = (p) => home.x + p.x + home.width / 2 <= 0 || home.x + p.x - home.width / 2 >= BOX
    || home.y + p.y + home.height / 2 <= 0 || home.y + p.y - home.height / 2 >= frameHeight;
  const atEdge = (p) => {
    const cx = home.x + p.x; const cy = home.y + p.y;
    return cx < BOX * 0.1 || cx > BOX * 0.9 || cy < frameHeight * 0.05 || cy > frameHeight * 0.95;
  };
  const beyond = (edge, inner) => {
    const d = Math.hypot(edge.x - inner.x, edge.y - inner.y);
    if (d < 0.5) return [];
    // Never a crawl: at least a frame's width a second.
    const step = Math.max(d / Math.max(1, Math.min(3, pts.length - 1)), BOX * PATH_STEP);
    const ux = (edge.x - inner.x) / d; const uy = (edge.y - inner.y) / d;
    const more = [];
    let p = edge;
    while (!outside(p) && more.length < 45) { p = { x: p.x + ux * step, y: p.y + uy * step }; more.push(p); }
    return outside(p) ? more : [];
  };
  const near = Math.min(3, pts.length - 1);
  const before = !onWord && atEdge(pts[0]) ? beyond(pts[0], pts[near]) : [];
  const after = !homeward && atEdge(pts[pts.length - 1]) ? beyond(pts[pts.length - 1], pts[pts.length - 1 - near]) : [];
  pts = [...before.reverse(), ...pts, ...after];
  const leaves = outside(pts[pts.length - 1]);

  // IT NEVER STOPS DEAD: the word follows the hand as if on a soft lead, so a
  // flick glides to rest. It starts at the hand's own speed, so it is never late off the mark.
  const out = [pts[0]];
  const v = { x: (pts[1].x - pts[0].x) / PATH_STEP, y: (pts[1].y - pts[0].y) / PATH_STEP };
  const p = { ...pts[0] };
  const fine = 8;
  const h = PATH_STEP / fine;
  for (let i = 1; i < pts.length + 30; i++) {
    const a = pts[Math.min(pts.length - 1, i - 1)];
    const b = pts[Math.min(pts.length - 1, i)];
    for (let s = 1; s <= fine; s++) {
      for (const k of ['x', 'y']) {
        const goal = a[k] + (b[k] - a[k]) * (s / fine);
        const goalV = (b[k] - a[k]) / PATH_STEP;
        v[k] += (SETTLE * SETTLE * (goal - p[k]) + 2 * SETTLE * (goalV * 0.6 - v[k])) * h;
        p[k] += v[k] * h;
      }
    }
    out.push({ ...p });
    if (i >= pts.length - 1 && Math.hypot(p.x - b.x, p.y - b.y) < 0.4 && Math.hypot(v.x, v.y) < 8) break;
    if (leaves && i >= pts.length - 1 && outside(p)) break;
  }
  // Exactly where it was let go (or exactly home), at the very end.
  if (!leaves) { const goal = pts[pts.length - 1]; out[out.length - 1] = homeward ? { x: 0, y: 0 } : goal; }
  return {
    pts: out.map((q) => [round(q.x), round(q.y)]),
    dur: +((out.length - 1) * PATH_STEP).toFixed(3),
    speed: 1,
    enters: !onWord,
    leaves
  };
}

// --- Where the word is --------------------------------------------------------------------

/**
 * When the journey runs: it sets off as the word is said, sooner when the
 * caption would be over first. A word that stays is given a moment at rest.
 */
export function wordPathWindow(path, word, container) {
  const from = num(container?.start, num(word?.start));
  const to = Math.max(from + 0.05, num(container?.end, num(word?.end, from + 1)));
  const room = to - from;
  const rest = path.leaves ? 0 : Math.min(0.4, room * 0.25);
  const length = Math.min(path.dur / path.speed, room - rest);
  const start = clamp(num(word?.start, from), from, Math.max(from, to - rest - length));
  return { start, end: start + length, until: to };
}

/** How far from home at `share` (0–1) of the journey: a smooth curve through its points. */
export function wordPathOffset(path, share) {
  const { pts } = path;
  const f = clamp(share, 0, 1) * (pts.length - 1);
  const i = Math.min(pts.length - 2, Math.floor(f));
  const k = f - i;
  const a = pts[Math.max(0, i - 1)]; const b = pts[i]; const c = pts[i + 1]; const d = pts[Math.min(pts.length - 1, i + 2)];
  const curve = (n) => 0.5 * (2 * b[n] + (c[n] - a[n]) * k + (2 * a[n] - 5 * b[n] + 4 * c[n] - d[n]) * k * k + (3 * b[n] - a[n] - 3 * c[n] + d[n]) * k * k * k);
  return { x: curve(0), y: curve(1) };
}

/** How long the picture is "open" for the streak a fast word leaves, and how long its lean is felt over (seconds). */
const SHUTTER = 0.04;
const LEAN_OVER = 0.1;

/**
 * The word at `time`, or null when nobody moved it:
 * `shown` whether it is on screen at all, `x, y` from its own place (box
 * units), `lean` in degrees (into the way it is going), `alpha`, `trail` how
 * far it came while the picture was open (box units), `behind` the person.
 */
export function wordPathAt(params, word, container, time) {
  const path = wordPathOf(params?.captionTransforms, word?.wordIndex);
  if (!path) return null;
  const w = wordPathWindow(path, word, container);
  const length = Math.max(1e-3, w.end - w.start);
  const share = (time - w.start) / length;
  const here = wordPathOffset(path, share);
  const moving = share >= 0 && share < 1;
  const shown = !(path.enters && share < 0) && !(path.leaves && share >= 1);
  const state = { path, window: w, share, moving, shown, ...here, lean: 0, alpha: 1, trail: { x: 0, y: 0 }, behind: isBehindAt(path, share) };
  if (!moving && share < 1) return state;
  const back = (seconds) => wordPathOffset(path, (time - seconds - w.start) / length);
  const ago = back(LEAN_OVER);
  state.lean = clamp(((here.x - ago.x) / LEAN_OVER / BOX) * 2, -6, 6);
  if (!moving) return state;
  const open = back(SHUTTER);
  state.trail = { x: here.x - open.x, y: here.y - open.y };
  // Appearing in the middle of the picture, it comes up rather than popping in.
  if (path.enters) state.alpha = clamp((time - w.start) / Math.min(0.12, length * 0.3), 0, 1);
  return state;
}

/** Whether the word is behind the person at this share of its journey. */
function isBehindAt(path, share) {
  if (share >= 1) return path.rest;
  return path.spans.some(([a, b]) => share >= a && share < b);
}

// --- Behind the person ----------------------------------------------------------------------

/**
 * Which parts of the journey are spent behind the person, from where the word
 * is over them: `covered(share)` is asked along the way.
 * 'auto': it passes behind them and comes out again. Where it sets off from
 * ON them (most captions sit there) it leaves in front, and where it stops on
 * them it stays in front, so it never vanishes on the spot and can be read. 'all': behind them throughout.
 */
export function behindSpans(mode, covered, { steps = 60 } = {}) {
  if (mode === 'none') return { spans: [], rest: false };
  if (mode === 'all') return { spans: [[0, 1]], rest: true };
  const spans = [];
  let from = null;
  let away = false;
  for (let i = 0; i <= steps; i++) {
    const on = covered(i / steps);
    if (!on) away = true;
    if (!away) continue;
    if (on && from == null) from = i;
    if (!on && from != null) { spans.push([Math.max(0, from - 1) / steps, i / steps]); from = null; }
  }
  return { spans, rest: false };
}

/** Whether any caption word is ever behind someone: the captions are then drawn in two passes. */
export function wordsGoBehind(transforms) {
  return Object.keys(transforms || {}).some((key) => {
    if (key[0] !== 'w') return false;
    const path = wordPathOf(transforms, key.slice(1));
    return !!path && (path.rest || path.spans.length > 0);
  });
}

/** Every word with a path, with the stretch it is timed against: [{ word, container, path }]. */
export function movedWords(transforms, phrases, containerOf = (phrase) => phrase) {
  return (phrases || []).flatMap((phrase) => (phrase.words || [])
    .map((word) => ({ word, path: wordPathOf(transforms, word.wordIndex) }))
    .filter(({ path }) => path)
    .map(({ word, path }) => ({ word, path, container: containerOf(phrase, word) })));
}

/**
 * What a caption word is timed against in each way captions are shown: the
 * whole caption; the word alone, one word at a time; its own line, in a stack.
 */
export function wordContainer(mode, phrase, word, lineOf = null) {
  if (mode === 'word') return { start: word.start, end: word.end };
  if (mode === 'rolling-stack') return lineSpan(lineOf?.(phrase, word) || [word]);
  return phrase;
}

/** From the first word of a line to its last. */
export function lineSpan(words) {
  return { start: Math.min(...words.map((w) => num(w.start))), end: Math.max(...words.map((w) => num(w.end))) };
}

/** When a word is behind someone: [[start, end], …], in the caption's own time. */
export function behindTimes(path, word, container) {
  const w = wordPathWindow(path, word, container);
  const out = path.spans.map(([a, b]) => [w.start + a * (w.end - w.start), w.start + b * (w.end - w.start)]);
  if (path.rest && !path.leaves) {
    const tail = out[out.length - 1];
    if (tail && Math.abs(tail[1] - w.end) < 1e-6) tail[1] = w.until; else out.push([w.end, w.until]);
  }
  return out.filter(([a, b]) => b - a > 1e-3);
}

/** The instants the export must cut at, and the stretch it must sample closely. */
export function wordPathTimes(path, word, container) {
  const w = wordPathWindow(path, word, container);
  // A breath longer than the journey: the lean eases off after it lands.
  return { span: { start: w.start, end: Math.min(w.until, w.end + LEAN_OVER) }, cuts: [w.start, w.end, ...behindTimes(path, word, container).flat()] };
}

/**
 * The relationships that put the person in front of moved words, one per
 * word, in the shape every other layer behind someone uses. `toTimeline`
 * turns a stretch of the original into the timeline's (one or several).
 */
export function wordPathRelations(transforms, moved, toTimeline = (a, b) => [[a, b]], edgeOf = () => ({})) {
  return moved.filter(({ path }) => path.trackKey).map(({ word, container, path }) => {
    const spans = behindTimes(path, word, container).flatMap(([a, b]) => toTimeline(a, b));
    if (!spans.length) return null;
    return {
      id: `occword${word.wordIndex}`, trackKey: path.trackKey, layerIds: [CAPTIONS_BEHIND_ID], mode: 'behind', label: '', enabled: true,
      start: Math.min(...spans.map((s) => s[0])), end: Math.max(...spans.map((s) => s[1])), spans, ...edgeOf(path.trackKey)
    };
  }).filter(Boolean);
}
