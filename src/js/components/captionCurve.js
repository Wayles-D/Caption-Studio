/**
 * CURVED CAPTIONS (V2.9.19) — the write side of shared/textCurve.js for
 * captions: every caption (params.textCurve / textCurveAmount) or one caption
 * (its captionTransforms entry, whose amount keyframes like its stretch, on
 * the speech's clock). A text's own curve is written by textElements.js.
 */
import { appState, updateState } from '../state.js';
import { captionOverrideKey } from '../../../shared/captionTransform.js';
import { normalizeTextCurve, defaultCurveAmount } from '../../../shared/textCurve.js';
import { getPropertyTrack } from '../../../shared/keyframes.js';
import { writeCaptionFields, captionValueNow } from './canvasTransform.js';

const entryOf = (eventId) => (eventId && appState.captionTransforms?.[captionOverrideKey(eventId)]) || {};

/** Whether caption `eventId` has a curve of its own (rather than every caption's). */
export function hasOwnCaptionCurve(eventId) {
  const entry = entryOf(eventId);
  return !!entry.textCurve || entry.textCurveAmount != null || getPropertyTrack(entry.keyframes, 'curve').length > 0;
}

/** Whether caption `eventId`'s curve amount is keyframed. */
export const isCaptionCurveKeyframed = (eventId) => getPropertyTrack(entryOf(eventId).keyframes, 'curve').length > 0;

/** The curve as shown now: { curve (normalized), amount } — one caption's own, else every caption's. */
export function captionCurveValue(eventId) {
  if (eventId && hasOwnCaptionCurve(eventId)) {
    const entry = entryOf(eventId);
    const curve = normalizeTextCurve(entry.textCurve || appState.textCurve);
    const keyed = isCaptionCurveKeyframed(eventId) ? captionValueNow(eventId, 'curve') : undefined;
    const amount = keyed ?? entry.textCurveAmount ?? appState.textCurveAmount ?? defaultCurveAmount(curve.shape);
    return { curve, amount };
  }
  const curve = normalizeTextCurve(appState.textCurve);
  return { curve, amount: appState.textCurveAmount ?? defaultCurveAmount(curve.shape) };
}

/**
 * Changes the curve of every caption (`eventId` null) or one: `fields` may
 * hold `textCurve` (shape, waves, motion, speed — merged) and
 * `textCurveAmount`. A caption given its own curve starts from every caption's.
 */
export function setCaptionCurve(eventId, fields, opts = {}) {
  const history = { recordHistory: opts.recordHistory ?? true };
  const now = captionCurveValue(eventId);
  const next = {};
  if (fields.textCurve) next.textCurve = normalizeTextCurve({ ...now.curve, ...fields.textCurve });
  if (fields.textCurveAmount != null) next.textCurveAmount = fields.textCurveAmount;
  if (!eventId) {
    updateState(next, history);
    return;
  }
  // First of its own: it starts as every caption's curve.
  if (!hasOwnCaptionCurve(eventId) && !next.textCurve) next.textCurve = now.curve;
  writeCaptionFields(eventId, next, history);
}

/** Caption `eventId` back to every caption's curve (its own and its curve keyframes removed). */
export function clearOwnCaptionCurve(eventId) {
  const key = captionOverrideKey(eventId);
  const entry = { ...entryOf(eventId) };
  delete entry.textCurve;
  delete entry.textCurveAmount;
  if (Array.isArray(entry.keyframes)) {
    entry.keyframes = entry.keyframes
      .map((k) => { const values = { ...(k.values || {}) }; delete values.curve; return { ...k, values }; })
      .filter((k) => Object.keys(k.values).length);
  }
  const map = { ...(appState.captionTransforms || {}) };
  if (Object.keys(entry).length) map[key] = entry;
  else delete map[key];
  updateState({ captionTransforms: map });
}

/** The card's slider contract (one Undo per drag): snapshot and restore. */
export const CAPTION_CURVE_API = {
  get: () => JSON.parse(JSON.stringify({ textCurve: appState.textCurve ?? null, textCurveAmount: appState.textCurveAmount ?? null, captionTransforms: appState.captionTransforms || {} })),
  update: (_id, snapshot, opts) => updateState(snapshot, opts)
};
