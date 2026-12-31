/** For the test that both ways draw the same (backend/test_faster_captions.js). */
export const blurClip = { on: true, used: 0 };

/**
 * A BLUR ONLY WHERE THE LETTERS ARE (V2.9.136). A canvas blurs everything it
 * may draw on: one soft letter on a whole video frame blurred the whole frame,
 * ~8 ms a letter at 720p, and that was most of an export with words that come
 * in softly. Kept to the box the drawing can reach, the picture is the same,
 * pixel for pixel, for a fraction of the work.
 *
 * Call it inside a save()/restore(), with the blur set and the transform the
 * drawing will use. The box is in that transform's space; the blur, and the
 * reach of a shadow, are in canvas pixels, as the canvas takes them.
 */
export function clipForBlur(ctx, { x, y, w, h }, blurPx, { room = 0, shadowPx = 0 } = {}) {
  const m = ctx.getTransform?.();
  if (!m || !(blurPx > 0) || !blurClip.on) return;
  // The shortest a unit of this space gets on the canvas: never too little room.
  const long = Math.hypot(m.a, m.b);
  const across = Math.abs(m.a * m.d - m.b * m.c) / (long || 1);
  const least = Math.min(long, across, Math.hypot(m.c, m.d));
  if (!(least > 0.02) || ![x, y, w, h].every(Number.isFinite)) return;
  // A gaussian is over at three times its size.
  const pad = room + (blurPx * 3 + shadowPx + 4) / least;
  blurClip.used += 1;
  ctx.beginPath();
  ctx.rect(x - pad, y - pad, w + pad * 2, h + pad * 2);
  ctx.clip();
}

/** How far a drop shadow reaches, in canvas pixels. */
export const shadowReach = (blur = 0, dx = 0, dy = 0) => (blur || 0) * 1.5 + Math.max(Math.abs(dx || 0), Math.abs(dy || 0));
