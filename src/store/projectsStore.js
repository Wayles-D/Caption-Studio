/**
 * THE PROJECT LIBRARY, for React (V2.8.0): the home screen's list and the
 * open project's name in the toolbar. The library itself lives in IndexedDB
 * (src/js/projectPersistence.js); this keeps what is on screen in step with
 * it, so a rename on a card or in the toolbar shows everywhere at once.
 */
import { create } from 'zustand';
import {
  listProjects, getProjectCard, renameProject, duplicateProject,
  trashProject, untrashProject, purgeProject, currentProjectId, NAME_MAX
} from '../js/projectPersistence.js';

const clean = (name) => String(name || '').trim().slice(0, NAME_MAX);

export const useProjectsStore = create((set, get) => ({
  projects: [],
  loaded: false,
  // The open project's name, for the toolbar (null on the home screen).
  openName: null,

  async load({ purgeTrashed = false } = {}) {
    const projects = await listProjects({ purgeTrashed });
    set({ projects, loaded: true });
  },

  async loadOpenName() {
    const card = await getProjectCard(currentProjectId());
    set({ openName: card?.name ?? null });
  },

  async rename(id, name) {
    const next = clean(name);
    if (!next) return;
    set((s) => ({
      projects: s.projects.map((p) => (p.id === id ? { ...p, name: next } : p)),
      openName: id === currentProjectId() ? next : s.openName
    }));
    await renameProject(id, next);
  },

  async duplicate(id) {
    const copy = await duplicateProject(id);
    if (copy) set((s) => ({ projects: [copy, ...s.projects] }));
    return copy;
  },

  /** Hides a project at once; `restore` brings it back, `purge` makes it final. */
  async trash(id) {
    const card = get().projects.find((p) => p.id === id);
    set((s) => ({ projects: s.projects.filter((p) => p.id !== id) }));
    await trashProject(id);
    return card;
  },
  async restore(card) {
    if (!card) return;
    await untrashProject(card.id);
    set((s) => ({ projects: [...s.projects, card].sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0)) }));
  },
  purge: (id) => purgeProject(id)
}));
