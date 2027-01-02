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
 *   (the keyframes themselves are on the Motion Studio page's own wide
 *   timeline: ./motionStudio/MotionTimeline.jsx, V2.9.33)
 *
 * Every write goes through shared/motionStudio/edit.js (pure) and
 * motionLayers.editMotionScene: one Undo per change, one per drag.
 */
import { useState } from 'react';
import * as motionLayers from '../js/components/motionLayers.js';
import { startDrawingPath, stopDrawingPath, startDrawingShape, playOnce } from '../js/components/motionOverlay.js';
import { seekTimeline } from '../js/timelineClock.js';
import { appState } from '../js/state.js';
import {
  findNode, valueAt, fillKind, setFillKind, isAnimated, hasKeyAt, toggleKey, setValue, animatedProps, neighbourKey,
  addNode, removeNode, duplicateNode, moveNodeOrder, setParent, setNodeFields, subtreeIds, defaultSpec, stopFollowing,
  ANIMATION_PRESETS, PRESET_GROUPS, CAMERA_PRESET_GROUP, applyAnimationPreset, setReact, jumpTo, leaveLine, JUMP_PLACES, TURN_INTO_OPTIONS, turnNodeInto, morphNodeInto, setShapeType, setTextAnim, textAnimLength, setRepeat, removeSoundMotion, setVoiceMotion, setCode, codeOf, setMotionBlur,
  setGlass, setLineGradient, setWordStyle, setOnPath, setHug, setFlow,
  setLook, looksOn, setShatter, setParticles, setParticleLook, canBeSolid, makeSolid
} from '../../shared/motionStudio/edit.js';
import { AlignRow } from './motionStudio/MotionSeveral.jsx';
import { ungroupPart, clickOn, alignParts } from '../../shared/motionStudio/arrange.js';
import { useMotionStudioStore } from '../store/motionStudioStore.js';
import { WordStylesCard, HugRows, FlowCard, GrowRows } from './motionStudio/MotionTextStyles.jsx';
import { WordMovesCard } from './motionStudio/MotionWordMoves.jsx';
import { SolidCard } from './motionStudio/MotionSolid.jsx';
import { REPEAT_DEFAULTS } from '../../shared/motionStudio/repeat.js';
import { BLUR_AMOUNTS, BLUR_QUALITIES, MOTION_BLUR_DEFAULTS } from '../../shared/motionStudio/motionBlur.js';
import { LOOKS } from '../../shared/motionStudio/looks.js';
import { SHATTER_STYLES, SHATTER_LIMITS } from '../../shared/motionStudio/shatter.js';
import { REACT_HOWS, REACT_AMOUNTS } from '../../shared/motionStudio/react.js';
import { PARTICLE_LOOKS, PARTICLE_LIMITS } from '../../shared/motionStudio/particles.js';
import { getPlayheadTime } from '../js/components/textElements.js';
import { SOUND_TARGETS, isVoiceCode } from '../../shared/motionStudio/soundMotion.js';
import { makeMoveWithSound, soundSourceLabel } from '../js/components/soundMotion.js';
import { loudSourceLabel } from '../js/components/loudFollow.js';
import { useSoundMotionChoice } from '../store/soundMotionStore.js';
import { isClosedSpec } from '../../shared/motionStudio/paths.js';
import { GRADIENT_LOOKS, MAX_GRADIENT_COLOURS, MIN_GRADIENT_COLOURS, gradientOfType, addGradientColour, removeGradientColour } from '../../shared/motionStudio/gradient.js';
import { BLEND_MODES, BACKGROUND_DEFAULTS } from '../../shared/motionStudio/scene.js';
import { motionTextFont, fontHasItalic } from '../../shared/motionStudio/textFont.js';
import { listFontOptions } from '../../shared/fontRegistry.js';
import { evaluateProp } from '../../shared/motionStudio/props.js';
import { DEFAULT_KEY_EASING } from '../../shared/motionStudio/props.js';
import { Popover, PopoverTrigger, PopoverContent } from './ui/popover.jsx';
import { Icon } from './Icon.jsx';
import { IconPicker } from './IconPicker.jsx';
import { RowActions } from './RowActions.jsx';
import { EasingPicker } from './EasingPicker.jsx';
import { MotionPicturePicker } from './motionStudio/MotionPicturePicker.jsx';
import { motionPictureId, motionPictureSource } from '../../shared/motionLayer.js';
import { CARD, SECTION_TITLE, HINT, GROUP_LABEL, INPUT, TEXTAREA, SELECT, SECONDARY_BTN, SMALL_BTN, SLIDER, VALUE_BADGE, ColorRow, Choice, Toggle, GestureSlider } from './LayerInspectorControls.jsx';

// --- Labels --------------------------------------------------------------------------------

const PROP_LABELS = {
  'transform.x': 'Across', 'transform.y': 'Up and down', 'transform.scale': 'Size', 'transform.scaleX': 'Width stretch',
  'transform.scaleY': 'Height stretch', 'transform.rotation': 'Turn', 'transform.skewX': 'Slant', 'transform.opacity': 'Opacity',
  'transform.anchorX': 'Pivot across', 'transform.anchorY': 'Pivot up and down',
  'transform.rotateX': 'Tilt', 'transform.rotateY': 'Turn sideways', 'transform.z': 'Depth', 'camera.perspective': 'Lens',
  shape: 'Shape', 'fill.color': 'Fill colour', 'fill.gradient': 'Gradient', 'stroke.color': 'Outline colour', 'stroke.width': 'Outline width',
  'stroke.trimStart': 'Drawn from', 'stroke.trimEnd': 'Drawn to', 'stroke.trimOffset': 'Drawn offset', 'stroke.gradient': 'Outline gradient', 'stroke.taperStart': 'Thin at the start', 'stroke.taperEnd': 'Thin at the end',
  'glass.blur': 'Glass softness', 'glass.tint': 'Glass tint', 'glass.edge': 'Glass rim',
  'text.content': 'Words', 'text.size': 'Text size', 'text.tracking': 'Letter spacing', 'text.lineHeight': 'Line height', 'text.color': 'Text colour', 'text.bend': 'Curve', 'text.gradient': 'Text gradient',
  'onPath.start': 'Along the line', 'onPath.offset': 'Off the line', 'hug.padX': 'Space at the sides', 'hug.padY': 'Space above and below', 'flow.gap': 'Space between',
  'media.w': 'Video width', 'media.h': 'Video height', 'follow.progress': 'Along the path',
  'effects.blur': 'Blur', 'effects.shadowOpacity': 'Shadow strength', 'effects.shadowBlur': 'Shadow softness', 'effects.shadowX': 'Shadow across',
  'effects.shadowY': 'Shadow down', 'effects.shadowColor': 'Shadow colour', 'effects.glow': 'Glow', 'effects.glowColor': 'Glow colour',
  'shatter.amount': 'Broken apart',
  'solid.turn': 'Turn sideways', 'solid.tilt': 'Tilt', 'solid.roll': 'Lean', 'solid.open': 'How far open', 'solid.light': 'Light from', 'solid.depth': 'How thick', 'solid.edge': 'Rounded edges', 'solid.size': '3D size',
  'solid.color': 'Front colour', 'solid.side': 'Side colour', 'solid.content': 'Words', 'solid.sway': 'How far it swings', 'solid.tracking': 'Letter spacing', 'solid.lineHeight': 'Line height',
  ...Object.fromEntries(LOOKS.flatMap((l) => [[`looks.${l.id}`, l.label], ...(l.more || []).map((m) => [`looks.${m.key}`, m.label])]))
};

const BLEND_LABELS = { 'color-dodge': 'Colour dodge', 'color-burn': 'Colour burn', 'hard-light': 'Hard light', 'soft-light': 'Soft light', color: 'Colour' };
const blendLabel = (m) => BLEND_LABELS[m] || m.charAt(0).toUpperCase() + m.slice(1);
export const propLabel = (root) => PROP_LABELS[root] || root.split('.').pop().replace(/([A-Z])/g, ' $1').replace(/^./, (c) => c.toUpperCase());

const SHAPE_OPTIONS = [
  { value: 'ellipse', label: 'Circle', icon: 'circle' },
  { value: 'rect', label: 'Square', icon: 'square' },
  { value: 'star', label: 'Star', icon: 'star' },
  { value: 'polygon', label: 'Hexagon', icon: 'hexagon' },
  { value: 'line', label: 'Line', icon: 'line' },
  { value: 'icon', label: 'Icon', icon: 'icon' },
  { value: 'glyph', label: 'Letter', icon: 'text' }
];
const ADD_OPTIONS = [
  ...SHAPE_OPTIONS.filter((o) => o.value !== 'glyph').map((o) => ({ ...o, kind: 'shape' })),
  { value: 'draw', label: 'Draw', icon: 'draw-path', kind: 'draw' },
  { value: 'text', label: 'Text', icon: 'text', kind: 'text' },
  { value: 'media', label: 'The video', icon: 'video', kind: 'media' },
  { value: 'particles', label: 'Particles', icon: 'party', kind: 'particles' },
  { value: 'group', label: 'Group', icon: 'group', kind: 'group' },
  { value: 'camera', label: 'Camera', icon: 'camera', kind: 'camera' }
];
const ADD_3D = [
  { value: 'text', label: 'Words' }, { value: 'picture', label: 'Logo' }, { value: 'shape', label: 'Shape' }, { value: 'phone', label: 'Phone' }, { value: 'laptop', label: 'Laptop' }
];

export function partIcon(node) {
  if (node.kind === 'group') return 'group';
  if (node.kind === 'text') return 'text';
  if (node.kind === 'media') return 'video';
  if (node.kind === 'camera') return 'camera';
  if (node.kind === 'particles') return 'party';
  if (node.kind === 'solid') return 'cube';
  const type = (node.shape?.k ? node.shape.k[0].v : node.shape)?.type;
  if (node.visible === false && type === 'svg') return 'route';
  return SHAPE_OPTIONS.find((o) => o.value === type)?.icon || 'shapes';
}

export const KIND_LABELS = { group: 'Group', text: 'Text', media: 'Video', shape: 'Shape', camera: 'Camera', particles: 'Particles', solid: '3D' };

// --- Shared bits ---------------------------------------------------------------------------

/** The scene time to edit at: the playhead inside the motion (held to its ends). */
export function editTime(layer, playhead) {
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
export function NumberField({ id, label, value, unit = '', min = -Infinity, max = Infinity, digits = 1, onCommit, keyButton }) {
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
            id={id} inputMode="decimal" className={`${INPUT} text-right`} value={shown}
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
export function TextRow({ id, label, value, required = false, max = 200, multiline = false, onCommit, keyButton }) {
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
        {multiline ? (
          // Several lines: Enter applies, Shift+Enter starts a new line.
          <textarea
            id={id} rows={2} className={`${TEXTAREA} !min-h-[56px] flex-1`} value={draft ?? value ?? ''}
            aria-invalid={error ? 'true' : 'false'} aria-describedby={`${id}-hint${error ? ` ${id}-error` : ''}`}
            onChange={(e) => setDraft(e.target.value)} onBlur={commit}
            onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); commit(); } if (e.key === 'Escape') setDraft(null); }}
          />
        ) : (
          <input
            id={id} type="text" className={`${INPUT} flex-1`} value={draft ?? value ?? ''}
            aria-invalid={error ? 'true' : 'false'} aria-describedby={error ? `${id}-error` : undefined}
            onChange={(e) => setDraft(e.target.value)} onBlur={commit}
            onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); commit(); } if (e.key === 'Escape') setDraft(null); }}
          />
        )}
        {keyButton}
      </div>
      {multiline && <span id={`${id}-hint`} className={HINT}>Shift+Enter starts a new line.</span>}
      {error && <span id={`${id}-error`} role="alert" className="text-[12px] text-[var(--error)]">{error}</span>}
    </div>
  );
}

