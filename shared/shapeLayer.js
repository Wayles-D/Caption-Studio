import { ANNOTATION_KINDS, ANNOTATION_LABELS, DEFAULT_DRAW_SECONDS, DRAW_DIRECTIONS, DEFAULT_LINE_STYLE, isLineStyle, isAnnotationKind, drawAnnotation, drawProgress } from './annotationStrokes.js';
/**
 * SHAPE LAYERS — a generated shape (no file behind it) placed over the video
 * for a span of the timeline. The model, its geometry, and the ONE function
 * that draws it, shared by the live preview and the exporter — the same
 * arrangement as image layers (shared/imageLayer.js).
 *
 *   IDENTITY    id, kind: 'rectangle' | 'rounded' | 'ellipse' | 'line' | 'arrow' | 'pill',
 *               and the SHAPE LIBRARY (V2.8.6): square, triangle, diamond,
 *               pentagon … decagon, star, heart, parallelogram, chevron,
 *               cross, speech bubble — every polygon with rounded or sharp
 *               corners (cornerRadius)
 *   TIMELINE    start, end, enabled
 *   GEOMETRY    transform: centre (x, y — % of the frame), width and height
 *               (both % of the frame's WIDTH, so a square stays square at
 *               any frame size), scale, rotation, opacity
 *               — a line's length is its width and its thickness its height;
 *               an arrow's head is as tall as its height
 *   APPEARANCE  fill (colour, on/off; or, V2.8.6, a PICTURE cover-fitted into
 *               the outline, or an ICON on the colour), border (inside the edge),
 *               each colour with its tone (V2.9.30: opacity, darker / lighter —
 *               shared/glass.js), glass (the fill as frosted glass), cornerRadius
 *               (% of the shorter side — a rounded rectangle's; a pill is
 *               always fully round), shadow (cast from the shape itself)
 *   STACKING    its place in the one layer stack (shared/visualLayers.js)
 *   MOTION      a motion list (shared/motion), over the shape's OWN [start, end)
 *
 * Every field describes the shape AT REST; motion is applied on top at draw
 * time and never written back.
 */
import { createClipId } from './audioTimeline.js';
import { layerKeyframesField, layerAtTime, layerKeyframeSpans } from './layerKeyframes.js';
import { fadeFactor, fadeSpans, normalizeFade } from './adjust.js';
import { keywordIconPaths, isKeywordIcon } from './motion/keywordIcons.js';
import { normalizeMotionList, evaluateMotions, motionActiveSpans } from './motion/motion.js';
import { applyMotionToCanvas } from './motion/canvas.js';
import { normalizeTone, toneColour, glassField, hasGlass, finishGlass } from './glass.js';

// THE SHAPE LIBRARY (V2.8.6): outlines built from their corner points, so
// every one takes rounded or sharp corners.
export const LIBRARY_KINDS = ['square', 'triangle', 'diamond', 'pentagon', 'hexagon', 'heptagon', 'octagon', 'decagon', 'star', 'heart', 'parallelogram', 'chevron', 'cross', 'speech'];
export const SHAPE_KINDS = ['rectangle', 'rounded', 'ellipse', 'line', 'arrow', 'pill', ...LIBRARY_KINDS, ...ANNOTATION_KINDS];
export const SHAPE_LABELS = {
  rectangle: 'Rectangle', rounded: 'Rounded rectangle', ellipse: 'Ellipse', line: 'Line', arrow: 'Arrow', pill: 'Pill',
  square: 'Square', triangle: 'Triangle', diamond: 'Diamond', pentagon: 'Pentagon', hexagon: 'Hexagon', heptagon: 'Heptagon',
  octagon: 'Octagon', decagon: 'Decagon', star: 'Star', heart: 'Heart', parallelogram: 'Parallelogram', chevron: 'Chevron',
  cross: 'Cross', speech: 'Speech bubble',
  ...ANNOTATION_LABELS
};
/** Kinds whose corners can be rounded (cornerRadius): the rectangles and the library's polygons. */
export const ROUNDABLE_KINDS = ['rectangle', 'rounded', 'square', 'triangle', 'diamond', 'pentagon', 'hexagon', 'heptagon', 'octagon', 'decagon', 'star', 'parallelogram', 'chevron', 'cross', 'speech'];
/** What fills a shape: its colour, a picture, or an icon on its colour. */
export const SHAPE_FILL_KINDS = ['colour', 'image', 'icon'];
export const DEFAULT_SHAPE_DURATION = 3;
import { resolveTransform3d, drawWithTransform3d, drawWithHomography, pivotFor, rotatedBounds, transform3dField } from './transform3d.js';
import { pinField, pinHomographyAt, pinSpans } from './objects/pin.js';

