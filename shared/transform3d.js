/**
 * UNIVERSAL 3D TRANSFORMS (V2.4.0) — one model and one projection for every
 * visual object: text elements, image layers, shape layers and the video.
 *
 * An object is first drawn FLAT, exactly as it always was — its position,
 * size, scale and its ordinary rotation (which is the Z axis; "Spin" in the
 * panel) — and the 3D part is applied to that flat result: the object's plane
 * is tilted about a pivot on it, pushed back in depth, and seen through a
 * pinhole camera. An object without 3D settings never reaches any of this,
 * so it draws exactly as before.
 *
 *   flat drawing  →  tilt about the pivot (rotateY, then rotateX)  →  depth  →  perspective
 *
 * The maths is the same as CSS 3D transforms (`perspective(d) translateZ(-depth)
 * rotateX(a) rotateY(b)` about the pivot, y pointing down, z towards the
 * viewer): positive rotateX tips the TOP away from the viewer (a floor),
 * positive rotateY swings the RIGHT side away (a wall on the left).
 *
 * A flat plane seen through a camera is a HOMOGRAPHY — a 3×3 matrix on
 * (x, y, 1) — and that single matrix is what every renderer uses:
 *   - canvas objects (text, images, shapes): projectCanvasRegion, a per-pixel
 *     inverse mapping with bilinear sampling, the same JavaScript in the
 *     browser preview and in the exporter's @napi-rs/canvas, so the two
 *     produce the same pixels from the same flat drawing;
 *   - the video in the preview: cssMatrix3d (the browser draws it);
 *   - the video in the export: the four projected canvas corners, for
 *     ffmpeg's `perspective` filter (backend/utils/videoTransformFilter.js).
 *
 * Perspective strength is relative to the CANVAS WIDTH, so the same project
 * looks the same at the preview's size and at the export's.
 */

export const TRANSFORM_3D_DEFAULTS = Object.freeze({
  enabled: false,
  rotateX: 0, // degrees; + tips the top away (floor)
  rotateY: 0, // degrees; + swings the right side away (wall on the left)
  perspective: 50, // 0 (subtle, nearly flat) – 100 (strong, wide-angle)
  originX: 50, // the pivot, % across the object's own box
  originY: 50, // % down the object's own box
  depth: 0 // % of the canvas width; + pushes the object away (smaller)
});

/** How far either tilt can go: past ~80° the plane is edge-on and no longer readable. */
export const MAX_TILT = 80;

/** Keyframable 3D properties (shared/keyframes.js interpolates them like rotation). */
export const TRANSFORM_3D_KEYFRAME_PROPERTIES = ['rotateX', 'rotateY'];

/**
 * Starting points, not modes: applying one sets these values, and the user
 * can change any of them afterwards (the panel then reads "Custom").
 */
export const TRANSFORM_3D_PRESETS = [
  { id: 'flat', label: 'Flat', values: { rotateX: 0, rotateY: 0, originX: 50, originY: 50, depth: 0 } },
  { id: 'floor', label: 'Floor', values: { rotateX: 62, rotateY: 0, originX: 50, originY: 100, depth: 0 } },
  { id: 'wall-left', label: 'Left wall', values: { rotateX: 0, rotateY: 50, originX: 0, originY: 50, depth: 0 } },
  { id: 'wall-right', label: 'Right wall', values: { rotateX: 0, rotateY: -50, originX: 100, originY: 50, depth: 0 } },
  { id: 'tilted', label: 'Tilted', values: { rotateX: 24, rotateY: -18, originX: 50, originY: 50, depth: 0 } }
];

const finite = (v, fallback) => (Number.isFinite(Number(v)) ? Number(v) : fallback);
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

