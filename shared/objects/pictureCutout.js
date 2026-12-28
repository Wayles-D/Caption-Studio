/**
 * CUT A PICTURE OUT OF ITS BACKGROUND (V2.9.90): the rules, apart from the
 * models and the page.
 *
 * One press: the detector says what is in the picture, the outline model
 * (MobileSAM) says which pixels it is, the edge finder (matteCore.js) works out
 * hair and fur, and the result is a see-through picture trimmed to what was
 * kept. This file holds what is decided between those steps:
 *
 *   planSubject     which of the things found is "the subject"
 *   plainBackdrop   the subject when nothing was recognised but the
 *                   background is one even colour (a logo, a drawing, a product)
 *   maskFromLogits / addMask / takeMask   the chosen area, and what a tap does
 *   cleanEdges      takes the old background's colour out of the soft edge
 *   paperEdge       the "cut with scissors" border
 *   trimBox         the kept part's own box, so it can be placed by its size
 *
 * Boxes are 0-1 of the picture; masks are Uint8Array (0-255) at their own size.
 * Pure: src/js/components/pictureCutout.js runs the models in the browser, and
 * backend/test_picture_cutout.js runs the same code in Node.
 */
import { boxMean } from './matteCore.js';
import { cleanMask } from './segmentation.js';

/** The outline model's own size: its longest side. */
export const OUTLINE_SIDE = 1024;
/** The made picture's longest side. Enough to fill a 1080 x 1920 frame. */
export const MAX_SIDE = 2400;
/** The most pixels the edge is worked out on: about a second on one core. */
export const EDGE_PIXELS = 420000;
/** A mask smaller than this part of the picture is nothing. */
const LEAST = 0.0015;

const area = (b) => b.width * b.height;
const overlap = (a, b) => Math.max(0, Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x)) * Math.max(0, Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y));

/** `w` x `h` made to fit a longest side of `side`, never enlarged. */
export function fitSize(w, h, side) {
  const s = Math.min(1, side / Math.max(w, h));
  return { width: Math.max(1, Math.round(w * s)), height: Math.max(1, Math.round(h * s)), scale: s };
}

// Things a picture is seldom OF: they are what the subject sits on or among.
const SURROUNDINGS = new Set(['dining table', 'bed', 'bench', 'couch', 'chair', 'tv']);

/**
 * What the picture is of: the boxes to outline, together. The biggest, surest
 * and most central thing, with whatever belongs to it: a rider on the horse, a
 * bag on the shoulder, the others in a group about as big.
 */
export function planSubject(detections) {
  const all = (detections || []).filter((d) => d?.box && d.confidence >= 0.35 && area(d.box) >= 0.004);
  if (!all.length) return [];
  const weight = (d) => {
    const cx = d.box.x + d.box.width / 2 - 0.5; const cy = d.box.y + d.box.height / 2 - 0.5;
    return Math.sqrt(area(d.box)) * (0.4 + d.confidence) * (1 - 0.55 * Math.min(1, Math.hypot(cx, cy) / 0.6)) * (d.class === 'person' ? 1.25 : 1) * (SURROUNDINGS.has(d.class) ? 0.25 : 1);
  };
  const main = all.reduce((a, b) => (weight(b) > weight(a) ? b : a));
  const picked = [main];
  all.forEach((d) => {
    if (d === main || SURROUNDINGS.has(d.class)) return;
    const small = Math.min(area(d.box), area(main.box));
    const touching = overlap(d.box, main.box) / small;
    // On it or held by it; or one more of the same kind, about as big.
    if (touching > 0.35 || (d.class === main.class && area(d.box) > area(main.box) * 0.45)) picked.push(d);
  });
  return picked.map((d) => d.box);
}

/**
 * When the edges of the picture are all one colour, whatever is not that colour
 * is the subject: { box, mask } (the mask by colour alone), or null when the
 * background is not plain, or nothing stands out.
 */
