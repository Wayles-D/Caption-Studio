/**
 * The "Moves with the sound" card's choices (V2.9.63): what moves, with the
 * beats or the loudness, how strong, how quickly it settles, how smooth.
 * Kept on this device so the card opens as it was left.
 */
import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { safeStorage } from './safeStorage.js';
import { SOUND_TARGETS } from '../../shared/motionStudio/soundMotion.js';

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, Number(v)));

export const useSoundMotionChoice = create(persist(
  (set) => ({
    path: 'transform.scale',
    mode: 'beats',
    amount: 0.4,
    settle: 0.25,
    smooth: 0.5,
    setPath: (path) => set({ path: SOUND_TARGETS.some((x) => x.path === path) ? path : 'transform.scale' }),
    setMode: (mode) => set({ mode: ['loudness', 'voice'].includes(mode) ? mode : 'beats' }),
    setAmount: (amount) => set({ amount: clamp(amount, 0, 1) }),
    setSettle: (settle) => set({ settle: clamp(settle, 0.05, 2) }),
    setSmooth: (smooth) => set({ smooth: clamp(smooth, 0, 1) })
  }),
  { name: 'bhynd-sound-motion-choice', storage: safeStorage, version: 1 }
));
