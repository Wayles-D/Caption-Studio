/**
 * EDITING THE VIDEO (V2.5.0) — split, trim, delete, restore and ripple delete
 * on the video's own pieces, and what each does to everything else.
 *
 * The original upload is never touched: every operation only changes the
 * edit list (shared/timelineMap.js), whose pure functions do the arithmetic.
 * This module applies them to the project, ONE state update per operation,
 * so one Undo puts back the cut AND everything it moved.
 *
 * What moves with a change of length on the (magnetic) main track — a ripple
 * delete, a trim, footage dragged back out — follows which time it lives in:
 *  - SOURCE time (transcript words, captions and their keyframes, tracking
 *    and masks, the video's own sound) follows by itself, through the map;
 *  - TIMELINE time is moved here: text and interludes, images, shapes,
 *    object effects and occlusion spans slide after the edit point and are
 *    shortened when they span it (their keyframes ride along, each keyframe
 *    by its own time); sound effects and imported audio slide but are never
 *    cut short — the middle of a sound is not removed because footage was;
 *    the video's own keyframes ride along too.
 * A plain delete leaves a blank gap and moves nothing.
 */
import { appState, updateState, subscribe } from '../state.js';
import { getSourceDuration, getSegments, getTimelineTime, seekTimeline, getSourceTime, getActiveIndex, timelineTimeAt } from '../timelineClock.js';
import {
  simplifyEdits, splitEditsAt, trimSegmentEdge, setSegmentBlank, rippleDeleteSegment,
  rippleTime, rippleSpan, removeTimelineRanges, sourceSpanToTimeline, setSegmentSpeed, moveSegment,
  resolveSegments, timelineToSource
} from '../../../shared/timelineMap.js';

// --- Selection (editor UI only) --------------------------------------------------

const OTHER_SELECTIONS = ['selectedTextElementId', 'selectedImageLayerId', 'selectedShapeLayerId', 'selectedObjectEffectId', 'selectedCaptionEventId', 'selectedAudioClipId'];

/** Selects a video piece on the timeline (null clears it); one selection at a time. */
export function selectVideoSegment(id) {
  const patch = { selectedVideoSegmentId: id || null };
  if (id) OTHER_SELECTIONS.forEach((key) => { if (appState[key]) patch[key] = null; });
  updateState(patch, { recordHistory: false });
}

/** The selected piece (with its timeline place), or null. */
export function getSelectedVideoSegment() {
  const id = appState.selectedVideoSegmentId;
  return id ? getSegments().find((s) => s.id === id) || null : null;
}

let started = false;
/** Selecting anything else releases the video piece; a piece that no longer exists is let go. */
export function initVideoEditing() {
  if (started) return;
  started = true;
  OTHER_SELECTIONS.forEach((key) => subscribe(key, () => {
    if (appState[key] && appState.selectedVideoSegmentId) updateState({ selectedVideoSegmentId: null }, { recordHistory: false });
  }));
  subscribe('videoEdits', () => {
    const id = appState.selectedVideoSegmentId;
    if (id && !getSegments().some((s) => s.id === id)) updateState({ selectedVideoSegmentId: null }, { recordHistory: false });
  });
}

// --- Rippling what lives in timeline time -------------------------------------------

/** A keyframe list after a ripple: each keyframe by its own time; several landing together keep the last. */
function rippleKeyframes(list, ripple) {
  if (!Array.isArray(list) || !list.length) return list;
  const byTime = new Map();
  list.forEach((k) => {
    if (!k || !Number.isFinite(k.t)) return;
    const t = +rippleTime(k.t, ripple).toFixed(6);
    byTime.set(t, { ...k, t });
  });
  return [...byTime.values()].sort((a, b) => a.t - b.t);
}

/** Moves a whole keyframe list by `delta` (an item kept whole, placed at the edit point). */
const shiftKeyframes = (list, delta) => (Array.isArray(list) ? list.map((k) => (k && Number.isFinite(k.t) ? { ...k, t: k.t + delta } : k)) : list);

