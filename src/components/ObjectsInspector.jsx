/**
 * The OBJECTS panel (src/js/components/objectDetection.js): find the objects
 * in the video, see them on the frame, pick one as the target. While it is
 * open the preview shows the detection overlay (objectOverlay.js) — boxes
 * on the paused frame, click one to select it.
 *
 * Picking an object does nothing to the video by itself: it says WHICH
 * object you mean. What to do with it is for later features.
 */
import { useEffect, useState } from 'react';
import { appState, subscribe } from '../js/state.js';
import * as objects from '../js/components/objectDetection.js';
import * as tracking from '../js/components/objectTracking.js';
import * as effects from '../js/components/objectEffects.js';
import * as segmentation from '../js/components/objectSegmentation.js';
import { DETECTION_MODELS, DEFAULT_MODEL_ID } from '../../shared/objects/detections.js';
import { OBJECT_EFFECT_TYPES, OBJECT_EFFECT_LABELS } from '../../shared/objects/effects.js';
import { IMAGE_ACCEPT } from '../../shared/imageFormats.js';
import { BACKGROUND_MODES, BACKGROUND_MODE_LABELS, SUBJECT_LOOKS, SUBJECT_LOOK_LABELS, MAX_EXPAND, MAX_FEATHER } from '../../shared/objects/subject.js';
import { CutoutLooks } from './CutoutLooks.jsx';
import * as tamSeg from '../js/components/tamSegmentation.js';
import { useFollowStore } from '../store/followStore.js';
import { useSegmentSpanStore, resolveSegmentSpan } from '../store/segmentSpanStore.js';

/**
 * FINE EDGE (cut-out looks): follows the person again with the matting
 * engine over this effect's own time (tamSegmentation.js refineEffectEdge),
 * so hair and fingers keep their edge — what a silhouette needs. Progress and
 * problems come from the same store the layer panel's "behind a subject" uses.
 */
function FineEdgeControl({ effect }) {
  const job = useFollowStore((st) => (st.job?.layerId === effect.id ? st.job : null));
  const problem = useFollowStore((st) => (st.problem?.layerId === effect.id ? st.problem.message : null));
  const track = effects.getEffectTrack(effect);
  const record = track ? segmentation.getSegmentationFor(effect.trackKey, track) : null;
  const fine = !!record?.config?.matte;
  if (job) {
    const counts = job.total ? `${job.done} of ${job.total}` : 'starting';
    const left = job.secondsLeft != null ? ` — about ${job.secondsLeft}s left` : '';
    return (
      <div className="flex flex-col gap-1.5" id="object-fine-edge-busy">
        <p className={HINT} role="status" id="object-fine-edge-progress">Sharpening the edge… {counts}{left}</p>
        <button type="button" className={BTN} id="object-fine-edge-cancel" onClick={() => tamSeg.cancelTamSegmentation()}>Cancel</button>
      </div>
    );
  }
  return (
    <div className="flex flex-col gap-1.5" id="object-fine-edge">
      <button type="button" className={BTN} id="object-fine-edge-start" onClick={() => tamSeg.refineEffectEdge(effect.id)}>
        {fine ? 'Sharpen the edge again' : 'Sharpen the edge'}
      </button>
      <p className={HINT}>
        {fine
          ? 'This uses the fine edge: hair and fingers are kept.'
          : 'Follows you again over this effect’s time with a finer model, so hair and fingers keep their edge. Slower, and best for a silhouette.'}
      </p>
      {problem && <p className="text-[12px] text-[var(--text-primary)] m-0" role="alert">{problem}</p>}
    </div>
  );
}
import * as imageLayers from '../js/components/imageLayers.js';
import { SELECT, SELECT_INLINE, SECONDARY_BTN, SMALL_BTN, Slider as SharedSlider, Toggle, ColorRow, TimeField } from './LayerInspectorControls.jsx';
import { getSourceTime, seekSource } from '../js/timelineClock.js';
import { usePlayheadTime } from '../lib/usePlayheadTime.js';
import { effectAtTime, hasEffectKeyframes } from '../../shared/objects/effectKeyframes.js';

const EFFECT_API = { get: effects.getObjectEffect, update: effects.updateObjectEffect };
const Slider = (props) => <SharedSlider api={EFFECT_API} {...props} />;
const pct = (v) => `${Math.round(v * 100)}%`;