export function SelectRow({ id, label, value, options, onChange }) {
  return (
    <div className="flex items-center gap-2">
      <label htmlFor={id} className={`${GROUP_LABEL} w-[96px] shrink-0`}>{label}</label>
      <select id={id} className={`${SELECT} flex-1`} value={value} onChange={(e) => onChange(e.target.value)}>
        {options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
      </select>
    </div>
  );
}

/**
 * A text part's font, from the same list (and the same files) the captions use, and
 * "Italic" when that font has an italic face. Picking one writes the font's name and
 * italic on/off together, so the preview and the export resolve the same face.
 */
function TextFontRows({ node, id, edit }) {
  const drawn = motionTextFont(node.text);
  const fonts = listFontOptions().map((f) => ({ value: f.value, label: f.label }));
  // An older scene can name a family that is not in the list: it stays shown as it is.
  const current = drawn.displayName || node.text?.font || 'Poppins';
  const options = fonts.some((f) => f.value === current) ? fonts : [{ value: current, label: current }, ...fonts];
  const write = (patch) => edit((s) => setNodeFields(s, id, { text: { ...findNode(s, id).text, font: current, italic: drawn.italic, ...patch } }));
  return (
    <>
      <SelectRow id="motion-part-text-font" label="Font" value={current} options={options}
        onChange={(v) => write({ font: v, italic: drawn.italic && fontHasItalic(v) })} />
      {fontHasItalic(current) && (
        <Toggle id="motion-part-text-italic" label="Italic" on={drawn.italic} onChange={(on) => write({ italic: on })} />
      )}
    </>
  );
}

// --- The parts list ------------------------------------------------------------------------

/** Rows top-first: siblings front-most first, each part followed by what is inside it. */
export function rowsFrontFirst(scene) {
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

export function AddPartMenu({ layer, parentId, id: menuId = 'motion-add-part' }) {
  const [open, setOpen] = useState(false);
  const add = (opt) => {
    setOpen(false);
    // Draw: the next drag on the video becomes the part.
    if (opt.kind === 'draw') { startDrawingShape(layer.id, parentId || null); return; }
    let id = null;
    motionLayers.editMotionScene(layer.id, (scene) => {
      const r = addNode(scene, { kind: opt.kind, shapeType: opt.value, parent: parentId || null, at: editTime(layer, getPlayheadTime()) });
      id = r.id;
      return r.scene;
    });
    if (id) motionLayers.selectMotionNode(id);
  };
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button type="button" id={menuId} aria-haspopup="menu" aria-expanded={open} className={`${SECONDARY_BTN} px-3.5 inline-flex items-center gap-1.5`}>
          <Icon name="plus" size={14} /> Add
        </button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-[220px] p-2">
        <div role="menu" aria-label="Add a part" className="grid grid-cols-2 gap-1">
          {/* One camera a motion: the first one on screen is the one looked through. */}
          {ADD_OPTIONS.filter((opt) => opt.kind !== 'camera' || !layer.scene?.nodes?.some((nd) => nd.kind === 'camera')).map((opt) => (
            <button
              key={opt.value} type="button" role="menuitem" data-add-part={opt.value}
              className="flex items-center gap-2 h-9 px-2 rounded-[var(--radius-sm)] border-0 bg-transparent text-left text-[13px] cursor-pointer text-[var(--text-primary)] hover:bg-[var(--bg-input)] focus-visible:bg-[var(--bg-input)] outline-none"
              onClick={() => add(opt)}
            >
              <Icon name={opt.icon} size={15} /> {opt.label}
            </button>
          ))}
        </div>
        <div role="menu" aria-label="Add something in 3D" className="mt-2 pt-2 border-t border-[var(--border-color)] grid grid-cols-2 gap-1">
          <span className={`${GROUP_LABEL} col-span-2 px-2`}>In real 3D</span>
          {ADD_3D.map((opt) => (
            <button key={opt.value} type="button" role="menuitem" data-add-solid={opt.value}
              className="flex items-center gap-2 h-9 px-2 rounded-[var(--radius-sm)] border-0 bg-transparent text-left text-[13px] cursor-pointer text-[var(--text-primary)] hover:bg-[var(--bg-input)] focus-visible:bg-[var(--bg-input)] outline-none"
              onClick={() => add({ ...opt, kind: 'solid' })}>
              <Icon name="cube" size={15} /> {opt.label}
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
  const several = motionLayers.pickedMotionNodes(layer);
  const many = useMotionStudioStore((s) => s.many);
  // Shift, Ctrl or Cmd adds a part to the picked ones; so does a tap while Select several is on.
  const pick = (e, id) => (many || e.shiftKey || e.ctrlKey || e.metaKey ? motionLayers.toggleMotionNode(id) : motionLayers.selectMotionNode(id));
  const pickedNode = findNode(scene, picked);
  const rows = rowsFrontFirst(scene);
  const edit = (fn) => motionLayers.editMotionScene(layer.id, fn);
  // The picked part, moved without going anywhere else (V2.9.150).
  const mover = layer.scene.nodes.find((nd) => nd.id === appState.selectedMotionNodeId && nd.visible !== false && nd.kind !== 'camera');
  const moving = !!mover && appState.motionPathDrawing?.nodeId === mover.id;
  return (
    <div className={CARD} id="motion-parts">
      <div className="flex items-center justify-between gap-2">
        <span className={SECTION_TITLE}>Parts</span>
        <div className="flex items-center gap-1.5">
          {rows.length > 1 && (
            <button type="button" id="motion-pick-many" aria-pressed={many} aria-label="Select several parts" title={many ? 'Each press adds a part. Press to stop' : 'Select several parts (or hold Shift)'}
              className={`${SMALL_BTN} h-ctl-lg w-ctl-lg px-0 inline-flex items-center justify-center ${many ? 'border-[var(--accent-color)] text-[var(--accent-color)]' : ''}`}
              onClick={() => useMotionStudioStore.setState({ many: !many })}>
              <Icon name="select-several" size={15} />
            </button>
          )}
          <AddPartMenu layer={layer} parentId={pickedNode?.kind === 'group' && several.length < 2 ? pickedNode.id : null} />
        </div>
      </div>
      {appState.motionPathDrawing?.shape && (
        <button type="button" id="motion-drawing-shape" aria-pressed="true"
          className={`${SECONDARY_BTN} inline-flex items-center justify-center gap-1.5 border-[var(--accent-color)] text-[var(--accent-color)]`}
          onClick={() => stopDrawingPath()}>
          <Icon name="draw-path" size={14} /> Drawing: drag on the video (Esc stops)
        </button>
      )}
      {!rows.length && <p className={HINT}>No parts yet. Add a shape, some text or the video to start.</p>}
      {rows.length > 0 && (
        <ul className="flex flex-col gap-0.5 m-0 p-0 list-none" role="listbox" aria-multiselectable="true" aria-label="Parts, front-most first">
          {rows.map(({ node, depth }) => {
            const selected = several.includes(node.id);
            const hidden = node.visible === false;
            return (
              <li key={node.id} role="option" aria-selected={selected} data-part-id={node.id}
                className={`flex select-none items-center gap-1.5 min-h-9 pr-1 rounded-[var(--radius-sm)] border cursor-pointer
                  ${selected ? 'border-[var(--accent-color)] bg-[var(--bg-input)]' : 'border-transparent hover:bg-[var(--bg-input)]'}`}
                style={{ paddingLeft: 8 + depth * 14 }}
                tabIndex={0}
                onClick={(e) => pick(e, node.id)}
                onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); pick(e, node.id); } }}
              >
                <span className={hidden ? 'text-[var(--text-secondary)]' : 'text-[var(--text-primary)]'}><Icon name={partIcon(node)} size={14} /></span>
                <span className={`flex-1 truncate text-[13px] ${hidden ? 'text-[var(--text-secondary)] italic' : 'text-[var(--text-primary)]'}`}>{node.name || KIND_LABELS[node.kind]}</span>
                {hidden && <span className="text-[11px] text-[var(--text-secondary)]">Hidden</span>}
                {animatedProps(node).length > 0 && <span title="Animated" className="text-[var(--text-secondary)]"><Icon name="keyframe" size={11} /></span>}
                <RowActions
                  label={`More actions for ${node.name || KIND_LABELS[node.kind]}`}
                  items={[
                    { label: 'Duplicate', icon: 'duplicate', onSelect: () => { let id = null; edit((s) => { const r = duplicateNode(s, node.id); id = r.id; return r.scene; }); if (id) motionLayers.selectMotionNode(id); } },
                    { label: 'Take the group apart', icon: 'ungroup', hidden: node.kind !== 'group' || !scene.nodes.some((nd) => nd.parent === node.id), onSelect: () => { let ids = []; edit((s) => { const r = ungroupPart(s, node.id, editTime(layer, getPlayheadTime())); ids = r.ids; return r.scene; }); motionLayers.selectMotionNodes(ids); } },
                    // In a row or column the order is the place it stands in.
                    ...((dir) => [
                      { label: { row: 'Move right in the row', column: 'Move down in the column' }[dir] || 'Bring forward', icon: dir === 'row' ? 'chevron-right' : dir === 'column' ? 'arrow-down' : 'arrow-up', onSelect: () => edit((s) => moveNodeOrder(s, node.id, 'up')) },
                      { label: { row: 'Move left in the row', column: 'Move up in the column' }[dir] || 'Send back', icon: dir === 'row' ? 'chevron-left' : dir === 'column' ? 'arrow-up' : 'arrow-down', onSelect: () => edit((s) => moveNodeOrder(s, node.id, 'down')) }
                    ])(findNode(scene, node.parent)?.flow?.dir),
                    { label: hidden ? 'Show on the video' : 'Hide on the video', icon: hidden ? 'show' : 'hide', onSelect: () => edit((s) => setNodeFields(s, node.id, { visible: hidden })) },
                    { label: 'Delete', icon: 'trash', danger: true, onSelect: () => edit((s) => removeNode(s, node.id)) }
                  ]}
                />
              </li>
            );
          })}
        </ul>
      )}
      {mover && !many && (
        <button type="button" id="motion-parts-move" aria-pressed={moving}
          className={`${SECONDARY_BTN} inline-flex items-center justify-center gap-1.5 ${moving ? 'border-[var(--accent-color)] text-[var(--accent-color)]' : ''}`}
          onClick={() => (moving ? stopDrawingPath() : startDrawingPath(layer.id, mover.id))}>
          <Icon name="draw-path" size={14} /> {moving ? 'Drag it on the video (Esc stops)' : `Move ${mover.name || 'it'} with your finger`}
        </button>
      )}
      <p className={HINT}>{many ? 'Press each part you want. Press Select several again when you are done.' : 'Press a part here or on the video to pick it. Shift picks several. A hidden part, like a path, is never drawn.'}</p>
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
    const v = Number(valueAt(node, path, t) ?? o.fallback);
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
  const wears = looksOn(node);

  return (
    <>
      {node.kind === 'solid' && <SolidCard key={`solid-${id}`} node={node} t={t} edit={edit} keyButton={key} />}

      <div className={CARD} id="motion-part">
        <div className="flex items-center justify-between gap-2">
          <span className={SECTION_TITLE}>{KIND_LABELS[node.kind]}: {node.name}</span>
          <div className="flex items-center">
            <button type="button" className={`${SMALL_BTN} w-ctl px-0 inline-flex items-center justify-center`} aria-label="Previous keyframe" title="Previous keyframe"
              onClick={() => { const k = neighbourKey(node, t, -1); if (k != null) seekTimeline(layer.start + k); }}>
              <Icon name="chevron-left" size={14} />
            </button>
            <button type="button" className={`${SMALL_BTN} w-ctl px-0 ml-1 inline-flex items-center justify-center`} aria-label="Next keyframe" title="Next keyframe"
              onClick={() => { const k = neighbourKey(node, t, 1); if (k != null) seekTimeline(layer.start + k); }}>
              <Icon name="chevron-right" size={14} />
            </button>
          </div>
        </div>
        {outside && <p className={HINT} id="motion-part-outside">The playhead is outside this motion, so changes go to its nearest end.</p>}
        <TextRow id="motion-part-name" label="Name" required max={60} value={node.name} onCommit={(v) => edit((s) => setNodeFields(s, id, { name: v.trim() }))} />
        {node.kind !== 'group' && node.kind !== 'camera' && node.kind !== 'particles' && node.kind !== 'solid' && (
          <SelectRow id="motion-part-turn-into" label="Turn it into" value=""
            options={[{ value: '', label: 'Pick what it becomes…' }, ...TURN_INTO_OPTIONS.filter((o) => o.value !== (node.kind === 'shape' ? `shape:${shapeType}` : node.kind))]}
            onChange={(v) => { if (v) edit((s) => turnNodeInto(s, id, v, t)); }} />
        )}

        {canBeSolid(node, t) && (
          <button type="button" id="motion-make-solid" className={`${SECONDARY_BTN} px-3 inline-flex items-center justify-center gap-1.5`} onClick={() => edit((s) => makeSolid(s, id, t))}>
            <Icon name="cube" size={14} /> Make it real 3D
          </button>
        )}

        {node.kind === 'camera' ? (
          <>
            {/* The camera (V2.9.65): never seen, it is what the motion is seen through. */}
            <span className={`${GROUP_LABEL} mt-1`}>Where it looks</span>
            {num('transform.x', 'Looks at, across', { unit: 'px' })}
            {num('transform.y', 'Looks at, up and down', { unit: 'px' })}
            <span className={`${GROUP_LABEL} mt-1`}>How it moves</span>
            {num('transform.z', 'Push in', { unit: 'px', digits: 0 })}
            {num('transform.rotateX', 'Tilt', { unit: '°', digits: 0, min: -89, max: 89 })}
            {num('transform.rotateY', 'Turn round', { unit: '°', digits: 0 })}
            {num('transform.rotation', 'Roll', { unit: '°', digits: 0 })}
            {num('camera.perspective', 'Lens: flat 0, wide 100', { unit: '%', min: 0, max: 100, digits: 0 })}
            <p className={HINT}>The camera is never seen: the motion is seen through it. Push in brings everything closer; Tilt, Turn round and Roll go round the point it looks at. Give a value a diamond to make the camera move.</p>
          </>
        ) : (
          <>
            <span className={`${GROUP_LABEL} mt-1`}>Position and size</span>
            <AlignRow idPrefix="motion-align-frame" onAlign={(how) => edit((s) => alignParts(s, [id], how, t))} />
            {node.block === 'pointer' && scene.nodes.length > 1 && (
              <SelectRow id="motion-pointer-click" label="Clicks on" value=""
                options={[{ value: '', label: 'Pick what it clicks…' }, ...rowsFrontFirst(scene).filter(({ node: nd }) => nd.id !== id && !['camera', 'particles'].includes(nd.kind) && nd.visible !== false).map(({ node: nd }) => ({ value: nd.id, label: nd.name || KIND_LABELS[nd.kind] }))]}
                onChange={(v) => { if (v) edit((s) => clickOn(s, id, v, t, { length: layer.end - layer.start })); }} />
            )}
            {num('transform.x', 'Across', { unit: 'px' })}
            {num('transform.y', 'Up and down', { unit: 'px' })}
            {num('transform.scale', 'Size', { unit: '%', scale: 100, min: 1, digits: 0 })}
            {num('transform.rotation', 'Turn', { unit: '°', digits: 0 })}
            {num('transform.opacity', 'Opacity', { unit: '%', scale: 100, min: 0, max: 100, digits: 0 })}
            <p className={HINT}>Drag it on the video too: the corners resize it and the round handle turns it.</p>
            {node.kind !== 'solid' && <>
            <span className={`${GROUP_LABEL} mt-1`}>In 3D</span>
            {num('transform.rotateX', 'Tilt, top away', { unit: '°', digits: 0, min: -89, max: 89 })}
            {num('transform.rotateY', 'Turn sideways', { unit: '°', digits: 0 })}
            {num('transform.z', 'Depth', { unit: 'px', digits: 0 })}
            <p className={HINT}>Depth pushes it away from you, so it looks smaller; a minus number brings it closer. Parts inside it turn with it. Add a Camera to move round your parts.</p>
            </>}
          </>
        )}
      </div>

      {node.kind === 'particles' && <ParticlesCard key={`particles-${id}`} node={node} t={t} edit={edit} />}

      {node.kind !== 'camera' && node.visible !== false && <TogetherCard node={node} t={t} edit={edit} num={num} layer={layer}
        others={others.filter((nd) => !inside.has(nd.id) && nd.kind !== 'camera' && nd.visible !== false && !nd.drawnFor)} nameOf={nameOf} />}

      {/* One click, and the part moves: keyframes from the playhead, yours to change on the timeline. */}
      <div className={CARD} id="motion-part-animate">
        <span className={SECTION_TITLE}>Animate it</span>
        {(node.kind === 'camera' ? [CAMERA_PRESET_GROUP] : PRESET_GROUPS).map((group) => (
          <div key={group.id} className="flex flex-col gap-1.5">
            <span className={GROUP_LABEL}>{group.label}</span>
            <div className="flex flex-wrap gap-1.5">
              {ANIMATION_PRESETS.filter((pr) => pr.group === group.id && (pr.needs !== 'stroke' || node.kind === 'shape')).map((pr) => (
                <button key={pr.id} type="button" data-preset={pr.id}
                  className="h-ctl-sm px-3 rounded-[var(--radius-sm)] border border-[var(--border-color)] bg-transparent text-[12px] font-medium text-[var(--text-primary)] cursor-pointer hover:border-[var(--accent-color)] hover:bg-[var(--bg-input)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--accent-color)]"
                  onClick={() => edit((s) => applyAnimationPreset(s, id, pr.id, { t, length: layer.end - layer.start }))}>
                  {pr.label}
                </button>
              ))}
            </div>
          </div>
        ))}
        <p className={HINT}>{node.kind === 'camera' ? 'Each move runs for 2.5 seconds from the playhead; drag its diamonds to make it faster or slower.' : 'It starts at the playhead. Coming in ends on the part as it is now; all-the-time ones run to the end of the motion.'}</p>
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
            onChoose={(type) => edit((s) => setShapeType(s, id, type, t))} />
          <span className={`${GROUP_LABEL} mt-1`}>Morph into, from the playhead</span>
          <div className="flex flex-wrap gap-1.5" id="motion-morph-into">
            {SHAPE_OPTIONS.filter((o) => o.value !== 'glyph' && o.value !== 'icon' && o.value !== shapeType).map((o) => (
              <button key={o.value} type="button" data-morph-into={o.value}
                className={`${SMALL_BTN} px-3 inline-flex items-center gap-1.5`}
                onClick={() => edit((s) => morphNodeInto(s, id, o.value, t, { length: layer.end - layer.start }))}>
                <Icon name={o.icon} size={13} /> {o.label}
              </button>
            ))}
          </div>
          <MorphToLetter key={id} onMorph={(char) => edit((s) => morphNodeInto(s, id, 'glyph', t, { char, length: layer.end - layer.start }))} />
          <p className={HINT}>It changes form over 0.6 seconds from the playhead; drag its diamonds on the timeline to make it faster or slower.</p>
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
          {shapeType === 'icon' && (
            <>
              <span className={`${GROUP_LABEL} mt-1`}>Which icon</span>
              <IconPicker key={id} value={spec?.name} attr="data-motion-icon" searchId="motion-icon-search" gridId="motion-icon-grid"
                onChoose={(name) => set('shape.name', name)} />
              {num('shape.size', 'Icon size', { unit: 'px', min: 4, noKey: true })}
              <p className={HINT}>An icon is drawn as an outline: change its colour and thickness under Outline. Drawn from and Drawn to make it draw itself on.</p>
            </>
          )}
          {shapeType === 'glyph' && (
            <>
              <TextRow id="motion-part-letter" label="Letter" required max={2} value={spec.char} onCommit={(v) => set('shape.char', v.trim().slice(0, 2))} />
              {num('shape.size', 'Letter size', { unit: 'px', min: 4, noKey: true })}
            </>
          )}
          {(shapeType === 'rect' || shapeType === 'ellipse') && (
            <HugRows node={node} num={num} others={others.filter((nd) => nd.kind !== 'camera' && nd.kind !== 'particles' && !inside.has(nd.id))} change={(patch) => edit((s) => setHug(s, id, patch))} />
          )}
          {(!spec || isClosedSpec(spec)) && node.visible !== false && (
            <ShapeFill key={`fill-${id}`} node={node} t={t} edit={edit} set={set} colour={colour} openField={openField} setOpenField={setOpenField} keyButton={key('fill.gradient')} />
          )}
        </div>
      )}

      {node.kind === 'shape' && node.visible !== false && (!spec || isClosedSpec(spec)) && (
        <div className={CARD} id="motion-part-glass">
          <span className={SECTION_TITLE}>Frosted glass</span>
          <Toggle id="motion-glass" label="Soften what is behind it" on={!!node.glass} onChange={(on) => edit((s) => setGlass(s, id, on))} />
          {node.glass && (
            <>
              {num('glass.blur', 'How soft', { unit: 'px', min: 0, max: 400, digits: 0 })}
              {num('glass.tint', 'Its own colour', { unit: '%', scale: 100, min: 0, max: 100, digits: 0 })}
              {num('glass.edge', 'Light on the rim', { unit: '%', scale: 100, min: 0, max: 100, digits: 0 })}
            </>
          )}
          <p className={HINT}>{node.glass ? 'It sees the video and every part stacked under it. Tilted in 3D, only its colour shows.' : 'The video and the parts under it show through, blurred.'}</p>
        </div>
      )}

      {node.visible !== false && node.kind !== 'camera' && (
        <div className={CARD} id="motion-part-effects">
          <span className={SECTION_TITLE}>Effects</span>
          {num('effects.blur', 'Blur', { unit: 'px', min: 0, max: 400 })}
          <span className={`${GROUP_LABEL} mt-1`}>Shadow</span>
          {num('effects.shadowOpacity', 'Strength', { unit: '%', scale: 100, min: 0, max: 100, digits: 0 })}
          {num('effects.shadowBlur', 'Softness', { unit: 'px', min: 0, max: 400 })}
          {num('effects.shadowX', 'Across', { unit: 'px' })}
          {num('effects.shadowY', 'Down', { unit: 'px' })}
          {colour('effects.shadowColor', 'Shadow colour')}
          <span className={`${GROUP_LABEL} mt-1`}>Glow</span>
          {num('effects.glow', 'Size', { unit: 'px', min: 0, max: 400 })}
          {colour('effects.glowColor', 'Glow colour')}
          <SelectRow id="motion-part-blend" label="Blend" value={node.blend || 'normal'}
            options={BLEND_MODES.map((m) => ({ value: m, label: blendLabel(m) }))}
            onChange={(v) => edit((s) => setNodeFields(s, id, { blend: v === 'normal' ? undefined : v }))} />
          <p className={HINT}>{node.kind === 'group' ? 'On a group, every part inside it gets these.' : 'Every value here can be animated with its diamond.'}</p>
        </div>
      )}

      {node.visible !== false && node.kind !== 'camera' && (
        <div className={CARD} id="motion-part-looks">
          <span className={SECTION_TITLE}>Special effects</span>
          <p className={HINT}>Press one to put it on, press it again to take it off. Wear as many as you like.</p>
          <div className="grid grid-cols-3 gap-1.5" role="group" aria-label="Special effects">
            {LOOKS.map((l) => (
              <PickButton key={l.id} data-look={l.id} title={l.hint} on={wears.includes(l)} onClick={() => edit((s) => setLook(s, id, l.id, !wears.includes(l)))}>{l.label}</PickButton>
            ))}
          </div>
          {wears.map((l) => (
            <div key={l.id} className="flex flex-col gap-2" id={`motion-look-${l.id}`}>
              {num(`looks.${l.id}`, l.label, l.unit === '%' ? { unit: '%', scale: 100, min: 0, max: 100, digits: 0 } : { unit: 'px', min: 0, max: l.max, digits: 0 })}
              {(l.more || []).map((m) => (m.colour ? colour(`looks.${m.key}`, m.label) : num(`looks.${m.key}`, m.label, { unit: m.unit, min: m.min, max: m.max, digits: m.digits ?? 0 })))}
            </div>
          ))}
          {node.kind === 'group' && <p className={HINT}>On a group, everything inside it is treated as one picture.</p>}
        </div>
      )}

      {node.visible !== false && node.kind !== 'camera' && <ShatterCard node={node} t={t} edit={edit} num={num} />}

      {node.kind === 'shape' && node.visible !== false && (
        <div className={CARD} id="motion-part-outline">
          <span className={SECTION_TITLE}>Outline</span>
          <Choice idPrefix="motion-line-fill" label="Coloured with" columns={2} value={valueAt(node, 'stroke.gradient', t) ? 'gradient' : 'colour'}
            options={[{ value: 'colour', label: 'One colour' }, { value: 'gradient', label: 'Gradient' }]}
            onChoose={(v) => edit((s) => setLineGradient(s, id, v === 'gradient', t))} />
          {valueAt(node, 'stroke.gradient', t) ? (
            <>
              <Toggle id="motion-line-along" label="Colours run along the line" on={!!valueAt(node, 'stroke.gradient', t).along}
                onChange={(on) => { const { along: _a, ...g } = valueAt(node, 'stroke.gradient', t); set('stroke.gradient', on ? { ...g, along: true } : g); }} />
              <GradientFill idBase="motion-line-gradient" coloursOnly={!!valueAt(node, 'stroke.gradient', t).along} value={valueAt(node, 'stroke.gradient', t)}
                write={(g, o) => set('stroke.gradient', g, o)} openField={openField} setOpenField={setOpenField} keyButton={key('stroke.gradient')} />
            </>
          ) : colour('stroke.color', 'Outline colour')}
          {num('stroke.width', 'Width', { unit: 'px', min: 0 })}
          {num('stroke.trimStart', 'Drawn from', { unit: '%', scale: 100, min: 0, max: 100, digits: 0 })}
          {num('stroke.trimEnd', 'Drawn to', { unit: '%', scale: 100, min: 0, max: 100, digits: 0 })}
          {num('stroke.taperStart', 'Thin at the start', { unit: '%', scale: 100, min: 0, max: 100, digits: 0, fallback: 0 })}
          {num('stroke.taperEnd', 'Thin at the end', { unit: '%', scale: 100, min: 0, max: 100, digits: 0, fallback: 0 })}
          <p className={HINT}>Thin at the end 100% goes from thick to a point. Animate &quot;Drawn to&quot; from 0 to 100% and the outline draws itself on.</p>
        </div>
      )}

      {node.kind === 'text' && (
        <div className={CARD} id="motion-part-text">
          <span className={SECTION_TITLE}>Text</span>
          <TextRow id="motion-part-words" label="Words" required multiline value={String(valueAt(node, 'text.content', t) ?? '')} onCommit={(v) => set('text.content', v)} keyButton={key('text.content')} />
          <TextFontRows node={node} id={id} edit={edit} />
          {num('text.size', 'Size', { unit: 'px', min: 4 })}
          {num('text.tracking', 'Letter spacing', { unit: '%', scale: 100, min: -50, max: 200, digits: 0 })}
          {String(valueAt(node, 'text.content', t) ?? '').includes('\n') && num('text.lineHeight', 'Line height', { unit: '%', scale: 100, min: 50, max: 400, digits: 0, fallback: 1.2 })}
          <Toggle id="motion-part-text-gradient" label="Fill with a gradient" on={!!valueAt(node, 'text.gradient', t)}
            onChange={(on) => edit((s) => { const { gradient: _g, ...text } = findNode(s, id).text; return setNodeFields(s, id, { text: on ? { ...text, gradient: { type: 'linear', colors: GRADIENT_LOOKS[0].colors.slice(), angle: 90 } } : text }); })} />
          {valueAt(node, 'text.gradient', t)
            ? <GradientFill idBase="motion-text-gradient" value={valueAt(node, 'text.gradient', t)} write={(g, o) => set('text.gradient', g, o)} openField={openField} setOpenField={setOpenField} keyButton={key('text.gradient')} />
            : colour('text.color', 'Colour')}
          <span className={`${GROUP_LABEL} mt-1`}>The line it sits on</span>
          {!node.onPath && (
            <div className="flex items-center gap-2">
              <div className="flex-1">
                <GestureSlider id="motion-part-text-bend" label="Curve" value={Math.round(Number(valueAt(node, 'text.bend', t)) || 0)} min={-360} max={360} step={1}
                  format={(v) => `${Math.round(v)}°`} write={(v, o) => set('text.bend', v, o)} />
              </div>
              {key('text.bend')}
            </div>
          )}
          <SelectRow id="motion-part-text-on-path" label="Write along" value={node.onPath?.target || ''}
            options={[{ value: '', label: 'Nothing (its own line)' }, ...others.filter((nd) => nd.kind === 'shape' && !inside.has(nd.id)).map((nd) => ({ value: nd.id, label: nd.name || nd.id }))]}
            onChange={(v) => edit((s) => setOnPath(s, id, v || null))} />
          {node.onPath && num('onPath.start', 'Along the line', { unit: '%', scale: 100, min: -100, max: 200, digits: 0 })}
          {node.onPath && num('onPath.offset', 'Above the line (minus: below)', { unit: 'px', min: -5000, max: 5000, digits: 0 })}
          <p className={HINT}>{node.onPath ? 'Animate Along the line and the words travel along the shape. Hide the shape to keep only the words.' : 'Curve bends the words into an arc. To follow any line, add one with Draw, then pick it here.'}</p>
        </div>
      )}

      {node.kind === 'text' && <WordMovesCard key={`moves-${id}`} layer={layer} node={node} content={String(valueAt(node, 'text.content', t) ?? '')} t={t} />}
      {node.kind === 'text' && <WordStylesCard key={`words-${id}`} node={node} content={String(valueAt(node, 'text.content', t) ?? '')} t={t} change={(i, patch, o) => edit((s) => setWordStyle(s, id, i, patch), o)} />}

      {node.kind === 'group' && <FlowCard node={node} num={num} change={(patch) => edit((s) => setFlow(s, id, patch, t, { glyph: motionLayers.motionGlyphs.glyph }))} />}

      {node.kind === 'text' && <TextAnimCard node={node} t={t} length={layer.end - layer.start} edit={edit} />}

      {node.kind !== 'camera' && <RepeatCard node={node} edit={edit} />}

      {node.kind !== 'camera' && <MotionBlurCard node={node} edit={edit} />}

      <SoundMotionCard layer={layer} node={node} t={t} edit={edit} />

      {node.kind === 'media' && (
        <div className={CARD} id="motion-part-video">
          <span className={SECTION_TITLE}>Shows</span>
          <MediaSource node={node} t={t} edit={edit} />
          {num('media.w', 'Width', { unit: 'px', min: 1 })}
          {num('media.h', 'Height', { unit: 'px', min: 1 })}
          <Choice idPrefix="motion-video-fit" label="Fit" columns={3} value={valueAt(node, 'media.fit', t) || 'cover'}
            options={[{ value: 'cover', label: 'Fill' }, { value: 'contain', label: 'Fit' }, { value: 'stretch', label: 'Stretch' }]}
            onChoose={(v) => set('media.fit', v)} />
        </div>
      )}

      {node.kind !== 'camera' && <div className={CARD} id="motion-part-links">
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
      </div>}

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
            <button type="button" id="motion-part-leave-line" className={SECONDARY_BTN} onClick={() => edit((s) => leaveLine(s, id, t).scene)}>Leave a line from here on</button>
          </>
        ) : (
          <>
            <button type="button" id="motion-part-draw-path" aria-pressed={drawing}
              className={`${SECONDARY_BTN} inline-flex items-center justify-center gap-1.5 ${drawing ? 'border-[var(--accent-color)] text-[var(--accent-color)]' : ''}`}
              onClick={() => (drawing ? stopDrawingPath() : startDrawingPath(layer.id, id))}>
              <Icon name="draw-path" size={14} /> {drawing ? 'Drag it on the video (Esc stops)' : 'Move it with your finger'}
            </button>
            <SelectRow id="motion-part-follow" label="Or ride along" value=""
              options={[{ value: '', label: 'Pick a shape…' }, ...others.filter((nd) => nd.kind === 'shape' && !inside.has(nd.id)).map((nd) => ({ value: nd.id, label: nd.name || nd.id }))]}
              onChange={(v) => { if (v) edit((s) => setNodeFields(setValue(setValue(s, id, 'transform.x', 0, t), id, 'transform.y', 0, t), id, { follow: { target: v, progress: { k: [{ t, v: 0 }, { t: Math.min(layer.end - layer.start, t + 2), v: 1, e: DEFAULT_KEY_EASING }] }, orient: false } })); }} />
            <p className={HINT}>It moves from the playhead on, at the speed you drag it.</p>
          </>
        )}
        {node.kind !== 'camera' && <Toggle id="motion-part-roll" label="Roll like a wheel as it moves" on={!!node.roll} onChange={(on) => edit((s) => setNodeFields(s, id, { roll: on ? true : undefined }))} />}
      </div>
    </>
  );
}

