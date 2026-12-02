/**
 * ONE WORD'S OWN MOTION (V2.9.18, part B1.2). Any word can take the motion a
 * caption can: a text motion (entrance, exit, loop — letter by letter too), a
 * keyword mark, and a focus flash on the video — whether or not it is a
 * keyword. Stored on the word's entry in captionTransforms (`w<index>`), beside
 * its look and animation:
 *
 *   unset   the word follows its caption
 *   'none'  this word does not (a caption's mark or motion switched off here)
 *   an id   this word's own choice
 *
 * One module that the painter, the exporter's sampling and the focus-flash
 * timing all ask, so the three cannot disagree.
 */
import { resolveWordOverride } from '../captionTransform.js';
import { hasKeywordMark, MARK_DRAW_SECONDS } from './keywordMarks.js';

export const WORD_MOTION_FIELDS = ['textMotion', 'textMotionExit', 'textMotionLoop', 'keywordMark', 'focusFlash'];

/** A word's own motion choices ({} when it follows its caption in everything). */
export function wordMotionOwn(params, word) {
  const own = word ? resolveWordOverride(params, word.wordIndex) : null;
  if (!own) return {};
  return Object.fromEntries(WORD_MOTION_FIELDS.filter((f) => own[f] != null).map((f) => [f, own[f]]));
}

/**
 * `params` as this word moves: its own text motion choices on top of its
 * caption's. The SAME object back when the word has none of its own.
 */
export function wordMotionParams(params, word) {
  const own = wordMotionOwn(params, word);
  return Object.keys(own).length ? { ...params, ...own } : params;
}

/** The mark this word wears, or null: its own, else its caption's when it is a keyword. */
export function wordMark(params, word) {
  const own = wordMotionOwn(params, word).keywordMark;
  if (own != null) return hasKeywordMark({ keywordMark: own }) ? own : null;
  return word?.isKeyword && hasKeywordMark(params) ? params.keywordMark : null;
}

/** The focus flash this word sets off, or null: its own, else its caption's (`captionMode`) when it is a keyword. */
export function wordFocusFlash(params, word, captionMode) {
  const own = wordMotionOwn(params, word).focusFlash;
  if (own != null) return own === 'none' ? null : own;
  return word?.isKeyword && captionMode && captionMode !== 'none' ? captionMode : null;
}

/** Where marks are drawing themselves on in a caption, each word's own included — what the exporter samples densely. */
export function wordMarkSpans(params, phrase) {
  if (!phrase?.words?.length) return [];
  return phrase.words
    .filter((w) => wordMark(params, w))
    .map((w) => ({ start: w.start, end: Math.min(phrase.end, w.start + MARK_DRAW_SECONDS) }))
    .filter((span) => span.end > span.start);
}