/** A timed visual item ({ start, end, timeOrigin?, keyframes?, wordTransforms? }) after a ripple. */
function rippleItem(item, ripple) {
  const span = rippleSpan(item.start, item.end, ripple);
  if (Math.abs(span.start - item.start) < 1e-9 && Math.abs(span.end - item.end) < 1e-9) return item;
  const next = { ...item, start: span.start, end: span.end };
  // Kept whole (it lay inside what was removed): everything it carries moves with it.
  const keptWhole = !Number.isFinite(ripple.scale) && ripple.delta < 0 && Math.abs((span.end - span.start) - (item.end - item.start)) < 1e-9 && item.start > ripple.at && item.end < ripple.at - ripple.delta;
  const moveTime = keptWhole ? (t) => t + (span.start - item.start) : (t) => rippleTime(t, ripple);
  const moveList = keptWhole ? (list) => shiftKeyframes(list, span.start - item.start) : (list) => rippleKeyframes(list, ripple);
  if (Number.isFinite(item.timeOrigin)) next.timeOrigin = moveTime(item.timeOrigin);
  if (Array.isArray(item.keyframes) && item.keyframes.length) next.keyframes = moveList(item.keyframes);
  if (item.wordTransforms) {
    next.wordTransforms = Object.fromEntries(Object.entries(item.wordTransforms).map(([key, entry]) => (
      [key, entry?.keyframes?.length ? { ...entry, keyframes: moveList(entry.keyframes) } : entry]
    )));
  }
  return next;
}

/**
 * A sound after a ripple: it slides, never shortened. One the transcript
 * analysis placed on a word (source 'ai') that lay in footage now removed is
 * dropped — its word was cut away with it (regenerating would not put it back
 * either: audioTimeline.js skips words with no place on the timeline). A
 * sound the user placed is never dropped.
 */
function rippleSound(item, ripple) {
  if ((item.source === 'ai' || item.source === 'motion' || item.source === 'list') && !Number.isFinite(ripple.scale) && ripple.delta < 0 && item.startTime > ripple.at + 1e-6 && item.startTime < ripple.at - ripple.delta - 1e-6) return null;
  const startTime = rippleTime(item.startTime, ripple);
  return Math.abs(startTime - item.startTime) < 1e-9 ? item : { ...item, startTime };
}

/**
 * Everything in timeline time, rippled — the patch to apply with the new edit
 * list. `base` is the state rippled (several ripples in a row are each
 * applied to the result of the one before — see removeSourceRanges).
 */
function ripplePatch(ripple, base = appState) {
  if (!ripple || !ripple.delta) return {};
  const patch = {};
  const list = (key, fn) => {
    const items = base[key];
    if (!Array.isArray(items) || !items.length) return;
    const mapped = items.map((item) => fn(item, ripple));
    if (mapped.some((item, i) => item !== items[i])) patch[key] = mapped.filter(Boolean);
  };
  list('textElements', rippleItem);
  list('imageLayers', rippleItem);
  list('shapeLayers', rippleItem);
  list('objectEffects', rippleItem);
  list('occlusions', rippleItem);
  list('soundEvents', rippleSound);
  list('audioTracks', rippleSound);
  const vt = base.videoTransform;
  if (vt?.keyframes?.length) {
    const keyframes = rippleKeyframes(vt.keyframes, ripple);
    if (JSON.stringify(keyframes) !== JSON.stringify(vt.keyframes)) patch.videoTransform = { ...vt, keyframes };
  }
  return patch;
}

// Everything a ripple can change, for a drag's rewind-then-commit (see
// timelinePanel.js's beginPieceTrim): each move is applied to the project as
// it was when the drag began, and the gesture is committed once.
const RIPPLED_KEYS = ['videoEdits', 'textElements', 'imageLayers', 'shapeLayers', 'objectEffects', 'occlusions', 'soundEvents', 'audioTracks', 'videoTransform'];

