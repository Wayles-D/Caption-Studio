/**
 * The controls the layer panels share (ImageInspector.jsx, ShapeInspector.jsx):
 * the same cards, sliders, toggles, colour rows and time fields, in the
 * Text & Cinematic panel's classes. Object-agnostic: a Slider commits ONE
 * undo step per drag through the object's own `api` ({ get, update }).
 */
import { useRef, useState } from 'react';
import { ColorPickerField } from './ColorPickerField.jsx';
import { captureDocument, commitAsOneUndo } from '../js/state.js';

export const CARD = 'bg-[var(--bg-card)] border border-[var(--border-color)] rounded-[var(--radius-md)] p-4 flex flex-col gap-3';
export const SECTION_TITLE = 'text-[13px] font-semibold tracking-[-0.01em] text-[var(--text-primary)]';
export const HINT = 'text-[12px] text-[var(--text-muted)] m-0';
/**
 * One choice among a few, side by side (Mask / Silhouette / Outline, This part
 * / Whole track…): its own transparent background, so it reads in every
 * colour mode; the chosen one in the accent colour.
 */
export const choiceChip = (on) => `h-ctl-sm flex-1 rounded-[var(--radius-sm)] border bg-transparent text-[12px] font-semibold cursor-pointer ${on ? 'border-[var(--accent-color)] text-[var(--accent-color)]' : 'border-[var(--border-color)] text-[var(--text-secondary)]'}`;
export const GROUP_LABEL = 'text-[12px] font-medium text-[var(--text-secondary)]';
export const INPUT = `h-ctl w-full bg-[var(--bg-input)] border border-[var(--border-color)] rounded-[var(--radius-sm)]
  text-[var(--text-primary)] text-[13px] px-2.5 outline-none transition-colors duration-200
  hover:border-[var(--accent-color)] focus:border-[var(--accent-color)]`;
/** A text box of several lines, in the same look as INPUT. */
export const TEXTAREA = `${INPUT} !h-auto min-h-[76px] py-2 resize-y leading-snug`;
/** A dropdown that takes its width from the caller (w-24, flex-1…); SELECT fills the row. */
export const SELECT_INLINE = `h-ctl bg-[var(--bg-input)] border border-[var(--border-color)] rounded-[var(--radius-sm)] text-[var(--text-primary)]
  text-[13px] px-2.5 outline-none cursor-pointer transition-colors duration-200 hover:border-[var(--accent-color)] focus:border-[var(--accent-color)]`;
export const SELECT = `${SELECT_INLINE} w-full`;
export const SLIDER = `appearance-none w-full h-1.5 rounded-[3px] bg-[var(--border-color-hover)] outline-none cursor-pointer
  [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:w-3.5 [&::-webkit-slider-thumb]:h-3.5 [&::-webkit-slider-thumb]:rounded-full
  [&::-webkit-slider-thumb]:bg-[var(--accent-color)] [&::-webkit-slider-thumb]:cursor-pointer`;
export const VALUE_BADGE = 'text-[12px] font-semibold text-[var(--text-secondary)] w-12 text-right shrink-0';
export const PRIMARY_BTN = `h-ctl-lg bg-[var(--accent-gradient)] border-0 text-[var(--text-on-accent)] font-semibold text-[13px]
  rounded-[var(--radius-sm)] cursor-pointer transition-colors duration-150 hover:bg-[var(--accent-hover)]
  disabled:opacity-40 disabled:cursor-default`;
export const SECONDARY_BTN = `h-ctl-lg bg-transparent border border-[var(--border-color)] text-[var(--text-secondary)] font-semibold text-[13px]
  rounded-[var(--radius-sm)] cursor-pointer transition-colors duration-150 hover:border-[var(--accent-color)] hover:text-[var(--accent-color)]
  disabled:opacity-40 disabled:cursor-default`;
/** A square bordered icon button (preview, remove, move up/down) at the compact size. */
export const ICON_BTN = `size-ctl-sm shrink-0 inline-flex items-center justify-center bg-transparent border border-[var(--border-color)] text-[var(--text-secondary)]
  rounded-[var(--radius-sm)] cursor-pointer transition-colors duration-150 hover:border-[var(--accent-color)] hover:text-[var(--accent-color)]
  disabled:opacity-30 disabled:cursor-default`;
