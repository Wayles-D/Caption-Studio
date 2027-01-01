/**
 * MOTION (Motion Studio, V2.10) — the gallery of ready-made motion scenes and
 * the selected one's settings. Every gallery card PLAYS its scene (drawn by
 * shared/motionLayer.js's drawMotionLayer, the preview's and the export's own
 * call), so what a card shows is what picking it adds. The settings are the
 * recipe's own (its words, its colours, the shape it starts as); timing is
 * the clip's, on the timeline or typed here.
 */
import { liveSolids } from '../js/components/solidSource.js';
import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { subscribe, appState } from '../js/state.js';
import * as motionLayers from '../js/components/motionLayers.js';
import { loadLocalFontFace } from '../js/components/preview.js';
import { MOTION_RECIPES, MOTION_RECIPE_IDS, createMotionLayer, drawMotionLayer, prepareMotionLayer, recipeFonts, motionPictureId, motionPictureSource } from '../../shared/motionLayer.js';
import { MotionPicturePicker, MotionPicturesPicker, SpotsField } from './motionStudio/MotionPicturePicker.jsx';
import { StopsField } from './motionStudio/MotionStops.jsx';
import { registerThumb, prepareThumbCanvas } from './thumbLoop.js';
import { LayerOrderControls } from './LayerControls.jsx';
import { openMotionStudio } from '../js/motionStudioRoute.js';
import { useMotionStudioView } from '../store/motionStudioStore.js';
import { Icon } from './Icon.jsx';
import { heardLevels } from '../../shared/motionStudio/soundMotion.js';
import { loadMotionCode } from '../../shared/motionStudio/code.js';
import { hasSpokenWords } from '../js/components/voiceFollow.js';
import { openStory, changeSceneKind, lookEverywhere } from '../js/components/story.js';
import { getMediaItems } from '../js/components/mediaLibrary.js';
import { DescribeBox } from './MotionDescribe.jsx';
import { MakeMoments } from './motionStudio/MotionMoments.jsx';
import { WAVE_STYLES } from '../../shared/motionStudio/voiceWaves.js';
import { FLIGHT_STYLES } from '../../shared/motionStudio/flightScenes.js';
import { BetaBadge } from './ui/BetaBadge.jsx';
import { CARD, SECTION_TITLE, HINT, SECONDARY_BTN, PRIMARY_BTN, GROUP_LABEL, INPUT, SELECT, SMALL_BTN, ColorRow, TimeField, Choice } from './LayerInspectorControls.jsx';

const thumbSolids = liveSolids(() => {});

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

/** One for every card (./render.js keeps its scratch canvases by it). */
const createCanvas = (w, h) => Object.assign(document.createElement('canvas'), { width: w, height: h });

/** A gallery card playing its recipe. */
function MotionThumb({ recipe, params }) {
  const ref = useRef(null);
  // A frame loop on a real canvas: a genuine mounting side effect.
  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return undefined;
    const def = MOTION_RECIPES[recipe];
    recipeFonts(def).forEach((f) => loadLocalFontFace(f.font, f.face));
    const cycle = def.duration + 0.8;
    const sample = createMotionLayer({ recipe, params, start: 0, duration: def.duration });
    // One that moves with the voice is shown with a made-up sentence.
    if (def.listens) sample.sound = heardLevels((t) => (Math.sin(t * 1.9) > -0.5 ? 0.45 + 0.55 * Math.abs(Math.sin(t * 6.3) * Math.sin(t * 2.7)) : 0), def.duration);
    if (def.usesCode) loadMotionCode();
    const video = standInVideo();
    prepareMotionLayer(sample, motionLayers.motionGlyphs);
    // Only a card that can be seen draws, and each plays its whole motion on
    // its own clock (the shared loop starts again after a couple of seconds).
    let seen = true;
    const watcher = typeof IntersectionObserver === 'function' ? new IntersectionObserver(([e]) => { seen = e.isIntersecting; }) : null;
    watcher?.observe(canvas);
    const began = performance.now();
    const stop = registerThumb(() => {
      if (!seen) return;
      const time = (performance.now() - began) / 1000;
      const { ctx } = prepareThumbCanvas(canvas, 150, 84);
      const t = time % cycle;
      drawMotionLayer(ctx, sample, {
        canvasWidth: canvas.width, canvasHeight: canvas.height, time: Math.min(t, def.duration - 0.001),
        glyphs: motionLayers.motionGlyphs, createCanvas, solid: thumbSolids,
        media: (source) => (source === 'video' ? video(time) : null)
      });
    });
    return () => { stop(); watcher?.disconnect(); };
    // `params` is one of the constant lists below, never made afresh.
  }, [recipe, params]);
  return (
    // A neutral dark stage in every colour mode, like the video behind a motion.
    <canvas ref={ref} aria-hidden="true" data-motion-thumb={recipe} className="block w-full h-[84px] rounded-[6px] bg-[linear-gradient(135deg,#1b1d24,#3a3f4b)]" />
  );
}

