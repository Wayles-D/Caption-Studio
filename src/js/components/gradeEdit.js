/**
 * WRITING THE VIDEO'S COLOUR GRADE (V2.9.33). The grade lives at
 * appState.videoTransform.grade (shared/grade.js), so it rides along with
 * Undo, the saved project, the export and the render cache. Every write here
 * keeps the rest of the video's transform as it is.
 */
import { appState, subscribe, updateState } from '../state.js';
import { normalizeGrade, isNeutralGrade, defaultGrade } from '../../../shared/grade.js';

/** The grade as stored (null: as shot). Stable between changes, so it is a safe external-store snapshot. */
export const storedGrade = () => appState.videoTransform?.grade || null;

/** The grade, complete (every field present), for showing in controls. */
export const editableGrade = () => normalizeGrade(storedGrade());

export const subscribeGrade = (onChange) => subscribe('videoTransform', onChange);

/** Stores `grade` (null or a neutral grade removes it). */
export function writeGrade(grade, { recordHistory = true } = {}) {
  const existing = appState.videoTransform || {};
  const next = { ...existing };
  // Only a grade that changes nothing even at full strength is dropped: one
  // turned down to 0%, or with a LUT at 0%, is kept so it can come back up.
  if (!grade || (!grade.lut && isNeutralGrade({ ...grade, amount: 100 }))) delete next.grade;
  else next.grade = normalizeGrade(grade);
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

/** Back to as shot, LUT and all. */
export const resetGrade = () => writeGrade(null);
