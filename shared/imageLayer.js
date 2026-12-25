/**
 * IMAGE LAYERS — a picture placed over the video for a span of the timeline.
 * The model, its timing, its geometry, and the ONE function that draws it —
 * shared by the live preview (src/js/components/preview.js) and the exporter
 * (backend/utils/graphicsFrameGenerator.js), so the two cannot draw an image
 * differently.
 *
 * A layer keeps its concerns apart:
 *
 *   SOURCE      assetId (the stored picture — never modified), name, the
 *               picture's natural size; a moving picture's animation (its
 *               frames' sprite sheet and timing) and playback (loop / once
 *               / still)
 *   TIMELINE    start, end, enabled
 *   LAYOUT      transform: where it rests (x, y — its centre, % of the
 *               frame), how wide it is at scale 1 (width, % of the frame's
 *               width — its height follows from the picture's own aspect
 *               ratio), scale, rotation, opacity
 *   APPEARANCE  crop (fractions trimmed from each edge, applied when
 *               drawing), cornerRadius (% of the shorter side), border,
 *               shadow
 *   STACKING    layer: 'under-captions' | 'under-text' | 'over-text', and
 *               its place in the list (later = on top, within a layer)
 *   MOTION      motions: a motion list (shared/motion — at most one per
 *               kind), evaluated over the image's OWN [start, end)
 *
 * Every visual property describes the image AT REST. Motion is evaluated at
 * draw time and applied on top; nothing it does is ever written back.
 */
import { createClipId } from './audioTimeline.js';
import { layerKeyframesField, layerAtTime, layerKeyframeSpans } from './layerKeyframes.js';
import { normalizeAdjust, isNeutralAdjust, applyAdjustToPixels, fadeFactor, fadeSpans, normalizeFade } from './adjust.js';
import { normalizeMotionList, evaluateMotions, motionActiveSpans } from './motion/motion.js';
import { applyMotionToCanvas } from './motion/canvas.js';
import { resolveTransform3d, drawWithTransform3d, drawWithHomography, pivotFor, rotatedBounds, transform3dField } from './transform3d.js';
import { pinField, pinHomographyAt, pinSpans } from './objects/pin.js';
import { normalizeBurst, burstLayerAt, burstSpans } from './pictureBurst.js';
import { normalizeTone, toneColour, glassField, hasGlass, finishGlass } from './glass.js';

export const IMAGE_LAYER_PLACEMENTS = ['under-captions', 'under-text', 'over-text'];
export const DEFAULT_IMAGE_LAYER_PLACEMENT = 'under-captions';
export const DEFAULT_IMAGE_DURATION = 3;
const MIN_IMAGE_DURATION = 0.1;

/** What every picture picker accepts — any image format (shared/imageFormats.js, the server's filter too). */
export { IMAGE_ACCEPT } from './imageFormats.js';

/** How a moving picture (GIF, WebP, APNG) plays: round and round, once and then holds its last frame, or not at all. */
export const IMAGE_PLAYBACK_MODES = ['loop', 'once', 'still'];
export const DEFAULT_IMAGE_PLAYBACK = 'loop';

// Authored px (border width, shadow blur/offset) are in the same unit as a
// caption's: px of the 330-wide editor frame, scaled to whatever canvas is
// being drawn — so a 4px border is the same fraction of the frame in the
// preview and in a 1080px export.
const AUTHORED_FRAME_WIDTH = 330;

// Motion offsets are in object units (shared/motion/presets.js). For text
// that unit is the font size; for an image it is this fraction of its own
// shorter side — so a Slide Up rises by about a fifth of the picture, at any
// size, the same proportion of the object a text slide travels.
const IMAGE_MOTION_UNIT = 0.2;

const DEFAULT_TRANSFORM = { x: 50, y: 50, width: 60, scale: 1, rotation: 0, opacity: 100 };
const DEFAULT_CROP = { left: 0, top: 0, right: 0, bottom: 0 };
const DEFAULT_BORDER = { enabled: false, width: 4, color: '#FFFFFF' };
const DEFAULT_SHADOW = { enabled: false, blur: 12, offsetX: 0, offsetY: 6, color: '#000000', opacity: 50 };
const HEX = /^#[0-9a-fA-F]{6}$/;