/** A ready-made motion in the gallery: it plays, and a click adds it. */
function RecipeCard({ recipe, params, name, label, title }) {
  return (
    <button
      type="button" data-motion-recipe={name || recipe}
      title={title || MOTION_RECIPES[recipe].description}
      className="flex flex-col gap-1.5 p-1.5 rounded-[var(--radius-sm)] border border-[var(--border-color)] bg-transparent text-left cursor-pointer hover:border-[var(--accent-color)]"
      onClick={() => {
        if (!motionLayers.addMotionLayer(recipe, { params })) return;
        // Its settings open above the gallery: from a card further down they would be out of sight.
        requestAnimationFrame(() => requestAnimationFrame(() => document.getElementById('motion-editor')?.scrollIntoView({ block: 'start' })));
      }}
    >
      <MotionThumb recipe={recipe} params={params} />
      <span className="text-[12px] font-semibold text-[var(--text-primary)] px-0.5">{label || MOTION_RECIPES[recipe].label}</span>
    </button>
  );
}

/** The voice wave in each of its styles (V2.9.132), a card each. */
const WAVES = WAVE_STYLES.map(([style, label, title]) => ({ style, label, title, params: { style } }));

/** The flying camera, a card for each way it flies, each in a look of its own. */
const FLIGHTS = FLIGHT_STYLES.map(([style, label]) => ({ style, label, params: { style, look: { past: 'plain', circle: 'card', trail: 'news', tower: 'print', gimbal: 'plain' }[style] } }));

/** A new motion that is built rather than picked opens straight on its page. */
function openStudioOn(id, tab) {
  useMotionStudioView.getState().setLeftTab(tab);
  openMotionStudio(id);
}