export function plainBackdrop({ data, width: w, height: h }) {
  const at = (x, y) => (y * w + x) * 4;
  const rim = [];
  for (let x = 0; x < w; x += 2) rim.push(at(x, 0), at(x, h - 1));
  for (let y = 0; y < h; y += 2) rim.push(at(0, y), at(w - 1, y));
  const mid = [0, 1, 2].map((c) => { const v = rim.map((i) => data[i + c]).sort((a, b) => a - b); return v[v.length >> 1]; });
  const far = (i) => Math.max(Math.abs(data[i] - mid[0]), Math.abs(data[i + 1] - mid[1]), Math.abs(data[i + 2] - mid[2]));
  const plain = rim.filter((i) => far(i) < 26).length / rim.length;
  if (plain < 0.86) return null;
  let x0 = w; let y0 = h; let x1 = -1; let y1 = -1; let n = 0; const mask = new Uint8Array(w * h);
  // Counted by row and column, so a speck of dust does not stretch the box.
  const rows = new Uint32Array(h); const cols = new Uint32Array(w);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (far(at(x, y)) > 40) { rows[y]++; cols[x]++; n++; mask[y * w + x] = 255; }
  rows.forEach((v, y) => { if (v > w * 0.004) { y0 = Math.min(y0, y); y1 = y; } });
  cols.forEach((v, x) => { if (v > h * 0.004) { x0 = Math.min(x0, x); x1 = x; } });
  if (x1 < x0 || y1 < y0 || n < w * h * 0.003) return null;
  return { box: { x: x0 / w, y: y0 / h, width: (x1 - x0 + 1) / w, height: (y1 - y0 + 1) / h }, mask };
}

/** How much of the picture's rim a mask runs along: a background runs along most of it. */
export function rimShare(mask, w, h) {
  let n = 0;
  for (let x = 0; x < w; x++) n += (mask[x] > 127) + (mask[(h - 1) * w + x] > 127);
  for (let y = 0; y < h; y++) n += (mask[y * w] > 127) + (mask[y * w + w - 1] > 127);
  return n / (2 * (w + h));
}

/** The outline model's prompt for a box and/or a point, in its own input's pixels. */
export function promptFor({ box, point }, w, h) {
  const coords = []; const labels = [];
  if (point) { coords.push(point.x * w, point.y * h); labels.push(1); }
  if (box) { coords.push(box.x * w, box.y * h, (box.x + box.width) * w, (box.y + box.height) * h); labels.push(2, 3); }
  // Without a box the model expects a padding point.
  else { coords.push(0, 0); labels.push(-1); }
  return { coords, labels };
}

/** The model's answer (one number a pixel, above 0 = it) as a clean mask. */
export function maskFromLogits(logits, width, height) {
  const out = new Uint8Array(width * height);
  for (let i = 0; i < out.length; i++) out[i] = logits[i] > 0 ? 255 : 0;
  return cleanMask(out, { width, height });
}

export const maskShare = (mask) => { let n = 0; for (let i = 0; i < mask.length; i++) if (mask[i] > 127) n++; return n / mask.length; };
export const isEmptyMask = (mask) => maskShare(mask) < LEAST;
export const addMask = (a, b) => a.map((v, i) => Math.max(v, b[i]));
/** `a` without `b` (and without the sliver a slightly different outline leaves). */
export function takeMask(a, b, width, height) {
  const out = a.map((v, i) => (b[i] > 127 ? 0 : v));
  if (maskShare(out) < maskShare(a) * 0.06) return new Uint8Array(a.length);
  return cleanMask(out, { width, height });
}
export const maskHas = (mask, width, height, p) => mask[Math.min(height - 1, Math.max(0, Math.floor(p.y * height))) * width + Math.min(width - 1, Math.max(0, Math.floor(p.x * width)))] > 127;

/** The area inside a line drawn round something ([{ x, y }], 0-1), closed from its end to its start, as a mask. */
export function loopMask(points, width, height) {
  const out = new Uint8Array(width * height); const p = points.map((q) => [Math.max(0, Math.min(1, q.x)) * width, Math.max(0, Math.min(1, q.y)) * height]);
  if (p.length < 3) return out;
  for (let y = 0; y < height; y++) {
    // Where the line crosses this row, and which way: a line crossing itself still keeps what it goes round.
    const cy = y + 0.5; const hits = [];
    for (let i = 0; i < p.length; i++) { const [ax, ay] = p[i]; const [bx, by] = p[(i + 1) % p.length]; if ((ay <= cy) !== (by <= cy)) hits.push([ax + ((cy - ay) / (by - ay)) * (bx - ax), by > ay ? 1 : -1]); }
    hits.sort((a, b) => a[0] - b[0]);
    let wind = 0;
    for (let i = 0; i < hits.length - 1; i++) { wind += hits[i][1]; if (wind) out.fill(255, y * width + Math.max(0, Math.round(hits[i][0])), y * width + Math.min(width, Math.round(hits[i + 1][0]))); }
  }
  return out;
}

