/**
 * AUTO-MOTION and per-caption motion (V2.6.5) — writing a caption's own text
 * motion onto its settings (appState.captionTransforms['event:<id>'], merged
 * over the project-wide choice by shared/captionTransform.js's
 * resolvePhraseParams, in the preview and the export alike).
 *
 *   applyAutoMotion(energy)     every caption gets the motion that fits it
 *                               (shared/motion/autoMotion.js) — one Undo
 *   clearAutoMotion()           every caption back to the project-wide choice
 *   setCaptionMotion(id, f, v)  one caption's entrance / exit / loop / mark
 *   captionMotion(id)           what a caption actually uses, field by field
 */
import { appState, updateState } from '../state.js';
import { captionOverrideKey } from '../../../shared/captionTransform.js';
import { planAutoMotion, AUTO_MOTION_FIELDS } from '../../../shared/motion/autoMotion.js';

/** Removes keys whose override would be empty, so a caption with nothing of its own has no entry. */
function tidy(map) {
  Object.keys(map).forEach((key) => {
    if (map[key] && typeof map[key] === 'object' && !Object.keys(map[key]).length) delete map[key];
  });
  return map;
}

/** Animates every caption with the motion that fits what it says. */
export function applyAutoMotion(energy = 'balanced') {
  const phrases = (appState.phrases || []).filter((p) => p.captionEventId);
  if (!phrases.length) return 0;
  const plan = planAutoMotion(phrases, { energy });
  const map = { ...(appState.captionTransforms || {}) };
  phrases.forEach((phrase, i) => {
    const key = captionOverrideKey(phrase.captionEventId);
    map[key] = { ...(map[key] || {}), ...plan[i], autoMotion: energy };
  });
  updateState({ captionTransforms: map, autoMotionEnergy: energy });
  return phrases.length;
}

/** Every caption back to the project-wide text motion. */
export function clearAutoMotion() {
  const map = { ...(appState.captionTransforms || {}) };
  Object.keys(map).forEach((key) => {
    const override = map[key];
    const hasMotion = override && typeof override === 'object' && (AUTO_MOTION_FIELDS.some((f) => f in override) || 'autoMotion' in override);
    if (!hasMotion) return;
    const rest = { ...override };
    AUTO_MOTION_FIELDS.forEach((f) => delete rest[f]);
    delete rest.autoMotion;
    map[key] = rest;
  });
  updateState({ captionTransforms: tidy(map) });
}

/** How many captions have motion of their own (from auto-motion or set one by one). */
export function captionsWithOwnMotion() {
  return Object.values(appState.captionTransforms || {})
    .filter((o) => o && typeof o === 'object' && AUTO_MOTION_FIELDS.some((f) => o[f] != null)).length;
}

/** One caption's `field` (an AUTO_MOTION_FIELDS name) set to `value`, for that caption alone. */
export function setCaptionMotion(eventId, field, value) {
  if (!eventId || !AUTO_MOTION_FIELDS.includes(field)) return;
  const key = captionOverrideKey(eventId);
  const map = { ...(appState.captionTransforms || {}) };
  map[key] = { ...(map[key] || {}), [field]: value };
  updateState({ captionTransforms: map });
}

/** What caption `eventId` uses for each motion field: its own choice, else the project-wide one. */
export function captionMotion(eventId) {
  const own = (eventId && appState.captionTransforms?.[captionOverrideKey(eventId)]) || {};
  return Object.fromEntries(AUTO_MOTION_FIELDS.map((f) => [f, own[f] ?? appState[f] ?? 'none']));
}
