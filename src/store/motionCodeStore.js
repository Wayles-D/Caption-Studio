/**
 * MOTION CODE DRAFTS (Motion Studio, Stage 4) — code being written in the
 * Motion Studio panel that has not been run or saved yet: a motion's scene
 * code, and the code on each of its parts' settings. Kept on this device so a
 * refresh, a lost connection or closing the browser never loses what was
 * typed; cleared once the code runs (it is then saved with the project) or
 * when the person discards it. Drafts older than 30 days are dropped.
 *
 * Code is not sensitive (no passwords, numbers or personal details), so all
 * of it is kept.
 */
import { create } from 'zustand';
import { persist, createJSONStorage } from 'zustand/middleware';

const DRAFT_LIFETIME_MS = 30 * 24 * 60 * 60 * 1000;
const MAX_DRAFTS = 200;

// Storage can be blocked (private mode, site data off): drafts then last only as long as the tab.
const safeStorage = createJSONStorage(() => ({
  getItem: (k) => { try { return window.localStorage.getItem(k); } catch { return null; } },
  setItem: (k, v) => { try { window.localStorage.setItem(k, v); } catch { /* not remembered */ } },
  removeItem: (k) => { try { window.localStorage.removeItem(k); } catch { /* nothing to forget */ } }
}));

const fresh = (drafts, now = Date.now()) => Object.fromEntries(
  Object.entries(drafts || {})
    .filter(([, d]) => d && typeof d.text === 'string' && Number.isFinite(d.at) && now - d.at < DRAFT_LIFETIME_MS)
    .sort((a, b) => b[1].at - a[1].at)
    .slice(0, MAX_DRAFTS)
);

/** The key of a motion's scene-code draft. */
export const scriptDraftKey = (layerId) => `script:${layerId}`;
/** The key of the draft for the code on one setting of one part. */
export const expressionDraftKey = (layerId, nodeId, path) => `expr:${layerId}:${nodeId}:${path}`;

export const useMotionCodeStore = create(persist(
  (set) => ({
    drafts: {},
    setDraft: (key, text) => set((s) => ({ drafts: fresh({ ...s.drafts, [key]: { text: String(text), at: Date.now() } }) })),
    clearDraft: (key) => set((s) => {
      if (!(key in s.drafts)) return s;
      const drafts = { ...s.drafts };
      delete drafts[key];
      return { drafts };
    })
  }),
  {
    name: 'bhynd-motion-code-drafts',
    version: 1,
    storage: safeStorage,
    partialize: (s) => ({ drafts: s.drafts }),
    // Old drafts are dropped as they are read back.
    merge: (persisted, current) => ({ ...current, drafts: fresh(persisted?.drafts) })
  }
));

/** A draft's text, or null when there is none. */
export const useDraft = (key) => useMotionCodeStore((s) => (key && s.drafts[key] ? s.drafts[key].text : null));
