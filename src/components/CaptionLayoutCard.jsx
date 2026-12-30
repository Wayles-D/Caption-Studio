/**
 * ONE CAPTION'S OWN LAYOUT (V2.9.132): with a caption selected, how its words
 * are laid out, how big its big words are and where its rows stand, without
 * touching the other captions (which follow Layout, above).
 */
import { appState, updateState } from '../js/state.js';
import { captionOverrideKey, CAPTION_LAYOUT_FIELDS } from '../../shared/captionTransform.js';
import { useCaptionScope } from './CaptionScope.jsx';
import { CARD, SECTION_TITLE, GROUP_LABEL, SECONDARY_BTN, Choice } from './LayerInspectorControls.jsx';

const LAYOUTS = [['flow', 'Flow'], ['emphasis', 'Emphasis'], ['hierarchy', 'Hierarchy'], ['stacked', 'Stacked']];
const pick = (list) => list.map(([value, label]) => ({ value, label }));

/** Writes a caption's own layout fields; null takes one back to every caption's. */
export function setCaptionLayoutFields(eventId, fields) {
  const key = captionOverrideKey(eventId);
  const own = { ...(appState.captionTransforms?.[key] || {}), ...fields };
  Object.keys(fields).forEach((k) => { if (own[k] == null) delete own[k]; });
  updateState({ captionTransforms: { ...appState.captionTransforms, [key]: own } });
}

export function CaptionLayoutCard() {
  const { selectedId } = useCaptionScope(['captionLayout', 'emphasisSize', 'stackAlign']);
  if (!selectedId) return null;
  const own = appState.captionTransforms?.[captionOverrideKey(selectedId)] || {};
  const at = (field) => own[field] ?? appState[field];
  const set = (field) => (value) => setCaptionLayoutFields(selectedId, { [field]: value });
  const layout = at('captionLayout') || 'flow';
  const row = (field, label, options, columns) => (
    <div className="flex flex-col gap-1.5">
      <span className={GROUP_LABEL}>{label}</span>
      <Choice idPrefix={`caption-own-${field.toLowerCase()}`} label={label} columns={columns} value={at(field)} options={pick(options)} onChoose={set(field)} />
    </div>
  );
  return (
    <div className={CARD} id="caption-own-layout">
      <span className={SECTION_TITLE}>This caption’s layout</span>
      {row('captionLayout', 'Layout', LAYOUTS, 2)}
      {layout !== 'flow' && row('emphasisSize', 'Keyword size', [['medium', 'Medium'], ['large', 'Large']], 2)}
      {layout === 'stacked' && row('stackAlign', 'Rows', [['stagger', 'Stepped'], ['left', 'Left'], ['center', 'Center'], ['right', 'Right']], 2)}
      {CAPTION_LAYOUT_FIELDS.some((f) => own[f] != null) && (
        <button type="button" id="caption-own-layout-clear" className={SECONDARY_BTN}
          onClick={() => setCaptionLayoutFields(selectedId, Object.fromEntries(CAPTION_LAYOUT_FIELDS.map((f) => [f, null])))}>
          Same as the other captions
        </button>
      )}
    </div>
  );
}
