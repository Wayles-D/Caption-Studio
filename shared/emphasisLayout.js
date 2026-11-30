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
