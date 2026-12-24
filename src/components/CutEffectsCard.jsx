/**
 * AT THE CUTS (Scenes part 2, shared/cutEffects.js) — what happens to the
 * video where it was cut: nothing, a zoom punch, a white flash, a blur that
 * sharpens, or a glitch — or a TRANSITION between the two shots (V2.9.35):
 * the last shot peels off, fades, slides, is pushed out or shatters, and the
 * next is underneath. Each choice is a card PLAYING it: a stand-in talking
 * head cutting to a second angle, drawn by the same code as the video.
 *
 * For every cut (the Pauses tool, which makes many), or — with a piece
 * selected (the Speed tool) — for the cut at that piece's start, which then
 * keeps its own choice.
 */
import { useEffect, useRef, useSyncExternalStore } from 'react';
import { appState, subscribe } from '../js/state.js';
import * as cutEffects from '../js/components/cutEffects.js';
import { CUT_EFFECTS, CUT_TRANSITIONS, CUT_SOUNDS, isCutTransition, cutEffectScenes, cutZoomScaleAt, withCutZooms, cutDurationRange, subjectFlashBeat } from '../../shared/cutEffects.js';
import { resolveVideoTransformAtTime } from '../../shared/videoTransform.js';
import { paintScene } from '../../shared/scene.js';
import { registerThumb, prepareThumbCanvas, makeOffscreenCanvas, drawStandInVideo, drawStandInFigure } from './thumbLoop.js';
import { SubjectFlashSettings } from './SubjectFlashSettings.jsx';
import { FavouriteStar, FavouritesRow } from './FavouriteStar.jsx';
import { useFavouriteIds } from '../store/favouritesStore.js';
import { CARD, SECTION_TITLE, HINT, GROUP_LABEL, SECONDARY_BTN, GestureSlider, choiceChip } from './LayerInspectorControls.jsx';

// The card's loop: the first angle, a cut here, then the second.
const THUMB_CUT_AT = 1.0;
const THUMB_EFFECT_SECONDS = 0.45;
// A transition is longer, so the card shows both shots for a while.
const THUMB_TRANSITION_SECONDS = 0.7;
// A subject flash: long enough to see its three flashes.
const THUMB_FLASH_SECONDS = 0.75;
// A transition's outgoing shot in a card: the first angle, as a still.
const THUMB_OUTGOING = { from: 0, speed: 0, end: 0 };