export function snapshotForTrim() {
  return Object.fromEntries(RIPPLED_KEYS.map((key) => [key, appState[key]]));
}

export function restoreSnapshot(snapshot) {
  if (snapshot) updateState({ ...snapshot }, { recordHistory: false });
}

// --- The operations -------------------------------------------------------------------

function sourceDuration() {
  return getSourceDuration();
}

function commit(result, extra = {}) {
  if (!result) return false;
  const d = sourceDuration();
  updateState({ videoEdits: simplifyEdits(result.edits, d), ...ripplePatch(result.ripple), ...extra });
  return true;
}

/** Splits the video at timeline time `t` (the playhead by default). Nothing moves. */
export function splitVideoAt(t = getTimelineTime()) {
  const d = sourceDuration();
  if (!(d > 0)) return null;
  const result = splitEditsAt(appState.videoEdits, d, t);
  if (!result) return null;
  // The stored list is made explicit here, so the ids just returned are the ones kept.
  updateState({ videoEdits: result.edits });
  return { leftId: result.leftId, rightId: result.rightId };
}

/**
 * Trims one edge of a piece to source moment `sourceTime` (inward hides
 * footage, outward brings it back). Ripples what follows. `options` is
 * updateState's — a drag passes recordHistory: false while moving and
 * commits once at the end.
 */
export function trimVideoSegment(id, edge, sourceTime, options) {
  const d = sourceDuration();
  if (!(d > 0)) return false;
  const result = trimSegmentEdge(appState.videoEdits, d, id, edge, sourceTime);
  if (!result) return false;
  updateState({ videoEdits: simplifyEdits(result.edits, d), ...ripplePatch(result.ripple) }, options);
  return true;
}

/** Deletes a piece and leaves its gap (black, silent). Nothing moves. */
export function deleteVideoSegment(id) {
  const d = sourceDuration();
  return commit(setSegmentBlank(appState.videoEdits, d, id, true));
}

/** Brings a deleted (blank) piece back. */
export function restoreVideoSegment(id) {
  const d = sourceDuration();
  return commit(setSegmentBlank(appState.videoEdits, d, id, false));
}

/** Deletes a piece and closes the gap: everything after it moves up. */
export function rippleDeleteVideoSegment(id) {
  const d = sourceDuration();
  const before = getSegments().find((s) => s.id === id);
  const done = commit(rippleDeleteSegment(appState.videoEdits, d, id), { selectedVideoSegmentId: null });
  // The playhead stays on the same picture where it can; inside the removed piece, at the cut.
  if (done && before) {
    const t = getTimelineTime();
    if (t >= before.timelineStart) seekTimeline(rippleTime(t, { at: before.timelineStart, delta: -(before.timelineEnd - before.timelineStart) }));
  }
  return done;
}

/**
 * REMOVES stretches of the ORIGINAL (silence removal: each accepted pause,
 * [start, end) in source time) as ONE edit: wherever each shows on the
 * timeline it is cut out and the gap closed, and everything in timeline time
 * moves with every cut — one history entry, one Undo for all of them.
 * `options` is updateState's (a preview passes recordHistory: false).
 * @returns {number} how many stretches were removed
 */
export function removeSourceRanges(ranges, options) {
  const d = sourceDuration();
  if (!(d > 0) || !ranges?.length) return 0;
  const segments = getSegments();
  const intervals = ranges.flatMap(([a, b]) => sourceSpanToTimeline(segments, a, b).map((piece) => [piece.start, piece.end]));
  const result = removeTimelineRanges(appState.videoEdits, d, intervals);
  if (!result) return 0;
  // Each ripple applied to the state the one before it left.
  let working = snapshotForTrim();
  result.ripples.forEach((ripple) => { working = { ...working, ...ripplePatch(ripple, working) }; });
  const { videoEdits: _ignored, ...moved } = working;
  updateState({ videoEdits: simplifyEdits(result.edits, d), ...moved, selectedVideoSegmentId: null }, options);
  return result.ripples.length;
}