function Gallery() {
  const [codeBusy, setCodeBusy] = useState(false);
  const [codeError, setCodeError] = useState(null);
  const addCode = async () => {
    if (codeBusy) return;
    setCodeBusy(true); setCodeError(null);
    const made = await motionLayers.addCodeMotion();
    setCodeBusy(false);
    if (made?.error) { setCodeError(`The code could not start: ${made.error}`); return; }
    if (made?.id) openStudioOn(made.id, 'code');
  };
  return (
    <div className={CARD} id="motion-gallery">
      <span className="flex items-center gap-2"><span className={SECTION_TITLE}>Add a motion</span><BetaBadge /></span>
      <MakeMoments onMake={() => { useMotionStudioView.getState().setTab('moments'); openMotionStudio(motionLayers.addBlankMotion({ moments: true }).id); }} />
      <DescribeBox />
      <button type="button" id="motion-make-story" className={`${SECONDARY_BTN} inline-flex items-center justify-center gap-1.5`} onClick={() => openStory()}>
        <Icon name="film" size={14} /> Make a story from a script
      </button>
      <span className={`${GROUP_LABEL} mt-1`}>Flying camera</span>
      <p className={`${HINT} -mt-1`}>Your pictures and words, in your order. The camera flies from one to the next, then shows them all.</p>
      <div className="grid grid-cols-2 gap-2" id="motion-flights">
        {FLIGHTS.map((f) => <RecipeCard key={f.style} recipe="flight" params={f.params} name={f.style === 'past' ? 'flight' : `flight-${f.style}`} label={f.label} />)}
      </div>
      <span className={`${GROUP_LABEL} mt-1`}>Ideas, shown</span>
      <p className={`${HINT} -mt-1`}>For when you have words but no footage. Lists, links and points that arrive as you say them.</p>
      <div className="grid grid-cols-2 gap-2" id="motion-idea-scenes">
        {MOTION_RECIPE_IDS.filter((id) => MOTION_RECIPES[id].idea).map((recipe) => <RecipeCard key={recipe} recipe={recipe} />)}
      </div>
      <span className={`${GROUP_LABEL} mt-1`}>Explainer</span>
      <p className={`${HINT} -mt-1`}>Paper, black and white cut-outs, a highlighter, a map and a chart, moving as if laid out by hand. Keep the same three colours and they belong together.</p>
      <div className="grid grid-cols-2 gap-2" id="motion-explainer-scenes">
        {MOTION_RECIPE_IDS.filter((id) => MOTION_RECIPES[id].explainer).map((recipe) => <RecipeCard key={recipe} recipe={recipe} />)}
      </div>
      <span className={`${GROUP_LABEL} mt-1`}>Moving collage</span>
      <p className={`${HINT} -mt-1`}>Bold colour, big words and cut-out pictures. No two move the same way, and each can take over from the scene before it.</p>
      <div className="grid grid-cols-2 gap-2" id="motion-collage-scenes">
        {MOTION_RECIPE_IDS.filter((id) => MOTION_RECIPES[id].collage).map((recipe) => <RecipeCard key={recipe} recipe={recipe} />)}
      </div>
      <span className={`${GROUP_LABEL} mt-1`}>Real 3D</span>
      <p className={`${HINT} -mt-1`}>Things with thickness, light and shadow. Add one, press Edit its parts to see how it is made, then make your own.</p>
      <div className="grid grid-cols-2 gap-2" id="motion-solid-scenes">
        {MOTION_RECIPE_IDS.filter((id) => MOTION_RECIPES[id].solid).map((recipe) => <RecipeCard key={recipe} recipe={recipe} />)}
      </div>
      <span className={`${GROUP_LABEL} mt-1`}>3D scenes</span>
      <p className={`${HINT} -mt-1`}>Your pictures and words standing in a real room, with a camera moving past them. They fit the clip's length and can follow your voice.</p>
      <div className="grid grid-cols-2 gap-2" id="motion-space-scenes">
        {MOTION_RECIPE_IDS.filter((id) => MOTION_RECIPES[id].space).map((recipe) => <RecipeCard key={recipe} recipe={recipe} />)}
      </div>
      <span className={`${GROUP_LABEL} mt-1`}>Or pick one</span>
      <p className={`${HINT} -mt-1`}>Each one plays here as it will on your video. It goes in at the playhead.</p>
      <div className="grid grid-cols-2 gap-2">
        {MOTION_RECIPE_IDS.filter((id) => !MOTION_RECIPES[id].full && !MOTION_RECIPES[id].flying && !MOTION_RECIPES[id].solid && !MOTION_RECIPES[id].explainer && !MOTION_RECIPES[id].idea && !MOTION_RECIPES[id].effect && !MOTION_RECIPES[id].story && !MOTION_RECIPES[id].space && !MOTION_RECIPES[id].collage).map((recipe) => <RecipeCard key={recipe} recipe={recipe} />)}
        {/* Stage 3: an empty scene, built part by part. */}
        <button
          type="button" data-motion-recipe="blank" title="An empty motion: add shapes, text and the video, then animate them."
          className="flex flex-col gap-1.5 p-1.5 rounded-[var(--radius-sm)] border border-dashed border-[var(--border-color-hover)] bg-transparent text-left cursor-pointer hover:border-[var(--accent-color)]"
          onClick={() => openStudioOn(motionLayers.addBlankMotion().id, 'parts')}
        >
          <span className="flex items-center justify-center w-full h-[84px] rounded-[6px] text-[var(--text-secondary)]"><Icon name="shapes" size={28} strokeWidth={1.6} /></span>
          <span className="text-[12px] font-semibold text-[var(--text-primary)] px-0.5">Start from scratch</span>
        </button>
        {/* Stage 5: an empty motion, with the Ask AI box ready. */}
        <button
          type="button" data-motion-recipe="ai" title="Describe a motion and your own AI service writes its code: more freedom, with your own key."
          className="flex flex-col gap-1.5 p-1.5 rounded-[var(--radius-sm)] border border-dashed border-[var(--border-color-hover)] bg-transparent text-left cursor-pointer hover:border-[var(--accent-color)]"
          onClick={() => {
            openStudioOn(motionLayers.addBlankMotion().id, 'ai');
            requestAnimationFrame(() => requestAnimationFrame(() => document.getElementById('motion-ai-request')?.focus()));
          }}
        >
          <span className="flex items-center justify-center w-full h-[84px] rounded-[6px] text-[var(--text-secondary)]"><Icon name="braces" size={28} strokeWidth={1.6} /></span>
          <span className="text-[12px] font-semibold text-[var(--text-primary)] px-0.5">Use your own AI</span>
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
      <span className={`${GROUP_LABEL} mt-1`}>Story scenes</span>
      <p className={`${HINT} -mt-1`}>For telling a story: photos on a desk, headlines, torn paper. Add one, then put in your own words and pictures.</p>
      <div className="grid grid-cols-2 gap-2" id="motion-story-scenes">
        {MOTION_RECIPE_IDS.filter((id) => MOTION_RECIPES[id].story).map((recipe) => <RecipeCard key={recipe} recipe={recipe} />)}
      </div>
      <span className={`${GROUP_LABEL} mt-1`}>Moves with your voice</span>
      <p className={`${HINT} -mt-1`}>Each one listens to the sound on your timeline. Drag it on the video to put it where you like.</p>
      <div className="grid grid-cols-2 gap-2" id="motion-voice-waves">
        {WAVES.map((w) => <RecipeCard key={w.style} recipe="voiceWave" params={w.params} name={w.style === 'threads' ? 'voiceWave' : `voiceWave-${w.style}`} label={w.label} title={w.title} />)}
      </div>
      <span className={`${GROUP_LABEL} mt-1`}>Particles and effects</span>
      <p className={`${HINT} -mt-1`}>These go over your video: confetti, snow, words that burst apart, neon and more.</p>
      <div className="grid grid-cols-2 gap-2" id="motion-effect-scenes">
        {MOTION_RECIPE_IDS.filter((id) => MOTION_RECIPES[id].effect && !MOTION_RECIPES[id].listens).map((recipe) => <RecipeCard key={recipe} recipe={recipe} />)}
      </div>
      <span className={`${GROUP_LABEL} mt-1`}>Full scenes</span>
      <p className={`${HINT} -mt-1`}>These cover the whole screen. Add one, then change its words, colours and pictures.</p>
      <div className="grid grid-cols-2 gap-2" id="motion-full-scenes">
        {MOTION_RECIPE_IDS.filter((id) => MOTION_RECIPES[id].full).map((recipe) => <RecipeCard key={recipe} recipe={recipe} />)}
      </div>
      {codeError && <p role="alert" id="motion-code-add-error" className="text-[12px] text-[var(--error)] m-0">{codeError}</p>}
    </div>
  );
}