/** A complete, safe 3D transform — the defaults (disabled) for anything missing or malformed. */
export function normalizeTransform3d(raw) {
  const t = raw && typeof raw === 'object' ? raw : {};
  return {
    enabled: t.enabled === true,
    rotateX: clamp(finite(t.rotateX, 0), -MAX_TILT, MAX_TILT),
    rotateY: clamp(finite(t.rotateY, 0), -MAX_TILT, MAX_TILT),
    perspective: clamp(finite(t.perspective, TRANSFORM_3D_DEFAULTS.perspective), 0, 100),
    originX: clamp(finite(t.originX, 50), 0, 100),
    originY: clamp(finite(t.originY, 50), 0, 100),
    depth: clamp(finite(t.depth, 0), -50, 300)
  };
}

/**
 * The stored field, kept off objects that never used it: an object without
 * 3D settings serializes exactly as it did before V2.4.0.
 */
export function transform3dField(raw) {
  if (!raw || typeof raw !== 'object') return {};
  return { transform3d: normalizeTransform3d(raw) };
}

/** The preset these values match, or 'custom'. */
export function matchTransform3dPreset(t) {
  const n = normalizeTransform3d(t);
  const hit = TRANSFORM_3D_PRESETS.find((p) => Object.entries(p.values).every(([k, v]) => Math.abs(n[k] - v) < 0.01));
  return hit ? hit.id : 'custom';
}

/**
 * The 3D state actually in force at one instant: the stored values, any
 * keyframed tilt (`keyframed` — already-resolved rotateX/rotateY, when the
 * object animates them) and a motion's tilt delta on top. The stored object
 * is never modified. Null when nothing is tilted, pushed back or animated in
 * 3D — the caller then draws flat, exactly as before.
 */
export function resolveTransform3d(stored, { keyframed = null, motion = null } = {}) {
  const base = stored ? normalizeTransform3d(stored) : null;
  const on = !!base?.enabled;
  const mx = motion?.rotateX || 0;
  const my = motion?.rotateY || 0;
  if (!on && !mx && !my) return null;
  const t = on ? { ...base } : { ...normalizeTransform3d(null) };
  if (on && keyframed) {
    if (Number.isFinite(keyframed.rotateX)) t.rotateX = keyframed.rotateX;
    if (Number.isFinite(keyframed.rotateY)) t.rotateY = keyframed.rotateY;
  }
  t.rotateX = clamp(t.rotateX + mx, -89, 89);
  t.rotateY = clamp(t.rotateY + my, -89, 89);
  if (!t.rotateX && !t.rotateY && !t.depth) return null;
  return t;
}

/** The camera distance, in canvas px, for a perspective strength. */
export function perspectiveDistance(strength, canvasWidth) {
  const s = clamp(finite(strength, 50), 0, 100) / 100;
  // 0 → 6 canvas widths (barely any convergence), 100 → 0.7 (wide-angle).
  return canvasWidth * (6 - 5.3 * Math.sqrt(s));
}

/**
 * The pivot in canvas px: the object's centre, moved to `origin` across its
 * own box — which is turned with the object's ordinary (Z) rotation.
 */
export function pivotFor(t, { centerX, centerY, width, height, rotationDeg = 0 }) {
  const dx = ((t.originX - 50) / 100) * width;
  const dy = ((t.originY - 50) / 100) * height;
  const r = (rotationDeg * Math.PI) / 180;
  return {
    x: centerX + dx * Math.cos(r) - dy * Math.sin(r),
    y: centerY + dx * Math.sin(r) + dy * Math.cos(r)
  };
}

/**
 * THE HOMOGRAPHY: flat canvas px → projected canvas px, as a row-major 3×3
 * (maps [x, y, 1]). Identity when nothing is tilted or pushed back.
 */
