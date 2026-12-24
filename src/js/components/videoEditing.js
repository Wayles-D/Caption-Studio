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
import { copyPartGrade } from '../../../shared/gradeTimeline.js';
import { getSourceDuration, getSegments, getPictureSegments, isPictureLinked, getTimelineTime, seekTimeline, getSourceTime, getActiveIndex, timelineTimeAt } from '../timelineClock.js';
import {
  simplifyEdits, splitEditsAt, trimSegmentEdge, setSegmentBlank, rippleDeleteSegment,
  rippleTime, rippleSpan, removeTimelineRanges, sourceSpanToTimeline, setSegmentSpeed, moveSegment,
  resolveSegments, timelineToSource, normalizeVideoEdits
} from '../../../shared/timelineMap.js';

// --- Selection (editor UI only) --------------------------------------------------

const OTHER_SELECTIONS = ['selectedTextElementId', 'selectedImageLayerId', 'selectedShapeLayerId', 'selectedGraphicLayerId', 'selectedObjectEffectId', 'selectedCaptionEventId', 'selectedAudioClipId', 'selectedVideoSoundId'];

/** Selects a video piece on the timeline (null clears it); one selection at a time. */
export function selectVideoSegment(id) {
  const patch = { selectedVideoSegmentId: id || null };
  if (id) OTHER_SELECTIONS.forEach((key) => { if (appState[key]) patch[key] = null; });
  updateState(patch, { recordHistory: false });
}

/** The selected piece (with its timeline place), or null. */
export function getSelectedVideoSegment() {
  const id = appState.selectedVideoSegmentId;
  return id ? getPictureSegments().find((s) => s.id === id) || null : null;
}

