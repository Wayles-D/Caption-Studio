/**
 * THE BASIC CARD (V2.9.24) — ONE card for moving, sizing, turning and fading
 * every visual object: captions, words, texts and scene cards, pictures,
 * shapes and the video. Each object brings its own TARGET
 * (src/js/components/basicTransform.js), which says which of those apply to
 * it — the card shows exactly those, so nothing is offered twice and nothing
 * that does not apply is shown. The same card on desktop and phone (the
 * panels open as a side panel or a bottom sheet from the same code).
 *
 * On an object that already has keyframes the values are the ones at the
 * playhead, and a change becomes a keyframe there. One Undo per drag.
 */
import { useRef, useSyncExternalStore } from 'react';
import { subscribe, captureDocument, commitAsOneUndo } from '../js/state.js';
import { usePlayheadTime } from '../lib/usePlayheadTime.js';
import { CARD, SECTION_TITLE, HINT, GROUP_LABEL, SLIDER, VALUE_BADGE, SECONDARY_BTN } from './LayerInspectorControls.jsx';
import { Icon } from './Icon.jsx';
import { flickerFromPlayhead } from '../js/components/basicTransform.js';

// Everything an object's position, size, turn or opacity is stored in.
const WATCHED = ['captionTransforms', 'textElements', 'videoTransform', 'imageLayers', 'shapeLayers', 'graphicLayers', 'captionOpacity', 'captionScale', 'rotation', 'customPosX', 'customPosY', 'position'];

const subscribeWatched = (onChange) => {
  const stops = WATCHED.map((key) => subscribe(key, onChange));
  return () => stops.forEach((stop) => stop());
};

function Row({ def, target }) {
  const gesture = useRef(null);
  const value = target.get(def.key);
  const end = () => { if (gesture.current) { commitAsOneUndo(gesture.current); gesture.current = null; } };
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={def.id} className={GROUP_LABEL}>{def.label}</label>
      <div className="flex items-center gap-2">
        <input
          id={def.id} type="range" min={def.min} max={def.max} step={def.step} className={SLIDER}
          value={Math.min(def.max, Math.max(def.min, value))}
          onPointerDown={() => { gesture.current = captureDocument(); }}
          onPointerUp={end} onPointerCancel={end} onBlur={end}
          onChange={(e) => target.set(def.key, Number(e.target.value), { recordHistory: !gesture.current })}
        />
        <span className={VALUE_BADGE}>{def.format(value)}</span>
      </div>
    </div>
  );
}

/**
 * @param {{ target: object, idPrefix: string, title?: string, hint?: string, children?: any }} props
 *   children: what belongs above the sliders (a scope choice, quick placements).
 */
export function BasicCard({ target, idPrefix, title = 'Basic', hint = null, children = null }) {
  // Re-rendered whenever one of its values (or whether it is keyframed) changes.
  useSyncExternalStore(subscribeWatched, () => `${target.key}|${target.keyed()}|${target.fields.map((f) => target.get(f.key)).join('|')}`);
  const keyed = target.keyed();
  // Following the playhead only when the values move with it.
  usePlayheadTime(keyed);
  return (
    <div className={CARD} id={`${idPrefix}-basic`} data-basic-target={target.key}>
      <div className="flex items-center justify-between gap-2">
        <span className={SECTION_TITLE}>{title}</span>
        {keyed && (
          <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-[var(--accent-color)]" title="Keyframed: values at the playhead; a change becomes a keyframe there">
            <Icon name="keyframe" size={12} />Keyframed
          </span>
        )}
      </div>
      {hint && <p className={HINT}>{hint}</p>}
      {children}
      {target.fields.map((def) => <Row key={def.key} def={def} target={target} />)}
      {target.flicker && (
        <div className="flex flex-col gap-1.5">
          <button type="button" id={`${idPrefix}-flicker`} className={`${SECONDARY_BTN} w-full`} onClick={() => flickerFromPlayhead(target)}>
            Flicker from the playhead
          </button>
          <p className={HINT}>Adds opacity keyframes over half a second so it snaps off and on. Move or delete them like any keyframe.</p>
        </div>
      )}
    </div>
  );
}
