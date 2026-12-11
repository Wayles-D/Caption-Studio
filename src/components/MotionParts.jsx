/**
 * BUILDING A MOTION BY HAND (Motion Studio, Stage 3) — the three cards the
 * Motion Studio panel shows for a motion made of parts:
 *
 *   PartsCard      every part of the scene as a tree, front-most first (the
 *                  order it is stacked in): pick one, add one, and each row's
 *                  actions in one menu (duplicate, bring forward / send back,
 *                  show or hide on the video, delete);
 *   PartCard       the picked part's properties — where it is, its shape (pick
 *                  another at a keyframe and it MORPHS into it), colours, outline
 *                  and how much of it is drawn, its words, how it fits the video,
 *                  what it sits inside, what it is seen through, the path it
 *                  rides and whether it rolls. Each animatable value has its
 *                  diamond: once a value has keyframes, changing it writes a
 *                  keyframe at the playhead (After Effects' stopwatch);
 *   KeyframesCard  the part's keyframes on a strip per property: click one to
 *                  go to it, drag it to retime it, and set the curve INTO it with
 *                  the shared Easing picker (presets, a custom curve you drag,
 *                  or a spring).
 *
 * Every write goes through shared/motionStudio/edit.js (pure) and
 * motionLayers.editMotionScene: one Undo per change, one per drag.
 */
import { useRef, useState } from 'react';
import { captureDocument, commitAsOneUndo } from '../js/state.js';
import * as motionLayers from '../js/components/motionLayers.js';
import { startDrawingPath, stopDrawingPath } from '../js/components/motionOverlay.js';
import { seekTimeline } from '../js/timelineClock.js';
import { appState } from '../js/state.js';
import {
  findNode, valueAt, isAnimated, hasKeyAt, toggleKey, setValue, animatedProps, neighbourKey, moveKey, setKeyEasing, deleteKey,
  addNode, removeNode, duplicateNode, moveNodeOrder, setParent, setNodeFields, subtreeIds, defaultSpec, stopFollowing, KEY_TOLERANCE
} from '../../shared/motionStudio/edit.js';
import { isClosedSpec } from '../../shared/motionStudio/paths.js';
import { DEFAULT_KEY_EASING } from '../../shared/motionStudio/props.js';
import { Popover, PopoverTrigger, PopoverContent } from './ui/popover.jsx';
import { Icon } from './Icon.jsx';
import { RowActions } from './RowActions.jsx';
import { EasingPicker } from './EasingPicker.jsx';
import { CARD, SECTION_TITLE, HINT, GROUP_LABEL, INPUT, SELECT, SECONDARY_BTN, ColorRow, Choice, Toggle } from './LayerInspectorControls.jsx';

// --- Labels --------------------------------------------------------------------------------

const PROP_LABELS = {
  'transform.x': 'Across', 'transform.y': 'Up and down', 'transform.scale': 'Size', 'transform.scaleX': 'Width stretch',
  'transform.scaleY': 'Height stretch', 'transform.rotation': 'Turn', 'transform.skewX': 'Slant', 'transform.opacity': 'Opacity',
  'transform.anchorX': 'Pivot across', 'transform.anchorY': 'Pivot up and down',
  shape: 'Shape', 'fill.color': 'Fill colour', 'stroke.color': 'Outline colour', 'stroke.width': 'Outline width',
  'stroke.trimStart': 'Drawn from', 'stroke.trimEnd': 'Drawn to', 'stroke.trimOffset': 'Drawn offset',
  'text.content': 'Words', 'text.size': 'Text size', 'text.color': 'Text colour',
  'media.w': 'Video width', 'media.h': 'Video height', 'follow.progress': 'Along the path'
};
export const propLabel = (root) => PROP_LABELS[root] || root.split('.').pop().replace(/([A-Z])/g, ' $1').replace(/^./, (c) => c.toUpperCase());

const SHAPE_OPTIONS = [
  { value: 'ellipse', label: 'Circle', icon: 'circle' },
  { value: 'rect', label: 'Square', icon: 'square' },
  { value: 'star', label: 'Star', icon: 'star' },
  { value: 'polygon', label: 'Hexagon', icon: 'hexagon' },
  { value: 'line', label: 'Line', icon: 'line' },
  { value: 'glyph', label: 'Letter', icon: 'text' }
];
const ADD_OPTIONS = [
  ...SHAPE_OPTIONS.filter((o) => o.value !== 'glyph').map((o) => ({ ...o, kind: 'shape' })),
  { value: 'text', label: 'Text', icon: 'text', kind: 'text' },
  { value: 'media', label: 'The video', icon: 'video', kind: 'media' },
  { value: 'group', label: 'Group', icon: 'group', kind: 'group' }
];

