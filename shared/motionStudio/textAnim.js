/**
 * TEXT THAT COMES IN AND GOES OUT A LETTER OR A WORD AT A TIME (Motion
 * Studio, V2.9.62) — one setting on a text part instead of a keyframe on
 * every letter (After Effects' text animators, CapCut's text animations).
 *
 *   node.textAnim = {
 *     in:  { style, by, order, start, each, gap, seed },
 *     out: { style, by, order, start, each, gap, seed }
 *   }
 *
 *   style  how each piece moves: fade, rise, drop, slide, pop, spin, blur, type
 *   by     the pieces: 'letter' or 'word' (spaces never count)
 *   order  which piece goes first: start, end, middle (out to the edges),
 *          edges (in to the middle), random (the same random every time)
 *   start  scene seconds the first piece starts
 *   each   seconds one piece takes
 *   gap    seconds between one piece starting and the next
 *   seed   which random order (order 'random' only)
 *   color  the colour a piece arrives in, before it settles to its own (`in` only, ./typeset.js)
 *   grow   the line is only as long as what has arrived, so it stays centred (`in` only)
 *   at     [seconds] when each piece starts, one per piece, in place of start + gap:
 *          the words of a voice (./voice.js, V2.9.91)
 *
 * Pure: unitStates() says, for each piece at scene time t, how far it has
 * moved, turned, grown, blurred and faded (in ems, so it scales with the
 * text). ./render.js lays the pieces out and draws them; ./scene.js samples
 * the export densely while they move (textAnimSpans).
 */

export const TEXT_ANIM_STYLES = ['fade', 'rise', 'drop', 'slide', 'pop', 'spin', 'blur', 'type'];
export const TEXT_ANIM_BY = ['letter', 'word'];
export const TEXT_ANIM_ORDERS = ['start', 'end', 'middle', 'edges', 'random'];

/** What a new entry starts as: letters rising one after another, quick. */
export const TEXT_ANIM_DEFAULTS = { style: 'rise', by: 'letter', order: 'start', start: 0, each: 0.4, gap: 0.05, seed: 1 };
/** The gap that suits each kind of piece (words are fewer, so they wait longer). */
export const TEXT_ANIM_GAPS = { letter: 0.05, word: 0.15 };

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const num = (v, fallback, lo, hi) => (Number.isFinite(Number(v)) && v !== null && v !== '' ? clamp(Number(v), lo, hi) : fallback);

