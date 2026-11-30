/**
 * KEYWORD MARKS (V2.6.4) — lines and shapes that DRAW THEMSELVES onto a
 * caption's keywords as they are said: an underline struck under the word
 * (or a line struck through it, V2.8.3), a
 * circle looped round it, an arrow pointing at it, a highlighter bar wiping
 * behind it, a box drawn about it. The motion-graphics move every editor
 * makes by hand, timed here by the transcript.
 *
 * Underline, circle and arrow are the annotation strokes shapes already use
 * (../annotationStrokes.js): straight by default, or hand-drawn — wobbling
 * like a marker, the same way every time it is drawn (seeded by the word's
 * place in the transcript) — so the preview and the export cannot disagree.
 * Line style and thickness are the creator's (V2.6.6).
 *
 * A mark is drawn by the caption renderer (../captionGraphics.js) inside the
 * word's own transform, so it moves with the word's motion; it is laid out
 * from the word's resting box, so it never pushes text about.
 */
import { drawAnnotation, strokePartialPolyline, isLineStyle, DEFAULT_LINE_STYLE } from '../annotationStrokes.js';
import { applyEasing } from './easing.js';

const MARKS = [
  { id: 'none', label: 'None', description: 'Keywords keep their highlight only.' },
  { id: 'underline', label: 'Underline', description: 'A line strikes under each keyword as it is said.' },
  // V2.8.3: "not this one" — a line through the word. Never picked by
  // auto-motion (crossing a word out changes what it says).
  { id: 'strike', label: 'Strike-through', description: 'A line crosses out each keyword as it is said.' },
  { id: 'circle', label: 'Circle', description: 'A circle draws itself around each keyword.' },
  { id: 'highlight', label: 'Highlighter', description: 'A highlighter bar wipes in behind each keyword.' },
  { id: 'box', label: 'Box', description: 'A box draws itself around each keyword.' },
  { id: 'arrow', label: 'Arrow', description: 'An arrow swoops in to point at each keyword.' }
];

/** The marks, in gallery order: { id, label, description }. */
export const KEYWORD_MARKS = MARKS.map(({ id, label, description }) => ({ id, label, description }));

/** The colours a mark may take, first the default (a marker yellow). */
export const KEYWORD_MARK_COLOURS = ['#FFD43B', '#FF4D4F', '#FFFFFF', '#4DA3FF', '#3DDC84'];

/** How thick a mark's line is, as a share of the font size (V2.6.6). */
export const KEYWORD_MARK_THICKNESSES = [
  { id: 'thin', label: 'Thin', share: 0.055 },
  { id: 'medium', label: 'Medium', share: 0.085 },
  { id: 'bold', label: 'Bold', share: 0.13 }
];

const MARK_IDS = new Set(MARKS.map((m) => m.id));
const isMark = (id) => !!id && id !== 'none' && MARK_IDS.has(id);

// How long a mark takes to draw itself on, from the moment its word is said.
export const MARK_DRAW_SECONDS = 0.45;

/** Whether this params bag puts a mark on keywords. */
export function hasKeywordMark(params) {
  return isMark(params?.keywordMark);
}

/** Whether a mark draws BEHIND its word's text (a highlighter) rather than over it. */
export function keywordMarkIsBehind(params) {
  return params?.keywordMark === 'highlight';
}

/** How much of the mark exists at `time` (0 before its word is said, 1 once drawn). */
export function keywordMarkProgress(word, time) {
  if (!word || time < word.start) return 0;
  return Math.min(1, (time - word.start) / MARK_DRAW_SECONDS);
}

/** Where marks are drawing themselves on in a caption — what the exporter samples densely. */
export function keywordMarkSpans(params, phrase) {
  if (!hasKeywordMark(params) || !phrase?.words?.length) return [];
  return phrase.words
    .filter((w) => w.isKeyword)
    .map((w) => ({ start: w.start, end: Math.min(phrase.end, w.start + MARK_DRAW_SECONDS) }))
    .filter((s) => s.end > s.start);
}

const colourOf = (params) => (KEYWORD_MARK_COLOURS.includes(params?.keywordMarkColor) ? params.keywordMarkColor : KEYWORD_MARK_COLOURS[0]);

