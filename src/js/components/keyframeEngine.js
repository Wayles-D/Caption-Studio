/**
 * THE generic target dispatcher — the one module src/js/components/
 * timelinePanel.js talks to. Everything about "which kind of target is
 * currently selected" is decided HERE, once; the timeline panel itself
 * knows nothing about captions, words, keywords, groups, or the video —
 * only "the active target has these keyframe entries, this current value
 * per property, add/delete/move keyframe."
 *
 * This is the extensibility seam: a future target type (image, shape,
 * sticker, audio) plugs in as one more branch here, reusing the SAME
 * shared/keyframes.js engine every existing branch already uses — the
 * timeline UI and the engine itself never need to change.
 *
 * Today there are three real target families, each already fully built:
 *  - src/js/components/canvasTransform.js — caption/word/keyword/group,
 *    selected by clicking on the canvas.
 *  - src/js/components/videoTransform.js — the video itself, selected via
 *    the timeline panel's persistent "Video" chip.
 *  - src/js/components/textElements.js — a manual caption / text overlay
 *    (shared/textElement.js), selected by clicking it on the canvas, on its
 *    timeline clip, or in the Overlay panel's list. This was the first
 *    target added through the seam described above, and needed no change to
 *    shared/keyframes.js or to the timeline UI beyond one label.
 * The selections are mutually exclusive (each module deselects the others on
 * its own selection — see their own doc comments).
 */
import { appState } from '../state.js';
import {
  getKeyframeTarget as getCanvasKeyframeTarget,
  addOrUpdateKeyframeAtPlayhead as addOrUpdateCanvasKeyframeAtPlayhead,
  hasKeyframeAtPlayhead as hasCanvasKeyframeAtPlayhead,
  currentSelectionHasKeyframes as canvasSelectionHasKeyframes,
  getCurrentValueForProperty as getCanvasCurrentValue,
  setPropertyValueForCurrentSelection as setCanvasValue,
  getKeyframeTimestampsForCurrentSelection as getCanvasKeyframeTimestamps,
  getKeyframeEntriesForCurrentSelection as getCanvasKeyframeEntries,
  deleteAllKeyframesAt as deleteCanvasKeyframeAt,
  moveAllKeyframesAt as moveCanvasKeyframeAt,
  setAllKeyframesEasingAt as setCanvasKeyframeEasingAt,
  deselectCanvasSelection,
  keyframeMultiSelection
} from './canvasTransform.js';
import {
  isVideoTargetSelected,
  selectVideoTarget as selectVideo,
  onVideoTargetChange,
  addOrUpdateVideoKeyframeAtPlayhead,
  hasVideoKeyframeAtPlayhead,
  currentVideoHasKeyframes,
  getCurrentVideoValue,
  setVideoValue,
  getVideoKeyframeTimestamps,
  getVideoKeyframeEntries,
  deleteVideoKeyframeAt,
  moveVideoKeyframeAt,
  setVideoKeyframeEasingAt
} from './videoTransform.js';
import {
  isTextTargetSelected,
  addOrUpdateTextElementKeyframeAtPlayhead,
  hasTextElementKeyframeAtPlayhead,
  currentTextElementHasKeyframes,
  getCurrentTextElementValue,
  setTextElementValue,
  getTextElementKeyframeTimestamps,
  getTextElementKeyframeEntries,
  deleteTextElementKeyframeAt,
  moveTextElementKeyframeAt,
  setTextElementKeyframeEasingAt
} from './textElements.js';
import { getTimelineTime, getSourceTime, seekTimeline, seekSource } from '../timelineClock.js';
// V2.9.0: a selected picture or shape (layerKeyframeTarget.js).
import * as layerTarget from './layerKeyframeTarget.js';

const isLayerTargetSelected = () => !!layerTarget.selectedLayerTarget();
// ...and a selected sound or music clip's volume (audioKeyframeTarget.js).
import * as audioTarget from './audioKeyframeTarget.js';

const isAudioTargetSelected = () => !!audioTarget.selectedAudioTarget();
// ...and a selected object effect's look (effectKeyframeTarget.js, V2.9.1).
import * as effectTarget from './effectKeyframeTarget.js';

const isEffectTargetSelected = () => !!effectTarget.selectedEffectTarget();

