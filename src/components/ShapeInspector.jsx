/**
 * The Shape panel — adding shapes and editing the selected SHAPE LAYER
 * (shared/shapeLayer.js): kind, timing, its place in the one layer stack,
 * resting geometry, fill, border, corners, shadow, and its motion
 * (ObjectMotionGallery.jsx: entrance, exit, loop). The same controls as the Image panel
 * (LayerInspectorControls.jsx), writing through
 * src/js/components/shapeLayers.js.
 */
import { BasicCard } from './BasicCard.jsx';
import { shapeBasicTarget, layerFadesTarget } from '../js/components/basicTransform.js';
import { FadesCard } from './FadesCard.jsx';
import { useEffect, useState } from 'react';
import { appState, subscribe } from '../js/state.js';
import * as shapeLayers from '../js/components/shapeLayers.js';
import { duplicateObject } from '../js/components/objectClipboard.js';
import { SHAPE_KINDS, SHAPE_LABELS, ROUNDABLE_KINDS, shapeOutlineSvg } from '../../shared/shapeLayer.js';
import { KEYWORD_ICON_SET } from '../../shared/motion/keywordIcons.js';
import { KeywordIconGlyph } from './KeywordIconGlyph.jsx';
import { importImageAsset } from '../js/components/imageLayers.js';
import { IMAGE_ACCEPT } from '../../shared/imageFormats.js';
import { isAnnotationKind, DRAW_DIRECTIONS, DRAW_DIRECTION_LABELS, LINE_STYLES, LINE_STYLE_LABELS } from '../../shared/annotationStrokes.js';
import { ObjectMotionGallery } from './ObjectMotionGallery.jsx';
import { LayerOrderControls } from './LayerControls.jsx';
import { Transform3DCard } from './Transform3DCard.jsx';
import { normalizeTransform3d } from '../../shared/transform3d.js';
import { GlassCard } from './GlassCard.jsx';
import { CARD, SECTION_TITLE, HINT, SELECT, SELECT_INLINE, SECONDARY_BTN, ROW_BASE, TOGGLE_BTN_BASE, TOGGLE_BTN_ON, TOGGLE_BTN_OFF, Slider as SharedSlider, Toggle, ColorRow, TimeField } from './LayerInspectorControls.jsx';
import { usePlayheadTime } from '../lib/usePlayheadTime.js';
import { layerAtTime, hasLayerKeyframes } from '../../shared/layerKeyframes.js';
import { PICTURE_ZOOM_MIN, PICTURE_ZOOM_MAX, PICTURE_PAN_MAX } from '../../shared/shapeLayer.js';
import { startPictureAdjust, stopPictureAdjust, useAdjustingPicture } from '../js/components/pictureAdjust.js';

const SHAPE_API = { get: shapeLayers.getShapeLayer, update: shapeLayers.updateShapeLayer };

/** A shape kind's outline, small — the shape library's buttons (V2.8.6). */
export function ShapeGlyph({ kind, size = 22 }) {
  const open = kind === 'line' || kind === 'arrow' || kind.endsWith('-annotation');
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true" fill={open ? 'none' : 'currentColor'} fillOpacity={open ? undefined : 0.22}
      stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" strokeLinecap="round">
      <path d={shapeOutlineSvg(kind)} />
    </svg>
  );
}

const FILL_TABS = [['colour', 'Colour'], ['image', 'Picture'], ['icon', 'Icon']];

/**
 * THE PICTURE INSIDE A SHAPE (V2.9.18): Fill (cut to the shape) or Fit
 * (whole, inside it), then zoom, move and turn it — here, or by dragging it
 * on the video in Adjust mode. The shape itself stays where it is. Every value
 * keyframes like the shape's own (a slow push-in inside a circle).
 */
