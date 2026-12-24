/**
 * The VIDEO target's keyframe read/write API + live preview application —
 * the video-target counterpart to src/js/components/canvasTransform.js's
 * caption/word/keyword/group API. Much simpler than that module: there is
 * exactly ONE video, so no wordIndex fan-out, no scope toggle, no group
 * membership — just one override object, `appState.videoTransform`.
 *
 * Selection: the video and a canvas caption/word/keyword/group selection are
 * mutually exclusive (see canvasTransform.js's hitAreaEl pointerdown handler,
 * which calls deselectVideoTarget() the moment a caption/word is clicked).
 * `isVideoTargetSelected()`/`onVideoTargetChange` back the "Video" target
 * chip's active state in src/js/components/timelinePanel.js.
 */
import { appState, updateState, subscribe } from '../state.js';
import {
  VIDEO_FIELD_TO_PROPERTY,
  KEYFRAME_PROPERTIES,
  routeFieldsThroughKeyframes,
  upsertKeyframeEntry,
  removeKeyframeEntry,
  moveKeyframeEntry,
  setKeyframeEntryEasing,
  findKeyframeEntryNear,
  evaluatePropertyAtTime
} from '../../../shared/keyframes.js';
import { applyVideoPlacement } from './compositionView.js';
import { transform3dPatch, keyframeSnapshot3d, current3d } from './transform3dEdit.js';
import { getTimelineTime } from '../timelineClock.js';
import { ADJUST_FIELDS, normalizeFade } from '../../../shared/adjust.js';
import { videoHasAdjust } from '../../../shared/videoTransform.js';
import { hasGradeKeys, gradeParamsAt, GRADE_PROPERTY } from '../../../shared/gradeTimeline.js';

// Its colour (V2.9.27) is stored and keyed under the same names.
const STATIC_FIELD_BY_PROPERTY = { positionX: 'offsetXPct', positionY: 'offsetYPct', scale: 'scale', rotation: 'rotation', opacity: 'opacity', brightness: 'brightness', contrast: 'contrast', saturation: 'saturation', warmth: 'warmth' };
const PROPERTY_DEFAULTS = { positionX: 0, positionY: 0, scale: 1, rotation: 0, opacity: 100, brightness: 0, contrast: 0, saturation: 0, warmth: 0 };

function getPlayheadTime() {
  return getTimelineTime();
}

function getOverride() {
  return appState.videoTransform || {};
}

/** Current resolved (static-or-keyframed) value for `property`, at the current playhead — what the timeline panel's Video property inputs display. */
export function getCurrentVideoValue(property) {
  const time = getPlayheadTime();
  const override = getOverride();
  const kfValue = evaluatePropertyAtTime(override.keyframes, property, time);
  if (kfValue !== undefined) return kfValue;
  const field = STATIC_FIELD_BY_PROPERTY[property];
  return override[field] != null ? override[field] : PROPERTY_DEFAULTS[property];
}

/**
 * Writes one field on the video's transform — the ONLY editing path for the
 * video target (it has no on-canvas drag/resize/rotate gesture the way
 * captions/words do), used by the timeline panel's per-lane numeric inputs.
 * Auto-keys via the SAME shared/keyframes.js primitive captions/words use —
 * once a property has been keyframed, changing it here updates the keyframe
 * at the current playhead instead of the static base value.
 */
export function setVideoValue(property, value, { recordHistory = true } = {}) {
  const field = STATIC_FIELD_BY_PROPERTY[property];
  const existing = getOverride();
  const { remainingFields, nextKeyframes } = routeFieldsThroughKeyframes(existing, { [field]: value }, VIDEO_FIELD_TO_PROPERTY, getPlayheadTime(), getCurrentVideoValue);
  const next = { ...existing, ...remainingFields };
  if (nextKeyframes) next.keyframes = nextKeyframes;
  updateState({ videoTransform: next }, { recordHistory });
}

