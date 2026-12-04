/**
 * THE COMPOSITION (shared/composition.js) — the canvas's shape and
 * background — and the video's own styling inside it (rounded corners,
 * border, shadow). The video's position/scale/rotation stay where they have
 * always lived, in videoTransform (src/store/transformStore.js), because they
 * keyframe; these don't.
 *
 * Both are null until the user changes them, which is every project made
 * before V1.5: null resolves to the defaults — the source video's own frame,
 * black, no decoration — i.e. exactly what those projects always rendered.
 *
 * Its own store, not editorStore, for the same reason as the layer stores:
 * "Reset Style" resets caption styling and must not reshape the canvas. Both
 * keys are part of the undoable document and the saved project.
 */
import { create } from 'zustand';

export const COMPOSITION_STORE_DEFAULTS = {
  composition: null,
  videoStyle: null,
  // V2.5.0 — the video's EDIT LIST (shared/timelineMap.js): which pieces of
  // the original, in which order. null = no edits, the whole video as it is.
  // Here, not in the transform store, so "Reset Style" never undoes a cut.
  videoEdits: null,
  // THE PICTURE'S OWN EDIT LIST (V2.9.24): null = the picture follows
  // videoEdits, which is then the SOUND's list (voice, words, captions). Set
  // once the picture is cut on its own — a piece deleted (its gap filled by a
  // scene while the voice plays on) or moved (b-roll from the same footage).
  // Always the same length as videoEdits (src/js/components/videoEditing.js).
  pictureEdits: null,
  // Effects at the video's own cuts (shared/cutEffects.js): every cut, or one.
  cutEffects: null,
  // The video piece selected on the timeline (src/js/components/videoEditing.js).
  // Editor UI only: not part of the document, never undo-tracked.
  selectedVideoSegmentId: null
};

export const COMPOSITION_DOCUMENT_KEYS = ['composition', 'videoStyle', 'videoEdits', 'pictureEdits', 'cutEffects'];

export const useCompositionStore = create(() => ({ ...COMPOSITION_STORE_DEFAULTS }));