const finite = (v, fallback) => (Number.isFinite(Number(v)) ? Number(v) : fallback);
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const color = (v, fallback) => (typeof v === 'string' && HEX.test(v) ? v.toUpperCase() : fallback);

function normalizeCrop(raw) {
  const c = { ...DEFAULT_CROP, ...(raw || {}) };
  const out = {
    left: clamp(finite(c.left, 0), 0, 0.9),
    top: clamp(finite(c.top, 0), 0, 0.9),
    right: clamp(finite(c.right, 0), 0, 0.9),
    bottom: clamp(finite(c.bottom, 0), 0, 0.9)
  };
  // At least 10% of the picture always survives on each axis.
  if (out.left + out.right > 0.9) out.right = 0.9 - out.left;
  if (out.top + out.bottom > 0.9) out.bottom = 0.9 - out.top;
  return out;
}

/**
 * A moving picture's frames (backend/utils/imageNormalize.js): its sprite
 * sheet asset — every frame on a grid of `columns`, each frameWidth ×
 * frameHeight px — and each frame's delay in ms. Null for a still.
 */
export function normalizeImageAnimation(raw) {
  if (!raw || typeof raw !== 'object' || typeof raw.assetId !== 'string' || !raw.assetId) return null;
  const frameCount = Math.floor(finite(raw.frameCount, 0));
  const delays = Array.isArray(raw.delays) ? raw.delays.slice(0, frameCount).map((d) => clamp(finite(d, 100), 20, 60000)) : [];
  if (frameCount < 2 || delays.length !== frameCount) return null;
  return {
    assetId: raw.assetId,
    frameCount,
    columns: clamp(Math.floor(finite(raw.columns, 1)), 1, frameCount),
    frameWidth: Math.max(1, Math.floor(finite(raw.frameWidth, 1))),
    frameHeight: Math.max(1, Math.floor(finite(raw.frameHeight, 1))),
    delays
  };
}

