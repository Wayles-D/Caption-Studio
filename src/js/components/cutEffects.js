/**
 * EFFECTS AT THE VIDEO'S OWN CUTS in the editor (shared/cutEffects.js): the
 * cuts that have one right now (worked out once per change of the edit list
 * or the choice), the short scenes the preview draws for them, and the
 * actions the panel calls. The exporter works them out from the same
 * project fields, with the same functions.
 */
import { appState, updateState, subscribe } from '../state.js';
import { autoSoundEvent, onAutoSoundRefresh } from './autoSoundSource.js';
import { getPictureSegments, getSegments, isUncut, isPictureLinked, getSourceDuration } from '../timelineClock.js';
import { cutsWithEffects, cutEffectScenes, normalizeCutEffects, normalizeCutEffect, cutEffectFor, cutFlashSounds, cutSoundCrossfades } from '../../../shared/cutEffects.js';
import { normalizeTextElementList } from '../../../shared/textElement.js';

let memo = { segments: undefined, fx: undefined, duration: undefined, cuts: [], scenes: [] };

function current() {
  // The PICTURE's cuts (V2.9.24): the effects are on what is seen.
  const segments = isUncut() && isPictureLinked() ? null : getPictureSegments();
  // The file's length: a transition's outgoing shot holds its last frame there.
  const duration = getSourceDuration() || Infinity;
  if (memo.segments !== segments || memo.fx !== appState.cutEffects || memo.duration !== duration) {
    const cuts = segments ? cutsWithEffects(segments, appState.cutEffects, duration) : [];
    memo = { segments, fx: appState.cutEffects, duration, cuts, scenes: normalizeTextElementList(cutEffectScenes(cuts)) };
  }
  return memo;
}

/** The transitions between two shots now: [{ at, duration, outgoing }] (cutOutgoing.js primes its player for them). */
export function getCutTransitions() {
  return current().cuts.filter((c) => c.outgoing);
}

let crossfadeMemo = { cuts: undefined, sound: undefined, list: [] };

/**
 * The transitions whose sound crossfades now (V2.9.40): [{ at, duration }] —
 * only where the sound is cut too, as the export does (cutOutgoing.js plays them).
 */
export function getCutSoundCrossfades() {
  const { cuts } = current();
  const sound = getSegments();
  if (crossfadeMemo.cuts !== cuts || crossfadeMemo.sound !== sound) {
    crossfadeMemo = { cuts, sound, list: cutSoundCrossfades(cuts, sound) };
  }
  return crossfadeMemo.list;
}

/** Every cut on the timeline with an effect: [{ segmentId, at, type, duration }]. */
export function getCutsWithEffects() {
  return current().cuts;
}

/** The short scenes the flash, blur and glitch are drawn as — laid over the video, under every other layer. */
export function getCutEffectScenes() {
  return current().scenes;
}

/** How many cuts the video has now (joins between kept pieces). */
export function getCutCount() {
  if (isUncut() && isPictureLinked()) return 0;
  const segments = getPictureSegments();
  let n = 0;
  for (let i = 1; i < segments.length; i++) if (!segments[i].blank && !segments[i - 1].blank) n++;
  return n;
}

/** The effect every cut gets (none when there is no such choice). */
export function getEveryCutEffect() {
  return normalizeCutEffects(appState.cutEffects)?.all || normalizeCutEffect(null);
}

/** The effect at the cut before this piece: its own choice, or every cut's. */
export function getCutEffectBefore(segmentId) {
  return cutEffectFor(appState.cutEffects, segmentId);
}

/** Whether this piece's cut has a choice of its own (rather than following every cut). */
export function hasOwnCutEffect(segmentId) {
  return !!normalizeCutEffects(appState.cutEffects)?.bySegment?.[segmentId];
}

/**
 * Sets the effect for every cut (`segmentId` null) or for the cut before one
 * piece. `fields` ({ type, duration }) merge into what is there. Choosing for
 * every cut leaves a cut's own choice alone.
 */
export function setCutEffect(segmentId, fields, { recordHistory = true } = {}) {
  const fx = normalizeCutEffects(appState.cutEffects) || { all: null, bySegment: {} };
  const next = { all: fx.all, bySegment: { ...fx.bySegment } };
  // A Subject flash's settings (`fields.flash`) merge into what it has.
  const merged = (was) => ({ ...was, ...fields, ...(fields.flash ? { flash: { ...(was?.flash || {}), ...fields.flash } } : {}) });
  if (segmentId) next.bySegment[segmentId] = normalizeCutEffect(merged(cutEffectFor(fx, segmentId)));
  else next.all = normalizeCutEffect(merged(fx.all || {}));
  writeCutEffects(normalizeCutEffects(next), { recordHistory });
}

