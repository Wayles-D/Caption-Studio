/**
 * The Media panel's place on screen (V2.9.26, src/components/MediaPanel.jsx):
 * which side of the video it sits on, whether the person folded it away, and
 * which kind it shows — a viewer preference kept on this device (like the
 * light / dark mode), not part of any project. `autoFolded` is the panel
 * folding ITSELF when the canvas needs the room; it is never remembered.
 */
import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { safeStorage } from './safeStorage.js';

// Storage can be blocked (private mode, site data off): the panel then simply
// opens on the left, unfolded, each time.

export const MEDIA_PANEL_WIDTH = 316;
export const MEDIA_RAIL_WIDTH = 52;
/** The space round a sidebar card: from the header, the timeline and the screen's edge (V2.9.26). */
export const PANEL_GAP = 10;

export const useMediaPanelStore = create(persist(
  (set) => ({
    side: 'left',
    folded: false,
    filter: 'all',
    autoFolded: false,
    swapSide: () => set((s) => ({ side: s.side === 'left' ? 'right' : 'left' })),
    // The person's own fold or unfold wins over the automatic one.
    setFolded: (folded) => set({ folded, autoFolded: false }),
    setAutoFolded: (autoFolded) => set({ autoFolded }),
    setFilter: (filter) => set({ filter })
  }),
  { name: 'bhynd-media-panel', storage: safeStorage, partialize: (s) => ({ side: s.side, folded: s.folded, filter: s.filter }) }
));