export function homographyFor(t, pivot, canvasWidth) {
  const d = perspectiveDistance(t.perspective, canvasWidth);
  const a = (t.rotateX * Math.PI) / 180;
  const b = (t.rotateY * Math.PI) / 180;
  const ca = Math.cos(a), sa = Math.sin(a), cb = Math.cos(b), sb = Math.sin(b);
  // R = Rx(a) · Ry(b), applied to (x, y, 0); only its first two columns matter.
  //   Ry: x' = x cb + z sb,  z' = -x sb + z cb
  //   Rx: y' = y ca - z sa,  z' = y sa + z ca
  const r00 = cb, r01 = 0;
  const r10 = sa * sb, r11 = ca;
  const r20 = -ca * sb, r21 = sa;
  const depthPx = (t.depth / 100) * canvasWidth;
  // Relative to the pivot: X = r00 x + r01 y, Y = r10 x + r11 y, Z = r20 x + r21 y - depth,
  // and the camera at distance d: screen = (X, Y) · d / (d - Z).
  const m = [
    d * r00, d * r01, 0,
    d * r10, d * r11, 0,
    -r20, -r21, d + depthPx
  ];
  // T(pivot) · m · T(-pivot)
  const { x: px, y: py } = pivot;
  const h = mul([1, 0, px, 0, 1, py, 0, 0, 1], mul(m, [1, 0, -px, 0, 1, -py, 0, 0, 1]));
  // Scaled so the pivot keeps w = 1 (purely cosmetic: homographies are up to scale).
  const k = 1 / (d + depthPx);
  return h.map((v) => v * k);
}

/** 3×3 row-major product p · q. */
function mul(p, q) {
  return [
    p[0] * q[0] + p[1] * q[3] + p[2] * q[6], p[0] * q[1] + p[1] * q[4] + p[2] * q[7], p[0] * q[2] + p[1] * q[5] + p[2] * q[8],
    p[3] * q[0] + p[4] * q[3] + p[5] * q[6], p[3] * q[1] + p[4] * q[4] + p[5] * q[7], p[3] * q[2] + p[4] * q[5] + p[5] * q[8],
    p[6] * q[0] + p[7] * q[3] + p[8] * q[6], p[6] * q[1] + p[7] * q[4] + p[8] * q[7], p[6] * q[2] + p[7] * q[5] + p[8] * q[8]
  ];
}

/** One point through a homography; null behind the camera. */
export function projectPoint(h, x, y) {
  const w = h[6] * x + h[7] * y + h[8];
  if (!(w > 1e-6)) return null;
  return { x: (h[0] * x + h[1] * y + h[2]) / w, y: (h[3] * x + h[4] * y + h[5]) / w };
}

export function invertHomography(h) {
  const [a, b, c, d, e, f, g, i, j] = h;
  const A = e * j - f * i, B = -(d * j - f * g), C = d * i - e * g;
  const det = a * A + b * B + c * C;
  if (!det) return null;
  const inv = [
    A, -(b * j - c * i), b * f - c * e,
    B, a * j - c * g, -(a * f - c * d),
    C, -(a * i - b * g), a * e - b * d
  ];
  return inv.map((v) => v / det);
}

/** The four corners of a flat rectangle (centre, size, Z rotation) after projection — the outline the editor draws round a tilted object. */
export function projectedQuad(h, { centerX, centerY, width, height, rotationDeg = 0 }) {
  const r = (rotationDeg * Math.PI) / 180;
  const cos = Math.cos(r), sin = Math.sin(r);
  return [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([sx, sy]) => {
    const dx = (sx * width) / 2, dy = (sy * height) / 2;
    return projectPoint(h, centerX + dx * cos - dy * sin, centerY + dx * sin + dy * cos);
  });
}

/**
 * The CSS for an element whose box centre sits at (originX, originY) canvas px
 * and whose CSS px are `cssScale` canvas px: matrix3d(...) to put BEFORE its
 * own 2D transform (with transform-origin at its centre), so the browser
 * projects it through the same homography the export uses.
 */