const MIN_SHAPE_DURATION = 0.1;
const AUTHORED_FRAME_WIDTH = 330;

// Motion offsets are in object units: a fifth of the shape's shorter side, as
// for an image — but never less than a fortieth of the frame, so a thin line
// still slides a visible distance.
const SHAPE_MOTION_UNIT = 0.2;

/** A sensible starting size per kind (% of the frame width). */
const DEFAULT_SIZE = {
  rectangle: { width: 50, height: 30 },
  rounded: { width: 50, height: 30 },
  ellipse: { width: 40, height: 40 },
  line: { width: 50, height: 2 },
  arrow: { width: 45, height: 12 },
  pill: { width: 50, height: 14 },
  // Hand-drawn annotations: a circle round something, a line under it, an
  // arrow at it (shared/annotationStrokes.js).
  square: { width: 34, height: 34 },
  triangle: { width: 36, height: 32 },
  diamond: { width: 34, height: 34 },
  pentagon: { width: 36, height: 36 },
  hexagon: { width: 36, height: 34 },
  heptagon: { width: 36, height: 36 },
  octagon: { width: 36, height: 36 },
  decagon: { width: 36, height: 36 },
  star: { width: 38, height: 36 },
  heart: { width: 36, height: 32 },
  parallelogram: { width: 46, height: 26 },
  chevron: { width: 40, height: 26 },
  cross: { width: 32, height: 32 },
  speech: { width: 44, height: 32 },
  'circle-annotation': { width: 34, height: 26 },
  'underline-annotation': { width: 40, height: 8 },
  'arrow-annotation': { width: 30, height: 24 }
};

const HEX = /^#[0-9a-fA-F]{6}$/;
const finite = (v, fallback) => (Number.isFinite(Number(v)) ? Number(v) : fallback);
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const color = (v, fallback) => (typeof v === 'string' && HEX.test(v) ? v.toUpperCase() : fallback);

