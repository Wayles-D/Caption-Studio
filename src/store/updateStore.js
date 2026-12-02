/**
 * A NEW VERSION WAITING (V2.9.19) — one place the update notice, the account
 * menu and the sidebar all read, so "an update is ready" can be seen and acted
 * on from any of them, not only from the notice.
 *
 *   available    a newer version is downloaded and waiting (the service worker's word)
 *   latest       which version that is (/version.json), when it can be told
 *   snoozedUntil "Later": the notice stays away until then (4 hours) — the
 *                version line keeps saying it, and the next time bhYnd is
 *                opened the notice is back
 *
 * PwaPrompts.jsx owns the service worker and hands its update step in
 * (`runUpdate`); everyone else just calls update().
 */
import { create } from 'zustand';
import { flushProjectSave } from '../js/projectPersistence.js';

export const SNOOZE_MS = 4 * 60 * 60 * 1000;

export const useUpdateStore = create((set, get) => ({
  available: false,
  latest: null,
  snoozedUntil: 0,
  runUpdate: null,

  /** "Later": the notice goes for a while; the version line still shows it. */
  snooze() {
    set({ snoozedUntil: Date.now() + SNOOZE_MS });
  },

  /** Saves the project, then loads the new version. */
  async update() {
    const run = get().runUpdate;
    if (!run) return;
    await flushProjectSave();
    run();
  }
}));

// Development only: lets the tests move time on (the snooze) without waiting.
if (import.meta.env?.DEV && typeof window !== 'undefined') window.__updateStore = useUpdateStore;