export function cssMatrix3d(h, originX, originY, cssScale) {
  // H in the element's frame: S(1/k) · T(-O) · H · T(O) · S(k).
  const k = cssScale;
  const into = [k, 0, originX, 0, k, originY, 0, 0, 1]; // element px → canvas px
  const back = [1 / k, 0, -originX / k, 0, 1 / k, -originY / k, 0, 0, 1]; // canvas px → element px
  const e = mul(back, mul(h, into));
  const n = (v) => (Math.abs(v) < 1e-12 ? 0 : Number(v.toPrecision(10)));
  // Column-major: x' = e0 x + e1 y + e2, y' = e3 x + e4 y + e5, w = e6 x + e7 y + e8.
  return `matrix3d(${[e[0], e[3], 0, e[6], e[1], e[4], 0, e[7], 0, 0, 1, 0, e[2], e[5], 0, e[8]].map(n).join(',')})`;
}

/** The box round the pixels a drawing actually covers (alpha > 0); null when it covers none. */
function drawnBox(data, sw, sh) {
  let x0 = sw, y0 = sh, x1 = -1, y1 = -1;
  for (let y = 0; y < sh; y++) {
    const row = y * sw * 4;
    for (let x = 0; x < sw; x++) {
      if (data[row + x * 4 + 3]) {
        if (x < x0) x0 = x;
        if (x > x1) x1 = x;
        if (y < y0) y0 = y;
        y1 = y;
      }
    }
  }
  return x1 < 0 ? null : { x0, y0, x1, y1 };
}

/** The source-px footprint of one destination px at (x, y), via the inverse's Jacobian: above 1 the projection shrinks the drawing there. */
function footprintAt(inv, x, y) {
  const p = projectPoint(inv, x, y), px = projectPoint(inv, x + 1, y), py = projectPoint(inv, x, y + 1);
  if (!p || !px || !py) return 1;
  return Math.max(Math.hypot(px.x - p.x, px.y - p.y), Math.hypot(py.x - p.x, py.y - p.y));
}

/** Most samples per px each way (V2.9.78): 16 per px where the drawing is squeezed hardest. */
export const MAX_SAMPLE_GRID = 4;
/** Sample offsets inside one px: an n×n grid (n = 1 is the centre). */
const GRIDS = Array.from({ length: MAX_SAMPLE_GRID }, (_, k) => {
  const n = k + 1;
  const out = [];
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) out.push([(i + 0.5) / n, (j + 0.5) / n]);
  return out;
});

/**
 * Draws a FLAT drawing through a homography: `src` holds the flat pixels of
 * the region (srcX, srcY) of the canvas (canvas px); the projected result is
 * drawn onto `ctx` (normal source-over, so several objects stack as before).
 *
 * Per destination pixel the source point is found through the inverse
 * homography and sampled bilinearly — exact perspective, no seams, the same
 * arithmetic in the browser and in Node. Where the projection squeezes the
 * drawing (a floor seen at a steep angle, or a drawing made larger than it
 * shows), each pixel averages an n×n grid of samples, n following how hard
 * that row is squeezed (V2.9.78), so far-away text does not shimmer.
 * `drawn` / `source`: the drawn box and pixels, when the caller already has them.
 */
