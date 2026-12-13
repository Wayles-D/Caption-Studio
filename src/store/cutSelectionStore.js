/**
 * THE CUT BEING EDITED in Transitions (V2.9.36). The timeline's join button
 * at a cut picks that cut (by the id of the piece that starts there, the key
 * shared/cutEffects.js stores a cut's own choice under); null = every cut.
 */
import { create } from 'zustand';

export const useCutSelectionStore = create((set) => ({
  segmentId: null,
  choose: (segmentId) => set({ segmentId: segmentId || null })
}));

/** Picks a cut and opens the Transitions tool on it (the timeline's join button). */
export function openCutTransition(segmentId) {
  useCutSelectionStore.getState().choose(segmentId);
  window.dispatchEvent(new CustomEvent('bhynd:open-tool', { detail: 'transitions' }));
}