/** A line drawn round something keeps it; drawn round a part that is already kept, it takes that part away. */
export function loopSubject({ mask, loop }) {
  if (isEmptyMask(loop)) return mask;
  if (!mask) return loop;
  let all = 0; let kept = 0;
  for (let i = 0; i < loop.length; i++) if (loop[i]) { all++; if (mask[i] > 127) kept++; }
  return kept > all * 0.85 ? mask.map((v, i) => (loop[i] ? 0 : v)) : addMask(mask, loop);
}

/** The detected thing under a point: the smallest, so a hat on a head can be chosen. */
export function thingAt(detections, p) {
  const hit = (detections || []).filter(({ box: b, confidence }) => confidence >= 0.35 && p.x >= b.x && p.x <= b.x + b.width && p.y >= b.y && p.y <= b.y + b.height);
  return hit.length ? hit.reduce((a, b) => (area(b.box) < area(a.box) ? b : a)).box : null;
}

/** The box round the kept part, in the mask's pixels, or null when there is none. */
export function trimBox(mask, w, h, above = 8) {
  let x0 = w; let y0 = h; let x1 = -1; let y1 = -1;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (mask[y * w + x] > above) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; y1 = y; }
  return x1 < 0 ? null : { x: x0, y: y0, width: x1 - x0 + 1, height: y1 - y0 + 1 };
}

/** A mask's box with room round it for the edge to be worked out, 0-1. */
export function edgeCrop(mask, w, h, room = 0.06) {
  const b = trimBox(mask, w, h, 127);
  if (!b) return null;
  const pad = Math.max(b.width, b.height) * room + 4;
  const x = Math.max(0, b.x - pad); const y = Math.max(0, b.y - pad);
  return { x: x / w, y: y / h, width: (Math.min(w, b.x + b.width + pad) - x) / w, height: (Math.min(h, b.y + b.height + pad) - y) / h };
}

/** A part (0-1) of a one-channel picture, at a new size. */
export function resizeMask(src, sw, sh, part, w, h) {
  const out = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) {
    const v = Math.max(0, Math.min(sh - 1, (part.y + ((y + 0.5) / h) * part.height) * sh - 0.5)); const y0 = Math.floor(v); const y1 = Math.min(sh - 1, y0 + 1); const fy = v - y0;
    for (let x = 0; x < w; x++) {
      const u = Math.max(0, Math.min(sw - 1, (part.x + ((x + 0.5) / w) * part.width) * sw - 0.5)); const x0 = Math.floor(u); const x1 = Math.min(sw - 1, x0 + 1); const fx = u - x0;
      out[y * w + x] = Math.round((src[y0 * sw + x0] * (1 - fx) + src[y0 * sw + x1] * fx) * (1 - fy) + (src[y1 * sw + x0] * (1 - fx) + src[y1 * sw + x1] * fx) * fy);
    }
  }
  return out;
}

/**
 * The kept pixels, their alpha set, and the old background taken out of the
 * soft ones: a half-kept pixel at the edge is half sky, so on another picture
 * it would show as a pale line. Its colour is taken from the solid pixels
 * beside it instead. Changes `rgba` in place.
 */
export function cleanEdges(rgba, alpha, w, h) {
  const n = w * h; const r = Math.max(4, Math.round(Math.max(w, h) * 0.006));
  const solid = new Float32Array(n);
  for (let i = 0; i < n; i++) solid[i] = alpha[i] > 245 ? 1 : 0;
  // Well inside the edge: the outermost solid pixels are still tinted.
  const inner = boxMean(solid, w, h, 1);
  for (let i = 0; i < n; i++) solid[i] = inner[i] > 0.99 ? 1 : 0;
  const near = boxMean(solid, w, h, r); const plane = new Float32Array(n);
  for (let c = 0; c < 3; c++) {
    for (let i = 0; i < n; i++) plane[i] = solid[i] * rgba[i * 4 + c];
    const sum = boxMean(plane, w, h, r);
    for (let i = 0; i < n; i++) if (!solid[i] && alpha[i] > 0 && near[i] > 0.002) {
      const a = alpha[i] / 255; const k = Math.min(1, (1 - a) * 4);
      rgba[i * 4 + c] = Math.round(rgba[i * 4 + c] * (1 - k) + (sum[i] / near[i]) * k);
    }
  }
  for (let i = 0; i < n; i++) rgba[i * 4 + 3] = alpha[i];
  return rgba;
}