function partIcon(node) {
  if (node.kind === 'group') return 'group';
  if (node.kind === 'text') return 'text';
  if (node.kind === 'media') return 'video';
  const type = (node.shape?.k ? node.shape.k[0].v : node.shape)?.type;
  if (node.visible === false && type === 'svg') return 'route';
  return SHAPE_OPTIONS.find((o) => o.value === type)?.icon || 'shapes';
}

const KIND_LABELS = { group: 'Group', text: 'Text', media: 'Video', shape: 'Shape' };

// --- Shared bits ---------------------------------------------------------------------------

/** The scene time to edit at: the playhead inside the motion (held to its ends). */
function editTime(layer, playhead) {
  return Math.max(0, Math.min(layer.end - layer.start, playhead - layer.start));
}

/** The diamond: start animating, add a key here, or remove the key here. */
function KeyButton({ node, path, t, label, onToggle }) {
  const animated = isAnimated(node, path);
  const here = animated && hasKeyAt(node, path, t);
  const name = here ? `Remove the keyframe for ${label}` : animated ? `Add a keyframe for ${label}` : `Animate ${label}`;
  return (
    <button
      type="button" aria-label={name} title={name} aria-pressed={here} data-key-path={path}
      onClick={onToggle}
      className={`inline-flex items-center justify-center w-11 h-11 -my-2 -mr-2 shrink-0 rounded-[var(--radius-sm)] border-0 bg-transparent cursor-pointer
        ${here ? 'text-[var(--accent-color)]' : animated ? 'text-[var(--text-primary)]' : 'text-[var(--text-secondary)]'} hover:bg-[var(--bg-input)]
        focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--accent-color)]`}
    >
      <Icon name={here ? 'keyframe' : animated ? 'keyframe-add' : 'keyframe'} size={15} strokeWidth={here ? 2.6 : 2} />
    </button>
  );
}

/**
 * A mark beside a setting that has code on it (Stage 4, ./MotionCode.jsx):
 * shows it is driven by code and jumps to that code.
 */
function CodeMark({ node, path }) {
  if (!node?.code?.[path]) return null;
  const label = `${propLabel(path)} is driven by code. Go to the code`;
  return (
    <button type="button" data-code-mark={path} aria-label={label} title={label}
      className="inline-flex items-center justify-center w-8 h-11 -my-2 shrink-0 rounded-[var(--radius-sm)] border-0 bg-transparent cursor-pointer text-[var(--accent-color)] hover:bg-[var(--bg-input)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--accent-color)]"
      onClick={() => {
        const el = document.getElementById(`motion-code-${path.replace(/\./g, '-')}`);
        el?.scrollIntoView({ block: 'center', behavior: 'smooth' });
        el?.focus({ preventScroll: true });
      }}>
      <Icon name="braces" size={14} />
    </button>
  );
}

/** A number typed in: written on Enter or when the field is left; friendly errors inline. */
function NumberField({ id, label, value, unit = '', min = -Infinity, max = Infinity, digits = 1, onCommit, keyButton }) {
  const [draft, setDraft] = useState(null);
  const shown = draft ?? (Number.isFinite(value) ? String(Math.round(value * 10 ** digits) / 10 ** digits) : '');
  const parsed = draft == null ? null : Number(String(draft).replace(',', '.'));
  const error = draft == null ? null
    : !String(draft).trim() || !Number.isFinite(parsed) ? 'Enter a number.'
      : parsed < min ? `Use ${min}${unit} or more.`
        : parsed > max ? `Use ${max}${unit} or less.` : null;
  const commit = () => {
    if (draft == null || error) return;
    setDraft(null);
    if (parsed !== value) onCommit(parsed);
  };
  return (
    <div className="flex flex-col gap-1">
      <div className="flex items-center gap-2">
        <label htmlFor={id} className={`${GROUP_LABEL} flex-1`}>{label}</label>
        <div className="flex items-center gap-1 w-[112px]">
          <input
            id={id} inputMode="decimal" className={`${INPUT} h-8 text-right`} value={shown}
            aria-invalid={error ? 'true' : 'false'} aria-describedby={error ? `${id}-error` : undefined}
            onChange={(e) => setDraft(e.target.value)} onBlur={commit}
            onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); commit(); } if (e.key === 'Escape') setDraft(null); }}
          />
          {unit && <span className="text-[11px] text-[var(--text-secondary)] w-3">{unit}</span>}
        </div>
        {keyButton}
      </div>
      {error && <span id={`${id}-error`} role="alert" className="text-[12px] text-[var(--error)]">{error}</span>}
    </div>
  );
}

