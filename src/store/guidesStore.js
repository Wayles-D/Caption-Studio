/**
 * WHICH COMPOSITION GUIDES ARE SHOWN, AND SNAPPING (V2.9.42) — an editor
 * preference, kept in this browser (localStorage), never part of a project,
 * never in Undo, never exported. `active` is the line(s) a drag is snapped to
 * right now (canvasTransform.js), drawn by CompositionGuides.jsx.
 */
import { create } from 'zustand';
import { persist, createJSONStorage } from 'zustand/middleware';

const NONE = { x: [], y: [] };

export const useGuidesStore = create(persist(
  (set, get) => ({
    centre: false,
    thirds: false,
    safe: false,
    grid: false,
    snap: true,
    active: NONE,
    toggle: (key) => set({ [key]: !get()[key] }),
    /** The lines snapped to now (only written when they change). */
    setActive: (guides) => {
      const a = get().active;
      const next = guides && (guides.x.length || guides.y.length) ? guides : NONE;
      if (a.x.join() === next.x.join() && a.y.join() === next.y.join()) return;
      set({ active: next });
    }
  }),
  {
    name: 'bhynd-guides',
    version: 1,
    storage: createJSONStorage(() => {
      try { return window.localStorage; } catch { return undefined; }
    }),
    partialize: ({ centre, thirds, safe, grid, snap }) => ({ centre, thirds, safe, grid, snap })
  }
));
