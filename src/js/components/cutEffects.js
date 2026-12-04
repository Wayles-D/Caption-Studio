/**
 * EFFECTS AT THE VIDEO'S OWN CUTS in the editor (shared/cutEffects.js): the
 * cuts that have one right now (worked out once per change of the edit list
 * or the choice), the short scenes the preview draws for them, and the
 * actions the panel calls. The exporter works them out from the same
 * project fields, with the same functions.
 */
import { appState, updateState } from '../state.js';
import { getPictureSegments, isUncut, isPictureLinked } from '../timelineClock.js';
import { cutsWithEffects, cutEffectScenes, normalizeCutEffects, normalizeCutEffect, cutEffectFor } from '../../../shared/cutEffects.js';
import { normalizeTextElementList } from '../../../shared/textElement.js';

let memo = { segments: undefined, fx: undefined, cuts: [], scenes: [] };

function current() {
  // The PICTURE's cuts (V2.9.24): the effects are on what is seen.
  const segments = isUncut() && isPictureLinked() ? null : getPictureSegments();
  if (memo.segments !== segments || memo.fx !== appState.cutEffects) {
    const cuts = segments ? cutsWithEffects(segments, appState.cutEffects) : [];
    memo = { segments, fx: appState.cutEffects, cuts, scenes: normalizeTextElementList(cutEffectScenes(cuts)) };
  }
  return memo;
}

/** Every cut on the timeline with an effect: [{ segmentId, at, type, duration }]. */
export function getCutsWithEffects() {
  return current().cuts;
}

/** The short scenes the flash, blur and glitch are drawn as — laid over the video, under every other layer. */
export function getCutEffectScenes() {
  return current().scenes;
}

/** How many cuts the video has now (joins between kept pieces). */
export function getCutCount() {
  if (isUncut() && isPictureLinked()) return 0;
  const segments = getPictureSegments();
  let n = 0;
  for (let i = 1; i < segments.length; i++) if (!segments[i].blank && !segments[i - 1].blank) n++;
  return n;
}

/** The effect every cut gets (none when there is no such choice). */
export function getEveryCutEffect() {
  return normalizeCutEffects(appState.cutEffects)?.all || normalizeCutEffect(null);
}

/** The effect at the cut before this piece: its own choice, or every cut's. */
export function getCutEffectBefore(segmentId) {
  return cutEffectFor(appState.cutEffects, segmentId);
}

/** Whether this piece's cut has a choice of its own (rather than following every cut). */
export function hasOwnCutEffect(segmentId) {
  return !!normalizeCutEffects(appState.cutEffects)?.bySegment?.[segmentId];
}

/**
 * Sets the effect for every cut (`segmentId` null) or for the cut before one
 * piece. `fields` ({ type, duration }) merge into what is there. Choosing for
 * every cut leaves a cut's own choice alone.
 */
export function setCutEffect(segmentId, fields, { recordHistory = true } = {}) {
  const fx = normalizeCutEffects(appState.cutEffects) || { all: null, bySegment: {} };
  const next = { all: fx.all, bySegment: { ...fx.bySegment } };
  if (segmentId) next.bySegment[segmentId] = normalizeCutEffect({ ...cutEffectFor(fx, segmentId), ...fields });
  else next.all = normalizeCutEffect({ ...(fx.all || {}), ...fields });
  updateState({ cutEffects: normalizeCutEffects(next) }, { recordHistory });
}

/** This piece's cut follows every cut's choice again. */
export function clearOwnCutEffect(segmentId) {
  const fx = normalizeCutEffects(appState.cutEffects);
  if (!fx?.bySegment?.[segmentId]) return;
  const bySegment = { ...fx.bySegment };
  delete bySegment[segmentId];
  updateState({ cutEffects: normalizeCutEffects({ all: fx.all, bySegment }) });
}
