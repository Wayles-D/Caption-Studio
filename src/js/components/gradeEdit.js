/**
 * WRITING THE VIDEO'S COLOUR GRADE (V2.9.33). The grade lives at
 * appState.videoTransform.grade (shared/grade.js), so it rides along with
 * Undo, the saved project, the export and the render cache. Every write here
 * keeps the rest of the video's transform as it is.
 *
 * WHERE A CHANGE GOES (V2.9.60, shared/gradeTimeline.js), decided once here
 * for every control in the Colour panel:
 *   - a selected part coloured on its own: that part's grade;
 *   - else, once the video has colour keyframes: the keyframe at the
 *     playhead (made there if there is none — the Video chip's auto-key);
 *   - else: the whole video's grade, as before.
 */
import { appState, subscribe, updateState } from '../state.js';
import { normalizeGrade, isNeutralGrade, defaultGrade } from '../../../shared/grade.js';
import { upsertKeyframeEntry, findKeyframeEntryNear } from '../../../shared/keyframes.js';
import {
  GRADE_PROPERTY, gradeKeysOf, hasGradeKeys, gradeParamsAt, wholeGradeStateAt
} from '../../../shared/gradeTimeline.js';
import { getTimelineTime, getPictureSegments, seekTimeline } from '../timelineClock.js';
import { useGradeView } from '../../store/gradeViewStore.js';

const vt = () => appState.videoTransform || {};

// A new part selected starts as it is (its own colour if it has one).
subscribe('selectedVideoSegmentId', () => { if (useGradeView.getState().partScope !== null) useGradeView.getState().setPartScope(null); });

/** The selected piece of the picture, when the video has more than one. */
export function selectedPart() {
  const id = appState.selectedVideoSegmentId;
  const segments = getPictureSegments();
  if (!id || !Array.isArray(segments) || segments.length < 2) return null;
  return segments.find((s) => s.id === id && !s.blank) || null;
}

export const partHasOwnGrade = (id) => !!vt().gradeParts?.[id];

/** Where the controls read and write: { kind: 'part', id } | { kind: 'keys' } | { kind: 'whole' }. */
export function gradeTarget() {
  const part = selectedPart();
  if (part) {
    const chosen = useGradeView.getState().partScope;
    if (chosen === true || (chosen === null && partHasOwnGrade(part.id))) return { kind: 'part', id: part.id };
  }
  return hasGradeKeys(vt()) ? { kind: 'keys' } : { kind: 'whole' };
}

let memo = { vt: undefined, key: '', grade: null };
/**
 * The grade the controls show (null: as shot). Stable between changes, so it
 * is a safe external-store snapshot; between two colour keyframes it is the
 * two mixed (gradeTimeline.js mixGradeParams), the start of a new keyframe.
 */
export function storedGrade() {
  const target = gradeTarget();
  const transform = vt();
  const t = Math.round(getTimelineTime() * 100) / 100;
  const key = target.kind === 'part' ? `part:${target.id}` : target.kind === 'keys' ? `keys:${t}` : 'whole';
  if (memo.vt === transform && memo.key === key) return memo.grade;
  let grade;
  if (target.kind === 'part') grade = transform.gradeParts?.[target.id] || null;
  else if (target.kind === 'keys') {
    const entry = findKeyframeEntryNear(transform.keyframes, getTimelineTime());
    grade = entry?.values?.[GRADE_PROPERTY] || gradeParamsAt(transform, getTimelineTime());
  } else grade = transform.grade || null;
  memo = { vt: transform, key, grade };
  return grade;
}

/** The grade, complete (every field present), for showing in controls. */
export const editableGrade = () => normalizeGrade(storedGrade());

/**
 * Re-reads when the grade, the selected part or its scope change. (The
 * playhead is followed by the panel itself, only while there are keyframes.)
 */
export function subscribeGrade(onChange) {
  const stops = [subscribe('videoTransform', onChange), subscribe('selectedVideoSegmentId', onChange), subscribe('pictureEdits', onChange), subscribe('videoEdits', onChange)];
  const stopView = useGradeView.subscribe((s, prev) => { if (s.partScope !== prev.partScope) onChange(); });
  return () => { stops.forEach((stop) => typeof stop === 'function' && stop()); stopView(); };
}

/** Stores `grade` where the controls write (null or a neutral grade removes the whole video's). */
export function writeGrade(grade, { recordHistory = true } = {}) {
  const existing = vt();
  const next = { ...existing };
  const target = gradeTarget();
  if (target.kind === 'part') {
    next.gradeParts = { ...(existing.gradeParts || {}), [target.id]: normalizeGrade(grade || defaultGrade()) };
  } else if (target.kind === 'keys') {
    next.keyframes = upsertKeyframeEntry(existing.keyframes, getTimelineTime(), { [GRADE_PROPERTY]: normalizeGrade(grade || defaultGrade()) });
  } else if (!grade || (!grade.lut && isNeutralGrade({ ...grade, amount: 100 }))) {
    // Only a grade that changes nothing even at full strength is dropped: one
    // turned down to 0%, or with a LUT at 0%, is kept so it can come back up.
    delete next.grade;
  } else next.grade = normalizeGrade(grade);
  updateState({ videoTransform: next }, { recordHistory });
}

