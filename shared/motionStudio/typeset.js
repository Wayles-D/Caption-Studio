/**
 * WHERE EVERY LETTER OF A TEXT PART SITS (V2.9.116) — one layout that word
 * styles, curved text, lines that grow and boxes that fit their text all read.
 *
 *   node.wordStyles = [{ words, nth, color, gradient, font, weight, italic, size, marker }]
 *     words   the word or phrase inside the text that looks different
 *     nth     which one, when it is there more than once (left out: all of them)
 *     size    times the text's own size
 *     marker  { color, kind: 'highlight' | 'underline', start, each }: a marker pen under it. Without
 *             `start` it comes with its words; with one, it is drawn from then, over `each` seconds
 *   text.gradient   a gradient across the whole text (./gradient.js)
 *   text.bend       degrees the line is bent into an arc: + arches up, - hangs down
 *   node.onPath = { target, start, offset }   the line runs along a shape's outline, from `start`
 *             (0..1, where its aligned edge sits), `offset` px above it (minus: below)
 *   node.wordMoves    what one word does: stretch, slice, turn into another (./wordMoves.js)
 *   node.textAnim.in.color   the colour each piece arrives in, before it settles to its own
 *   node.textAnim.in.grow    the line is only as long as what has arrived, so it stays centred
 *
 * Pure. `measure(font, string)` gives a width in px; the canvas that draws supplies it, so the
 * preview and the export each measure with the very font they draw. Text with none of these is
 * drawn as it always was (./render.js drawText).
 */
import { setCanvasFont } from '../canvasFont.js';
import { motionCanvasFont } from './textFont.js';
import { textUnits, unitStates } from './textAnim.js';
import { moveLine, ALL_WORDS } from './wordMoves.js';

export const MAX_WORD_STYLES = 40;
export const MARKER_KINDS = ['highlight', 'underline'];
export const MARKER_DEFAULTS = { color: '#7BE35C', kind: 'highlight', each: 0.4 };
export const ON_PATH_DEFAULTS = { start: 0, offset: 0 };

const HEX6 = /^#[0-9a-f]{6}$/i;
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const isNum = (v) => typeof v === 'number' && Number.isFinite(v);

export const isTextGradient = (g) => !!g && typeof g === 'object' && Array.isArray(g.colors) && g.colors.length >= 2 && g.colors.every((c) => HEX6.test(c));

function cleanMarker(raw) {
  if (!raw || typeof raw !== 'object') return null;
  return {
    color: HEX6.test(raw.color) ? raw.color : MARKER_DEFAULTS.color,
    kind: MARKER_KINDS.includes(raw.kind) ? raw.kind : MARKER_DEFAULTS.kind,
    each: isNum(raw.each) ? clamp(raw.each, 0.02, 10) : MARKER_DEFAULTS.each,
    ...(isNum(raw.start) && raw.start >= 0 ? { start: raw.start } : {})
  };
}

/** The word styles, cleaned; null when there are none. */
export function normalizeWordStyles(raw) {
  if (!Array.isArray(raw)) return null;
  const out = raw.filter((s) => s && typeof s === 'object' && typeof s.words === 'string' && s.words.trim()).slice(0, MAX_WORD_STYLES).map((s) => ({
    words: s.words.trim().slice(0, 200),
    ...(isNum(s.nth) && s.nth >= 1 ? { nth: Math.round(s.nth) } : {}),
    ...(HEX6.test(s.color) ? { color: s.color } : {}),
    ...(isTextGradient(s.gradient) ? { gradient: s.gradient } : {}),
    ...(typeof s.font === 'string' && s.font ? { font: s.font } : {}),
    ...(isNum(s.weight) ? { weight: clamp(Math.round(s.weight), 100, 900) } : {}),
    ...(typeof s.italic === 'boolean' ? { italic: s.italic } : {}),
    ...(isNum(s.size) ? { size: clamp(s.size, 0.2, 5) } : {}),
    ...(cleanMarker(s.marker) ? { marker: cleanMarker(s.marker) } : {})
  }));
  return out.length ? out : null;
}

