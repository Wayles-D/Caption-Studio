/**
 * How the Colour panel is laid out for this person (V2.9.33): the open tab,
 * the curve channel and colour range being edited, and the draft name of a
 * look being saved (kept so a refresh never loses it; it expires after 30
 * days and is cleared on save or Cancel). The grade itself is in the project.
 */
import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { safeStorage } from './safeStorage.js';

export const GRADE_TABS = ['basic', 'wheels', 'curves', 'colours', 'lut'];
export const GRADE_TAB_LABELS = { basic: 'Basic', wheels: 'Wheels', curves: 'Curves', colours: 'Colours', lut: 'LUT' };
const DRAFT_DAYS = 30;

export const useGradeView = create(persist(
  (set) => ({
    tab: 'basic',
    curveChannel: 'master',
    hslRange: 'orange',
    lookDraft: null, // { name, savedAt } while "Save as my look" is open
    // Whether a selected part is coloured on its own (V2.9.60): null = as it
    // is (its own colour if it has one). Not kept: it belongs to this visit.
    partScope: null,
    // Which scope is drawn: levels, waveform or vectorscope (V2.9.60).
    scope: 'levels',
    setPartScope: (partScope) => set({ partScope }),
    setScope: (scope) => set({ scope: ['levels', 'waveform', 'vectorscope'].includes(scope) ? scope : 'levels' }),
    setTab: (tab) => set({ tab: GRADE_TABS.includes(tab) ? tab : 'basic' }),
    setCurveChannel: (curveChannel) => set({ curveChannel }),
    setHslRange: (hslRange) => set({ hslRange }),
    setLookDraft: (name) => set({ lookDraft: name === null ? null : { name, savedAt: Date.now() } })
  }),
  {
    name: 'bhynd-grade-view',
    storage: safeStorage,
    version: 1,
    partialize: ({ partScope, ...kept }) => kept,
    onRehydrateStorage: () => (state) => {
      const d = state?.lookDraft;
      if (d && !(Date.now() - (d.savedAt || 0) < DRAFT_DAYS * 86400000)) state.setLookDraft(null);
    }
  }
));
