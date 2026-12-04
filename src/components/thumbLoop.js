/**
 * THE frame loop behind every live motion card (V2.6.3) — text styles
 * (MotionThumb.jsx) and picture/shape motions (ObjectMotionThumb.jsx) alike.
 *
 * Every card on screen draws from ONE requestAnimationFrame loop, which runs
 * only while at least one card is mounted and the page is visible, and gives
 * every card the same moment of a repeating sample timeline (LOOP_SECONDS
 * long), so cards side by side play in step.
 */
export const LOOP_SECONDS = 2.6;

const cards = new Set();
let frame = 0;
let startedAt = 0;

function tick(now) {
  if (!cards.size) { frame = 0; return; }
  if (!document.hidden) {
    const t = ((now - startedAt) / 1000) % LOOP_SECONDS;
    cards.forEach((draw) => draw(t));
  }
  frame = requestAnimationFrame(tick);
}

/** Starts drawing `draw(t)` every frame (t: seconds into the sample timeline); returns the function that stops it. */
export function registerThumb(draw) {
  cards.add(draw);
  if (!frame) { startedAt = performance.now(); frame = requestAnimationFrame(tick); }
  return () => { cards.delete(draw); };
}

/**
 * Sizes a card's canvas to its on-screen box at the screen's pixel ratio and
 * clears it; returns its 2D context and CSS size.
 */
export function prepareThumbCanvas(canvas, fallbackW = 140, fallbackH = 80) {
  const ratio = window.devicePixelRatio || 1;
  const cssW = canvas.clientWidth || fallbackW;
  const cssH = canvas.clientHeight || fallbackH;
  if (canvas.width !== Math.round(cssW * ratio)) { canvas.width = Math.round(cssW * ratio); canvas.height = Math.round(cssH * ratio); }
  const ctx = canvas.getContext('2d');
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  return { ctx, cssW, cssH };
}

export const makeOffscreenCanvas = (w, h) => {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
};

/** The sample timeline's object: on screen from here to here, so an entrance, a loop and an exit all show in one cycle. */
export const SAMPLE_SPAN = { start: 0.15, end: 2.25 };

/**
 * A talking head in miniature — head and shoulders on a dark backdrop —
 * moved by (dx, dy) px, for the cards that show what happens to the VIDEO
 * (scene pushes, effects at cuts). `shot` 1 is a second camera angle: the
 * head further right on a cooler backdrop, so a cut between the two reads.
 * Fixed colours on purpose: it stands in for a video, which looks the same in
 * every colour mode.
 */
export function drawStandInVideo(ctx, w, h, dx = 0, dy = 0, { shot = 0 } = {}) {
  ctx.save();
  ctx.translate(dx, dy);
  const g = ctx.createLinearGradient(0, 0, w, h);
  g.addColorStop(0, shot ? '#16222e' : '#1b1d24');
  g.addColorStop(1, shot ? '#2f4a5e' : '#3a3f4b');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);
  drawStandInFigure(ctx, w, h, shot ? '#7f93a6' : '#6b7180', shot ? w * 0.62 : w / 2);
  ctx.restore();
}

/** The stand-in's head and shoulders alone, in `color`, centred at x = cx. */
export function drawStandInFigure(ctx, w, h, color, cx = w / 2) {
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.arc(cx, h * 0.42, h * 0.17, 0, Math.PI * 2);
  ctx.fill();
  ctx.beginPath();
  ctx.ellipse(cx, h * 1.02, h * 0.42, h * 0.38, 0, Math.PI, 0);
  ctx.fill();
}