/**
 * The motion's BACKGROUND (V2.9.33): see-through by default, so the video
 * shows behind; or a colour of your choosing behind every part, at any
 * opacity. Code and AI can animate both.
 */
/** Morph into a letter or number: typed, checked as it is typed, then one press. */
// --- Particles, special effects and breaking apart (V2.9.85) -----------------------------------

/** A button that is one of several to pick, or to switch on and off. */
export function PickButton({ on, className = '', children, ...rest }) {
  return (
    <button type="button" aria-pressed={!!on}
      className={`min-h-9 pointer-coarse:min-h-11 px-2 py-1 inline-flex items-center justify-center gap-1.5 rounded-[var(--radius-sm)] border bg-transparent text-[12px] font-medium leading-tight cursor-pointer
        focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--accent-color)]
        ${on ? 'border-[var(--accent-color)] text-[var(--accent-color)]' : 'border-[var(--border-color)] text-[var(--text-primary)] hover:border-[var(--border-color-hover)]'} ${className}`} {...rest}>
      {children}
    </button>
  );
}

const PIECE_SHAPES = [
  { value: 'paper', label: 'Paper' }, { value: 'dot', label: 'Dot' }, { value: 'soft', label: 'Soft' }, { value: 'streak', label: 'Streak' },
  { value: 'star', label: 'Star' }, { value: 'heart', label: 'Heart' }, { value: 'bubble', label: 'Bubble' }, { value: 'square', label: 'Square' }
];