/** A complete, safe shape layer — or null if it is not one of the kinds. */
export function normalizeShapeLayer(raw) {
  if (!raw || typeof raw !== 'object' || !SHAPE_KINDS.includes(raw.kind)) return null;
  const kind = raw.kind;
  const start = Math.max(0, finite(raw.start, 0));
  const end = Math.max(start + MIN_SHAPE_DURATION, finite(raw.end, start + DEFAULT_SHAPE_DURATION));
  const size = DEFAULT_SIZE[kind];
  const t = raw.transform || {};
  const a = raw.appearance || {};
  // An annotation IS its stroke: the pen on, nothing filled behind it.
  const pen = isAnnotationKind(kind);
  const fill = { enabled: !pen, color: '#FFFFFF', ...(a.fill || {}) };
  const fillKind = SHAPE_FILL_KINDS.includes(fill.kind) ? fill.kind : 'colour';
  const border = { enabled: pen, width: pen ? 8 : 4, color: pen ? '#FF3B30' : '#000000', ...(a.border || {}) };
  const shadow = { enabled: false, blur: 12, offsetX: 0, offsetY: 6, color: '#000000', opacity: 50, ...(a.shadow || {}) };
  return {
    id: typeof raw.id === 'string' && raw.id ? raw.id : createClipId('shp'),
    kind,
    start,
    end,
    enabled: raw.enabled !== false,
    transform: {
      x: finite(t.x, 50),
      y: finite(t.y, 50),
      width: clamp(finite(t.width, size.width), 0.5, 400),
      height: clamp(finite(t.height, size.height), 0.2, 400),
      scale: clamp(finite(t.scale, 1), 0.05, 20),
      rotation: finite(t.rotation, 0),
      opacity: clamp(finite(t.opacity, 100), 0, 100)
    },
    appearance: {
      fill: {
        enabled: fill.enabled !== false,
        color: color(fill.color, '#FFFFFF'),
        ...normalizeTone(fill),
        // A picture (an image asset, as image layers use) or an icon
        // (shared/motion/keywordIcons.js) — absent on a plain colour fill.
        ...(fillKind === 'image' && typeof fill.assetId === 'string' && fill.assetId
          ? {
            kind: 'image', assetId: fill.assetId, naturalWidth: Math.max(1, finite(fill.naturalWidth, 1)), naturalHeight: Math.max(1, finite(fill.naturalHeight, 1)),
            // Where the picture sits in the shape (V2.9.18): filling it (cut to
            // the shape) or fitting whole inside it, zoomed, moved and turned.
            fit: fill.fit === 'fit' ? 'fit' : 'fill',
            zoom: clamp(finite(fill.zoom, 1), PICTURE_ZOOM_MIN, PICTURE_ZOOM_MAX),
            panX: clamp(finite(fill.panX, 0), -PICTURE_PAN_MAX, PICTURE_PAN_MAX),
            panY: clamp(finite(fill.panY, 0), -PICTURE_PAN_MAX, PICTURE_PAN_MAX),
            rotation: clamp(finite(fill.rotation, 0), -180, 180)
          }
          : fillKind === 'icon' && isKeywordIcon(fill.icon)
            ? { kind: 'icon', icon: fill.icon, iconColor: color(fill.iconColor, '#111114') }
            : {})
      },
      border: { enabled: !!border.enabled, width: clamp(finite(border.width, 4), 0, 60), color: color(border.color, '#000000'), ...normalizeTone(border) },
      // How long a hand-drawn annotation takes to draw itself on, and which
      // way round the hand goes (clockwise / anticlockwise, or which end a
      // line starts from).
      drawSeconds: clamp(finite(a.drawSeconds, DEFAULT_DRAW_SECONDS), 0, 5),
      drawDirection: DRAW_DIRECTIONS.includes(a.drawDirection) ? a.drawDirection : 'forward',
      // Straight (a ruler's line) or hand-drawn (a marker's wobble) — V2.6.6.
      lineStyle: isLineStyle(a.lineStyle) ? a.lineStyle : DEFAULT_LINE_STYLE,
      cornerRadius: clamp(finite(a.cornerRadius, kind === 'rounded' ? 20 : 0), 0, 50),
      shadow: {
        enabled: !!shadow.enabled,
        blur: clamp(finite(shadow.blur, 12), 0, 100),
        offsetX: clamp(finite(shadow.offsetX, 0), -200, 200),
        offsetY: clamp(finite(shadow.offsetY, 6), -200, 200),
        color: color(shadow.color, '#000000'),
        opacity: clamp(finite(shadow.opacity, 50), 0, 100)
      }
    },
    motions: normalizeMotionList(raw.motions),
    // V2.9.27: its fades — absent until set.
    ...(normalizeFade(raw.fadeIn) > 0 ? { fadeIn: normalizeFade(raw.fadeIn) } : {}),
    ...(normalizeFade(raw.fadeOut) > 0 ? { fadeOut: normalizeFade(raw.fadeOut) } : {}),
    // V2.9.0: its keyframes (shared/layerKeyframes.js) — times from its own start.
    ...layerKeyframesField(raw.keyframes),
    // Where its own animation clock starts (its entrance), when that is not
    // its start: the later half of a split keeps the original's, so it
    // continues the entrance instead of replaying it (splitClip.js).
    ...(Number.isFinite(raw.timeOrigin) ? { timeOrigin: raw.timeOrigin } : {}),
    // V2.4.0: its place in simulated 3D space (shared/transform3d.js) — absent
    // on a shape that never used it, so older projects keep their shape.
    ...transform3dField(raw.transform3d),
    // Pinned into a tracked surface (V2.9.70, ./objects/pin.js).
    ...pinField(raw.pin),
    // V2.9.30: its fill as glass — never on a hand-drawn stroke.
    ...(pen ? {} : glassField(raw.glass))
  };
}

