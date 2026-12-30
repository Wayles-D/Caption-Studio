/**
 * EMPHASIS LAYOUT (V2.6.8) — the hierarchy layout editors build by hand: each
 * KEYWORD on a line of its own, bigger, with the caption's other words
 * stacked in tidy lines above and below it, so the eye lands on the word that
 * matters and nothing overlaps or runs off the frame.
 *
 * With "Grow when said" a keyword starts in line at the caption's size and,
 * as it is spoken, grows onto its own line while the other words slide to
 * their new places — the renderer (captionGraphics.js) lays the caption out
 * both ways and moves each word between the two, in the preview and the
 * export alike.
 *
 * This module holds the rules both read: the sizes, the grow timing, which
 * keywords have grown at a moment, and where the exporter must sample.
 */
import { applyEasing } from './motion/easing.js';

/** How much bigger a keyword is on its own line. */
export const EMPHASIS_SIZES = [
  { id: 'medium', label: 'Medium', scale: 1.5 },
  { id: 'large', label: 'Large', scale: 1.8 }
];

/** How long a keyword takes to grow onto its line once it is said. */
export const EMPHASIS_GROW_SECONDS = 0.3;

/** Whether these params lay captions out with emphasis (keywords must be on). */
export function isEmphasisLayout(params) {
  const keywordsOn = !!params?.enableKeywordHighlighting && params.enableKeywordHighlighting !== 'false';
  return params?.captionLayout === 'emphasis' && keywordsOn;
}

export function emphasisScale(params) {
  return (EMPHASIS_SIZES.find((s) => s.id === params?.emphasisSize) || EMPHASIS_SIZES[0]).scale;
}

const growsWhenSaid = (params) => params?.emphasisGrow !== false;

/**
 * Which of a caption's keywords are on their own line at `time`
 * (`grown`: their indexes in the caption), and the one still growing, if any
 * (`growing`: { index, progress } with eased progress 0 → 1).
 */
export function emphasisState(params, phrase, time) {
  const grown = new Set();
  let growing = null;
  (phrase?.words || []).forEach((w, index) => {
    if (!w.isKeyword) return;
    if (!growsWhenSaid(params)) { grown.add(index); return; }
    if (time < w.start) return;
    grown.add(index);
    const raw = (time - w.start) / EMPHASIS_GROW_SECONDS;
    if (raw < 1 && (!growing || w.start > phrase.words[growing.index].start)) growing = { index, progress: applyEasing(raw, 'ease-out') };
  });
  return { grown, growing };
}

/** Where keywords are growing in a caption — what the exporter samples densely. */
export function emphasisSpans(params, phrase) {
  if (!isEmphasisLayout(params) || !growsWhenSaid(params) || !phrase?.words?.length) return [];
  return phrase.words
    .filter((w) => w.isKeyword)
    .map((w) => ({ start: w.start, end: Math.min(phrase.end, w.start + EMPHASIS_GROW_SECONDS) }))
    .filter((s) => s.end > s.start);
}

/** A canvas font string at `k` times its size ("italic 700 32px 'Poppins'" → 48px at 1.5). */
export function scaleFontString(font, k) {
  return String(font).replace(/(\d+(?:\.\d+)?)px/, (_, px) => `${(parseFloat(px) * k).toFixed(2)}px`);
}

// ---------------------------------------------------------------------------
// HIERARCHY LAYOUT (V2.7.1) — the staggered look of creator reels: the words
// before a caption's keyword small on a line ending at the keyword's LEFT
// edge, the keyword huge in the middle (the "hero"), the words after it small
// on a line aligned to its RIGHT edge, stacked tight. "Grow when said" turns
// the caption from a plain line into this as the hero is spoken.
// ---------------------------------------------------------------------------

/** The hero's size against the caption's own, by Keyword size; the small words' size. */
export const HIERARCHY_SIZES = { medium: 2.0, large: 2.5 };
export const HIERARCHY_SMALL = 0.72;

export function isHierarchyLayout(params) {
  const keywordsOn = !!params?.enableKeywordHighlighting && params.enableKeywordHighlighting !== 'false';
  return params?.captionLayout === 'hierarchy' && keywordsOn;
}

export function hierarchyHeroScale(params) {
  return HIERARCHY_SIZES[params?.emphasisSize] || HIERARCHY_SIZES.medium;
}

/** The caption's hero: its first keyword (its index in the caption), or -1. */
export function hierarchyHero(phrase) {
  return (phrase?.words || []).findIndex((w) => w.isKeyword);
}

/**
 * How far the caption has turned into its hierarchy at `time`: 0 (a plain
 * line, before the hero is said) → 1 (the hierarchy), eased; always 1 with
 * Grow when said off.
 */