const CAPTION_KIND_LABELS = { word: 'Word', keyword: 'Keyword', caption: 'Caption', group: 'Group' };

/**
 * The single active target, resolved fresh on every call (cheap — both
 * underlying modules just read module-level state) — no caching, so it's
 * always correct after either module's own selection changes.
 * @returns {{kind:string, label:string}|null}
 */
export function getActiveTarget() {
  if (isVideoTargetSelected()) return { kind: 'video', label: 'Video' };
  // Checked before the canvas target: selecting a text element zeroes the
  // caption-side selection (canvasTransform.js's selectTextElementTarget),
  // so getCanvasKeyframeTarget already returns null here — this branch is
  // what gives the selection a target of its own rather than none at all.
  if (isTextTargetSelected()) return { kind: 'text', label: 'Text' };
  const layer = layerTarget.selectedLayerTarget();
  if (layer) return { kind: layer.type, label: { image: 'Image', shape: 'Shape', graphic: 'Graphic' }[layer.type] || 'Layer' };
  const audio = audioTarget.selectedAudioTarget();
  if (audio) return { kind: audio.type, label: audio.type === 'sound' ? 'Sound · volume' : audio.type === 'videosound' ? 'Video sound · volume' : 'Audio · volume' };
  if (isEffectTargetSelected()) return { kind: 'effect', label: 'Effect' };
  const canvasTarget = getCanvasKeyframeTarget();
  if (!canvasTarget) return null;
  return { kind: canvasTarget.kind, label: CAPTION_KIND_LABELS[canvasTarget.kind] || 'Selection' };
}

/**
 * WHAT the active target's keyframes belong to on the timeline, so the
 * timeline can draw them on that object's own clip rather than on the video
 * strip: the video, a text element (by id), or a transcript caption (by the
 * phrase it is in, and — for a word, keyword or group — its word indexes).
 * @returns {{kind:'video'}|{kind:'text', id:string}|{kind:'caption', phrase:object|null, wordIndexes:number[]|null}|null}
 */
export function getActiveTargetHost() {
  if (isVideoTargetSelected()) return { kind: 'video' };
  if (isTextTargetSelected()) return { kind: 'text', id: appState.selectedTextElementId };
  const layer = layerTarget.selectedLayerTarget();
  if (layer) return { kind: layer.type, id: layer.layer.id };
  const audio = audioTarget.selectedAudioTarget();
  if (audio) return { kind: audio.type, id: audio.clip.id };
  const effect = effectTarget.selectedEffectTarget();
  if (effect) return { kind: 'effect', id: effect.id };
  const canvasTarget = getCanvasKeyframeTarget();
  if (!canvasTarget) return null;
  return { kind: 'caption', phrase: canvasTarget.phrase || null, wordIndexes: canvasTarget.wordIndexes || null };
}

export function selectVideoTarget() {
  selectVideo();
  deselectCanvasSelection();
}

export { isVideoTargetSelected, onVideoTargetChange };

export function addOrUpdateKeyframeAtPlayhead() {
  if (isVideoTargetSelected()) addOrUpdateVideoKeyframeAtPlayhead();
  else if (isTextTargetSelected()) addOrUpdateTextElementKeyframeAtPlayhead();
  else if (isLayerTargetSelected()) layerTarget.addOrUpdateLayerKeyframeAtPlayhead();
  else if (isAudioTargetSelected()) audioTarget.addOrUpdateAudioKeyframeAtPlayhead();
  else if (isEffectTargetSelected()) effectTarget.addOrUpdateEffectKeyframeAtPlayhead();
  else addOrUpdateCanvasKeyframeAtPlayhead();
}

/**
 * The keyframe button, CapCut-style: on a keyframe it REMOVES it; anywhere
 * else it adds one. Pressing it twice without moving the playhead undoes the
 * first press.
 */
