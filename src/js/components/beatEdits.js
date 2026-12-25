/**
 * THE BEAT TOOLS (V2.9.67): one-click edits that land on the beats of the
 * rhythm the Rhythm card found (./rhythm.js), over a span of the timeline.
 * Each tool makes ordinary items, the kind the person could have made by
 * hand, and records them as ONE Undo:
 *
 *   beatPictures   pictures, one per beat, each with a punch-in
 *   beatZoom       the video punching in on the beats (video keyframes)
 *   beatShake      the video shaking on the beats (video keyframes)
 *   beatFlash      a white flash on the beats (a shape layer with opacity keys)
 *   beatSounds     a sound effect on each beat
 *   beatKeywordPops  keywords said on a beat slam in (each word's own motion)
 *
 * The beats and keyframes themselves are worked out in shared/rhythm/beatEdits.js.
 */
import { appState, updateState, asOneUndo } from '../state.js';
import { getTimelineBeats } from './rhythm.js';
import { getTimelineDuration, getTimelineTime } from '../timelineClock.js';
import { getComposition } from './compositionView.js';
import { importImageAsset, placeImageAsset, updateImageLayer, setImageLayerMotion } from './imageLayers.js';
import { addSoundEvent } from './audioTimeline.js';
import { getWordTransformKey } from '../../../shared/captionTransform.js';
import { createShapeLayer } from '../../../shared/shapeLayer.js';
import { evaluatePropertyAtTime } from '../../../shared/keyframes.js';
import { resolveSpan } from '../../store/spanStore.js';
import { pickBeats, pictureSlots, zoomKeyframes, shakeKeyframes, flashKeyframes, keywordsOnBeats, mergeKeyframes } from '../../../shared/rhythm/beatEdits.js';

/** The span store key the beat tools share. */
export const BEAT_SPAN_KEY = 'beats';

/** The span the tools cover, worked out from the person's choice: { whole, start, end, error }. */
export function beatSpan(choice) {
  const max = getTimelineDuration() || appState.videoDuration || 0;
  const span = resolveSpan(choice, { min: 0, max, from: getTimelineTime() });
  // "Whole video" means all of it, whatever part was set before.
  return span.whole ? { ...span, start: 0, end: max } : span;
}

/** The beat times a tool uses in the span. */
export function beatTimes(span, every) {
  return pickBeats(getTimelineBeats(), { start: span.start, end: span.end, every }).map((b) => b.time);
}

const NO_BEATS = 'No beats in this part. Make the part longer, or pick Every beat.';

// --- The video: zoom and shake --------------------------------------------------------------

const VIDEO_STATIC = { positionX: 'offsetXPct', positionY: 'offsetYPct', scale: 'scale' };
const VIDEO_DEFAULT = { positionX: 0, positionY: 0, scale: 1 };
function videoValueAt(property, t) {
  const vt = appState.videoTransform || {};
  const keyed = evaluatePropertyAtTime(vt.keyframes, property, t);
  if (keyed !== undefined) return keyed;
  const v = vt[VIDEO_STATIC[property]];
  return v != null ? v : VIDEO_DEFAULT[property];
}
function addVideoKeys(entries) {
  const vt = appState.videoTransform || {};
  updateState({ videoTransform: { ...vt, keyframes: mergeKeyframes(vt.keyframes, entries) } }, { recordHistory: true });
}

/** The video punches in on the beats. Resolves { ok, count } or { ok: false, problem }. */
export function beatZoom({ span, every = 'beat', strength = 'medium' }) {
  const times = beatTimes(span, every);
  if (!times.length) return { ok: false, problem: NO_BEATS };
  addVideoKeys(zoomKeyframes(times, { strength, baseAt: (t) => videoValueAt('scale', t) }));
  return { ok: true, count: times.length };
}

/** The video shakes on the beats. */
export function beatShake({ span, every = 'beat', strength = 'medium' }) {
  const times = beatTimes(span, every);
  if (!times.length) return { ok: false, problem: NO_BEATS };
  addVideoKeys(shakeKeyframes(times, { strength, baseAt: (p, t) => videoValueAt(p, t) }));
  return { ok: true, count: times.length };
}

// --- A white flash --------------------------------------------------------------------------

