/**
 * THE one module that mutates appState.captionEvents — the transcript's own
 * captions, once they became editable objects rather than a derived grouping
 * (see shared/captionEvent.js for why that had to change).
 *
 * Every write here ALSO rewrites appState.phrases, because `phrases` is now a
 * projection of these events rather than a separate source of truth. That
 * single rule is what let captions become editable without touching a single
 * renderer: the preview, the canvas transform overlay and the export frame
 * generator all still consume phrases in exactly the shape they always have.
 *
 * Same conventions as textElements.js / audioTimeline.js, for the same
 * reasons: one write function, a NEW array reference every time (updateState
 * compares by identity), `recordHistory: false` during a live drag and `true`
 * on the commit so a gesture is one undo step.
 */
import { appState, updateState, subscribe } from '../state.js';
import {
  captionEventsFromPhrases,
  resolveCaptionPhrases,
  normalizeCaptionEvent,
  moveCaptionEvent as moveEvent,
  trimCaptionEvent as trimEvent,
  splitCaptionEvent,
  breakWordOutOfCaptionEvent,
  mergeCaptionEvents,
  MIN_CAPTION_EVENT_DURATION
} from '../../../shared/captionEvent.js';
import { captionOverrideKey, captionIdOfOverrideKey, migrateCaptionTransformKeys, getWordTransformKey } from '../../../shared/captionTransform.js';
import { shiftKeyframeTimes } from '../../../shared/keyframes.js';
import { groupWordsToPhrases } from '../../../shared/phraseGrouper.js';
import { planAutoMotion } from '../../../shared/motion/autoMotion.js';

export function getCaptionEvents() {
  return appState.captionEvents || [];
}

// UNDO / REDO restore captionEvents (a document key) but not phrases, which
// are a projection of them and are not history-tracked. Without this, undoing
// any caption edit — a retime, a split, turning a caption into cinematic text
// — put the event back while the preview kept rendering the phrases from
// before the undo. Every change to the list re-projects them, whoever made
// it; the ordinary write paths already did the same in their own update, so
// for them this is a no-op recomputation.
//
// An EMPTY list only means "no captions" once there have been some: a project
// whose transcript predates caption events has phrases but no events until
// ensureCaptionEventsSeeded runs, and those phrases must not be wiped.
let hadCaptionEvents = false;
subscribe('captionEvents', () => {
  const events = getCaptionEvents();
  if (events.length) hadCaptionEvents = true;
  else if (!hadCaptionEvents) return;
  updateState({ phrases: resolveCaptionPhrases(appState.words || [], events) }, { recordHistory: false });
});

export function getCaptionEvent(id) {
  return getCaptionEvents().find((e) => e.id === id) || null;
}

/**
 * A CAPTION'S OWN EDITS FOLLOW THE CAPTION (captionTransforms, keyed by the
 * caption event's id — shared/captionTransform.js's getPhraseTransformKey).
 * Worked out in the same write as the caption list itself, so it is one
 * undo step and no frame ever renders captions without their edits:
 *  - anything still under an old start-time key moves to its caption's id;
 *  - `shift` ({ eventId, delta, wordIndices }): a MOVED caption's keyframes,
 *    and its words' keyframes, move with it (keyframe times are absolute);
 *  - `inherit` ([{ from, to }]): a caption made by splitting another starts
 *    with a copy of that caption's edits, so a split changes nothing on
 *    screen;
 *  - a caption that no longer exists (deleted, merged away, turned into a
 *    text element) takes its edits with it, so a later caption can never
 *    inherit them. Undo brings both back: the caption list and its edits are
 *    restored together.
 * Word edits ('w<index>') belong to the transcript's words, not to a caption,
 * and are never removed here.
 */