/** Changes part of the grade: `change(draft)` edits a complete copy in place. */
export function editGrade(change, opts) {
  const draft = structuredClone(editableGrade());
  change(draft);
  // The look it started from stays named, so the gallery still shows where it began.
  writeGrade(draft, opts);
}

/**
 * Starts from a look (built in, or one of the person's own): its light,
 * colour, wheels, curves and colours replace the current ones; the person's
 * LUT and the overall strength stay.
 */
export function applyLook(lookGrade, lookId) {
  const current = editableGrade();
  const next = normalizeGrade(lookGrade || defaultGrade());
  next.look = lookId || null;
  next.amount = current.amount;
  // A saved look that carries its own LUT brings it; otherwise the current LUT stays.
  if (!lookGrade?.lut) next.lut = current.lut;
  writeGrade(next);
}

/** Back to as shot, LUT and all (at this keyframe, or for this part, when that is where changes go). */
export const resetGrade = () => writeGrade(null);

// ── Colour keyframes (V2.9.60) ───────────────────────────────────────────

/** The colour keyframes' times, in order. */
export const gradeKeyTimes = () => gradeKeysOf(vt()).map((k) => k.t);

/** Whether a colour keyframe is at the playhead. */
export function gradeKeyAtPlayhead() {
  const entry = findKeyframeEntryNear(vt().keyframes, getTimelineTime());
  return !!entry?.values?.[GRADE_PROPERTY];
}

/**
 * A colour keyframe at the playhead, holding what is seen there. The first
 * one starts the timeline from the whole video's grade, so nothing changes
 * until the colour is changed somewhere else.
 */
export function addGradeKeyAtPlayhead() {
  const existing = vt();
  const t = getTimelineTime();
  const grade = hasGradeKeys(existing) ? gradeParamsAt(existing, t) : normalizeGrade(existing.grade || defaultGrade());
  updateState({ videoTransform: { ...existing, keyframes: upsertKeyframeEntry(existing.keyframes, t, { [GRADE_PROPERTY]: grade }) } });
}

/** Takes the colour out of the keyframes at `times` (their other values stay); the last one gone leaves its look on the whole video. */
function withoutGradeKeys(existing, times) {
  const near = (t) => times.some((x) => Math.abs(x - t) < 1e-3);
  const keyframes = (existing.keyframes || [])
    .map((k) => {
      if (!k?.values?.[GRADE_PROPERTY] || !near(k.t)) return k;
      const values = { ...k.values };
      delete values[GRADE_PROPERTY];
      return Object.keys(values).length ? { ...k, values } : null;
    })
    .filter(Boolean);
  const next = { ...existing, keyframes };
  if (!keyframes.length) delete next.keyframes;
  return next;
}

/** Removes the colour keyframe at the playhead. */
export function removeGradeKeyAtPlayhead() {
  const existing = vt();
  const entry = findKeyframeEntryNear(existing.keyframes, getTimelineTime());
  if (!entry?.values?.[GRADE_PROPERTY]) return;
  const next = withoutGradeKeys(existing, [entry.t]);
  // The last one: its colour stays, on the whole video.
  if (!hasGradeKeys(next)) {
    const kept = entry.values[GRADE_PROPERTY];
    if (isNeutralGrade(kept)) delete next.grade; else next.grade = normalizeGrade(kept);
  }
  updateState({ videoTransform: next });
}

/** Removes every colour keyframe; the colour seen at the playhead stays, on the whole video. */
export function clearGradeKeys() {
  const existing = vt();
  if (!hasGradeKeys(existing)) return;
  const state = wholeGradeStateAt(existing, getTimelineTime());
  const kept = state.b ? gradeParamsAt(existing, getTimelineTime()) : normalizeGrade(state.a || defaultGrade());
  const next = withoutGradeKeys(existing, gradeKeyTimes());
  if (isNeutralGrade(kept)) delete next.grade; else next.grade = kept;
  updateState({ videoTransform: next });
}

/** Moves the playhead to the previous (-1) or next (+1) colour keyframe; false when there is none. */
export function goToGradeKey(direction) {
  const now = getTimelineTime();
  const times = gradeKeyTimes();
  const to = direction < 0 ? [...times].reverse().find((t) => t < now - 1e-3) : times.find((t) => t > now + 1e-3);
  if (to == null) return false;
  seekTimeline(to);
  return true;
}

// ── A part's own colour (V2.9.60) ────────────────────────────────────────

/** The part follows the whole video again. */
export function clearPartGrade(id) {
  const existing = vt();
  if (!existing.gradeParts?.[id]) return;
  const parts = { ...existing.gradeParts };
  delete parts[id];
  const next = { ...existing, gradeParts: parts };
  if (!Object.keys(parts).length) delete next.gradeParts;
  updateState({ videoTransform: next });
  useGradeView.getState().setPartScope(false);
}

/** Every part with its own colour (for the "N parts" note). */
export const partsWithOwnGrade = () => Object.keys(vt().gradeParts || {}).filter((id) => (getPictureSegments() || []).some((s) => s.id === id));