/** A white layer over the whole frame for the span, flashing on the beats. */
export function beatFlash({ span, every = 'beat', strength = 'medium', color = '#FFFFFF' }) {
  const times = beatTimes(span, every);
  if (!times.length) return { ok: false, problem: NO_BEATS };
  const comp = getComposition();
  const start = Math.max(0, times[0] - 0.05);
  const end = Math.min(span.end + 0.4, (getTimelineDuration() || span.end + 0.4));
  const layer = createShapeLayer({
    kind: 'rectangle', start, duration: Math.max(0.2, end - start),
    transform: { x: 50, y: 50, width: 102, height: Math.min(400, (102 * comp.height) / comp.width), opacity: 0 },
    appearance: { fill: { enabled: true, color }, border: { enabled: false } },
    keyframes: flashKeyframes(times, start, { strength })
  });
  updateState({ shapeLayers: [...(appState.shapeLayers || []), layer] }, { recordHistory: true });
  return { ok: true, count: times.length, id: layer.id };
}

// --- Sounds and caption pops ----------------------------------------------------------------

/** A sound effect on each beat. */
export function beatSounds({ span, every = 'beat', soundId }) {
  const times = beatTimes(span, every);
  if (!times.length) return { ok: false, problem: NO_BEATS };
  if (!soundId) return { ok: false, problem: 'Pick a sound first.' };
  asOneUndo(() => times.forEach((t) => addSoundEvent(soundId, t)));
  return { ok: true, count: times.length };
}

/** Keywords said on a beat slam in as they are said; their timing stays. */
export function beatKeywordPops({ span, every = 'beat', style = 'slam' }) {
  const times = beatTimes(span, every);
  if (!times.length) return { ok: false, problem: NO_BEATS };
  const words = appState.words || [];
  if (!words.some((w) => w?.isKeyword)) return { ok: false, problem: 'There are no keywords yet. Mark some words as keywords in the captions, then try again.' };
  const picked = keywordsOnBeats(words, times, { start: span.start, end: span.end });
  if (!picked.length) return { ok: false, problem: 'None of the keywords in this part is said on a beat. Try Every beat or a longer part.' };
  // Straight onto the caption words (never a selected text box's words), in one change = one Undo.
  const next = { ...(appState.captionTransforms || {}) };
  picked.forEach((i) => {
    const key = getWordTransformKey(i);
    next[key] = { ...(next[key] || {}), style: { ...(next[key]?.style || {}), textMotion: style } };
  });
  updateState({ captionTransforms: next }, { recordHistory: true });
  return { ok: true, count: picked.length };
}

// --- Pictures -------------------------------------------------------------------------------

/**
 * Pictures on the beat: each picture shows from one picked beat to the next,
 * punching in, filling the screen (or in the middle). Uploads first, then
 * places them all as one Undo.
 */
export async function beatPictures(files, { span, every = 'beat', fill = true, loop = false }) {
  const list = Array.from(files || []);
  if (!list.length) return { ok: false, problem: 'Pick at least one picture.' };
  const times = beatTimes(span, every);
  if (!times.length) return { ok: false, problem: NO_BEATS };
  const slots = pictureSlots(times, list.length, { end: span.end, loop });
  if (!slots.length) return { ok: false, problem: NO_BEATS };
  let assets;
  try {
    assets = [];
    for (const file of list) assets.push(await importImageAsset(file));
  } catch (e) {
    return { ok: false, problem: e?.message || 'The pictures could not be added just now. Please try again.' };
  }
  const comp = getComposition();
  const frameAspect = comp.width / comp.height;
  asOneUndo(() => slots.forEach((slot) => {
    const a = assets[slot.index];
    const layer = placeImageAsset(a, { start: slot.start, select: false });
    const aspect = (a.width || 1) / (a.height || 1);
    updateImageLayer(layer.id, {
      start: slot.start, end: slot.end,
      transform: { ...layer.transform, x: 50, y: 50, width: fill ? Math.min(400, 100 * Math.max(1, aspect / frameAspect)) : 60 }
    });
    setImageLayerMotion(layer.id, 'entrance', { preset: 'zoom-out-in', duration: Math.min(0.25, (slot.end - slot.start) * 0.5) });
  }));
  return { ok: true, count: slots.length };
}
