/**
 * GLASS (V2.9.30, shared/glass.js) — the one card graphics, shapes and
 * pictures share: glass on or off and how frosted it is. The video behind
 * the glass is really blurred, in the preview and the export. A picture's
 * card adds its own controls (how far it reaches, its tint) as children.
 */
import { CARD, SECTION_TITLE, HINT, Toggle, GestureSlider } from './LayerInspectorControls.jsx';
import { DEFAULT_FROST } from '../../shared/glass.js';

/**
 * @param {object|null} glass the layer's glass (null when it has none)
 * @param {(on:boolean)=>void} onToggle
 * @param {(fields:object, options:object)=>void} onChange writes glass fields
 */
export function GlassCard({ idPrefix, glass, hint, onToggle, onChange, children = null }) {
  const on = !!glass?.enabled;
  return (
    <div className={CARD} id={`${idPrefix}-glass`}>
      <span className={SECTION_TITLE}>Glass</span>
      <p className={HINT}>{hint}</p>
      <Toggle id={`${idPrefix}-glass-toggle`} label="Glass" on={on} onChange={onToggle} />
      {on && (
        <>
          <GestureSlider id={`${idPrefix}-glass-frost`} label="Frost" value={glass.frost ?? DEFAULT_FROST} min={0} max={100} step={10}
            format={(v) => (v > 0 ? `${v}%` : 'Clear')} write={(v, o) => onChange({ frost: v }, o)} />
          {children}
        </>
      )}
    </div>
  );
}