/** Words typed in, written on Enter or leaving the field; never empty when `required`. */
function TextRow({ id, label, value, required = false, max = 200, onCommit, keyButton }) {
  const [draft, setDraft] = useState(null);
  const error = draft == null ? null
    : required && !draft.trim() ? `Type ${label.toLowerCase() === 'name' ? 'a name' : 'at least one letter'}.`
      : draft.length > max ? `Keep it to ${max} characters or fewer.` : null;
  const commit = () => {
    if (draft == null || error) return;
    setDraft(null);
    if (draft !== value) onCommit(draft);
  };
  return (
    <div className="flex flex-col gap-1">
      <div className="flex items-center gap-2">
        <label htmlFor={id} className={`${GROUP_LABEL} w-[72px] shrink-0`}>{label}</label>
        <input
          id={id} type="text" className={`${INPUT} h-8 flex-1`} value={draft ?? value ?? ''}
          aria-invalid={error ? 'true' : 'false'} aria-describedby={error ? `${id}-error` : undefined}
          onChange={(e) => setDraft(e.target.value)} onBlur={commit}
          onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); commit(); } if (e.key === 'Escape') setDraft(null); }}
        />
        {keyButton}
      </div>
      {error && <span id={`${id}-error`} role="alert" className="text-[12px] text-[var(--error)]">{error}</span>}
    </div>
  );
}

function SelectRow({ id, label, value, options, onChange }) {
  return (
    <div className="flex items-center gap-2">
      <label htmlFor={id} className={`${GROUP_LABEL} w-[96px] shrink-0`}>{label}</label>
      <select id={id} className={`${SELECT} flex-1`} value={value} onChange={(e) => onChange(e.target.value)}>
        {options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
      </select>
    </div>
  );
}

// --- The parts list ------------------------------------------------------------------------

/** Rows top-first: siblings front-most first, each part followed by what is inside it. */
function rowsFrontFirst(scene) {
  const kids = new Map();
  const roots = [];
  scene.nodes.forEach((nd) => {
    if (nd.parent) { if (!kids.has(nd.parent)) kids.set(nd.parent, []); kids.get(nd.parent).push(nd); } else roots.push(nd);
  });
  const rows = [];
  const visit = (nd, depth) => {
    rows.push({ node: nd, depth });
    (kids.get(nd.id) || []).slice().reverse().forEach((c) => visit(c, depth + 1));
  };
  roots.slice().reverse().forEach((nd) => visit(nd, 0));
  return rows;
}

function AddPartMenu({ layer, parentId }) {
  const [open, setOpen] = useState(false);
  const add = (opt) => {
    setOpen(false);
    let id = null;
    motionLayers.editMotionScene(layer.id, (scene) => {
      const r = addNode(scene, { kind: opt.kind, shapeType: opt.value, parent: parentId || null });
      id = r.id;
      return r.scene;
    });
    if (id) motionLayers.selectMotionNode(id);
  };
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button type="button" id="motion-add-part" aria-haspopup="menu" aria-expanded={open} className={`${SECONDARY_BTN} px-3 h-8 inline-flex items-center gap-1.5`}>
          <Icon name="plus" size={14} /> Add
        </button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-[220px] p-2">
        <div role="menu" aria-label="Add a part" className="grid grid-cols-2 gap-1">
          {ADD_OPTIONS.map((opt) => (
            <button
              key={opt.value} type="button" role="menuitem" data-add-part={opt.value}
              className="flex items-center gap-2 h-9 px-2 rounded-[var(--radius-sm)] border-0 bg-transparent text-left text-[13px] cursor-pointer text-[var(--text-primary)] hover:bg-[var(--bg-input)] focus-visible:bg-[var(--bg-input)] outline-none"
              onClick={() => add(opt)}
            >
              <Icon name={opt.icon} size={15} /> {opt.label}
            </button>
          ))}
        </div>
        {parentId && <p className={`${HINT} mt-2`}>It goes inside the picked part.</p>}
      </PopoverContent>
    </Popover>
  );
}