/** How wide the paper border is, in pixels, for a cut-out this size. */
export const paperWidth = (w, h) => Math.max(4, Math.round(Math.max(w, h) * 0.016));

/**
 * Cut with scissors: a border of plain paper round the shape, its corners
 * rounded off as a hand would. `rgba` (with its alpha) must have paperWidth of
 * room on every side. Changes it in place.
 */
export function paperEdge(rgba, w, h, R = paperWidth(w, h), color = [250, 247, 240]) {
  const n = w * h;
  const shape = new Float32Array(n);
  for (let i = 0; i < n; i++) shape[i] = rgba[i * 4 + 3] > 100 ? 1 : 0;
  // Two averages stand in for a round brush: past about R from the shape it falls below the line.
  const wide = boxMean(boxMean(shape, w, h, Math.round(R * 0.8)), w, h, Math.round(R * 0.45));
  for (let i = 0; i < n; i++) {
    const p = Math.max(0, Math.min(1, (wide[i] - 0.06) / 0.05)); const a = rgba[i * 4 + 3] / 255; const out = a + p * (1 - a);
    if (out > 0) for (let c = 0; c < 3; c++) rgba[i * 4 + c] = Math.round((rgba[i * 4 + c] * a + color[c] * p * (1 - a)) / out);
    rgba[i * 4 + 3] = Math.round(out * 255);
  }
  return rgba;
}

/**
 * The subject of a picture, found with nobody's help. `detect()` answers the
 * things in it; `outline(prompt)` one outline: { logits, iou }. Answers
 * { mask, how, detections } (mask null when nothing stands out).
 */
export async function findSubject({ frame, width, height, detect, outline }) {
  const detections = await detect();
  const ask = async (prompt) => { const { logits, iou } = await outline(promptFor(prompt, width, height)); return { mask: maskFromLogits(logits, width, height), iou }; };
  const backdrop = plainBackdrop(frame);
  // On a plain background an outline can come back inside out: then the colour decides.
  const checked = (mask) => {
    if (!backdrop) return mask;
    let kept = 0; let plain = 0;
    for (let i = 0; i < mask.length; i++) if (mask[i] > 127) { kept++; if (!backdrop.mask[i]) plain++; }
    return plain > kept * 0.5 ? cleanMask(backdrop.mask.slice(), { width, height }) : mask;
  };
  const boxes = planSubject(detections);
  if (boxes.length) {
    let mask = null;
    for (const box of boxes.slice(0, 6)) { const got = await ask({ box }); mask = mask ? addMask(mask, got.mask) : got.mask; }
    if (!isEmptyMask(mask)) return { mask: checked(mask), how: 'things', detections };
  }
  if (backdrop) {
    const { mask } = await ask({ box: backdrop.box });
    if (!isEmptyMask(mask)) return { mask: checked(mask), how: 'backdrop', detections };
  }
  // Nothing it knows, on a busy background: the surest outline near the middle that is neither a speck nor everything.
  let best = null;
  for (const prompt of [{ box: { x: 0.12, y: 0.12, width: 0.76, height: 0.76 } }, { point: { x: 0.5, y: 0.5 } }, { point: { x: 0.5, y: 0.38 } }, { point: { x: 0.5, y: 0.65 } }]) {
    const { mask, iou } = await ask(prompt); const share = maskShare(mask);
    const score = iou * Math.min(1, share / 0.08) * (share > 0.55 || rimShare(mask, width, height) > 0.3 ? 0.2 : 1) * (maskHas(mask, width, height, { x: 0.5, y: 0.5 }) ? 1 : 0.6);
    if (!isEmptyMask(mask) && (!best || score > best.score)) best = { mask, score };
  }
  return { mask: best && best.score > 0.45 ? best.mask : null, how: 'middle', detections };
}

/** A tap: what is under it joins the chosen area, or, tapped inside the area, leaves it. */
export async function tapSubject({ mask, point, detections, width, height, outline }) {
  const inside = mask ? maskHas(mask, width, height, point) : false;
  const { logits } = await outline(promptFor({ point, box: inside ? null : thingAt(detections, point) }, width, height));
  const got = maskFromLogits(logits, width, height);
  if (isEmptyMask(got)) return mask;
  if (!mask) return got;
  return inside ? takeMask(mask, got, width, height) : addMask(mask, got);
}

