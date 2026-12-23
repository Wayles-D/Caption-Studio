/**
 * LAYOUTS (V2.9.52): for a stretch of the timeline the video moves into a
 * smaller place on the frame, as a rounded card, as one half of a split
 * screen, or as a small window in the corner, and moves back afterwards.
 *
 * A layout is a scene (shared/scene.js) with a `layout` on it: its background
 * is what fills the rest of the frame, its words an optional headline. Two
 * things happen, both worked out here, so the preview and the export agree:
 *   - the VIDEO is moved into the window. The layouts ride on the drawn video
 *     transform (`layouts`, attached by withScenePushes) as pushes and zooms
 *     do, so everything that follows the video (tracked effects, the person in
 *     front of a word, zooms) follows it here too, at full quality;
 *   - the scene is painted with a WINDOW cut out of it, where the video shows.
 *     The cut-out is what crops the video and rounds its corners.
 *
 * Everything is in % of the canvas, so one layout fits every shape and size.
 */
import { applyEasing } from './motion/easing.js';

/** `size`: the video's share of the frame, in %, with the range its slider offers. */
export const LAYOUT_TYPES = [
  { id: 'card', label: 'Card', description: 'Your video as a card in the middle.', size: { min: 50, max: 94, default: 78 }, corner: 8 },
  { id: 'headline', label: 'Headline', description: 'A card with room for a headline on top.', size: { min: 50, max: 94, default: 84 }, corner: 8 },
  { id: 'top', label: 'You on top', description: 'Split screen: you above, the background below.', size: { min: 30, max: 70, default: 50 }, corner: 0 },
  { id: 'bottom', label: 'You below', description: 'Split screen: the background above, you below.', size: { min: 30, max: 70, default: 50 }, corner: 0 },
  { id: 'left', label: 'You left', description: 'Split screen, side by side.', size: { min: 30, max: 70, default: 50 }, corner: 0 },
  { id: 'right', label: 'You right', description: 'Split screen, side by side.', size: { min: 30, max: 70, default: 50 }, corner: 0 },
  { id: 'corner', label: 'Corner', description: 'The background fills the frame, you in a small window.', size: { min: 20, max: 55, default: 34 }, corner: 14 }
];
const TYPES = new Map(LAYOUT_TYPES.map((t) => [t.id, t]));
export const LAYOUT_MOVE = { min: 0, max: 1.2, default: 0.5 };
/** A share of the shorter side, 0 square to 50 fully round. */
export const LAYOUT_CORNER = { min: 0, max: 50 };
/** A new layout's length on the timeline. */
export const LAYOUT_DURATION = 4;
export const LAYOUT_BACKGROUND = '#15161B';

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const num = (v, d) => (v !== null && v !== '' && Number.isFinite(Number(v)) ? Number(v) : d);
const lerp = (a, b, p) => a + (b - a) * p;

export const layoutType = (id) => TYPES.get(id) || null;
export const isSplitLayout = (type) => type === 'top' || type === 'bottom' || type === 'left' || type === 'right';

/** A layout made safe, or null when there is none. */
export function normalizeLayout(raw) {
  const type = TYPES.get(raw?.type);
  if (!type) return null;
  return {
    type: type.id,
    size: clamp(num(raw.size, type.size.default), type.size.min, type.size.max),
    corner: clamp(num(raw.corner, type.corner), LAYOUT_CORNER.min, LAYOUT_CORNER.max),
    // Which part of the video stays when it is cropped: 0 its top (or left), 100 its bottom (or right).
    focus: clamp(num(raw.focus, type.id === 'left' || type.id === 'right' ? 50 : 30), 0, 100),
    // How long it takes to move in and back out; 0 is a straight cut.
    in: clamp(num(raw.in, LAYOUT_MOVE.default), LAYOUT_MOVE.min, LAYOUT_MOVE.max),
    out: clamp(num(raw.out, LAYOUT_MOVE.default), LAYOUT_MOVE.min, LAYOUT_MOVE.max)
  };
}

const FULL = { x: 0, y: 0, w: 100, h: 100, corner: 0 };

/** Where the video sits once it has arrived: { x, y, w, h, corner }, % of the canvas. */
export function layoutWindow(layout) {
  const { type, size: s, corner } = layout;
  switch (type) {
    case 'headline': { const h = s * 0.82; return { x: (100 - s) / 2, y: 95 - h, w: s, h, corner }; }
    case 'top': return { x: 0, y: 0, w: 100, h: s, corner };
    case 'bottom': return { x: 0, y: 100 - s, w: 100, h: s, corner };
    case 'left': return { x: 0, y: 0, w: s, h: 100, corner };
    case 'right': return { x: 100 - s, y: 0, w: s, h: 100, corner };
    case 'corner': return { x: 95 - s, y: 4, w: s, h: s, corner };
    default: return { x: (100 - s) / 2, y: (100 - s) / 2, w: s, h: s, corner };
  }
}