export function PartsCard({ layer }) {
  const scene = layer.scene;
  const picked = appState.selectedMotionNodeId;
  const pickedNode = findNode(scene, picked);
  const rows = rowsFrontFirst(scene);
  const edit = (fn) => motionLayers.editMotionScene(layer.id, fn);
  return (
    <div className={CARD} id="motion-parts">
      <div className="flex items-center justify-between gap-2">
        <span className={SECTION_TITLE}>Parts</span>
        <AddPartMenu layer={layer} parentId={pickedNode?.kind === 'group' ? pickedNode.id : null} />
      </div>
      {!rows.length && <p className={HINT}>No parts yet. Add a shape, some text or the video to start.</p>}
      {rows.length > 0 && (
        <ul className="flex flex-col gap-0.5 m-0 p-0 list-none" role="listbox" aria-label="Parts, front-most first">
          {rows.map(({ node, depth }) => {
            const selected = node.id === picked;
            const hidden = node.visible === false;
            return (
              <li key={node.id} role="option" aria-selected={selected} data-part-id={node.id}
                className={`flex items-center gap-1.5 min-h-9 pr-1 rounded-[var(--radius-sm)] border cursor-pointer
                  ${selected ? 'border-[var(--accent-color)] bg-[var(--bg-input)]' : 'border-transparent hover:bg-[var(--bg-input)]'}`}
                style={{ paddingLeft: 8 + depth * 14 }}
                tabIndex={0}
                onClick={() => motionLayers.selectMotionNode(node.id)}
                onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); motionLayers.selectMotionNode(node.id); } }}
              >
                <span className={hidden ? 'text-[var(--text-secondary)]' : 'text-[var(--text-primary)]'}><Icon name={partIcon(node)} size={14} /></span>
                <span className={`flex-1 truncate text-[13px] ${hidden ? 'text-[var(--text-secondary)] italic' : 'text-[var(--text-primary)]'}`}>{node.name || KIND_LABELS[node.kind]}</span>
                {hidden && <span className="text-[11px] text-[var(--text-secondary)]">Hidden</span>}
                {animatedProps(node).length > 0 && <span title="Animated" className="text-[var(--text-secondary)]"><Icon name="keyframe" size={11} /></span>}
                <RowActions
                  label={`More actions for ${node.name || KIND_LABELS[node.kind]}`}
                  items={[
                    { label: 'Duplicate', icon: 'duplicate', onSelect: () => { let id = null; edit((s) => { const r = duplicateNode(s, node.id); id = r.id; return r.scene; }); if (id) motionLayers.selectMotionNode(id); } },
                    { label: 'Bring forward', icon: 'arrow-up', onSelect: () => edit((s) => moveNodeOrder(s, node.id, 'up')) },
                    { label: 'Send back', icon: 'arrow-down', onSelect: () => edit((s) => moveNodeOrder(s, node.id, 'down')) },
                    { label: hidden ? 'Show on the video' : 'Hide on the video', icon: hidden ? 'show' : 'hide', onSelect: () => edit((s) => setNodeFields(s, node.id, { visible: hidden })) },
                    { label: 'Delete', icon: 'trash', danger: true, onSelect: () => edit((s) => removeNode(s, node.id)) }
                  ]}
                />
              </li>
            );
          })}
        </ul>
      )}
      <p className={HINT}>Pick a part to change it here and drag it on the video. A hidden part, like a path, is never drawn.</p>
    </div>
  );
}

// --- The picked part -----------------------------------------------------------------------

