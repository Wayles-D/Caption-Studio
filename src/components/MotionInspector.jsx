/**
 * MOTION (Motion Studio, V2.10) — the gallery of ready-made motion scenes and
 * the selected one's settings. Every gallery card PLAYS its scene (drawn by
 * shared/motionLayer.js's drawMotionLayer, the preview's and the export's own
 * call), so what a card shows is what picking it adds. The settings are the
 * recipe's own (its words, its colours, the shape it starts as); timing is
 * the clip's, on the timeline or typed here.
 */
import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { subscribe, appState } from '../js/state.js';
import * as motionLayers from '../js/components/motionLayers.js';
import { loadLocalFontFace } from '../js/components/preview.js';
import { MOTION_RECIPES, MOTION_RECIPE_IDS, createMotionLayer, drawMotionLayer, prepareMotionLayer } from '../../shared/motionLayer.js';
import { registerThumb, prepareThumbCanvas } from './thumbLoop.js';
import { LayerOrderControls } from './LayerControls.jsx';
import { PartsCard, PartCard, KeyframesCard } from './MotionParts.jsx';
import { ScriptCard, PartCodeCard } from './MotionCode.jsx';
import { AiCard } from './MotionAi.jsx';
import { Icon } from './Icon.jsx';
import { usePlayheadTime } from '../lib/usePlayheadTime.js';
import { CARD, SECTION_TITLE, HINT, SECONDARY_BTN, GROUP_LABEL, INPUT, ColorRow, TimeField, Choice } from './LayerInspectorControls.jsx';

const MAX_TEXT = 120;

/**
 * A stand-in for "the video" on a gallery card: a soft two-tone picture with
 * a bar sweeping across, so a card shows the video playing inside the shape.
 */
function standInVideo() {
  const canvas = document.createElement('canvas');
  canvas.width = 320; canvas.height = 180;
  const ctx = canvas.getContext('2d');
  return (time) => {
    const g = ctx.createLinearGradient(0, 0, 320, 180);
    g.addColorStop(0, '#3B82F6'); g.addColorStop(1, '#F472B6');
    ctx.fillStyle = g; ctx.fillRect(0, 0, 320, 180);
    ctx.fillStyle = 'rgba(255,255,255,0.85)';
    ctx.fillRect(((time * 120) % 360) - 40, 0, 18, 180);
    return { image: canvas, width: 320, height: 180 };
  };
}

/** A gallery card playing its recipe. */
function MotionThumb({ recipe }) {
  const ref = useRef(null);
  // A frame loop on a real canvas: a genuine mounting side effect.
  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return undefined;
    const def = MOTION_RECIPES[recipe];
    if (def.font) loadLocalFontFace(def.font, 'bold');
    const cycle = def.duration + 0.8;
    const sample = createMotionLayer({ recipe, start: 0, duration: def.duration });
    const video = standInVideo();
    prepareMotionLayer(sample, motionLayers.motionGlyphs);
    return registerThumb((time) => {
      const { ctx } = prepareThumbCanvas(canvas, 150, 84);
      const t = time % cycle;
      drawMotionLayer(ctx, sample, {
        canvasWidth: canvas.width, canvasHeight: canvas.height, time: Math.min(t, def.duration - 0.001),
        glyphs: motionLayers.motionGlyphs,
        media: (source) => (source === 'video' ? video(time) : null)
      });
    });
  }, [recipe]);
  return (
    // A neutral dark stage in every colour mode, like the video behind a motion.
    <canvas ref={ref} aria-hidden="true" data-motion-thumb={recipe} className="block w-full h-[84px] rounded-[6px] bg-[linear-gradient(135deg,#1b1d24,#3a3f4b)]" />
  );
}

