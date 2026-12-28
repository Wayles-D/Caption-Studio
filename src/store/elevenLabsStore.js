/**
 * THE PERSON'S ELEVENLABS ACCOUNT (V2.9.88). Its key is kept like a password:
 * only while the tab is open, unless they tick "Remember on this device",
 * which keeps it in this browser alone. It is never in a project, never in an
 * undo step and never sent to BHYND's server.
 */
import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { safeStorage } from './safeStorage.js';
import { SAY_AS_FIRST } from '../../shared/elevenLabs.js';

const NOT_CONNECTED = { connected: false, voices: [], models: [], credits: null };

export const useElevenLabsStore = create(persist(
  (set) => ({
    key: '',
    remember: false,
    voiceId: '',
    modelId: '',
    speed: 1,
    steady: false, // one even tone from start to end
    sayAs: SAY_AS_FIRST, // names said another way than written: [{ word, say }]
    ...NOT_CONNECTED, // what the key opened, this visit
    set: (patch) => set(patch),
    forget: () => set({ key: '', remember: false, ...NOT_CONNECTED })
  }),
  {
    name: 'bhynd-elevenlabs',
    version: 1,
    storage: safeStorage,
    partialize: (s) => ({ remember: s.remember, voiceId: s.voiceId, modelId: s.modelId, speed: s.speed, steady: s.steady, sayAs: s.sayAs, ...(s.remember ? { key: s.key } : {}) })
  }
));
