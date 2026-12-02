/**
 * CAPTIONS IN 3D (V2.9.18) — the write side of shared/captionGraphics.js's
 * drawCaptionWith3d. Every caption shares params.captionTransform3d; one
 * caption can have its own (its captionTransforms entry's transform3d), whose
 * tilts can be keyframed like its position — on the speech's own clock
 * (source time), as every caption keyframe is.
 *
 * Writes go through transform3dEdit.js, the path the Text, Image, Shape and
 * Canvas panels already share: a keyframed tilt is edited at the playhead.
 */
import { appState, updateState } from '../state.js';
import { captionOverrideKey } from '../../../shared/captionTransform.js';
import { normalizeTransform3d } from '../../../shared/transform3d.js';
import { getPropertyTrack } from '../../../shared/keyframes.js';
import { current3d, transform3dPatch } from './transform3dEdit.js';
import { getSourceTime } from '../timelineClock.js';

const entryOf = (eventId) => (eventId && appState.captionTransforms?.[captionOverrideKey(eventId)]) || {};

/** Whether caption `eventId` has 3D of its own (rather than every caption's). */
export function hasOwnCaption3d(eventId) {
  const entry = entryOf(eventId);
  return !!entry.transform3d || getPropertyTrack(entry.keyframes, 'rotateX').length > 0 || getPropertyTrack(entry.keyframes, 'rotateY').length > 0;
}

/** Whether caption `eventId`'s tilt is keyframed. */
export function isCaption3dKeyframed(eventId) {
  const entry = entryOf(eventId);
  return getPropertyTrack(entry.keyframes, 'rotateX').length > 0 || getPropertyTrack(entry.keyframes, 'rotateY').length > 0;
}

/** The 3D settings as shown now: one caption's own (tilts at the playhead), else every caption's. */
export function caption3dValue(eventId) {
  if (eventId && hasOwnCaption3d(eventId)) {
    const entry = entryOf(eventId);
    return current3d({ ...entry, transform3d: entry.transform3d || appState.captionTransform3d }, getSourceTime());
  }
  return normalizeTransform3d(appState.captionTransform3d);
}

/**
 * Changes 3D `fields` for every caption (`eventId` null) or for one. A
 * caption given its own 3D starts from every caption's.
 */
export function setCaption3d(eventId, fields, opts = {}) {
  // A drag passes recordHistory; anything else (a preset, a switch) is one Undo.
  const history = { recordHistory: opts.recordHistory ?? true };
  if (!eventId) {
    updateState({ captionTransform3d: normalizeTransform3d({ ...normalizeTransform3d(appState.captionTransform3d), ...fields }) }, history);
    return;
  }
  const key = captionOverrideKey(eventId);
  const entry = entryOf(eventId);
  const target = { ...entry, transform3d: entry.transform3d || normalizeTransform3d(appState.captionTransform3d) };
  const patch = transform3dPatch(target, fields, getSourceTime());
  updateState({ captionTransforms: { ...(appState.captionTransforms || {}), [key]: { ...entry, ...patch } } }, history);
}

/** Caption `eventId` back to every caption's 3D (its own settings and tilt keyframes removed). */
export function clearOwnCaption3d(eventId) {
  const key = captionOverrideKey(eventId);
  const entry = { ...entryOf(eventId) };
  delete entry.transform3d;
  if (Array.isArray(entry.keyframes)) {
    entry.keyframes = entry.keyframes
      .map((k) => {
        const values = { ...(k.values || {}) };
        delete values.rotateX;
        delete values.rotateY;
        return { ...k, values };
      })
      .filter((k) => Object.keys(k.values).length);
  }
  const map = { ...(appState.captionTransforms || {}) };
  if (Object.keys(entry).length) map[key] = entry;
  else delete map[key];
  updateState({ captionTransforms: map });
}

/** The Transform3DCard slider contract (one Undo per drag): snapshot and restore. */
export const CAPTION_3D_API = {
  get: () => JSON.parse(JSON.stringify({ captionTransform3d: appState.captionTransform3d ?? null, captionTransforms: appState.captionTransforms || {} })),
  update: (_id, snapshot, opts) => updateState(snapshot, opts)
};
