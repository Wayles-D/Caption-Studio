/**
 * SILENCE REMOVAL's own state (V2.5.0, src/components/SilencePanel.jsx).
 *
 * Kept in the browser, not in the project document — none of it is the edit
 * itself (the cuts it applies are, through videoEditing.js, with Undo):
 *  - the SETTINGS (shortest pause, sensitivity) — the panel's form, kept so a
 *    reload never loses them;
 *  - each project's REVIEW — which proposals were unticked or ticked, and any
 *    edge moved — keyed by the project's job id, and forgotten after 30 days.
 *    Re-running the detection keeps every decision on a pause it finds again.
 * Nothing here is sensitive. Storage is wrapped (private mode, blocked site
 * data): the panel then works, it just does not remember.
 *
 * The recording's loudness (the server's measurement) is held in memory for
 * the session, one fetch per project.
 */
import { create } from 'zustand';
import { persist, createJSONStorage } from 'zustand/middleware';
import { SILENCE_DEFAULTS, SILENCE_RANGES } from '../../shared/silence.js';

const STORAGE_KEY = 'bhynd-silence';
const REVIEW_TTL_MS = 30 * 24 * 60 * 60 * 1000;
const API_BASE_URL = import.meta.env.VITE_API_URL || 'http://localhost:5000';

const safeStorage = createJSONStorage(() => ({
  getItem: (k) => { try { return window.localStorage.getItem(k); } catch { return null; } },
  setItem: (k, v) => { try { window.localStorage.setItem(k, v); } catch { /* not remembered */ } },
  removeItem: (k) => { try { window.localStorage.removeItem(k); } catch { /* nothing to forget */ } }
}));

const clamp = (v, [lo, hi]) => Math.max(lo, Math.min(hi, v));

/** Reviews older than the TTL dropped. */
function fresh(reviews) {
  const now = Date.now();
  return Object.fromEntries(Object.entries(reviews || {}).filter(([, r]) => r && now - (r.savedAt || 0) < REVIEW_TTL_MS));
}

// The loudness, per project, for this session (never persisted: it is large and the server has it).
const energyCache = new Map();

export const useSilenceStore = create(persist(
  (set, get) => ({
    minSilence: SILENCE_DEFAULTS.minSilence,
    sensitivity: SILENCE_DEFAULTS.sensitivity,
    /** baseName → { savedAt, decisions: { [proposalId]: { ticked?, start?, end? } } } */
    reviews: {},
    /** The loudness request: 'idle' | 'loading' | 'ready' | 'error', for the project in `energyFor`. */
    energyStatus: 'idle',
    energyFor: null,
    energyError: null,

    setMinSilence: (v) => set({ minSilence: clamp(Number(v), SILENCE_RANGES.minSilence) }),
    setSensitivity: (v) => set({ sensitivity: clamp(Number(v), SILENCE_RANGES.sensitivity) }),

    /** A decision on one proposal (ticked, or a moved edge). */
    decide: (baseName, id, patch) => {
      if (!baseName) return;
      const reviews = fresh(get().reviews);
      const review = reviews[baseName] || { decisions: {} };
      reviews[baseName] = { savedAt: Date.now(), decisions: { ...review.decisions, [id]: { ...review.decisions[id], ...patch } } };
      set({ reviews });
    },
    decisionsFor: (baseName) => fresh(get().reviews)[baseName]?.decisions || {},
    /** Start over: this project's decisions forgotten, the settings back to their defaults. */
    resetReview: (baseName) => {
      const reviews = fresh(get().reviews);
      delete reviews[baseName];
      set({ reviews, minSilence: SILENCE_DEFAULTS.minSilence, sensitivity: SILENCE_DEFAULTS.sensitivity });
    },

    /** The project's loudness — fetched once per session, then from memory. */
    loadEnergy: async (baseName) => {
      if (!baseName) return null;
      if (energyCache.has(baseName)) {
        set({ energyStatus: 'ready', energyFor: baseName, energyError: null });
        return energyCache.get(baseName);
      }
      if (get().energyStatus === 'loading' && get().energyFor === baseName) return null;
      set({ energyStatus: 'loading', energyFor: baseName, energyError: null });
      try {
        const res = await fetch(`${API_BASE_URL}/api/upload/energy/${encodeURIComponent(baseName)}`);
        const body = await res.json().catch(() => ({}));
        if (!res.ok || !Array.isArray(body.db)) {
          // Plain words for the person, whatever the server said.
          const message = res.status === 404
            ? 'The original video is no longer on the server. Open it again from your computer, then try once more.'
            : 'The sound of this video could not be read. Please try again.';
          if (get().energyFor === baseName) set({ energyStatus: 'error', energyError: message });
          return null;
        }
        const energy = { windowSeconds: body.windowSeconds, db: body.db };
        energyCache.set(baseName, energy);
        if (get().energyFor === baseName) set({ energyStatus: 'ready', energyError: null });
        return energy;
      } catch {
        if (get().energyFor === baseName) set({ energyStatus: 'error', energyError: 'Could not reach the server. Check your connection and try again.' });
        return null;
      }
    },
    energyOf: (baseName) => energyCache.get(baseName) || null
  }),
  {
    name: STORAGE_KEY,
    storage: safeStorage,
    // The form and the reviews; never the request's state.
    partialize: (s) => ({ minSilence: s.minSilence, sensitivity: s.sensitivity, reviews: fresh(s.reviews) })
  }
));
