/**
 * PASTE EDITS (V2.9.25, src/js/components/objectClipboard.js): which of the
 * copied edits go onto what is selected. Only the groups both share are
 * listed, all ticked; untick what should stay as it is. The same frame as
 * the app's own question box (ConfirmDialog), so it looks like the rest of
 * BHYND in both colour modes; Escape or a press outside closes it.
 */
import { useEffect, useRef, useState } from 'react';
import { useEditClipboard, pastableGroups, pasteEdits, closePasteEdits } from '../js/components/objectClipboard.js';

const BTN = `h-9 px-4 rounded-lg text-[13px] font-semibold cursor-pointer transition-[background-color,transform] duration-[var(--dur-fast)]
  active:scale-[0.98] disabled:opacity-50 disabled:cursor-default`;

function Sheet() {
  // Read once when it opens: the selection does not change behind a modal.
  const [groups] = useState(() => pastableGroups());
  const [ticked, setTicked] = useState(() => new Set(groups.map((g) => g.id)));
  const pasteRef = useRef(null);
  useEffect(() => {
    pasteRef.current?.focus();
    const onKey = (e) => { if (e.key === 'Escape') closePasteEdits(); };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, []);
  const toggle = (id) => setTicked((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const paste = () => { pasteEdits([...ticked]); closePasteEdits(); };

  return (
    <div
      className="fixed inset-0 z-[1100] grid place-items-center bg-black/55 backdrop-blur-[2px] p-4"
      onMouseDown={(e) => { if (e.target === e.currentTarget) closePasteEdits(); }}
    >
      <div
        role="dialog" aria-modal="true" aria-labelledby="paste-edits-title" id="paste-edits"
        className="bhynd-pop w-full max-w-[400px] max-h-[85vh] overflow-y-auto rounded-2xl border border-[var(--border-color)] bg-[var(--bg-raised)] shadow-[var(--shadow-lg)] p-5 flex flex-col gap-4"
      >
        <div className="flex flex-col gap-1.5">
          <h2 id="paste-edits-title" className="m-0 text-[16px] font-semibold tracking-[-0.01em] text-[var(--text-primary)]">Paste edits</h2>
          <p className="m-0 text-[13px] leading-relaxed text-[var(--text-secondary)]">
            Choose what to put on what you selected. Keyframes keep their distance from its start and replace the ones it has.
          </p>
        </div>
        <div className="flex flex-col gap-1">
          {groups.map((g) => (
            <label key={g.id} className="flex items-start gap-3 rounded-lg px-2 py-2 cursor-pointer hover:bg-[var(--bg-hover)]">
              <input
                type="checkbox" id={`paste-edits-${g.id}`} checked={ticked.has(g.id)} onChange={() => toggle(g.id)}
                className="mt-0.5 h-4 w-4 shrink-0 cursor-pointer accent-[var(--accent-color)]"
              />
              <span className="flex flex-col">
                <span className="text-[13px] font-semibold text-[var(--text-primary)]">{g.label}</span>
                {g.hint && <span className="text-[12px] text-[var(--text-muted)]">{g.hint}</span>}
              </span>
            </label>
          ))}
        </div>
        <div className="flex justify-end gap-2">
          <button
            type="button" id="paste-edits-cancel" onClick={closePasteEdits}
            className={`${BTN} border border-[var(--border-color)] bg-transparent text-[var(--text-primary)] hover:bg-[var(--bg-hover)]`}
          >Cancel</button>
          <button
            type="button" id="paste-edits-confirm" ref={pasteRef} onClick={paste} disabled={!ticked.size}
            className={`${BTN} border-0 bg-[var(--accent-gradient)] text-[var(--text-on-accent)] hover:bg-[var(--accent-hover)]`}
          >Paste</button>
        </div>
      </div>
    </div>
  );
}

export function PasteEditsSheet() {
  const open = useEditClipboard((s) => s.pasteOpen);
  return open ? <Sheet /> : null;
}