export function PartCard({ layer, playhead }) {
  const [openField, setOpenField] = useState(null);
  const scene = layer.scene;
  const node = findNode(scene, appState.selectedMotionNodeId);
  if (!node) return null;
  const t = editTime(layer, playhead);
  const outside = playhead < layer.start || playhead > layer.end;
  const id = node.id;
  const edit = (fn, o) => motionLayers.editMotionScene(layer.id, fn, o);
  const set = (path, v, o) => edit((s) => setValue(s, id, path, v, t), o);
  const key = (path) => (
    <>
      <CodeMark node={node} path={path} />
      <KeyButton node={node} path={path} t={t} label={propLabel(path).toLowerCase()} onToggle={() => edit((s) => toggleKey(s, id, path, t))} />
    </>
  );
  const num = (path, label, o = {}) => {
    const scale = o.scale ?? 1;
    const v = Number(valueAt(node, path, t));
    return (
      <NumberField key={path} id={`motion-part-${path.replace(/\./g, '-')}`} label={label} unit={o.unit} min={o.min} max={o.max} digits={o.digits ?? 1}
        value={Number.isFinite(v) ? v * scale : 0}
        onCommit={(x) => set(path, x / scale)} keyButton={o.noKey ? null : key(o.keyPath || path)} />
    );
  };
  const colour = (path, label) => (
    <div className="flex items-center gap-2" key={path}>
      <div className="flex-1">
        <ColorRow id={`motion-part-${path.replace(/\./g, '-')}`} label={label} value={String(valueAt(node, path, t) || '#FFFFFF').toUpperCase()}
          openField={openField} setOpenField={setOpenField} apply={(hex, o) => set(path, hex, o)} />
      </div>
      {key(path)}
    </div>
  );

  const spec = node.shape ? valueAt(node, 'shape', t) : null;
  const shapeType = spec?.type;
  const others = scene.nodes.filter((nd) => nd.id !== id);
  const inside = subtreeIds(scene, id);
  const nameOf = (nid) => findNode(scene, nid)?.name || nid;
  const followTarget = node.follow?.target ? findNode(scene, node.follow.target) : null;
  const drawing = appState.motionPathDrawing?.nodeId === id;

  return (
    <>
      <div className={CARD} id="motion-part">
        <div className="flex items-center justify-between gap-2">
          <span className={SECTION_TITLE}>{KIND_LABELS[node.kind]}: {node.name}</span>
          <div className="flex items-center">
            <button type="button" className={`${SECONDARY_BTN} w-9 h-8 px-0 inline-flex items-center justify-center`} aria-label="Previous keyframe" title="Previous keyframe"
              onClick={() => { const k = neighbourKey(node, t, -1); if (k != null) seekTimeline(layer.start + k); }}>
              <Icon name="chevron-left" size={14} />
            </button>
            <button type="button" className={`${SECONDARY_BTN} w-9 h-8 px-0 ml-1 inline-flex items-center justify-center`} aria-label="Next keyframe" title="Next keyframe"
              onClick={() => { const k = neighbourKey(node, t, 1); if (k != null) seekTimeline(layer.start + k); }}>
              <Icon name="chevron-right" size={14} />
            </button>
          </div>
        </div>
        {outside && <p className={HINT} id="motion-part-outside">The playhead is outside this motion, so changes go to its nearest end.</p>}
        <TextRow id="motion-part-name" label="Name" required max={60} value={node.name} onCommit={(v) => edit((s) => setNodeFields(s, id, { name: v.trim() }))} />

        <span className={`${GROUP_LABEL} mt-1`}>Position and size</span>
        {num('transform.x', 'Across', { unit: 'px' })}
        {num('transform.y', 'Up and down', { unit: 'px' })}
        {num('transform.scale', 'Size', { unit: '%', scale: 100, min: 1, digits: 0 })}
        {num('transform.rotation', 'Turn', { unit: '°', digits: 0 })}
        {num('transform.opacity', 'Opacity', { unit: '%', scale: 100, min: 0, max: 100, digits: 0 })}
        <p className={HINT}>Drag it on the video too: the corners resize it and the round handle turns it.</p>
      </div>

      {node.kind === 'shape' && (
        <div className={CARD} id="motion-part-shape">
          <div className="flex items-center justify-between gap-2">
            <span className={SECTION_TITLE}>Shape</span>
            {key('shape')}
          </div>
          {shapeType === 'svg'
            ? <p className={HINT}>{node.visible === false ? 'A path drawn on the video.' : 'A custom outline (a morph in progress or a drawn path).'} Pick a shape below to turn it into one.</p>
            : null}
          <Choice idPrefix="motion-shape" label="Shape" columns={3} value={shapeType}
            options={SHAPE_OPTIONS.map((o) => ({ value: o.value, label: o.label }))}
            onChoose={(type) => {
              const size = Number(spec?.w) || Number(spec?.size) || 240;
              set('shape', defaultSpec(type, size));
            }} />
          <p className={HINT}>To morph: press the shape&apos;s diamond, move the playhead, then pick another shape.</p>
          {['ellipse', 'rect', 'star', 'polygon'].includes(shapeType) && (
            <>
              {num('shape.w', 'Width', { unit: 'px', min: 0, keyPath: 'shape', noKey: true })}
              {num('shape.h', 'Height', { unit: 'px', min: 0, keyPath: 'shape', noKey: true })}
            </>
          )}
          {shapeType === 'rect' && num('shape.r', 'Corner radius', { unit: 'px', min: 0, noKey: true })}
          {shapeType === 'star' && num('shape.points', 'Points', { min: 3, max: 24, digits: 0, noKey: true })}
          {shapeType === 'star' && num('shape.inner', 'Inner size', { unit: '%', scale: 100, min: 5, max: 100, digits: 0, noKey: true })}
          {shapeType === 'polygon' && num('shape.sides', 'Sides', { min: 3, max: 24, digits: 0, noKey: true })}
          {shapeType === 'glyph' && (
            <>
              <TextRow id="motion-part-letter" label="Letter" required max={2} value={spec.char} onCommit={(v) => set('shape.char', v.trim().slice(0, 2))} />
              {num('shape.size', 'Letter size', { unit: 'px', min: 4, noKey: true })}
            </>
          )}
          {(!spec || isClosedSpec(spec)) && node.visible !== false && colour('fill.color', 'Fill colour')}
        </div>
      )}

      {node.kind === 'shape' && node.visible !== false && (
        <div className={CARD} id="motion-part-outline">
          <span className={SECTION_TITLE}>Outline</span>
          {colour('stroke.color', 'Outline colour')}
          {num('stroke.width', 'Width', { unit: 'px', min: 0 })}
          {num('stroke.trimStart', 'Drawn from', { unit: '%', scale: 100, min: 0, max: 100, digits: 0 })}
          {num('stroke.trimEnd', 'Drawn to', { unit: '%', scale: 100, min: 0, max: 100, digits: 0 })}
          <p className={HINT}>Animate &quot;Drawn to&quot; from 0 to 100% and the outline draws itself on.</p>
        </div>
      )}

      {node.kind === 'text' && (
        <div className={CARD} id="motion-part-text">
          <span className={SECTION_TITLE}>Text</span>
          <TextRow id="motion-part-words" label="Words" required value={String(valueAt(node, 'text.content', t) ?? '')} onCommit={(v) => set('text.content', v)} keyButton={key('text.content')} />
          {num('text.size', 'Size', { unit: 'px', min: 4 })}
          {colour('text.color', 'Colour')}
        </div>
      )}

      {node.kind === 'media' && (
        <div className={CARD} id="motion-part-video">
          <span className={SECTION_TITLE}>Video</span>
          {num('media.w', 'Width', { unit: 'px', min: 1 })}
          {num('media.h', 'Height', { unit: 'px', min: 1 })}
          <Choice idPrefix="motion-video-fit" label="Fit" columns={3} value={valueAt(node, 'media.fit', t) || 'cover'}
            options={[{ value: 'cover', label: 'Fill' }, { value: 'contain', label: 'Fit' }, { value: 'stretch', label: 'Stretch' }]}
            onChoose={(v) => set('media.fit', v)} />
        </div>
      )}

      <div className={CARD} id="motion-part-links">
        <span className={SECTION_TITLE}>Links</span>
        <SelectRow id="motion-part-parent" label="Inside" value={node.parent || ''}
          options={[{ value: '', label: 'Nothing (top level)' }, ...others.filter((nd) => !inside.has(nd.id)).map((nd) => ({ value: nd.id, label: nd.name || nd.id }))]}
          onChange={(v) => edit((s) => setParent(s, id, v || null, t, { glyph: motionLayers.motionGlyphs.glyph }))} />
        <SelectRow id="motion-part-matte" label="Seen through" value={node.matte || ''}
          options={[{ value: '', label: 'Nothing (seen whole)' }, ...others.filter((nd) => nd.kind === 'shape' && !inside.has(nd.id)).map((nd) => ({ value: nd.id, label: nd.name || nd.id }))]}
          onChange={(v) => edit((s) => setNodeFields(s, id, { matte: v || undefined }))} />
        {node.kind === 'shape' && (
          <Toggle id="motion-part-mask" label="Parts inside show only within it" on={!!node.mask} onChange={(on) => edit((s) => setNodeFields(s, id, { mask: on }))} />
        )}
        <p className={HINT}>&quot;Inside&quot; makes it move, turn and grow with that part. &quot;Seen through&quot; shows it only where that shape is, like the video in a window.</p>
      </div>

      <div className={CARD} id="motion-part-path">
        <span className={SECTION_TITLE}>Path</span>
        {followTarget ? (
          <>
            <p className={HINT}>It rides along &quot;{nameOf(followTarget.id)}&quot;. Its position is now an offset from the path.</p>
            {num('follow.progress', 'Along the path', { unit: '%', scale: 100, min: 0, max: 100, digits: 0 })}
            <Toggle id="motion-part-orient" label="Turn with the path" on={!!valueAt(node, 'follow.orient', t)} onChange={(on) => edit((s) => setNodeFields(s, id, { follow: { ...findNode(s, id).follow, orient: on } }))} />
            <div className="flex gap-2">
              <button type="button" id="motion-part-redraw" className={`${SECONDARY_BTN} flex-1 inline-flex items-center justify-center gap-1.5`} onClick={() => startDrawingPath(layer.id, id)}>
                <Icon name="draw-path" size={14} /> Draw again
              </button>
              <button type="button" id="motion-part-unfollow" className={`${SECONDARY_BTN} flex-1`} onClick={() => edit((s) => stopFollowing(s, id, t, { glyph: motionLayers.motionGlyphs.glyph }))}>Stop following</button>
            </div>
          </>
        ) : (
          <>
            <button type="button" id="motion-part-draw-path" aria-pressed={drawing}
              className={`${SECONDARY_BTN} inline-flex items-center justify-center gap-1.5 ${drawing ? 'border-[var(--accent-color)] text-[var(--accent-color)]' : ''}`}
              onClick={() => (drawing ? stopDrawingPath() : startDrawingPath(layer.id, id))}>
              <Icon name="draw-path" size={14} /> {drawing ? 'Drawing: drag on the video (Esc stops)' : 'Draw a path on the video'}
            </button>
            <SelectRow id="motion-part-follow" label="Or ride along" value=""
              options={[{ value: '', label: 'Pick a shape…' }, ...others.filter((nd) => nd.kind === 'shape' && !inside.has(nd.id)).map((nd) => ({ value: nd.id, label: nd.name || nd.id }))]}
              onChange={(v) => { if (v) edit((s) => setNodeFields(setValue(setValue(s, id, 'transform.x', 0, t), id, 'transform.y', 0, t), id, { follow: { target: v, progress: { k: [{ t, v: 0 }, { t: Math.min(layer.end - layer.start, t + 2), v: 1, e: DEFAULT_KEY_EASING }] }, orient: false } })); }} />
            <p className={HINT}>It rides the path for two seconds from the playhead. Change that on its keyframes.</p>
          </>
        )}
        <Toggle id="motion-part-roll" label="Roll like a wheel as it moves" on={!!node.roll} onChange={(on) => edit((s) => setNodeFields(s, id, { roll: on ? true : undefined }))} />
      </div>
    </>
  );
}