/** Re-renders when the choice or the edit list changes. */
export function useCutEffects() {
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
    const transition = isCutTransition(type);
    const cuts = type === 'none' ? [] : [{
      segmentId: 'thumb', at: THUMB_CUT_AT, type,
      duration: transition ? THUMB_TRANSITION_SECONDS : THUMB_EFFECT_SECONDS,
      ...(transition ? { outgoing: THUMB_OUTGOING } : {})
    }];
    const scenes = cutEffectScenes(cuts);
    const zooms = cuts.filter((c) => c.type === 'zoom-punch');
    // A push moves the incoming shot in, as it moves the video (withCutZooms).
    const moves = withCutZooms(null, cuts);
    let first = null;
    let second = null;
    return registerThumb((t) => {
      const { ctx } = prepareThumbCanvas(canvas);
      const w = canvas.width;
      const h = canvas.height;
      const shot = t >= THUMB_CUT_AT ? 1 : 0;
      // The zoom punch scales the picture about its centre, as the video transform does.
      const scale = cutZoomScaleAt(zooms, t);
      const move = moves ? resolveVideoTransformAtTime(moves, t) : null;
      ctx.save();
      if (move) ctx.translate((move.offsetXPct / 100) * w, (move.offsetYPct / 100) * h);
      ctx.translate(w / 2, h / 2);
      ctx.scale(scale, scale);
      ctx.translate(-w / 2, -h / 2);
      drawStandInVideo(ctx, w, h, 0, 0, { shot });
      ctx.restore();
      if (type === 'subject-flash') {
        // The second angle's person alone, flashing over a dark frame (V2.9.37).
        const beat = subjectFlashBeat(t - THUMB_CUT_AT, THUMB_FLASH_SECONDS, 3);
        if (!beat) return;
        ctx.fillStyle = '#000000';
        ctx.fillRect(0, 0, w, h);
        if (!beat.on) return;
        ctx.save();
        ctx.shadowColor = 'rgba(255,255,255,0.9)';
        ctx.shadowBlur = h * 0.12;
        drawStandInFigure(ctx, w, h, '#E8EEF4', w * 0.62);
        ctx.restore();
        return;
      }
      if (!scenes.length) return;
      // The second angle as a frame of its own: what a blur or glitch scene draws.
      if (!second || second.width !== w || second.height !== h) {
        second = makeOffscreenCanvas(w, h);
        drawStandInVideo(second.getContext('2d'), w, h, 0, 0, { shot: 1 });
        // ...and the first angle: the outgoing shot of a transition.
        first = makeOffscreenCanvas(w, h);
        drawStandInVideo(first.getContext('2d'), w, h, 0, 0, { shot: 0 });
      }
      scenes.forEach((scene) => {
        if (t < scene.start || t >= scene.end) return;
        paintScene(ctx, scene, t, { canvasWidth: w, canvasHeight: h, getVideoFrame: (bg) => (bg?.source ? first : second), createOffscreenCanvas: makeOffscreenCanvas }, () => null);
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
  const range = cutDurationRange(effect.type);
  // Moving to a choice with another length range starts at that kind's own length.
  const choose = (type) => write(cutDurationRange(type) === range ? { type } : { type, duration: cutDurationRange(type).default });
  // FAVOURITES (V2.9.59): starred effects and transitions, first.
  const starred = useFavouriteIds('cut').map((id) => [...CUT_EFFECTS, ...CUT_TRANSITIONS].find((fx) => fx.id === id)).filter((fx) => fx && fx.id !== 'none');
  const choice = (fx, fav = false) => {
    const on = effect.type === fx.id;
    const data = fav ? { 'data-favourite-cut': fx.id } : { 'data-cut-effect': `${segmentId ? 'this' : 'every'}:${fx.id}` };
    return (
      <div className="relative" key={fx.id}>
      <label
        {...data}
        className={`flex flex-col gap-1 p-2.5 h-full rounded-[var(--radius-sm)] border cursor-pointer transition-colors duration-150
          bg-[var(--bg-input)] focus-within:outline-2 focus-within:outline-[var(--accent-color)]
          ${on ? 'border-[var(--accent-color)]' : 'border-[var(--border-color)] hover:border-[var(--border-color-hover)]'}`}
      >
        <input type="radio" name={fav ? `${idPrefix}-fav` : idPrefix} value={fx.id} className="sr-only" checked={on} onChange={() => choose(fx.id)} />
        <CutEffectThumb type={fx.id} />
        <span className={`text-[13px] font-semibold ${on ? 'text-[var(--accent-color)]' : 'text-[var(--text-primary)]'}`}>{fx.label}</span>
        <span className="text-[11px] leading-snug text-[var(--text-muted)]">{fx.description}</span>
      </label>
      {fx.id !== 'none' && <FavouriteStar kind="cut" id={fx.id} name={fx.label} />}
      </div>
    );
  };
  return (
    <div className={CARD} id={segmentId ? 'cut-effect-this-card' : 'cut-effect-every-card'}>
      <span className={SECTION_TITLE}>{segmentId ? 'At this cut' : 'At every cut'}</span>
      <p className={HINT}>
        {segmentId
          ? 'What happens to your video where this part starts. It keeps this choice even when every cut changes.'
          : `What happens to your video wherever it was cut${cutCount ? ` (${cutCount} cut${cutCount === 1 ? '' : 's'} now)` : ', including cuts you make later'}.`}
      </p>
      <FavouritesRow id={`${idPrefix}-favourites`} count={starred.length}>
        {starred.map((fx) => choice(fx, true))}
      </FavouritesRow>
      <span className={GROUP_LABEL}>Effects</span>
      <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label={`${segmentId ? 'At this cut' : 'At every cut'}: effects`}>
        {CUT_EFFECTS.map((fx) => choice(fx))}
      </div>
      <span className={`${GROUP_LABEL} mt-1`}>Transitions</span>
      <p className={HINT}>Both shots show: the last one leaves and the next one is underneath. It starts at the cut, so your words keep their timing.</p>
      <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label={`${segmentId ? 'At this cut' : 'At every cut'}: transitions`} id={`${idPrefix}-transitions`}>
        {CUT_TRANSITIONS.map((fx) => choice(fx))}
      </div>
      {effect.type !== 'none' && (
        <GestureSlider
          id={`${idPrefix}-duration`} label="Length" value={effect.duration}
          min={range.min} max={range.max} step={0.05}
          format={(v) => `${v.toFixed(2)}s`} write={(duration, o) => write({ duration }, o)}
        />
      )}
      {isCutTransition(effect.type) && (
        <div className="flex flex-col gap-1.5" role="group" aria-label="Sound at the transition" id={`${idPrefix}-sound`}>
          <span className={GROUP_LABEL}>Sound</span>
          <div className="flex gap-1">
            {CUT_SOUNDS.map((s) => {
              const on = (effect.sound || 'cut') === s.id;
              return (
                <button
                  key={s.id} type="button" id={`${idPrefix}-sound-${s.id}`} aria-pressed={on}
                  className={choiceChip(on)} onClick={() => write({ sound: s.id })}
                >{s.label}</button>
              );
            })}
          </div>
          <p className={HINT} id={`${idPrefix}-sound-hint`}>{CUT_SOUNDS.find((s) => s.id === (effect.sound || 'cut')).description}</p>
        </div>
      )}
      {effect.type === 'subject-flash' && <SubjectFlashSettings idPrefix={idPrefix} flash={effect.flash} write={write} />}
      {segmentId && cutCount > 1 && (
        <button type="button" id="cut-effect-apply-every" className={`${SECONDARY_BTN} w-full`} onClick={() => cutEffects.applyCutEffectToEveryCut(segmentId)}>
          Apply to every cut
        </button>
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
