/**
 * MOTION STUDIO PAGE (V2.9.33) — which motion the page is open on, and the
 * page's own view settings. The open motion mirrors the address
 * (`?studio=<motion id>`, src/js/motionStudioRoute.js), which is the one
 * thing that decides it; the store only lets React follow it.
 *
 * The view settings (timeline zoom and height, the phone tab, looping) are
 * kept between visits: they are how a person likes the page laid out, not
 * part of the project.
 */
import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { safeStorage } from './safeStorage.js';

export const STUDIO_ZOOM = { min: 40, max: 900, initial: 160 }; // pixels per second
export const STUDIO_TIMELINE_HEIGHT = { min: 160, max: 560, initial: 260 };
export const STUDIO_TABS = ['moments', 'parts', 'settings', 'keyframes', 'code', 'ai'];
export const STUDIO_LEFT_TABS = ['parts', 'ai', 'code'];

// keyClip: keyframes copied on the page's timeline; partClip: parts copied (V2.9.118); many: a tap adds a part to the
// picked ones, for a screen with no Shift key; dock: Moments or Timeline, as last chosen for a motion (V2.9.135). This session only.
export const useMotionStudioStore = create(() => ({ layerId: null, keyClip: null, partClip: null, many: false, dock: null }));

export const useMotionStudioView = create(persist(
  (set) => ({
    zoom: STUDIO_ZOOM.initial,
    timelineHeight: STUDIO_TIMELINE_HEIGHT.initial,
    tab: 'parts',
    loop: true,
    leftTab: 'parts',
    // The timeline shows its keyframes as rows, or one setting as a curve (V2.9.118).
    curves: false,
    setCurves: (curves) => set({ curves: !!curves }),
    setZoom: (zoom) => set({ zoom: Math.round(Math.max(STUDIO_ZOOM.min, Math.min(STUDIO_ZOOM.max, zoom))) }),
    setTimelineHeight: (h) => set({ timelineHeight: Math.round(Math.max(STUDIO_TIMELINE_HEIGHT.min, Math.min(STUDIO_TIMELINE_HEIGHT.max, h))) }),
    setTab: (tab) => set(STUDIO_TABS.includes(tab) ? { tab, ...(STUDIO_LEFT_TABS.includes(tab) ? { leftTab: tab } : {}) } : {}),
    setLoop: (loop) => set({ loop: !!loop }),
    // The page's left column (desktop) and the phone's tab follow each other.
    setLeftTab: (leftTab) => set(STUDIO_LEFT_TABS.includes(leftTab) ? { leftTab, tab: leftTab } : {})
  }),
  { name: 'bhynd-motion-studio-view', version: 1, storage: safeStorage }
));
