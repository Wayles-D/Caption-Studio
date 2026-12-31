/**
 * Per-viewer workspace preferences — how this person likes the editor laid
 * out, not part of any project (so Undo and project restore never touch it).
 * Persisted to localStorage; blocked storage just means defaults each visit.
 */
import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { safeStorage } from './safeStorage.js';
import { cleanLanguage } from '../../shared/captionLanguages.js';


export const useWorkspaceStore = create(persist(
  (set) => ({
    // Which section of the tool dock is showing its tools.
    dockSection: 'Captions',
    setDockSection: (dockSection) => set({ dockSection }),
    // The last export size chosen ('hd' = 1080p, 'original'), preselected next time.
    exportSize: 'hd',
    setExportSize: (exportSize) => set({ exportSize: exportSize === 'original' ? 'original' : 'hd' }),
    // The export's sound (V2.9.73): 'off' = as mixed, 'social' = levelled to social media loudness.
    exportLoudness: 'off',
    setExportLoudness: (exportLoudness) => set({ exportLoudness: exportLoudness === 'social' ? 'social' : 'off' }),
    // The language spoken in the videos (V2.9.139, shared/captionLanguages.js); null = worked out from the sound.
    captionLanguage: null,
    setCaptionLanguage: (code) => set({ captionLanguage: cleanLanguage(code) }),
    // The projects home's order (V2.8.0): 'recent' | 'name' | 'created'.
    homeSort: 'recent',
    setHomeSort: (homeSort) => set({ homeSort }),
    // Projects as a grid of cards or a list of rows (V2.8.1).
    homeLayout: 'grid',
    setHomeLayout: (homeLayout) => set({ homeLayout: homeLayout === 'list' ? 'list' : 'grid' })
  }),
  { name: 'bhynd-workspace', storage: safeStorage, partialize: (s) => ({ dockSection: s.dockSection, exportSize: s.exportSize, exportLoudness: s.exportLoudness, captionLanguage: s.captionLanguage, homeSort: s.homeSort, homeLayout: s.homeLayout }) }
));
