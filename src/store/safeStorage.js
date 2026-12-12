/**
 * THE ONE localStorage wrapper every persisted store uses: a page in private
 * mode, or with storage blocked, keeps working — it just remembers nothing.
 */
import { createJSONStorage } from 'zustand/middleware';

export const safeStorage = createJSONStorage(() => ({
  getItem: (k) => { try { return window.localStorage.getItem(k); } catch { return null; } },
  setItem: (k, v) => { try { window.localStorage.setItem(k, v); } catch { /* not remembered */ } },
  removeItem: (k) => { try { window.localStorage.removeItem(k); } catch { /* nothing to forget */ } }
}));