export function hierarchyProgress(params, phrase, time) {
  const hero = hierarchyHero(phrase);
  if (hero < 0) return 0;
  if (!growsWhenSaid(params)) return 1;
  const start = phrase.words[hero].start;
  if (time < start) return 0;
  const raw = (time - start) / EMPHASIS_GROW_SECONDS;
  return raw >= 1 ? 1 : applyEasing(raw, 'ease-out');
}

/** Where a hierarchy is forming — what the exporter samples densely. */
export function hierarchySpans(params, phrase) {
  if (!isHierarchyLayout(params) || !growsWhenSaid(params)) return [];
  const hero = hierarchyHero(phrase);
  if (hero < 0) return [];
  const start = phrase.words[hero].start;
  return [{ start, end: Math.min(phrase.end, start + EMPHASIS_GROW_SECONDS) }].filter((s) => s.end > s.start);
}

/**
 * Where a hierarchy's small lines sit against the hero (V2.7.2): the words
 * BEFORE it ('lead', above) and AFTER it ('trail', below), each 'left',
 * 'center' or 'right' — by default the staggered look, lead-in at the hero's
 * left edge and trailing words at its right.
 */
export const HIERARCHY_ALIGNS = ['left', 'center', 'right'];
export function hierarchyAlign(params, which) {
  const value = which === 'lead' ? params?.hierarchyLeadAlign : params?.hierarchyTrailAlign;
  return HIERARCHY_ALIGNS.includes(value) ? value : which === 'lead' ? 'left' : 'right';
}

// ---------------------------------------------------------------------------
// STACKED WORDS (V2.9.132) — the look of kinetic-type edits, as captions: a
// tight pile of rows, small words small, the words that matter huge, each row
// stepped a little to the side. With Build up on, every word arrives as it is
// said and stays. A caption with no keyword makes its longest real word big.
// ---------------------------------------------------------------------------

export const isStackedLayout = (params) => params?.captionLayout === 'stacked';
/** Sizes against the caption's own: small words, a long small word, and how big a big one may get. */
export const STACK_SMALL = 1.5;
export const STACK_MIDDLE = 2;
export const STACK_BIG = { medium: 4, large: 5 };
export const STACK_ALIGNS = ['stagger', 'left', 'center', 'right'];
export const stackAlign = (params) => (STACK_ALIGNS.includes(params?.stackAlign) ? params.stackAlign : 'stagger');

const LITTLE = new Set('a an and are as at be because been but by can could did do does for from had has have he her him his how i if in into is it its just like me my no not of on or our she should so than that the their them then there they this to too up us was we were what when where which who will with would you your about'.split(' '));
const letters = (w) => String(w?.word || w?.text || '').replace(/[^\p{L}\p{N}]/gu, '');

/** The indexes of a caption's big words: its keywords, or its longest real word when it has none. */
export function stackBig(phrase, keywordsOn = true) {
  const words = phrase?.words || [];
  const marked = keywordsOn ? words.flatMap((w, i) => (w.isKeyword ? [i] : [])) : [];
  if (marked.length) return new Set(marked);
  let best = -1;
  words.forEach((w, i) => {
    const text = letters(w);
    if (!text || LITTLE.has(text.toLowerCase())) return;
    if (best < 0 || text.length > letters(words[best]).length) best = i;
  });
  return new Set(best < 0 ? [] : [best]);
}

/**
 * A caption's words in rows: [{ big, items: [index] }]. A big word has a row of
 * its own, with one short word allowed before it ("my HABITS"); the rest go two
 * or three to a row.
 */
export function stackRows(phrase, big) {
  const words = phrase?.words || [];
  const rows = [];
  let small = [];
  const count = (list) => list.reduce((n, i) => n + letters(words[i]).length + 1, 0);
  const flush = () => { if (small.length) rows.push({ big: false, items: small }); small = []; };
  words.forEach((w, i) => {
    if (big.has(i)) {
      const lead = small.length === 1 && letters(words[small[0]]).length <= 3 ? small : [];
      if (!lead.length) flush();
      small = [];
      rows.push({ big: true, items: [...lead, i] });
      return;
    }
    if (small.length && (small.length >= 3 || count(small) + letters(w).length > 14)) flush();
    small.push(i);
  });
  flush();
  return rows;
}

/** How far along its spare room each row stands (0 left, 1 right): stepped, and not the same in every caption. */
const STEPS = [0, 0.42, 0.12, 0.7, 0.28, 1];
export function stackStep(params, row, seed = 0) {
  const align = stackAlign(params);
  if (align === 'left') return 0;
  if (align === 'right') return 1;
  if (align === 'center') return 0.5;
  return STEPS[(row + (Math.abs(Math.round(seed)) % 3)) % STEPS.length];
}