function PictureInShape({ shape, setFill }) {
  const fill = shape.appearance.fill;
  const adjusting = useAdjustingPicture() === shape.id;
  const pct = (v) => `${Math.round(v)}%`;
  return (
    <div className="flex flex-col gap-2.5 pt-1" id="shape-picture">
      <div className="flex gap-2" role="radiogroup" aria-label="Picture size">
        {[['fill', 'Fill'], ['fit', 'Fit']].map(([value, label]) => (
          <button
            key={value} type="button" role="radio" aria-checked={(fill.fit || 'fill') === value} id={`shape-picture-${value}`}
            className={`${TOGGLE_BTN_BASE} ${(fill.fit || 'fill') === value ? TOGGLE_BTN_ON : TOGGLE_BTN_OFF}`}
            onClick={() => setFill({ fit: value })}
          >{label}</button>
        ))}
      </div>
      <Slider id="shape-picture-zoom" layerId={shape.id} label="Zoom" value={(fill.zoom || 1) * 100} min={PICTURE_ZOOM_MIN * 100} max={PICTURE_ZOOM_MAX * 100} step={1} format={pct}
        onLive={(v, o) => setFill({ zoom: v / 100 }, o)} />
      <Slider id="shape-picture-x" layerId={shape.id} label="Left / right" value={fill.panX || 0} min={-PICTURE_PAN_MAX} max={PICTURE_PAN_MAX} step={1} format={pct}
        onLive={(v, o) => setFill({ panX: v }, o)} />
      <Slider id="shape-picture-y" layerId={shape.id} label="Up / down" value={fill.panY || 0} min={-PICTURE_PAN_MAX} max={PICTURE_PAN_MAX} step={1} format={pct}
        onLive={(v, o) => setFill({ panY: v }, o)} />
      <Slider id="shape-picture-turn" layerId={shape.id} label="Turn" value={fill.rotation || 0} min={-180} max={180} step={1} format={(v) => `${Math.round(v)}°`}
        onLive={(v, o) => setFill({ rotation: v }, o)} />
      <div className="flex gap-2">
        <button
          type="button" id="shape-picture-adjust" aria-pressed={adjusting}
          className={`${TOGGLE_BTN_BASE} ${adjusting ? TOGGLE_BTN_ON : TOGGLE_BTN_OFF}`}
          onClick={() => (adjusting ? stopPictureAdjust() : startPictureAdjust(shape.id))}
        >{adjusting ? 'Done' : 'Adjust on the video'}</button>
        <button type="button" id="shape-picture-reset" className={`${SECONDARY_BTN} px-4 shrink-0`}
          onClick={() => setFill({ zoom: 1, panX: 0, panY: 0, rotation: 0 })}>Reset</button>
      </div>
      <p className={HINT}>
        {adjusting
          ? 'Drag on the video to move the picture inside the shape; scroll or pinch to zoom. The shape stays where it is.'
          : 'Or double-click the shape on the video to adjust the picture there.'}
      </p>
    </div>
  );
}

/**
 * WHAT FILLS THE SHAPE (V2.8.6): its colour; a picture, cut to the outline
 * and cover-fitted; or an icon on the colour. One write each (one Undo).
 */