/**
 * Confetti, sparks, snow (shared/motionStudio/particles.js): a look to start
 * from, its colours, and how it comes; the rest is under "More settings".
 * One Undo a change.
 */
function ParticlesCard({ node, t, edit }) {
  const [openField, setOpenField] = useState(null);
  const [more, setMore] = useState(false);
  const p = node.particles;
  const change = (patch, o) => edit((s) => setParticles(s, node.id, patch), o);
  const field = (key, label, o = {}) => {
    const scale = o.scale ?? 1;
    return (
      <NumberField key={key} id={`motion-particles-${key}`} label={label} unit={o.unit || ''} min={o.min ?? 0} max={o.max ?? 10000} digits={o.digits ?? 0}
        value={p[key] * scale} onCommit={(v) => change({ [key]: v / scale })} />
    );
  };
  const burst = p.mode === 'burst';
  const here = Math.round(t * 100) / 100;
  return (
    <div className={CARD} id="motion-part-particles">
      <span className={SECTION_TITLE}>What it throws</span>
      <div className="grid grid-cols-3 gap-1.5" role="group" aria-label="Ready looks">
        {PARTICLE_LOOKS.map((l) => (
          <PickButton key={l.id} data-particle-look={l.id} className="flex-col !gap-1 py-2" on={l.settings.shape === p.shape && l.settings.angle === p.angle && l.settings.mode === p.mode && l.settings.spread === p.spread}
            onClick={() => edit((s) => setParticleLook(s, node.id, l.id))}>
            <Icon name={l.icon} size={16} /> {l.label}
          </PickButton>
        ))}
      </div>
      {p.colors.map((c, i) => (
        // Only ever changed at a known place, so its position is its identity.
        <div className="flex items-center gap-2" key={i}>
          <div className="flex-1">
            <ColorRow id={`motion-particles-colour-${i + 1}`} label={`Colour ${i + 1}`} value={c} openField={openField} setOpenField={setOpenField}
              apply={(v, o) => change({ colors: p.colors.map((x, n) => (n === i ? v : x)) }, o)} />
          </div>
          {p.colors.length > 1 && (
            <button type="button" id={`motion-particles-remove-${i + 1}`} aria-label={`Remove colour ${i + 1}`} title="Remove this colour"
              className={`${SMALL_BTN} w-ctl px-0 inline-flex items-center justify-center`} onClick={() => change({ colors: p.colors.filter((_, n) => n !== i) })}>
              <Icon name="close" size={14} />
            </button>
          )}
        </div>
      ))}
      {p.colors.length < PARTICLE_LIMITS.colours && (
        <button type="button" id="motion-particles-add-colour" className={`${SMALL_BTN} px-3 self-start inline-flex items-center gap-1.5`} onClick={() => change({ colors: [...p.colors, '#FFFFFF'] })}>
          <Icon name="plus" size={14} /> Add a colour
        </button>
      )}
      <Choice idPrefix="motion-particles-mode" label="How it comes" columns={2} value={p.mode}
        options={[{ value: 'burst', label: 'All at once' }, { value: 'stream', label: 'Keeps coming' }]}
        onChoose={(v) => change({ mode: v, count: v === 'burst' ? Math.min(PARTICLE_LIMITS.burst, p.count * 2) : Math.min(PARTICLE_LIMITS.rate, Math.ceil(p.count / 4)) })} />
      {field('count', burst ? 'How many' : 'How many a second', { min: 1, max: burst ? PARTICLE_LIMITS.burst : PARTICLE_LIMITS.rate })}
      {field('size', 'Size', { unit: 'px', min: 1, max: 1000 })}
      {field('speed', 'Speed', { unit: 'px' })}
      <GestureSlider id="motion-particles-angle" label="Direction" value={((p.angle % 360) + 360) % 360} min={0} max={359} step={1}
        format={(v) => `${Math.round(v)}°`} write={(v, o) => change({ angle: v > 180 ? v - 360 : v }, o)} />
      <p className={`${HINT} -mt-1`}>0 is right, 90 down, 180 left, 270 up.</p>
      {field('spread', 'Spread', { unit: '°', max: 360 })}
      {!(p.already && !burst) && (
        <div className="flex items-end gap-2">
          <div className="flex-1">{field('start', 'Starts at', { unit: 's', max: 36000, digits: 2 })}</div>
          <button type="button" id="motion-particles-here" className={`${SMALL_BTN} px-3 shrink-0`} onClick={() => change({ start: here })}>Playhead</button>
        </div>
      )}
      {burst && field('every', 'Again every (0 = once)', { unit: 's', max: 60, digits: 1 })}
      {!burst && field('until', 'Stops at (0 = never)', { unit: 's', max: 36000, digits: 2 })}
      {!burst && <Toggle id="motion-particles-already" label="Already going at the start" on={p.already} onChange={(on) => change({ already: on })} />}
      <Toggle id="motion-particles-leave" label="Leave them behind as it moves" on={p.leave} onChange={(on) => change({ leave: on })} />
      <button type="button" id="motion-particles-more" aria-expanded={more} className={`${SMALL_BTN} px-3 self-start inline-flex items-center gap-1.5`} onClick={() => setMore(!more)}>
        <Icon name="sliders" size={14} /> {more ? 'Fewer settings' : 'More settings'}
      </button>
      {more && (
        <>
          <Choice idPrefix="motion-particles-shape" label="Each piece is" columns={4} value={p.shape} options={PIECE_SHAPES} onChoose={(v) => change({ shape: v })} />
          {field('life', 'Each one lasts', { unit: 's', min: 0.1, max: 30, digits: 1 })}
          {field('sizeEnd', 'Size at its end', { unit: '%', scale: 100, max: 1000 })}
          {field('gravity', 'Falls (minus rises)', { unit: 'px', min: -10000 })}
          {field('drag', 'Slows down', { max: 20, digits: 1 })}
          {field('wander', 'Drifts about', { unit: 'px', max: 2000 })}
          {field('spin', 'Spins', { unit: '°', max: 3600 })}
          {field('vary', 'How different they are', { unit: '%', scale: 100, max: 100 })}
          {field('areaW', 'Starts across', { unit: 'px' })}
          {field('areaH', 'Starts down', { unit: 'px' })}
          <Toggle id="motion-particles-twinkle" label="Twinkle" on={p.twinkle} onChange={(on) => change({ twinkle: on })} />
          <button type="button" id="motion-particles-shuffle" className={`${SMALL_BTN} px-3 self-start inline-flex items-center gap-1.5`} onClick={() => change({ seed: p.seed + 1 })}>
            <Icon name="shuffle" size={14} /> Shuffle them
          </button>
        </>
      )}
      <p className={HINT}>Drag its box on the video to say where they come from. Turn on Leave them behind and make it move, and it draws a trail.</p>
    </div>
  );
}