/** A small text action beside a label ("Reset"): readable text and a real hit area, not a bare word. */
export const TEXT_LINK = `inline-flex items-center h-ctl-xs px-2 -mr-2 rounded-[var(--radius-sm)] border-0 bg-transparent text-[12px] font-semibold
  text-[var(--text-secondary)] cursor-pointer transition-colors duration-150 hover:text-[var(--accent-color)] hover:bg-[var(--bg-hover)]`;
export const ROW_BASE = `w-full text-left px-3 py-2 rounded-[var(--radius-sm)] border cursor-pointer transition-colors duration-150
  bg-[var(--bg-input)] flex items-center gap-2`;
export const TOGGLE_BTN_BASE = `flex-1 h-ctl rounded-[var(--radius-sm)] border text-[13px] font-bold cursor-pointer
  transition-colors duration-150 bg-[var(--bg-input)]`;
export const TOGGLE_BTN_ON = 'border-[var(--accent-color)] text-[var(--accent-color)]';
export const TOGGLE_BTN_OFF = 'border-[var(--border-color)] text-[var(--text-secondary)] hover:border-[var(--accent-color)]';

export const titleCase = (s) => s.replace(/-/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
export const round = (v, step) => Math.round(v / step) * step;

/**
 * A small inline action (Reset, Stop, Change) on the panels' secondary style,
 * at the compact size. Like the other buttons here it sets no padding: the
 * caller adds px-3 (or px-0 for an icon), so two paddings never fight.
 */
export const SMALL_BTN = `h-ctl-sm bg-transparent border border-[var(--border-color)] text-[var(--text-secondary)] font-semibold text-[12px]
  rounded-[var(--radius-sm)] cursor-pointer transition-colors duration-150 hover:border-[var(--accent-color)] hover:text-[var(--accent-color)]
  disabled:opacity-40 disabled:cursor-default`;

/**
 * A slider over one numeric field. Dragging previews with history off and
 * commits the whole drag as ONE undo step on release (the rewind-then-commit
 * the canvas gestures use); a keyboard nudge, with no drag in progress,
 * commits straight away.
 */
export function Slider({ id, label, value, min, max, step = 1, unit = '', format, onLive, layerId, api }) {
  const startRef = useRef(null);
  const shown = format ? format(value) : `${Number(value.toFixed(step < 1 ? 2 : 0))}${unit}`;
  const commit = () => {
    if (!startRef.current) return;
    const start = startRef.current;
    startRef.current = null;
    const final = api.get(layerId);
    if (!final) return;
    api.update(layerId, start, { recordHistory: false });
    api.update(layerId, final, { recordHistory: true });
  };
  return (
    <div className="flex flex-col gap-1.5">
      <span className={GROUP_LABEL}>{label}</span>
      <div className="flex items-center gap-2">
        <input
          id={id} type="range" min={min} max={max} step={step} className={SLIDER}
          value={value}
          onPointerDown={() => { startRef.current = JSON.parse(JSON.stringify(api.get(layerId))); }}
          onPointerUp={commit}
          onPointerCancel={commit}
          onChange={(e) => onLive(Number(e.target.value), { recordHistory: !startRef.current })}
        />
        <span className={VALUE_BADGE}>{shown}</span>
      </div>
    </div>
  );
}

/** On / off for a border or a shadow. */
export function Toggle({ id, label, on, onChange }) {
  return (
    <div className="flex items-center justify-between gap-3">
      <span className={GROUP_LABEL}>{label}</span>
      <div className="flex gap-2 w-28">
        <button type="button" id={`${id}-on`} className={`${TOGGLE_BTN_BASE} ${on ? TOGGLE_BTN_ON : TOGGLE_BTN_OFF}`} onClick={() => onChange(true)}>On</button>
        <button type="button" id={`${id}-off`} className={`${TOGGLE_BTN_BASE} ${!on ? TOGGLE_BTN_ON : TOGGLE_BTN_OFF}`} onClick={() => onChange(false)}>Off</button>
      </div>
    </div>
  );
}

// Negative is darker, positive lighter (the slider's label says which way).
const shadeLabel = (v) => (v > 0 ? `+${v}%` : `${v}%`);

/**
 * A colour that commits when its picker closes (see TextInspector's
 * TextElementColorField for why).
 *
 * With a `tone` ({ opacity, shade } — shared/glass.js, V2.9.30) the picker
 * also sets the colour's opacity — `apply(hex, options, opacity)` writes both
 * as one change — and a Darker / lighter slider sits under it (`onShade`).
 */
export function ColorRow({ id, label, value, openField, setOpenField, apply, tone = null, onShade = null }) {
  const pickedRef = useRef(null);
  const openedWithRef = useRef({ hex: value, opacity: tone?.opacity ?? null });
  const row = (
    <div className="flex items-center justify-between gap-3">
      <span className={GROUP_LABEL}>{label}</span>
      <ColorPickerField
        triggerId={id}
        label={label}
        value={value}
        opacity={tone ? tone.opacity : null}
        open={openField === id}
        onOpenChange={(isOpen) => {
          if (isOpen) { pickedRef.current = null; openedWithRef.current = { hex: value, opacity: tone?.opacity ?? null }; } else if (pickedRef.current) {
            const picked = pickedRef.current;
            const before = openedWithRef.current;
            // The live writes while dragging kept no history, so the colour it
            // opened with goes back first (unrecorded): the commit's Undo then
            // returns to it, not to the last live colour.
            setTimeout(() => { apply(before.hex, { recordHistory: false }, before.opacity); apply(picked.hex, { recordHistory: true }, picked.opacity); }, 0);
          }
          setOpenField(isOpen ? id : null);
        }}
        onChange={(hex6, opacity) => {
          pickedRef.current = { hex: hex6, opacity: tone ? opacity : null };
          apply(hex6, { recordHistory: false }, tone ? opacity : null);
        }}
      />
    </div>
  );
  if (!tone || !onShade) return row;
  return (
    <div className="flex flex-col gap-1.5">
      {row}
      <GestureSlider id={`${id}-shade`} label={`${label}: darker / lighter`} value={tone.shade} min={-100} max={100} step={5}
        format={shadeLabel} write={onShade} />
    </div>
  );
}

/** A time in seconds, committed on Enter or when the field is left. */
export function TimeField({ id, label, value, onCommit }) {
  const [draft, setDraft] = useState(null);
  const commit = () => {
    if (draft == null) return;
    const v = parseFloat(draft);
    setDraft(null);
    if (Number.isFinite(v)) onCommit(v);
  };
  return (
    <label className="flex flex-col gap-1.5 flex-1">
      <span className={GROUP_LABEL}>{label}</span>
      <input
        id={id} type="number" step="0.1" min="0" className={INPUT}
        value={draft ?? value.toFixed(2)}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); commit(); } }}
      />
    </label>
  );
}