function reconcileCaptionTransforms(prevEvents, nextEvents, { inherit = null, shift = null } = {}) {
  const original = appState.captionTransforms || {};
  // Old keys first, against the captions as they were (a move changes the
  // start the old key was made from); a first capture has no "before".
  let map = migrateCaptionTransformKeys(original, prevEvents.length ? prevEvents : nextEvents);
  const write = () => { if (map === original) map = { ...original }; };

  if (shift && shift.delta) {
    const key = captionOverrideKey(shift.eventId);
    if (map[key]?.keyframes?.length) {
      write();
      map[key] = { ...map[key], keyframes: shiftKeyframeTimes(map[key].keyframes, shift.delta) };
    }
    (shift.wordIndices || []).forEach((index) => {
      const wordKey = getWordTransformKey(index);
      if (!map[wordKey]?.keyframes?.length) return;
      write();
      map[wordKey] = { ...map[wordKey], keyframes: shiftKeyframeTimes(map[wordKey].keyframes, shift.delta) };
    });
  }

  (inherit || []).forEach(({ from, to }) => {
    const source = map[captionOverrideKey(from)];
    if (!source || map[captionOverrideKey(to)]) return;
    write();
    map[captionOverrideKey(to)] = JSON.parse(JSON.stringify(source));
  });

  const alive = new Set(nextEvents.map((e) => e.id));
  Object.keys(map).forEach((key) => {
    const id = captionIdOfOverrideKey(key);
    if (id == null || alive.has(id)) return;
    write();
    delete map[key];
  });
  return map;
}

/**
 * The one write path. `wordPatches` lets a move carry its words along in the
 * SAME state update — two updateState calls would be two undo steps and would
 * leave a frame rendered from half-moved data in between.
 */
function writeCaptionEvents(next, { recordHistory = true, wordPatches = null, inherit = null, shift = null, also = null, autoMotion = null, dryRun = false } = {}) {
  const sorted = next.slice().sort((a, b) => a.start - b.start);
  const updates = { ...also, captionEvents: sorted };
  const transforms = reconcileCaptionTransforms(getCaptionEvents(), sorted, { inherit, shift });
  if (transforms !== appState.captionTransforms) updates.captionTransforms = transforms;

  if (wordPatches && wordPatches.length) {
    const words = (appState.words || []).slice();
    wordPatches.forEach(({ index, start, end }) => {
      if (words[index]) words[index] = { ...words[index], start, end };
    });
    updates.words = words;
    updates.phrases = resolveCaptionPhrases(words, sorted);
  } else {
    updates.phrases = resolveCaptionPhrases(appState.words || [], sorted);
  }

  // Regrouped captions are new captions: AUTO-MOTION (V2.6.5), when it was in
  // use, is planned again for them in this same update (one Undo), rather
  // than lost with the captions it was on.
  if (autoMotion) {
    const map = { ...(updates.captionTransforms || appState.captionTransforms || {}) };
    const phrases = updates.phrases.filter((ph) => ph.captionEventId);
    planAutoMotion(phrases, { energy: autoMotion }).forEach((motion, i) => {
      const key = captionOverrideKey(phrases[i].captionEventId);
      map[key] = { ...(map[key] || {}), ...motion, autoMotion };
    });
    updates.captionTransforms = map;
  }

  // A dry run hands the update back to be combined with others (a caption
  // template's style and sounds) into ONE update — one Undo.
  if (dryRun) return updates;
  updateState(updates, { recordHistory });
}

/** The energy auto-motion was last applied with, if any caption still carries it. */
function autoMotionInUse() {
  const flagged = Object.values(appState.captionTransforms || {}).find((o) => o && typeof o === 'object' && o.autoMotion);
  return flagged ? flagged.autoMotion : null;
}

/**
 * Captures the grouper's output as editable events — the one-time handoff
 * when a transcript lands.
 *
 * Deliberately refuses to run when events already exist: re-capturing would
 * throw away every retime, split and merge the user has made, which is
 * precisely what this model exists to preserve. A regenerate that returns
 * freshly grouped phrases therefore does NOT clobber an edited caption list;
 * `force` is for genuinely starting over (a new upload).
 */
