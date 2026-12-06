/**
 * FADES (V2.9.27) — ONE card for every object's fade in and fade out: the
 * video, a picture, a shape, a text, a caption (this one or all of them).
 * Each object brings its own target (src/js/components/basicTransform.js's
 * *FadesTarget): { key, get() → { fadeIn, fadeOut }, set(fields, options) }.
 * A fade is on top of the object's opacity and any entrance or exit motion,
 * and the same in the preview and the export. One Undo per drag.
 */
import { useSyncExternalStore } from 'react';
import { subscribe } from '../js/state.js';
import { CARD, SECTION_TITLE, HINT, GestureSlider } from './LayerInspectorControls.jsx';
import { FADE_MAX_SECONDS } from '../../shared/adjust.js';

// Everything a fade is stored in.
const WATCHED = ['videoTransform', 'imageLayers', 'shapeLayers', 'graphicLayers', 'textElements', 'captionTransforms', 'captionFadeIn', 'captionFadeOut'];
const subscribeWatched = (onChange) => {
  const stops = WATCHED.map((key) => subscribe(key, onChange));
  return () => stops.forEach((stop) => stop());
};

const seconds = (v) => (v > 0 ? `${v.toFixed(1)} s` : 'Off');

/**
 * @param {{ target: object, idPrefix: string, hint?: string, children?: any }} props
 *   children: what belongs above the sliders (a scope choice).
 */
export function FadesCard({ target, idPrefix, hint = null, children = null }) {
  // Re-rendered whenever its values change.
  const snapshot = useSyncExternalStore(subscribeWatched, () => { const f = target.get(); return `${target.key}|${f.fadeIn}|${f.fadeOut}`; });
  const [, fadeIn, fadeOut] = snapshot.split('|').map(Number);
  return (
    <div className={CARD} id={`${idPrefix}-fades`}>
      <span className={SECTION_TITLE}>Fades</span>
      {hint && <p className={HINT}>{hint}</p>}
      {children}
      <GestureSlider id={`${idPrefix}-fade-in`} label="Fade in" value={fadeIn} min={0} max={FADE_MAX_SECONDS} step={0.1}
        format={seconds} write={(v, o) => target.set({ fadeIn: v }, o)} />
      <GestureSlider id={`${idPrefix}-fade-out`} label="Fade out" value={fadeOut} min={0} max={FADE_MAX_SECONDS} step={0.1}
        format={seconds} write={(v, o) => target.set({ fadeOut: v }, o)} />
    </div>
  );
}