export function projectCanvasRegion(ctx, src, srcX, srcY, h, { canvasWidth, canvasHeight, createOffscreenCanvas, drawn: knownBox = null, source: knownSource = null }) {
  const sw = src.width, sh = src.height;
  const inv = invertHomography(h);
  if (!inv) return;

  const source = knownSource || src.getContext('2d').getImageData(0, 0, sw, sh).data;
  // Only where the flat drawing actually has pixels: the region handed in is
  // generous (shadows, slides), and every destination px costs a sample.
  const box = knownBox || drawnBox(source, sw, sh);
  if (!box) return;
  const { x0: cx0, y0: cy0, x1: cx1, y1: cy1 } = box;
  // Only the part actually drawn has to land in front of the camera: the
  // region handed in may reach past a pinned floor's horizon (V2.9.70). A
  // drawing folded past edge-on (a corner behind the camera) draws nothing
  // rather than something wrong; the tilt limits keep this from happening in use.
  const drawn = [[cx0, cy0], [cx1 + 1, cy0], [cx1 + 1, cy1 + 1], [cx0, cy1 + 1]].map(([x, y]) => projectPoint(h, srcX + x, srcY + y));
  if (drawn.some((c) => !c)) return;
  const minX = Math.max(0, Math.floor(Math.min(...drawn.map((c) => c.x)) - 1));
  const minY = Math.max(0, Math.floor(Math.min(...drawn.map((c) => c.y)) - 1));
  const maxX = Math.min(canvasWidth, Math.ceil(Math.max(...drawn.map((c) => c.x)) + 1));
  const maxY = Math.min(canvasHeight, Math.ceil(Math.max(...drawn.map((c) => c.y)) + 1));
  const dw = maxX - minX, dh = maxY - minY;
  if (dw <= 0 || dh <= 0) return;
  const out = createOffscreenCanvas(dw, dh);
  const octx = out.getContext('2d');
  const image = octx.createImageData(dw, dh);
  const dst = image.data;

  // A homography's squeeze changes smoothly and is largest at a row's ends,
  // so one grid per row, sized from its two ends, follows it closely.
  const gridFor = (Y) => {
    const squeeze = Math.max(footprintAt(inv, minX, Y), footprintAt(inv, maxX, Y));
    const n = Math.max(1, Math.min(MAX_SAMPLE_GRID, Math.ceil(squeeze - 0.25)));
    return GRIDS[n - 1];
  };

  const [i0, i1, i2, i3, i4, i5, i6, i7, i8] = inv;
  for (let y = 0; y < dh; y++) {
    const offsets = gridFor(minY + y + 0.5);
    const share = 1 / offsets.length;
    for (let x = 0; x < dw; x++) {
      let r = 0, g = 0, b = 0, a = 0;
      for (let s = 0; s < offsets.length; s++) {
        const X = minX + x + offsets[s][0];
        const Y = minY + y + offsets[s][1];
        const w = i6 * X + i7 * Y + i8;
        if (!(w > 1e-9)) continue;
        // Source px within src (pixel centres at +0.5).
        const u = (i0 * X + i1 * Y + i2) / w - srcX - 0.5;
        const v = (i3 * X + i4 * Y + i5) / w - srcY - 0.5;
        if (u < -1 || v < -1 || u > sw || v > sh) continue;
        const ux = Math.floor(u), vy = Math.floor(v);
        const fx = u - ux, fy = v - vy;
        // Premultiplied bilinear: transparent neighbours contribute nothing,
        // so edges fade out cleanly instead of picking up dark fringes.
        for (let q = 0; q < 4; q++) {
          const sx = ux + (q & 1), sy = vy + (q >> 1);
          if (sx < 0 || sy < 0 || sx >= sw || sy >= sh) continue;
          const wgt = ((q & 1) ? fx : 1 - fx) * ((q >> 1) ? fy : 1 - fy) * share;
          const o = (sy * sw + sx) * 4;
          const al = source[o + 3] * wgt;
          if (!al) continue;
          r += source[o] * al;
          g += source[o + 1] * al;
          b += source[o + 2] * al;
          a += al;
        }
      }
      if (a > 0) {
        const o = (y * dw + x) * 4;
        dst[o] = r / a;
        dst[o + 1] = g / a;
        dst[o + 2] = b / a;
        dst[o + 3] = a;
      }
    }
  }
  octx.putImageData(image, 0, 0);
  ctx.drawImage(out, minX, minY);
}

/**
 * The one entry point the object renderers call. `draw(ctx)` draws the object
 * flat, in canvas px, as it always has; `bounds` is where that flat drawing
 * can reach (canvas px, generous — shadows, strokes). With no 3D in force it
 * simply draws onto `ctx`. Otherwise it draws into a scratch canvas of that
 * region and projects it. `scalable`: see drawWithHomography.
 */
