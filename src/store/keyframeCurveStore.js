/**
 * THE KEYFRAME UNDER THE PLAYHEAD, for its curve (V2.9.41) — editor UI state,
 * never part of the project or of Undo. The timeline (timelinePanel.js) sets
 * it whenever the playhead lands on, or leaves, one of the selected thing's
 * keyframes; the curve button beside the "move keyframe" arrows
 * (KeyframeCurveButton.jsx) reads it.
 *
 *   at      the keyframe's time on its own clock (null: not on one)
 *   easing  its curve, the move INTO it from the keyframe before
 *   first   it is the first keyframe (nothing before it to move from)
 */
import { create } from 'zustand';

export const useKeyframeCurveStore = create((set, get) => ({
  at: null,
  easing: null,
  first: false,
  /** Only what changed is written, so the button re-renders only then. */
  show: (at, easing, first) => {
    const s = get();
    if (s.at === at && s.easing === easing && s.first === first) return;
    set({ at, easing, first });
  }
}));
