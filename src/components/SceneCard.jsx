/**
 * SCENES (V2.9.20) — a cinematic card's Background and Transition cards in
 * the Text panel (shared/scene.js has the rules and the drawing).
 *
 * Background: a colour (White and Black one press away), a two-colour
 * gradient, or a picture that slowly pushes in, pulls out or pans, darkened
 * so the words on it read.
 *
 * Transition: how the scene comes in over the talking head and how it
 * leaves — every choice a card PLAYING it on this scene's own background,
 * drawn by the same paintScene the preview and the export use.
 */
import { useEffect, useRef, useState } from 'react';
import * as textElements from '../js/components/textElements.js';
import { importImageAsset, getImagePicture } from '../js/components/imageLayers.js';
import { importClipAsset } from '../js/components/sceneClips.js';
import { IMAGE_ACCEPT } from '../../shared/imageFormats.js';
import {
  SCENE_BACKGROUND_TYPES, SCENE_PICTURE_MOVES, SCENE_TRANSITIONS, TRANSITION_DURATION,
  normalizeSceneBackground, normalizeSceneTransition, paintScene, isLightSceneBackground, scenePushOffsetAt
} from '../../shared/scene.js';
import { ColorPickerField } from './ColorPickerField.jsx';
import { registerThumb, prepareThumbCanvas, makeOffscreenCanvas, SAMPLE_SPAN, drawStandInVideo } from './thumbLoop.js';
import {
  CARD, SECTION_TITLE, HINT, GROUP_LABEL, SECONDARY_BTN,
  TOGGLE_BTN_BASE, TOGGLE_BTN_ON, TOGGLE_BTN_OFF, GestureSlider, Choice
} from './LayerInspectorControls.jsx';

// Quick picks — the two cinematic classics. Anything else goes through the
// same colour picker every other colour uses.
const BACKGROUND_SWATCHES = [
  { value: '#FFFFFF', label: 'White' },
  { value: '#000000', label: 'Black' }
];
const GRADIENT_DIRECTIONS = [
  { value: 180, label: 'Down' },
  { value: 90, label: 'Across' },
  { value: 135, label: 'Corner' }
];

/** The shared colour picker, committing on close — see TextInspector's TextElementColorField for why a close must commit. */
function SceneColorPicker({ triggerId, label, color, set }) {
  const [open, setOpen] = useState(false);
  const pickedRef = useRef(null);
  return (
    <ColorPickerField
      triggerId={triggerId}
      label={label}
      value={color}
      opacity={null}
      open={open}
      onOpenChange={(isOpen) => {
        if (isOpen) pickedRef.current = null;
        else if (pickedRef.current) {
          const picked = pickedRef.current;
          setTimeout(() => set(picked), 0);
        }
        setOpen(isOpen);
      }}
      onChange={(hex6) => {
        pickedRef.current = hex6;
        set(hex6, { recordHistory: false });
      }}
    />
  );
}

/**
 * The full-frame background — what replaces the picture.
 */
