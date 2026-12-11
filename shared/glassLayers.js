/**
 * GLASS ACROSS THE LAYERS (V2.9.30) — which graphics, shapes and pictures
 * are glass, and their blur MASKS, drawn by each layer's own painting code
 * (shared/glass.js explains why the blur itself is not the layer's). One
 * set of calls for the preview's effects canvas (objectEffects.js) and the
 * export's mask streams (graphicsFrameGenerator.js), so the two agree.
 */
import { hasGlass, glassSigma } from './glass.js';
import { normalizeGraphicLayerList, graphicLayerMotionSpans, drawGraphicLayer } from './graphicLayer.js';
import { normalizeShapeLayerList, shapeLayerMotionSpans, drawShapeLayer } from './shapeLayer.js';
import { normalizeImageLayerList, imageLayerMotionSpans, drawImageLayer } from './imageLayer.js';

const KINDS = {
  graphic: { list: 'graphicLayers', normalize: normalizeGraphicLayerList, spans: graphicLayerMotionSpans },
  shape: { list: 'shapeLayers', normalize: normalizeShapeLayerList, spans: shapeLayerMotionSpans },
  image: { list: 'imageLayers', normalize: normalizeImageLayerList, spans: imageLayerMotionSpans }
};

/**
 * Every glass layer, as { type, layer }, from lists keyed as the document
 * keeps them ({ graphicLayers, shapeLayers, imageLayers } — arrays or their
 * JSON form, as an export request carries them).
 */
export function glassLayers(lists) {
  const out = [];
  Object.entries(KINDS).forEach(([type, kind]) => {
    let raw = lists?.[kind.list];
    if (typeof raw === 'string') {
      try { raw = JSON.parse(raw); } catch { raw = []; }
    }
    // Only the glass ones are normalized: this runs on every preview frame.
    const candidates = (Array.isArray(raw) ? raw : []).filter((l) => l?.glass?.enabled && l.enabled !== false);
    kind.normalize(candidates).forEach((layer) => {
      if (hasGlass(layer)) out.push({ type, layer });
    });
  });
  return out;
}

export const isGlassOnAt = (item, time) => time >= item.layer.start && time < item.layer.end;

/** The glass layer's blur sigma on a canvas this wide. */
export const glassItemSigma = (item, canvasWidth) => glassSigma(item.layer.glass.frost, canvasWidth);

/** The distinct blur strengths among `items` — one masked blur pass each. */
export const glassSigmas = (items, canvasWidth) => [...new Set(items.map((i) => glassItemSigma(i, canvasWidth)))];

/** Where a glass layer's surface moves (its mask must be re-drawn there). */
export const glassMotionSpans = (item) => KINDS[item.type].spans(item.layer);

/**
 * Draws, in white, the glass surfaces of `items` whose blur strength is
 * `sigma` (all of them without one), as they are at `time`.
 */
export function drawGlassMasks(ctx, items, { canvasWidth, canvasHeight, time, sigma = null, createOffscreenCanvas }) {
  const opts = { canvasWidth, canvasHeight, time, createOffscreenCanvas, mask: true };
  items.forEach((item) => {
    if (!isGlassOnAt(item, time)) return;
    if (sigma != null && glassItemSigma(item, canvasWidth) !== sigma) return;
    ctx.save();
    if (item.type === 'graphic') drawGraphicLayer(ctx, item.layer, opts);
    else if (item.type === 'shape') drawShapeLayer(ctx, item.layer, opts);
    else drawImageLayer(ctx, item.layer, null, opts);
    ctx.restore();
  });
}
