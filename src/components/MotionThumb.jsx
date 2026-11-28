/**
 * A text motion style, PLAYING (V2.6.0) — the Motion tool's live card preview,
 * as CapCut shows its text animations: a short sample caption in the
 * project's own caption look, looping, drawn by the very renderer the preview
 * and the export use (shared/captionGraphics.js), so what a card shows is what
 * picking it gives.
 *
 * Every card on screen is driven by ONE animation-frame loop, which runs only
 * while at least one card is mounted and the page is visible.
 */
import { useEffect, useRef } from 'react';
import { getStyleParams } from '../js/state.js';
import { getCSSPreviewFromConfig } from '../../shared/captionConfig.js';
import { canDrawCaptionFrame, drawCaptionFrame } from '../../shared/captionGraphics.js';

// The sample: three words said one after another, the last a keyword (so the
// keyword styles show what they do), then a beat at rest before it repeats.
const SAMPLE = [['this', 0.2], ['looks', 0.5], ['amazing', 0.8]];
const WORDS = SAMPLE.map(([word, start], wordIndex) => ({ word, text: word, start, end: start + 0.28, wordIndex, isKeyword: word === 'amazing' }));
const PHRASE = { start: 0.12, end: 2.2, words: WORDS, breakAfterIndices: [] };
const LOOP_SECONDS = 2.2;

const makeOffscreen = (w, h) => {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
};

// --- One loop for every card ---------------------------------------------------
const cards = new Set();
let frame = 0;
let startedAt = 0;

function tick(now) {
  if (!cards.size) { frame = 0; return; }
  if (!document.hidden) {
    const t = ((now - startedAt) / 1000) % LOOP_SECONDS;
    // Built once per frame for every card: the project's look, centred, still,
    // with none of its per-caption edits — only the card's own motion moves.
    const base = {
      ...getStyleParams(),
      position: 'manual', customPosX: 50, customPosY: 50,
      rotation: 0, captionTransforms: {}, captionAnimationType: 'none',
      textBlendMode: 'normal', captionMode: 'sentence'
    };
    cards.forEach((draw) => draw(base, t));
  }
  frame = requestAnimationFrame(tick);
}

function register(draw) {
  cards.add(draw);
  if (!frame) { startedAt = performance.now(); frame = requestAnimationFrame(tick); }
  return () => { cards.delete(draw); };
}

export function MotionThumb({ styleId }) {
  const ref = useRef(null);
  // Animation needs the real canvas element and a frame loop — a genuine
  // side effect of mounting, so this is one of the few places for an effect.
  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return undefined;
    return register((base, t) => {
      const ratio = window.devicePixelRatio || 1;
      const cssW = canvas.clientWidth || 140;
      const cssH = canvas.clientHeight || 80;
      if (canvas.width !== Math.round(cssW * ratio)) { canvas.width = Math.round(cssW * ratio); canvas.height = Math.round(cssH * ratio); }
      const ctx = canvas.getContext('2d');
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      // The card stands in for the phone frame, at half its width or less:
      // the caption's own size ×1.5 keeps the sample big enough to read the
      // motion, and a three-word caption still fits.
      const params = { ...base, fontSize: (parseFloat(base.fontSize) || 14) * 1.5, textMotion: styleId };
      const cssConfig = getCSSPreviewFromConfig(params);
      if (!canDrawCaptionFrame(cssConfig)) return;
      drawCaptionFrame(ctx, {
        canvasWidth: canvas.width, canvasHeight: canvas.height,
        activePhrase: PHRASE, currentTime: t, cssConfig, params,
        cssPixelWidth: cssW, createOffscreenCanvas: makeOffscreen, clearCanvas: false
      });
    });
  }, [styleId]);

  return (
    // A dark "video" behind the sample in every colour mode — the caption is
    // white-on-footage text, so its backdrop is fixed on purpose.
    <canvas
      ref={ref}
      aria-hidden="true"
      data-motion-thumb={styleId}
      className="block w-full h-20 rounded-[6px] bg-[linear-gradient(135deg,#1b1d24,#3a3f4b)]"
    />
  );
}
