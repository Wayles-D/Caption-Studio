/**
 * SEVERAL PARTS PICKED (V2.9.118): what can be done to them together, in place of
 * one part's settings: line them up, space them evenly, group them, give them one animation a
 * moment apart, one colour. shared/motionStudio/arrange.js does the sums.
 */
import { useState } from 'react';
import * as motionLayers from '../../js/components/motionLayers.js';
import { duplicatePicked, groupPicked } from '../../js/components/motionPicked.js';
import { findNode, valueAt, setValue, ANIMATION_PRESETS, PRESET_GROUPS } from '../../../shared/motionStudio/edit.js';
import { alignParts, spaceParts, spaceBetween, animateParts, removeParts, colourPath, placeable } from '../../../shared/motionStudio/arrange.js';
import { Icon } from '../Icon.jsx';
import { NumberField, SelectRow, editTime } from '../MotionParts.jsx';
import { CARD, SECTION_TITLE, HINT, GROUP_LABEL, SECONDARY_BTN, SMALL_BTN, Choice, Toggle, ColorRow } from '../LayerInspectorControls.jsx';

const WAYS = [
  { how: 'left', label: 'Line up the left edges', frame: 'Left side of the frame' }, { how: 'center', label: 'Line up the middles, across', frame: 'Middle of the frame, across' }, { how: 'right', label: 'Line up the right edges', frame: 'Right side of the frame' },
  { how: 'top', label: 'Line up the tops', frame: 'Top of the frame' }, { how: 'middle', label: 'Line up the middles, up and down', frame: 'Middle of the frame, up and down' }, { how: 'bottom', label: 'Line up the bottoms', frame: 'Bottom of the frame' }
];

/** The six ways to line up, in one row. */
export function AlignRow({ idPrefix, toFrame = true, onAlign }) {
  return (
    <div className="grid grid-cols-6 gap-1" role="group" aria-label={toFrame ? 'Place on the frame' : 'Line up'}>
      {WAYS.map(({ how, label, frame }) => (
        <button key={how} type="button" id={`${idPrefix}-${how}`} aria-label={toFrame ? frame : label} title={toFrame ? frame : label}
          className={`${SMALL_BTN} h-ctl px-0 inline-flex items-center justify-center`} onClick={() => onAlign(how)}>
          <Icon name={`align-${how}`} size={16} />
        </button>
      ))}
    </div>
  );
}

export function SeveralCard({ layer, ids, playhead }) {
  const [to, setTo] = useState('parts');
  const [move, setMove] = useState('');
  const [apart, setApart] = useState(0.1);
  const [backwards, setBackwards] = useState(false);
  const [openField, setOpenField] = useState(null);
  const scene = layer.scene;
  const t = editTime(layer, playhead);
  const length = layer.end - layer.start;
  const edit = (fn, o) => motionLayers.editMotionScene(layer.id, fn, o);
  const space = spaceBetween(scene, ids, t);
  const placed = placeable(scene, ids).length;
  const coloured = ids.map((id) => ({ id, path: colourPath(findNode(scene, id), t) })).filter((c) => c.path);
  const animate = (preset, gap = apart, back = backwards) => {
    setMove(preset);
    if (preset) edit((s) => animateParts(s, ids, preset, { t, length, apart: gap, backwards: back }));
  };
  const wide = `${SECONDARY_BTN} inline-flex items-center justify-center gap-1.5`;
  return (
    <>
      <div className={CARD} id="motion-several">
        <span className={SECTION_TITLE}>{ids.length} parts picked</span>
        {placed === 0 && <p className={HINT}>These stand in a row or column, which keeps them lined up and spaced itself. Pick the group to change it.</p>}
        {placed > 0 && <>
        <span className={GROUP_LABEL}>Line up</span>
        <AlignRow idPrefix="motion-align" toFrame={to === 'frame'} onAlign={(how) => edit((s) => alignParts(s, ids, how, t, { to }))} />
        <Choice idPrefix="motion-align-to" label="With" columns={2} value={to} onChoose={setTo} options={[{ value: 'parts', label: 'Each other' }, { value: 'frame', label: 'The frame' }]} />
        <span className={`${GROUP_LABEL} mt-1`}>The same space between them</span>
        <div className="grid grid-cols-2 gap-2">
          <button type="button" id="motion-space-across" disabled={placed < 3} className={`${wide} disabled:opacity-40`} onClick={() => edit((s) => spaceParts(s, ids, 'x', { t }))}><Icon name="space-across" size={15} /> Across</button>
          <button type="button" id="motion-space-down" disabled={placed < 3} className={`${wide} disabled:opacity-40`} onClick={() => edit((s) => spaceParts(s, ids, 'y', { t }))}><Icon name="space-down" size={15} /> Down</button>
        </div>
        {space && <NumberField id="motion-space-gap" label={space.axis === 'y' ? 'Space, up and down' : 'Space, across'} unit="px" digits={0} value={space.gap} onCommit={(v) => edit((s) => spaceParts(s, ids, space.axis, { gap: v, t }))} />}
        <p className={HINT}>A part that moves keeps its movement: all of it goes to the new place.</p>
        </>}
      </div>
      <div className={CARD} id="motion-several-animate">
        <span className={SECTION_TITLE}>Animate them together</span>
        <SelectRow id="motion-several-move" label="Animation" value={move} onChange={(v) => animate(v)}
          options={[{ value: '', label: 'Pick one…' }, ...PRESET_GROUPS.flatMap((g) => ANIMATION_PRESETS.filter((p) => p.group === g.id && !p.needs && !p.byHand).map((p) => ({ value: p.id, label: `${g.label}: ${p.label}` })))]} />
        <NumberField id="motion-several-apart" label="Each one later by" unit="s" min={0} max={5} digits={2} value={apart} onCommit={(v) => { setApart(v); if (move) animate(move, v); }} />
        <Toggle id="motion-several-backwards" label="Last one first" on={backwards} onChange={(on) => { setBackwards(on); if (move) animate(move, apart, on); }} />
        <p className={HINT}>It starts at the playhead and goes across, or down when they stand under each other.</p>
      </div>
      <div className={CARD} id="motion-several-more">
        {coloured.length > 0 && (
          <ColorRow id="motion-several-colour" label="One colour for all" value={String(valueAt(findNode(scene, coloured[0].id), coloured[0].path, t) || '#FFFFFF').toUpperCase()} openField={openField} setOpenField={setOpenField}
            apply={(hex, o) => edit((s) => coloured.reduce((n, c) => setValue(n, c.id, c.path, hex, t), s), o)} />
        )}
        <div className="grid grid-cols-2 gap-2">
          <button type="button" id="motion-several-group" className={wide} title="Ctrl+G" onClick={() => groupPicked(layer.id)}><Icon name="group" size={15} /> Group</button>
          <button type="button" id="motion-several-duplicate" className={wide} title="Ctrl+D" onClick={() => duplicatePicked(layer.id)}><Icon name="duplicate" size={15} /> Duplicate</button>
        </div>
        <button type="button" id="motion-several-delete" className={`${wide} hover:text-[var(--error)]`} onClick={() => { edit((s) => removeParts(s, ids)); motionLayers.selectMotionNode(null); }}><Icon name="trash" size={15} /> Delete {ids.length} parts</button>
      </div>
    </>
  );
}
