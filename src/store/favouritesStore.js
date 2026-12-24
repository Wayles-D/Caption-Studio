/**
 * FAVOURITES (V2.9.59): the cards a person starred — caption templates, edit
 * styles, their own styles, motions, transitions and colour looks — shown
 * first, in a Favourites row at the top of their panel. A preference kept on
 * this device (like the light / dark mode), never part of a project. Small
 * and needed on the first paint, so it lives in the app's persisted
 * localStorage stores rather than the device library.
 *
 * Each favourite is `${kind}:${id}`, e.g. 'template:spotlight', 'motion:entrance:pop'.
 */
import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { safeStorage } from './safeStorage.js';

export const favouriteKey = (kind, id) => `${kind}:${id}`;

export const useFavourites = create(persist(
  (set, get) => ({
    keys: [],
    toggle: (kind, id) => {
      const key = favouriteKey(kind, id);
      set({ keys: get().keys.includes(key) ? get().keys.filter((k) => k !== key) : [...get().keys, key] });
    },
    /** Drops favourites of `kind` whose id is no longer there (a deleted style). */
    forget: (kind, id) => set({ keys: get().keys.filter((k) => k !== favouriteKey(kind, id)) })
  }),
  { name: 'bhynd-favourites', version: 1, storage: safeStorage, partialize: (s) => ({ keys: s.keys }) }
));

/** Whether this card is starred. */
export const useIsFavourite = (kind, id) => useFavourites((s) => s.keys.includes(favouriteKey(kind, id)));

/** The starred ids of one kind, in the order they were starred. */
export function useFavouriteIds(kind) {
  const keys = useFavourites((s) => s.keys);
  const prefix = `${kind}:`;
  return keys.filter((k) => k.startsWith(prefix)).map((k) => k.slice(prefix.length));
}
