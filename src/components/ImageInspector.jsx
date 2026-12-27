/**
 * The Image panel — adding pictures and editing the selected IMAGE LAYER
 * (shared/imageLayer.js): timing, stacking, resting transform, crop, corners,
 * border, shadow and its motion (ObjectMotionGallery.jsx: entrance, exit, loop).
 *
 * Built from the same controls and classes as the Text & Cinematic panel
 * (TextInspector.jsx). Every control writes through
 * src/js/components/imageLayers.js; a slider previews live while it is
 * dragged and commits ONE undo step when it is let go.
 */
import { BasicCard } from './BasicCard.jsx';
import { AnimateThis } from './AnimateThis.jsx';
import { StickToCard } from './StickToCard.jsx';
import { PinToSurfaceCard } from './PinToSurfaceCard.jsx';
import { PictureBurstMaker, BurstCard } from './PictureBurst.jsx';
import { imageBasicTarget, imageAdjustTarget, resetImageAdjust, layerFadesTarget } from '../js/components/basicTransform.js';
import { FadesCard } from './FadesCard.jsx';
import { useEffect, useState } from 'react';
import { Icon } from './Icon.jsx';
import { appState, subscribe } from '../js/state.js';
import * as imageLayers from '../js/components/imageLayers.js';
import { cutOutLayer, originalOfLayer, putBackgroundBack } from '../js/components/pictureCutout.js';
import { duplicateObject } from '../js/components/objectClipboard.js';
import { ObjectMotionGallery } from './ObjectMotionGallery.jsx';
import { LayerOrderControls } from './LayerControls.jsx';
import { Transform3DCard } from './Transform3DCard.jsx';
import { normalizeTransform3d } from '../../shared/transform3d.js';
import { GlassCard } from './GlassCard.jsx';
import { DEFAULT_GLASS_CARD } from '../../shared/glass.js';
import { CARD, SECTION_TITLE, HINT, PRIMARY_BTN, SECONDARY_BTN, SMALL_BTN, ROW_BASE, TOGGLE_BTN_BASE, TOGGLE_BTN_ON, TOGGLE_BTN_OFF, titleCase, round, Slider as SharedSlider, Toggle, ColorRow, TimeField, GestureSlider } from './LayerInspectorControls.jsx';
import { usePlayheadTime } from '../lib/usePlayheadTime.js';
import { layerAtTime, hasLayerKeyframes } from '../../shared/layerKeyframes.js';

// One undo step per slider drag, through this panel's own object.
const IMAGE_API = { get: imageLayers.getImageLayer, update: imageLayers.updateImageLayer };
const Slider = (props) => <SharedSlider api={IMAGE_API} {...props} />;

// A moving picture's playback choices (shared/imageLayer.js's IMAGE_PLAYBACK_MODES), in order.
const PLAYBACK_CHOICES = [['loop', 'Loop'], ['once', 'Play once'], ['still', 'Still']];
const PLAYBACK_HINTS = {
  loop: 'It plays over and over while it is on screen.',
  once: 'It plays one time, then stays on its last frame.',
  still: 'It stays on its first frame and does not move.'
};

/** How a moving picture (GIF, WebP, APNG) plays — only shown for one. */
function PlaybackCard({ layer }) {
  const current = layer.playback || 'loop';
  return (
    <div className={CARD} id="img-playback">
      <div className="flex items-center justify-between gap-2">
        <span className={SECTION_TITLE}>Moving picture</span>
        <span className="text-[12px] text-[var(--text-muted)]">{layer.animation.frameCount} frames</span>
      </div>
      <div className="flex gap-2" role="radiogroup" aria-label="Playback">
        {PLAYBACK_CHOICES.map(([value, label]) => (
          <button
            key={value} type="button" role="radio" aria-checked={current === value} id={`img-playback-${value}`}
            className={`${TOGGLE_BTN_BASE} ${current === value ? TOGGLE_BTN_ON : TOGGLE_BTN_OFF}`}
            onClick={() => imageLayers.setImageLayerPlayback(layer.id, value)}
          >{label}</button>
        ))}
      </div>
      <p className={HINT}>{PLAYBACK_HINTS[current]}</p>
    </div>
  );
}

/**
 * Keyframed (V2.9.0): the panel shows it as it is AT THE PLAYHEAD, and
 * follows the playhead; a change made here becomes a keyframe there.
 */
function ImageEditorAtPlayhead({ layer }) {
  const time = usePlayheadTime(hasLayerKeyframes(layer));
  return <ImageEditor layer={layerAtTime(layer, time)} />;
}

