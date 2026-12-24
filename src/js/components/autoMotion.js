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
 *
 * SOUNDS WITH MOTION (V2.6.9): with it on, auto-motion also places gentle
 * sounds from the creator's chosen set where the motion lands
 * (shared/motion/motionSounds.js), in the same update — one Undo. They are
 * tagged source 'motion': re-running or clearing auto-motion replaces them,
 * unless the creator has edited one (then it is theirs); sounds the creator
 * placed are never touched.
 *
 * EVERY AUTOMATIC SOUND (V2.9.58): each is made through autoSoundSource.js,
 * so it is BHYND's sound or its free stand-in as "Sounds from" says, and is
 * placed again when that changes. One the creator edited keeps its word: a
 * new template places nothing on top of it.
 */
import { appState, updateState } from '../state.js';
import { captionOverrideKey, getWordTransformKey } from '../../../shared/captionTransform.js';
import { WORD_MOTION_FIELDS } from '../../../shared/motion/wordMotion.js';
import { planAutoMotion, AUTO_MOTION_FIELDS } from '../../../shared/motion/autoMotion.js';
import { planMotionSounds, MOTION_SOUND_LEVEL } from '../../../shared/motion/motionSounds.js';
import { timelineTimeAt } from '../timelineClock.js';
import { autoSoundEvent, onAutoSoundRefresh } from './autoSoundSource.js';

/** The sound effects without the motion sounds auto-motion placed (an edited one stays). */
export const withoutMotionSounds = (events) => (events || []).filter((e) => e.source !== 'motion' || e.userModified);

/**
 * Motion sounds for these captions (each with its motion), on the timeline
 * — a moment whose word has been cut away gets none.
 */
export function motionSoundEvents(phrases, motions, chosen = appState.gentleSounds, whoosh = !!appState.motionWhoosh) {
  return planMotionSounds(phrases, motions, chosen, { whoosh }).map(({ soundId, sourceTime, eventKey }) => {
    const at = timelineTimeAt(sourceTime);
    if (at == null) return null;
    return autoSoundEvent(soundId, at, { source: 'motion', eventKey, level: MOTION_SOUND_LEVEL });
  }).filter(Boolean);
}

/**
 * The project's sound effects with these motion sounds in place of the last
 * ones: an edited one stays, and no new one lands on its moment.
 */
export function withMotionSounds(events, phrases, motions, chosen, whoosh) {
  const kept = withoutMotionSounds(events);
  const taken = new Set(kept.filter((e) => e.source === 'motion').map((e) => e.eventKey).filter(Boolean));
  return byTime([...kept, ...motionSoundEvents(phrases, motions, chosen, whoosh).filter((e) => !taken.has(e.eventKey))]);
}

export const byTime = (events) => events.slice().sort((a, b) => a.startTime - b.startTime);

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
  const updates = { captionTransforms: map, autoMotionEnergy: energy };
  if (appState.soundsWithMotion !== false) {
    updates.soundEvents = withMotionSounds(appState.soundEvents, phrases, plan, appState.gentleSounds, !!appState.motionWhoosh);
  }
  updateState(updates);
  return phrases.length;
}

/** `map` (captionTransforms) without any caption's own motion — the rest of each caption's settings kept. */
export function withoutOwnMotion(source) {
  const map = { ...(source || {}) };
  Object.keys(map).forEach((key) => {
    const override = map[key];
    if (!override || typeof override !== 'object' || !(AUTO_MOTION_FIELDS.some((f) => f in override) || 'autoMotion' in override)) return;
    const rest = { ...override };
    AUTO_MOTION_FIELDS.forEach((f) => delete rest[f]);
    delete rest.autoMotion;
    map[key] = rest;
  });
  return tidy(map);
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
  const updates = { captionTransforms: tidy(map) };
  const kept = withoutMotionSounds(appState.soundEvents);
  if (kept.length !== (appState.soundEvents || []).length) updates.soundEvents = kept;
  updateState(updates);
}

/** Whether auto-motion is on any caption, or a caption template is applied (motion sounds follow either). */
function autoMotionInUse() {
  return !!appState.captionTemplate || Object.values(appState.captionTransforms || {}).some((o) => o && typeof o === 'object' && o.autoMotion);
}

/**
 * Sounds with motion turned on/off, or the gentle set changed: the motion
 * sounds are placed again from the captions' current motion — or removed,
 * when off or when no caption has auto-motion. One Undo, with the setting.
 */
export function setMotionSounds(patch, { recordHistory = true } = {}) {
  // Read field by field: appState is a Proxy, and spreading it gives nothing
  // (which used to drop the whoosh whenever the gentle set changed).
  const has = (k) => Object.prototype.hasOwnProperty.call(patch, k);
  const next = {
    soundsWithMotion: has('soundsWithMotion') ? patch.soundsWithMotion : appState.soundsWithMotion,
    gentleSounds: has('gentleSounds') ? patch.gentleSounds : appState.gentleSounds,
    motionWhoosh: has('motionWhoosh') ? patch.motionWhoosh : appState.motionWhoosh
  };
  const updates = { ...patch };
  const kept = withoutMotionSounds(appState.soundEvents);
  if (next.soundsWithMotion !== false && autoMotionInUse()) {
    const phrases = (appState.phrases || []).filter((p) => p.captionEventId);
    const motions = phrases.map((p) => captionMotion(p.captionEventId));
    updates.soundEvents = withMotionSounds(appState.soundEvents, phrases, motions, next.gentleSounds, !!next.motionWhoosh);
  } else if (kept.length !== (appState.soundEvents || []).length) {
    updates.soundEvents = kept;
  }
  if (Object.keys(updates).length) updateState(updates, { recordHistory });
}

// "Sounds from" changed, or a free stand-in arrived: the motion sounds are
// placed again, where Sounds with motion and a template or auto motion say.
onAutoSoundRefresh(() => setMotionSounds({}, { recordHistory: false }));

/** How many motion sounds are on the timeline. */
export function motionSoundCount() {
  return (appState.soundEvents || []).filter((e) => e.source === 'motion').length;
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

/**
 * ONE WORD'S OWN MOTION (V2.9.18, shared/motion/wordMotion.js): `value` is a
 * style id, 'none' (this word does not move or wear a mark), or null (it
 * follows its caption again). One Undo.
 */
export function setWordMotion(wordIndex, field, value) {
  if (wordIndex == null || !WORD_MOTION_FIELDS.includes(field)) return;
  const key = getWordTransformKey(wordIndex);
  const map = { ...(appState.captionTransforms || {}) };
  const entry = { ...(map[key] || {}) };
  if (value == null) delete entry[field];
  else entry[field] = value;
  if (Object.keys(entry).length) map[key] = entry;
  else delete map[key];
  updateState({ captionTransforms: map });
}

/** A word's own motion choices: each field's value, or null where it follows its caption. */
export function wordMotion(wordIndex) {
  const own = (wordIndex != null && appState.captionTransforms?.[getWordTransformKey(wordIndex)]) || {};
  return Object.fromEntries(WORD_MOTION_FIELDS.map((f) => [f, own[f] ?? null]));
}

/** What caption `eventId` uses for each motion field: its own choice, else the project-wide one. */
export function captionMotion(eventId) {
  const own = (eventId && appState.captionTransforms?.[captionOverrideKey(eventId)]) || {};
  return Object.fromEntries(AUTO_MOTION_FIELDS.map((f) => [f, own[f] ?? appState[f] ?? 'none']));
}
