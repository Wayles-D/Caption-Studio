/**
 * YOUR OWN STYLES in the editor (V2.9.59; what a style is: shared/userStyles.js).
 *
 *   saveUserStyle(name, parts)   the open project's look, kept on this device
 *   updateUserStyle(id)          a style takes the open project's look (same parts)
 *   renameUserStyle(id, name)
 *   deleteUserStyle(id)          never changes a project that used it
 *   applyUserStyle(id)           puts it on the open project: ONE Undo,
 *                                settings only
 *
 * Kept in the device library (deviceLibrary.js) with your motions and colour
 * looks.
 */
import { appState, updateState, asOneUndo } from '../state.js';
import { STYLE_DEFAULTS } from '../../store/editorStore.js';
import { deviceCollection } from '../deviceLibrary.js';
import { captureStyleParts, readUserStyle, cleanStyleName, sameStyleName, STYLE_PART_IDS } from '../../../shared/userStyles.js';
import { normalizeCutEffects } from '../../../shared/cutEffects.js';
import { normalizeGrade } from '../../../shared/grade.js';
import { withoutGradeKeyframes } from '../../../shared/gradeTimeline.js';
import { captionRegroupFor } from './captionEvents.js';
import { withoutOwnMotion, setMotionSounds } from './autoMotion.js';
import { setSoundSource } from './audioTimeline.js';
import { useFavourites } from '../../store/favouritesStore.js';

/** The project's caption settings: what a style's captions part may hold. */
export const CAPTION_KEYS = Object.keys(STYLE_DEFAULTS);

const read = (raw) => {
  const out = readUserStyle(raw, CAPTION_KEYS);
  return out ? { ...out.style, missing: out.missing } : null;
};
export const userStyles = deviceCollection('style', read);

export const listUserStyles = () => userStyles.list();
export const getUserStyle = (id) => listUserStyles().find((s) => s.id === id) || null;
export const findUserStyleByName = (name) => listUserStyles().find((s) => sameStyleName(s.name, name)) || null;

/** What is kept on the device: the style without this visit's notes. */
// eslint-disable-next-line no-unused-vars
const stored = ({ missing, ...rest }) => rest;

/** The parts the open project would give a style (for the save form's ticks). */
export const currentStyleParts = (include = STYLE_PART_IDS) => captureStyleParts(appState, CAPTION_KEYS, include);

/**
 * Keeps the open project's look as a style called `name`, with the `include`d
 * parts. A name already in use replaces that style. Resolves to
 * { style, stored, replaced }, or null with no name or no part.
 */
export async function saveUserStyle(name, include = STYLE_PART_IDS) {
  const clean = cleanStyleName(name);
  const parts = STYLE_PART_IDS.filter((p) => include.includes(p));
  if (!clean || !parts.length) return null;
  const old = findUserStyleByName(clean);
  const now = Date.now();
  const style = read({
    id: old?.id || `sty_${now.toString(36)}${Math.random().toString(36).slice(2, 6)}`,
    name: clean,
    created: old?.created || now,
    updated: now,
    base: { template: appState.captionTemplate || null },
    parts: currentStyleParts(parts)
  });
  if (!style) return null;
  const kept = await userStyles.put(stored(style));
  // The project now wears it: its card shows as chosen.
  updateState({ myStyle: style.id, editStyle: null }, { recordHistory: false });
  return { style, stored: kept, replaced: !!old };
}

/** The style takes the open project's look, for the parts it already had. */
export async function updateUserStyle(id) {
  const style = getUserStyle(id);
  if (!style) return null;
  return saveUserStyle(style.name, Object.keys(style.parts));
}

/** Resolves to { ok } or { ok: false, problem } in plain words. */
export async function renameUserStyle(id, name) {
  const style = getUserStyle(id);
  const clean = cleanStyleName(name);
  if (!style) return { ok: false, problem: 'That style is not on this device any more.' };
  if (!clean) return { ok: false, problem: 'Give the style a name.' };
  const other = findUserStyleByName(clean);
  if (other && other.id !== id) return { ok: false, problem: `You already have a style called "${other.name}". Choose another name.` };
  const kept = await userStyles.put(stored({ ...style, name: clean, updated: Date.now() }));
  return { ok: true, stored: kept };
}

export async function deleteUserStyle(id) {
  await userStyles.remove(id);
  useFavourites.getState().forget('my-style', id);
  if (appState.myStyle === id) updateState({ myStyle: null }, { recordHistory: false });
}

/**
 * Puts style `id` on the open project, in ONE Undo. Only settings change:
 * the words, their timing, layers, and sounds edited by hand stay. Each
 * caption's own motion goes, as with any template, so the style is what every
 * caption shows. Returns { ok, missing } (what this device could not apply,
 * in plain words) or null when there is no such style.
 */
export function applyUserStyle(id) {
  const style = getUserStyle(id);
  if (!style) return null;
  const { captions, sounds, cuts } = style.parts;
  asOneUndo(() => {
    const updates = { myStyle: style.id, editStyle: null };
    if (captions) {
      const regroup = captionRegroupFor(captions.animationMode ?? appState.animationMode) || {};
      Object.assign(updates, captions, regroup, {
        captionTemplate: style.base.template,
        captionTransforms: withoutOwnMotion(regroup.captionTransforms || appState.captionTransforms)
      });
    }
    if (sounds) {
      ['soundsWithMotion', 'gentleSounds', 'motionWhoosh'].forEach((k) => { if (k in sounds) updates[k] = sounds[k]; });
    }
    if (cuts) {
      // Every cut takes the style's; a cut dressed on its own keeps its own.
      updates.cutEffects = normalizeCutEffects({ all: cuts.cut, bySegment: normalizeCutEffects(appState.cutEffects)?.bySegment });
      updates.cameraMove = cuts.cameraMove;
      updates.cameraStrength = cuts.cameraStrength;
    }
    if ('colour' in style.parts) {
      // The style's colour is the whole video's: colour keyframes go (V2.9.60); a part coloured on its own keeps its own.
      const next = withoutGradeKeyframes(appState.videoTransform || {});
      if (style.parts.colour) next.grade = normalizeGrade(style.parts.colour);
      else delete next.grade;
      updates.videoTransform = next;
    }
    updateState(updates);
    // The motion sounds, placed again from the look it now has.
    if (captions || sounds) setMotionSounds({}, { recordHistory: false });
    if (sounds?.soundSource) setSoundSource(sounds.soundSource);
  });
  return { ok: true, missing: style.missing || [] };
}

/** The sentence a toast says after a style was applied. */
export function appliedMessage(style, result) {
  if (!result) return 'That style is not on this device any more.';
  return result.missing.length
    ? `"${style.name}" applied, without ${result.missing.join(' and ')}, which this device does not have.`
    : `"${style.name}" applied to the whole video. Undo puts your previous look back.`;
}
