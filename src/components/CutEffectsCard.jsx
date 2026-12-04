/**
 * AT THE CUTS (Scenes part 2, shared/cutEffects.js) — what happens to the
 * video where it was cut: nothing, a zoom punch, a white flash, a blur that
 * sharpens, or a glitch. Each choice is a card PLAYING it: a stand-in talking
 * head cutting to a second angle, drawn by the same code as the video.
 *
 * For every cut (the Pauses tool, which makes many), or — with a piece
 * selected (the Speed tool) — for the cut at that piece's start, which then
 * keeps its own choice.
 */
import { useEffect, useRef, useSyncExternalStore } from 'react';
import { appState, subscribe } from '../js/state.js';
import * as cutEffects from '../js/components/cutEffects.js';
import { CUT_EFFECTS, CUT_EFFECT_DURATION, cutEffectScenes, cutZoomScaleAt } from '../../shared/cutEffects.js';
import { paintScene } from '../../shared/scene.js';
import { registerThumb, prepareThumbCanvas, makeOffscreenCanvas, drawStandInVideo } from './thumbLoop.js';
import { CARD, SECTION_TITLE, HINT, GROUP_LABEL, SECONDARY_BTN, GestureSlider } from './LayerInspectorControls.jsx';

// The card's loop: the first angle, a cut here, then the second.
const THUMB_CUT_AT = 1.0;
const THUMB_EFFECT_SECONDS = 0.45;

/** Re-renders when the choice or the edit list changes. */
function useCutEffects() {
  return useSyncExternalStore(
    (onChange) => {
      const stops = ['cutEffects', 'videoEdits', 'pictureEdits'].map((key) => subscribe(key, onChange));
      return () => stops.forEach((stop) => stop());
    },
    () => `${JSON.stringify(appState.cutEffects || null)}|${JSON.stringify(appState.videoEdits || null)}|${JSON.stringify(appState.pictureEdits || null)}`
  );
}

/** One effect, PLAYING: the stand-in cut from one angle to the other, with this effect at the cut. */
function CutEffectThumb({ type }) {
  const ref = useRef(null);
  // Drawing needs the real canvas and a frame loop — a genuine side effect of mounting.
  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return undefined;
    const cuts = type === 'none' ? [] : [{ segmentId: 'thumb', at: THUMB_CUT_AT, type, duration: THUMB_EFFECT_SECONDS }];
    const scenes = cutEffectScenes(cuts);
    const zooms = cuts.filter((c) => c.type === 'zoom-punch');
    let second = null;
    return registerThumb((t) => {
      const { ctx } = prepareThumbCanvas(canvas);
      const w = canvas.width;
      const h = canvas.height;
      const shot = t >= THUMB_CUT_AT ? 1 : 0;
      // The zoom punch scales the picture about its centre, as the video transform does.
      const scale = cutZoomScaleAt(zooms, t);
      ctx.save();
      ctx.translate(w / 2, h / 2);
      ctx.scale(scale, scale);
      ctx.translate(-w / 2, -h / 2);
      drawStandInVideo(ctx, w, h, 0, 0, { shot });
      ctx.restore();
      if (!scenes.length) return;
      // The second angle as a frame of its own: what a blur or glitch scene draws.
      if (!second || second.width !== w || second.height !== h) {
        second = makeOffscreenCanvas(w, h);
        drawStandInVideo(second.getContext('2d'), w, h, 0, 0, { shot: 1 });
      }
      scenes.forEach((scene) => {
        if (t < scene.start || t >= scene.end) return;
        paintScene(ctx, scene, t, { canvasWidth: w, canvasHeight: h, getVideoFrame: () => second, createOffscreenCanvas: makeOffscreenCanvas }, () => null);
      });
    });
  }, [type]);
  return <canvas ref={ref} aria-hidden="true" data-cut-thumb={type} className="block w-full h-20 rounded-[6px] bg-[#1b1d24]" />;
}

/**
 * @param {{ segmentId?: string|null }} props - a piece whose cut (at its
 *   start) this card can set on its own; null/absent: every cut.
 */
export function CutEffectsCard({ segmentId = null }) {
  useCutEffects();
  const own = segmentId ? cutEffects.hasOwnCutEffect(segmentId) : false;
  const effect = segmentId ? cutEffects.getCutEffectBefore(segmentId) : cutEffects.getEveryCutEffect();
  const cutCount = cutEffects.getCutCount();
  const write = (fields, opts) => cutEffects.setCutEffect(segmentId, fields, opts);
  const idPrefix = segmentId ? 'cut-effect-this' : 'cut-effect-every';
  return (
    <div className={CARD} id={segmentId ? 'cut-effect-this-card' : 'cut-effect-every-card'}>
      <span className={SECTION_TITLE}>{segmentId ? 'At this cut' : 'At every cut'}</span>
      <p className={HINT}>
        {segmentId
          ? 'What happens to your video where this part starts. It keeps this choice even when every cut changes.'
          : `What happens to your video wherever it was cut${cutCount ? ` (${cutCount} cut${cutCount === 1 ? '' : 's'} now)` : ', including cuts you make later'}.`}
      </p>
      <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label={segmentId ? 'At this cut' : 'At every cut'}>
        {CUT_EFFECTS.map((fx) => {
          const on = effect.type === fx.id;
          return (
            <label
              key={fx.id} data-cut-effect={`${segmentId ? 'this' : 'every'}:${fx.id}`}
              className={`flex flex-col gap-1 p-2.5 rounded-[var(--radius-sm)] border cursor-pointer transition-colors duration-150
                bg-[var(--bg-input)] focus-within:outline-2 focus-within:outline-[var(--accent-color)]
                ${on ? 'border-[var(--accent-color)]' : 'border-[var(--border-color)] hover:border-[var(--border-color-hover)]'}`}
            >
              <input type="radio" name={idPrefix} value={fx.id} className="sr-only" checked={on} onChange={() => write({ type: fx.id })} />
              <CutEffectThumb type={fx.id} />
              <span className={`text-[13px] font-semibold ${on ? 'text-[var(--accent-color)]' : 'text-[var(--text-primary)]'}`}>{fx.label}</span>
              <span className="text-[11px] leading-snug text-[var(--text-muted)]">{fx.description}</span>
            </label>
          );
        })}
      </div>
      {effect.type !== 'none' && (
        <GestureSlider
          id={`${idPrefix}-duration`} label="Length" value={effect.duration}
          min={CUT_EFFECT_DURATION.min} max={CUT_EFFECT_DURATION.max} step={0.05}
          format={(v) => `${v.toFixed(2)}s`} write={(duration, o) => write({ duration }, o)}
        />
      )}
      {own && (
        <div className="flex items-center justify-between gap-2">
          <span className={GROUP_LABEL}>This cut has its own choice.</span>
          <button type="button" id="cut-effect-follow-every" className={SECONDARY_BTN + ' px-3'} onClick={() => cutEffects.clearOwnCutEffect(segmentId)}>
            Same as every cut
          </button>
        </div>
      )}
    </div>
  );
}