function ImageEditor({ layer }) {
  const [openField, setOpenField] = useState(null);
  const id = layer.id;
  const { crop, appearance } = layer;
  const setCrop = (fields, opts) => imageLayers.patchImageLayer(id, 'crop', fields, opts);
  const setAppearance = (fields, opts) => imageLayers.patchImageLayer(id, 'appearance', fields, opts);
  const setBorder = (fields, opts) => imageLayers.patchImageLayer(id, 'border', fields, opts);
  const setShadow = (fields, opts) => imageLayers.patchImageLayer(id, 'shadow', fields, opts);
  const setGlass = (fields, opts) => imageLayers.patchImageLayer(id, 'glass', fields, opts);
  const original = originalOfLayer(layer);
  const glass = layer.glass ? layer.glass : null;

  return (
    <>
      <div className={CARD} id="image-editor">
        <div className="flex items-center justify-between gap-2">
          <span className={SECTION_TITLE}>Image</span>
          <span className="text-[12px] text-[var(--text-muted)] truncate max-w-[60%]" title={layer.name}>{layer.name || 'Untitled'}</span>
        </div>
        <div className="flex gap-2">
          <TimeField id="img-start" label="Start" value={layer.start} onCommit={(v) => imageLayers.moveImageLayer(id, v)} />
          <TimeField id="img-end" label="End" value={layer.end} onCommit={(v) => imageLayers.trimImageLayer(id, 'end', v)} />
          <TimeField id="img-duration" label="Duration" value={layer.end - layer.start} onCommit={(v) => imageLayers.trimImageLayer(id, 'end', layer.start + v)} />
        </div>
        <div className="flex gap-2">
          <button type="button" id="img-duplicate" className={`${SECONDARY_BTN} flex-1`} onClick={() => duplicateObject('image', id)}>Duplicate</button>
          <button type="button" id="img-delete" className={`${SECONDARY_BTN} flex-1`} onClick={() => imageLayers.removeImageLayer(id)}>Delete</button>
        </div>
        {!layer.animation && (original
          ? <button type="button" id="img-background-back" className={SECONDARY_BTN} onClick={() => putBackgroundBack(id)}>Put the background back</button>
          : <button type="button" id="img-cutout" className={`${SECONDARY_BTN} inline-flex items-center justify-center gap-2`} onClick={() => cutOutLayer(id)}><Icon name="cutout" size={15} />Cut out the background</button>)}
      </div>

      {layer.animation && <PlaybackCard layer={layer} />}

      {/* Its place in the ONE layer stack — above or below captions, text,
          other pictures and shapes alike (shared/visualLayers.js). */}
      <LayerOrderControls id={id} idPrefix="img" />
      <AnimateThis target={{ type: 'image', id }} what="this picture" />
      <StickToCard kind="image" id={id} what="this picture" />
      <PinToSurfaceCard kind="image" id={id} what="this picture" />
      {/* The ONE Basic card every object has (V2.9.24). */}
      <BasicCard target={imageBasicTarget(id)} idPrefix="img"
        hint="Drag it on the video to move it; use the corners to resize and the top handle to rotate." />
      {/* Its colour (V2.9.27) and its fade in and out. */}
      <BasicCard target={imageAdjustTarget(id)} idPrefix="img-adjust" title="Adjust"
        hint="Brightness, contrast, saturation and warmth. Keyframe the picture to change them over time.">
        <button type="button" id="img-adjust-reset" className={`${SMALL_BTN} px-3 self-start`} onClick={() => resetImageAdjust(id)}>Reset colour</button>
      </BasicCard>
      <FadesCard target={layerFadesTarget('image', id)} idPrefix="img" />

      <Transform3DCard idPrefix="img" layerId={id} api={IMAGE_API} value={normalizeTransform3d(layer.transform3d)}
        onChange={(fields, o) => imageLayers.patchImageLayer(id, 'transform3d', fields, o)} />

      <div className={CARD}>
        <span className={SECTION_TITLE}>Crop</span>
        {['left', 'top', 'right', 'bottom'].map((edge) => (
          <Slider key={edge} id={`img-crop-${edge}`} layerId={id} label={titleCase(edge)} value={round(crop[edge] * 100, 1)} min={0} max={45} step={1} unit="%"
            onLive={(v, o) => setCrop({ [edge]: v / 100 }, o)} />
        ))}
        <p className={HINT}>Cropping hides part of the picture; the file itself is never changed.</p>
      </div>

      <div className={CARD}>
        <span className={SECTION_TITLE}>Corners</span>
        <Slider id="img-radius" layerId={id} label="Roundness" value={appearance.cornerRadius} min={0} max={50} step={1} unit="%" onLive={(v, o) => setAppearance({ cornerRadius: v }, o)} />
      </div>

      {/* Glass (V2.9.30): a frosted-glass card behind the picture, over the blurred video. */}
      <GlassCard idPrefix="img" glass={glass}
        hint="A frosted-glass card behind the picture: the video behind it is blurred, and its colour tints it."
        onToggle={(on) => setGlass({ enabled: on })} onChange={setGlass}>
        {glass && (
          <>
            <GestureSlider id="img-glass-padding" label="Reach past the picture" value={glass.padding ?? DEFAULT_GLASS_CARD.padding} min={0} max={40} step={1}
              format={(v) => `${Math.round(v)} px`} write={(v, o) => setGlass({ padding: v }, o)} />
            <ColorRow id="img-glass-color" label="Card colour" value={glass.color} openField={openField} setOpenField={setOpenField}
              tone={glass} onShade={(v, o) => setGlass({ shade: v }, o)} apply={(hex, o, opacity) => setGlass({ color: hex, ...(opacity != null ? { opacity } : {}) }, o)} />
          </>
        )}
      </GlassCard>

      <div className={CARD}>
        <span className={SECTION_TITLE}>Border</span>
        <Toggle id="img-border" label="Border" on={appearance.border.enabled} onChange={(on) => setBorder({ enabled: on })} />
        {appearance.border.enabled && (
          <>
            <Slider id="img-border-width" layerId={id} label="Width" value={appearance.border.width} min={0} max={30} step={1} unit="px" onLive={(v, o) => setBorder({ width: v }, o)} />
            <ColorRow id="img-border-color" label="Colour" value={appearance.border.color} openField={openField} setOpenField={setOpenField}
              tone={appearance.border} onShade={(v, o) => setBorder({ shade: v }, o)} apply={(hex, o, opacity) => setBorder({ color: hex, ...(opacity != null ? { opacity } : {}) }, o)} />
          </>
        )}
      </div>

      <div className={CARD}>
        <span className={SECTION_TITLE}>Shadow</span>
        <Toggle id="img-shadow" label="Shadow" on={appearance.shadow.enabled} onChange={(on) => setShadow({ enabled: on })} />
        {appearance.shadow.enabled && (
          <>
            <Slider id="img-shadow-blur" layerId={id} label="Blur" value={appearance.shadow.blur} min={0} max={60} step={1} unit="px" onLive={(v, o) => setShadow({ blur: v }, o)} />
            <Slider id="img-shadow-x" layerId={id} label="Offset X" value={appearance.shadow.offsetX} min={-50} max={50} step={1} unit="px" onLive={(v, o) => setShadow({ offsetX: v }, o)} />
            <Slider id="img-shadow-y" layerId={id} label="Offset Y" value={appearance.shadow.offsetY} min={-50} max={50} step={1} unit="px" onLive={(v, o) => setShadow({ offsetY: v }, o)} />
            <Slider id="img-shadow-opacity" layerId={id} label="Opacity" value={appearance.shadow.opacity} min={0} max={100} step={1} unit="%" onLive={(v, o) => setShadow({ opacity: v }, o)} />
            <ColorRow id="img-shadow-color" label="Colour" value={appearance.shadow.color} openField={openField} setOpenField={setOpenField} apply={(hex, o) => setShadow({ color: hex }, o)} />
          </>
        )}
      </div>

      {/* Motion (V2.6.3): arriving, leaving and moving while on screen, each
          card playing on this image itself (ObjectMotionGallery.jsx). */}
      <ObjectMotionGallery object={layer} type="image" idPrefix="img" onSet={(motionKind, fields, opts) => imageLayers.setImageLayerMotion(id, motionKind, fields, opts)} onApply={(motions) => imageLayers.updateImageLayer(id, { motions })} Slider={Slider} />
    </>
  );
}