/**
 * Writes the cut effects — and, in the same step (one Undo), the sounds their
 * Subject flashes ask for (V2.9.37).
 */
function writeCutEffects(cutEffects, { recordHistory = true } = {}) {
  const sounds = flashSoundsFor(cutEffects);
  updateState({ cutEffects, ...(sounds ? { soundEvents: sounds } : {}) }, { recordHistory });
}

/**
 * The project's sound effects with each Subject flash's sound at its cut:
 * one per cut, moved when the cut moves, gone when the flash or its sound
 * is. A sound the creator changed (volume, trim) keeps the change. Null when
 * nothing would change.
 */
function flashSoundsFor(cutEffects, { force = false } = {}) {
  const segments = isUncut() && isPictureLinked() ? null : getPictureSegments();
  const wanted = segments ? cutFlashSounds(cutsWithEffects(segments, cutEffects, getSourceDuration() || Infinity)) : [];
  const all = appState.soundEvents || [];
  const had = new Map(all.filter((e) => e.source === 'cut-flash').map((e) => [e.eventKey, e]));
  if (!wanted.length && !had.size) return null;
  const placed = wanted.map((w) => {
    const old = had.get(w.eventKey);
    // The same sound as last time (V2.9.58: or its free stand-in, as "Sounds
    // from" still says), or one the creator changed by hand: kept, moved with its cut.
    if (old && (old.userModified || (!force && (old.basedOn || old.soundId) === w.soundId))) {
      return old.startTime === w.startTime && (old.userModified || old.duration === w.duration) ? old : { ...old, startTime: w.startTime, ...(old.userModified ? {} : { duration: w.duration }) };
    }
    return autoSoundEvent(w.soundId, w.startTime, { source: 'cut-flash', eventKey: w.eventKey, duration: w.duration });
  }).filter(Boolean);
  const next = [...all.filter((e) => e.source !== 'cut-flash'), ...placed].sort((a, b) => a.startTime - b.startTime);
  const same = next.length === all.length && next.every((e, i) => e === all[i]);
  return same ? null : next;
}

// Cuts move (trim, split, delete) or the choice changes any other way (Undo,
// Redo, a project opening): each flash's sound follows.
['videoEdits', 'pictureEdits', 'cutEffects'].forEach((key) => subscribe(key, () => {
  const sounds = flashSoundsFor(appState.cutEffects);
  if (sounds) updateState({ soundEvents: sounds }, { recordHistory: false });
}));

// "Sounds from" changed, or a free stand-in arrived: each flash's sound is made again.
onAutoSoundRefresh(() => {
  const sounds = flashSoundsFor(appState.cutEffects, { force: true });
  if (sounds) updateState({ soundEvents: sounds }, { recordHistory: false });
});

/** This piece's cut follows every cut's choice again. */
export function clearOwnCutEffect(segmentId) {
  const fx = normalizeCutEffects(appState.cutEffects);
  if (!fx?.bySegment?.[segmentId]) return;
  const bySegment = { ...fx.bySegment };
  delete bySegment[segmentId];
  writeCutEffects(normalizeCutEffects({ all: fx.all, bySegment }), {});
}

/**
 * "Apply to every cut" (V2.9.36), as CapCut does it: this cut's choice
 * becomes every cut's, and every cut's own choice is dropped, so the whole
 * video matches. One Undo puts the old choices back.
 */
export function applyCutEffectToEveryCut(segmentId) {
  const fx = normalizeCutEffects(appState.cutEffects);
  const chosen = cutEffectFor(fx, segmentId);
  writeCutEffects(normalizeCutEffects({ all: normalizeCutEffect(chosen), bySegment: {} }), {});
}

/**
 * The cuts, in timeline order: [{ segmentId, at, index }] — one per join
 * between two kept pieces (a gap is not a cut). `index` counts from 1.
 */
export function listCuts() {
  if (isUncut() && isPictureLinked()) return [];
  const segments = getPictureSegments();
  const out = [];
  for (let i = 1; i < segments.length; i++) {
    if (segments[i].blank || segments[i - 1].blank) continue;
    out.push({ segmentId: segments[i].id, at: segments[i].timelineStart, index: out.length + 1 });
  }
  return out;
}