let started = false;
/** Selecting anything else releases the video piece; a piece that no longer exists is let go. */
export function initVideoEditing() {
  if (started) return;
  started = true;
  OTHER_SELECTIONS.forEach((key) => subscribe(key, () => {
    if (appState[key] && appState.selectedVideoSegmentId) updateState({ selectedVideoSegmentId: null }, { recordHistory: false });
  }));
  // The strip shows the PICTURE's pieces (V2.9.24).
  const dropGone = () => {
    const id = appState.selectedVideoSegmentId;
    if (id && !getPictureSegments().some((s) => s.id === id)) updateState({ selectedVideoSegmentId: null }, { recordHistory: false });
  };
  subscribe('videoEdits', dropGone);
  subscribe('pictureEdits', dropGone);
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
  list('graphicLayers', rippleItem);
  list('motionLayers', rippleItem);
  list('objectEffects', rippleItem);
  list('occlusions', rippleItem);
  list('soundEvents', rippleSound);
  list('audioTracks', rippleSound);
  // The video's sound as parts (V2.9.25): spans move, keyframes (their own
  // seconds) stay; shared/videoSound.js tidies any overlap a cut leaves.
  list('videoSoundClips', (item, r) => {
    const span = rippleSpan(item.start, item.end, r);
    return Math.abs(span.start - item.start) < 1e-9 && Math.abs(span.end - item.end) < 1e-9 ? item : { ...item, start: span.start, end: span.end };
  });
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
const RIPPLED_KEYS = ['videoEdits', 'pictureEdits', 'videoSoundClips', 'textElements', 'imageLayers', 'shapeLayers', 'graphicLayers', 'motionLayers', 'objectEffects', 'occlusions', 'soundEvents', 'audioTracks', 'videoTransform'];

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

// --- THE PICTURE ON ITS OWN (V2.9.24) ----------------------------------------
// The video strip cuts the PICTURE: a split, a deleted piece (its gap left for
// a scene while the voice plays on) and a moved piece change appState.pictureEdits
// only. What is about the speech — pauses, a ripple delete, speed, a trim —
// cuts both lists at the same places on the timeline, so they keep the same
// length and the voice, words and captions stay where they are.

/** The picture's list as stored (the sound's, while it has none of its own). */
function pictureList() {
  return appState.pictureEdits ?? appState.videoEdits;
}

/** The picture's next list, stored — or null again when it is the sound's list after all. */
function pictureValue(edits, d, soundEdits = appState.videoEdits) {
  const same = JSON.stringify(normalizeVideoEdits(edits, d)?.segments || null) === JSON.stringify(normalizeVideoEdits(soundEdits, d)?.segments || null);
  return same ? null : edits;
}

/** A part with its own colour (V2.9.60) split in two: both halves keep it. */
function splitColour({ leftId, rightId }) {
  const videoTransform = copyPartGrade(appState.videoTransform, leftId, rightId);
  return videoTransform ? { videoTransform } : {};
}

/** Splits the video at timeline time `t` (the playhead by default). Nothing moves. */
export function splitVideoAt(t = getTimelineTime()) {
  const d = sourceDuration();
  if (!(d > 0)) return null;
  // Linked, both lists are one: the split is made in it (nothing audible changes).
  if (isPictureLinked()) {
    const result = splitEditsAt(appState.videoEdits, d, t);
    if (!result) return null;
    // The stored list is made explicit here, so the ids just returned are the ones kept.
    updateState({ videoEdits: result.edits, ...splitColour(result) });
    return { leftId: result.leftId, rightId: result.rightId };
  }
  const result = splitEditsAt(pictureList(), d, t);
  if (!result) return null;
  updateState({ pictureEdits: result.edits, ...splitColour(result) });
  return { leftId: result.leftId, rightId: result.rightId };
}

/** A picture-only change (delete, restore, move): its list stored, the sound untouched. */
function commitPicture(result, extra = {}) {
  if (!result) return false;
  const d = sourceDuration();
  updateState({ pictureEdits: pictureValue(result.edits, d), ...extra });
  return true;
}

/** Cuts one stretch of the timeline out, picture and voice together (the Video sound lane's Shift+Delete). */
export function removeTimelineStretch(t0, t1) {
  return removeIntervalsBoth([[t0, t1]], { selectedVideoSegmentId: null, selectedVideoSoundId: null }) > 0;
}

/**
 * Removes the same TIMELINE stretches from both lists (the sound's and, when
 * it has its own, the picture's) and ripples everything in timeline time once.
 * `intervals` are [t0, t1) on the timeline. Returns how many were removed.
 */
function removeIntervalsBoth(intervals, extra = {}, options) {
  const d = sourceDuration();
  if (!(d > 0) || !intervals?.length) return 0;
  const sound = removeTimelineRanges(appState.videoEdits, d, intervals);
  if (!sound) return 0;
  const picture = isPictureLinked() ? null : removeTimelineRanges(pictureList(), d, intervals);
  // Each ripple applied to the state the one before it left.
  let working = snapshotForTrim();
  sound.ripples.forEach((ripple) => { working = { ...working, ...ripplePatch(ripple, working) }; });
  const { videoEdits: _v, pictureEdits: _p, ...moved } = working;
  const soundEdits = simplifyEdits(sound.edits, d);
  updateState({
    videoEdits: soundEdits,
    ...(picture ? { pictureEdits: pictureValue(picture.edits, d, soundEdits) } : {}),
    ...moved,
    ...extra
  }, options);
  return sound.ripples.length;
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
  // The picture cut on its own: a trim takes the trimmed stretch out of BOTH
  // lists (the voice there goes too, as with a ripple delete). Bringing
  // footage back would need sound the voice's list does not have there, so a
  // trim only shortens then.
  if (!isPictureLinked()) {
    const seg = getPictureSegments().find((x) => x.id === id);
    if (!seg || !Number.isFinite(sourceTime)) return false;
    const cut = edge === 'in'
      ? [seg.timelineStart, seg.timelineStart + (Math.min(sourceTime, seg.sourceOut - 0.05) - seg.sourceIn) / seg.speed]
      : [seg.timelineEnd - (seg.sourceOut - Math.max(sourceTime, seg.sourceIn + 0.05)) / seg.speed, seg.timelineEnd];
    if (!(cut[1] - cut[0] > 1e-3)) return false;
    return removeIntervalsBoth([cut], {}, options) > 0;
  }
  const result = trimSegmentEdge(appState.videoEdits, d, id, edge, sourceTime);
  if (!result) return false;
  updateState({ videoEdits: simplifyEdits(result.edits, d), ...ripplePatch(result.ripple) }, options);
  return true;
}

/**
 * Deletes a piece of the PICTURE and leaves its gap (V2.9.24): the voice plays
 * on through it, and a scene can fill it. Nothing moves.
 */
export function deleteVideoSegment(id) {
  const d = sourceDuration();
  return commitPicture(setSegmentBlank(pictureList(), d, id, true));
}

/** Brings a deleted piece of the picture back. */
export function restoreVideoSegment(id) {
  const d = sourceDuration();
  return commitPicture(setSegmentBlank(pictureList(), d, id, false));
}

/** Deletes a piece and closes the gap: everything after it moves up — its voice too. */
export function rippleDeleteVideoSegment(id) {
  const d = sourceDuration();
  const before = getPictureSegments().find((s) => s.id === id);
  if (!isPictureLinked()) {
    if (!before || getPictureSegments().length < 2) return false;
    const done = removeIntervalsBoth([[before.timelineStart, before.timelineEnd]], { selectedVideoSegmentId: null }) > 0;
    if (done) {
      const t = getTimelineTime();
      if (t >= before.timelineStart) seekTimeline(rippleTime(t, { at: before.timelineStart, delta: -(before.timelineEnd - before.timelineStart) }));
    }
    return done;
  }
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
  // Found in the VOICE (its list), and cut from the picture at the same places.
  const segments = getSegments();
  const intervals = ranges.flatMap(([a, b]) => sourceSpanToTimeline(segments, a, b).map((piece) => [piece.start, piece.end]));
  return removeIntervalsBoth(intervals, { selectedVideoSegmentId: null }, options);
}

/**
 * For the keyboard: what Delete does to the selected piece (V2.9.24, the
 * video's sound being its own): the PICTURE goes and its gap stays, the voice
 * playing on through it for a scene to fill — on a gap, the footage comes
 * back. `closeGap` (Shift) removes the piece AND its voice, and everything
 * after moves up.
 */
export function deleteSelectedVideoSegment({ closeGap = false } = {}) {
  const seg = getSelectedVideoSegment();
  if (!seg) return false;
  if (closeGap) return rippleDeleteVideoSegment(seg.id);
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
  if (!isPictureLinked()) return setSpeedBoth(id, speed, keepPitch, options);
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
 * SPEED with the picture cut on its own: the picture piece's stretch of the
 * timeline plays at `speed` in BOTH lists (lips and words stay together),
 * each list cut at its edges first; what lies inside stretches with it.
 */
function setSpeedBoth(id, speed, keepPitch, options) {
  const d = sourceDuration();
  const seg = getPictureSegments().find((x) => x.id === id);
  if (!seg) return false;
  const span = (list) => {
    let edits = splitEditsAt(list, d, seg.timelineEnd)?.edits || list;
    edits = splitEditsAt(edits, d, seg.timelineStart)?.edits || edits;
    return edits;
  };
  // Every piece inside the stretch, one at a time, each ripple applied to what the last left.
  const apply = (list) => {
    let edits = span(list);
    const ripples = [];
    let from = seg.timelineStart;
    for (;;) {
      const segs = resolveSegments(normalizeVideoEdits(edits, d), d);
      const next = segs.find((x) => x.timelineStart >= from - 1e-6 && x.timelineStart < from + 1e-6);
      if (!next || next.timelineStart >= seg.timelineEnd + (ripples.reduce((a, r) => a + r.delta, 0)) - 1e-6) break;
      const result = setSegmentSpeed(edits, d, next.id, speed, keepPitch);
      if (result) { edits = result.edits; ripples.push(result.ripple); }
      from = resolveSegments(normalizeVideoEdits(edits, d), d).find((x) => x.id === next.id).timelineEnd;
    }
    return { edits, ripples };
  };
  const sound = apply(appState.videoEdits);
  const picture = apply(pictureList());
  if (!sound.ripples.length && !picture.ripples.length) return false;
  let working = snapshotForTrim();
  sound.ripples.forEach((ripple) => { working = { ...working, ...ripplePatch(ripple, working) }; });
  const { videoEdits: _v, pictureEdits: _p, ...moved } = working;
  const soundEvents = automaticSoundsFollow(moved.soundEvents || appState.soundEvents, getSegments(), sound.edits, d);
  const soundEdits = simplifyEdits(sound.edits, d);
  updateState({ videoEdits: soundEdits, pictureEdits: pictureValue(picture.edits, d, soundEdits), ...moved, ...(soundEvents !== appState.soundEvents ? { soundEvents } : {}) }, options);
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
  // V2.9.24: the PICTURE moves; the voice — and its words, captions and word
  // sounds — stay where they are (b-roll from the same footage).
  const result = moveSegment(pictureList(), d, id, toIndex);
  if (!result) return false;
  const t = getTimelineTime();
  commitPicture(result, { selectedVideoSegmentId: id });
  seekTimeline(t);
  return true;
}

/** The PICTURE's pieces, explicit — for the timeline to draw the strip even before the first cut. */
export function getVideoPieces() {
  return getPictureSegments();
}