export function captureCaptionEventsFromPhrases(phrases, { force = false } = {}) {
  if (!force && getCaptionEvents().length) return getCaptionEvents();
  // A NEW transcript (force) while Build up is chosen arrives in its long
  // captions; seeding an existing project keeps the captions it has.
  const events = captionEventsFromPhrases(force && appState.animationMode === BUILD_UP ? regrouped(phrases, 'sentence', appState.buildUpLines) : phrases);
  // recordHistory:false — this is the transcript arriving, not an edit the
  // user made, and it must not become an undo step they can step back into
  // (which would leave them with no captions at all).
  writeCaptionEvents(events, { recordHistory: false });
  return events;
}

/**
 * Captions for a video added at the end (V2.9.139), after the ones there are.
 * `words` are already on the end of the transcript; `phrases` name them by
 * their place in it. An edited caption is left exactly as it is.
 */
export function appendCaptionEvents(words, phrases) {
  updateState({ words }, { recordHistory: false });
  writeCaptionEvents([...getCaptionEvents(), ...captionEventsFromPhrases(appState.animationMode === BUILD_UP ? regrouped(phrases, 'sentence', appState.buildUpLines) : phrases)], { recordHistory: false });
}

/**
 * Seeds the list from whatever phrases the session already has, if it has
 * none of its own yet.
 *
 * Capture otherwise only happens when a transcript ARRIVES (an upload or a
 * regenerate), so a project that was already open when caption events landed
 * had phrases but no events — and therefore no caption clips on the timeline
 * at all, which read as "the system-generated captions do not work".
 *
 * Safe to call from a render path: it only ever fills an EMPTY list, so it
 * runs at most once and can never overwrite an edit.
 */
export function ensureCaptionEventsSeeded() {
  if (getCaptionEvents().length) return false;
  const phrases = appState.phrases || [];
  if (!phrases.length) return false;
  captureCaptionEventsFromPhrases(phrases);
  return true;
}

// --- Build up's caption length ---------------------------------------------------------

/** Build up ("typewriter" in saved projects): each word appears as it is said and stays. */
const BUILD_UP = 'typewriter';

/**
 * The live captions' words regrouped ('sentence' for Build up, 'short' for
 * every other mode) with the same rules the server groups a new transcript
 * by (shared/phraseGrouper.js). Only words in a caption that is still there
 * are used, so a caption deleted stays deleted; their own times are kept.
 */
function regrouped(phrases, length, lines) {
  const words = (phrases || []).flatMap((p) => p.words || [])
    .filter((w) => Number.isInteger(w.wordIndex))
    .sort((a, b) => a.wordIndex - b.wordIndex);
  if (!words.length) return phrases || [];
  return groupWordsToPhrases({ words: words.map((w) => ({ ...w, word: w.word ?? w.text })) }, { length, lines });
}

/**
 * Sets the caption animation (the Animate tool). Build up needs long
 * captions — a whole sentence growing word by word over 2–3 lines — and the
 * others the short 3-word ones, so moving into or out of Build up regroups
 * the captions too, in the SAME update: one Undo puts back both. Captions
 * styled or moved one by one lose those changes when regrouped (they are
 * new captions); everything else carries on.
 */
export function setCaptionAnimationMode(mode) {
  const into = mode === BUILD_UP;
  const changesLength = into !== (appState.animationMode === BUILD_UP);
  const phrases = appState.phrases || [];
  if (!changesLength || !getCaptionEvents().length || !phrases.length) {
    updateState({ animationMode: mode });
    return;
  }
  const events = captionEventsFromPhrases(regrouped(phrases, into ? 'sentence' : 'short', appState.buildUpLines));
  writeCaptionEvents(events, { also: { animationMode: mode, selectedCaptionEventId: null }, autoMotion: autoMotionInUse() });
}

/**
 * What switching the animation mode to `mode` changes in the captions: the
 * regrouped captions (into or out of Build up) as an update to combine, or
 * null when the grouping stays as it is. For a caption template, which applies
 * its mode with everything else in one update.
 */