/**
 * The layouts among `elements`, in order, never overlapping: [{ id, start,
 * end, layout, from, in, out }]. One that starts while another is on, or
 * exactly as it ends, takes over from it: the video goes straight from one
 * place to the next instead of filling the frame in between.
 */
export function layoutsOf(elements) {
  const out = [];
  (elements || [])
    .filter((el) => el?.kind === 'interlude' && el.enabled !== false && normalizeLayout(el.layout))
    .map((el) => ({ id: el.id, start: Number(el.start), end: Number(el.end), layout: normalizeLayout(el.layout) }))
    .filter((r) => r.end > r.start)
    .sort((a, b) => a.start - b.start)
    .forEach((r) => {
      const last = out[out.length - 1];
      const follows = !!last && last.end >= r.start - 1e-3;
      if (follows) { last.end = r.start; last.out = 0; }
      const span = r.end - r.start;
      let moveIn = Math.min(r.layout.in, span);
      let moveOut = Math.min(r.layout.out, span);
      if (moveIn + moveOut > span) { moveIn = Math.min(moveIn, span / 2); moveOut = Math.min(moveOut, span / 2); }
      out.push({ ...r, from: follows ? { ...layoutWindow(last.layout), focus: last.layout.focus } : null, in: moveIn, out: moveOut });
    });
  return out.filter((r) => r.end > r.start);
}

/** The layout on screen at `time`, or null. */
export const layoutAt = (layouts, time) => (layouts || []).find((r) => time >= r.start && time < r.end) || null;

/** The window at `time`: { x, y, w, h, corner, focus, shown }, or null when no layout is on. `shown` is 0 (the whole frame) to 1 (arrived). */
export function layoutWindowAt(layouts, time) {
  const r = layoutAt(layouts, time);
  if (!r) return null;
  const target = { ...layoutWindow(r.layout), focus: r.layout.focus };
  const between = (a, b, p) => Object.fromEntries(Object.keys(b).map((k) => [k, lerp(a[k], b[k], p)]));
  const full = { ...FULL, focus: r.layout.focus };
  if (r.out > 0 && time > r.end - r.out) {
    const p = applyEasing((r.end - time) / r.out, 'ease-in-out');
    return { ...between(full, target, p), shown: p };
  }
  if (r.in > 0 && time < r.start + r.in) {
    const p = applyEasing((time - r.start) / r.in, 'ease-in-out');
    return { ...between(r.from || full, target, p), shown: r.from ? 1 : p };
  }
  return { ...target, shown: 1 };
}

// A hair larger than the window once it is small, so no line of the canvas
// behind the video can show along the window's edge.
const OVERSCAN = 0.008;

/**
 * What the layouts do to the video at `time`: the whole frame scaled by
 * `scale` until it covers the window, then moved so the window shows the part
 * `focus` asks for. A video at x% from the canvas centre lands at
 * scale * x + dx. Null when no layout is on.
 */
export function layoutTransformAt(layouts, time) {
  const w = layoutWindowAt(layouts, time);
  if (!w) return null;
  const scale = (Math.max(w.w, w.h) / 100) * (1 + OVERSCAN * w.shown);
  const f = w.focus / 100;
  const along = (at, size) => {
    const spare = 100 * scale - size;
    // Only the crop follows the focus; the hair of overscan is shared by both sides.
    const hair = Math.min(spare, Math.max(w.w, w.h) * OVERSCAN * w.shown);
    return at - hair / 2 - (spare - hair) * f + 50 * scale - 50;
  };
  return { scale, dx: along(w.x, w.w), dy: along(w.y, w.h) };
}

const STEPS = 14;
/** The instants an exporter that joins samples with straight lines needs: each jump, and points along each move. */
export function layoutSampleTimes(layouts) {
  return (layouts || []).flatMap((r) => {
    const move = (from, length) => (length > 0 ? Array.from({ length: STEPS + 1 }, (_, i) => from + (length * i) / STEPS) : []);
    return [Math.max(0, r.start - 0.001), r.start, ...move(r.start, r.in), ...move(r.end - r.out, r.out), r.end - 0.001, r.end]
      .map((t) => Math.min(t, r.end));
  });
}