function FillChoice({ shape, openField, setOpenField }) {
  const id = shape.id;
  const fill = shape.appearance.fill;
  const kind = fill.kind || 'colour';
  const [problem, setProblem] = useState(null);
  const [busy, setBusy] = useState(false);
  const setFill = (fields, opts) => shapeLayers.patchShapeLayer(id, 'fill', fields, opts);
  const choosePicture = async (file) => {
    if (!file) return;
    setBusy(true); setProblem(null);
    try {
      const { assetId, width, height } = await importImageAsset(file);
      setFill({ kind: 'image', assetId, naturalWidth: width, naturalHeight: height });
    } catch (err) {
      // Any image format is taken (V2.9.18); the reason comes back in plain words.
      setProblem(err?.message || 'That picture could not be added. Try another picture.');
    }
    setBusy(false);
  };
  return (
    <div className="flex flex-col gap-2.5" id="shape-fill-choice">
      <div className="grid grid-cols-3 gap-1" role="radiogroup" aria-label="Fill with">
        {FILL_TABS.map(([value, label]) => (
          <button
            key={value} type="button" role="radio" aria-checked={kind === value} data-fill-kind={value}
            className={`h-ctl-sm rounded-[var(--radius-sm)] border text-[12px] font-semibold cursor-pointer ${kind === value ? 'border-[var(--accent-color)] text-[var(--accent-color)]' : 'border-[var(--border-color)] text-[var(--text-muted)]'}`}
            onClick={() => {
              if (value === 'colour') setFill({ kind: 'colour' });
              if (value === 'icon') setFill({ kind: 'icon', icon: fill.icon || 'Star', iconColor: fill.iconColor || '#111114' });
              if (value === 'image') document.getElementById('shape-fill-file')?.click();
            }}
          >{label}</button>
        ))}
      </div>
      <input id="shape-fill-file" type="file" accept={IMAGE_ACCEPT} className="hidden"
        onChange={(e) => { choosePicture(e.target.files?.[0]); e.target.value = ''; }} />
      <ColorRow id="shape-fill-color" label={kind === 'image' ? 'Colour (while the picture loads)' : 'Colour'} value={fill.color} openField={openField} setOpenField={setOpenField}
        tone={fill} onShade={(v, o) => setFill({ shade: v }, o)} apply={(hex, o, opacity) => setFill({ color: hex, ...(opacity != null ? { opacity } : {}) }, o)} />
      {kind === 'image' && (
        <div className="flex items-center justify-between gap-2">
          <span className={HINT}>The picture is cut to the shape. Move, zoom and turn it inside the shape below.</span>
          <button type="button" className={SECONDARY_BTN} disabled={busy} onClick={() => document.getElementById('shape-fill-file')?.click()}>{busy ? 'Adding…' : 'Replace'}</button>
        </div>
      )}
      {kind === 'image' && <PictureInShape shape={shape} setFill={setFill} />}
      {busy && kind !== 'image' && <p className={HINT}>Adding the picture…</p>}
      {problem && <p className={HINT} role="alert">{problem}</p>}
      {kind === 'icon' && (
        <>
          <ColorRow id="shape-icon-color" label="Icon colour" value={fill.iconColor} openField={openField} setOpenField={setOpenField} apply={(hex, o) => setFill({ iconColor: hex }, o)} />
          <div className="grid grid-cols-6 gap-1.5" role="group" aria-label="Icon" id="shape-icon-grid">
            {KEYWORD_ICON_SET.map(([name, label]) => (
              <button key={name} type="button" title={label} data-shape-icon={name} aria-pressed={fill.icon === name}
                onClick={() => setFill({ kind: 'icon', icon: name })}
                className={`h-9 rounded-[var(--radius-sm)] border grid place-items-center cursor-pointer ${fill.icon === name ? 'border-[var(--accent-color)] text-[var(--text-primary)] bg-[var(--bg-card-hover)]' : 'border-[var(--border-color)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'}`}>
                <KeywordIconGlyph name={name} />
              </button>
            ))}
          </div>
        </>
      )}
    </div>
  );
}
const Slider = (props) => <SharedSlider api={SHAPE_API} {...props} />;

/**
 * Keyframed (V2.9.0): the panel shows it as it is AT THE PLAYHEAD, and
 * follows the playhead; a change made here becomes a keyframe there.
 */
function ShapeEditorAtPlayhead({ shape }) {
  const time = usePlayheadTime(hasLayerKeyframes(shape));
  return <ShapeEditor shape={layerAtTime(shape, time)} />;
}

