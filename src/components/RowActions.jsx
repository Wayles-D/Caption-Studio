/**
 * ROW ACTIONS — the one kebab (three dots) menu for a row's actions, so a
 * row never grows a line of buttons: adding an action later only adds a menu
 * item. Built on the app's Radix Popover (outside click, Escape, focus
 * return, and flipping to stay on screen near an edge), with menu semantics
 * and arrow-key movement added here.
 *
 *   <RowActions label="More actions for Circle" items={[
 *     { label: 'Duplicate', icon: 'duplicate', onSelect },
 *     { label: 'Delete', icon: 'trash', onSelect, danger: true },
 *   ]} />
 *
 * An item: { label, icon?, onSelect, danger?, disabled?, hidden? }. Danger
 * items go last; the caller asks for confirmation (the shared ConfirmDialog)
 * where an action cannot be undone — everything here can be undone.
 */
import { useRef, useState } from 'react';
import { Popover, PopoverTrigger, PopoverContent } from './ui/popover.jsx';
import { Icon } from './Icon.jsx';

const ITEM = 'w-full flex items-center gap-2 h-9 px-2.5 rounded-[var(--radius-sm)] text-left text-[13px] border-0 bg-transparent cursor-pointer outline-none'
  + ' hover:bg-[var(--bg-input)] focus-visible:bg-[var(--bg-input)] disabled:opacity-45 disabled:cursor-not-allowed';

export function RowActions({ label = 'More actions', items = [], id }) {
  const [open, setOpen] = useState(false);
  const listRef = useRef(null);
  const shown = items.filter((it) => it && !it.hidden);
  const ordered = [...shown.filter((it) => !it.danger), ...shown.filter((it) => it.danger)];
  if (!ordered.length) return null;

  const focusItem = (step) => {
    const buttons = Array.from(listRef.current?.querySelectorAll('[role="menuitem"]:not([disabled])') || []);
    if (!buttons.length) return;
    const at = buttons.indexOf(document.activeElement);
    const next = step === 'first' ? 0 : step === 'last' ? buttons.length - 1 : (at + step + buttons.length) % buttons.length;
    buttons[next].focus();
  };

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type="button" id={id} aria-label={label} aria-haspopup="menu" aria-expanded={open}
          onClick={(e) => e.stopPropagation()}
          // React bubbles events through portals and up to the row: the row's own
          // Enter / Space (pick this row) must not swallow the menu's.
          onKeyDown={(e) => e.stopPropagation()}
          className="inline-flex items-center justify-center w-11 h-11 -my-2 shrink-0 rounded-[var(--radius-sm)] border-0 bg-transparent cursor-pointer
            text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-input)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--accent-color)]"
        >
          <Icon name="more" size={16} />
        </button>
      </PopoverTrigger>
      <PopoverContent
        align="end" sideOffset={4} className="w-[200px] p-1.5"
        onOpenAutoFocus={(e) => { e.preventDefault(); requestAnimationFrame(() => focusItem('first')); }}
        onClick={(e) => e.stopPropagation()}
      >
        <div
          ref={listRef} role="menu" aria-label={label} className="flex flex-col gap-0.5"
          onKeyDown={(e) => {
            e.stopPropagation();
            if (e.key === 'ArrowDown') { e.preventDefault(); focusItem(1); }
            else if (e.key === 'ArrowUp') { e.preventDefault(); focusItem(-1); }
            else if (e.key === 'Home') { e.preventDefault(); focusItem('first'); }
            else if (e.key === 'End') { e.preventDefault(); focusItem('last'); }
          }}
        >
          {ordered.map((it) => (
            <button
              key={it.label} type="button" role="menuitem" disabled={!!it.disabled}
              className={`${ITEM} ${it.danger ? 'text-[var(--error)]' : 'text-[var(--text-primary)]'}`}
              onClick={() => { setOpen(false); it.onSelect?.(); }}
            >
              {it.icon && <Icon name={it.icon} size={15} />}
              <span>{it.label}</span>
            </button>
          ))}
        </div>
      </PopoverContent>
    </Popover>
  );
}
