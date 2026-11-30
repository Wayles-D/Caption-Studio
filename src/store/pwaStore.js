/**
 * INSTALLING BHYND (V2.8.2). The browser says, once, when bhYnd can be
 * installed (`beforeinstallprompt`, Chrome/Edge/Android) — caught here as
 * early as the app loads, so the home's "Install app" can offer it whenever
 * the creator wants. Safari never sends it (on an iPhone it is Share → Add to
 * Home Screen), so there the item simply does not appear.
 */
import { create } from 'zustand';

export const usePwaStore = create((set, get) => ({
  installEvent: null,
  installed: typeof window !== 'undefined' && !!window.matchMedia?.('(display-mode: standalone)').matches,
  async install() {
    const event = get().installEvent;
    if (!event) return;
    event.prompt();
    const { outcome } = await event.userChoice.catch(() => ({ outcome: 'dismissed' }));
    set({ installEvent: null, installed: outcome === 'accepted' });
  }
}));

if (typeof window !== 'undefined') {
  window.addEventListener('beforeinstallprompt', (e) => {
    // Ours to offer from the home, not the browser's mini-bar.
    e.preventDefault();
    usePwaStore.setState({ installEvent: e });
  });
  window.addEventListener('appinstalled', () => usePwaStore.setState({ installEvent: null, installed: true }));
}