/** A complete, safe image layer — or null if it has no source. */
export function normalizeImageLayer(raw) {
  if (!raw || typeof raw !== 'object' || typeof raw.assetId !== 'string' || !raw.assetId) return null;
  const start = Math.max(0, finite(raw.start, 0));
  const end = Math.max(start + MIN_IMAGE_DURATION, finite(raw.end, start + DEFAULT_IMAGE_DURATION));
  const t = { ...DEFAULT_TRANSFORM, ...(raw.transform || {}) };
  const a = raw.appearance || {};
  const border = { ...DEFAULT_BORDER, ...(a.border || {}) };
  const shadow = { ...DEFAULT_SHADOW, ...(a.shadow || {}) };
  const animation = normalizeImageAnimation(raw.animation);
  return {
    id: typeof raw.id === 'string' && raw.id ? raw.id : createClipId('img'),
    assetId: raw.assetId,
    name: typeof raw.name === 'string' ? raw.name : '',
    naturalWidth: Math.max(1, finite(raw.naturalWidth, 1)),
    naturalHeight: Math.max(1, finite(raw.naturalHeight, 1)),
    start,
    end,
    enabled: raw.enabled !== false,
    layer: IMAGE_LAYER_PLACEMENTS.includes(raw.layer) ? raw.layer : DEFAULT_IMAGE_LAYER_PLACEMENT,
    transform: {
      x: finite(t.x, 50),
      y: finite(t.y, 50),
      width: clamp(finite(t.width, 60), 1, 400),
      scale: clamp(finite(t.scale, 1), 0.05, 20),
      rotation: finite(t.rotation, 0),
      opacity: clamp(finite(t.opacity, 100), 0, 100)
    },
    crop: normalizeCrop(raw.crop),
    appearance: {
      cornerRadius: clamp(finite(a.cornerRadius, 0), 0, 50),
      border: { enabled: !!border.enabled, width: clamp(finite(border.width, 4), 0, 60), color: color(border.color, DEFAULT_BORDER.color), ...normalizeTone(border) },
      shadow: {
        enabled: !!shadow.enabled,
        blur: clamp(finite(shadow.blur, 12), 0, 100),
        offsetX: clamp(finite(shadow.offsetX, 0), -200, 200),
        offsetY: clamp(finite(shadow.offsetY, 6), -200, 200),
        color: color(shadow.color, DEFAULT_SHADOW.color),
        opacity: clamp(finite(shadow.opacity, 50), 0, 100)
      }
    },
    motions: normalizeMotionList(raw.motions),
    // V2.9.27: its colour (shared/adjust.js) and its fades — absent until set,
    // so older projects keep their exact shape.
    ...(raw.adjust ? { adjust: normalizeAdjust(raw.adjust) } : {}),
    ...(normalizeFade(raw.fadeIn) > 0 ? { fadeIn: normalizeFade(raw.fadeIn) } : {}),
    ...(normalizeFade(raw.fadeOut) > 0 ? { fadeOut: normalizeFade(raw.fadeOut) } : {}),
    // V2.9.0: its keyframes (shared/layerKeyframes.js) — times from its own start.
    ...layerKeyframesField(raw.keyframes),
    // V2.9.51: thrown out from a word with others (shared/pictureBurst.js).
    ...(normalizeBurst(raw.burst) ? { burst: normalizeBurst(raw.burst) } : {}),
    // Where its own animation clock starts (its entrance), when that is not
    // its start: the later half of a split keeps the original's, so it
    // continues the entrance instead of replaying it (splitClip.js).
    ...(Number.isFinite(raw.timeOrigin) ? { timeOrigin: raw.timeOrigin } : {}),
    // V2.4.0: its place in simulated 3D space (shared/transform3d.js) —
    // absent on a layer that never used it, so older projects keep their shape.
    ...transform3dField(raw.transform3d),
    // Pinned into a tracked surface (V2.9.70, ./objects/pin.js).
    ...pinField(raw.pin),
    // V2.9.30: a glass card behind the picture (shared/glass.js) — absent until set.
    ...glassField(raw.glass, { card: true }),
    // A moving picture's frames, and how it plays — absent on a still.
    ...(animation ? { animation, playback: IMAGE_PLAYBACK_MODES.includes(raw.playback) ? raw.playback : DEFAULT_IMAGE_PLAYBACK } : {})
  };
}

/** A list of layers — from the array itself or its JSON string form (the export request carries either). */
export function normalizeImageLayerList(raw) {
  let list = raw;
  if (typeof raw === 'string') {
    try { list = JSON.parse(raw); } catch { list = []; }
  }
  return (Array.isArray(list) ? list : []).map(normalizeImageLayer).filter(Boolean);
}

/** A new layer: a fresh id, sized so the picture sits comfortably inside a frame of `frameAspect` (width / height). */
export function createImageLayer({ assetId, name = '', naturalWidth, naturalHeight, start = 0, duration = DEFAULT_IMAGE_DURATION, frameAspect = 9 / 16, ...rest }) {
  const imageAspect = Math.max(1, naturalWidth || 1) / Math.max(1, naturalHeight || 1);
  // 60% of the frame's width — or less, for a tall picture, so it is never
  // taller than 60% of the frame either. Never stretched: the height always
  // follows from the picture's own aspect ratio.
  const widthFraction = Math.min(0.6, (0.6 * imageAspect) / frameAspect);
  return normalizeImageLayer({
    ...rest,
    id: createClipId('img'),
    assetId,
    name,
    naturalWidth,
    naturalHeight,
    start,
    end: start + duration,
    transform: { ...DEFAULT_TRANSFORM, width: Math.round(widthFraction * 1000) / 10, ...(rest.transform || {}) }
  });
}

// --- Timing ------------------------------------------------------------------

/** Whether a layer is on screen at `time`: its own half-open [start, end). */
export function isImageLayerActive(layer, time) {
  return !!layer && layer.enabled !== false && time >= layer.start && time < layer.end;
}

export function getActiveImageLayers(layers, time) {
  return (layers || []).filter((layer) => isImageLayerActive(layer, time));
}

