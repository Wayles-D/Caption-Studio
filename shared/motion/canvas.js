/**
 * MOTION ON A CANVAS (Motion engine V2, V2.9.31) — the one way a motion
 * delta (./presets.js) becomes a canvas transform, for every renderer that
 * draws through a 2D context: captions and text (../captionGraphics.js),
 * pictures, shapes and graphics. One function, so a new motion channel
 * reaches every kind of object at once, in the preview and the export alike.
 *
 * Order, about the object's pivot: the offset in plain screen space (so a
 * tilted object still slides along a straight line), then the turn, the
 * skew and the scale (the uniform scale times each axis' stretch).
 */

const clampSkew = (deg) => (deg ? Math.max(-80, Math.min(80, deg)) : 0);

/** Whether a delta changes the object's shape beyond the uniform scale (stretch or skew). */
export const hasShapeChannels = (d) => (d.scaleX ?? 1) !== 1 || (d.scaleY ?? 1) !== 1 || !!d.skewX || !!d.skewY;

/**
 * Applies `d` to `ctx` about (pivotX, pivotY). `unitPx` is one object unit in
 * canvas px (offsets are in object units); `extraScale` multiplies the
 * uniform scale (a caller's own zoom); `baseRotation` (degrees) is the
 * object's own resting turn, for renderers that place an object by
 * translating to its centre and turning it there (pictures, shapes,
 * graphics) — so the motion's skew and stretch follow the object's axes.
 */
export function applyMotionToCanvas(ctx, d, { pivotX = 0, pivotY = 0, unitPx = 1, extraScale = 1, baseRotation = 0 } = {}) {
  if (d.offsetX || d.offsetY) ctx.translate(d.offsetX * unitPx, d.offsetY * unitPx);
  const scale = d.scale * extraScale;
  const sx = scale * (d.scaleX ?? 1);
  const sy = scale * (d.scaleY ?? 1);
  // Kept short of a right angle, where a skew is infinitely long.
  const skewX = clampSkew(d.skewX);
  const skewY = clampSkew(d.skewY);
  const rotation = (d.rotation || 0) + baseRotation;
  if (sx === 1 && sy === 1 && !rotation && !skewX && !skewY) return;
  ctx.translate(pivotX, pivotY);
  if (rotation) ctx.rotate((rotation * Math.PI) / 180);
  if (skewX || skewY) ctx.transform(1, Math.tan((skewY * Math.PI) / 180), Math.tan((skewX * Math.PI) / 180), 1, 0, 0);
  if (sx !== 1 || sy !== 1) ctx.scale(sx, sy);
  ctx.translate(-pivotX, -pivotY);
}