/** Writes several fields at once (e.g. a resize+move gesture that only touches scale, or a combined commit) — same auto-keying/history semantics as setVideoValue, batched into one state write instead of one per property. */
export function setVideoValues(valuesByProperty, { recordHistory = true } = {}) {
  const fields = {};
  Object.entries(valuesByProperty).forEach(([property, value]) => { fields[STATIC_FIELD_BY_PROPERTY[property]] = value; });
  const existing = getOverride();
  const { remainingFields, nextKeyframes } = routeFieldsThroughKeyframes(existing, fields, VIDEO_FIELD_TO_PROPERTY, getPlayheadTime(), getCurrentVideoValue);
  const next = { ...existing, ...remainingFields };
  if (nextKeyframes) next.keyframes = nextKeyframes;
  updateState({ videoTransform: next }, { recordHistory });
}

/** Snapshots every animatable property's CURRENT value into one keyframe entry at the playhead — the video-target counterpart to canvasTransform.js's addOrUpdateKeyframeAtPlayhead, same "one click = one coherent keyframe" model. */
export function addOrUpdateVideoKeyframeAtPlayhead() {
  const existing = getOverride();
  const time = getPlayheadTime();
  const valuesPatch = {};
  KEYFRAME_PROPERTIES.forEach((property) => { valuesPatch[property] = getCurrentVideoValue(property); });
  // Its colour too, once it has one (V2.9.27).
  if (videoHasAdjust(existing)) ADJUST_FIELDS.forEach((property) => { valuesPatch[property] = getCurrentVideoValue(property); });
  // With 3D on, the snapshot holds its tilt too (V2.4.0).
  Object.assign(valuesPatch, keyframeSnapshot3d(existing, time));
  // ...and its colour, once that changes over time (V2.9.60): what is seen now.
  if (hasGradeKeys(existing)) valuesPatch[GRADE_PROPERTY] = gradeParamsAt(existing, time);
  const nextKeyframes = upsertKeyframeEntry(existing.keyframes, time, valuesPatch);
  updateState({ videoTransform: { ...existing, keyframes: nextKeyframes } }, { recordHistory: true });
}

/** Whether a keyframe entry exists at the current playhead time — drives the timeline panel's "+ Keyframe" button active state. */
export function hasVideoKeyframeAtPlayhead() {
  return !!findKeyframeEntryNear(getOverride().keyframes, getPlayheadTime());
}

/** Whether the video has ANY keyframes at all (any property, any time). */
export function currentVideoHasKeyframes() {
  const list = getOverride().keyframes;
  return Array.isArray(list) && list.length > 0;
}

/** Every keyframe entry's timestamp, sorted — backs the timeline panel's lane markers. */
export function getVideoKeyframeTimestamps() {
  return (getOverride().keyframes || []).map((k) => k.t).sort((a, b) => a - b);
}

/** The raw keyframe entries (`{t, easing, values}[]`) — lets the timeline panel show a marker on only the relevant property lane(s). */
export function getVideoKeyframeEntries() {
  return getOverride().keyframes || [];
}

/** Deletes the whole keyframe entry (every property it holds) at ~`time`. */
export function deleteVideoKeyframeAt(time) {
  const existing = getOverride();
  const nextKeyframes = removeKeyframeEntry(existing.keyframes, time);
  if (nextKeyframes !== existing.keyframes) {
    updateState({ videoTransform: { ...existing, keyframes: nextKeyframes } }, { recordHistory: true });
  }
}

/** Moves the whole keyframe entry at ~`oldTime` to `newTime`. */
/** The curve into the video's keyframe at `time` (V2.9.41). */
export function setVideoKeyframeEasingAt(time, easing) {
  const existing = getOverride();
  const nextKeyframes = setKeyframeEntryEasing(existing.keyframes, time, easing);
  if (nextKeyframes !== existing.keyframes) {
    updateState({ videoTransform: { ...existing, keyframes: nextKeyframes } }, { recordHistory: true });
  }
}

export function moveVideoKeyframeAt(oldTime, newTime) {
  const existing = getOverride();
  const nextKeyframes = moveKeyframeEntry(existing.keyframes, oldTime, newTime);
  if (nextKeyframes !== existing.keyframes) {
    updateState({ videoTransform: { ...existing, keyframes: nextKeyframes } }, { recordHistory: true });
  }
}