/** A list of shapes — from the array itself or its JSON string form. */
export function normalizeShapeLayerList(raw) {
  let list = raw;
  if (typeof raw === 'string') {
    try { list = JSON.parse(raw); } catch { list = []; }
  }
  return (Array.isArray(list) ? list : []).map(normalizeShapeLayer).filter(Boolean);
}

/** A new shape of a kind: a fresh id, its kind's starting size, centred. */
export function createShapeLayer({ kind = 'rectangle', start = 0, duration = DEFAULT_SHAPE_DURATION, ...rest } = {}) {
  return normalizeShapeLayer({ ...rest, id: createClipId('shp'), kind, start, end: start + duration });
}

export function isShapeLayerActive(shape, time) {
  return !!shape && shape.enabled !== false && time >= shape.start && time < shape.end;
}

export function getShapeLayerBoundaryTimes(shapes) {
  const times = [];
  (shapes || []).forEach((s) => { if (s.enabled !== false) times.push(s.start, s.end); });
  return times;
}

/** Where the shape's motions move it — what the exporter samples densely. */
export function shapeLayerMotionSpans(shape) {
  // Its motions, and wherever its keyframes move it (V2.9.0).
  const spans = [...motionActiveSpans(shape.motions, shape), ...layerKeyframeSpans(shape), ...pinSpans(shape), ...fadeSpans(shape.start, shape.end, shape.fadeIn, shape.fadeOut).map(([start, end]) => ({ start, end }))];
  // A HAND-DRAWN ANNOTATION animates without a motion: it draws itself on
  // over its first moments. The exporter samples densely only where a shape
  // MOVES, so without this its whole clip would be one frozen frame taken at
  // its start — where none of the stroke exists yet, i.e. nothing at all.
  if (isAnnotationKind(shape.kind)) {
    const seconds = shape.appearance?.drawSeconds ?? DEFAULT_DRAW_SECONDS;
    if (seconds > 0) spans.push({ start: shape.start, end: Math.min(shape.end, shape.start + seconds) });
  }
  return spans;
}

/** The shape AT REST on a canvas of this size, in canvas px (also the box the selection handles wrap). */
export function resolveShapeGeometry(shape, canvasWidth, canvasHeight) {
  const { transform } = shape;
  return {
    centerX: canvasWidth * (transform.x / 100),
    centerY: canvasHeight * (transform.y / 100),
    width: canvasWidth * (transform.width / 100) * transform.scale,
    height: canvasWidth * (transform.height / 100) * transform.scale,
    rotationDeg: transform.rotation,
    pxScale: canvasWidth / AUTHORED_FRAME_WIDTH
  };
}

/** A regular n-sided polygon in the box, a point (or, with an even count, a flat edge) at the top. */
function regular(n, w, h) {
  const start = -Math.PI / 2 + (n % 2 === 0 ? Math.PI / n : 0);
  return Array.from({ length: n }, (_, i) => {
    const a = start + (i * 2 * Math.PI) / n;
    return [w / 2 + (w / 2) * Math.cos(a), h / 2 + (h / 2) * Math.sin(a)];
  });
}