export function toggleKeyframeAtPlayhead() {
  // Several objects selected (V2.9.8): a keyframe on each, one Undo.
  if (keyframeMultiSelection()) return;
  if (!hasKeyframeAtPlayhead()) {
    addOrUpdateKeyframeAtPlayhead();
    return;
  }
  // The video's and a text element's keyframes are in timeline time; a caption's in source time.
  const t = isVideoTargetSelected() || isTextTargetSelected() || isLayerTargetSelected() || isAudioTargetSelected() || isEffectTargetSelected() ? getTimelineTime() : getSourceTime();
  const entries = getKeyframeEntries();
  const nearest = entries.reduce((best, k) => (best == null || Math.abs(k.t - t) < Math.abs(best.t - t) ? k : best), null);
  if (nearest) deleteKeyframeAt(nearest.t);
}

export function hasKeyframeAtPlayhead() {
  if (isVideoTargetSelected()) return hasVideoKeyframeAtPlayhead();
  if (isTextTargetSelected()) return hasTextElementKeyframeAtPlayhead();
  if (isLayerTargetSelected()) return layerTarget.hasLayerKeyframeAtPlayhead();
  if (isAudioTargetSelected()) return audioTarget.hasAudioKeyframeAtPlayhead();
  if (isEffectTargetSelected()) return effectTarget.hasEffectKeyframeAtPlayhead();
  return hasCanvasKeyframeAtPlayhead();
}

export function activeTargetHasKeyframes() {
  if (isVideoTargetSelected()) return currentVideoHasKeyframes();
  if (isTextTargetSelected()) return currentTextElementHasKeyframes();
  if (isLayerTargetSelected()) return layerTarget.currentLayerHasKeyframes();
  if (isAudioTargetSelected()) return audioTarget.currentAudioHasKeyframes();
  if (isEffectTargetSelected()) return effectTarget.currentEffectHasKeyframes();
  return canvasSelectionHasKeyframes();
}

export function getCurrentValue(property) {
  if (isVideoTargetSelected()) return getCurrentVideoValue(property);
  if (isTextTargetSelected()) return getCurrentTextElementValue(property);
  if (isLayerTargetSelected()) return layerTarget.getCurrentLayerValue(property);
  if (isAudioTargetSelected()) return audioTarget.getCurrentAudioValue(property);
  if (isEffectTargetSelected()) return effectTarget.getCurrentEffectValue(property);
  return getCanvasCurrentValue(property);
}

export function setValue(property, value) {
  if (isVideoTargetSelected()) setVideoValue(property, value);
  else if (isTextTargetSelected()) setTextElementValue(property, value);
  else if (isLayerTargetSelected()) layerTarget.setLayerValue(property, value);
  else if (isAudioTargetSelected()) audioTarget.setAudioValue(property, value);
  else if (isEffectTargetSelected()) effectTarget.setEffectValue(property, value);
  else setCanvasValue(property, value);
}

/** Every keyframe entry's timestamp for the active target, sorted — backs the timeline panel's lane markers. */
export function getKeyframeTimestamps() {
  if (isVideoTargetSelected()) return getVideoKeyframeTimestamps();
  if (isTextTargetSelected()) return getTextElementKeyframeTimestamps();
  if (isLayerTargetSelected()) return layerTarget.getLayerKeyframeTimestamps();
  if (isAudioTargetSelected()) return audioTarget.getAudioKeyframeTimestamps();
  if (isEffectTargetSelected()) return effectTarget.getEffectKeyframeTimestamps();
  return getCanvasKeyframeTimestamps();
}

/** Raw `{t, easing, values}[]` entries for the active target — lets the timeline panel show a marker on only the property lane(s) each entry actually defines. */
export function getKeyframeEntries() {
  if (isVideoTargetSelected()) return getVideoKeyframeEntries();
  if (isTextTargetSelected()) return getTextElementKeyframeEntries();
  if (isLayerTargetSelected()) return layerTarget.getLayerKeyframeEntries();
  if (isAudioTargetSelected()) return audioTarget.getAudioKeyframeEntries();
  if (isEffectTargetSelected()) return effectTarget.getEffectKeyframeEntries();
  return getCanvasKeyframeEntries();
}

export function deleteKeyframeAt(time) {
  if (isVideoTargetSelected()) deleteVideoKeyframeAt(time);
  else if (isTextTargetSelected()) deleteTextElementKeyframeAt(time);
  else if (isLayerTargetSelected()) layerTarget.deleteLayerKeyframeAt(time);
  else if (isAudioTargetSelected()) audioTarget.deleteAudioKeyframeAt(time);
  else if (isEffectTargetSelected()) effectTarget.deleteEffectKeyframeAt(time);
  else deleteCanvasKeyframeAt(time);
}