// --- Selection (mutually exclusive with a canvas caption/word/keyword/group
// selection — see canvasTransform.js's hitAreaEl pointerdown handler) ---
let videoTargetSelected = false;
const listeners = [];

// ONE KEYFRAME TARGET: whatever was picked LAST (V2.9.26). The video used to
// keep the target once picked — click a sound, a shape or a text after it and
// the Keyframe button still keyed the video, and that object's own diamonds
// vanished (shown neither as its editable ones nor as passive ones). Now
// picking the video lets go of any picked object, and picking an object takes
// the target from the video.
const OBJECT_SELECTIONS = ['selectedTextElementId', 'selectedImageLayerId', 'selectedShapeLayerId', 'selectedGraphicLayerId', 'selectedAudioClipId', 'selectedVideoSoundId', 'selectedObjectEffectId', 'selectedCaptionEventId'];
OBJECT_SELECTIONS.forEach((key) => subscribe(key, () => { if (appState[key]) deselectVideoTarget(); }));

export function selectVideoTarget() {
  if (videoTargetSelected) return;
  const picked = OBJECT_SELECTIONS.filter((key) => appState[key]);
  if (picked.length) updateState(Object.fromEntries(picked.map((key) => [key, null])), { recordHistory: false });
  videoTargetSelected = true;
  listeners.forEach((cb) => cb());
}

export function deselectVideoTarget() {
  if (!videoTargetSelected) return;
  videoTargetSelected = false;
  listeners.forEach((cb) => cb());
}

export function isVideoTargetSelected() {
  return videoTargetSelected;
}

/** Notified whenever the video target is selected/deselected — the timeline panel resubscribes its property lanes to this. */
export function onVideoTargetChange(cb) {
  listeners.push(cb);
  return () => {
    const idx = listeners.indexOf(cb);
    if (idx !== -1) listeners.splice(idx, 1);
  };
}

// --- Live preview application ---

/**
 * Applies the video's resolved transform at `currentTime` directly as CSS on
 * the `<video>` element — called once per render tick from preview.js,
 * completely independent of whether any caption exists (satisfies "must
 * work even if there are no captions involved"). Purely additive DOM styling
 * on the video element itself; the captions canvas/overlay sit on top and
 * are entirely unaffected (see src/components/PreviewStage.jsx's layering).
 */
export function applyVideoTransformToElement(currentTime) {
  // The video is placed inside the COMPOSITION now (its resting box, then this
  // transform, then its corners/border/shadow) — see compositionView.js.
  applyVideoPlacement(currentTime);
}

/** The video's 3D settings (V2.4.0) — a keyframed tilt is edited at the playhead (transform3dEdit.js). */
export function setVideoTransform3d(fields, { recordHistory = true } = {}) {
  const existing = getOverride();
  updateState({ videoTransform: { ...existing, ...transform3dPatch(existing, fields, getPlayheadTime()) } }, { recordHistory });
}

/** The video's 3D settings as they are at the playhead. */
export function getCurrentVideoTransform3d() {
  return current3d(getOverride(), getPlayheadTime());
}

/** The video's colour back to as shot (V2.9.27): its values and any colour keyframes. One Undo. */
export function resetVideoAdjust() {
  const existing = getOverride();
  const next = { ...existing };
  ADJUST_FIELDS.forEach((f) => { delete next[f]; });
  if (Array.isArray(existing.keyframes)) {
    next.keyframes = existing.keyframes
      .map((k) => ({ ...k, values: Object.fromEntries(Object.entries(k.values || {}).filter(([p]) => !ADJUST_FIELDS.includes(p))) }))
      .filter((k) => Object.keys(k.values).length);
  }
  updateState({ videoTransform: next }, { recordHistory: true });
}

/** The video's fade in / fade out lengths (V2.9.27), in seconds. */
export const getVideoFades = () => ({ fadeIn: normalizeFade(getOverride().fadeIn), fadeOut: normalizeFade(getOverride().fadeOut) });
export function setVideoFades(fields, { recordHistory = true } = {}) {
  updateState({ videoTransform: { ...getOverride(), ...fields } }, { recordHistory });
}
