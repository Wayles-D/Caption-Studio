/**
 * The Colour panel's small shared controls (V2.9.33): one slider for every
 * grade value, and the gesture helper that makes a whole drag ONE Undo.
 */
import { useRef } from 'react';
import { captureDocument, commitAsOneUndo } from '../../js/state.js';
import { GROUP_LABEL, SLIDER } from '../LayerInspectorControls.jsx';

/** A drag (slider, wheel puck, curve point) as one Undo: begin() on press, end() on release. */
export function useOneUndoGesture() {
  const gesture = useRef(null);
  return {
    begin: () => { if (!gesture.current) gesture.current = captureDocument(); },
    end: () => { if (gesture.current) { commitAsOneUndo(gesture.current); gesture.current = null; } },
    // While a drag is on, its steps go without history; a keyboard step is its own Undo.
    opts: () => ({ recordHistory: !gesture.current })
  };
}

export const signed = (v) => (v > 0 ? `+${Math.round(v)}` : `${Math.round(v)}`);

/**
 * A grade slider. Without `track` it fills from its resting value to the
 * current one in the accent colour; with `track` (a CSS gradient) the track
 * shows what the slider does (cool to warm, grey to colour…). Double-click
 * its value to put it back.
 */
export function GradeSlider({ id, label, value, onChange, min = -100, max = 100, step = 1, rest = 0, track = null, format = signed, title }) {
  const g = useOneUndoGesture();
  const pct = (v) => ((v - min) / (max - min)) * 100;
  const a = Math.min(pct(rest), pct(value)); const b = Math.max(pct(rest), pct(value));
  const background = track || `linear-gradient(to right, var(--border-color-hover) ${a}%, var(--accent-color) ${a}%, var(--accent-color) ${b}%, var(--border-color-hover) ${b}%)`;
  const changed = Math.abs(value - rest) > 1e-9;
  return (
    <div className="flex flex-col gap-1.5" title={title}>
      <div className="flex items-center justify-between gap-2">
        <label htmlFor={id} className={GROUP_LABEL}>{label}</label>
        <button
          type="button" tabIndex={-1}
          className={`border-0 bg-transparent p-0 text-[12px] font-semibold tabular-nums cursor-pointer ${changed ? 'text-[var(--text-primary)]' : 'text-[var(--text-muted)]'}`}
          title="Double-click to reset"
          onDoubleClick={() => onChange(rest, { recordHistory: true })}
        >{format(value)}</button>
      </div>
      <input
        id={id} type="range" min={min} max={max} step={step} value={value}
        className={`${SLIDER} cs-grade-slider`} style={{ background }}
        onPointerDown={g.begin} onPointerUp={g.end} onPointerCancel={g.end} onBlur={g.end}
        onDoubleClick={() => onChange(rest, { recordHistory: true })}
        onChange={(e) => onChange(Number(e.target.value), g.opts())}
      />
    </div>
  );
}

/** A small titled group inside a card. */
export function GradeGroup({ title, action = null, children }) {
  return (
    <section className="flex flex-col gap-3">
      <div className="flex items-center justify-between gap-2 min-h-6">
        <h4 className="m-0 text-[11px] font-semibold uppercase tracking-[0.08em] text-[var(--text-muted)]">{title}</h4>
        {action}
      </div>
      {children}
    </section>
  );
}

/** A quiet text button for a group's corner (Reset…). */
export const LINK_BTN = 'inline-flex items-center gap-1 h-ctl-sm px-2.5 -mr-2.5 border-0 bg-transparent rounded-[var(--radius-sm)] text-[12px] font-semibold text-[var(--text-secondary)] cursor-pointer hover:text-[var(--accent-color)] hover:bg-[var(--bg-input)] disabled:opacity-40 disabled:cursor-default';