/**
 * The recipe's words: the video changes as they are typed (V2.9.109), all of it
 * one Undo step, and Escape puts them back; never empty unless they may be left out.
 */
function TextField({ id, label, value, onCommit, max = MAX_TEXT, optional = false, note = null, hint = null }) {
  const [draft, setDraft] = useState(null);
  const before = useRef(null); // the words before this typing, once it has changed the video
  const shown = draft ?? value;
  const errorIn = (text) => (text != null && !optional && !text.trim() ? 'Type at least one word.'
    : text != null && text.length > max ? `Keep it to ${max} characters or fewer.` : null);
  const error = errorIn(draft);
  const write = (text) => {
    if (text === value) return;
    const first = before.current == null;
    if (first) before.current = value;
    onCommit(text, { recordHistory: first });
  };
  const type = (text) => { setDraft(text); if (!errorIn(text)) write(text.trim()); };
  const done = () => { if (error) return; setDraft(null); before.current = null; };
  const putBack = () => { if (before.current != null) write(before.current); setDraft(null); before.current = null; };
  return (
    <label className="flex flex-col gap-1.5">
      <span className={GROUP_LABEL}>{label}</span>
      <input
        id={id} type="text" className={INPUT} value={shown}
        aria-invalid={error ? 'true' : 'false'} aria-describedby={error ? `${id}-error` : undefined}
        onChange={(e) => type(e.target.value)}
        onBlur={done}
        onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); done(); } if (e.key === 'Escape') putBack(); }}
      />
      {!error && note && <span id={`${id}-note`} role="status" className="text-[12px] text-[var(--warning-color)]">{note}</span>}
      {!error && !note && hint && <span className={HINT}>{hint}</span>}
      {error && <span id={`${id}-error`} role="alert" className="text-[12px] text-[var(--error)]">{error}</span>}
    </label>
  );
}