/** The corner points of a library polygon, in the box [0, w] × [0, h]. */
export function libraryPoints(kind, w, h) {
  switch (kind) {
    case 'triangle': return [[w / 2, 0], [w, h], [0, h]];
    case 'diamond': return [[w / 2, 0], [w, h / 2], [w / 2, h], [0, h / 2]];
    case 'pentagon': return regular(5, w, h);
    case 'hexagon': return regular(6, w, h);
    case 'heptagon': return regular(7, w, h);
    case 'octagon': return regular(8, w, h);
    case 'decagon': return regular(10, w, h);
    case 'star': {
      const pts = [];
      for (let i = 0; i < 10; i++) {
        const a = -Math.PI / 2 + (i * Math.PI) / 5;
        const k = i % 2 ? 0.42 : 1;
        pts.push([w / 2 + (w / 2) * k * Math.cos(a), h / 2 + (h / 2) * k * Math.sin(a)]);
      }
      return pts;
    }
    case 'parallelogram': return [[w * 0.22, 0], [w, 0], [w * 0.78, h], [0, h]];
    case 'chevron': return [[0, 0], [w * 0.72, 0], [w, h / 2], [w * 0.72, h], [0, h], [w * 0.28, h / 2]];
    case 'cross': {
      const a = w / 3; const b = h / 3;
      return [[a, 0], [2 * a, 0], [2 * a, b], [w, b], [w, 2 * b], [2 * a, 2 * b], [2 * a, h], [a, h], [a, 2 * b], [0, 2 * b], [0, b], [a, b]];
    }
    case 'speech': {
      const body = h * 0.8;
      return [[0, 0], [w, 0], [w, body], [w * 0.42, body], [w * 0.22, h], [w * 0.26, body], [0, body]];
    }
    default: return null;
  }
}

/**
 * A polygon with every corner rounded by up to `radius` px — each corner's
 * arc kept within half of its two edges, so a sharp point rounds as far as
 * it can and no further. Radius 0: sharp corners.
 */
function roundedPolygonPath(ctx, pts, radius) {
  const n = pts.length;
  if (!radius) {
    pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
    ctx.closePath();
    return;
  }
  const corner = (i) => {
    const [px, py] = pts[(i - 1 + n) % n]; const [x, y] = pts[i]; const [nx, ny] = pts[(i + 1) % n];
    const l1 = Math.hypot(px - x, py - y); const l2 = Math.hypot(nx - x, ny - y);
    const angle = Math.acos(Math.max(-1, Math.min(1, ((px - x) * (nx - x) + (py - y) * (ny - y)) / (l1 * l2 || 1))));
    const reach = Math.min(l1, l2) / 2;
    return Math.max(0, Math.min(radius, reach * Math.tan(angle / 2)));
  };
  const [lx, ly] = pts[n - 1]; const [fx, fy] = pts[0];
  ctx.moveTo((lx + fx) / 2, (ly + fy) / 2);
  for (let i = 0; i < n; i++) {
    const [x, y] = pts[i]; const [nx, ny] = pts[(i + 1) % n];
    ctx.arcTo(x, y, nx, ny, corner(i));
  }
  ctx.closePath();
}

function heartPath(ctx, w, h) {
  ctx.moveTo(w / 2, h * 0.28);
  ctx.bezierCurveTo(w * 0.5, h * 0.1, w * 0.12, -h * 0.02, w * 0.03, h * 0.28);
  ctx.bezierCurveTo(-w * 0.05, h * 0.55, w * 0.3, h * 0.75, w / 2, h);
  ctx.bezierCurveTo(w * 0.7, h * 0.75, w * 1.05, h * 0.55, w * 0.97, h * 0.28);
  ctx.bezierCurveTo(w * 0.88, -h * 0.02, w * 0.5, h * 0.1, w / 2, h * 0.28);
  ctx.closePath();
}

