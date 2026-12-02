/**
 * "This caption / All captions" for the caption cards that can apply to one
 * caption or every one (3D, Curve — V2.9.18–V2.9.19): which caption is
 * selected (on the video or the timeline), which scope is chosen for it, and
 * the row of two buttons. One place, so every such card behaves alike.
 */
import { useState, useSyncExternalStore } from 'react';
import { appState, subscribe } from '../js/state.js';
import { getSelectedCaptionEventId, onSelectionChange } from '../js/components/canvasTransform.js';
import { HINT, TOGGLE_BTN_BASE, TOGGLE_BTN_ON, TOGGLE_BTN_OFF } from './LayerInspectorControls.jsx';

/**
 * Re-renders when the selection or any of `keys` (appState fields) changes.
 * Returns { selectedId, scope, setScope, eventId } — `eventId` is the caption
 * to write to, null for every caption.
 */
export function useCaptionScope(keys) {
  useSyncExternalStore(
    (onChange) => {
      const stops = ['selectedCaptionEventId', 'captionTransforms', ...keys].map((key) => subscribe(key, onChange));
      // A caption picked on the video, not only on the timeline.
      const stopCanvas = onSelectionChange(onChange);
      return () => { stops.forEach((stop) => stop()); stopCanvas?.(); };
    },
    () => {
      const id = getSelectedCaptionEventId() || '';
      return `${id}|${keys.map((k) => JSON.stringify(appState[k] ?? null)).join('|')}|${JSON.stringify(id ? appState.captionTransforms?.[`event:${id}`] ?? null : null)}`;
    }
  );
  const selectedId = getSelectedCaptionEventId();
  // With a caption selected, it applies to that caption unless All captions is chosen.
  const [scopeFor, setScopeFor] = useState({ id: null, scope: 'this' });
  const scope = selectedId ? (scopeFor.id === selectedId ? scopeFor.scope : 'this') : 'all';
  return { selectedId, scope, setScope: (value) => setScopeFor({ id: selectedId, scope: value }), eventId: scope === 'this' ? selectedId : null };
}

/** The two buttons (or, with no caption selected, what to do to get one). */
export function CaptionScopeRow({ idPrefix, scope, selectedId, setScope, noneHint }) {
  if (!selectedId) return <p className={HINT}>{noneHint}</p>;
  return (
    <div className="flex gap-2" role="group" aria-label="Apply to" id={`${idPrefix}-scope`}>
      {[['this', 'This caption'], ['all', 'All captions']].map(([value, label]) => (
        <button
          key={value} type="button" data-caption-scope={value} aria-pressed={scope === value}
          className={`${TOGGLE_BTN_BASE} ${scope === value ? TOGGLE_BTN_ON : TOGGLE_BTN_OFF}`}
          onClick={() => setScope(value)}
        >{label}</button>
      ))}
    </div>
  );
}