/**
 * SUBJECT ISOLATION (shared/objects/subject.js): what goes behind the object
 * once its own pixels are kept. It needs a SEGMENTATION of its track — the
 * mask is where the object ends and the background begins — so when there
 * isn't one it says so instead of silently drawing nothing.
 */
function BackgroundEditor({ effect, colour, openField, setOpenField }) {
  const id = effect.id;
  const a = effect.appearance;
  const look = (fields, opts) => effects.patchObjectEffectAppearance(id, fields, opts);
  const track = effects.getEffectTrack(effect);
  const record = track ? segmentation.getSegmentationFor(effect.trackKey, track) : null;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const pick = async (file) => {
    if (!file) return;
    setBusy(true);
    setError(null);
    try {
      const asset = await imageLayers.importImageAsset(file);
      look({ imageAssetId: asset.assetId, mode: 'image' });
    } catch (err) {
      setError(err?.message || String(err));
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      {!record && (
        <p className={HINT} id="object-effect-needs-mask">
          This needs the object’s exact pixels. Press “Segment object” above first — until then the video is left as it is.
        </p>
      )}
      <CutoutLooks appearance={a} onChoose={(fields) => look(fields)} />
      <div className="flex gap-1" id="object-background-modes">
        {BACKGROUND_MODES.map((m) => (
          <button
            type="button" key={m} id={`object-background-mode-${m}`} data-mode={m}
            className={`h-ctl-sm flex-1 rounded-[var(--radius-sm)] border text-[12px] font-semibold cursor-pointer ${a.mode === m ? 'border-[var(--accent-color)] text-[var(--accent-color)]' : 'border-[var(--border-color)] text-[var(--text-muted)]'}`}
            onClick={() => look({ mode: m })}
          >{BACKGROUND_MODE_LABELS[m]}</button>
        ))}
      </div>
      {a.mode === 'transparent' && <p className={HINT}>The canvas shows through where the object isn’t. A video file has no transparency, so the exported frame carries the canvas’s own background.</p>}
      {a.mode === 'color' && colour('Background')}
      {a.mode === 'wave' && (
        <>
          {colour('Background')}
          <ColorRow id="object-background-wave-color" label="Wave" value={a.waveColor} openField={openField} setOpenField={setOpenField} apply={(hex, o) => look({ waveColor: hex }, o)} />
        </>
      )}
      {a.mode === 'image' && (
        <div className="flex flex-col gap-2" id="object-background-image">
          <label className={`${BTN} flex items-center justify-center`}>
            {busy ? 'Adding…' : a.imageAssetId ? 'Change image' : 'Choose image'}
            <input type="file" accept={IMAGE_ACCEPT} className="hidden" id="object-background-file" onChange={(e) => { pick(e.target.files?.[0]); e.target.value = ''; }} />
          </label>
          {error && <span className="text-[12px] text-[var(--text-primary)]">{error}</span>}
          {!a.imageAssetId && !error && <p className={HINT}>No image yet — the video is left as it is until you choose one.</p>}
        </div>
      )}
      <div className="flex flex-col gap-1.5" id="object-subject-looks">
        <span className="text-[12px] font-medium text-[var(--text-secondary)]">Person</span>
        <div className="flex gap-1">
          {SUBJECT_LOOKS.map((m) => (
            <button
              type="button" key={m} id={`object-subject-${m}`} aria-pressed={a.subject === m}
              className={`h-ctl-sm flex-1 rounded-[var(--radius-sm)] border text-[12px] font-semibold cursor-pointer ${a.subject === m ? 'border-[var(--accent-color)] text-[var(--accent-color)]' : 'border-[var(--border-color)] text-[var(--text-muted)]'}`}
              onClick={() => look({ subject: m })}
            >{SUBJECT_LOOK_LABELS[m]}</button>
          ))}
        </div>
        {a.subject === 'silhouette' && (
          <ColorRow id="object-subject-color" label="Silhouette" value={a.subjectColor} openField={openField} setOpenField={setOpenField} apply={(hex, o) => look({ subjectColor: hex }, o)} />
        )}
      </div>
      <FineEdgeControl effect={effect} />
      <Slider id="object-effect-opacity" layerId={id} label="Opacity" value={a.opacity} min={0} max={1} step={0.01} format={pct} onLive={(v, o) => look({ opacity: v }, o)} />
      <Slider id="object-effect-expand" layerId={id} label="Grow edge" value={a.expand} min={0} max={MAX_EXPAND} step={1} unit="px" onLive={(v, o) => look({ expand: v }, o)} />
      <Slider id="object-effect-feather" layerId={id} label="Soften edge" value={a.feather} min={0} max={MAX_FEATHER} step={1} unit="px" onLive={(v, o) => look({ feather: v }, o)} />
    </>
  );
}

/**
 * THE SHAPE an effect takes: the object's own (its segmentation mask —
 * shared/objects/effectShapes.js) or its tracked box. The object's shape is
 * the default, and needs a segmentation; without one the effect falls back to
 * the box on its own and the control says so.
 */
function ShapeChoice({ effect }) {
  const track = effects.getEffectTrack(effect);
  const record = track ? segmentation.getSegmentationFor(effect.trackKey, track) : null;
  const shape = effect.appearance.shape === 'box' ? 'box' : 'object';
  return (
    <div className="flex flex-col gap-1.5" id="object-effect-shape">
      <div className="flex gap-1">
        {[['object', 'Object’s shape'], ['box', 'Box']].map(([value, label]) => (
          <button
            type="button" key={value} id={`object-effect-shape-${value}`} data-shape={value}
            className={`h-ctl-sm flex-1 rounded-[var(--radius-sm)] border text-[12px] font-semibold cursor-pointer ${shape === value ? 'border-[var(--accent-color)] text-[var(--accent-color)]' : 'border-[var(--border-color)] text-[var(--text-muted)]'}`}
            onClick={() => effects.patchObjectEffectAppearance(effect.id, { shape: value })}
          >{label}</button>
        ))}
      </div>
      {shape === 'object' && !record && (
        <p className={HINT} id="object-effect-shape-note">
          Needs the object’s exact pixels — press “Segment object” above. Until then this follows its box.
        </p>
      )}
    </div>
  );
}

/** The selected effect's settings — what each type has, and nothing it doesn't. */
/**
 * Keyframed (V2.9.1): the panel shows the effect as it is AT THE PLAYHEAD and
 * follows it; a change made here becomes a keyframe there.
 */
function EffectEditorAtPlayhead({ effect }) {
  const time = usePlayheadTime(hasEffectKeyframes(effect));
  return <EffectEditor effect={effectAtTime(effect, time)} />;
}

function EffectEditor({ effect }) {
  const [openField, setOpenField] = useState(null);
  const id = effect.id;
  const a = effect.appearance;
  const linked = effects.isEffectLinked(effect);
  const look = (fields, opts) => effects.patchObjectEffectAppearance(id, fields, opts);
  const colour = (label = 'Colour') => (
    <ColorRow id="object-effect-color" label={label} value={a.color} openField={openField} setOpenField={setOpenField} apply={(hex, o) => look({ color: hex }, o)} />
  );
  const padding = <Slider id="object-effect-padding" layerId={id} label="Padding" value={a.padding} min={0} max={0.6} step={0.01} format={pct} onLive={(v, o) => look({ padding: v }, o)} />;
  const onBox = a.shape === 'box';
  // Flicker: one more burst at the playhead — it has to be inside the effect.
  const addBurst = () => {
    if (!effects.addFlickerBurst(id)) window.dispatchEvent(new CustomEvent('bhynd:toast', { detail: 'Move the playhead inside this effect first, then add the flicker.' }));
  };
  const roundness = !onBox ? null : <Slider id="object-effect-roundness" layerId={id} label="Roundness" value={a.cornerRadius} min={0} max={0.5} step={0.01} format={pct} onLive={(v, o) => look({ cornerRadius: v }, o)} />;
  return (
    <div className="flex flex-col gap-3 border-t border-[var(--border-color)] pt-3" id="object-effect-editor" data-type={effect.type} data-linked={linked ? 'yes' : 'no'}>
      <div className="flex items-center justify-between gap-2">
        <span className="text-[12px] font-bold text-[var(--accent-color)]">{effect.label || 'Object'}</span>
        <select id="object-effect-type" className={SELECT_INLINE} value={effect.type} onChange={(e) => effects.updateObjectEffect(id, { type: e.target.value })}>
          {OBJECT_EFFECT_TYPES.map((t) => <option key={t} value={t}>{OBJECT_EFFECT_LABELS[t]}</option>)}
        </select>
      </div>
      {!linked && (
        <p className={HINT} id="object-effect-unlinked">
          Its object is no longer tracked for this video, so it isn’t drawn. Select the object and track it again to bring it back.
        </p>
      )}
      <Toggle id="object-effect-enabled" label="Show" on={effect.enabled} onChange={(on) => effects.updateObjectEffect(id, { enabled: on })} />
      {effect.type !== 'background' && <ShapeChoice effect={effect} />}
      <div className="flex gap-2">
        <TimeField id="object-effect-start" label="Start" value={effect.start} onCommit={(v) => effects.trimObjectEffect(id, 'start', v)} />
        <TimeField id="object-effect-end" label="End" value={effect.end} onCommit={(v) => effects.trimObjectEffect(id, 'end', v)} />
      </div>
      {effect.type === 'outline' && (
        <>
          {colour()}
          <Slider id="object-effect-thickness" layerId={id} label="Thickness" value={a.thickness} min={1} max={40} step={1} unit="px" onLive={(v, o) => look({ thickness: v }, o)} />
          <Slider id="object-effect-opacity" layerId={id} label="Opacity" value={a.opacity} min={0} max={1} step={0.01} format={pct} onLive={(v, o) => look({ opacity: v }, o)} />
          {padding}
          {roundness}
        </>
      )}
      {effect.type === 'glow' && (
        <>
          {colour()}
          <Slider id="object-effect-intensity" layerId={id} label="Intensity" value={a.intensity} min={0} max={1} step={0.01} format={pct} onLive={(v, o) => look({ intensity: v }, o)} />
          <Slider id="object-effect-radius" layerId={id} label="Radius" value={a.radius} min={2} max={120} step={1} unit="px" onLive={(v, o) => look({ radius: v }, o)} />
          <Slider id="object-effect-opacity" layerId={id} label="Opacity" value={a.opacity} min={0} max={1} step={0.01} format={pct} onLive={(v, o) => look({ opacity: v }, o)} />
          {padding}
        </>
      )}
      {effect.type === 'spotlight' && (
        <>
          <Slider id="object-effect-strength" layerId={id} label="Dim the rest" value={a.strength} min={0} max={1} step={0.01} format={pct} onLive={(v, o) => look({ strength: v }, o)} />
          <Slider id="object-effect-feather" layerId={id} label="Soft edge" value={a.feather} min={0} max={200} step={1} unit="px" onLive={(v, o) => look({ feather: v }, o)} />
          {colour('Tint')}
          {padding}
          {roundness}
        </>
      )}
      {effect.type === 'flicker' && (
        <>
          {colour('Flash colour')}
          <Slider id="object-effect-opacity" layerId={id} label="Opacity" value={a.opacity} min={0} max={1} step={0.01} format={pct} onLive={(v, o) => look({ opacity: v }, o)} />
          {hasEffectKeyframes(effect) ? (
            <>
              <p className={HINT} id="object-effect-flicker-keyframes">
                At 100% the {effect.label?.toLowerCase() || 'object'} turns solid {a.color.toUpperCase() === '#FFFFFF' ? 'white' : 'in the flash colour'}; at 0% it shows as filmed. Its keyframes on the timeline decide when: drag them to retime, or move the playhead and change Opacity to add one.
              </p>
              <button type="button" id="object-effect-flicker-add" className={BTN} onClick={addBurst}>Add a flicker here</button>
            </>
          ) : (
            <>
              <Slider id="object-effect-rate" layerId={id} label="Speed" value={a.rate} min={1} max={30} step={1} format={(v) => `${v}/s`} onLive={(v, o) => look({ rate: v }, o)} />
              <Slider id="object-effect-intensity" layerId={id} label="Harshness" value={a.intensity} min={0} max={1} step={0.01} format={pct} onLive={(v, o) => look({ intensity: v }, o)} />
              <p className={HINT} id="object-effect-flicker-auto">No keyframes: it flickers by itself the whole time. Add a flicker to control exactly when.</p>
              <button type="button" id="object-effect-flicker-add" className={BTN} onClick={addBurst}>Add a flicker here</button>
            </>
          )}
          {padding}
          <p className={HINT}>
            Pairs with the flicker sounds in the library — “Flicker (1)”, “Flicker (2)” or “Light Flicker”.
          </p>
        </>
      )}
      {effect.type === 'background' && <BackgroundEditor effect={effect} colour={colour} openField={openField} setOpenField={setOpenField} />}
      {effect.type === 'blur' && (
        <>
          <Slider id="object-effect-strength" layerId={id} label="Strength" value={a.strength} min={0} max={1} step={0.01} format={pct} onLive={(v, o) => look({ strength: v }, o)} />
          {padding}
          {roundness}
        </>
      )}
      <Slider id="object-effect-fade" layerId={id} label="Fade in / out" value={effect.fade} min={0} max={1} step={0.05} format={(v) => `${v.toFixed(2)}s`} onLive={(v, o) => effects.updateObjectEffect(id, { fade: v, fadeIn: v, fadeOut: v }, o)} />
      <button type="button" id="object-effect-delete" className={BTN} onClick={() => effects.removeObjectEffect(id)}>Delete effect</button>
    </div>
  );
}

/**
 * Effects that FOLLOW a tracked object (shared/objects/effects.js): add one to
 * the selected object once it is tracked; every effect, on every object, is
 * listed here and on the timeline's Effects lane.
 */
function EffectsSection() {
  const track = tracking.getSelectedTrack();
  const all = effects.getObjectEffects();
  const selected = effects.getSelectedObjectEffect();
  if (!track && !all.length) return null;
  return (
    <div className={CARD} id="objects-effects">
      <span className={SECTION_TITLE}>Effects</span>
      {track ? (
        <>
          <p className={HINT}>Follows the selected {track.label?.toLowerCase() || 'object'} wherever it goes. Starts at the playhead.</p>
          <div className="grid grid-cols-2 gap-2">
            {OBJECT_EFFECT_TYPES.map((t) => (
              <button type="button" key={t} id={`objects-effect-add-${t}`} data-add-effect={t} className={BTN} onClick={() => effects.addObjectEffect(t)}>
                + {OBJECT_EFFECT_LABELS[t]}
              </button>
            ))}
          </div>
          <p className={HINT}>Once the object is segmented, outline, glow, spotlight and blur take its exact shape. Until then they follow its box.</p>
        </>
      ) : (
        <p className={HINT}>Select a tracked object to add an effect to it.</p>
      )}
      {all.length > 0 && (
        <div className="flex flex-col gap-1.5" id="object-effects-list">
          {all.map((e) => {
            const on = selected?.id === e.id;
            const linked = effects.isEffectLinked(e);
            return (
              <button
                type="button" key={e.id} data-effect-id={e.id}
                className={`${ROW} ${on ? 'border-[var(--accent-color)] text-[var(--accent-color)]' : 'border-[var(--border-color)] text-[var(--text-primary)]'}`}
                onClick={() => effects.selectObjectEffect(on ? null : e.id)}
              >
                <span className="font-semibold">{effects.describeObjectEffect(e)}</span>
                <span className="text-[12px] text-[var(--text-muted)]">{linked ? `${e.start.toFixed(1)}–${e.end.toFixed(1)}s` : 'not tracked'}</span>
              </button>
            );
          })}
        </div>
      )}
      {selected && <EffectEditorAtPlayhead effect={selected} />}
    </div>
  );
}

const CARD = 'bg-[var(--bg-card)] border border-[var(--border-color)] rounded-[var(--radius-md)] p-4 flex flex-col gap-3';
const SECTION_TITLE = 'text-[13px] font-semibold tracking-[-0.01em] text-[var(--text-primary)]';
const HINT = 'text-[12px] text-[var(--text-muted)] m-0';
const BTN = `${SECONDARY_BTN} flex-1`;
const ROW = `w-full text-left px-3 py-2 rounded-[var(--radius-sm)] border cursor-pointer transition-colors duration-150
  bg-[var(--bg-input)] flex items-center justify-between gap-2 text-[12px]`;

/** Tracking the selected object: start it, watch it, read what it found. */
function TrackSection() {
  const status = appState.trackingStatus || {};
  const running = tracking.isTracking();
  const track = tracking.getSelectedTrack();
  const info = tracking.describeTrack(track);
  const failed = !running && status.state === 'failed' && status.key === tracking.getSelectedTrackKey();
  return (
    <div className="flex flex-col gap-2" id="objects-track" data-state={running ? 'tracking' : track ? track.status : failed ? 'failed' : 'none'}>
      {running && (
        <div className="flex items-center justify-between gap-2">
          <span className="text-[12px] font-semibold text-[var(--text-primary)]" id="objects-track-status">
            Tracking…{status.total ? ` ${status.done} of about ${status.total} frames` : ''}
          </span>
          <button type="button" id="objects-track-stop" className={`${SMALL_BTN} px-3`} onClick={() => tracking.cancelTracking()}>Stop</button>
        </div>
      )}
      {!running && info && (
        <div className="flex flex-col gap-1" id="objects-track-status">
          <span className="text-[12px] font-semibold text-[var(--text-primary)]">{info.title} · {Math.round(info.confidence * 100)}%</span>
          <span className={HINT}>{info.detail}</span>
          {info.note && <span className={HINT}>{info.note}</span>}
        </div>
      )}
      {!running && failed && (
        <span className="text-[12px] text-[var(--text-primary)]" id="objects-track-status">Tracking failed — {status.message}. Editing works as normal.</span>
      )}
      {!running && !track && !failed && <p className={HINT}>Not tracked yet — follow it through the video to see where it goes.</p>}
      {!running && (
        <button type="button" id="objects-track-start" className={BTN} onClick={() => tracking.trackSelectedObject({ force: !!track })}>
          {track ? 'Re-track' : 'Track object'}
        </button>
      )}
    </div>
  );
}

const duration = (sec) => (sec >= 90 ? `${Math.round(sec / 60)} min` : `${Math.max(1, Math.round(sec))}s`);

const MASK_VIEWS = [['overlay', 'Mask'], ['silhouette', 'Silhouette'], ['boundary', 'Outline'], ['off', 'Off']];

const CHIP = 'h-ctl-sm flex-1 rounded-[var(--radius-sm)] border text-[12px] font-semibold cursor-pointer';
const chipClass = (on) => `${CHIP} ${on ? 'border-[var(--accent-color)] text-[var(--accent-color)]' : 'border-[var(--border-color)] text-[var(--text-muted)]'}`;

/**
 * HOW MUCH TO SEGMENT (V2.9.37): this part — From and To, each set from the
 * playhead — or the whole track. A talking head needs a few seconds for a
 * flash or text behind it, not every frame of the video.
 */
function SegmentSpanControl({ trackKey, track, span }) {
  const patch = useSegmentSpanStore((s) => s.patch);
  const set = (fields) => patch(trackKey, fields);
  const end = (id, label, value, key) => (
    <div className="flex items-end gap-2">
      <TimeField id={`objects-segment-${id}`} label={`${label} (seconds)`} value={value} onCommit={(v) => set({ [key]: v })} />
      <button type="button" id={`objects-segment-${id}-here`} className={`${SECONDARY_BTN} px-3`} onClick={() => set({ [key]: getSourceTime() })}>Use playhead</button>
    </div>
  );
  return (
    <div className="flex flex-col gap-2" id="objects-segment-span" role="group" aria-label="How much to segment">
      <div className="flex gap-1">
        <button type="button" id="objects-segment-part" aria-pressed={!span.whole} className={chipClass(!span.whole)} onClick={() => set({ whole: false })}>This part</button>
        <button type="button" id="objects-segment-whole" aria-pressed={span.whole} className={chipClass(span.whole)} onClick={() => set({ whole: true })}>Whole track</button>
      </div>
      {!span.whole && (
        <>
          {end('from', 'From', span.start, 'start')}
          {end('to', 'To', span.end, 'end')}
          {span.error
            ? <p className="text-[12px] text-[var(--error)] m-0" id="objects-segment-span-error" role="alert">{span.error}</p>
            : <p className={HINT} id="objects-segment-span-hint">Only this part gets exact pixels; elsewhere, effects follow the object’s box. It is tracked from {track.startTime.toFixed(1)}s to {track.endTime.toFixed(1)}s.</p>}
        </>
      )}
    </div>
  );
}

/**
 * Segmenting the tracked object (objectSegmentation.js): which PIXELS are it,
 * over time. Shown once the object is tracked; the mask shows on the frame
 * while this panel is open, in the chosen view — an editing aid, never exported.
 */
function SegmentSection() {
  const track = tracking.getSelectedTrack();
  if (!track) return null;
  const status = appState.segmentationStatus || {};
  const running = segmentation.isSegmenting();
  const record = segmentation.getSelectedSegmentation();
  const info = segmentation.describeSegmentation(record);
  const failed = !running && status.state === 'failed' && !record;
  const view = appState.maskView || 'overlay';
  const trackKey = tracking.getSelectedTrackKey();
  const choice = useSegmentSpanStore((s) => s.byTrack[trackKey]);
  const span = resolveSegmentSpan(choice, track, getSourceTime());
  const part = span.whole ? null : { start: span.start, end: span.end };
  const estimate = !running && !record ? segmentation.estimateSegmentation(part) : null;
  return (
    <div className="flex flex-col gap-2 border-t border-[var(--border-color)] pt-3" id="objects-segment" data-state={running ? 'segmenting' : record ? record.status : failed ? 'failed' : 'none'}>
      {running && (
        <div className="flex items-center justify-between gap-2">
          <span className="text-[12px] font-semibold text-[var(--text-primary)]" id="objects-segment-status">
            Segmenting…{status.total ? ` ${status.done} of about ${status.total} keyframes` : ''}{status.backend ? ` · ${status.backend === 'gpu' ? 'GPU' : 'CPU (slow)'}` : ''}{status.secondsLeft > 0 ? ` · about ${duration(status.secondsLeft)} left` : ''}
          </span>
          <button type="button" id="objects-segment-stop" className={`${SMALL_BTN} px-3`} onClick={() => segmentation.cancelSegmentation()}>Stop</button>
        </div>
      )}
      {!running && info && (
        <div className="flex flex-col gap-1" id="objects-segment-status">
          <span className="text-[12px] font-semibold text-[var(--text-primary)]">{info.title} · {Math.round(info.confidence * 100)}%</span>
          <span className={HINT}>{info.detail}</span>
          {info.note && <span className={HINT}>{info.note}</span>}
        </div>
      )}
      {!running && failed && (
        <span className="text-[12px] text-[var(--text-primary)]" id="objects-segment-status">Segmentation failed — {status.message}. Editing works as normal.</span>
      )}
      {!running && !record && !failed && (
        <p className={HINT} id="objects-segment-estimate">
          Find exactly which pixels are the {track.label?.toLowerCase() || 'object'}, frame by frame.{estimate ? ` About ${estimate.keyframes} keyframes — roughly ${duration(estimate.seconds)} on this device.` : ''} Masks appear as each is done; keep editing meanwhile.
        </p>
      )}
      {!running && <SegmentSpanControl trackKey={trackKey} track={track} span={span} />}
      {!running && (
        <button
          type="button" id="objects-segment-start" className={BTN} disabled={!!span.error} aria-describedby={span.error ? 'objects-segment-span-error' : undefined}
          onClick={() => { if (!span.error) segmentation.segmentSelectedObject({ force: !!record, span: part }); }}
        >
          {record ? 'Re-segment' : 'Segment object'}
        </button>
      )}
      {record && (
        <div className="flex gap-1" id="objects-mask-views">
          {MASK_VIEWS.map(([v, label]) => (
            <button
              type="button" key={v} id={`objects-mask-view-${v}`} data-mask-view={v}
              className={`h-ctl-sm flex-1 rounded-[var(--radius-sm)] border text-[12px] font-semibold cursor-pointer ${view === v ? 'border-[var(--accent-color)] text-[var(--accent-color)]' : 'border-[var(--border-color)] text-[var(--text-muted)]'}`}
              onClick={() => segmentation.setMaskView(v)}
            >{label}</button>
          ))}
        </div>
      )}
    </div>
  );
}

export function ObjectsInspector() {
  const [, force] = useState(0);
  useEffect(() => subscribe('*', () => force((n) => n + 1)), []);
  // The playhead moves without a state change — follow it while the panel is open.
  useEffect(() => {
    const v = document.getElementById('preview-video');
    const tick = () => force((n) => n + 1);
    v?.addEventListener('seeked', tick);
    v?.addEventListener('pause', tick);
    return () => { v?.removeEventListener('seeked', tick); v?.removeEventListener('pause', tick); };
  }, []);
  // The overlay is up exactly while this panel is.
  useEffect(() => {
    objects.setObjectsMode(true);
    return () => objects.setObjectsMode(false);
  }, []);

  const status = appState.objectStatus || {};
  const set = objects.getDetectionSet();
  const source = objects.getDetectionSource();
  // Detections belong to frames of the original (source time).
  const t = getSourceTime();
  const here = objects.getDetectionsAt(t);
  const names = here ? objects.displayNames(here.detections) : new Map();
  const selected = objects.getSelectedObject();
  const detecting = status.state === 'detecting';
  const total = set?.frames.reduce((n, f) => n + f.detections.filter((d) => d.confidence >= appState.objectMinConfidence).length, 0) ?? 0;
  const model = DETECTION_MODELS[DEFAULT_MODEL_ID];

  const jumpTo = (time) => {
    const v = document.getElementById('preview-video');
    if (!v) return;
    v.pause();
    seekSource(time);
  };

  return (
    <div className="flex flex-col gap-4" id="objects-editor">
      <div className={CARD}>
        <span className={SECTION_TITLE}>Objects</span>
        <p className={HINT}>Find the people and things in your video, then pick the one you mean. Boxes show on the paused frame. Something not found? Drag a box round it on the frame.</p>
        <div id="objects-status" data-state={status.state || 'idle'} className="flex flex-col gap-1">
          {!source && <span className="text-[12px] text-[var(--text-secondary)]">Add a video first.</span>}
          {source && detecting && (
            <span className="text-[12px] font-semibold text-[var(--text-primary)]">
              Detecting objects…{status.total > 1 ? ` ${status.done} of ${status.total} frames` : ''}
            </span>
          )}
          {source && !detecting && status.state === 'failed' && (
            <span className="text-[12px] text-[var(--text-primary)]">Couldn’t detect objects — {status.message}. Editing works as normal.</span>
          )}
          {source && !detecting && status.state !== 'failed' && set && (
            <span className="text-[12px] font-semibold text-[var(--text-primary)]">
              {total ? `Objects detected · ${total} in ${set.frames.length} frame${set.frames.length === 1 ? '' : 's'}` : `No objects found in ${set.frames.length} frame${set.frames.length === 1 ? '' : 's'}`}
            </span>
          )}
        </div>
        <div className="flex gap-2">
          <button type="button" id="objects-scan" className={BTN} disabled={!source || detecting} onClick={() => objects.scanVideo()}>Scan video</button>
          <button type="button" id="objects-detect-frame" className={BTN} disabled={!source || detecting} onClick={() => objects.detectCurrentFrame()}>Detect this frame</button>
        </div>
      </div>

      <div className={CARD}>
        <span className={SECTION_TITLE}>In this frame</span>
        {!here && <p className={HINT}>{set?.frames.length ? 'This frame hasn’t been analysed — pause on it, or jump to an analysed frame below.' : 'Nothing analysed yet.'}</p>}
        {here && !here.detections.length && <p className={HINT}>No objects here.</p>}
        {here && here.detections.length > 0 && (
          <div className="flex flex-col gap-1.5" id="objects-list">
            {here.detections.map((d) => {
              const on = selected?.detectionId === d.id;
              return (
                <button
                  type="button" key={d.id} data-detection-id={d.id}
                  className={`${ROW} ${on ? 'border-[var(--accent-color)] text-[var(--accent-color)]' : 'border-[var(--border-color)] text-[var(--text-primary)]'}`}
                  onClick={() => (on ? objects.clearSelectedObject() : objects.selectObject(d))}
                >
                  <span className="font-semibold">{names.get(d.id)}</span>
                  <span className="text-[12px] text-[var(--text-muted)]">{Math.round(d.confidence * 100)}%</span>
                </button>
              );
            })}
          </div>
        )}
        {set?.frames.length > 1 && (
          <div className="flex flex-wrap gap-1" id="objects-frames">
            {set.frames.map((f) => (
              <button
                type="button" key={f.time} data-frame-time={f.time}
                className={`h-ctl-sm px-2.5 rounded-[var(--radius-sm)] border text-[12px] cursor-pointer ${here?.time === f.time ? 'border-[var(--accent-color)] text-[var(--accent-color)]' : 'border-[var(--border-color)] text-[var(--text-muted)]'}`}
                title={`${f.detections.filter((d) => d.confidence >= appState.objectMinConfidence).length} objects`}
                onClick={() => jumpTo(f.time)}
              >
                {f.time.toFixed(1)}s
              </button>
            ))}
          </div>
        )}
      </div>

      <div className={CARD} id="objects-selected">
        <span className={SECTION_TITLE}>Selected object</span>
        {selected ? (
          <>
            <div className="flex items-center justify-between">
              <span className="text-[13px] font-bold text-[var(--accent-color)]" id="objects-selected-label">{selected.label}</span>
              <span className="text-[12px] text-[var(--text-muted)]" id="objects-selected-meta">{selected.manual ? 'Drawn' : `${Math.round(selected.confidence * 100)}%`} · at {selected.timestamp.toFixed(2)}s</span>
            </div>
            <TrackSection />
            <SegmentSection />
            <div className="flex gap-2">
              <button type="button" className={BTN} onClick={() => jumpTo(selected.timestamp)}>Show</button>
              <button type="button" id="objects-deselect" className={BTN} onClick={() => objects.clearSelectedObject()}>Deselect</button>
            </div>
          </>
        ) : (
          <p className={HINT}>None — click a box on the video or an object above, or drag a box round anything on the frame.</p>
        )}
      </div>

      <EffectsSection />

      <p className={HINT}>Detector: YOLOX-Tiny ({model.license}), runs on this device. Nothing is uploaded.</p>
    </div>
  );
}