function ShapeEditor({ shape }) {
  const [openField, setOpenField] = useState(null);
  const id = shape.id;
  const a = shape.appearance;
  const setAppearance = (fields, opts) => shapeLayers.patchShapeLayer(id, 'appearance', fields, opts);
  const setFill = (fields, opts) => shapeLayers.patchShapeLayer(id, 'fill', fields, opts);
  const setBorder = (fields, opts) => shapeLayers.patchShapeLayer(id, 'border', fields, opts);
  const setShadow = (fields, opts) => shapeLayers.patchShapeLayer(id, 'shadow', fields, opts);

  return (
    <>
      <div className={CARD} id="shape-editor">
        <div className="flex items-center justify-between gap-2">
          <span className={SECTION_TITLE}>Shape</span>
          <select id="shape-kind" className={SELECT_INLINE} value={shape.kind} onChange={(e) => shapeLayers.updateShapeLayer(id, { kind: e.target.value })}>
            {SHAPE_KINDS.map((k) => <option key={k} value={k}>{SHAPE_LABELS[k]}</option>)}
          </select>
        </div>
        <div className="flex gap-2">
          <TimeField id="shape-start" label="Start" value={shape.start} onCommit={(v) => shapeLayers.moveShapeLayer(id, v)} />
          <TimeField id="shape-end" label="End" value={shape.end} onCommit={(v) => shapeLayers.trimShapeLayer(id, 'end', v)} />
          <TimeField id="shape-duration" label="Duration" value={shape.end - shape.start} onCommit={(v) => shapeLayers.trimShapeLayer(id, 'end', shape.start + v)} />
        </div>
        <div className="flex gap-2">
          <button type="button" id="shape-duplicate" className={`${SECONDARY_BTN} flex-1`} onClick={() => duplicateObject('shape', id)}>Duplicate</button>
          <button type="button" id="shape-delete" className={`${SECONDARY_BTN} flex-1`} onClick={() => shapeLayers.removeShapeLayer(id)}>Delete</button>
        </div>
      </div>

      <LayerOrderControls id={id} idPrefix="shape" />

      {/* The ONE Basic card every object has (V2.9.24); a shape adds its width and height. */}
      <BasicCard target={shapeBasicTarget(id, { kind: shape.kind })} idPrefix="shape"
        hint="Drag it on the video to move it; the corners resize it and the top handle rotates it." />
      {/* Its fade in and out (V2.9.27). */}
      <FadesCard target={layerFadesTarget('shape', id)} idPrefix="shape" />

      <Transform3DCard idPrefix="shape" layerId={id} api={SHAPE_API} value={normalizeTransform3d(shape.transform3d)}
        onChange={(fields, o) => shapeLayers.patchShapeLayer(id, 'transform3d', fields, o)} />

      <div className={CARD}>
        <span className={SECTION_TITLE}>Fill</span>
        <Toggle id="shape-fill" label="Fill" on={a.fill.enabled} onChange={(on) => setFill({ enabled: on })} />
        {a.fill.enabled && !isAnnotationKind(shape.kind) && <FillChoice shape={shape} openField={openField} setOpenField={setOpenField} />}
        {a.fill.enabled && isAnnotationKind(shape.kind) && (
          <ColorRow id="shape-fill-color" label="Colour" value={a.fill.color} openField={openField} setOpenField={setOpenField}
            tone={a.fill} onShade={(v, o) => setFill({ shade: v }, o)} apply={(hex, o, opacity) => setFill({ color: hex, ...(opacity != null ? { opacity } : {}) }, o)} />
        )}
      </div>

      {/* Glass (V2.9.30): the fill as frosted glass over the blurred video. */}
      {!isAnnotationKind(shape.kind) && a.fill.enabled && (
        <GlassCard idPrefix="shape" glass={shape.glass}
          hint="The fill turns to frosted glass: the video behind the shape is blurred, and the fill colour tints it. Lower the fill's opacity for clearer glass."
          onToggle={(on) => {
            const fill = shapeLayers.getShapeLayer(id)?.appearance.fill;
            // Glass on: a fully solid fill is made see-through, or the glass would not show.
            const clear = on && (fill?.opacity ?? 100) >= 100 ? { appearance: { ...shape.appearance, fill: { ...fill, opacity: 35 } } } : {};
            shapeLayers.updateShapeLayer(id, { glass: { ...(shape.glass || {}), enabled: on }, ...clear });
          }}
          onChange={(fields, o) => shapeLayers.patchShapeLayer(id, 'glass', fields, o)} />
      )}

      {isAnnotationKind(shape.kind) && (
        <div className={CARD} id="shape-drawn">
          <span className={SECTION_TITLE}>Drawn on</span>
          {/* Straight or hand-drawn (V2.6.6): a level line and a clean circle, or a marker's wobble. */}
          <div className="flex gap-1" id="shape-line-style" role="group" aria-label="Line style">
            {LINE_STYLES.map((style) => (
              <button
                type="button" key={style} id={`shape-line-style-${style}`} data-line-style={style} aria-pressed={a.lineStyle === style}
                className={`h-ctl-sm flex-1 rounded-[var(--radius-sm)] border text-[12px] font-semibold cursor-pointer ${a.lineStyle === style ? 'border-[var(--accent-color)] text-[var(--accent-color)]' : 'border-[var(--border-color)] text-[var(--text-muted)]'}`}
                onClick={() => setAppearance({ lineStyle: style })}
              >{LINE_STYLE_LABELS[style]}</button>
            ))}
          </div>
          <Slider
            id="shape-draw-seconds" layerId={id} label="Time to draw" value={a.drawSeconds}
            min={0} max={3} step={0.05} format={(v) => `${v.toFixed(2)}s`}
            onLive={(v, o) => setAppearance({ drawSeconds: v }, o)}
          />
          <div className="flex gap-1" id="shape-draw-direction">
            {DRAW_DIRECTIONS.map((d) => (
              <button
                type="button" key={d} id={`shape-draw-direction-${d}`} data-direction={d}
                className={`h-ctl-sm flex-1 rounded-[var(--radius-sm)] border text-[12px] font-semibold cursor-pointer ${a.drawDirection === d ? 'border-[var(--accent-color)] text-[var(--accent-color)]' : 'border-[var(--border-color)] text-[var(--text-muted)]'}`}
                onClick={() => setAppearance({ drawDirection: d })}
              >{DRAW_DIRECTION_LABELS[shape.kind]?.[d] || d}</button>
            ))}
          </div>
          <p className={HINT}>
            {shape.kind === 'circle-annotation'
              ? 'Which way the loop goes, and where its ends cross.'
              : 'Which end the stroke starts from.'}
          </p>
        </div>
      )}

      {ROUNDABLE_KINDS.includes(shape.kind) && (
        <div className={CARD}>
          <span className={SECTION_TITLE}>Corners</span>
          <Slider id="shape-radius" layerId={id} label="Roundness" value={a.cornerRadius} min={0} max={50} step={1} unit="%" onLive={(v, o) => setAppearance({ cornerRadius: v }, o)} />
          <p className={HINT}>0% is sharp. Every corner rounds as far as its shape allows.</p>
        </div>
      )}

      <div className={CARD}>
        <span className={SECTION_TITLE}>Border</span>
        <Toggle id="shape-border" label="Border" on={a.border.enabled} onChange={(on) => setBorder({ enabled: on })} />
        {a.border.enabled && (
          <>
            <Slider id="shape-border-width" layerId={id} label="Width" value={a.border.width} min={0} max={30} step={1} unit="px" onLive={(v, o) => setBorder({ width: v }, o)} />
            <ColorRow id="shape-border-color" label="Colour" value={a.border.color} openField={openField} setOpenField={setOpenField}
              tone={a.border} onShade={(v, o) => setBorder({ shade: v }, o)} apply={(hex, o, opacity) => setBorder({ color: hex, ...(opacity != null ? { opacity } : {}) }, o)} />
          </>
        )}
      </div>

      <div className={CARD}>
        <span className={SECTION_TITLE}>Shadow</span>
        <Toggle id="shape-shadow" label="Shadow" on={a.shadow.enabled} onChange={(on) => setShadow({ enabled: on })} />
        {a.shadow.enabled && (
          <>
            <Slider id="shape-shadow-blur" layerId={id} label="Blur" value={a.shadow.blur} min={0} max={60} step={1} unit="px" onLive={(v, o) => setShadow({ blur: v }, o)} />
            <Slider id="shape-shadow-x" layerId={id} label="Offset X" value={a.shadow.offsetX} min={-50} max={50} step={1} unit="px" onLive={(v, o) => setShadow({ offsetX: v }, o)} />
            <Slider id="shape-shadow-y" layerId={id} label="Offset Y" value={a.shadow.offsetY} min={-50} max={50} step={1} unit="px" onLive={(v, o) => setShadow({ offsetY: v }, o)} />
            <Slider id="shape-shadow-opacity" layerId={id} label="Opacity" value={a.shadow.opacity} min={0} max={100} step={1} unit="%" onLive={(v, o) => setShadow({ opacity: v }, o)} />
            <ColorRow id="shape-shadow-color" label="Colour" value={a.shadow.color} openField={openField} setOpenField={setOpenField} apply={(hex, o) => setShadow({ color: hex }, o)} />
          </>
        )}
      </div>

      {/* Motion (V2.6.3): arriving, leaving and moving while on screen, each
          card playing on this shape itself (ObjectMotionGallery.jsx). */}
      <ObjectMotionGallery object={shape} type="shape" idPrefix="shape" onSet={(motionKind, fields, opts) => shapeLayers.setShapeLayerMotion(id, motionKind, fields, opts)} onApply={(motions) => shapeLayers.updateShapeLayer(id, { motions })} Slider={Slider} />
    </>
  );
}