/**
 * WITH ANOTHER PART (V2.9.150): this one jumps to it, or feels it come near
 * (shared/motionStudio/react.js). Pick the other, press what should happen.
 */
function TogetherCard({ node, t, edit, num, layer, others, nameOf }) {
  const [picked, setPicked] = useState(null);
  const react = node.react;
  const first = others.find((nd) => nd.kind === 'text' || nd.kind === 'shape') || others[0];
  const other = others.find((nd) => nd.id === (picked ?? react?.target)) || first;
  if (!other) return null;
  const felt = react?.target === other.id ? react : null;
  const k = Math.min(layer.scene.width, layer.scene.height) / 1080;
  const room = layer.end - layer.start - t;
  const pieces = node.kind === 'text' || node.kind === 'shape';
  const jump = (place) => {
    const duration = Math.max(0.2, Math.min(0.55, room));
    edit((s) => jumpTo(s, node.id, other.id, { t, duration, place, sources: { glyph: motionLayers.motionGlyphs.glyph, advance: motionLayers.motionGlyphs.advance } }));
    // On to where it landed: what it does next starts there.
    playOnce(layer.start + t, duration + 0.5, Math.min(layer.end - 0.05, layer.start + t + duration));
  };
  return (
    <div className={CARD} id="motion-part-together">
      <span className={SECTION_TITLE}>With another part</span>
      <SelectRow id="motion-together-with" label="Which" value={other.id} options={others.map((nd) => ({ value: nd.id, label: nd.name || nd.id }))} onChange={setPicked} />
      <span className={GROUP_LABEL}>Jump to it</span>
      <div className="flex flex-wrap gap-1.5" role="group" aria-label="Jump to it">
        {JUMP_PLACES.filter((p) => p.id !== 'end' || other.kind === 'text').map((p) => (
          <PickButton key={p.id} id={`motion-jump-${p.id}`} className="px-3" disabled={room < 0.2} onClick={() => jump(p.id)}>{p.label}</PickButton>
        ))}
      </div>
      <span className={GROUP_LABEL}>When it comes near</span>
      <div className="grid grid-cols-2 gap-1.5" role="group" aria-label="When it comes near">
        {REACT_HOWS.map((h) => (
          <PickButton key={h.id} id={`motion-react-${h.id}`} on={felt?.how === h.id}
            onClick={() => edit((s) => setReact(s, node.id, felt?.how === h.id ? null : { target: other.id, how: h.id }))}>{h.label}</PickButton>
        ))}
      </div>
      {felt && (
        <>
          <div className="grid grid-cols-3 gap-1.5" role="group" aria-label="How much">
            {REACT_AMOUNTS.map(({ id: amount, label, ...v }) => (
              <PickButton key={amount} id={`motion-react-${amount}`} on={felt.strength === Math.round(v.strength * k)}
                onClick={() => edit((s) => setReact(s, node.id, { strength: Math.round(v.strength * k), reach: Math.round(v.reach * k), tilt: v.tilt }))}>{label}</PickButton>
            ))}
          </div>
          <details>
            <summary className="text-[12px] text-[var(--text-secondary)] cursor-pointer min-h-8 inline-flex items-center">More</summary>
            <div className="flex flex-col gap-2 pt-1">
              {num('react.strength', 'How far it moves', { unit: 'px', noKey: true, min: 0, max: 2000, digits: 0 })}
              {num('react.reach', 'From how near', { unit: 'px', noKey: true, min: 1, max: 4000, digits: 0 })}
              {num('react.bounce', 'Bounces back', { unit: '%', noKey: true, scale: 100, min: 0, max: 100, digits: 0 })}
              {num('react.tilt', 'Leans', { unit: '°', noKey: true, min: 0, max: 180, digits: 0 })}
              <Toggle id="motion-react-rest" label="Also while it sits still" on={felt.rest} onChange={(on) => edit((s) => setReact(s, node.id, { rest: on }))} />
              {pieces && <Toggle id="motion-react-pieces" label={node.kind === 'text' ? 'Letter by letter' : 'Bend, not move'} on={felt.by === 'pieces'} onChange={(on) => edit((s) => setReact(s, node.id, { by: on ? 'pieces' : 'whole' }))} />}
            </div>
          </details>
        </>
      )}
      <p className={HINT}>{felt ? `Move "${nameOf(other.id)}" and this one answers, all by itself.` : 'Jump starts at the playhead. Near: this part answers whenever the other one passes.'}</p>
    </div>
  );
}

