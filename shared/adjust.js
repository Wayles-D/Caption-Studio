/**
 * ADJUST (V2.9.27): brightness, contrast, saturation and warmth, each -100 to
 * +100 (0 = as shot), turned into ONE colour matrix — and that one matrix is
 * what the preview's video filter, the export's FFmpeg stage and the picture
 * drawing all use, so what you see is what exports, to the number.
 *
 * The matrix is affine on sRGB values in 0-1: out = M · in + offset, written
 * row-major as 3 rows of [r, g, b, offset]. Order: brightness (a gain), then
 * saturation (around Rec. 709 luma), then contrast (around mid-grey), then
 * warmth (red up / blue down, or the other way).
 */

export const ADJUST_FIELDS = ['brightness', 'contrast', 'saturation', 'warmth'];
export const ADJUST_LABELS = { brightness: 'Brightness', contrast: 'Contrast', saturation: 'Saturation', warmth: 'Warmth' };
export const ADJUST_MIN = -100;
export const ADJUST_MAX = 100;

const clampValue = (v) => (Number.isFinite(v) ? Math.max(ADJUST_MIN, Math.min(ADJUST_MAX, v)) : 0);

/** The four values, each within range (missing ones 0). */
export function normalizeAdjust(raw) {
  const out = {};
  ADJUST_FIELDS.forEach((f) => { out[f] = clampValue(Number(raw?.[f])); });
  return out;
}

/** True when nothing is changed (so nothing need be drawn differently). */
export function isNeutralAdjust(a) {
  return !a || ADJUST_FIELDS.every((f) => !a[f] || Math.abs(a[f]) < 1e-6);
}

const LUMA = [0.2126, 0.7152, 0.0722];

// 3x4 affine matrices: [[r,g,b,o],[r,g,b,o],[r,g,b,o]].
const identity = () => [[1, 0, 0, 0], [0, 1, 0, 0], [0, 0, 1, 0]];
function compose(next, m) {
  // next ∘ m: apply m first, then next.
  return next.map((row) => [
    row[0] * m[0][0] + row[1] * m[1][0] + row[2] * m[2][0],
    row[0] * m[0][1] + row[1] * m[1][1] + row[2] * m[2][1],
    row[0] * m[0][2] + row[1] * m[1][2] + row[2] * m[2][2],
    row[0] * m[0][3] + row[1] * m[1][3] + row[2] * m[2][3] + row[3]
  ]);
}

/** The colour matrix for these values (3 rows of [r, g, b, offset]). */
export function adjustMatrix(raw) {
  const a = normalizeAdjust(raw);
  let m = identity();
  // Brightness: a gain, 0.5x at -100 to 1.5x at +100.
  const k = 1 + (a.brightness / 100) * 0.5;
  m = compose([[k, 0, 0, 0], [0, k, 0, 0], [0, 0, k, 0]], m);
  // Saturation: grey at -100, twice as vivid at +100.
  const s = 1 + a.saturation / 100;
  m = compose([0, 1, 2].map((i) => [0, 1, 2].map((j) => s * (i === j ? 1 : 0) + (1 - s) * LUMA[j]).concat(0)), m);
  // Contrast: flat-ish at -100 (0.3x), 1.7x at +100, around mid-grey.
  const c = 1 + (a.contrast / 100) * 0.7;
  m = compose([[c, 0, 0, 0.5 * (1 - c)], [0, c, 0, 0.5 * (1 - c)], [0, 0, c, 0.5 * (1 - c)]], m);
  // Warmth: up to ±18% on red against blue.
  const w = (a.warmth / 100) * 0.18;
  m = compose([[1 + w, 0, 0, 0], [0, 1 + w * 0.15, 0, 0], [0, 0, 1 - w, 0]], m);
  return m;
}

/** An SVG feColorMatrix `values` string (the preview's video; color-interpolation-filters must be sRGB). */
export function adjustSvgValues(raw) {
  const m = adjustMatrix(raw);
  const n = (v) => Number(v.toFixed(5));
  return [...m.map((r) => [n(r[0]), n(r[1]), n(r[2]), 0, n(r[3])]), [0, 0, 0, 1, 0]].flat().join(' ');
}

/**
 * The FFmpeg colorchannelmixer options for this matrix (the export's video).
 * colorchannelmixer has no constant term, so each row's offset rides on the
 * alpha channel (rgba input, alpha = 1): `ra` = the red offset, and so on.
 */
export function adjustFfmpegOptions(raw) {
  const m = adjustMatrix(raw);
  const n = (v) => Number(v.toFixed(5));
  return {
    rr: n(m[0][0]), rg: n(m[0][1]), rb: n(m[0][2]), ra: n(m[0][3]),
    gr: n(m[1][0]), gg: n(m[1][1]), gb: n(m[1][2]), ga: n(m[1][3]),
    br: n(m[2][0]), bg: n(m[2][1]), bb: n(m[2][2]), ba: n(m[2][3]),
    aa: 1
  };
}

/** Applies the matrix to RGBA pixels in place (a picture, on any canvas — no ctx.filter needed). */
export function applyAdjustToPixels(data, raw) {
  const m = adjustMatrix(raw);
  const [r0, r1, r2] = m;
  for (let i = 0; i < data.length; i += 4) {
    const r = data[i] / 255;
    const g = data[i + 1] / 255;
    const b = data[i + 2] / 255;
    data[i] = Math.max(0, Math.min(255, Math.round((r0[0] * r + r0[1] * g + r0[2] * b + r0[3]) * 255)));
    data[i + 1] = Math.max(0, Math.min(255, Math.round((r1[0] * r + r1[1] * g + r1[2] * b + r1[3]) * 255)));
    data[i + 2] = Math.max(0, Math.min(255, Math.round((r2[0] * r + r2[1] * g + r2[2] * b + r2[3]) * 255)));
  }
  return data;
}

// --- Fades ------------------------------------------------------------------

export const FADE_MAX_SECONDS = 5;

/** A fade length, within range. */
export const normalizeFade = (v) => (Number.isFinite(Number(v)) ? Math.max(0, Math.min(FADE_MAX_SECONDS, Number(v))) : 0);

/**
 * How visible an object is at time `t` from its fade in and fade out (0-1):
 * rising over `fadeIn` seconds from its start, falling over `fadeOut` to its
 * end. Each side is held to half the object's length so the two never cross.
 */
export function fadeFactor(t, start, end, fadeIn = 0, fadeOut = 0) {
  if (!(fadeIn > 0) && !(fadeOut > 0)) return 1;
  const half = Math.max(0, (end - start) / 2);
  const fi = Math.min(fadeIn || 0, half);
  const fo = Math.min(fadeOut || 0, half);
  let f = 1;
  if (fi > 0) f = Math.min(f, (t - start) / fi);
  if (fo > 0) f = Math.min(f, (end - t) / fo);
  return Math.max(0, Math.min(1, f));
}

/** The stretches a fade animates (for the exporter's dense sampling): [[start, end], …]. */
export function fadeSpans(start, end, fadeIn = 0, fadeOut = 0) {
  const half = Math.max(0, (end - start) / 2);
  const spans = [];
  if (fadeIn > 0) spans.push([start, start + Math.min(fadeIn, half)]);
  if (fadeOut > 0) spans.push([end - Math.min(fadeOut, half), end]);
  return spans;
}
