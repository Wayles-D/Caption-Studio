/**
 * THE FINE EDGE (V2.9.3; shared since V2.9.81 so a test can check it).
 *
 * The follow model (EdgeTAM) says WHICH pixels are the person on a coarse
 * grid; the matting model (ViTMatte) decides, in a band round that outline,
 * how much of each pixel is the person (hair, ear rims, fingertips). Outside
 * the band the follow model's answer stands, so the matte can never pick up
 * anything else in the picture.
 *
 * Measured on the user's 1080x1920 capture (V2.9.81): the model costs about
 * 23 us a pixel on one CPU core, in proportion to the crop's area. Running it
 * only on tiles that touch the band was tried and does NOT pay: the crop is
 * cut tight round the person, so the outline crosses 11 of 16 tiles and the
 * margins each tile needs made the model see 154% of the pixels. The speed
 * comes instead from running frames side by side (mattePool.js).
 *
 * Pure: the model is passed in as `run(input, width, height)` (a Float32Array
 * of 4 planes, RGB normalised to -1..1 and the trimap 0 / 0.5 / 1) and answers
 * the alpha plane at that size. The worker gives it ViTMatte; the tests give
 * it a stand-in.
 */

/** The model wants sides in multiples of this. */
const STEP = 32;

/** Mean over a (2r+1)^2 square, edges clamped: for growing and shrinking a mask. */
export function boxMean(src, w, h, r) {
  const tmp = new Float32Array(w * h);
  const out = new Float32Array(w * h);
  for (let y = 0; y < h; y++) {
    let s = 0;
    for (let x = -r; x <= r; x++) s += src[y * w + Math.min(w - 1, Math.max(0, x))];
    for (let x = 0; x < w; x++) { tmp[y * w + x] = s / (2 * r + 1); s += src[y * w + Math.min(w - 1, x + r + 1)] - src[y * w + Math.max(0, x - r)]; }
  }
  for (let x = 0; x < w; x++) {
    let s = 0;
    for (let y = -r; y <= r; y++) s += tmp[Math.min(h - 1, Math.max(0, y)) * w + x];
    for (let y = 0; y < h; y++) { out[y * w + x] = s / (2 * r + 1); s += tmp[Math.min(h - 1, y + r + 1) * w + x] - tmp[Math.max(0, y - r) * w + x]; }
  }
  return out;
}

/**
 * The trimap at the crop's size: 2 sure inside (the mask shrunk), 0 sure
 * outside (the mask grown), 1 the band between, to be worked out.
 */
export function trimapFor(coarse, cw, ch, w, h) {
  const n = w * h;
  const solid = new Float32Array(n);
  for (let y = 0; y < h; y++) {
    const gy = Math.max(0, Math.min(ch - 1, ((y + 0.5) / h) * ch - 0.5));
    const y0 = Math.floor(gy); const y1 = Math.min(ch - 1, y0 + 1); const fy = gy - y0;
    for (let x = 0; x < w; x++) {
      const gx = Math.max(0, Math.min(cw - 1, ((x + 0.5) / w) * cw - 0.5));
      const x0 = Math.floor(gx); const x1 = Math.min(cw - 1, x0 + 1); const fx = gx - x0;
      const v = (coarse[y0 * cw + x0] * (1 - fx) + coarse[y0 * cw + x1] * fx) * (1 - fy) + (coarse[y1 * cw + x0] * (1 - fx) + coarse[y1 * cw + x1] * fx) * fy;
      solid[y * w + x] = v > 127 ? 1 : 0;
    }
  }
  const long = Math.max(w, h);
  const inside = boxMean(solid, w, h, Math.max(3, Math.round(long * 0.012)));
  const grown = boxMean(solid, w, h, Math.max(6, Math.round(long * 0.03)));
  const tri = new Uint8Array(n);
  let band = 0;
  for (let i = 0; i < n; i++) { tri[i] = inside[i] > 0.999 ? 2 : grown[i] < 0.001 ? 0 : 1; if (tri[i] === 1) band++; }
  return { tri, band };
}

/** The model's input: the crop padded (edge pixels repeated) to multiples of 32. */
function windowInput(rgba, tri, w, h) {
  const pw = Math.ceil(w / STEP) * STEP; const ph = Math.ceil(h / STEP) * STEP; const pn = pw * ph;
  const input = new Float32Array(4 * pn);
  for (let y = 0; y < ph; y++) {
    const sy = Math.min(h - 1, y);
    for (let x = 0; x < pw; x++) {
      const sx = Math.min(w - 1, x); const si = sy * w + sx; const di = y * pw + x;
      for (let c = 0; c < 3; c++) input[c * pn + di] = (rgba[si * 4 + c] / 255 - 0.5) / 0.5;
      input[3 * pn + di] = tri[si] / 2;
    }
  }
  return { input, pw, ph };
}

/**
 * The fine edge. `rgba` is the crop (w x h), `coarse` the follow model's
 * alpha on its own grid over the SAME crop. Returns the alpha at the crop's
 * size: 255 inside, 0 outside, the model's answer in the band.
 */
export async function matteEdge({ rgba, width: w, height: h, coarse, coarseWidth: cw, coarseHeight: ch }, run) {
  const n = w * h;
  const { tri, band } = trimapFor(coarse, cw, ch, w, h);
  const out = new Uint8Array(n);
  for (let i = 0; i < n; i++) out[i] = tri[i] === 2 ? 255 : 0;
  if (!band) return { alpha: out, band };
  const { input, pw, ph } = windowInput(rgba, tri, w, h);
  const a = await run(input, pw, ph);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x;
    if (tri[i] === 1) out[i] = Math.round(255 * Math.max(0, Math.min(1, a[y * pw + x])));
  }
  return { alpha: out, band };
}
