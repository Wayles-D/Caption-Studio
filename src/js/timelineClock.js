/**
 * THE TIMELINE CLOCK (V2.5.0) — the one place the editor asks "where are we
 * on the timeline?" and says "go to this moment". Before non-destructive
 * editing, #preview-video's currentTime WAS the timeline; once the video can
 * be cut (shared/timelineMap.js), the player shows a SOURCE moment and the
 * timeline moment is derived from it through the edit list.
 *
 * With no edits (every project before V2.5.0, and every one nobody has cut)
 * the edit list is the identity, and every function here returns exactly what
 * reading the video element used to — so moving the editor onto this clock
 * changes nothing until a cut exists.
 *
 *  - getTimelineTime / seekTimeline / getTimelineDuration — the playhead, as
 *    the timeline, the panels, keyframes and the audio engine see it;
 *  - getSourceTime / seekSource — the original file's moment: captions,
 *    transcript words, tracking and masks live in source time;
 *  - sourceTimeAt / timelineTimeAt — the mapping itself, for any moment.
 *
 * ACROSS A CUT the stand-in player (src/js/cutPlayback.js) shows the next
 * piece while #preview-video seeks to it. For those few frames the stand-in is
 * the picture on screen, so it is also the clock: getSourceTime and
 * getTimelineTime read whichever player is visible (getVisiblePlayer), and
 * anything that copies the video's pixels draws from that one too.
 */
import { appState, subscribe, updateState } from './state.js';
import {
  normalizeVideoEdits, resolveSegments, timelineToSource, sourceToTimeline, sourceSpanToTimeline, timelineDuration as editsDuration
} from '../../shared/timelineMap.js';

const player = () => document.getElementById('preview-video');

/** The original file's length, from the player (0 until it has loaded). */
export function getSourceDuration() {
  const d = player()?.duration;
  return Number.isFinite(d) && d > 0 ? d : 0;
}

let memo = { edits: undefined, duration: -1, segments: null, identity: true };
/** The edit list as timeline segments (memoised on the stored list and the file's length). */
export function getSegments() {
  const raw = appState.videoEdits;
  const duration = getSourceDuration();
  if (memo.edits !== raw || memo.duration !== duration) {
    const edits = normalizeVideoEdits(raw, duration || null);
    memo = { edits: raw, duration, segments: resolveSegments(edits, duration), identity: !edits };
  }
  return memo.segments;
}

/** Whether the video is uncut — timeline time is source time. */
export function isUncut() {
  getSegments();
  return memo.identity;
}

// --- THE PICTURE'S LIST (V2.9.24) ---------------------------------------------
// Everything above is the SOUND's list (appState.videoEdits): the player, the
// clock, the voice, words and captions follow it. The frames follow
// appState.pictureEdits — or, while that is null, the same list.

let pictureMemo = { edits: undefined, duration: -1, segments: null };

/** Whether the picture simply follows the sound's list (no edits of its own). */
export function isPictureLinked() {
  return appState.pictureEdits == null;
}

/** The picture's pieces, resolved on the timeline. */
export function getPictureSegments() {
  if (isPictureLinked()) return getSegments();
  const raw = appState.pictureEdits;
  const duration = getSourceDuration();
  if (pictureMemo.edits !== raw || pictureMemo.duration !== duration) {
    pictureMemo = { edits: raw, duration, segments: resolveSegments(normalizeVideoEdits(raw, duration || null), duration) };
  }
  return pictureMemo.segments;
}

/** The source moment the PICTURE shows at timeline time `t` (masks, tracks, detections read it). */
export function pictureSourceAt(t) {
  if (isPictureLinked()) return sourceTimeAt(t);
  return timelineToSource(getPictureSegments(), t).source;
}

/** Whether the picture is a gap (black, or a scene laid over it) at timeline time `t`. */
export function isPictureBlankAt(t) {
  if (isPictureLinked()) return isBlankAt(t);
  return !!timelineToSource(getPictureSegments(), t).segment?.blank;
}

/**
 * Whether the picture at `t` is NOT what the player (following the sound)
 * shows: another moment of the footage, another speed, or footage over a
 * stretch whose sound was taken out. Then the picture player shows it
 * (src/js/pictureLayer.js).
 */
export function pictureDiffersAt(t) {
  if (isPictureLinked()) return false;
  const p = timelineToSource(getPictureSegments(), t);
  if (!p.segment || p.segment.blank) return false;
  const s = isUncut() ? { segment: { speed: 1, blank: false }, source: t } : timelineToSource(getSegments(), t);
  if (!s.segment || s.segment.blank) return true;
  return Math.abs(p.source - s.source) > 0.02 || Math.abs((p.segment.speed || 1) - (s.segment.speed || 1)) > 1e-6;
}

const picturePlayer = () => document.getElementById('preview-video-picture');

// The segment the player is in. Disambiguates a source moment that more than
// one segment shows (a duplicated piece).
let activeIndex = 0;

/** The segment playback is in. */
export function getActiveIndex() {
  return activeIndex;
}

/** Playback has moved into segment `index` (cutPlayback.js, as it crosses a cut). */
export function setActiveIndex(index) {
  activeIndex = Math.max(0, index | 0);
}

// The stand-in while it covers a cut, else null.
let standIn = null;