/**
 * For the keyboard: what Delete does to the selected piece. As in CapCut, it
 * goes and the gap closes (on a gap, the gap closes). `keepGap` (Shift) leaves
 * the gap instead — and on a gap, brings the footage back.
 */
export function deleteSelectedVideoSegment({ keepGap = false } = {}) {
  const seg = getSelectedVideoSegment();
  if (!seg) return false;
  if (!keepGap) return rippleDeleteVideoSegment(seg.id);
  return seg.blank ? restoreVideoSegment(seg.id) : deleteVideoSegment(seg.id);
}

/**
 * The AUTOMATIC word sounds (`source: 'ai'`, audioTimeline.js) belong to
 * their words, not to a place on the timeline: when a piece is sped up or
 * moved they go where their word's moment plays now — the same piece, at its
 * new place and pace. `sounds` is the list to write (already rippled, for
 * the other sounds); each automatic one is placed from where it was before.
 */
function automaticSoundsFollow(sounds, before, nextEdits, d) {
  if (!Array.isArray(sounds)) return sounds;
  const wasAt = new Map((appState.soundEvents || []).map((e) => [e.id, e.startTime]));
  const after = resolveSegments(nextEdits, d);
  const placed = sounds.map((e) => {
    // Motion sounds (V2.6.9) belong to their words too.
    if ((e.source !== 'ai' && e.source !== 'motion') || !wasAt.has(e.id)) return e;
    const { segment, source } = timelineToSource(before, wasAt.get(e.id));
    const seg = segment && after.find((x) => x.id === segment.id);
    if (!seg) return e;
    const startTime = seg.timelineStart + (source - seg.sourceIn) / seg.speed;
    return Math.abs(startTime - e.startTime) < 1e-9 ? e : { ...e, startTime };
  });
  return placed.some((e, i) => e !== sounds[i]) ? placed : sounds;
}

/**
 * SPEED of a piece (shared/timelineMap.js's setSegmentSpeed): what follows it
 * slides to fit, as a trim of its end would move it; what lies inside it (a
 * sound on one of its words, text, keyframes) stretches with its footage. The playhead stays on the
 * same picture. `options` as updateState's (a slider drag records one entry:
 * see snapshotForTrim).
 */
export function setVideoSegmentSpeed(id, speed, keepPitch = true, options) {
  const d = sourceDuration();
  if (!(d > 0)) return false;
  const result = setSegmentSpeed(appState.videoEdits, d, id, speed, keepPitch);
  if (!result) return false;
  const picture = getSourceTime();
  const index = getActiveIndex();
  const patch = ripplePatch(result.ripple);
  const soundEvents = automaticSoundsFollow(patch.soundEvents || appState.soundEvents, getSegments(), result.edits, d);
  updateState({ videoEdits: simplifyEdits(result.edits, d), ...patch, ...(soundEvents !== appState.soundEvents ? { soundEvents } : {}) }, options);
  const t = timelineTimeAt(picture, index);
  if (t != null) seekTimeline(t);
  return true;
}

/**
 * MOVES a piece to position `toIndex` (dragging it along the video strip).
 * The timeline keeps its length, so nothing placed on it moves — text,
 * stickers and effects stay where they are (as in CapCut) — while captions
 * and words go with their footage. The playhead keeps its place on the
 * timeline. (Automatic word sounds go with their words: automaticSoundsFollow.)
 */
export function moveVideoSegment(id, toIndex) {
  const d = sourceDuration();
  const result = moveSegment(appState.videoEdits, d, id, toIndex);
  if (!result) return false;
  const t = getTimelineTime();
  const soundEvents = automaticSoundsFollow(appState.soundEvents, getSegments(), result.edits, d);
  commit(result, { selectedVideoSegmentId: id, ...(soundEvents !== appState.soundEvents ? { soundEvents } : {}) });
  seekTimeline(t);
  return true;
}

/** The edit list, explicit — for the timeline to draw pieces even before the first cut. */
export function getVideoPieces() {
  return getSegments();
}