/** The motion's timing on the video, and Delete: on the page and in the sidebar. */
export function MotionTimingCard({ layer, children }) {
  const id = layer.id;
  return (
    <div className={CARD} id="motion-editor">
      <span className={SECTION_TITLE}>{layer.name}</span>
      <div className="flex gap-2">
        <TimeField id="motion-start" label="Start" value={layer.start} onCommit={(v) => motionLayers.moveMotionLayer(id, v)} />
        <TimeField id="motion-end" label="End" value={layer.end} onCommit={(v) => motionLayers.trimMotionLayer(id, 'end', v)} />
        <TimeField id="motion-duration" label="Duration" value={layer.end - layer.start} onCommit={(v) => motionLayers.trimMotionLayer(id, 'end', layer.start + v)} />
      </div>
      <p className={HINT}>{MOTION_RECIPES[layer.recipe]?.fills ? 'This scene fits itself to the clip: make it longer and it moves more slowly.' : 'The motion keeps its own timing: making the clip shorter cuts it off, it does not speed it up.'}</p>
      {!MOTION_RECIPES[layer.recipe]?.listens && (layer.follow || hasSpokenWords()) && (
        <label className="flex items-start gap-2 text-[13px] text-[var(--text-primary)] cursor-pointer min-h-8">
          <input type="checkbox" id="motion-follow" className="mt-0.5" checked={!!layer.follow} onChange={(e) => motionLayers.updateMotionLayer(id, { follow: e.target.checked })} />
          <span className="flex flex-col"><span className="font-semibold">Follow the voice</span><span className="text-[12px] text-[var(--text-secondary)]">Each word here comes in as it is said.</span></span>
        </label>
      )}
      <div className="flex flex-wrap gap-2">
        {children}
        <button type="button" id="motion-delete" className={`${SECONDARY_BTN} px-3`} onClick={() => motionLayers.removeMotionLayer(id)}>Delete</button>
      </div>
    </div>
  );
}

/** A ready-made motion's own settings (its words, colours, the shape it starts as). */
export function RecipeSettingsCard({ layer }) {
  const [openField, setOpenField] = useState(null);
  const def = MOTION_RECIPES[layer.recipe];
  if (!def || layer.scene) return null;
  const id = layer.id;
  const setParams = (fields, o) => motionLayers.patchMotionLayerParams(id, fields, o);
  return (
    <div className={CARD} id="motion-settings">
      <span className={SECTION_TITLE}>Settings</span>
      {(def.space || def.collage) && !['quietEnd', 'fullStop'].includes(layer.recipe) && (
        <label className="flex flex-col gap-1.5">
          <span className={GROUP_LABEL}>Scene</span>
          <select id="motion-scene-kind" className={SELECT} value={layer.recipe} onChange={(e) => changeSceneKind(layer, e.target.value)}>
            {MOTION_RECIPE_IDS.filter((r) => (def.collage ? MOTION_RECIPES[r].collage : MOTION_RECIPES[r].space) && !['quietEnd', 'fullStop'].includes(r)).map((r) => <option key={r} value={r}>{MOTION_RECIPES[r].label}</option>)}
          </select>
        </label>
      )}
      {def.fields.filter((field) => !field.when || field.when(layer.params)).map((field) => {
        const fieldId = `motion-${field.key}`;
        if (field.type === 'stops') return <StopsField key={field.key} id={fieldId} label={field.label} value={layer.params[field.key]} follows={!!layer.follow} canStand={layer.params.look === 'plain'} onChange={(v, o) => setParams({ [field.key]: v }, o)} />;
        if (field.type === 'text') {
          return <TextField key={field.key} id={fieldId} label={field.label} value={layer.params[field.key]} max={field.max || def.maxText || MAX_TEXT} optional={!!field.optional} note={field.check?.(layer.params[field.key])} hint={field.hint} onCommit={(v, o) => setParams({ [field.key]: v }, o)} />;
        }
        if (field.type === 'choice') {
          return (
            <div key={field.key} className="flex flex-col gap-1.5">
              <span className={GROUP_LABEL}>{field.label}</span>
              <Choice idPrefix={fieldId} label={field.label} columns={field.columns || 2} value={layer.params[field.key]}
                options={field.options.map(([value, label]) => ({ value, label }))}
                onChoose={(v) => (field.key === 'place' && layer.place
                  // "Top" means the top, wherever it had been dragged to.
                  ? motionLayers.updateMotionLayer(id, { params: { ...layer.params, place: v }, place: { ...layer.place, x: 0, y: 0 } })
                  : setParams({ [field.key]: v }))} />
            </div>
          );
        }
        if (field.type === 'spots') {
          return <SpotsField key={field.key} id={fieldId} field={field} names={String(layer.params[field.of]).split(',').map((s) => s.trim()).filter(Boolean).slice(0, field.max)}
            pictureId={motionPictureId(layer.params[field.picture])} value={layer.params[field.key] || []} onChange={(v) => setParams({ [field.key]: v })} />;
        }
        if (field.type === 'pictures') {
          return (
            <div key={field.key} className="flex flex-col gap-1.5">
              <span className={GROUP_LABEL}>{field.label}</span>
              <MotionPicturesPicker id={fieldId} max={field.max} value={(layer.params[field.key] || []).map(motionPictureId)}
                onChange={(ids) => { const first = getMediaItems().find((i) => i.assetId === ids[0]); setParams({ [field.key]: ids.map(motionPictureSource), [`${field.key}Ratio`]: first?.width > 0 && first?.height > 0 ? first.width / first.height : 0 }); }} />
              {field.hint && <p className={HINT}>{field.hint}</p>}
            </div>
          );
        }
        if (field.type === 'picture') {
          const pictureId = motionPictureId(layer.params[field.key]);
          return (
            <div key={field.key} className="flex flex-col gap-1.5">
              <span className={GROUP_LABEL}>{field.label}</span>
              <MotionPicturePicker id={fieldId} value={pictureId} whole={!!field.whole}
                onPick={(item) => setParams({ [field.key]: motionPictureSource(item.assetId), [`${field.key}Ratio`]: item.width > 0 && item.height > 0 ? item.width / item.height : 1 })} />
              {pictureId && <button type="button" id={`${fieldId}-none`} className={`${SMALL_BTN} px-3 self-start`} onClick={() => setParams({ [field.key]: '' })}>Take the picture out</button>}
              {field.hint && <p className={HINT}>{field.hint}</p>}
            </div>
          );
        }
        return (
          <ColorRow key={field.key} id={fieldId} label={field.label} value={layer.params[field.key]}
            openField={openField} setOpenField={setOpenField}
            apply={(hex, o) => setParams({ [field.key]: hex }, o)} />
        );
      })}
      {def.moves && (
        <div className="flex flex-col gap-1.5" id="motion-place">
          <p className={HINT}>Drag it on the video to move it. Pull a corner to size it, the round handle to turn it.</p>
          {layer.place && <button type="button" id="motion-place-back" className={`${SMALL_BTN} px-3 self-start`} onClick={() => motionLayers.updateMotionLayer(id, { place: null })}>Put it back where it was</button>}
        </div>
      )}
      {def.space && !def.table && <button type="button" id="motion-look-all" className={`${SECONDARY_BTN} px-3`} onClick={() => lookEverywhere(layer.params.look)}>Use this room on every 3D scene</button>}
      <button type="button" id="motion-edit-parts" className={`${SECONDARY_BTN} inline-flex items-center justify-center gap-1.5`}
        onClick={() => motionLayers.convertMotionToParts(id)}>
        <Icon name="layers" size={14} /> Edit its parts
      </button>
      <p className={HINT}>Turns it into its parts, so you can change, move and animate each one. These quick settings go away; Undo brings them back.</p>
    </div>
  );
}

