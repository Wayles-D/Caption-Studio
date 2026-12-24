/**
 * The Dream / flashback card's choices (V2.9.61): which look and, with no
 * piece selected, how long from the playhead. Kept on this device so the
 * card opens as it was left.
 */
import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { safeStorage } from './safeStorage.js';

export const DREAM_LENGTHS = [2, 3, 5];

export const useDreamChoice = create(persist(
  (set) => ({
    lookId: 'mono',
    seconds: 3,
    setLook: (lookId) => set({ lookId: lookId === 'faded' ? 'faded' : 'mono' }),
    setSeconds: (seconds) => set({ seconds: DREAM_LENGTHS.includes(seconds) ? seconds : 3 })
  }),
  { name: 'bhynd-dream-choice', storage: safeStorage, version: 1 }
));
