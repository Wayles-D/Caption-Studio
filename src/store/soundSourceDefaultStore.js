/**
 * WHERE NEW PROJECTS' AUTOMATIC SOUNDS COME FROM (V2.9.58): BHYND, the free
 * library or both (shared/soundSource.js) — a preference kept on this device,
 * not part of any project. Each project keeps its own choice; a new one starts
 * with this.
 */
import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { safeStorage } from './safeStorage.js';
import { DEFAULT_SOUND_SOURCE, DEFAULT_SOUND_SOURCE_STORAGE_KEY, soundSourceOf } from '../../shared/soundSource.js';

export const useSoundSourceDefault = create(persist(
  (set) => ({
    source: DEFAULT_SOUND_SOURCE,
    setSource: (source) => set({ source: soundSourceOf(source) })
  }),
  { name: DEFAULT_SOUND_SOURCE_STORAGE_KEY, storage: safeStorage, partialize: (s) => ({ source: s.source }) }
));

/** The source a new project starts with. */
export const defaultSoundSource = () => soundSourceOf(useSoundSourceDefault.getState().source);
