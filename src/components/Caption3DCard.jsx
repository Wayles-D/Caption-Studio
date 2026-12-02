/**
 * CAPTIONS IN 3D (V2.9.18) — the same 3D card a text, an image, a shape and
 * the video have, for the captions: every caption, or (with one selected)
 * that caption alone, whose tilt can be keyframed like its position.
 * Lives in the Position tool, beside where a caption sits on the video.
 */
import { useState, useSyncExternalStore } from 'react';
import { appState, subscribe } from '../js/state.js';
import { Transform3DCard } from './Transform3DCard.jsx';
import { HINT, SECONDARY_BTN, TOGGLE_BTN_BASE, TOGGLE_BTN_ON, TOGGLE_BTN_OFF } from './LayerInspectorControls.jsx';
import { getSelectedCaptionEventId, onSelectionChange } from '../js/components/canvasTransform.js';
import { caption3dValue, setCaption3d, hasOwnCaption3d, isCaption3dKeyframed, clearOwnCaption3d, CAPTION_3D_API } from '../js/components/caption3d.js';

/** Re-renders when the selection or any caption's 3D changes. */
function useCaption3dState() {
  return useSyncExternalStore(
    (onChange) => {
      const stops = ['selectedCaptionEventId', 'captionTransforms', 'captionTransform3d'].map((key) => subscribe(key, onChange));
      // A caption picked on the video, not only on the timeline.
      const stopCanvas = onSelectionChange(onChange);
      return () => { stops.forEach((stop) => stop()); stopCanvas?.(); };
    },
    () => {
      const id = getSelectedCaptionEventId() || '';
      return `${id}|${JSON.stringify(appState.captionTransform3d ?? null)}|${JSON.stringify(id ? appState.captionTransforms?.[`event:${id}`] ?? null : null)}`;
    }
  );
}

export function Caption3DCard() {
  useCaption3dState();
  const selectedId = getSelectedCaptionEventId();
  // With a caption selected, it applies to that caption unless All captions is chosen.
  const [scopeFor, setScopeFor] = useState({ id: null, scope: 'this' });
  const scope = selectedId ? (scopeFor.id === selectedId ? scopeFor.scope : 'this') : 'all';
  const eventId = scope === 'this' ? selectedId : null;
  const own = eventId ? hasOwnCaption3d(eventId) : false;

  return (
    <Transform3DCard
      idPrefix="caption" layerId="captions" api={CAPTION_3D_API}
      value={caption3dValue(eventId)}
      keyframed={eventId ? isCaption3dKeyframed(eventId) : false}
      onChange={(fields, o) => setCaption3d(eventId, fields, o)}
    >
      {selectedId ? (
        <div className="flex gap-2" role="group" aria-label="Apply to" id="caption-3d-scope">
          {[['this', 'This caption'], ['all', 'All captions']].map(([value, label]) => (
            <button
              key={value} type="button" data-caption-3d-scope={value} aria-pressed={scope === value}
              className={`${TOGGLE_BTN_BASE} ${scope === value ? TOGGLE_BTN_ON : TOGGLE_BTN_OFF}`}
              onClick={() => setScopeFor({ id: selectedId, scope: value })}
            >{label}</button>
          ))}
        </div>
      ) : (
        <p className={HINT}>Tilt, turn or push back every caption. Select one caption on the video to give it its own.</p>
      )}
      {own && (
        <button type="button" id="caption-3d-clear-own" className={SECONDARY_BTN} onClick={() => clearOwnCaption3d(eventId)}>
          Use every caption’s 3D
        </button>
      )}
    </Transform3DCard>
  );
}