// A caption's (and its words') keyframes are kept on the speech's clock;
// everything else's on the timeline's — the same rule the markers' click uses.
const TIMELINE_CLOCK_KINDS = ['video', 'text', 'image', 'shape', 'graphic', 'sound', 'audio', 'videosound', 'effect'];
/** One step of KEYFRAME NUDGING (V2.9.19): a frame at 30 fps. */
export const KEYFRAME_NUDGE_STEP = 1 / 30;
const SAME_INSTANT = 0.03;

const onTimelineClock = () => TIMELINE_CLOCK_KINDS.includes(getActiveTargetHost()?.kind);

/** The selected thing's keyframe the playhead sits on (its time, on its own clock), or null. */
export function keyframeTimeAtPlayhead() {
  if (!getActiveTargetHost()) return null;
  const now = onTimelineClock() ? getTimelineTime() : getSourceTime();
  let best = null;
  getKeyframeEntries().forEach(({ t }) => {
    if (Number.isFinite(t) && Math.abs(t - now) <= SAME_INSTANT && (best == null || Math.abs(t - now) < Math.abs(best - now))) best = t;
  });
  return best;
}

/**
 * MOVE THE KEYFRAME UNDER THE PLAYHEAD (V2.9.19) by `seconds` (negative:
 * earlier), and the playhead with it — the way to retime a keyframe without
 * catching its small diamond (on a phone a drag there moves the clip). It
 * stops one step short of the next keyframe either side, never jumping or
 * merging into it. Returns its new time, or null when there is none.
 */
export function nudgeKeyframeAtPlayhead(seconds) {
  const from = keyframeTimeAtPlayhead();
  if (from == null || !seconds) return from;
  const others = getKeyframeEntries().map((e) => e.t).filter((t) => Number.isFinite(t) && Math.abs(t - from) > 1e-6);
  let to = Math.max(0, from + seconds);
  if (seconds > 0) {
    const next = Math.min(...others.filter((t) => t > from));
    if (Number.isFinite(next)) to = Math.min(to, next - KEYFRAME_NUDGE_STEP);
  } else {
    const prev = Math.max(...others.filter((t) => t < from));
    if (Number.isFinite(prev)) to = Math.max(to, prev + KEYFRAME_NUDGE_STEP);
  }
  if ((seconds > 0 && to <= from + 1e-4) || (seconds < 0 && to >= from - 1e-4)) return from;
  moveKeyframeAt(from, to);
  if (onTimelineClock()) seekTimeline(to);
  else seekSource(to);
  return to;
}

/**
 * THE CURVE INTO A KEYFRAME (V2.9.41): the selected thing's keyframe at
 * `time` (on its own clock, as getKeyframeEntries gives it) eases in by
 * `easing` — how it moves from the keyframe before into this one. One Undo.
 */
export function setKeyframeEasingAt(time, easing) {
  if (isVideoTargetSelected()) setVideoKeyframeEasingAt(time, easing);
  else if (isTextTargetSelected()) setTextElementKeyframeEasingAt(time, easing);
  else if (isLayerTargetSelected()) layerTarget.setLayerKeyframeEasingAt(time, easing);
  else if (isAudioTargetSelected()) audioTarget.setAudioKeyframeEasingAt(time, easing);
  else if (isEffectTargetSelected()) effectTarget.setEffectKeyframeEasingAt(time, easing);
  else setCanvasKeyframeEasingAt(time, easing);
}

export function moveKeyframeAt(oldTime, newTime) {
  if (isVideoTargetSelected()) moveVideoKeyframeAt(oldTime, newTime);
  else if (isTextTargetSelected()) moveTextElementKeyframeAt(oldTime, newTime);
  else if (isLayerTargetSelected()) layerTarget.moveLayerKeyframeAt(oldTime, newTime);
  else if (isAudioTargetSelected()) audioTarget.moveAudioKeyframeAt(oldTime, newTime);
  else if (isEffectTargetSelected()) effectTarget.moveEffectKeyframeAt(oldTime, newTime);
  else moveCanvasKeyframeAt(oldTime, newTime);
}