function Gallery() {
  const [codeBusy, setCodeBusy] = useState(false);
  const [codeError, setCodeError] = useState(null);
  const addCode = async () => {
    if (codeBusy) return;
    setCodeBusy(true); setCodeError(null);
    const made = await motionLayers.addCodeMotion();
    setCodeBusy(false);
    if (made?.error) setCodeError(`The code could not start: ${made.error}`);
  };
  return (
    <div className={CARD} id="motion-gallery">
      <span className={SECTION_TITLE}>Add a motion</span>
      <p className={HINT}>Each one plays here as it will on your video. It goes in at the playhead.</p>
      <div className="grid grid-cols-2 gap-2">
        {MOTION_RECIPE_IDS.map((recipe) => (
          <button
            key={recipe} type="button" data-motion-recipe={recipe}
            title={MOTION_RECIPES[recipe].description}
            className="flex flex-col gap-1.5 p-1.5 rounded-[var(--radius-sm)] border border-[var(--border-color)] bg-transparent text-left cursor-pointer hover:border-[var(--accent-color)]"
            onClick={() => motionLayers.addMotionLayer(recipe)}
          >
            <MotionThumb recipe={recipe} />
            <span className="text-[12px] font-semibold text-[var(--text-primary)] px-0.5">{MOTION_RECIPES[recipe].label}</span>
          </button>
        ))}
        {/* Stage 3: an empty scene, built part by part. */}
        <button
          type="button" data-motion-recipe="blank" title="An empty motion: add shapes, text and the video, then animate them."
          className="flex flex-col gap-1.5 p-1.5 rounded-[var(--radius-sm)] border border-dashed border-[var(--border-color-hover)] bg-transparent text-left cursor-pointer hover:border-[var(--accent-color)]"
          onClick={() => motionLayers.addBlankMotion()}
        >
          <span className="flex items-center justify-center w-full h-[84px] rounded-[6px] text-[var(--text-secondary)]"><Icon name="shapes" size={28} strokeWidth={1.6} /></span>
          <span className="text-[12px] font-semibold text-[var(--text-primary)] px-0.5">Start from scratch</span>
        </button>
        {/* Stage 5: an empty motion, with the Ask AI box ready. */}
        <button
          type="button" data-motion-recipe="ai" title="Describe a motion in your own words and your own AI builds it."
          className="flex flex-col gap-1.5 p-1.5 rounded-[var(--radius-sm)] border border-dashed border-[var(--border-color-hover)] bg-transparent text-left cursor-pointer hover:border-[var(--accent-color)]"
          onClick={() => {
            motionLayers.addBlankMotion();
            requestAnimationFrame(() => requestAnimationFrame(() => {
              const box = document.getElementById('motion-ai-request');
              box?.scrollIntoView({ block: 'center' });
              box?.focus({ preventScroll: true });
            }));
          }}
        >
          <span className="flex items-center justify-center w-full h-[84px] rounded-[6px] text-[var(--text-secondary)]"><Icon name="braces" size={28} strokeWidth={1.6} /></span>
          <span className="text-[12px] font-semibold text-[var(--text-primary)] px-0.5">Describe it to AI</span>
        </button>
        {/* Stage 4: a motion built by code (the first example, ready to change). */}
        <button
          type="button" data-motion-recipe="code" title="A motion built by code: change the code and run it, or write your own."
          aria-busy={codeBusy}
          className="flex flex-col gap-1.5 p-1.5 rounded-[var(--radius-sm)] border border-dashed border-[var(--border-color-hover)] bg-transparent text-left cursor-pointer hover:border-[var(--accent-color)]"
          onClick={addCode}
        >
          <span className="flex items-center justify-center w-full h-[84px] rounded-[6px] text-[var(--text-secondary)]">
            <Icon name={codeBusy ? 'loading' : 'code'} size={28} strokeWidth={1.6} className={codeBusy ? 'animate-spin' : ''} />
          </span>
          <span className="text-[12px] font-semibold text-[var(--text-primary)] px-0.5">Write it in code</span>
        </button>
      </div>
      {codeError && <p role="alert" id="motion-code-add-error" className="text-[12px] text-[var(--error)] m-0">{codeError}</p>}
    </div>
  );
}

/** The recipe's words: written on Enter or when the field is left; never empty. */
function TextField({ id, label, value, onCommit }) {
  const [draft, setDraft] = useState(null);
  const shown = draft ?? value;
  const error = draft != null && !draft.trim() ? 'Type at least one word.'
    : draft != null && draft.length > MAX_TEXT ? `Keep it to ${MAX_TEXT} characters or fewer.` : null;
  const commit = () => {
    if (draft == null || error) return;
    if (draft !== value) onCommit(draft.trim());
    setDraft(null);
  };
  return (
    <label className="flex flex-col gap-1.5">
      <span className={GROUP_LABEL}>{label}</span>
      <input
        id={id} type="text" className={INPUT} value={shown}
        aria-invalid={error ? 'true' : 'false'} aria-describedby={error ? `${id}-error` : undefined}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); commit(); } if (e.key === 'Escape') setDraft(null); }}
      />
      {error && <span id={`${id}-error`} role="alert" className="text-[12px] text-[var(--error)]">{error}</span>}
    </label>
  );
}