export function captionRegroupFor(mode) {
  const into = mode === BUILD_UP;
  const changesLength = into !== (appState.animationMode === BUILD_UP);
  const phrases = appState.phrases || [];
  if (!changesLength || !getCaptionEvents().length || !phrases.length) return null;
  const events = captionEventsFromPhrases(regrouped(phrases, into ? 'sentence' : 'short', appState.buildUpLines));
  return writeCaptionEvents(events, { also: { selectedCaptionEventId: null }, dryRun: true });
}

/**
 * Build up → Lines: how many lines each caption may take (1–3). While Build
 * up is on, the captions regroup to fit at once, in the same update (one
 * Undo); otherwise it is simply remembered for when it is turned on.
 */
export function setBuildUpLines(lines) {
  const n = [1, 2, 3].includes(Number(lines)) ? Number(lines) : 2;
  const phrases = appState.phrases || [];
  if (appState.animationMode !== BUILD_UP || !getCaptionEvents().length || !phrases.length) {
    updateState({ buildUpLines: n });
    return;
  }
  const events = captionEventsFromPhrases(regrouped(phrases, 'sentence', n));
  writeCaptionEvents(events, { also: { buildUpLines: n, selectedCaptionEventId: null }, autoMotion: autoMotionInUse() });
}

/** Re-projects phrases from the current words — after a transcript text edit. */
export function refreshPhrasesFromCaptionEvents() {
  const events = getCaptionEvents();
  if (!events.length) return;
  updateState(
    { phrases: resolveCaptionPhrases(appState.words || [], events) },
    { recordHistory: false }
  );
}

function replaceEvent(id, nextEvent, options) {
  const events = getCaptionEvents();
  const idx = events.findIndex((e) => e.id === id);
  if (idx === -1) return null;
  const next = events.slice();
  next[idx] = nextEvent;
  writeCaptionEvents(next, options);
  return nextEvent;
}

/** Moves a caption, carrying its words so the karaoke highlight follows it. */
export function moveCaptionEventTo(id, nextStart, { recordHistory = true } = {}) {
  const event = getCaptionEvent(id);
  if (!event) return null;
  const duration = event.end - event.start;
  const videoDuration = appState.videoDuration || 0;
  const maxStart = videoDuration > 0 ? Math.max(0, videoDuration - duration) : Number.MAX_SAFE_INTEGER;
  const clamped = Math.min(maxStart, Math.max(0, nextStart));

  const { event: moved, wordPatches } = moveEvent(event, clamped, appState.words || []);
  const events = getCaptionEvents();
  const idx = events.findIndex((e) => e.id === id);
  if (idx === -1) return null;
  const next = events.slice();
  next[idx] = moved;
  // Its keyframes, and its words', move with it (see reconcileCaptionTransforms).
  writeCaptionEvents(next, { recordHistory, wordPatches, shift: { eventId: id, delta: moved.start - event.start, wordIndices: event.wordIndices } });
  return moved;
}

/** Retimes one edge. The words stay put — see trimCaptionEvent. */
export function trimCaptionEventEdge(id, edge, time, options) {
  const event = getCaptionEvent(id);
  if (!event) return null;
  return replaceEvent(id, trimEvent(event, edge, Math.max(0, time)), options);
}

/**
 * Splits a caption after its `afterPosition`-th word — the operation that was
 * impossible while phrases were derived.
 */
export function splitCaptionEventAt(id, afterPosition) {
  const event = getCaptionEvent(id);
  if (!event) return null;
  const halves = splitCaptionEvent(event, afterPosition, appState.words || []);
  if (!halves) return null;
  const events = getCaptionEvents();
  const idx = events.findIndex((e) => e.id === id);
  const next = events.slice();
  next.splice(idx, 1, ...halves);
  // The left half is the caption (same id); the right half starts with a copy of its edits.
  writeCaptionEvents(next, { inherit: halves.filter((h) => h.id !== id).map((h) => ({ from: id, to: h.id })) });
  return halves;
}