/** The active layers that sit at one stacking placement, bottom first. */
export function imageLayersAt(layers, placement, time) {
  return (layers || []).filter((layer) => layer.layer === placement && isImageLayerActive(layer, time));
}

/** Every instant the set of visible images can change. */
export function getImageLayerBoundaryTimes(layers) {
  const times = [];
  (layers || []).forEach((layer) => { if (layer.enabled !== false) times.push(layer.start, layer.end); });
  return times;
}

/** Where the layer's motions move it — what the exporter samples densely. */
export function imageLayerMotionSpans(layer) {
  // ...and wherever its keyframes move it, and its fades (V2.9.27).
  return [...motionActiveSpans(layer.motions, layer), ...layerKeyframeSpans(layer), ...burstSpans(layer), ...pinSpans(layer), ...fadeSpans(layer.start, layer.end, layer.fadeIn, layer.fadeOut).map(([start, end]) => ({ start, end }))];
}

// --- Moving pictures ---------------------------------------------------------------
//
// A moving picture plays on its OWN clock, from its entrance (its start, or
// the original's for the later half of a split — so a split carries on
// instead of restarting). Preview and export ask the same two questions:
// which frame shows at a moment, and when the frame changes.

// A moment AT a frame change counts as the new frame, however the float
// arithmetic of origin + delays happens to land.
const FRAME_EPSILON = 1e-6;
// The most frame changes one layer adds to an export — a 50 fps GIF on
// screen for six and a half minutes.
const MAX_FRAME_TIMES = 20000;

const animationOrigin = (layer) => (Number.isFinite(layer.timeOrigin) ? layer.timeOrigin : layer.start);

/** Whether this layer plays frames (a moving picture not set to Still). */
export function isImageLayerAnimated(layer) {
  return !!layer?.animation && layer.playback !== 'still';
}

/** The asset to draw this layer from: a playing picture's sprite sheet, otherwise the picture itself. */
export function imageLayerSourceId(layer) {
  return isImageLayerAnimated(layer) ? layer.animation.assetId : layer.assetId;
}

/** Where each frame starts, in seconds from the clock's origin, and the whole cycle's length. */
function frameStarts(animation) {
  const starts = [];
  let at = 0;
  animation.delays.forEach((ms) => { starts.push(at); at += ms / 1000; });
  return { starts, cycle: at };
}

/** Which frame shows at `time` (0 for a still, or before it starts). */
export function imageFrameAt(layer, time) {
  if (!isImageLayerAnimated(layer)) return 0;
  const { starts, cycle } = frameStarts(layer.animation);
  let elapsed = time - animationOrigin(layer) + FRAME_EPSILON;
  if (!(elapsed > 0) || !(cycle > 0)) return 0;
  if (layer.playback === 'once') {
    if (elapsed >= cycle) return starts.length - 1;
  } else {
    elapsed %= cycle;
  }
  let i = starts.length - 1;
  while (i > 0 && starts[i] > elapsed) i--;
  return i;
}

/**
 * Every moment within the layer's own span its frame changes — what the
 * exporter cuts at, so the file moves exactly as the preview does (and no
 * more often than the picture's own frame rate, only while it is on screen).
 */
export function imageLayerFrameTimes(layer) {
  if (!isImageLayerAnimated(layer) || layer.enabled === false) return [];
  const { starts, cycle } = frameStarts(layer.animation);
  if (!(cycle > 0)) return [];
  const origin = animationOrigin(layer);
  const times = [];
  // The first cycle that reaches into the layer's span.
  let k = Math.max(0, Math.floor((layer.start - origin) / cycle));
  const cycles = layer.playback === 'once' ? 1 : Infinity;
  for (; k < cycles && times.length < MAX_FRAME_TIMES; k++) {
    const base = origin + k * cycle;
    if (base >= layer.end) break;
    for (let i = 0; i < starts.length; i++) {
      const t = base + starts[i];
      if (t > layer.start && t < layer.end) times.push(t);
    }
  }
  return times;
}

/**
 * The part of `source` that holds the frame shown at `time`, in its own
 * px — the whole picture for a still. A playing picture is drawn from its
 * sprite sheet; if what arrived is NOT the sheet (it is still loading, and
 * the caller fell back to the first-frame picture), the whole picture is
 * used, so it shows its first frame rather than a sliver of it.
 */
