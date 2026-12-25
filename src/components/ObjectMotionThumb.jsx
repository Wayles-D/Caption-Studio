/**
 * A motion PLAYING on the selected picture or shape itself (V2.6.3) — the
 * live card of the object motion gallery (ObjectMotionGallery.jsx). The
 * object is drawn by the same function the preview and the export use
 * (shared/imageLayer.js's drawImageLayer, shared/shapeLayer.js's
 * drawShapeLayer), fitted into the card and given only that card's motion, on
 * the shared sample timeline (thumbLoop.js) — so what a card shows is what
 * picking it gives.
 */
import { useEffect, useRef } from 'react';
import { drawImageLayer } from '../../shared/imageLayer.js';
import { drawShapeLayer } from '../../shared/shapeLayer.js';
import { drawGraphicLayer, resolveGraphicGeometry } from '../../shared/graphicLayer.js';
import { getImagePicture } from '../js/components/imageLayers.js';
import { normalizeMotionList } from '../../shared/motion/motion.js';
import { registerThumb, prepareThumbCanvas, makeOffscreenCanvas, SAMPLE_SPAN } from './thumbLoop.js';

// How much of the card the object may fill (of its width, of its height).
const FIT = { width: 0.5, height: 0.62 };

/** One motion, a whole saved list (V2.9.45) or none, as the sample plays it: an emphasis comes within the card's short timeline. */
const cardMotions = (motion) => normalizeMotionList([motion].flat())
  .map((m) => (m.delay > 0.5 ? { ...m, delay: 0.5 } : m));

/** A graphic fitted into the card: its own way in and out switched off, so the card shows the motion alone. */
function graphicSampleOf(object, motion, w, h, ctx) {
  const t = object.transform;
  const atOne = resolveGraphicGeometry({ ...object, transform: { ...t, scale: 1 } }, w, h, ctx);
  const scale = Math.min((FIT.width * w) / Math.max(1, atOne.width), (FIT.height * h) / Math.max(1, atOne.height));
  return {
    ...object,
    start: SAMPLE_SPAN.start,
    end: SAMPLE_SPAN.end,
    timeOrigin: undefined,
    keyframes: [],
    pin: undefined,
    animIn: 0,
    animOut: 0,
    fadeIn: 0,
    fadeOut: 0,
    transform: { ...t, x: 50, y: 50, scale, rotation: 0 },
    motions: cardMotions(motion)
  };
}

/** The object, centred and fitted into a card of canvas size w × h, with `motion` as its only motion. */
function sampleOf(object, type, motion, w, h) {
  const t = object.transform;
  const baseW = w * (t.width / 100);
  const aspect = type === 'image'
    ? (object.naturalHeight * (1 - object.crop.top - object.crop.bottom)) / Math.max(1, object.naturalWidth * (1 - object.crop.left - object.crop.right))
    : t.height / Math.max(0.01, t.width);
  const scale = Math.min((FIT.width * w) / Math.max(1, baseW), (FIT.height * h) / Math.max(1, baseW * aspect));
  return {
    ...object,
    start: SAMPLE_SPAN.start,
    end: SAMPLE_SPAN.end,
    timeOrigin: undefined,
    keyframes: [],
    pin: undefined,
    transform: { ...t, x: 50, y: 50, scale },
    // Completed as a stored motion is (intensity, anchor…), so the card plays it exactly as the object will.
    motions: cardMotions(motion)
  };
}

/** `object`: the image, shape or graphic layer; `type`: 'image' | 'shape' | 'graphic'; `motion`: the card's one motion, a list of them, or null. */
export function ObjectMotionThumb({ object, type, motion, cardKey }) {
  const ref = useRef(null);
  const latest = useRef({ object, motion });
  latest.current = { object, motion };
  // A frame loop on a real canvas — a genuine mounting side effect. It reads
  // the object through a ref, so editing the object re-renders the card
  // without restarting the loop.
  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return undefined;
    return registerThumb((time) => {
      const { ctx } = prepareThumbCanvas(canvas);
      const { object: current, motion: m } = latest.current;
      if (!current) return;
      const opts = { canvasWidth: canvas.width, canvasHeight: canvas.height, time, createOffscreenCanvas: makeOffscreenCanvas };
      if (type === 'graphic') { drawGraphicLayer(ctx, graphicSampleOf(current, m, canvas.width, canvas.height, ctx), opts); return; }
      const sample = sampleOf(current, type, m, canvas.width, canvas.height);
      if (type === 'image') drawImageLayer(ctx, sample, getImagePicture(current.assetId), opts);
      else drawShapeLayer(ctx, sample, opts);
    });
  }, [type]);

  return (
    // A neutral dark stage in every colour mode, so a light or dark object
    // reads on it; fixed on purpose, like the video behind it.
    <canvas
      ref={ref}
      aria-hidden="true"
      data-object-motion-thumb={cardKey}
      className="block w-full h-20 rounded-[6px] bg-[linear-gradient(135deg,#1b1d24,#3a3f4b)]"
    />
  );
}
