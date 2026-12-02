/**
 * A text motion style, PLAYING (V2.6.0) — the Motion tool's live card preview,
 * as CapCut shows its text animations: a short sample caption in the
 * project's own caption look, looping, drawn by the very renderer the preview
 * and the export use (shared/captionGraphics.js), so what a card shows is what
 * picking it gives.
 *
 * Every card on screen is driven by the one loop in thumbLoop.js.
 */
import { useEffect, useRef } from 'react';
import { getStyleParams } from '../js/state.js';
import { getCSSPreviewFromConfig } from '../../shared/captionConfig.js';
import { canDrawCaptionFrame, drawCaptionFrame } from '../../shared/captionGraphics.js';
import { registerThumb, prepareThumbCanvas, makeOffscreenCanvas, SAMPLE_SPAN } from './thumbLoop.js';

// The sample: three words said one after another, the last a keyword (so the
// keyword styles show what they do), then it ends (exits show) and a beat
// of nothing before it repeats.
const SAMPLE = [['this', 0.2], ['looks', 0.5], ['amazing', 0.8]];
const WORDS = SAMPLE.map(([word, start], wordIndex) => ({ word, text: word, start, end: start + 0.28, wordIndex, isKeyword: word === 'amazing' }));
const PHRASE = { start: 0.12, end: SAMPLE_SPAN.end, words: WORDS, breakAfterIndices: [] };

/** The project's caption look for the cards: centred, still, with none of its per-caption edits — only each card's own motion moves. */
const cardBase = () => ({
  ...getStyleParams(),
  position: 'manual', customPosX: 50, customPosY: 50,
  rotation: 0, captionTransforms: {}, captionAnimationType: 'none',
  textBlendMode: 'normal', captionMode: 'sentence'
});

/**
 * `styleId`, `exitId`, `loopId`: the text motion choices to play
 * (shared/motion/textMotion.js); `markId`: a keyword mark
 * (shared/motion/keywordMarks.js), in the project's chosen mark colour.
 */
export function MotionThumb({ styleId = 'none', exitId = 'none', loopId = 'none', markId = 'none', curve = null }) {
  const ref = useRef(null);
  // Animation needs the real canvas element and a frame loop — a genuine
  // side effect of mounting, so this is one of the few places for an effect.
  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return undefined;
    return registerThumb((t) => {
      const { ctx, cssW } = prepareThumbCanvas(canvas);
      const base = cardBase();
      // The card stands in for the phone frame, at half its width or less:
      // the caption's own size ×1.5 keeps the sample big enough to read the
      // motion, and a three-word caption still fits.
      const params = {
        ...base, fontSize: (parseFloat(base.fontSize) || 14) * 1.5, textMotion: styleId, textMotionExit: exitId, textMotionLoop: loopId, keywordMark: markId,
        // A curve card (V2.9.19): the sample on that curve, moving as it would.
        textCurve: curve ? { shape: curve.shape, motion: curve.motion || 'none' } : null,
        textCurveAmount: curve ? curve.amount : null
      };
      const cssConfig = getCSSPreviewFromConfig(params);
      if (!canDrawCaptionFrame(cssConfig)) return;
      drawCaptionFrame(ctx, {
        canvasWidth: canvas.width, canvasHeight: canvas.height,
        activePhrase: PHRASE, currentTime: t, cssConfig, params,
        cssPixelWidth: cssW, createOffscreenCanvas: makeOffscreenCanvas, clearCanvas: false
      });
    });
  }, [styleId, exitId, loopId, markId, curve?.shape, curve?.amount, curve?.motion]);

  return (
    // A dark "video" behind the sample in every colour mode — the caption is
    // white-on-footage text, so its backdrop is fixed on purpose.
    <canvas
      ref={ref}
      aria-hidden="true"
      data-motion-thumb={[styleId, exitId, loopId, markId, curve?.shape, curve?.motion].filter((id) => id && id !== 'none').join('+') || 'none'}
      className="block w-full h-20 rounded-[6px] bg-[linear-gradient(135deg,#1b1d24,#3a3f4b)]"
    />
  );
}
