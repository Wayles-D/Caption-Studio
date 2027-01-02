/**
 * BLEND MODE PER WORD (V2.9.20, part B1.3) — any word can composite against
 * the video with its own blend mode, any number of different modes in one
 * caption. It generalises the keyword-only blend (Blend Applies To:
 * Keywords), which was the two-layer case of the same rule.
 *
 * A word's mode: its own (Word panel; style.blendMode — 'normal' included,
 * so a word can also step OUT of its caption's blend), else its caption's —
 * on every word, or with Blend Applies To: Keywords on keywords only, the
 * other words then plain.
 *
 * The captions are drawn as LAYERS, one per mode any word uses
 * (captionBlendLayers), each composited with its own mode: the preview gives
 * each its own canvas, the export its own track. Every layer is laid out
 * from the same full caption, so the words line up exactly; a pass draws only
 * its own words (wordInLayer). The caption's box behind the words belongs to
 * the first layer alone (isBaseLayer).
 *
 * A pass is described by params fields set by the caller (captionLayerParams):
 *   captionWordLayer  the mode this pass draws (unset: every word, one layer)
 *   captionBaseLayer  the first layer's mode
 *   captionBlendMode  the caption's own resolved mode
 *   captionKeywordOnly whether it applies to keywords only
 */
import { TEXT_BLEND_MODES, resolveTextBlendMode, isKeywordOnlyBlend } from './captionConfig.js';
import { resolveWordOverride } from './captionTransform.js';

/** A word's own blend mode, or null when it follows its caption. */
export function ownWordBlend(params, word) {
  const v = word ? resolveWordOverride(params, word.wordIndex)?.style?.blendMode : null;
  return TEXT_BLEND_MODES.includes(v) ? v : null;
}

/** The mode word `word` composites with. `profile`: the caption's preset (cssConfig.profile). */
export function wordBlendMode(params, word, profile = {}) {
  const own = ownWordBlend(params, word);
  if (own) return own;
  const mode = params.captionBlendMode || resolveTextBlendMode(params, profile);
  const keywordOnly = params.captionKeywordOnly ?? isKeywordOnlyBlend(params, profile);
  return keywordOnly && !word?.isKeyword ? 'normal' : mode;
}

/** Every mode the captions' words use, plain first — one layer each. */
export function captionBlendLayers(params, words, profile = {}) {
  const used = new Set((words || []).map((w) => wordBlendMode(params, w, profile)));
  if (!used.size) used.add(params.captionBlendMode || resolveTextBlendMode(params, profile));
  return TEXT_BLEND_MODES.filter((m) => used.has(m));
}

/** Whether these captions need more than one layer (two or more modes in use). */
export const isLayeredBlend = (layers) => layers.length > 1;

/**
 * `params` for drawing layer `mode` of `layers` (the result of
 * captionBlendLayers): the caller's params plus what this pass is.
 */
export function captionLayerParams(params, layers, mode, profile = {}) {
  return {
    ...params,
    captionWordLayer: mode,
    captionBaseLayer: layers[0],
    captionBlendMode: resolveTextBlendMode(params, profile),
    captionKeywordOnly: isKeywordOnlyBlend(params, profile)
  };
}

/** Whether a word is drawn on this pass (no layer set: every word). */
export function wordInLayer(params, word) {
  const layer = params.captionWordLayer;
  return !layer || wordBlendMode(params, word) === layer;
}

/** Whether this pass carries the caption's shared box (the first layer only). */
export function isBaseLayer(params) {
  // Words behind someone are painted without it: it belongs to the caption in front.
  if (params.captionDepth === 'behind') return false;
  return !params.captionWordLayer || params.captionWordLayer === params.captionBaseLayer;
}