/** cutPlayback.js: the stand-in is on screen (an element), or no longer (null). */
export function setStandIn(el) {
  standIn = el || null;
}

/** Whether a cut is being crossed right now: #preview-video is seeking behind the stand-in. */
export function isCrossingCut() {
  return standIn != null;
}

/** The player whose picture is on screen: the stand-in while it covers a cut, else #preview-video. */
export function getVisiblePlayer() {
  return standIn || player();
}

/** The edited video's length. */
export function getTimelineDuration() {
  if (isUncut()) return getSourceDuration();
  return editsDuration(normalizeVideoEdits(appState.videoEdits, getSourceDuration() || null), getSourceDuration());
}

/** The source moment shown at timeline time `t`. */
export function sourceTimeAt(t) {
  if (isUncut()) return t;
  return timelineToSource(getSegments(), t).source;
}

/** Whether timeline time `t` falls in a deleted piece left as a gap (black and silent). */
export function isBlankAt(t) {
  if (isUncut()) return false;
  return !!timelineToSource(getSegments(), t).segment?.blank;
}

/** Where source moment `s` is on the timeline, or null if it has been cut away. */
export function timelineTimeAt(s, preferIndex = activeIndex) {
  if (isUncut()) return s;
  return sourceToTimeline(getSegments(), s, preferIndex);
}

/**
 * Where a stretch of the source [start, end) — a word — is on the timeline:
 * from where it is first heard to where it last is. Its very start is often
 * gone (a removed pause cut right up to the speech), so this is not just
 * timelineTimeAt(start): what still plays decides. Null if all of it was cut.
 */
export function timelineSpanAt(start, end = start) {
  const at = timelineTimeAt(start);
  if (isUncut()) return { start, end: Math.max(start, end) };
  const parts = sourceSpanToTimeline(getSegments(), start, Math.max(end, start + 1e-3));
  if (at == null && !parts.length) return null;
  return {
    start: at ?? parts[0].start,
    end: Math.max(at ?? -Infinity, parts.length ? parts.at(-1).end : at)
  };
}

/**
 * The player whose PICTURE is on screen, for drawing from (occlusion, subject
 * effects): null inside a deleted piece left as a gap, where the picture is black.
 */
export function getPicturePlayer() {
  const t = getTimelineTime();
  if (isPictureBlankAt(t)) return null;
  // The picture cut on its own shows here from its own player (pictureLayer.js).
  if (pictureDiffersAt(t)) {
    const p = picturePlayer();
    return p && p.readyState >= 2 ? p : null;
  }
  return getVisiblePlayer();
}

/** The playhead, in timeline time. */
export function getTimelineTime() {
  const v = getVisiblePlayer();
  if (!v) return 0;
  if (isUncut()) return v.currentTime;
  const segments = getSegments();
  const t = sourceToTimeline(segments, v.currentTime, activeIndex);
  if (t != null) return t;
  // Outside every piece: the player has run a frame past the end of the
  // piece it is in (the cut is being crossed), or a seek is still landing.
  // Held at the near edge of the piece rather than read as anywhere else.
  const seg = segments[Math.min(activeIndex, segments.length - 1)];
  if (!seg) return 0;
  return v.currentTime >= seg.sourceOut ? seg.timelineEnd : seg.timelineStart;
}

/** The piece playback is in (its speed and pitch are what the player plays at). */
export function getActiveSegment() {
  const segments = getSegments();
  return segments[Math.min(activeIndex, segments.length - 1)] || null;
}

/**
 * How fast the TIMELINE runs: the rate of the picture on screen over its
 * piece's own speed. A piece at 2× plays its player at 2 while the timeline
 * runs at 1 — the sound effects and music keep to the timeline.
 */
export function getTimelineRate() {
  const rate = getVisiblePlayer()?.playbackRate || 1;
  if (isUncut()) return rate;
  return rate / (getActiveSegment()?.speed || 1);
}

/** The source moment on screen. */
export function getSourceTime() {
  return getVisiblePlayer()?.currentTime ?? 0;
}

const seekListeners = new Set();
/** Called on every seekTimeline: a cut being crossed is abandoned for the place asked for. */
export function onTimelineSeek(fn) {
  seekListeners.add(fn);
  return () => seekListeners.delete(fn);
}

/** Moves the playhead to timeline time `t`. */
export function seekTimeline(t) {
  const v = player();
  if (!v || !Number.isFinite(t)) return;
  if (isUncut()) {
    v.currentTime = t;
    return;
  }
  const { index, source } = timelineToSource(getSegments(), t);
  activeIndex = Math.max(0, index);
  for (const fn of seekListeners) fn();
  v.currentTime = source;
}

/** Moves the playhead to where source moment `s` shows; nothing if it has been cut away. */
export function seekSource(s) {
  const t = timelineTimeAt(s);
  if (t != null) seekTimeline(t);
  return t;
}

// The timeline's length follows the edit list: appState.videoDuration (read
// across the editor as "how long the timeline is") is kept equal to it.
subscribe('videoEdits', () => {
  const length = getTimelineDuration();
  if (length > 0 && Math.abs((appState.videoDuration || 0) - length) > 1e-6) updateState({ videoDuration: length }, { recordHistory: false });
});