function MotionEditor({ layer }) {
  const [openField, setOpenField] = useState(null);
  // The parts' values and diamonds are read at the playhead.
  const playhead = usePlayheadTime(!!layer.scene);
  const id = layer.id;
  const def = MOTION_RECIPES[layer.recipe];
  const setParams = (fields, o) => motionLayers.patchMotionLayerParams(id, fields, o);
  return (
    <>
      <div className={CARD} id="motion-editor">
        <span className={SECTION_TITLE}>{layer.name}</span>
        <div className="flex gap-2">
          <TimeField id="motion-start" label="Start" value={layer.start} onCommit={(v) => motionLayers.moveMotionLayer(id, v)} />
          <TimeField id="motion-end" label="End" value={layer.end} onCommit={(v) => motionLayers.trimMotionLayer(id, 'end', v)} />
          <TimeField id="motion-duration" label="Duration" value={layer.end - layer.start} onCommit={(v) => motionLayers.trimMotionLayer(id, 'end', layer.start + v)} />
        </div>
        <p className={HINT}>The motion keeps its own timing: making the clip shorter cuts it off, it does not speed it up.</p>
        <button type="button" id="motion-delete" className={`${SECONDARY_BTN} self-start px-3`} onClick={() => motionLayers.removeMotionLayer(id)}>Delete</button>
      </div>

      {layer.scene && <AiCard key={`ai-${id}`} layer={layer} />}
      {layer.scene && <ScriptCard key={`script-${id}`} layer={layer} />}
      {layer.scene && <PartsCard layer={layer} />}
      {layer.scene && <PartCard layer={layer} playhead={playhead} />}
      {layer.scene && <PartCodeCard key={`code-${id}-${appState.selectedMotionNodeId}`} layer={layer} playhead={playhead} />}
      {layer.scene && <KeyframesCard layer={layer} playhead={playhead} />}

      {def && (
        <div className={CARD} id="motion-settings">
          <span className={SECTION_TITLE}>Settings</span>
          {def.fields.map((field) => {
            const fieldId = `motion-${field.key}`;
            if (field.type === 'text') {
              return <TextField key={field.key} id={fieldId} label={field.label} value={layer.params[field.key]} onCommit={(v) => setParams({ [field.key]: v })} />;
            }
            if (field.type === 'choice') {
              return (
                <div key={field.key} className="flex flex-col gap-1.5">
                  <span className={GROUP_LABEL}>{field.label}</span>
                  <Choice idPrefix={fieldId} label={field.label} columns={2} value={layer.params[field.key]}
                    options={field.options.map(([value, label]) => ({ value, label }))}
                    onChoose={(v) => setParams({ [field.key]: v })} />
                </div>
              );
            }
            return (
              <ColorRow key={field.key} id={fieldId} label={field.label} value={layer.params[field.key]}
                openField={openField} setOpenField={setOpenField}
                apply={(hex, o) => setParams({ [field.key]: hex }, o)} />
            );
          })}
          <button type="button" id="motion-edit-parts" className={`${SECONDARY_BTN} inline-flex items-center justify-center gap-1.5`}
            onClick={() => motionLayers.convertMotionToParts(id)}>
            <Icon name="layers" size={14} /> Edit its parts
          </button>
          <p className={HINT}>Turns it into its parts, so you can change, move and animate each one. These quick settings go away; Undo brings them back.</p>
        </div>
      )}

      <LayerOrderControls id={id} idPrefix="motion" />
    </>
  );
}

const subscribeAll = (fn) => subscribe('*', fn);
const snapshot = () => `${appState.selectedMotionLayerId}|${appState.selectedMotionNodeId}|${JSON.stringify(appState.motionPathDrawing || null)}|${JSON.stringify((appState.motionLayers || []).find((m) => m.id === appState.selectedMotionLayerId) || null)}`;

export function MotionInspector() {
  // Re-rendered when the picked motion (or which one is picked) changes.
  useSyncExternalStore(subscribeAll, snapshot);
  const selected = motionLayers.getMotionLayer(appState.selectedMotionLayerId);
  return (
    <div className="flex flex-col gap-3" id="motion-inspector">
      {selected && <MotionEditor layer={selected} />}
      <Gallery />
    </div>
  );
}