export function SceneBackground({ element, hint = 'Fills the whole frame for this span. The video keeps playing — and you keep hearing it — underneath.' }) {
  const bg = normalizeSceneBackground(element.background);
  const [problem, setProblem] = useState(null);
  // What is being added: null, 'picture' or 'clip'.
  const [busy, setBusy] = useState(null);
  const set = (patch, opts) => textElements.updateInterludeBackground(element.id, patch, opts);
  // Each type keeps what it needs; switching type brings its own defaults.
  const choose = (type) => {
    if (type === bg.type) return;
    if (type === 'color') set({ type: 'color', color: bg.type === 'picture' || bg.type === 'clip' ? bg.color : '#FFFFFF' });
    if (type === 'gradient') set({ type: 'gradient' });
    if (type === 'picture') document.getElementById('scene-bg-file')?.click();
    if (type === 'clip') document.getElementById('scene-bg-clip-file')?.click();
    if (type === 'speaker') set({ type: 'speaker' });
  };
  const choosePicture = async (file) => {
    if (!file) return;
    setBusy('picture'); setProblem(null);
    try {
      const { assetId } = await importImageAsset(file);
      set({ type: 'picture', assetId });
    } catch (err) {
      // The reason comes back in plain words (see importImageAsset).
      setProblem(err?.message || 'That picture could not be added. Try another picture.');
    }
    setBusy(null);
  };
  const chooseClip = async (file) => {
    if (!file) return;
    setBusy('clip'); setProblem(null);
    try {
      const { assetId, duration, trimmed } = await importClipAsset(file);
      set({ type: 'clip', assetId, duration });
      if (trimmed) setProblem('Only the first minute of the clip is used.');
    } catch (err) {
      // The reason comes back in plain words (see importClipAsset).
      setProblem(err?.message || 'That clip could not be added. Try another clip.');
    }
    setBusy(null);
  };
  return (
    <div className={CARD} id="scene-background-card">
      <span className={SECTION_TITLE}>Background</span>
      <p className={HINT}>{hint}</p>
      <Choice idPrefix="scene-bg-type" label="Background" value={bg.type} columns={3}
        options={SCENE_BACKGROUND_TYPES.map((t) => ({ value: t.id, label: t.label }))} onChoose={choose} />
      <input id="scene-bg-file" type="file" accept={IMAGE_ACCEPT} className="hidden"
        onChange={(e) => { choosePicture(e.target.files?.[0]); e.target.value = ''; }} />
      <input id="scene-bg-clip-file" type="file" accept="video/*" className="hidden"
        onChange={(e) => { chooseClip(e.target.files?.[0]); e.target.value = ''; }} />

      {bg.type === 'color' && (
        <>
          <div className="flex items-center gap-2">
            {BACKGROUND_SWATCHES.map((s) => (
              <button
                key={s.value} type="button" id={'interlude-bg-' + s.label.toLowerCase()}
                className={TOGGLE_BTN_BASE + ' ' + (bg.color === s.value ? TOGGLE_BTN_ON : TOGGLE_BTN_OFF) + ' flex items-center justify-center gap-2'}
                onClick={() => set({ type: 'color', color: s.value })}
              >
                <span className="w-3 h-3 rounded-[2px] border border-[var(--border-color)]" style={{ background: s.value }} />
                {s.label}
              </button>
            ))}
          </div>
          <div className="flex items-center justify-between gap-3">
            <span className="text-[12px] text-[var(--text-primary)]">Custom</span>
            <SceneColorPicker triggerId="interlude-bg-custom" label="Background" color={bg.color} set={(hex, o) => set({ type: 'color', color: hex }, o)} />
          </div>
        </>
      )}

      {bg.type === 'gradient' && (
        <>
          {[['Top colour', 0], ['Bottom colour', 1]].map(([label, i]) => (
            <div key={i} className="flex items-center justify-between gap-3">
              <span className="text-[12px] text-[var(--text-primary)]">{label}</span>
              <SceneColorPicker
                triggerId={`scene-gradient-${i}`} label={label} color={bg.colors[i]}
                set={(hex, o) => set({ type: 'gradient', colors: i === 0 ? [hex, bg.colors[1]] : [bg.colors[0], hex] }, o)}
              />
            </div>
          ))}
          <div className="flex flex-col gap-1.5">
            <span className={GROUP_LABEL}>Direction</span>
            <Choice idPrefix="scene-gradient-dir" label="Direction" value={bg.angle} options={GRADIENT_DIRECTIONS}
              onChoose={(angle) => set({ type: 'gradient', angle })} />
          </div>
        </>
      )}

      {bg.type === 'picture' && (
        <>
          <div className="flex items-center justify-between gap-2">
            <span className={HINT}>The picture fills the frame.</span>
            <button type="button" id="scene-bg-replace" className={SECONDARY_BTN} disabled={!!busy}
              onClick={() => document.getElementById('scene-bg-file')?.click()}>{busy === 'picture' ? 'Adding…' : 'Replace'}</button>
          </div>
          <div className="flex flex-col gap-1.5">
            <span className={GROUP_LABEL}>Movement</span>
            <Choice idPrefix="scene-bg-move" label="Movement" value={bg.move}
              options={SCENE_PICTURE_MOVES.map((m) => ({ value: m.id, label: m.label }))}
              onChoose={(move) => set({ move })} />
          </div>
          <GestureSlider
            id="scene-bg-dim" label="Darken" value={bg.dim} min={0} max={80} step={1}
            format={(v) => `${v}%`} write={(dim, o) => set({ dim }, o)}
          />
        </>
      )}
      {bg.type === 'clip' && (
        <>
          <div className="flex items-center justify-between gap-2">
            <span className={HINT}>The clip fills the frame and plays on a loop, without its sound.</span>
            <button type="button" id="scene-bg-clip-replace" className={SECONDARY_BTN} disabled={!!busy}
              onClick={() => document.getElementById('scene-bg-clip-file')?.click()}>{busy === 'clip' ? 'Adding…' : 'Replace'}</button>
          </div>
          <GestureSlider
            id="scene-bg-dim" label="Darken" value={bg.dim} min={0} max={80} step={1}
            format={(v) => `${v}%`} write={(dim, o) => set({ dim }, o)}
          />
        </>
      )}

      {bg.type === 'speaker' && (
        <>
          <p className={HINT}>Your own video, softened behind the words.</p>
          <GestureSlider
            id="scene-bg-blur" label="Blur" value={bg.blur} min={0} max={100} step={1}
            format={(v) => `${v}%`} write={(blur, o) => set({ blur }, o)}
          />
          <GestureSlider
            id="scene-bg-dim" label="Darken" value={bg.dim} min={0} max={80} step={1}
            format={(v) => `${v}%`} write={(dim, o) => set({ dim }, o)}
          />
        </>
      )}
      {busy === 'picture' && bg.type !== 'picture' && <p className={HINT}>Adding the picture…</p>}
      {busy === 'clip' && <p className={HINT}>Adding the clip. A long clip can take a little while.</p>}
      {problem && <p className={HINT} role="alert">{problem}</p>}
    </div>
  );
}

/**
 * One transition, PLAYING: this scene's own background with a sample word
 * coming in and going out over a stand-in video, in a loop.
 */