/** Splits at whichever word boundary is nearest `time` — what a playhead split means. */
export function splitCaptionEventAtTime(id, time) {
  const event = getCaptionEvent(id);
  if (!event) return null;
  const words = appState.words || [];
  // The break goes after the last word that has already started by `time`.
  let position = -1;
  event.wordIndices.forEach((wordIndex, i) => {
    const w = words[wordIndex];
    if (w && Number(w.start) <= time) position = i;
  });
  if (position < 0 || position >= event.wordIndices.length - 1) return null;
  return splitCaptionEventAt(id, position);
}

/**
 * Breaks one word out of whichever caption holds it, so it stands alone.
 *
 * A word in the MIDDLE needs two cuts. Doing them as two calls to
 * splitCaptionEventAt would write state twice and so cost TWO presses of
 * Ctrl+Z to undo — which reads as a half-undone edit. The replacement set is
 * therefore built whole and written once: one history entry, one undo.
 */
export function breakWordOutOfCaption(wordIndex, options) {
  const events = getCaptionEvents();
  const index = events.findIndex((e) => (e.wordIndices || []).includes(wordIndex));
  if (index === -1) return null;
  const parts = breakWordOutOfCaptionEvent(events[index], wordIndex, appState.words || []);
  if (!parts || parts.length < 2) return null;
  const next = events.slice();
  next.splice(index, 1, ...parts);
  // The first part keeps the caption's id; the others start with a copy of its edits.
  const fromId = events[index].id;
  writeCaptionEvents(next, { ...options, inherit: parts.filter((part) => part.id !== fromId).map((part) => ({ from: fromId, to: part.id })) });
  return parts;
}

/** Whether this word could be broken out — false when it is already its own caption. */
export function canBreakWordOutOfCaption(wordIndex) {
  const event = getCaptionEvents().find((e) => (e.wordIndices || []).includes(wordIndex));
  return !!event && (event.wordIndices || []).length > 1;
}

/** Joins a caption with the one after it. */
export function mergeCaptionEventWithNext(id) {
  const events = getCaptionEvents();
  const idx = events.findIndex((e) => e.id === id);
  if (idx === -1 || idx === events.length - 1) return null;
  const merged = mergeCaptionEvents(events[idx], events[idx + 1]);
  if (!merged) return null;
  const next = events.slice();
  next.splice(idx, 2, merged);
  writeCaptionEvents(next);
  return merged;
}

export function removeCaptionEvent(id) {
  const events = getCaptionEvents();
  const next = events.filter((e) => e.id !== id);
  if (next.length === events.length) return;
  writeCaptionEvents(next);
  if (appState.selectedCaptionEventId === id) selectCaptionEvent(null);
}

export function updateCaptionEvent(id, patch, options) {
  const event = getCaptionEvent(id);
  if (!event) return null;
  return replaceEvent(id, normalizeCaptionEvent({ ...event, ...patch }), options);
}

// --- Selection (editor UI only — never undo-tracked, never exported) --------

export function selectCaptionEvent(id) {
  if (appState.selectedCaptionEventId === id) return;
  updateState({ selectedCaptionEventId: id,
  // Selecting this releases a selected image (src/js/components/imageLayers.js) — one selection at a time.
  ...(id && appState.selectedImageLayerId ? { selectedImageLayerId: null } : {}),
  ...(id && appState.selectedShapeLayerId ? { selectedShapeLayerId: null } : {}),
  ...(id && appState.selectedObjectEffectId ? { selectedObjectEffectId: null } : {}) }, { recordHistory: false });
}

export function getSelectedCaptionEvent() {
  const id = appState.selectedCaptionEventId;
  return id ? getCaptionEvent(id) : null;
}

export function removeSelectedCaptionEvent() {
  const id = appState.selectedCaptionEventId;
  if (id) removeCaptionEvent(id);
}

export { MIN_CAPTION_EVENT_DURATION };