/** Where a layout moves: what the exporter draws frame by frame (between them its picture holds still). */
export function layoutMotionSpans(element) {
  const [r] = layoutsOf([element]);
  if (!r) return [];
  return [
    ...(r.in > 0 ? [{ start: r.start, end: r.start + r.in }] : []),
    ...(r.out > 0 ? [{ start: r.end - r.out, end: r.end }] : [])
  ];
}

/** The window as a rounded path, in canvas pixels. */
function traceWindow(ctx, w, W, H) {
  const x = (w.x / 100) * W; const y = (w.y / 100) * H;
  const width = (w.w / 100) * W; const height = (w.h / 100) * H;
  const r = Math.min(width, height) * (w.corner / 100);
  ctx.beginPath();
  if (r < 0.5) { ctx.rect(x, y, width, height); return; }
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + width, y, x + width, y + height, r);
  ctx.arcTo(x + width, y + height, x, y + height, r);
  ctx.arcTo(x, y + height, x, y, r);
  ctx.arcTo(x, y, x + width, y, r);
  ctx.closePath();
}

/** The part of the canvas a split's background fills: the other half, sliding in with the video's edge. The whole frame for the others. */
export function layoutBackgroundRect(layout, w) {
  const t = layoutWindow(layout);
  switch (layout.type) {
    case 'top': return { x: 0, y: w.y + w.h, w: 100, h: 100 - t.h };
    case 'bottom': return { x: 0, y: w.y - (100 - t.h), w: 100, h: 100 - t.h };
    case 'left': return { x: w.x + w.w, y: 0, w: 100 - t.w, h: 100 };
    case 'right': return { x: w.x - (100 - t.w), y: 0, w: 100 - t.w, h: 100 };
    default: return { x: 0, y: 0, w: 100, h: 100 };
  }
}

/**
 * Paints a layout's surroundings at `time` with the window left empty.
 * `paintBackground(ctx, width, height)` fills a box of that size at the
 * origin. Nothing is drawn when another layout has taken over.
 * @returns {boolean} whether this layout is the one on screen
 */
export function paintLayout(ctx, element, layouts, time, { canvasWidth: W, canvasHeight: H, createOffscreenCanvas }, paintBackground) {
  const r = layoutAt(layouts, time);
  if (!r || r.id !== element.id) return false;
  const w = layoutWindowAt(layouts, time);
  const off = createOffscreenCanvas(W, H);
  const c = off.getContext('2d');
  const fill = (b) => {
    // Whole pixels, a pixel generous, so the halves meet.
    const x0 = Math.floor((b.x / 100) * W); const y0 = Math.floor((b.y / 100) * H);
    const x1 = Math.ceil(((b.x + b.w) / 100) * W); const y1 = Math.ceil(((b.y + b.h) / 100) * H);
    c.save();
    c.translate(x0, y0);
    c.beginPath(); c.rect(0, 0, x1 - x0, y1 - y0); c.clip();
    paintBackground(c, x1 - x0, y1 - y0);
    c.restore();
  };
  // Taking over from another layout, a split's own half and the video do not
  // cover the frame between them until both have arrived.
  if (isSplitLayout(r.layout.type) && r.from && time < r.start + r.in) fill({ x: 0, y: 0, w: 100, h: 100 });
  fill(layoutBackgroundRect(r.layout, w));
  if (!isSplitLayout(r.layout.type)) {
    // The card's own soft shadow on what is behind it.
    c.save();
    c.shadowColor = `rgba(0,0,0,${(0.38 * w.shown).toFixed(3)})`;
    c.shadowBlur = Math.min(W, H) * 0.06;
    c.shadowOffsetY = Math.min(W, H) * 0.015;
    c.fillStyle = '#000000';
    traceWindow(c, w, W, H);
    c.fill();
    c.restore();
  }
  c.save();
  c.globalCompositeOperation = 'destination-out';
  c.fillStyle = '#000000';
  traceWindow(c, w, W, H);
  c.fill();
  c.restore();
  ctx.drawImage(off, 0, 0);
  return true;
}

/** Keeps only what is inside the window: the person drawn again in front of a word is still inside the video's card. */
export function clipToLayout(ctx, layouts, time, W, H) {
  const w = layoutWindowAt(layouts, time);
  if (!w) return;
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.globalCompositeOperation = 'destination-in';
  ctx.fillStyle = '#000000';
  traceWindow(ctx, w, W, H);
  ctx.fill();
  ctx.restore();
}