function sourceFrameRect(layer, source, time) {
  const srcW = source.width || source.naturalWidth || layer.naturalWidth;
  const srcH = source.height || source.naturalHeight || layer.naturalHeight;
  const a = layer.animation;
  if (!isImageLayerAnimated(layer)) return { x: 0, y: 0, w: srcW, h: srcH };
  const rows = Math.ceil(a.frameCount / a.columns);
  if (srcW !== a.columns * a.frameWidth || srcH !== rows * a.frameHeight) return { x: 0, y: 0, w: srcW, h: srcH };
  const i = imageFrameAt(layer, time);
  return { x: (i % a.columns) * a.frameWidth, y: Math.floor(i / a.columns) * a.frameHeight, w: a.frameWidth, h: a.frameHeight };
}

// --- Geometry ----------------------------------------------------------------

/**
 * The layer AT REST on a canvas of this size, in canvas px: centre, drawn
 * size (after crop and scale), rotation, and the authored-px scale. Also the
 * box the editor's selection handles wrap.
 */
export function resolveImageGeometry(layer, canvasWidth, canvasHeight) {
  const { transform, crop } = layer;
  const visibleW = layer.naturalWidth * (1 - crop.left - crop.right);
  const visibleH = layer.naturalHeight * (1 - crop.top - crop.bottom);
  const width = canvasWidth * (transform.width / 100) * transform.scale;
  const height = width * (visibleH / visibleW);
  return {
    centerX: canvasWidth * (transform.x / 100),
    centerY: canvasHeight * (transform.y / 100),
    width,
    height,
    rotationDeg: transform.rotation,
    pxScale: canvasWidth / AUTHORED_FRAME_WIDTH
  };
}

/** The rounded-rectangle path every part of the image is clipped and stroked to. */
function roundedRectPath(ctx, x, y, w, h, r) {
  const radius = Math.max(0, Math.min(r, w / 2, h / 2));
  ctx.beginPath();
  if (!radius) {
    ctx.rect(x, y, w, h);
    return;
  }
  ctx.moveTo(x + radius, y);
  ctx.lineTo(x + w - radius, y);
  ctx.arcTo(x + w, y, x + w, y + radius, radius);
  ctx.lineTo(x + w, y + h - radius);
  ctx.arcTo(x + w, y + h, x + w - radius, y + h, radius);
  ctx.lineTo(x + radius, y + h);
  ctx.arcTo(x, y + h, x, y + h - radius, radius);
  ctx.lineTo(x, y + radius);
  ctx.arcTo(x, y, x + radius, y, radius);
  ctx.closePath();
}