export function ShapeInspector() {
  const [, force] = useState(0);
  useEffect(() => subscribe('*', () => force((n) => n + 1)), []);
  const shapes = appState.shapeLayers || [];
  const selected = shapes.find((s) => s.id === appState.selectedShapeLayerId) || null;

  return (
    <div className="flex flex-col gap-4">
      <div className={CARD}>
        <div className="flex items-center justify-between">
          <span className={SECTION_TITLE}>Shapes</span>
          <span className="text-[12px] font-semibold text-[var(--accent-color)]">{shapes.length}</span>
        </div>
        <p className={HINT}>Simple shapes over the video for a stretch of the timeline — at the playhead.</p>
        <div className="grid grid-cols-3 gap-2" id="shape-add">
          {SHAPE_KINDS.map((k) => (
            <button key={k} type="button" data-add-shape={k} title={SHAPE_LABELS[k]} onClick={() => shapeLayers.addShapeLayer(k)}
              className="flex flex-col items-center justify-center gap-1 h-[58px] px-1 rounded-[var(--radius-sm)] border border-[var(--border-color)] bg-transparent text-[var(--text-secondary)] cursor-pointer hover:bg-[var(--bg-card-hover)] hover:text-[var(--text-primary)]">
              <ShapeGlyph kind={k} />
              <span className="text-[10.5px] font-semibold leading-tight text-center truncate w-full">{SHAPE_LABELS[k]}</span>
            </button>
          ))}
        </div>
        {shapes.length > 0 && (
          <div className="flex flex-col gap-1.5" id="shape-list">
            {shapes.map((s) => (
              <button key={s.id} type="button"
                className={`${ROW_BASE} ${s.id === selected?.id ? 'border-[var(--accent-color)]' : 'border-[var(--border-color)]'}`}
                onClick={() => shapeLayers.selectShapeLayer(s.id)}>
                <span className="text-[11px] font-bold text-[var(--text-muted)]">SHP</span>
                <span className="text-[12px] text-[var(--text-primary)] truncate flex-1">{SHAPE_LABELS[s.kind]}</span>
                <span className="text-[11px] text-[var(--text-muted)]">{s.start.toFixed(1)}s</span>
              </button>
            ))}
          </div>
        )}
      </div>
      {selected
        ? <ShapeEditorAtPlayhead shape={selected} />
        : shapes.length > 0 && (
          <div className={CARD}>
            <span className={SECTION_TITLE}>Nothing selected</span>
            <p className={HINT}>Pick one above, click it on the video, or click its clip on the Shapes lane.</p>
          </div>
        )}
    </div>
  );
}
