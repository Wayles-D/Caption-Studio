/**
 * THE GUIDES MENU (V2.9.42) — one button on the preview that opens the
 * composition guides (CompositionGuides.jsx) and snapping. Remembered in
 * this browser (src/store/guidesStore.js); none of it reaches the export.
 */
import { useShallow } from 'zustand/react/shallow';
import { Popover, PopoverTrigger, PopoverContent } from './ui/popover.jsx';
import { useGuidesStore } from '../store/guidesStore.js';
import { Icon } from './Icon.jsx';

const OPTIONS = [
  { key: 'centre', label: 'Centre lines', hint: 'A cross through the middle of the frame.' },
  { key: 'thirds', label: 'Rule of thirds', hint: 'Put faces and words where the lines cross.' },
  { key: 'safe', label: 'Safe area', hint: 'Keep words inside, where app buttons and captions will not cover them.' },
  { key: 'grid', label: 'Grid', hint: 'Lines every tenth of the frame, for lining things up.' }
];

/** @param {{ inToolbar?: boolean }} props - inToolbar: the top bar's plain look (desktop); otherwise a floating chip over the preview (phones, tablets). */
export function GuidesMenu({ inToolbar = false }) {
  const state = useGuidesStore(useShallow((s) => ({ centre: s.centre, thirds: s.thirds, safe: s.safe, grid: s.grid, snap: s.snap })));
  const toggle = useGuidesStore((s) => s.toggle);
  const anyShown = OPTIONS.some((o) => state[o.key]);
  const row = (key, label, hint, icon) => (
    <label key={key} className="flex items-start gap-2.5 p-2 rounded-[var(--radius-sm)] cursor-pointer hover:bg-[var(--bg-hover)]">
      <input
        type="checkbox" id={`guides-${key}`} checked={state[key]} onChange={() => toggle(key)}
        className="mt-0.5 w-4 h-4 shrink-0 cursor-pointer accent-[var(--accent-color)]"
      />
      <span className="flex flex-col gap-0.5 min-w-0">
        <span className="text-[13px] font-semibold text-[var(--text-primary)] inline-flex items-center gap-1.5">
          {icon && <Icon name={icon} size={14} />}{label}
        </span>
        <span className="text-[12px] leading-snug text-[var(--text-secondary)]">{hint}</span>
      </span>
    </label>
  );
  return (
    <Popover>
      <PopoverTrigger asChild>
        <button
          type="button" id="guides-menu-btn" aria-label="Guides and snapping" title="Guides and snapping"
          aria-pressed={anyShown}
          className={inToolbar
            ? `h-ctl px-3 rounded-lg border bg-transparent inline-flex items-center gap-1.5 text-[13px] font-medium cursor-pointer transition-colors duration-150 hover:bg-[var(--bg-hover)]
              ${anyShown ? 'border-[var(--accent-color)] text-[var(--accent-color)]' : 'border-transparent text-[var(--text-secondary)] hover:text-[var(--text-primary)]'}`
            : `h-ctl-xs px-2.5 inline-flex items-center gap-1.5 rounded-full border text-[12px] font-semibold cursor-pointer shadow-[var(--shadow-md)]
              bg-[var(--bg-raised)] ${anyShown ? 'border-[var(--accent-color)] text-[var(--accent-color)]' : 'border-[var(--border-color)] text-[var(--text-primary)]'}`}
        >
          <Icon name="guides" size={15} />
          <span className="guides-menu-label">Guides</span>
        </button>
      </PopoverTrigger>
      <PopoverContent align="start" sideOffset={6} className="w-[280px] p-1.5" aria-label="Guides and snapping" id="guides-menu">
        <p className="m-0 px-2 pt-1.5 pb-1 text-[12px] text-[var(--text-secondary)]">Only you see these. They are never in the exported video.</p>
        {OPTIONS.map((o) => row(o.key, o.label, o.hint))}
        <div className="my-1 border-t border-[var(--border-color)]" />
        {row('snap', 'Snap while moving', 'What you drag lands on the middle, the edges and the lines shown. Hold Alt to move freely.', 'snap')}
      </PopoverContent>
    </Popover>
  );
}
