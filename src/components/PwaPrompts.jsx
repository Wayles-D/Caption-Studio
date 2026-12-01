/**
 * A NEW VERSION OF BHYND (V2.8.2): the installed app keeps running the
 * version it has until the creator says otherwise — a reload in the middle
 * of an edit would be the wrong moment to pick. When one is ready, this asks;
 * Update saves the project and switches. Registers the service worker
 * (vite-plugin-pwa; nothing in development).
 *
 * V2.9.12: a proper notice — the mark, which version is waiting (from
 * /version.json, see vite.config.js) and the reassurance that the work is
 * saved first. On a computer a compact card at the top; on a phone a banner
 * across the top whose words get their own lines instead of being squeezed.
 */
import { useEffect, useState } from 'react';
import { useRegisterSW } from 'virtual:pwa-register/react';
import { flushProjectSave } from '../js/projectPersistence.js';
import { BrandMark } from './BrandMark.jsx';
import { APP_VERSION, fetchLatestVersion } from '../appVersion.js';

export function PwaPrompts() {
  const { needRefresh: [needRefresh, setNeedRefresh], updateServiceWorker } = useRegisterSW();
  // Development only: the notice can be looked at without a real update
  // (window.dispatchEvent(new Event('bhynd:preview-update'))).
  const [preview, setPreview] = useState(false);
  useEffect(() => {
    if (!import.meta.env.DEV) return undefined;
    const show = () => setPreview(true);
    window.addEventListener('bhynd:preview-update', show);
    return () => window.removeEventListener('bhynd:preview-update', show);
  }, []);
  const open = needRefresh || preview;

  // Which version is waiting — asked once, when there is one.
  const [latest, setLatest] = useState(null);
  useEffect(() => {
    if (!open) return undefined;
    let live = true;
    fetchLatestVersion().then((v) => { if (live) setLatest(v && v !== APP_VERSION ? v : null); });
    return () => { live = false; };
  }, [open]);

  if (!open) return null;
  const later = () => { setNeedRefresh(false); setPreview(false); };
  const update = async () => { await flushProjectSave(); updateServiceWorker(true); };

  return (
    <div
      id="pwa-update" role="status" aria-live="polite" aria-labelledby="pwa-update-title"
      className="bhynd-update-notice fixed z-[1200] left-3 right-3 top-[calc(env(safe-area-inset-top)+10px)]
        sm:left-1/2 sm:right-auto sm:top-4 sm:-translate-x-1/2 sm:w-[460px]
        flex flex-col sm:flex-row sm:items-center gap-3 p-3 sm:pl-3 sm:pr-2.5
        rounded-2xl border border-[var(--border-color)] bg-[var(--bg-raised)] text-[var(--text-primary)] shadow-[var(--shadow-lg)]"
    >
      <div className="flex items-start sm:items-center gap-3 min-w-0 flex-1">
        <span className="shrink-0 grid place-items-center w-10 h-10 rounded-xl bg-[var(--bg-hover)] text-[var(--text-primary)]" aria-hidden="true">
          <BrandMark className="h-6 w-6" />
        </span>
        <span className="min-w-0 flex flex-col gap-0.5">
          <span id="pwa-update-title" className="text-[14px] font-semibold leading-tight">
            {latest ? <>bhYnd <span className="font-mono text-[13px]">v{latest}</span> is ready</> : 'Update ready'}
          </span>
          <span className="text-[12.5px] leading-snug text-[var(--text-secondary)]">
            Your work is saved before it reloads.
          </span>
        </span>
      </div>
      <div className="flex gap-2 sm:shrink-0">
        <button type="button" id="pwa-later" onClick={later}
          className="flex-1 sm:flex-none h-10 sm:h-9 px-4 rounded-xl border border-[var(--border-color)] bg-transparent text-[var(--text-primary)]
            text-[13px] font-medium cursor-pointer hover:bg-[var(--bg-hover)]">Later</button>
        <button type="button" id="pwa-reload" onClick={update}
          className="flex-1 sm:flex-none h-10 sm:h-9 px-4 rounded-xl border-0 bg-[var(--accent-color)] text-[var(--text-on-accent)]
            text-[13px] font-semibold cursor-pointer">Update</button>
      </div>
    </div>
  );
}