// --- Keyframes -----------------------------------------------------------------------------

export function KeyframesCard({ layer, playhead }) {
  const [sel, setSel] = useState(null); // { root, t }
  const trackRefs = useRef(new Map());
  const node = findNode(layer.scene, appState.selectedMotionNodeId);
  if (!node) return null;
  const length = Math.max(0.1, layer.end - layer.start);
  const props = animatedProps(node);
  const t = playhead - layer.start;
  const selKey = sel && props.find((p) => p.root === sel.root)?.keys.find((k) => Math.abs(k.t - sel.t) < KEY_TOLERANCE);
  const edit = (fn, o) => motionLayers.editMotionScene(layer.id, fn, o);

  const startDrag = (e, root, keyT) => {
    e.preventDefault();
    const track = trackRefs.current.get(root);
    if (!track) return;
    const rect = track.getBoundingClientRect();
    const captured = captureDocument();
    let at = keyT; let moved = false;
    setSel({ root, t: keyT });
    const move = (ev) => {
      const next = Math.round(Math.max(0, Math.min(length, ((ev.clientX - rect.left) / rect.width) * length)) * 100) / 100;
      if (Math.abs(next - at) < 0.005) return;
      moved = true;
      edit((s) => moveKey(s, node.id, root, at, next), { recordHistory: false });
      at = next;
      setSel({ root, t: next });
    };
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      if (moved) commitAsOneUndo(captured);
      seekTimeline(layer.start + at);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };

  return (
    <div className={CARD} id="motion-keyframes">
      <span className={SECTION_TITLE}>Keyframes</span>
      {!props.length && <p className={HINT}>Nothing on this part is animated yet. Press a diamond next to a value to start.</p>}
      {props.length > 0 && (
        <div className="flex flex-col gap-1.5">
          {props.map(({ root, keys }) => (
            <div key={root} className="flex items-center gap-2">
              <span className="text-[12px] text-[var(--text-secondary)] w-[92px] shrink-0 truncate" title={propLabel(root)}>{propLabel(root)}</span>
              <div ref={(elRef) => { if (elRef) trackRefs.current.set(root, elRef); }} data-key-track={root}
                className="relative flex-1 h-7 rounded-[var(--radius-sm)] bg-[var(--bg-input)] border border-[var(--border-color)]">
                {t >= 0 && t <= length && <span aria-hidden="true" className="absolute top-0 bottom-0 w-px bg-[var(--accent-color)]" style={{ left: `${(t / length) * 100}%` }} />}
                {keys.map((k) => {
                  const on = sel && sel.root === root && Math.abs(sel.t - k.t) < KEY_TOLERANCE;
                  return (
                    <button
                      key={k.t} type="button" data-key-at={k.t.toFixed(2)}
                      aria-label={`${propLabel(root)} keyframe at ${k.t.toFixed(2)} seconds`} aria-pressed={!!on}
                      className={`absolute top-1/2 -translate-x-1/2 -translate-y-1/2 w-7 h-7 inline-flex items-center justify-center border-0 bg-transparent cursor-grab
                        ${on ? 'text-[var(--accent-color)]' : 'text-[var(--text-primary)]'} focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--accent-color)]`}
                      style={{ left: `${Math.min(100, (k.t / length) * 100)}%` }}
                      onPointerDown={(e) => startDrag(e, root, k.t)}
                      onKeyDown={(e) => {
                        if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); e.stopPropagation(); edit((s) => deleteKey(s, node.id, root, k.t)); setSel(null); }
                        if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
                          e.preventDefault(); e.stopPropagation();
                          const step = e.shiftKey ? 0.1 : 1 / 30;
                          const next = Math.max(0, Math.min(length, Math.round((k.t + (e.key === 'ArrowLeft' ? -step : step)) * 1000) / 1000));
                          edit((s) => moveKey(s, node.id, root, k.t, next));
                          setSel({ root, t: next });
                        }
                      }}
                      onClick={() => { setSel({ root, t: k.t }); seekTimeline(layer.start + k.t); }}
                    >
                      <Icon name="keyframe" size={12} strokeWidth={on ? 3 : 2} />
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      )}
      {selKey && (
        <div className="flex flex-col gap-2 pt-1 border-t border-[var(--border-color)]" id="motion-key-selected">
          <span className={GROUP_LABEL}>{propLabel(sel.root)} at {selKey.t.toFixed(2)} s</span>
          <EasingPicker id="motion-key-easing" label="Curve into this keyframe" value={selKey.e || DEFAULT_KEY_EASING}
            onChange={(spec) => edit((s) => setKeyEasing(s, node.id, sel.root, selKey.t, spec))} />
          <button type="button" id="motion-key-delete" className={`${SECONDARY_BTN} self-start px-3 h-8 inline-flex items-center gap-1.5`}
            onClick={() => { edit((s) => deleteKey(s, node.id, sel.root, selKey.t)); setSel(null); }}>
            <Icon name="trash" size={14} /> Delete keyframe
          </button>
        </div>
      )}
      {props.length > 0 && <p className={HINT}>Click a diamond to go to it, drag it to change its time (arrow keys nudge it), Delete removes it.</p>}
    </div>
  );
}