function hexToRgba(hex, alpha) {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${alpha})`;
}

/**
 * Draws one image layer at `time` onto `ctx` (a browser canvas or the
 * exporter's @napi-rs/canvas — only the shared 2D API is used).
 *
 * The picture is first composed on its own (crop → rounded clip → border),
 * then placed: its resting transform, with the motion delta applied on top,
 * and its shadow cast from the composed image itself — so a transparent PNG
 * casts the shadow of its own shape, and corners, border and shadow all
 * scale and rotate with the picture exactly as the picture does.
 *
 * @param {object} source - The decoded picture (HTMLImageElement / ImageBitmap / napi Image) —
 *   for a playing moving picture, its sprite sheet (imageLayerSourceId).
 * @param {{canvasWidth:number, canvasHeight:number, time:number, createOffscreenCanvas:(w:number,h:number)=>object}} opts
 * With `mask`, draws only its glass card in white — the blur's mask
 * (shared/glass.js) — placed exactly as the picture is; no picture needed.
 * @returns {object} The layer's resting geometry (see resolveImageGeometry).
 */
export function drawImageLayer(ctx, keyframedLayer, source, { canvasWidth, canvasHeight, time, createOffscreenCanvas, mask = false }) {
  // As it looks at this moment of its keyframes (V2.9.0) — preview and export alike.
  const landed = layerAtTime(keyframedLayer, time);
  // In flight (V2.9.51): drawn where it is now; the box handed back is where it rests.
  const layer = burstLayerAt(landed, time);
  if (layer !== landed) {
    drawImageLayer(ctx, { ...layer, keyframes: undefined, burst: undefined }, source, { canvasWidth, canvasHeight, time, createOffscreenCanvas, mask });
    return resolveImageGeometry(landed, canvasWidth, canvasHeight);
  }
  const g = resolveImageGeometry(layer, canvasWidth, canvasHeight);
  if (mask ? !hasGlass(layer) : !source) return g;
  if (!createOffscreenCanvas || g.width < 0.5 || g.height < 0.5) return g;

  const motion = evaluateMotions(layer.motions, time, layer);
  // Its fade in and out (V2.9.27) on top of its opacity and motion.
  const alpha = (layer.transform.opacity / 100) * motion.opacity * fadeFactor(time, layer.start, layer.end, layer.fadeIn, layer.fadeOut);
  if (alpha <= 0) return g;

  const { crop, appearance } = layer;
  const radius = (Math.min(g.width, g.height) * appearance.cornerRadius) / 100;
  let off = null;
  if (!mask) {
    // The frame showing now (a moving picture), or the whole picture — then cropped.
    const frame = sourceFrameRect(layer, source, time);
    const sx = frame.x + frame.w * crop.left;
    const sy = frame.y + frame.h * crop.top;
    const sw = frame.w * (1 - crop.left - crop.right);
    const sh = frame.h * (1 - crop.top - crop.bottom);

    // 1. The picture on its own, at its drawn size.
    const offW = Math.max(1, Math.ceil(g.width));
    const offH = Math.max(1, Math.ceil(g.height));
    off = createOffscreenCanvas(offW, offH);
    const o = off.getContext('2d');
    o.save();
    roundedRectPath(o, 0, 0, g.width, g.height, radius);
    o.clip();
    o.drawImage(source, sx, sy, sw, sh, 0, 0, g.width, g.height);
    // Its colour (V2.9.27, shared/adjust.js): the shared matrix on the picture's
    // own pixels — any canvas, no ctx.filter needed — before its border, which
    // keeps its own colour.
    if (layer.adjust && !isNeutralAdjust(layer.adjust)) {
      const pixels = o.getImageData(0, 0, offW, offH);
      applyAdjustToPixels(pixels.data, layer.adjust);
      o.putImageData(pixels, 0, 0);
    }
    // The border sits INSIDE the edge (a stroke centred on the clipped path,
    // whose outer half is clipped away), so it never changes the image's size.
    if (appearance.border.enabled && appearance.border.width > 0) {
      o.lineWidth = appearance.border.width * g.pxScale * layer.transform.scale * 2;
      o.strokeStyle = toneColour(appearance.border.color, appearance.border);
      roundedRectPath(o, 0, 0, g.width, g.height, radius);
      o.stroke();
    }
    o.restore();
  }

  // Its glass card (V2.9.30): reaching `padding` past the picture all round,
  // its corners rounded as the picture's are, plus that reach.
  const glass = hasGlass(layer) ? layer.glass : null;
  const reachPx = glass ? glass.padding * g.pxScale * layer.transform.scale : 0;
  const card = (c) => {
    roundedRectPath(c, -g.width / 2 - reachPx, -g.height / 2 - reachPx, g.width + reachPx * 2, g.height + reachPx * 2, radius + reachPx);
    if (mask) { c.fillStyle = '#FFFFFF'; c.fill(); return; }
    c.fillStyle = toneColour(glass.color, glass);
    c.fill();
    finishGlass(c, { y: -g.height / 2 - reachPx, h: g.height + reachPx * 2 }, g.pxScale * layer.transform.scale);
  };

  // 2. Placed: resting transform, motion on top, shadow from the composed picture.
  const unit = Math.min(g.width, g.height) * IMAGE_MOTION_UNIT;
  const rotation = g.rotationDeg + motion.rotation;
  const { shadow } = appearance;
  const castsShadow = !mask && shadow.enabled && shadow.opacity > 0;
  const place = (c) => {
    c.save();
    c.translate(g.centerX, g.centerY);
    // The shared motion transform (shared/motion/canvas.js): offset, turn, skew, stretch.
    applyMotionToCanvas(c, motion, { unitPx: unit, baseRotation: g.rotationDeg });
    c.globalAlpha *= Math.min(1, alpha);
    // A motion's blur (Blur In, V2.6.0), in the same object units as its offsets.
    if (motion.blur > 0) c.filter = `blur(${(motion.blur * unit).toFixed(2)}px)`;
    // The card first, beneath the picture and its shadow.
    if (glass) card(c);
    if (mask) { c.restore(); return; }
    if (castsShadow) {
      // Canvas shadows are applied in device space — not rotated or scaled by
      // the transform — which is the same in both canvases, so they agree.
      c.shadowColor = hexToRgba(shadow.color, shadow.opacity / 100);
      c.shadowBlur = shadow.blur * g.pxScale;
      c.shadowOffsetX = shadow.offsetX * g.pxScale;
      c.shadowOffsetY = shadow.offsetY * g.pxScale;
    }
    // At its own size: the composed picture fills [0, width] of a canvas
    // rounded up to whole px, so resizing it to `width` would squash it a hair.
    c.drawImage(off, -g.width / 2, -g.height / 2);
    c.restore();
  };
  // 3. In 3D (V2.4.0): that same flat placement, projected about its pivot —
  // its shadow with it, lying on the same surface. Without 3D, drawn as always.
  // Pinned into a tracked surface (V2.9.70): its resting box mapped onto the
  // surface's corners, in place of any 3D.
  const pinH = pinHomographyAt(layer.pin, time, g, canvasWidth, canvasHeight);
  const t3d = pinH ? null : resolveTransform3d(layer.transform3d, { motion });
  if (!t3d && !pinH) {
    place(ctx);
    return g;
  }
  const placed = { centerX: g.centerX + motion.offsetX * unit, centerY: g.centerY + motion.offsetY * unit, width: g.width * motion.scale, height: g.height * motion.scale, rotationDeg: rotation };
  const reach = reachPx + (castsShadow ? (shadow.blur * 2 + Math.max(Math.abs(shadow.offsetX), Math.abs(shadow.offsetY))) * g.pxScale : 0);
  const region = { bounds: rotatedBounds(placed, reach + 2), canvasWidth, canvasHeight, createOffscreenCanvas };
  const homography = pinH
    ? drawWithHomography(ctx, pinH, region, place)
    : drawWithTransform3d(ctx, t3d, { ...region, pivot: pivotFor(t3d, placed) }, place);
  // The projection drawn with, for the editor's selection box to follow.
  return { ...g, homography };
}

// --- Stacking ------------------------------------------------------------------

/**
 * The draw order of the TEXT layer for one frame, bottom first — shared by
 * the preview's text canvas and the exporter's text-layer PNGs, so the two
 * stack identically:
 *
 *   manual captions          (kind 'caption' — in the preview only; the
 *                             exporter composites them as their own layer
 *                             beneath this one, which is the same order)
 *   images 'under-text'      above every caption, beneath every text element
 *   the cinematic interlude  which covers the frame, so it hides the above
 *   overlays
 *   images 'over-text'       on top of everything
 *
 * Images 'under-captions' are not here: they are their own layer beneath
 * the transcript's captions (the preview's images-under canvas; the
 * exporter's imagesUnder stream).
 *
 * @param {object[]} orderedText - The frame's text elements, already in
 *   shared/textElement.js's orderForCompositing order.
 * @param {object[]} images - The frame's active image layers, in list order.
 * @returns {{type:'text'|'image', item:object}[]}
 */
export function textLayerStack(orderedText, images) {
  const captions = orderedText.filter((el) => el.kind === 'caption');
  const rest = orderedText.filter((el) => el.kind !== 'caption');
  const at = (placement) => images.filter((img) => img.layer === placement).map((item) => ({ type: 'image', item }));
  return [
    ...captions.map((item) => ({ type: 'text', item })),
    ...at('under-text'),
    ...rest.map((item) => ({ type: 'text', item })),
    ...at('over-text')
  ];
}