const PART_OF_WORD = /[\p{L}\p{N}]/u;
/** Where a style's words are in the text: [[from, to], …]; whole words, capitals mattering only if some match exactly. */
export function findWords(content, style) {
  const look = (hay, needle) => {
    const out = [];
    for (let at = hay.indexOf(needle); at >= 0; at = hay.indexOf(needle, at + needle.length)) {
      const before = at > 0 ? hay[at - 1] : ''; const after = hay[at + needle.length] || '';
      const cutsStart = PART_OF_WORD.test(before) && PART_OF_WORD.test(needle[0]);
      const cutsEnd = PART_OF_WORD.test(after) && PART_OF_WORD.test(needle[needle.length - 1]);
      if (!cutsStart && !cutsEnd) out.push([at, at + needle.length]);
    }
    return out;
  };
  let hits = look(content, style.words);
  if (!hits.length) hits = look(content.toLowerCase(), style.words.toLowerCase());
  return style.nth ? hits.slice(style.nth - 1, style.nth) : hits;
}

/** Whether a text needs this layout to be drawn (anything else keeps the plain drawing). */
export function isRichText(node, text) {
  return !!(node.wordStyles || node.wordMoves || (node.react && node.react.by !== 'whole') || node.onPath || node.textAnim?.in?.color || node.textAnim?.in?.grow
    || isTextGradient(text?.gradient) || Math.abs(Number(text?.bend) || 0) > 0.01);
}

/** A width with no canvas at hand (tests, a server that is not drawing): close, not exact. */
export const roughMeasure = (font, str) => [...String(str)].length * 0.56 * (parseFloat(/([\d.]+)px/.exec(font)?.[1]) || 64);

let own = null;
/** What measures when nothing is being drawn (the editor's handles): the page's own canvas. */
export function defaultMeasure() {
  if (own) return own;
  const canvas = typeof document !== 'undefined' && document.createElement ? document.createElement('canvas') : typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(1, 1) : null;
  const ctx = canvas?.getContext?.('2d');
  own = ctx ? measureWith(ctx) : roughMeasure;
  return own;
}
/** Measures with a drawing's own canvas. It changes that canvas's font: set yours before drawing. */
export function measureWith(ctx) {
  return (font, str) => { setCanvasFont(ctx, font); return ctx.measureText(str).width; };
}

/** The text's font with one word style's changes. */
const faceOf = (text, s) => ({ ...text, ...(s.font ? { font: s.font } : {}), ...(s.weight ? { weight: s.weight } : {}), ...(s.italic !== undefined ? { italic: s.italic } : {}) });
/** The faces a part's word styles need (what the editor loads besides the text's own). */
export const styledFaces = (node) => (node.wordStyles || []).filter((s) => s.font || s.weight || s.italic !== undefined).map((s) => faceOf(node.text || {}, s));

/**
 * The text laid out at scene time `time`:
 *   letters  [{ ch, index, x, y, w, style, share, unit, rx, ry, turn }] left to right, line by line;
 *            (x, y) its left end on a straight line; with a curve, (rx, ry) its middle on it and `turn` its angle
 *   lines    [{ left, width, y }] as long as what has arrived
 *   marks    [{ x0, x1, y, marker, size, share, alpha, line }]
 *   box      what the words take up { x, y, w, h }: text height, not just this word's letters
 *   bounds   everything drawn { x, y, w, h }
 */