/** `hex` at `alpha` as an rgba() string. */
function withAlpha(hex, alpha) {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${alpha})`;
}

/**
 * Draws a keyword's mark as far as `progress`. `box` is the word's resting
 * box ({ x, y, width, height } — its line's height), `baselineY` its
 * baseline, `fontSizePx` the unit every mark is sized by, `seed` what keeps
 * its hand the same every frame.
 */
export function drawKeywordMark(ctx, params, { box, baselineY, fontSizePx, seed, progress }) {
  const mark = params?.keywordMark;
  if (!isMark(mark) || progress <= 0) return;
  const colour = colourOf(params);
  const fs = fontSizePx;
  // Straight (the default) or hand-drawn, and how thick — the creator's choice (V2.6.6).
  const lineStyle = isLineStyle(params.keywordMarkStyle) ? params.keywordMarkStyle : DEFAULT_LINE_STYLE;
  const share = (KEYWORD_MARK_THICKNESSES.find((t) => t.id === params.keywordMarkThickness) || KEYWORD_MARK_THICKNESSES[1]).share;
  const stroke = Math.max(1.5, fs * share);
  const eased = applyEasing(progress, 'ease-out');
  ctx.save();
  if (mark === 'underline') {
    const x = box.x - fs * 0.12;
    const y = baselineY + fs * 0.06;
    ctx.translate(x, y);
    drawAnnotation(ctx, { kind: 'underline-annotation', width: box.width + fs * 0.24, height: fs * 0.26, seed, progress: eased, colour, lineWidth: stroke, lineStyle });
  } else if (mark === 'strike') {
    // The underline's stroke, through the middle of the lower-case letters,
    // drawn OVER the word: straight, or a hand's slight wobble.
    const x = box.x - fs * 0.1;
    const y = baselineY - fs * 0.3 - fs * 0.13;
    ctx.translate(x, y);
    drawAnnotation(ctx, { kind: 'underline-annotation', width: box.width + fs * 0.2, height: fs * 0.26, seed, progress: eased, colour, lineWidth: stroke, lineStyle });
  } else if (mark === 'circle') {
    const padX = fs * 0.35;
    const padY = fs * 0.12;
    ctx.translate(box.x - padX, box.y - padY);
    drawAnnotation(ctx, { kind: 'circle-annotation', width: box.width + padX * 2, height: box.height + padY * 2, seed, progress: eased, colour, lineWidth: stroke, lineStyle });
  } else if (mark === 'arrow') {
    // From below-left, rising to the word's lower-left corner.
    const w = fs * 1.5;
    const h = fs * 0.95;
    ctx.translate(box.x - w * 0.95, box.y + box.height * 0.55);
    drawAnnotation(ctx, { kind: 'arrow-annotation', width: w, height: h, seed, progress: eased, colour, lineWidth: stroke, lineStyle });
  } else if (mark === 'highlight') {
    // A highlighter stroke across the lower two thirds of the word, wiping
    // left to right — near-solid, as a real highlighter reads over footage
    // (a see-through one turned muddy over dark video). Straight, a level
    // bar; hand-drawn, slightly tilted; thickness sets how tall it is.
    const x = box.x - fs * 0.1;
    const height = box.height * (0.55 * share) / 0.085;
    const top = box.y + box.height * 0.85 - height;
    const width = (box.width + fs * 0.2) * eased;
    const tilt = lineStyle === 'hand' ? height * 0.08 : 0;
    ctx.fillStyle = withAlpha(colour, 0.85);
    ctx.beginPath();
    ctx.moveTo(x, top + tilt);
    ctx.lineTo(x + width, top);
    ctx.lineTo(x + width, top + height - tilt);
    ctx.lineTo(x, top + height);
    ctx.closePath();
    ctx.fill();
  } else if (mark === 'box') {
    const pad = fs * 0.14;
    const l = box.x - pad;
    const t = box.y + pad * 0.3;
    const r = box.x + box.width + pad;
    const b = box.y + box.height - pad * 0.3;
    ctx.strokeStyle = colour;
    ctx.lineWidth = stroke;
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    // Clockwise from the top-left, overshooting the start a touch, as a hand does.
    strokePartialPolyline(ctx, [{ x: l, y: t }, { x: r, y: t }, { x: r, y: b }, { x: l, y: b }, { x: l, y: t }, { x: l + fs * 0.25, y: t }], eased);
  }
  ctx.restore();
}
