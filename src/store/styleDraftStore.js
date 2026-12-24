/**
 * The "Save this as my style" form, kept as it is typed (V2.9.59): a refresh
 * or a lost connection never loses it. Nothing in it is sensitive. Cleared
 * when the style is saved or the form is closed; forgotten after 30 days.
 */
import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { safeStorage } from './safeStorage.js';
import { STYLE_PART_IDS } from '../../shared/userStyles.js';

const EXPIRES_MS = 30 * 24 * 60 * 60 * 1000;
const EMPTY = { open: false, name: '', include: STYLE_PART_IDS, savedAt: 0 };

export const useStyleDraft = create(persist(
  (set) => ({
    ...EMPTY,
    change: (patch) => set({ ...patch, savedAt: Date.now() }),
    clear: () => set({ ...EMPTY })
  }),
  {
    name: 'bhynd-style-draft', version: 1, storage: safeStorage,
    partialize: ({ open, name, include, savedAt }) => ({ open, name, include, savedAt }),
    // An old draft is not brought back; a damaged one starts empty.
    merge: (saved, current) => {
      const fresh = saved && Date.now() - (Number(saved.savedAt) || 0) < EXPIRES_MS;
      if (!fresh) return current;
      return {
        ...current,
        open: !!saved.open,
        name: typeof saved.name === 'string' ? saved.name : '',
        include: Array.isArray(saved.include) ? saved.include.filter((p) => STYLE_PART_IDS.includes(p)) : STYLE_PART_IDS,
        savedAt: saved.savedAt
      };
    }
  }
));