/** Broken into pieces (shared/motionStudio/shatter.js): how, how far, and how the pieces fly. */
function ShatterCard({ node, t, edit, num }) {
  const s0 = node.shatter;
  const style = s0 ? valueAt(node, 'shatter.style', t) : 'none';
  const plain = (key, label, o = {}) => num(`shatter.${key}`, label, { noKey: true, min: SHATTER_LIMITS[key][0], max: SHATTER_LIMITS[key][1], digits: 0, ...o });
  return (
    <div className={CARD} id="motion-part-shatter">
      <span className={SECTION_TITLE}>Break apart</span>
      <Choice idPrefix="motion-shatter-style" label="Break apart" columns={4} value={style}
        options={[{ value: 'none', label: 'Whole' }, ...SHATTER_STYLES.map((x) => ({ value: x.id, label: x.label }))]}
        onChoose={(v) => edit((s) => {
          if (v === 'none') return setShatter(s, node.id, null);
          const next = setShatter(s, node.id, v);
          // Picked by hand: part-way broken, so there is something to see. Its keys, if any, stay.
          return s0 ? next : setValue(next, node.id, 'shatter.amount', 0.3, t);
        })} />
      {s0 && (
        <>
          {num('shatter.amount', 'How far apart', { unit: '%', scale: 100, min: 0, max: 100, digits: 0 })}
          {plain('pieces', 'About how many pieces')}
          {plain('power', 'How far they fly', { unit: 'px' })}
          {plain('gravity', 'Falls (minus rises)', { unit: 'px' })}
          {plain('spin', 'Spins', { unit: '°' })}
          <button type="button" id="motion-shatter-shuffle" className={`${SMALL_BTN} px-3 self-start inline-flex items-center gap-1.5`}
            onClick={() => edit((s) => setValue(s, node.id, 'shatter.seed', (Number(valueAt(node, 'shatter.seed', t)) || 0) + 1, t))}>
            <Icon name="shuffle" size={14} /> Shuffle the pieces
          </button>
        </>
      )}
      <p className={HINT}>{s0 ? '0% is whole and 100% is gone. Its diamond animates it.' : 'For one click, use Burst apart, Blow away, Come together or Form from dust under Animate it.'}</p>
    </div>
  );
}

// --- Copies of a part (V2.9.63) ---------------------------------------------------------------

/**
 * A part drawn as copies (shared/motionStudio/repeat.js): how many, in a
 * line, a circle or a grid, each turned, sized and faded a step more, and
 * each able to wait behind the one before for a trail. One Undo a change.
 */
function RepeatCard({ node, edit }) {
  const rep = node.repeat;
  const change = (patch) => edit((s) => setRepeat(s, node.id, patch));
  const field = (key, label, o = {}) => {
    const scale = o.scale ?? 1;
    return (
      <NumberField id={`motion-repeat-${key}`} label={label} unit={o.unit || ''} min={o.min ?? -10000} max={o.max ?? 10000} digits={o.digits ?? 0}
        value={rep[key] * scale} onCommit={(v) => change({ [key]: v / scale })} />
    );
  };
  return (
    <div className={CARD} id="motion-part-repeat">
      <span className={SECTION_TITLE}>Copies</span>
      <Toggle id="motion-repeat" label="Show copies of it" on={!!rep} onChange={(on) => change(on ? { ...REPEAT_DEFAULTS } : null)} />
      {rep && (
        <>
          {field('count', 'How many, it included', { min: 2, max: 40 })}
          <Choice idPrefix="motion-repeat-layout" label="Laid out" columns={3} value={rep.layout}
            options={[{ value: 'line', label: 'In a line' }, { value: 'circle', label: 'In a circle' }, { value: 'grid', label: 'In a grid' }]}
            onChoose={(v) => change({ layout: v })} />
          {rep.layout === 'circle' ? (
            <>
              {field('radius', 'Circle size', { unit: 'px', min: 0 })}
              <Toggle id="motion-repeat-orient" label="Each copy faces out" on={rep.orient} onChange={(on) => change({ orient: on })} />
            </>
          ) : (
            <>
              {rep.layout === 'grid' && field('columns', 'Copies per row', { min: 1, max: 40 })}
              {field('x', 'Step across', { unit: 'px' })}
              {field('y', rep.layout === 'grid' ? 'Step down' : 'Step up and down', { unit: 'px' })}
            </>
          )}
          {field('rotate', 'Each copy turns', { unit: '°', min: -360, max: 360 })}
          {field('scale', "Each copy's size", { unit: '%', scale: 100, min: 5, max: 300 })}
          {field('fade', "Last copy's opacity", { unit: '%', scale: 100, min: 0, max: 100 })}
          {field('delay', 'Each copy waits', { unit: 's', min: 0, max: 10, digits: 2 })}
          <p className={HINT}>Copies do everything the part does. Make each copy wait a little and a moving part leaves a trail.</p>
        </>
      )}
    </div>
  );
}

// --- Motion blur (V2.9.64) ---------------------------------------------------------------------

/**
 * A part that moves fast leaves a soft streak, like a real camera
 * (shared/motionStudio/motionBlur.js). Only while it moves: standing still
 * it stays sharp. One Undo a change.
 */
function MotionBlurCard({ node, edit }) {
  const blur = node.motionBlur;
  const change = (patch) => edit((s) => setMotionBlur(s, node.id, patch));
  const nearest = (list, key, v) => list.reduce((best, o) => (Math.abs(o[key] - v) < Math.abs(best[key] - v) ? o : best), list[0]).id;
  return (
    <div className={CARD} id="motion-part-blur">
      <span className={SECTION_TITLE}>Motion blur</span>
      <Toggle id="motion-blur" label="Blur it when it moves fast" on={!!blur} onChange={(on) => change(on ? { ...MOTION_BLUR_DEFAULTS } : null)} />
      {blur && (
        <>
          <span className={GROUP_LABEL}>How much</span>
          <Choice idPrefix="motion-blur-amount" label="How much" columns={4} value={nearest(BLUR_AMOUNTS, 'shutter', blur.shutter)}
            options={BLUR_AMOUNTS.map((o) => ({ value: o.id, label: o.label }))}
            onChoose={(v) => change({ shutter: BLUR_AMOUNTS.find((o) => o.id === v).shutter })} />
          <span className={GROUP_LABEL}>Quality</span>
          <Choice idPrefix="motion-blur-quality" label="Quality" columns={2} value={nearest(BLUR_QUALITIES, 'samples', blur.samples)}
            options={BLUR_QUALITIES.map((o) => ({ value: o.id, label: o.label }))}
            onChoose={(v) => change({ samples: BLUR_QUALITIES.find((o) => o.id === v).samples })} />
        </>
      )}
      <p className={HINT}>It blurs only while it moves; standing still it stays sharp. Smooth looks best; Quick exports faster.</p>
    </div>
  );
}

// --- Moves with the sound (V2.9.63) ------------------------------------------------------------

function PlainSlider({ id, label, value, min, max, step, format, onChange }) {
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className={GROUP_LABEL}>{label}</label>
      <div className="flex items-center gap-2">
        <input id={id} type="range" min={min} max={max} step={step} className={SLIDER} value={value} onChange={(e) => onChange(Number(e.target.value))} />
        <span className={VALUE_BADGE}>{format(value)}</span>
      </div>
    </div>
  );
}

/**
 * Makes one of the part's values pulse on the beats or follow how loud the
 * sound is (shared/motionStudio/soundMotion.js): it writes keyframes, so the
 * keys can be changed afterwards; pressing again replaces them; Take it off
 * puts the value back.
 */
function SoundMotionCard({ layer, node, t, edit }) {
  const choice = useSoundMotionChoice();
  const [state, setState] = useState({ busy: false, message: null, problem: false });
  const source = choice.mode === 'voice' ? loudSourceLabel() : soundSourceLabel();
  const moving = SOUND_TARGETS.filter((x) => Number.isFinite(node.soundBase?.[x.path]));
  const withVoice = SOUND_TARGETS.filter((x) => isVoiceCode(codeOf(node, x.path)));
  const go = async () => {
    if (choice.mode === 'voice') {
      const has = codeOf(node, choice.path);
      if (has && !isVoiceCode(has)) { setState({ busy: false, message: 'This already moves by its own code. Take that code off first.', problem: true }); return; }
      edit((s) => setVoiceMotion(s, node.id, choice.path, choice.amount));
      setState({ busy: false, message: 'Done: it moves with the voice.', problem: false });
      return;
    }
    setState({ busy: true, message: 'Listening to the sound…', problem: false });
    const r = await makeMoveWithSound(layer.id, node.id, choice.path, { mode: choice.mode, amount: choice.amount, settle: choice.settle, smooth: choice.smooth, t });
    setState(r.problem
      ? { busy: false, message: r.problem, problem: true }
      : { busy: false, message: choice.mode === 'beats' ? `Done: it moves on ${r.found} beat${r.found === 1 ? '' : 's'}.` : 'Done: it follows how loud the sound is.', problem: false });
  };
  return (
    <div className={CARD} id="motion-part-sound">
      <span className={SECTION_TITLE}>Moves with the sound</span>
      <p className={HINT} id="motion-sound-source">{!source ? 'There is no sound to follow yet.' : choice.mode === 'voice' ? `Listens to: ${source}. It stays with it when you move or cut it.` : `Listens to: ${source}. Change that in Rhythm.`}</p>
      <Choice idPrefix="motion-sound-what" label="What moves" columns={3} value={choice.path}
        options={SOUND_TARGETS.map((x) => ({ value: x.path, label: x.label }))} onChoose={choice.setPath} />
      <Choice idPrefix="motion-sound-mode" label="Moves with" columns={3} value={choice.mode}
        options={[{ value: 'voice', label: 'The voice' }, { value: 'beats', label: 'The beats' }, { value: 'loudness', label: 'How loud it is' }]} onChoose={choice.setMode} />
      <PlainSlider id="motion-sound-amount" label="How strong" value={Math.round(choice.amount * 100)} min={0} max={100} step={5} format={(v) => `${v}%`} onChange={(v) => choice.setAmount(v / 100)} />
      {choice.mode === 'beats'
        ? <PlainSlider id="motion-sound-settle" label="Settles back in" value={choice.settle} min={0.05} max={1} step={0.05} format={(v) => `${v.toFixed(2)} s`} onChange={choice.setSettle} />
        : choice.mode === 'loudness' && <PlainSlider id="motion-sound-smooth" label="Smooth" value={Math.round(choice.smooth * 100)} min={0} max={100} step={5} format={(v) => `${v}%`} onChange={(v) => choice.setSmooth(v / 100)} />}
      <button type="button" id="motion-sound-go" className={`${SECONDARY_BTN} inline-flex items-center justify-center gap-1.5`} disabled={state.busy || !source} onClick={go}>
        <Icon name={state.busy ? 'loading' : 'sound'} size={14} className={state.busy ? 'animate-spin' : ''} /> {state.busy ? 'Listening…' : 'Move it with the sound'}
      </button>
      {state.message && <p id="motion-sound-status" role="status" className={state.problem ? 'text-[12px] text-[var(--error)] m-0' : HINT}>{state.message}</p>}
      {moving.length + withVoice.length > 0 && (
        <ul className="flex flex-col gap-1.5 m-0 p-0 list-none" aria-label="Moving with the sound">
          {withVoice.map((x) => (
            <li key={`voice-${x.path}`} className="flex items-center justify-between gap-2">
              <span className="text-[12px] text-[var(--text-primary)]">{x.label} moves with the voice</span>
              <button type="button" id={`motion-voice-off-${x.path.replace('.', '-')}`} className={`${SMALL_BTN} px-3`} onClick={() => edit((s) => setCode(s, node.id, x.path, ''))}>Take it off</button>
            </li>
          ))}
          {moving.map((x) => (
            <li key={x.path} className="flex items-center justify-between gap-2">
              <span className="text-[12px] text-[var(--text-primary)]">{x.label} moves with the sound</span>
              <button type="button" id={`motion-sound-off-${x.path.replace('.', '-')}`} className={`${SMALL_BTN} px-3`} onClick={() => edit((s) => removeSoundMotion(s, node.id, x.path))}>Take it off</button>
            </li>
          ))}
        </ul>
      )}
      {choice.mode !== 'voice' && <p className={HINT}>It writes keyframes, so you can change any of them on the Keys timeline. Pressing again replaces them.</p>}
    </div>
  );
}

