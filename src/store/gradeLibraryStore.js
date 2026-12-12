/**
 * THE PERSON'S COLOUR LIBRARY (V2.9.33): their imported LUTs and saved looks,
 * kept on this device for every project (IndexedDB, see the library helpers
 * in projectPersistence.js — far too big for localStorage). Loaded once, the
 * first time the Colour panel opens.
 *
 *   lut:  { id, name, size, data, created }        data: encodeLutData()
 *   look: { id, name, grade, created }              grade: a whole grade
 */
import { create } from 'zustand';
import { listLibraryItems, putLibraryItem, deleteLibraryItem } from '../js/projectPersistence.js';

const newId = (prefix) => `${prefix}${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;

export const useGradeLibrary = create((set, get) => ({
  luts: [],
  looks: [],
  loaded: false,
  loading: null,

  load() {
    if (get().loaded || get().loading) return get().loading;
    const loading = Promise.all([listLibraryItems('lut'), listLibraryItems('look')])
      .then(([luts, looks]) => set({ luts, looks, loaded: true, loading: null }))
      .catch(() => set({ loaded: true, loading: null }));
    set({ loading });
    return loading;
  },

  /** Keeps an imported LUT; resolves with it (saved: false when the device refused to store it). */
  async addLut({ name, size, data }) {
    const item = { id: newId('lut'), name, size, data, created: Date.now() };
    const saved = await putLibraryItem('lut', item);
    set({ luts: [...get().luts, item] });
    return { ...item, saved };
  },
  async removeLut(id) {
    await deleteLibraryItem('lut', id);
    set({ luts: get().luts.filter((l) => l.id !== id) });
  },

  async addLook({ name, grade }) {
    const item = { id: newId('look'), name, grade, created: Date.now() };
    const saved = await putLibraryItem('look', item);
    set({ looks: [...get().looks, item] });
    return { ...item, saved };
  },
  async removeLook(id) {
    await deleteLibraryItem('look', id);
    set({ looks: get().looks.filter((l) => l.id !== id) });
  }
}));
