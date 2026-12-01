/**
 * SEVERAL OBJECTS SELECTED AT ONCE (V2.9.8) — captions, text, pictures,
 * shapes and list cards, picked with Shift/Ctrl-click or a drag box on the
 * video, or a group clicked. Each is a ref "type:id" (see
 * src/js/components/objectGroups.js). UI state, not part of Undo or the
 * project. With fewer than two refs there is no multi-selection; the ordinary
 * single selection is in charge.
 */
import { create } from 'zustand';

export const useMultiSelectStore = create((set) => ({
  refs: [],
  setRefs: (refs) => set({ refs: [...new Set(refs)] }),
  toggleRefs: (refs) => set((s) => {
    const on = refs.every((r) => s.refs.includes(r));
    return { refs: on ? s.refs.filter((r) => !refs.includes(r)) : [...new Set([...s.refs, ...refs])] };
  }),
  clear: () => set((s) => (s.refs.length ? { refs: [] } : s))
}));

/** The refs when two or more are selected, else none. */
export const multiRefs = () => {
  const { refs } = useMultiSelectStore.getState();
  return refs.length >= 2 ? refs : [];
};