/**
 * From the chosen area to the picture: the edge worked out (`matte`, given
 * matteCore's message, answers the alpha), the old background cleaned out of
 * it, a paper border if asked, trimmed (or, `whole`, as big as the original).
 * `crop(part, w, h)` answers those pixels of the original (RGBA). `matte` null keeps the plain outline.
 * `exact` (a mask) is where the edge was drawn by hand: there it stays as drawn.
 */
export async function makeCutout({ mask, maskWidth, maskHeight, width, height, crop, matte, exact = null, paper = false, whole = false }) {
  let part = edgeCrop(mask, maskWidth, maskHeight);
  if (!part) return null;
  // Whole: the part starts and ends on whole pixels of the full picture, so it lands exactly where it was.
  const full = fitSize(width, height, MAX_SIDE); const x0 = Math.floor(part.x * full.width); const y0 = Math.floor(part.y * full.height);
  const span = { width: Math.min(full.width, Math.ceil((part.x + part.width) * full.width)) - x0, height: Math.min(full.height, Math.ceil((part.y + part.height) * full.height)) - y0 };
  if (whole) part = { x: x0 / full.width, y: y0 / full.height, width: span.width / full.width, height: span.height / full.height };
  const pw = part.width * width; const ph = part.height * height;
  // The edge is worked out at a size that takes about a second...
  const k = Math.min(1, Math.sqrt(EDGE_PIXELS / (pw * ph)));
  const ew = Math.max(32, Math.round(pw * k)); const eh = Math.max(32, Math.round(ph * k));
  let edge = resizeMask(mask, maskWidth, maskHeight, part, ew, eh);
  if (matte) {
    const small = await crop(part, ew, eh);
    const plain = edge;
    edge = await matte({ rgba: small, width: ew, height: eh, coarse: plain, coarseWidth: ew, coarseHeight: eh });
    if (exact) { const drawn = boxMean(Float32Array.from(resizeMask(exact, maskWidth, maskHeight, part, ew, eh)), ew, eh, Math.max(3, Math.round(Math.max(ew, eh) * 0.012))); edge = Uint8Array.from(edge, (v, i) => (drawn[i] > 0.5 ? plain[i] : v)); }
  }
  const all = { x: 0, y: 0, width: 1, height: 1 };
  // ...and laid on the picture at its own size.
  const { width: w, height: h } = whole ? span : fitSize(pw, ph, MAX_SIDE);
  const rgba = cleanEdges(new Uint8ClampedArray(await crop(part, w, h)), resizeMask(edge, ew, eh, all, w, h), w, h);
  if (whole) {
    // As big as the original, the rest of it see-through: it can take the original's place as it is.
    const { width: W, height: H } = full;
    const data = new Uint8ClampedArray(W * H * 4);
    for (let y = 0; y < h; y++) data.set(rgba.subarray(y * w * 4, (y + 1) * w * 4), ((y + y0) * W + x0) * 4);
    if (paper) paperEdge(data, W, H, paperWidth(w, h));
    return { data, width: W, height: H, place: all };
  }
  const room = paper ? paperWidth(w, h) * 2 : 0;
  const W = w + room * 2; const H = h + room * 2;
  let out = rgba;
  if (paper) {
    out = new Uint8ClampedArray(W * H * 4);
    for (let y = 0; y < h; y++) out.set(rgba.subarray(y * w * 4, (y + 1) * w * 4), ((y + room) * W + room) * 4);
    paperEdge(out, W, H, paperWidth(w, h));
  }
  const alpha = new Uint8Array(W * H); for (let i = 0; i < alpha.length; i++) alpha[i] = out[i * 4 + 3];
  const b = trimBox(alpha, W, H);
  if (!b) return null;
  const data = new Uint8ClampedArray(b.width * b.height * 4);
  for (let y = 0; y < b.height; y++) data.set(out.subarray(((y + b.y) * W + b.x) * 4, ((y + b.y) * W + b.x + b.width) * 4), y * b.width * 4);
  // Where it sits on the original (0-1 of it): so a layer can stay exactly where it was.
  const place = { x: part.x + ((b.x - room) / w) * part.width, y: part.y + ((b.y - room) / h) * part.height, width: (b.width / w) * part.width, height: (b.height / h) * part.height };
  return { data, width: b.width, height: b.height, place };
}
