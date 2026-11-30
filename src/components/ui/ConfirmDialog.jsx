/**
 * "Are you sure?" — the app's own question box, in place of the browser's
 * window.confirm (which looks foreign, can't be styled for the dark theme,
 * and blocks the page). Same frame as the Export dialog. Focus starts on the
 * SAFE choice, so Enter never destroys anything by accident; Escape or a
 * press outside is "no".
 */
import { useEffect, useRef } from 'react';

const BTN = `h-9 px-4 rounded-lg text-[13px] font-semibold cursor-pointer transition-[background-color,transform] duration-[var(--dur-fast)]
  active:scale-[0.98] disabled:opacity-60`;

export function ConfirmDialog({ open, title, message, confirmLabel = 'Confirm', cancelLabel = 'Cancel', danger = false, onConfirm, onCancel, id = 'confirm-dialog' }) {
  const cancelRef = useRef(null);
  useEffect(() => {
    if (!open) return undefined;
    cancelRef.current?.focus();
    const onKey = (e) => { if (e.key === 'Escape') onCancel?.(); };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open, onCancel]);

  if (!open) return null;
  return (
    <div
      className="fixed inset-0 z-[1100] grid place-items-center bg-black/55 backdrop-blur-[2px] p-4"
      onMouseDown={(e) => { if (e.target === e.currentTarget) onCancel?.(); }}
    >
      <div
        role="alertdialog" aria-modal="true" aria-labelledby={`${id}-title`} aria-describedby={`${id}-message`} id={id}
        className="bhynd-pop w-full max-w-[400px] rounded-2xl border border-[var(--border-color)] bg-[var(--bg-raised)] shadow-[var(--shadow-lg)] p-5 flex flex-col gap-4"
        style={{ transformOrigin: 'center' }}
      >
        <div className="flex flex-col gap-1.5">
          <h2 id={`${id}-title`} className="m-0 text-[16px] font-semibold tracking-[-0.01em] text-[var(--text-primary)]">{title}</h2>
          <p id={`${id}-message`} className="m-0 text-[13px] leading-relaxed text-[var(--text-secondary)]">{message}</p>
        </div>
        <div className="flex justify-end gap-2">
          <button
            type="button" ref={cancelRef} id={`${id}-cancel`} onClick={onCancel}
            className={`${BTN} border border-[var(--border-color)] bg-transparent text-[var(--text-primary)] hover:bg-[var(--bg-hover)]`}
          >{cancelLabel}</button>
          <button
            type="button" id={`${id}-confirm`} onClick={onConfirm}
            className={danger
              ? `${BTN} border-0 bg-[#dc2626] text-white hover:bg-[#b91c1c]`
              : `${BTN} border-0 bg-[var(--accent-gradient)] text-[var(--text-on-accent)] hover:bg-[var(--accent-hover)]`}
          >{confirmLabel}</button>
        </div>
      </div>
    </div>
  );
}