/**
 * A slider whose drag is ONE Undo: the document is captured on press, each
 * step written without history, and folded into one step on release. A
 * keyboard step (no press) is its own Undo.
 */
export function GestureSlider({ id, label, value, min, max, step, format, write }) {
  const gesture = useRef(null);
  const end = () => { if (gesture.current) { commitAsOneUndo(gesture.current); gesture.current = null; } };
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className={GROUP_LABEL}>{label}</label>
      <div className="flex items-center gap-2">
        <input
          id={id} type="range" min={min} max={max} step={step} className={SLIDER} value={value}
          onPointerDown={() => { gesture.current = captureDocument(); }}
          onPointerUp={end} onPointerCancel={end} onBlur={end}
          onChange={(e) => write(Number(e.target.value), { recordHistory: !gesture.current })}
        />
        <span className={VALUE_BADGE}>{format(value)}</span>
      </div>
    </div>
  );
}

/** A row of toggle buttons, one chosen — or, with `columns`, a grid of them (for longer lists). */
export function Choice({ idPrefix, options, value, onChoose, label, columns = null }) {
  return (
    <div
      className={columns ? 'grid gap-2' : 'flex flex-wrap items-center gap-2'}
      style={columns ? { gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))` } : undefined}
      role="radiogroup" aria-label={label}
    >
      {options.map((o) => (
        <button
          key={o.value} type="button" role="radio" aria-checked={value === o.value} id={`${idPrefix}-${String(o.value).toLowerCase()}`}
          className={TOGGLE_BTN_BASE + ' ' + (value === o.value ? TOGGLE_BTN_ON : TOGGLE_BTN_OFF)}
          onClick={() => onChoose(o.value)}
        >{o.label}</button>
      ))}
    </div>
  );
}