/** The outline of a shape of this kind, filling [0, w] × [0, h]. */
function shapePath(ctx, kind, w, h, cornerRadiusPct) {
  ctx.beginPath();
  if (kind === 'heart') {
    heartPath(ctx, w, h);
    return;
  }
  const points = libraryPoints(kind, w, h);
  if (points) {
    roundedPolygonPath(ctx, points, (Math.min(w, h) * cornerRadiusPct) / 100);
    return;
  }
  if (kind === 'ellipse') {
    ctx.ellipse(w / 2, h / 2, w / 2, h / 2, 0, 0, Math.PI * 2);
    ctx.closePath();
    return;
  }
  if (kind === 'arrow') {
    // A shaft and a triangular head, both inside the box: the head as tall as
    // the box and at most 40% of its length; the shaft a third as thick.
    const head = Math.min(w * 0.4, h * 1.1);
    const shaft = h / 3;
    ctx.moveTo(0, (h - shaft) / 2);
    ctx.lineTo(w - head, (h - shaft) / 2);
    ctx.lineTo(w - head, 0);
    ctx.lineTo(w, h / 2);
    ctx.lineTo(w - head, h);
    ctx.lineTo(w - head, (h + shaft) / 2);
    ctx.lineTo(0, (h + shaft) / 2);
    ctx.closePath();
    return;
  }
  const r = kind === 'pill' || kind === 'line'
    ? Math.min(w, h) / 2
    : kind === 'rounded' || kind === 'rectangle' || kind === 'square' ? (Math.min(w, h) * cornerRadiusPct) / 100 : 0;
  const radius = Math.max(0, Math.min(r, w / 2, h / 2));
  if (!radius) {
    ctx.rect(0, 0, w, h);
    return;
  }
  ctx.moveTo(radius, 0);
  ctx.lineTo(w - radius, 0);
  ctx.arcTo(w, 0, w, radius, radius);
  ctx.lineTo(w, h - radius);
  ctx.arcTo(w, h, w - radius, h, radius);
  ctx.lineTo(radius, h);
  ctx.arcTo(0, h, 0, h - radius, radius);
  ctx.lineTo(0, radius);
  ctx.arcTo(0, 0, radius, 0, radius);
  ctx.closePath();
}