export function drawWithTransform3d(ctx, t3d, { pivot, bounds, canvasWidth, canvasHeight, createOffscreenCanvas, scalable = false }, draw) {
  if (!t3d || !createOffscreenCanvas) {
    draw(ctx, 1);
    return null;
  }
  return drawWithHomography(ctx, homographyFor(t3d, pivot, canvasWidth), { bounds, canvasWidth, canvasHeight, createOffscreenCanvas, scalable }, draw);
}

/** Largest the flat drawing is made, px across times px down (V2.9.78). */
export const MAX_FLAT_PIXELS = 8e6;
/** Most the flat drawing is enlarged before it is projected (V2.9.78). */
export const MAX_FLAT_SCALE = 4;

/**
 * How many times larger than flat the homography shows a drawing at its most
 * enlarged point among `points` (canvas px; points behind the camera
 * skipped): the forward Jacobian's longer column.
 */
export function magnificationOf(h, points) {
  let most = 0;
  points.forEach(([x, y]) => {
    const p = projectPoint(h, x, y), px = projectPoint(h, x + 1, y), py = projectPoint(h, x, y + 1);
    if (!p || !px || !py) return;
    most = Math.max(most, Math.hypot(px.x - p.x, px.y - p.y), Math.hypot(py.x - p.x, py.y - p.y));
  });
  return most;
}

/**
 * The scale the flat drawing is made at (V2.9.78): as large as the
 * projection shows it, so pinned or tilted text stays sharp where it comes
 * closer instead of a 1× drawing being enlarged, within MAX_FLAT_SCALE and
 * the MAX_FLAT_PIXELS budget. 1 where the projection only shrinks it.
 */
export function flatScaleFor(h, { x0, y0, x1, y1 }) {
  const mx = (x0 + x1) / 2, my = (y0 + y1) / 2;
  const m = magnificationOf(h, [[x0, y0], [x1, y0], [x1, y1], [x0, y1], [mx, my], [mx, y0], [mx, y1], [x0, my], [x1, my]]);
  let k = Math.max(1, Math.min(MAX_FLAT_SCALE, Math.ceil(m - 0.1)));
  const area = (x1 - x0) * (y1 - y0);
  while (k > 1 && area * k * k > MAX_FLAT_PIXELS) k -= 1;
  return k;
}

/** How many times the region may be pushed out when the drawing reaches its edge (V2.9.78). */
const MAX_REGION_GROWS = 2;

/**
 * Draws flat, then maps the drawing through the homography `h` (canvas px
 * to canvas px) — the 3D tilt above, and a layer pinned into a tracked
 * surface (./objects/pin.js). Returns `h`, or null when it drew flat.
 *
 * Nothing is cut off (V2.9.78): when the drawing reaches an edge of `bounds`
 * (a wide glow, a big pop-in, a word dragged far) that edge is pushed out
 * and the drawing made again.
 *
 * `scalable` (V2.9.78): `draw(ctx, k)` can draw the whole picture k times
 * larger, as if the canvas were k times the size with every length scaled
 * with it (text: canvasWidth and canvasHeight times k). The flat drawing is
 * then made at the scale the projection enlarges it to (flatScaleFor), so it
 * stays sharp. Without it `draw(ctx)` draws at 1×, as before. A context
 * scale is not used for this: canvas shadow blurs and offsets ignore it.
 */