export function typeset(node, text, time, measure, guide = null) {
  const content = String(text?.content ?? '');
  const size = Math.max(1, Number(text?.size) || 64);
  const anim = node.textAnim || null;
  const track = (Number(text?.tracking) || 0) * size;
  const lineHeight = (Number(text?.lineHeight) > 0 ? Number(text.lineHeight) : 1.2) * size;
  const align = text?.align === 'left' || text?.align === 'right' ? text.align : 'center';

  // Which look each character wears: later styles go over earlier ones.
  const base = { id: '', font: motionCanvasFont(text, size), size, color: text?.color || '#FFFFFF', gradient: isTextGradient(text?.gradient) ? text.gradient : null };
  const wearing = new Array(content.length).fill(null);
  const phrases = [];
  (node.wordStyles || []).forEach((s, i) => findWords(content, s).forEach(([from, to]) => {
    phrases.push({ from, to, marker: s.marker, gradient: s.gradient });
    for (let c = from; c < to; c++) wearing[c] = [...(wearing[c] || []), i];
  }));
  const made = new Map([['', base]]);
  const lookAt = (index) => {
    const id = (wearing[index] || []).join();
    if (!made.has(id)) {
      const s = Object.assign({}, ...wearing[index].map((i) => ({ ...node.wordStyles[i], ...(node.wordStyles[i].color && !node.wordStyles[i].gradient ? { gradient: null } : {}) })));
      const px = size * (s.size || 1);
      const face = faceOf(text, s);
      made.set(id, { id, font: motionCanvasFont(face, px), size: px, color: s.color || base.color, gradient: s.gradient === undefined ? base.gradient : s.gradient, ownGradient: !!s.gradient });
    }
    return made.get(id);
  };

  // The pieces an entry moves, and which piece each character belongs to.
  const goingOut = !!(anim?.out && time >= anim.out.start);
  const entry = anim ? (goingOut ? anim.out : anim.in || anim.out) : null;
  const units = entry ? textUnits(content, entry.by) : [];
  const states = entry ? unitStates(anim, units.length, time) : null;
  const unitOf = new Array(content.length).fill(-1);
  units.forEach((u, i) => { for (let c = u.index; c < u.index + u.text.length; c++) unitOf[c] = i; });
  const grows = !!anim?.in?.grow && !goingOut;
  const arrived = (index) => (states && unitOf[index] >= 0 ? clamp(states[unitOf[index]].q ?? 1, 0, 1) : 1);

  const rows = content.split('\n');
  const letters = []; const lines = []; const cuts = [];
  const hits = (move) => (move.words === ALL_WORDS ? [[0, content.length]] : findWords(content, move));
  let start = 0;
  rows.forEach((row, n) => {
    const y = (n - (rows.length - 1) / 2) * lineHeight;
    let line = [];
    // Runs of one look, each measured whole so its letters keep the spacing the font gives them.
    let x = 0; let i = 0; let run = null;
    for (const ch of row) {
      const index = start + i;
      const style = lookAt(index);
      if (!run || run.style !== style) { x = run ? run.x + measure(run.style.font, run.text) + run.n * track : 0; run = { style, x, text: '', n: 0 }; }
      const w = measure(style.font, ch);
      line.push({ ch, index, line: n, style, w, y, unit: unitOf[index], share: arrived(index), x: run.x + measure(style.font, run.text + ch) - w + run.n * track });
      run.text += ch; run.n += 1; i += ch.length;
    }
    const full = run ? run.x + measure(run.style.font, run.text) + (run.n - 1) * track : 0;
    let width = full;
    // A space comes with the word after it, so the end of the line never hangs over nothing.
    for (let k = line.length - 2; k >= 0; k--) if (/\s/.test(line[k].ch)) line[k].share = line[k + 1].share;
    if (grows) {
      const xs = line.map((l) => l.x); let at = 0;
      line.forEach((l, k) => { l.x = at; at += ((k + 1 < xs.length ? xs[k + 1] : full) - xs[k]) * l.share; });
      width = at;
    }
    if (node.wordMoves && line.length) {
      const moved = moveLine(line, node.wordMoves, hits, { time, measure, track, width });
      line = moved.line; width = moved.width; moved.cuts.forEach((c) => { c.y = y; cuts.push(c); });
    }
    const left = align === 'left' ? 0 : align === 'right' ? -width : -width / 2;
    line.forEach((l) => { l.x += left; });
    lines.push({ left, width, y, share: line.length ? Math.max(...line.map((l) => l.share)) : 1, from: letters.length, to: letters.length + line.length });
    letters.push(...line);
    start += row.length + 1;
  });

  const right = Math.max(...lines.map((l) => l.left + l.width)); const left = Math.min(...lines.map((l) => l.left));
  const tallest = Math.max(size, ...letters.map((l) => l.style.size));
  const top = lines[0].y - tallest * 0.85;
  const last = grows ? lines.reduce((sum, l, n) => sum + (n ? lineHeight * l.share : 0), lines[0].y) : lines[lines.length - 1].y;
  let box = { x: left, y: top, w: right - left, h: last + tallest * 0.15 - top };

  // The marker pens, and the box each gradient fills.
  const marks = [];
  phrases.forEach((p) => {
    lines.forEach((ln, n) => {
      const inside = letters.slice(ln.from, ln.to).filter((l) => l.index >= p.from && l.index < p.to);
      if (!inside.length) return;
      const end = inside[inside.length - 1];
      const x0 = inside[0].x; const x1 = end.x + end.w * (grows ? end.share : 1);
      const px = Math.max(...inside.map((l) => l.style.size));
      if (p.gradient) inside.forEach((l) => { l.gradientBox = { x: x0, y: ln.y - px * 0.75, w: Math.max(1, x1 - x0), h: px }; });
      if (!p.marker) return;
      const total = inside.reduce((s, l) => s + l.w, 0) || 1;
      const timed = p.marker.start !== undefined;
      const share = timed ? 1 - (1 - clamp((time - p.marker.start) / p.marker.each, 0, 1)) ** 3 : grows ? (inside.some((l) => l.share > 0) ? 1 : 0) : inside.reduce((s, l) => s + l.w * l.share, 0) / total;
      const alpha = goingOut && states ? inside.reduce((s, l) => s + (l.unit >= 0 ? clamp(states[l.unit].alpha, 0, 1) : 1), 0) / inside.length : 1;
      if (share > 0.001 && alpha > 0.001) marks.push({ x0, x1, y: ln.y, line: n, marker: p.marker, size: px, share, alpha });
    });
  });
  const whole = { x: left, y: lines[0].y - size * 0.75, w: Math.max(1, right - left), h: lines[lines.length - 1].y - lines[0].y + size };
  letters.forEach((l) => { if (!l.gradientBox) l.gradientBox = whole; });

  // Bent, or along a path: each letter's middle on the curve, turned with it.
  const curve = guide || arcFor(Number(text?.bend) || 0, left, right);
  if (curve) {
    letters.forEach((l) => {
      const p = curve(l.x + l.w / 2, l.y);
      if (!p) { l.hidden = true; return; }
      l.rx = p.x; l.ry = p.y; l.turn = p.turn;
    });
    const seen = letters.filter((l) => !l.hidden && l.share > 0 && l.ch.trim());
    if (seen.length) {
      const pts = seen.flatMap((l) => {
        const c = Math.cos(l.turn); const s = Math.sin(l.turn); const h = l.style.size;
        return [[-l.w / 2, -h * 0.85], [l.w / 2, -h * 0.85], [-l.w / 2, h * 0.15], [l.w / 2, h * 0.15]].map(([a, b]) => [l.rx + a * c - b * s, l.ry + a * s + b * c]);
      });
      const xs = pts.map((p) => p[0]); const ys = pts.map((p) => p[1]);
      box = { x: Math.min(...xs), y: Math.min(...ys), w: Math.max(...xs) - Math.min(...xs), h: Math.max(...ys) - Math.min(...ys) };
    }
  }
  // Where each blade goes: right across its word, wherever that has ended up.
  cuts.forEach((c) => { c.x0 = Math.min(...c.letters.map((l) => l.x)); c.x1 = Math.max(...c.letters.map((l) => l.x + l.w)); });
  const pad = tallest * (anim || node.wordMoves ? 2 : 0.45);
  return { size, track, letters, lines, marks, units, states, curve, box, cuts, tint: !goingOut && HEX6.test(anim?.in?.color) ? anim.in.color : null, bounds: { x: box.x - pad, y: box.y - pad, w: box.w + pad * 2, h: box.h + pad * 2 } };
}

/** The arc a line from `left` to `right` is bent into, by `bend` degrees in all. */
function arcFor(bend, left, right) {
  const w = right - left;
  if (Math.abs(bend) < 0.01 || !(w > 0)) return null;
  const r = w / ((clamp(bend, -360, 360) * Math.PI) / 180);
  const mid = (left + right) / 2;
  return (x, y) => { const a = (x - mid) / r; return { x: mid + (r - y) * Math.sin(a), y: r - (r - y) * Math.cos(a), turn: a }; };
}