function hexToRgba(hex, alpha) {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${alpha})`;
}

/**
 * Draws one shape layer at `time` onto `ctx` (a browser canvas or the
 * exporter's @napi-rs/canvas — only the shared 2D API). The shape is
 * composed on its own (fill, then the border inside its edge), then placed:
 * its resting transform with the motion delta on top, its shadow cast from
 * the composed shape. The same steps image layers take.
 *
 * @returns {object} The shape's resting geometry (see resolveShapeGeometry).
 */
// A picture inside a shape (V2.9.18): how far it can zoom in, and move (as a
// share of the shape's own width/height, in % either way from the centre).
export const PICTURE_ZOOM_MIN = 1;
export const PICTURE_ZOOM_MAX = 5;
export const PICTURE_PAN_MAX = 100;

/**
 * Draws a shape's picture into the box [0, w] × [0, h] (already clipped to the
 * shape): filling it (cropped, never stretched) or fitting whole inside it,
 * then zoomed, moved and turned about the shape's centre as set.
 */
function drawPictureFill(o, picture, fill, w, h) {
  const nw = fill.naturalWidth; const nh = fill.naturalHeight;
  const base = fill.fit === 'fit' ? Math.min(w / nw, h / nh) : Math.max(w / nw, h / nh);
  const scale = base * (fill.zoom || 1);
  const dw = nw * scale; const dh = nh * scale;
  o.save();
  o.translate(w / 2 + ((fill.panX || 0) / 100) * w, h / 2 + ((fill.panY || 0) / 100) * h);
  if (fill.rotation) o.rotate((fill.rotation * Math.PI) / 180);
  o.drawImage(picture, -dw / 2, -dh / 2, dw, dh);
  o.restore();
}

/** An icon centred in the box, stroked like Lucide's, in `colour`. */
function drawIconFill(o, name, w, h, colour) {
  if (typeof globalThis.Path2D !== 'function') return;
  const size = Math.min(w, h) * 0.56;
  o.save();
  o.translate(w / 2, h / 2);
  o.scale(size / 24, size / 24);
  o.translate(-12, -12);
  o.strokeStyle = colour; o.lineWidth = 2; o.lineCap = 'round'; o.lineJoin = 'round';
  keywordIconPaths(name).forEach((d) => o.stroke(new globalThis.Path2D(d)));
  o.restore();
}

/**
 * Draws a shape at `time`. With `mask`, draws only its glass fill's outline
 * in white — the blur's mask (shared/glass.js) — placed exactly as the shape is.
 */
export function drawShapeLayer(ctx, keyframedShape, { canvasWidth, canvasHeight, time, createOffscreenCanvas, getPicture = null, mask = false }) {
  // As it looks at this moment of its keyframes (V2.9.0) — preview and export alike.
  const shape = layerAtTime(keyframedShape, time);
  const g = resolveShapeGeometry(shape, canvasWidth, canvasHeight);
  if (!createOffscreenCanvas || g.width < 0.5 || g.height < 0.2) return g;
  const motion = evaluateMotions(shape.motions, time, shape);
  // Its fade in and out (V2.9.27) on top of its opacity and motion.
  const alpha = (shape.transform.opacity / 100) * motion.opacity * fadeFactor(time, shape.start, shape.end, shape.fadeIn, shape.fadeOut);
  if (alpha <= 0) return g;

  const { appearance, kind } = shape;
  const off = createOffscreenCanvas(Math.max(1, Math.ceil(g.width)), Math.max(1, Math.ceil(g.height)));
  const o = off.getContext('2d');
  // A HAND-DRAWN ANNOTATION is a stroke that draws itself on, not a filled
  // outline: no clip, no fill, and only as much of it as exists yet
  // (shared/annotationStrokes.js).
  if (mask) {
    if (!hasGlass(shape) || !appearance.fill.enabled) return g;
    o.fillStyle = '#FFFFFF';
    shapePath(o, kind, g.width, g.height, appearance.cornerRadius);
    o.fill();
  } else if (isAnnotationKind(kind)) {
    const progress = drawProgress(shape, time, appearance.drawSeconds);
    if (progress > 0) {
      drawAnnotation(o, {
        kind,
        width: g.width,
        height: g.height,
        seed: shape.id,
        progress,
        direction: appearance.drawDirection,
        lineStyle: appearance.lineStyle,
        // The stroke is the thing here, so it takes the border's colour and
        // width when the border is on, and the fill's colour when it is not —
        // whichever the user has been setting.
        colour: appearance.border.enabled ? toneColour(appearance.border.color, appearance.border) : toneColour(appearance.fill.color, appearance.fill),
        lineWidth: Math.max(1, (appearance.border.enabled ? appearance.border.width : 6) * g.pxScale * shape.transform.scale)
      });
    }
  } else {
  o.save();
  shapePath(o, kind, g.width, g.height, appearance.cornerRadius);
  o.clip();
  if (appearance.fill.enabled) {
    const { fill } = appearance;
    // A picture fill whose picture is not decoded yet shows the colour meanwhile.
    const picture = fill.kind === 'image' && getPicture ? getPicture(fill.assetId) : null;
    // Fit leaves the shape's colour around the picture; Fill covers it.
    if (!picture || fill.fit === 'fit') {
      o.fillStyle = toneColour(fill.color, fill);
      o.fillRect(0, 0, g.width, g.height);
    }
    if (picture) drawPictureFill(o, picture, fill, g.width, g.height);
    // Glass (V2.9.30): the colour above is its tint over the blurred video;
    // its sheen and light edge go on top.
    if (hasGlass(shape)) {
      shapePath(o, kind, g.width, g.height, appearance.cornerRadius);
      finishGlass(o, { y: 0, h: g.height }, g.pxScale * shape.transform.scale);
    }
    if (fill.kind === 'icon') drawIconFill(o, fill.icon, g.width, g.height, fill.iconColor);
  }
  // Inside the edge: a stroke centred on the clipped outline, outer half clipped away.
  if (appearance.border.enabled && appearance.border.width > 0) {
    o.lineWidth = appearance.border.width * g.pxScale * shape.transform.scale * 2;
    o.strokeStyle = toneColour(appearance.border.color, appearance.border);
    o.lineJoin = 'round';
    shapePath(o, kind, g.width, g.height, appearance.cornerRadius);
    o.stroke();
  }
  o.restore();
  }

  const unit = Math.max(Math.min(g.width, g.height), canvasWidth / 40) * SHAPE_MOTION_UNIT;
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
    if (castsShadow) {
      c.shadowColor = hexToRgba(shadow.color, shadow.opacity / 100);
      c.shadowBlur = shadow.blur * g.pxScale;
      c.shadowOffsetX = shadow.offsetX * g.pxScale;
      c.shadowOffsetY = shadow.offsetY * g.pxScale;
    }
    c.drawImage(off, -g.width / 2, -g.height / 2);
    c.restore();
  };
  // In 3D (V2.4.0): the same flat placement, projected about its pivot — as
  // an image layer does (shared/transform3d.js). Without 3D, drawn as always.
  // Pinned into a tracked surface (V2.9.70), in place of any 3D.
  const pinH = pinHomographyAt(shape.pin, time, g, canvasWidth, canvasHeight);
  const t3d = pinH ? null : resolveTransform3d(shape.transform3d, { motion });
  if (!t3d && !pinH) {
    place(ctx);
    return g;
  }
  const placed = { centerX: g.centerX + motion.offsetX * unit, centerY: g.centerY + motion.offsetY * unit, width: g.width * motion.scale, height: g.height * motion.scale, rotationDeg: rotation };
  const reach = castsShadow ? (shadow.blur * 2 + Math.max(Math.abs(shadow.offsetX), Math.abs(shadow.offsetY))) * g.pxScale : 0;
  const region = { bounds: rotatedBounds(placed, reach + 2), canvasWidth, canvasHeight, createOffscreenCanvas };
  const homography = pinH
    ? drawWithHomography(ctx, pinH, region, place)
    : drawWithTransform3d(ctx, t3d, { ...region, pivot: pivotFor(t3d, placed) }, place);
  // The projection drawn with, for the editor's selection box to follow.
  return { ...g, homography };
}

/**
 * A kind's outline as an SVG path in a 24×24 box — the panels' little picture
 * of each shape, from the same corner points the renderer uses.
 */
export function shapeOutlineSvg(kind) {
  const W = 20; const H = 20; const o = 2;
  const pts = libraryPoints(kind, W, H);
  if (pts) return pts.map(([x, y], i) => `${i ? 'L' : 'M'}${(x + o).toFixed(2)} ${(y + o).toFixed(2)}`).join('') + 'Z';
  switch (kind) {
    case 'ellipse': return 'M2 12a10 10 0 1 0 20 0a10 10 0 1 0 -20 0Z';
    case 'pill': return 'M7 7h10a5 5 0 0 1 0 10h-10a5 5 0 0 1 0 -10Z';
    case 'rounded': return 'M6 4h12a4 4 0 0 1 4 4v8a4 4 0 0 1 -4 4h-12a4 4 0 0 1 -4 -4v-8a4 4 0 0 1 4 -4Z';
    case 'rectangle': return 'M2 5h20v14h-20Z';
    case 'line': return 'M2 12h20';
    case 'arrow': return 'M2 12h16M14 7l6 5-6 5';
    case 'heart': return 'M12 7c0-3-5-4.5-7.5-1.5c-3 3.5 2.5 8.5 7.5 13c5-4.5 10.5-9.5 7.5-13C17 2.5 12 4 12 7Z';
    case 'circle-annotation': return 'M4 13c0-5 5-8 9-8s8 3 7 7-6 6-10 6-6-2-6-5';
    case 'underline-annotation': return 'M3 15c4-2 12-2 18 0';
    case 'arrow-annotation': return 'M4 19c4-1 9-5 12-11M12 7l4 1 0 4';
    default: return 'M2 2h20v20h-20Z';
  }
}