export function drawWithHomography(ctx, h, { bounds, canvasWidth, canvasHeight, createOffscreenCanvas, scalable = false }, draw) {
  if (!h || !createOffscreenCanvas) {
    draw(ctx, 1);
    return null;
  }
  const lowX = -canvasWidth, lowY = -canvasHeight, highX = 2 * canvasWidth, highY = 2 * canvasHeight;
  let x0 = Math.floor(Math.max(lowX, bounds.x));
  let y0 = Math.floor(Math.max(lowY, bounds.y));
  let x1 = Math.ceil(Math.min(highX, bounds.x + bounds.width));
  let y1 = Math.ceil(Math.min(highY, bounds.y + bounds.height));
  if (x1 <= x0 || y1 <= y0) return null;
  // The flat drawing carries the target's opacity, as drawing on ctx would.
  const alpha = ctx.globalAlpha;
  for (let grows = 0; ; grows += 1) {
    const k = scalable ? flatScaleFor(h, { x0, y0, x1, y1 }) : 1;
    const fw = Math.ceil((x1 - x0) * k), fh = Math.ceil((y1 - y0) * k);
    const flat = createOffscreenCanvas(fw, fh);
    const fctx = flat.getContext('2d');
    fctx.translate(-x0 * k, -y0 * k);
    fctx.globalAlpha = alpha;
    draw(fctx, k);
    const source = fctx.getImageData(0, 0, fw, fh).data;
    const drawn = drawnBox(source, fw, fh);
    if (!drawn) return h;
    // Touching an edge that can still move out: the drawing was cut there.
    const left = drawn.x0 === 0 && x0 > lowX;
    const top = drawn.y0 === 0 && y0 > lowY;
    const right = drawn.x1 === fw - 1 && x1 < highX;
    const bottom = drawn.y1 === fh - 1 && y1 < highY;
    if ((left || top || right || bottom) && grows < MAX_REGION_GROWS) {
      // At least half the canvas a time: a drawing cut once is usually far bigger.
      const growX = Math.ceil(Math.max(x1 - x0, canvasWidth / 2));
      const growY = Math.ceil(Math.max(y1 - y0, canvasHeight / 2));
      if (left) x0 = Math.max(lowX, x0 - growX);
      if (top) y0 = Math.max(lowY, y0 - growY);
      if (right) x1 = Math.min(highX, x1 + growX);
      if (bottom) y1 = Math.min(highY, y1 + growY);
      continue;
    }
    // Flat px (u, v) sit at canvas px (x0 + u / k, y0 + v / k).
    const hk = mul(h, [1 / k, 0, x0, 0, 1 / k, y0, 0, 0, 1]);
    ctx.globalAlpha = 1;
    projectCanvasRegion(ctx, flat, 0, 0, hk, { canvasWidth, canvasHeight, createOffscreenCanvas, drawn, source });
    ctx.globalAlpha = alpha;
    return h;
  }
}

/**
 * Where a text block's flat drawing can reach before it is projected: its
 * measured box grown for outline, glow, shadow and pop-in. One rule for
 * captions and text elements, tilted or pinned; drawWithHomography pushes it
 * out further should the drawing still reach its edge.
 */
export function textProjectionBounds(box, canvasWidth) {
  const placed = { centerX: box.centerX, centerY: box.centerY, width: box.width, height: box.height, rotationDeg: box.rotationDeg || 0 };
  return rotatedBounds(placed, Math.max(box.height * 1.5, box.width * 0.25, canvasWidth * 0.08));
}

/**
 * The same text drawing options for a picture `k` times larger (V2.9.78):
 * every length follows the canvas size, so this is all a text drawing needs
 * to be drawn sharp for drawWithHomography's `scalable`.
 */
export function textOptsAtScale(opts, k) {
  return k === 1 ? opts : { ...opts, canvasWidth: opts.canvasWidth * k, canvasHeight: opts.canvasHeight * k };
}

/** A rotated box's axis-aligned bounds, grown by `margin` px on every side. */
export function rotatedBounds({ centerX, centerY, width, height, rotationDeg = 0 }, margin = 0) {
  const r = (rotationDeg * Math.PI) / 180;
  const hw = (Math.abs(width * Math.cos(r)) + Math.abs(height * Math.sin(r))) / 2 + margin;
  const hh = (Math.abs(width * Math.sin(r)) + Math.abs(height * Math.cos(r))) / 2 + margin;
  return { x: centerX - hw, y: centerY - hh, width: hw * 2, height: hh * 2 };
}