export function ImageInspector() {
  const [, force] = useState(0);
  useEffect(() => subscribe('*', () => force((n) => n + 1)), []);
  const layers = appState.imageLayers || [];
  const selected = layers.find((img) => img.id === appState.selectedImageLayerId) || null;

  return (
    <div className="flex flex-col gap-4">
      <div className={CARD}>
        <div className="flex items-center justify-between">
          <span className={SECTION_TITLE}>Images</span>
          <span className="text-[12px] font-semibold text-[var(--accent-color)]">{layers.length}</span>
        </div>
        <p className={HINT}>Pictures placed over the video for a stretch of the timeline. Any picture works, including iPhone photos, and moving GIFs play.</p>
        <button type="button" id="img-add" className={PRIMARY_BTN} onClick={() => imageLayers.promptForImageFile()}>+ Image at playhead</button>
        <PictureBurstMaker />
        {layers.length > 0 && (
          <div className="flex flex-col gap-1.5" id="img-list">
            {layers.map((img) => (
              <button
                key={img.id} type="button"
                className={`${ROW_BASE} ${img.id === selected?.id ? 'border-[var(--accent-color)]' : 'border-[var(--border-color)]'}`}
                onClick={() => imageLayers.selectImageLayer(img.id)}
              >
                <span className="text-[11px] font-bold text-[var(--text-muted)]">IMG</span>
                <span className="text-[12px] text-[var(--text-primary)] truncate flex-1">{img.name || 'Image'}</span>
                <span className="text-[11px] text-[var(--text-muted)]">{img.start.toFixed(1)}s</span>
              </button>
            ))}
          </div>
        )}
      </div>
      {selected?.burst && <BurstCard layer={selected} />}
      {selected
        ? <ImageEditorAtPlayhead layer={selected} />
        : layers.length > 0 && (
          <div className={CARD}>
            <span className={SECTION_TITLE}>Nothing selected</span>
            <p className={HINT}>Pick one above, click it on the video, or click its clip on the Images lane.</p>
          </div>
        )}
    </div>
  );
}
