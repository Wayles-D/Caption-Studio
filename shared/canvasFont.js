/**
 * Sets a font on a context — the ONE way this module does it.
 *
 * A VARIABLE font (Montserrat, Inter, Outfit, Lexend, … — one file carrying
 * every weight) needs its weight axis set explicitly on the export canvas.
 * @napi-rs/canvas does not pick an instance from the weight in the font
 * string; it draws the font's default instance, which for Montserrat is
 * weight 100 (Thin). So every export in one of these families was drawn
 * Thin — plus only the light synthetic-bold stroke — while the browser
 * preview, which does honour the weight, drew it at the requested weight.
 * Measured: Montserrat 'THIS CHANGED EVERYTHING' at 40px is 583.1px wide at
 * every weight from 100 to 900 before this, 610.1px at 800 after.
 *
 * Only a context that HAS fontVariationSettings is touched, and the browser's
 * canvas has none, so the preview is unchanged; a static font has no weight
 * axis, so it is unaffected by the setting.
 */
export function setCanvasFont(ctx, font) {
  ctx.font = font;
  if (!('fontVariationSettings' in ctx)) return;
  const weight = /(?:^|\s)([1-9]00)\s/.exec(font);
  const value = weight ? "'wght' " + weight[1] : 'normal';
  if (ctx.fontVariationSettings !== value) ctx.fontVariationSettings = value;
}
