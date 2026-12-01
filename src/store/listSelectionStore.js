/**
 * WHICH LIST, AND WHICH OF ITS CARDS, ARE SELECTED (V2.9.5) — editor UI
 * state, never part of the project or of Undo. Set from the Lists lane on
 * the timeline (a list's clip, or one card's mark), from a card tapped on the
 * video, and from the List panel's own card checkboxes; read by the List
 * panel (which list it shows, which cards "Selected cards" changes) and by
 * the Delete button.
 */
import { create } from 'zustand';

export const useListSelectionStore = create((set, get) => ({
  listId: null,
  itemIds: [],
  /** One list (its cards none, one, or several). */
  select: (listId, itemIds = []) => set({ listId, itemIds: [...new Set(itemIds)] }),
  /** A card in or out of the selection (the list's checkboxes). */
  toggleItem: (listId, itemId) => {
    const { listId: current, itemIds } = get();
    const base = current === listId ? itemIds : [];
    set({ listId, itemIds: base.includes(itemId) ? base.filter((x) => x !== itemId) : [...base, itemId] });
  },
  clear: () => set({ listId: null, itemIds: [] })
}));