// --- Letters and words coming in and going out (V2.9.62) ------------------------------------

const TEXT_ANIM_STYLE_OPTIONS = [
  { value: 'fade', label: 'Fade' }, { value: 'rise', label: 'Rise' }, { value: 'drop', label: 'Drop' }, { value: 'slide', label: 'Slide' },
  { value: 'pop', label: 'Pop' }, { value: 'spin', label: 'Spin' }, { value: 'blur', label: 'Blur' }, { value: 'type', label: 'Type on' }
];
const TEXT_ANIM_ORDER_OPTIONS = [
  { value: 'start', label: 'First to last' }, { value: 'end', label: 'Last to first' }, { value: 'middle', label: 'From the middle out' },
  { value: 'edges', label: 'From the edges in' }, { value: 'random', label: 'Random' }
];

/**
 * A text part's letters or words coming in and going out one after another,
 * from one setting (./textAnim.js): which pieces, then for coming in and for
 * going out, how each piece moves, which goes first, when it starts and how
 * quick it is. Every change is one Undo.
 */
function TextAnimCard({ node, t, length, edit }) {
  const anim = node.textAnim || {};
  const by = anim.in?.by || anim.out?.by || 'letter';
  const content = String(valueAt(node, 'text.content', t) ?? '');
  const change = (which, patch, o) => edit((s) => setTextAnim(s, node.id, which, patch), o);
  const turnOn = (which) => {
    if (which === 'in') return change('in', { start: Math.round(t * 100) / 100 });
    // Going out ends with the motion, after coming in when there is one.
    const probe = setTextAnim({ nodes: [node] }, node.id, 'out', {}).nodes[0];
    const takes = textAnimLength(probe, 'out', content);
    const after = anim.in ? anim.in.start + textAnimLength(node, 'in', content) : 0;
    return change('out', { start: Math.round(Math.max(after, length - takes - 0.1, 0) * 100) / 100 });
  };
  const section = (which, title) => {
    const entry = anim[which];
    const p = `motion-text-anim-${which}`;
    return (
      <div className="flex flex-col gap-2.5" id={p}>
        <Toggle id={p} label={title} on={!!entry} onChange={(on) => (on ? turnOn(which) : change(which, null))} />
        {entry && (
          <>
            <Choice idPrefix={`${p}-style`} label={`How each piece ${which === 'in' ? 'comes in' : 'goes out'}`} columns={4} value={entry.style}
              options={TEXT_ANIM_STYLE_OPTIONS} onChoose={(v) => change(which, { style: v })} />
            <SelectRow id={`${p}-order`} label="Goes first" value={entry.order} options={TEXT_ANIM_ORDER_OPTIONS} onChange={(v) => change(which, { order: v })} />
            {entry.order === 'random' && (
              <button type="button" id={`${p}-shuffle`} className={`${SMALL_BTN} inline-flex items-center justify-center gap-1.5 px-3 self-start`}
                onClick={() => change(which, { seed: entry.seed + 1 })}>
                <Icon name="shuffle" size={14} /> Shuffle again
              </button>
            )}
            <div className="flex items-end gap-2">
              <div className="flex-1">
                <NumberField id={`${p}-start`} label="Starts at" unit="s" min={0} max={Math.max(0, Math.round(length * 100) / 100)} digits={2}
                  value={entry.start} onCommit={(v) => change(which, { start: v })} />
              </div>
              <button type="button" id={`${p}-here`} className={`${SMALL_BTN} px-3 shrink-0`} onClick={() => change(which, { start: Math.round(t * 100) / 100 })}>Playhead</button>
            </div>
            {entry.style !== 'type' && (
              <NumberField id={`${p}-each`} label="Each piece takes" unit="s" min={0.02} max={10} digits={2} value={entry.each} onCommit={(v) => change(which, { each: v })} />
            )}
            <NumberField id={`${p}-gap`} label="Next one starts after" unit="s" min={0} max={5} digits={2} value={entry.gap} onCommit={(v) => change(which, { gap: v })} />
            {which === 'in' && <GrowRows entry={entry} change={(patch, o) => change('in', patch, o)} />}
            <p className={HINT} id={`${p}-summary`}>{summaryOf(entry, textAnimLength(node, which, content))}</p>
          </>
        )}
      </div>
    );
  };
  return (
    <div className={CARD} id="motion-part-text-anim">
      <span className={SECTION_TITLE}>Letters and words</span>
      <p className={HINT}>Bring the words in and take them out a piece at a time, with no keyframes to set.</p>
      <Choice idPrefix="motion-text-anim-by" label="Pieces" columns={2} value={by}
        options={[{ value: 'letter', label: 'Letter by letter' }, { value: 'word', label: 'Word by word' }]}
        onChoose={(v) => { ['in', 'out'].forEach((w) => { if (anim[w]) change(w, { by: v }); }); if (!anim.in && !anim.out) change('in', { by: v, start: Math.round(t * 100) / 100 }); }} />
      {section('in', 'Coming in')}
      <div className="h-px bg-[var(--border-color)]" />
      {section('out', 'Going out')}
    </div>
  );
}

const seconds = (v) => `${Math.round(v * 100) / 100} s`;
function summaryOf(entry, takes) {
  return `From ${seconds(entry.start)} to ${seconds(entry.start + takes)}.`;
}

function MorphToLetter({ onMorph }) {
  const [char, setChar] = useState('');
  const [error, setError] = useState('');
  const check = (v) => (v.trim() ? '' : 'Type the letter or number it should become.');
  const go = () => {
    const problem = check(char);
    setError(problem);
    if (!problem) onMorph(char.trim());
  };
  return (
    <div className="flex flex-col gap-1">
      <div className="flex items-center gap-2">
        <label htmlFor="motion-morph-letter" className="text-[12px] text-[var(--text-primary)] shrink-0">Or a letter</label>
        <input id="motion-morph-letter" type="text" maxLength={2} value={char} placeholder="A"
          aria-invalid={!!error} aria-describedby={error ? 'motion-morph-letter-error' : undefined}
          onChange={(e) => { setChar(e.target.value); if (error) setError(check(e.target.value)); }}
          onBlur={() => { if (char) setError(check(char)); }}
          onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); go(); } }}
          className={`${INPUT} !w-20 text-center ${error ? '!border-[var(--error)]' : ''}`} />
        <button type="button" id="motion-morph-letter-go" className={`${SMALL_BTN} px-3 inline-flex items-center gap-1.5`} onClick={go}>
          <Icon name="text" size={13} /> Morph
        </button>
      </div>
      {error && <p id="motion-morph-letter-error" role="alert" className="text-[12px] text-[var(--error)]">{error}</p>}
    </div>
  );
}

// ── WHAT A PART SHOWS (V2.9.34) ─────────────────────────────────────────
// A media part shows the video or a picture from Media; a closed shape is
// filled with a colour, the video, or a picture. Switching keeps everything
// else (place, size, keys, effects).

/** The video or a picture, for a media part. Picking a picture keeps the part's width and takes the picture's shape. */
function MediaSource({ node, t, edit }) {
  const source = valueAt(node, 'media.source', t) || 'video';
  const pictureId = motionPictureId(source);
  const [want, setWant] = useState(pictureId ? 'picture' : 'video');
  const showing = pictureId ? 'picture' : want;
  const pick = (item) => edit((s) => {
    let next = setValue(s, node.id, 'media.source', motionPictureSource(item.assetId), t);
    const w = Number(valueAt(node, 'media.w', t)) || item.width || 400;
    if (item.width > 0 && item.height > 0) next = setValue(next, node.id, 'media.h', Math.round(w * (item.height / item.width)), t);
    return next;
  });
  return (
    <>
      <Choice idPrefix="motion-media-source" label="Shows" columns={2} value={showing}
        options={[{ value: 'video', label: 'The video' }, { value: 'picture', label: 'A picture' }]}
        onChoose={(v) => {
          setWant(v);
          if (v === 'video' && pictureId) edit((s) => setValue(s, node.id, 'media.source', 'video', t));
        }} />
      {showing === 'picture' && <MotionPicturePicker id="motion-media-picture" value={pictureId} onPick={pick} />}
    </>
  );
}

