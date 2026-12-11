/**
 * DELETE THE SELECTION — one rule for the Delete key and the timeline's
 * Delete button (V2.8.7: on a phone there is no Delete key, so the button is
 * the only way to remove a clip added by mistake). Whatever is selected goes,
 * in this order:
 *
 *   a selected keyframe         (its diamond only shows on a selected object,
 *                                so the object is selected too — the keyframe
 *                                is the more specific intent)
 *   a piece of the video        (its picture, leaving a gap the voice plays
 *                               through; keepGap = Shift closes the gap, voice and all)
 *   an audio clip
 *   a text overlay / cinematic card
 *   a caption clip              (that caption only; the words stay)
 *   an image, a shape, an object effect
 *
 * Every removal is the module's own, so each is one Undo.
 */
import { appState } from '../state.js';
import * as keyframeEngine from './keyframeEngine.js';
import * as videoEditing from './videoEditing.js';
import * as videoSound from './videoSound.js';
import * as audioTimeline from './audioTimeline.js';
import * as textElements from './textElements.js';
import * as captionEvents from './captionEvents.js';
import * as imageLayers from './imageLayers.js';
import * as shapeLayers from './shapeLayers.js';
import * as graphicLayers from './graphicLayers.js';
import * as motionLayers from './motionLayers.js';
import * as objectEffects from './objectEffects.js';
import * as listCards from './listCards.js';
import { useListSelectionStore } from '../../store/listSelectionStore.js';
import { useMultiSelectStore, multiRefs } from '../../store/multiSelectStore.js';
import { deleteRefs } from './objectGroups.js';

// The selected keyframe (its time), kept here so the Delete button can see it.
let selectedKeyframeTime = null;
const listeners = new Set();
export const selectedKeyframe = () => selectedKeyframeTime;
export function setSelectedKeyframe(time) {
  if (time === selectedKeyframeTime) return;
  selectedKeyframeTime = time;
  listeners.forEach((fn) => fn());
}
/** Called whenever the keyframe selection changes. Returns the unsubscribe. */
export function onKeyframeSelection(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

/** What Delete would remove now, as a word for the button ("caption"), or null. */
export function deletableSelection() {
  if (selectedKeyframeTime != null) return 'keyframe';
  // Several objects selected on the video (V2.9.8) — all of them.
  if (multiRefs().length) return 'objects';
  if (appState.selectedVideoSegmentId) return 'video piece';
  // A part of the video's sound (V2.9.25): Delete silences it, Shift+Delete cuts it out.
  if (appState.selectedVideoSoundId) return 'video sound';
  if (appState.selectedAudioClipId) return 'sound';
  if (appState.selectedTextElementId) return 'text';
  if (appState.selectedCaptionEventId) return 'caption';
  if (appState.selectedImageLayerId) return 'image';
  if (appState.selectedShapeLayerId) return 'shape';
  if (appState.selectedGraphicLayerId) return 'graphic';
  if (appState.selectedMotionLayerId) return 'motion';
  if (appState.selectedObjectEffectId) return 'effect';
  // A list selected on its lane (V2.9.5) — the whole list.
  if (useListSelectionStore.getState().listId && listCards.getList(useListSelectionStore.getState().listId)) return 'list';
  return null;
}

/** Deletes whatever is selected (see the order above). Returns what was deleted, or null. */
export function deleteSelection({ keepGap = false } = {}) {
  const what = deletableSelection();
  if (what === 'keyframe') {
    keyframeEngine.deleteKeyframeAt(selectedKeyframeTime);
    setSelectedKeyframe(null);
  } else if (what === 'objects') {
    const refs = multiRefs();
    useMultiSelectStore.getState().clear();
    deleteRefs(refs);
  } else if (what === 'video piece') videoEditing.deleteSelectedVideoSegment({ closeGap: keepGap });
  else if (what === 'video sound') {
    const part = videoSound.getSelectedVideoSound();
    if (part && keepGap) videoEditing.removeTimelineStretch(part.start, part.end);
    else if (part) videoSound.toggleVideoSoundMuted(part.id);
  }
  else if (what === 'sound') audioTimeline.removeSelectedClip();
  else if (what === 'text') textElements.removeSelectedTextElement();
  else if (what === 'caption') captionEvents.removeSelectedCaptionEvent();
  else if (what === 'image') imageLayers.removeSelectedImageLayer();
  else if (what === 'shape') shapeLayers.removeSelectedShapeLayer();
  else if (what === 'graphic') graphicLayers.removeSelectedGraphicLayer();
  else if (what === 'motion') motionLayers.removeSelectedMotionLayer();
  else if (what === 'effect') objectEffects.removeSelectedObjectEffect();
  else if (what === 'list') { listCards.removeList(useListSelectionStore.getState().listId); useListSelectionStore.getState().clear(); }
  return what;
}