/**
 * The sidebar, with a motion picked: its timing and the way into Motion
 * Studio, where it is built and animated (V2.9.33). The gallery stays below,
 * for adding another quickly.
 */
function MotionEditor({ layer }) {
  // A flight is its photos first: the order is what people come to change.
  const first = !!MOTION_RECIPES[layer.recipe]?.flying && !layer.scene;
  return (
    <>
      {first && <RecipeSettingsCard layer={layer} />}
      <MotionTimingCard layer={layer}>
        <button type="button" id="motion-open-studio" className={`${PRIMARY_BTN} px-3.5 inline-flex items-center gap-1.5`}
          onClick={() => openMotionStudio(layer.id)}>
          <Icon name="studio" size={14} /> Open in Motion Studio
        </button>
      </MotionTimingCard>
      <p className={`${HINT} -mt-1 px-1`}>Build its parts, animate them on a full timeline, write code or ask AI, all on its own page. Double-click the motion on the timeline to open it too.</p>
      {/* A ready-made motion's quick settings stay here, for a fast change without opening the Studio (which opens it as its parts). */}
      {layer.plan && <DescribeBox key={`describe-${layer.id}`} layer={layer} />}
      {!first && <RecipeSettingsCard layer={layer} />}
      <LayerOrderControls id={layer.id} idPrefix="motion" />
    </>
  );
}

const subscribeAll = (fn) => subscribe('*', fn);
const snapshot = () => `${appState.selectedMotionLayerId}|${appState.selectedMotionNodeId}|${(appState.motionPickedIds || []).join()}|${JSON.stringify(appState.motionPathDrawing || null)}|${JSON.stringify((appState.motionLayers || []).find((m) => m.id === appState.selectedMotionLayerId) || null)}`;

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