/** A colour, a gradient, the video, or a picture inside a closed shape. */
function ShapeFill({ node, t, edit, set, colour, openField, setOpenField, keyButton }) {
  const pictureId = motionPictureId(valueAt(node, 'fill.media', t) || '');
  const current = fillKind(node, t);
  // Picture is asked for before one is picked: nothing changes on the shape until then.
  const [picking, setPicking] = useState(false);
  const showing = picking ? 'picture' : current;
  return (
    <>
      <span className={`${GROUP_LABEL} mt-1`}>Fill with</span>
      <Choice idPrefix="motion-fill-kind" label="Fill with" columns={2} value={showing}
        options={[{ value: 'colour', label: 'Colour' }, { value: 'gradient', label: 'Gradient' }, { value: 'video', label: 'The video' }, { value: 'picture', label: 'A picture' }]}
        onChoose={(v) => {
          setPicking(v === 'picture' && current !== 'picture');
          if (v !== 'picture') edit((s) => setFillKind(s, node.id, v, t));
        }} />
      {showing === 'colour' && colour('fill.color', 'Fill colour')}
      {showing === 'gradient' && (
        <GradientFill value={valueAt(node, 'fill.gradient', t)} write={(g, o) => set('fill.gradient', g, o)}
          openField={openField} setOpenField={setOpenField} keyButton={keyButton} />
      )}
      {showing === 'picture' && (
        <MotionPicturePicker id="motion-fill-picture" value={pictureId}
          onPick={(item) => { setPicking(false); set('fill.media', motionPictureSource(item.assetId)); }} />
      )}
      {(showing === 'video' || showing === 'picture') && (
        <Choice idPrefix="motion-fill-fit" label="Fit" columns={3} value={valueAt(node, 'fill.fit', t) || 'cover'}
          options={[{ value: 'cover', label: 'Fill' }, { value: 'contain', label: 'Fit' }, { value: 'stretch', label: 'Stretch' }]}
          onChoose={(v) => set('fill.fit', v)} />
      )}
    </>
  );
}

const swatch = (colors) => ({ backgroundImage: `linear-gradient(90deg, ${colors.join(', ')})` });

/**
 * A shape's gradient (shared/motionStudio/gradient.js): looks to start from,
 * straight or round, its 2 to 6 colours, which way it goes and whether it
 * melts away at the edge. Its diamond keyframes all of it at once.
 */
export function GradientFill({ value: g, idBase = 'motion-gradient', coloursOnly = false, write, openField, setOpenField, keyButton }) {
  const patch = (p, o) => write({ ...g, ...p }, o);
  const radial = !coloursOnly && g.type === 'radial';
  const swirl = !coloursOnly && g.type === 'conic';
  const share = (v, fallback) => Math.round((Number.isFinite(v) ? v : fallback) * 100);
  const hex = (c) => (/^#[0-9a-f]{6}/i.test(c) ? c.slice(0, 7).toUpperCase() : '#FFFFFF');
  return (
    <div className="flex flex-col gap-2.5" id={`${idBase}`}>
      <div className="flex items-center gap-2">
        <span aria-hidden="true" className="flex-1 h-6 rounded-[6px] border border-[var(--border-color)]" style={swatch(g.colors.map(hex))} />
        {keyButton}
      </div>
      <div className="grid grid-cols-4 gap-1.5" role="group" aria-label="Gradient looks">
        {GRADIENT_LOOKS.map((look) => (
          <button key={look.id} type="button" data-gradient-look={look.id} title={look.label} aria-label={`${look.label} gradient`}
            aria-pressed={look.colors.join() === g.colors.join()}
            className="h-9 pointer-coarse:h-11 rounded-[6px] border-2 border-[var(--border-color)] cursor-pointer hover:border-[var(--border-color-hover)] aria-pressed:border-[var(--accent-color)] focus-visible:outline-2 focus-visible:outline-[var(--accent-color)]"
            style={swatch(look.colors)} onClick={() => patch({ colors: look.colors.slice() })} />
        ))}
      </div>
      {!coloursOnly && (
        <Choice idPrefix={`${idBase}-type`} label="Gradient shape" columns={3} value={radial ? 'radial' : swirl ? 'conic' : 'linear'}
          options={[{ value: 'linear', label: 'Straight' }, { value: 'radial', label: 'Round' }, { value: 'conic', label: 'Swirl' }]}
          onChoose={(v) => write(gradientOfType(g, v))} />
      )}
      {g.colors.map((c, i) => (
        // The list is only ever changed at a known place, so its position is its identity.
        <div className="flex items-center gap-2" key={i}>
          <div className="flex-1">
            <ColorRow id={`${idBase}-colour-${i + 1}`} label={`Colour ${i + 1}`} value={hex(c)} openField={openField} setOpenField={setOpenField}
              apply={(v, o) => patch({ colors: g.colors.map((x, n) => (n === i ? v : x)) }, o)} />
          </div>
          {g.colors.length > MIN_GRADIENT_COLOURS && (
            <button type="button" id={`${idBase}-remove-${i + 1}`} aria-label={`Remove colour ${i + 1}`} title="Remove this colour"
              className={`${SMALL_BTN} w-ctl px-0 inline-flex items-center justify-center`} onClick={() => write(removeGradientColour(g, i))}>
              <Icon name="close" size={14} />
            </button>
          )}
        </div>
      ))}
      <div className="flex flex-wrap gap-2">
        {g.colors.length < MAX_GRADIENT_COLOURS && (
          <button type="button" id={`${idBase}-add`} className={`${SMALL_BTN} px-3 inline-flex items-center gap-1.5`} onClick={() => write(addGradientColour(g))}>
            <Icon name="plus" size={14} /> Add a colour
          </button>
        )}
        <button type="button" id={`${idBase}-flip`} className={`${SMALL_BTN} px-3`} onClick={() => patch({ colors: g.colors.slice().reverse() })}>Flip</button>
      </div>
      {!radial && !coloursOnly && (
        <GestureSlider id={`${idBase}-angle`} label="Direction" value={Number.isFinite(g.angle) ? g.angle : swirl ? 0 : 90} min={0} max={360} step={1}
          format={(v) => `${Math.round(v)}°`} write={(v, o) => patch({ angle: v }, o)} />
      )}
      {(radial || swirl) && (
        <>
          {swirl && (
            <GestureSlider id={`${idBase}-turns`} label="Times round" value={g.turns || 1} min={1} max={8} step={1}
              format={(v) => `${v}`} write={(v, o) => patch({ turns: v }, o)} />
          )}
          {radial && <GestureSlider id={`${idBase}-radius`} label="Reach" value={share(g.radius, 0.6)} min={5} max={150} step={1}
            format={(v) => `${v}%`} write={(v, o) => patch({ radius: v / 100 }, o)} />}
          <GestureSlider id={`${idBase}-cx`} label="Middle, across" value={share(g.cx, 0.5)} min={0} max={100} step={1}
            format={(v) => `${v}%`} write={(v, o) => patch({ cx: v / 100 }, o)} />
          <GestureSlider id={`${idBase}-cy`} label="Middle, down" value={share(g.cy, 0.5)} min={0} max={100} step={1}
            format={(v) => `${v}%`} write={(v, o) => patch({ cy: v / 100 }, o)} />
        </>
      )}
      {!swirl && !coloursOnly && <Toggle id={`${idBase}-fade`} label="Fade away at the end" on={!!g.fade} onChange={(on) => { const { fade, ...rest } = g; write(on ? { ...rest, fade: true } : rest); }} />}
      <p className={HINT}>{g.fade ? 'A round gradient that fades on a big circle looks like soft light.' : 'Its diamond animates the whole gradient: change the colours further along and they blend.'}</p>
    </div>
  );
}

/** A lighter version of a colour (#RRGGBB), for a gradient's starting second colour. */
function lighten(hex) {
  const n = parseInt(String(hex).slice(1), 16);
  if (!Number.isFinite(n)) return '#FFFFFF';
  const up = (c) => Math.round(c + (255 - c) * 0.55);
  return `#${[(n >> 16) & 255, (n >> 8) & 255, n & 255].map((c) => up(c).toString(16).padStart(2, '0')).join('')}`.toUpperCase();
}

export function BackgroundCard({ layer }) {
  const [openField, setOpenField] = useState(null);
  const [picking, setPicking] = useState(false);
  const bg = layer.scene?.background || null;
  if (!layer.scene) return null;
  const write = (patch, o) => motionLayers.setMotionBackground(layer.id, patch, o);
  const colour = String(evaluateProp(bg?.color, 0) || BACKGROUND_DEFAULTS.color).toUpperCase();
  const opacity = Number(evaluateProp(bg?.opacity, 0) ?? 1);
  const animated = !!bg && ['color', 'opacity', 'color2', 'angle'].some((k) => bg[k] && typeof bg[k] === 'object');
  const pictureId = motionPictureId(evaluateProp(bg?.picture, 0));
  const colour2 = bg?.color2 ? String(evaluateProp(bg.color2, 0)).toUpperCase() : null;
  const kind = pictureId ? 'picture' : colour2 ? 'gradient' : 'colour';
  const angle = Number(evaluateProp(bg?.angle, 0));
  const choose = (v) => {
    if (v === 'colour') write({ color2: null, picture: null });
    // A second colour that suits the first: the first, lightened.
    if (v === 'gradient') write({ picture: null, color2: colour2 || lighten(colour) });
    if (v === 'picture') setPicking(true);
  };
  const showPicker = kind === 'picture' || picking;
  return (
    <div className={CARD} id="motion-background">
      <span className={SECTION_TITLE}>Background</span>
      <Toggle id="motion-background-fill" label="A fill behind the motion" on={!!bg}
        onChange={(on) => { setPicking(false); write(on ? { color: colour, opacity: 1 } : null); }} />
      {bg && (
        <>
          <Choice idPrefix="motion-background-kind" label="Fill" columns={3} value={showPicker ? 'picture' : kind}
            options={[{ value: 'colour', label: 'Colour' }, { value: 'gradient', label: 'Gradient' }, { value: 'picture', label: 'Picture' }]}
            onChoose={(v) => { if (v !== 'picture') setPicking(false); choose(v); }} />
          {!showPicker && (
            <ColorRow id="motion-background-color" label={kind === 'gradient' ? 'From' : 'Colour'} value={colour} openField={openField} setOpenField={setOpenField}
              apply={(hex, o) => write({ color: hex }, o)} />
          )}
          {!showPicker && kind === 'gradient' && (
            <>
              <ColorRow id="motion-background-color2" label="To" value={colour2} openField={openField} setOpenField={setOpenField}
                apply={(hex, o) => write({ color2: hex }, o)} />
              <GestureSlider id="motion-background-angle" label="Direction" value={Number.isFinite(angle) ? angle : 180} min={0} max={360} step={1}
                format={(v) => `${Math.round(v)}°`} write={(v, o) => write({ angle: v }, o)} />
            </>
          )}
          {showPicker && (
            <>
              <MotionPicturePicker id="motion-background-picture" value={pictureId}
                onPick={(item) => { setPicking(false); write({ picture: motionPictureSource(item.assetId), color2: null }); }} />
              {pictureId && (
                <Choice idPrefix="motion-background-fit" label="Fit" columns={3} value={evaluateProp(bg.fit, 0) || 'cover'}
                  options={[{ value: 'cover', label: 'Fill' }, { value: 'contain', label: 'Fit' }, { value: 'stretch', label: 'Stretch' }]}
                  onChoose={(v) => write({ fit: v })} />
              )}
            </>
          )}
          <GestureSlider id="motion-background-opacity" label="Opacity" value={Math.round(opacity * 100)} min={0} max={100} step={1}
            format={(v) => `${v}%`} write={(v, o) => write({ opacity: v / 100 }, o)} />
          {animated && <p className={HINT}>It changes over time (set by code or AI). A change here replaces that with one value.</p>}
        </>
      )}
      {!bg && <p className={HINT}>Off: the video shows behind the parts. Turn it on for a colour, a gradient or a picture, then lower the opacity to tint the video.</p>}
    </div>
  );
}