function cleanEntry(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const by = TEXT_ANIM_BY.includes(raw.by) ? raw.by : TEXT_ANIM_DEFAULTS.by;
  return {
    style: TEXT_ANIM_STYLES.includes(raw.style) ? raw.style : TEXT_ANIM_DEFAULTS.style,
    by,
    order: TEXT_ANIM_ORDERS.includes(raw.order) ? raw.order : TEXT_ANIM_DEFAULTS.order,
    start: num(raw.start, 0, 0, 36000),
    each: num(raw.each, TEXT_ANIM_DEFAULTS.each, 0.02, 10),
    gap: num(raw.gap, TEXT_ANIM_GAPS[by], 0, 5),
    seed: Math.round(num(raw.seed, 1, 0, 1e6)),
    ...(typeof raw.color === 'string' && /^#[0-9a-f]{6}$/i.test(raw.color) ? { color: raw.color } : {}),
    ...(raw.grow === true ? { grow: true } : {}),
    ...(Array.isArray(raw.at) && raw.at.length && raw.at.length <= 200 && raw.at.every((t) => Number.isFinite(t) && t >= 0) ? { at: raw.at } : {})
  };
}

/** A safe textAnim, or null when it has neither an in nor an out. */
export function normalizeTextAnim(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const entryIn = cleanEntry(raw.in);
  const entryOut = cleanEntry(raw.out);
  if (!entryIn && !entryOut) return null;
  // Each keeps its own kind of piece (in by letter, out by word is a normal move); the panel
  // usually sets one kind for both.
  return { ...(entryIn ? { in: entryIn } : {}), ...(entryOut ? { out: entryOut } : {}) };
}

/**
 * The pieces of `content`: [{ text, index }] where index is where the piece
 * starts in the string (to measure what comes before it). Spaces are never a
 * piece; letters are whole characters (an accent or a surrogate pair stays one).
 */
export function textUnits(content, by = 'letter') {
  const s = String(content ?? '');
  const out = [];
  if (by === 'word') {
    const re = /\S+/g; let m;
    while ((m = re.exec(s))) out.push({ text: m[0], index: m.index });
    return out;
  }
  let i = 0;
  for (const ch of s) {
    if (!/\s/.test(ch)) out.push({ text: ch, index: i });
    i += ch.length;
  }
  return out;
}

/** A small seeded random (mulberry32): the same order every time for a seed. */
function seeded(seed) {
  let a = (seed >>> 0) + 0x6D2B79F5;
  return () => {
    a = (a + 0x6D2B79F5) >>> 0;
    let x = Math.imul(a ^ (a >>> 15), 1 | a);
    x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x;
    return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
  };
}

/** How many gaps piece i waits, for n pieces in this order. */
export function unitDelays(order, n, seed = 1) {
  const mid = (n - 1) / 2;
  if (order === 'end') return Array.from({ length: n }, (_, i) => n - 1 - i);
  if (order === 'middle') return Array.from({ length: n }, (_, i) => Math.abs(i - mid));
  if (order === 'edges') return Array.from({ length: n }, (_, i) => mid - Math.abs(i - mid));
  if (order === 'random') {
    const rnd = seeded(seed);
    const ranks = Array.from({ length: n }, (_, i) => ({ i, r: rnd() })).sort((a, b) => a.r - b.r);
    const out = new Array(n);
    ranks.forEach((x, rank) => { out[x.i] = rank; });
    return out;
  }
  return Array.from({ length: n }, (_, i) => i);
}

/** Seconds from an entry's start to its last piece finishing. */
export function entryLength(entry, n) {
  if (!entry || n <= 0) return 0;
  const each = entry.style === 'type' ? 0 : entry.each;
  if (entry.at) return Math.max(...entry.at) - entry.start + each;
  const delays = unitDelays(entry.order, n, entry.seed);
  return Math.max(0, ...delays) * entry.gap + each;
}

const easeOut = (p) => 1 - (1 - p) ** 3;
const easeIn = (p) => p ** 3;
const BACK = 1.70158;
const backOut = (p) => 1 + (BACK + 1) * (p - 1) ** 3 + BACK * (p - 1) ** 2;
const backIn = (p) => (BACK + 1) * p ** 3 - BACK * p ** 2;

/** How settled one piece is: 0 = not there yet (or gone), 1 = in its place. */
const beginOf = (entry, delay, i) => entry.at?.[i] ?? entry.start + delay * entry.gap;
function settled(entry, delay, t, coming, i) {
  const begin = beginOf(entry, delay, i);
  if (entry.style === 'type') return coming ? (t >= begin ? 1 : 0) : (t >= begin ? 0 : 1);
  const raw = clamp((t - begin) / entry.each, 0, 1);
  if (coming) return entry.style === 'pop' ? backOut(raw) : easeOut(raw);
  return 1 - (entry.style === 'pop' ? backIn(raw) : easeIn(raw));
}

/** One piece's look for a style at `q` settled; `dir` 1 coming in, -1 going out. */
function look(style, q, dir) {
  const away = 1 - q;
  const s = { alpha: clamp(q, 0, 1), dx: 0, dy: 0, rotation: 0, scale: 1, blur: 0 };
  if (style === 'rise') s.dy = away * 0.5 * dir;
  else if (style === 'drop') s.dy = -away * 0.5 * dir;
  else if (style === 'slide') s.dx = -away * 0.8 * dir;
  else if (style === 'pop') { s.scale = Math.max(0, q); s.alpha = clamp(q * 3, 0, 1); }
  else if (style === 'spin') { s.rotation = -away * 90 * dir; s.scale = 0.4 + 0.6 * clamp(q, 0, 1); }
  else if (style === 'blur') { s.blur = away * 0.25; s.scale = 1 + away * 0.3; }
  else if (style === 'type') s.alpha = q > 0 ? 1 : 0;
  return s;
}

/**
 * Each piece's look at scene time t: [{ alpha, dx, dy, rotation, scale, blur }]
 * (dx, dy, blur in ems of the text size; rotation in degrees). Null when every
 * piece is simply in its place, so the text is drawn whole, as before.
 * A piece that has started going out follows the out; before that, the in.
 */
export function unitStates(anim, n, t) {
  if (!anim || n <= 0) return null;
  const delaysIn = anim.in ? unitDelays(anim.in.order, n, anim.in.seed) : null;
  const delaysOut = anim.out ? unitDelays(anim.out.order, n, anim.out.seed) : null;
  // When the in and out cut the text into different pieces, `n` counts the pieces of the one
  // playing now (the out from its start): from then on the in counts as finished.
  const outNow = anim.out && t >= anim.out.start;
  const mixed = anim.in && anim.out && anim.in.by !== anim.out.by;
  let moving = false;
  const states = Array.from({ length: n }, (_, i) => {
    let s = null;
    if (mixed && outNow && t < beginOf(anim.out, delaysOut[i], i)) s = { alpha: 1, dx: 0, dy: 0, rotation: 0, scale: 1, blur: 0 };
    else if (anim.out && t >= beginOf(anim.out, delaysOut[i], i)) s = look(anim.out.style, settled(anim.out, delaysOut[i], t, false, i), -1);
    else if (anim.in) { const q = settled(anim.in, delaysIn[i], t, true, i); s = { ...look(anim.in.style, q, 1), q }; }
    if (!s) return { alpha: 1, dx: 0, dy: 0, rotation: 0, scale: 1, blur: 0 };
    if (s.alpha !== 1 || (s.q !== undefined && s.q !== 1) || s.dx || s.dy || s.rotation || s.scale !== 1 || s.blur) moving = true;
    return s;
  });
  return moving ? states : null;
}

/** The scene-time spans where the pieces move, for `n` pieces (what the export samples densely). */
export function textAnimSpans(anim, n) {
  if (!anim || n <= 0) return [];
  return ['in', 'out'].filter((k) => anim[k]).map((k) => ({ start: anim[k].start, end: anim[k].start + entryLength(anim[k], n) + 1 / 60 }));
}