function TransitionThumb({ element, side, type }) {
  const ref = useRef(null);
  const background = JSON.stringify(element.background || null);
  // Animation needs the real canvas element and a frame loop — a genuine
  // side effect of mounting, so this is one of the few places for an effect.
  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return undefined;
    const sample = {
      kind: 'interlude', start: SAMPLE_SPAN.start, end: SAMPLE_SPAN.end,
      background: JSON.parse(background),
      // Both ways for the side being chosen, so the card shows it whichever side it is.
      transition: { in: { type, duration: 0.5 }, out: { type: side === 'out' ? type : 'cut', duration: 0.5 }, color: element.transition?.color }
    };
    // Dark words on a light card, white on a dark one.
    const ink = isLightSceneBackground(sample.background) ? '#111111' : '#FFFFFF';
    return registerThumb((t) => {
      const { ctx } = prepareThumbCanvas(canvas);
      const w = canvas.width;
      const h = canvas.height;
      // The stand-in video, pushed away by a push like the real one.
      const push = scenePushOffsetAt([sample], t);
      drawStandInVideo(ctx, w, h, (push.xPct / 100) * w, (push.yPct / 100) * h);
      if (t < sample.start || t > sample.end) return;
      paintScene(ctx, sample, t, { canvasWidth: w, canvasHeight: h, getPicture: getImagePicture, createOffscreenCanvas: makeOffscreenCanvas }, (c) => {
        c.save();
        c.fillStyle = ink;
        c.font = `800 ${Math.round(h * 0.2)}px Montserrat, sans-serif`;
        c.textAlign = 'center';
        c.textBaseline = 'middle';
        c.fillText('SCENE', w / 2, h / 2);
        c.restore();
      });
    });
  }, [background, side, type, element.transition?.color]);
  return (
    // A dark "video" behind the scene in every colour mode — it stands in
    // for the talking head the scene covers, so its backdrop is fixed on purpose.
    <canvas
      ref={ref} aria-hidden="true" data-scene-thumb={`${side}:${type}`}
      className="block w-full h-20 rounded-[6px] bg-[linear-gradient(135deg,#1b1d24,#3a3f4b)]"
    />
  );
}

/** In or Out: a card per transition, then how long it takes. */
function TransitionSide({ element, side, transition }) {
  const chosen = transition[side];
  const write = (fields, opts) => textElements.updateInterludeTransition(element.id, { side, fields }, opts);
  return (
    <div className="flex flex-col gap-2">
      <span className={GROUP_LABEL}>{side === 'in' ? 'Coming in' : 'Going out'}</span>
      <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label={side === 'in' ? 'Coming in' : 'Going out'}>
        {SCENE_TRANSITIONS.map((tr) => {
          const on = chosen.type === tr.id;
          return (
            <label
              key={tr.id} data-scene-transition={`${side}:${tr.id}`}
              className={`flex flex-col gap-1 p-2.5 rounded-[var(--radius-sm)] border cursor-pointer transition-colors duration-150
                bg-[var(--bg-input)] focus-within:outline-2 focus-within:outline-[var(--accent-color)]
                ${on ? 'border-[var(--accent-color)]' : 'border-[var(--border-color)] hover:border-[var(--border-color-hover)]'}`}
            >
              <input type="radio" name={`scene-transition-${side}`} value={tr.id} className="sr-only" checked={on} onChange={() => write({ type: tr.id })} />
              <TransitionThumb element={element} side={side} type={tr.id} />
              <span className={`text-[13px] font-semibold ${on ? 'text-[var(--accent-color)]' : 'text-[var(--text-primary)]'}`}>{tr.label}</span>
              <span className="text-[11px] leading-snug text-[var(--text-muted)]">{tr.description}</span>
            </label>
          );
        })}
      </div>
      {chosen.type !== 'cut' && (
        <GestureSlider
          id={`scene-${side}-duration`} label="Length" value={chosen.duration}
          min={TRANSITION_DURATION.min} max={TRANSITION_DURATION.max} step={0.05}
          format={(v) => `${v.toFixed(2)}s`} write={(duration, o) => write({ duration }, o)}
        />
      )}
    </div>
  );
}

/** How the scene comes in over the video and leaves it. */
export function SceneTransition({ element }) {
  const transition = normalizeSceneTransition(element.transition);
  const wipe = transition.in.type === 'wipe' || transition.out.type === 'wipe';
  return (
    <div className={CARD} id="scene-transition-card">
      <span className={SECTION_TITLE}>Transition</span>
      <p className={HINT}>How this scene comes in over your video and how it leaves. The voice carries on underneath.</p>
      <TransitionSide element={element} side="in" transition={transition} />
      <TransitionSide element={element} side="out" transition={transition} />
      {wipe && (
        <div className="flex items-center justify-between gap-3">
          <span className="text-[12px] text-[var(--text-primary)]">Wipe colour</span>
          <SceneColorPicker triggerId="scene-wipe-color" label="Wipe colour" color={transition.color}
            set={(hex, o) => textElements.updateInterludeTransition(element.id, { color: hex }, o)} />
        </div>
      )}
    </div>
  );
}
