/**
 * A NEW VERSION OF BHYND (V2.8.2): the installed app keeps running the
 * version it has until the creator says otherwise — a reload in the middle
 * of an edit would be the wrong moment to pick. When one is ready, this asks
 * in the app's own toast; Reload saves and switches. Registers the service
 * worker (vite-plugin-pwa; nothing in development).
 */
import { useRegisterSW } from 'virtual:pwa-register/react';
import { flushProjectSave } from '../js/projectPersistence.js';

export function PwaPrompts() {
  const { needRefresh: [needRefresh, setNeedRefresh], updateServiceWorker } = useRegisterSW();
  if (!needRefresh) return null;
  return (
    <div
      id="pwa-update" role="status" aria-live="polite"
      className="fixed left-1/2 top-4 -translate-x-1/2 z-[1200] flex items-center gap-3 max-w-[min(480px,calc(100vw-32px))]
        bg-[var(--bg-raised)] border border-[var(--border-color)] text-[var(--text-primary)] pl-4 pr-2 py-2 rounded-xl
        text-[13px] font-medium shadow-[var(--shadow-lg)]"
    >
      <span>A new version of bhYnd is ready.</span>
      <button type="button" onClick={() => setNeedRefresh(false)}
        className="h-8 px-3 rounded-lg border-0 bg-transparent text-[var(--text-secondary)] text-[13px] font-medium cursor-pointer hover:bg-[var(--bg-hover)]">Later</button>
      <button type="button" id="pwa-reload" onClick={async () => { await flushProjectSave(); updateServiceWorker(true); }}
        className="h-8 px-3 rounded-lg border-0 bg-[var(--accent-color)] text-[var(--text-on-accent)] text-[13px] font-semibold cursor-pointer">Reload</button>
    </div>
  );
}
