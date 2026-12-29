/**
 * FROSTED GLASS (V2.9.117): a shape that softens whatever is behind it, the video included.
 *
 *   node.glass = { blur, tint, edge }
 *     blur   how soft what is behind it gets, in px
 *     tint   0..1: how much of the shape's own fill lies over it
 *     edge   0..1: a thin line of light round its rim, brightest at the top left
 *
 * The softening is done by shrinking and stretching rather than the canvas's own blur, which Safari
 * does not have, so a phone, a computer and the export all show the same glass. A shape tilted
 * toward the camera shows its tint only.
 */
export const GLASS_DEFAULTS = { blur: 28, tint: 0.25, edge: 0.5 };

const num = (v, fallback, hi) => (Number.isFinite(Number(v)) ? Math.max(0, Math.min(hi, Number(v))) : fallback);
/** The glass at one moment, safe; null when there is none. */
export function glassAt(raw) {
  if (!raw || typeof raw !== 'object') return null;
  return { blur: num(raw.blur, GLASS_DEFAULTS.blur, 400), tint: num(raw.tint, GLASS_DEFAULTS.tint, 1), edge: num(raw.edge, GLASS_DEFAULTS.edge, 1) };
}

const STRENGTH = 0.8;

const plain = (c) => { c.setTransform(1, 0, 0, 1, 0, 0); c.globalAlpha = 1; c.globalCompositeOperation = 'source-over'; c.filter = 'none'; c.shadowColor = 'transparent'; c.imageSmoothingEnabled = true; c.imageSmoothingQuality = 'medium'; };

/**
 * What is behind a region of the frame, softened: { image, w, h, x, y, scale } to be drawn at (x, y)
 * w × h. `region` { x0, y0, x1, y1 } in canvas px; `behind(ctx, x, y, size)` draws the scenery `size` times its
 * size, with (x, y) at the corner; `scratch(slot, w, h)` gives a canvas; W, H: how big the frame is, past which
 * there is only its last row of pixels.
 */
export function softBehind(region, blur, { W, H, behind, scratch }) {
  // Held to a grid that does not move with the shape, so the glass does not shimmer as it travels.
  const grid = Math.max(1, 2 ** Math.ceil(Math.log2(Math.max(1, blur))));
  const pad = Math.ceil(blur * 2);
  const x = Math.floor((region.x0 - pad) / grid) * grid; const y = Math.floor((region.y0 - pad) / grid) * grid;
  const w = Math.ceil((region.x1 + pad - x) / grid) * grid; const h = Math.ceil((region.y1 + pad - y) / grid) * grid;
  const least = Math.max(1, blur * STRENGTH);
  // What will be very soft is looked at small from the start: nobody can see the difference, and it is many times quicker.
  const small = least >= 16 ? 4 : least >= 6 ? 2 : 1;
  const sw = w / small; const sh = h / small;
  let from = scratch('a', sw, sh); let fc = from.getContext('2d');
  fc.save(); plain(fc); fc.clearRect(0, 0, sw, sh);
  fc.save(); fc.beginPath(); fc.rect(0, 0, sw, sh); fc.clip(); behind(fc, x, y, 1 / small); fc.restore(); plain(fc);
  // Past the frame's edge, its last pixels go on: otherwise the glass goes dim there.
  const l = Math.ceil(Math.max(0, -x) / small); const t = Math.ceil(Math.max(0, -y) / small); const r = Math.floor(Math.min(w, W - x) / small); const b = Math.floor(Math.min(h, H - y) / small);
  if (r > l && b > t) {
    if (l > 0) fc.drawImage(from, l, t, 1, b - t, 0, t, l, b - t);
    if (r < sw) fc.drawImage(from, r - 1, t, 1, b - t, r, t, sw - r, b - t);
    if (t > 0) fc.drawImage(from, 0, t, sw, 1, 0, 0, sw, t);
    if (b < sh) fc.drawImage(from, 0, b - 1, sw, 1, 0, b, sw, sh - b);
  }
  fc.restore();
  // Halved until it is as small as it will be soft, then doubled back.
  let to = scratch('b', sw, sh); let cw = sw; let ch = sh;
  // Each size is the mean of four copies set half a pixel apart, which is what keeps the grid from showing.
  const step = (nw, nh) => {
    const tc = to.getContext('2d'); tc.save(); plain(tc); tc.clearRect(0, 0, sw, sh);
    const ox = 0.5 * Math.max(1, nw / cw); const oy = 0.5 * Math.max(1, nh / ch);
    [[-ox, -oy], [ox, -oy], [-ox, oy], [ox, oy]].forEach(([dx, dy], i) => { tc.globalAlpha = 1 / (i + 1); tc.drawImage(from, 0, 0, cw, ch, dx, dy, nw, nh); });
    tc.restore();
    [from, to] = [to, from]; cw = nw; ch = nh;
  };
  // How small it goes for how soft it should be, measured against a true blur (backend/test_motion_paint.js).
  const sizes = [];
  let s = small; while (s * 2 <= least) { s *= 2; sizes.push(s); }
  if (least > s * 1.01) sizes.push(least);
  sizes.forEach((k) => step(Math.max(1, Math.round(w / k)), Math.max(1, Math.round(h / k))));
  sizes.slice(0, -1).reverse().forEach((k) => step(Math.max(1, Math.round(w / k)), Math.max(1, Math.round(h / k))));
  return { image: from, sw: cw, sh: ch, x, y, w, h };
}
