/**
 * PINNED AND TILTED TEXT STAYS SHARP AND WHOLE (V2.9.78) — shared/transform3d.js's
 * drawWithHomography, on real pixels through the export's own text renderer:
 *  1. a drawing that reaches past the region it was given is not cut off;
 *  2. text the projection enlarges is drawn large first, so its edges stay
 *     crisp (no 1× drawing blown up);
 *  3. text the projection shrinks is averaged over enough samples that it
 *     matches a true area average instead of shimmering.
 */
import assert from 'assert';
import { createCanvas } from '@napi-rs/canvas';
import { drawWithHomography, flatScaleFor, magnificationOf, textOptsAtScale, textProjectionBounds, MAX_FLAT_SCALE, MAX_FLAT_PIXELS } from '../shared/transform3d.js';
import { getCSSPreviewFromConfig } from '../shared/captionConfig.js';
import { drawCaptionFrameForExport, measureSentenceFrameForExport } from '../shared/captionGraphics.js';
import { createTextElement, textElementToPhrase, resolveTextElementParams, textElementPinPlacement } from '../shared/textElement.js';
import { registerBackendCanvasFonts } from './utils/graphicsFontLoader.js';
import { pinHomographyAt } from '../shared/objects/pin.js';

let checks = 0;
const ok = (c, m) => { assert.ok(c, m); checks += 1; console.log(`✓ ${m}`); };
const make = (w, h) => createCanvas(w, h);
console.log('--- Pinned and tilted text: sharp and whole ---');
await registerBackendCanvasFonts();

const W = 640;
const H = 360;
const alphaOf = (canvas) => canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data;
/** A homography that scales by s about (cx, cy). */
const zoomAbout = (s, cx, cy) => [s, 0, cx * (1 - s), 0, s, cy * (1 - s), 0, 0, 1];

// 1. Nothing is cut off: the drawing reaches far past the bounds it was given.
{
  const canvas = make(W, H);
  const ctx = canvas.getContext('2d');
  // A disc of radius 120 at the centre, but the region handed in is only 40 px across.
  drawWithHomography(ctx, zoomAbout(1, 0, 0), { bounds: { x: 300, y: 160, width: 40, height: 40 }, canvasWidth: W, canvasHeight: H, createOffscreenCanvas: make }, (c) => {
    c.fillStyle = '#ff0000';
    c.beginPath();
    c.arc(320, 180, 120, 0, Math.PI * 2);
    c.fill();
  });
  const d = alphaOf(canvas);
  const at = (x, y) => d[(y * W + x) * 4 + 3];
  ok(at(320, 180) > 250 && at(205, 180) > 250 && at(435, 180) > 250 && at(320, 65) > 250 && at(320, 295) > 250, 'a drawing wider than its region still comes out whole');
  ok(at(320, 30) === 0 && at(150, 180) === 0, 'and nothing outside the drawing itself');
}

// 2. The scale the flat drawing is made at follows the enlargement, within the limits.
{
  const box = { x0: 200, y0: 150, x1: 440, y1: 210 };
  ok(flatScaleFor(zoomAbout(1, 320, 180), box) === 1, 'shown at its own size: drawn at 1×');
  ok(flatScaleFor(zoomAbout(0.5, 320, 180), box) === 1, 'shown smaller: drawn at 1×');
  ok(flatScaleFor(zoomAbout(2.5, 320, 180), box) === 3, 'shown 2.5× larger: drawn at 3×');
  ok(flatScaleFor(zoomAbout(9, 320, 180), box) === MAX_FLAT_SCALE, `shown 9× larger: capped at ${MAX_FLAT_SCALE}×`);
  const huge = { x0: -W, y0: -H, x1: 2 * W * 2, y1: 2 * H * 2 };
  const k = flatScaleFor(zoomAbout(4, 320, 180), huge);
  ok((huge.x1 - huge.x0) * (huge.y1 - huge.y0) * k * k <= MAX_FLAT_PIXELS, `a huge region stays inside the ${MAX_FLAT_PIXELS / 1e6} M px budget (drawn at ${k}×)`);
  // A floor: the near edge enlarged, the far edge shrunk — the near edge decides.
  const floor = pinHomographyAt({ samples: [{ t: 0, quad: [[0.40, 0.50], [0.60, 0.50], [0.80, 0.90], [0.20, 0.90]] }] }, 0, { centerX: 320, centerY: 180, width: 200, height: 100 }, W, H);
  ok(magnificationOf(floor, [[320, 228]]) > magnificationOf(floor, [[320, 132]]), 'a floor: nearer is larger');
}

// Real text through the export renderer.
const element = createTextElement({ start: 0, text: 'ROAD SIGN' });
const params = resolveTextElementParams({ fontSize: 40 }, element, 1);
const frame = {
  canvasWidth: W, canvasHeight: H,
  activePhrase: textElementToPhrase(element), currentTime: 1,
  cssConfig: getCSSPreviewFromConfig(params), params,
  createOffscreenCanvas: make, clearCanvas: false
};
const probe = make(W, H);
const box = measureSentenceFrameForExport(probe.getContext('2d'), frame);
ok(box && box.width > 50, 'the text measures');

/** Text at canvas px through h, drawn the way the preview and export draw pinned text. */
const projected = (h, scalable) => {
  const canvas = make(W, H);
  drawWithHomography(canvas.getContext('2d'), h, { bounds: textProjectionBounds(box, W), canvasWidth: W, canvasHeight: H, createOffscreenCanvas: make, scalable },
    (c, k) => drawCaptionFrameForExport(c, scalable ? textOptsAtScale(frame, k) : frame));
  return alphaOf(canvas);
};
/** Mean alpha difference over the px either covers. */
const meanDiff = (a, b) => {
  let sum = 0, n = 0;
  for (let i = 3; i < a.length; i += 4) if (a[i] || b[i]) { sum += Math.abs(a[i] - b[i]); n += 1; }
  return sum / Math.max(1, n);
};

// 3. Enlarged 3× about the text's centre: drawn at 3× first, it matches text
// truly drawn at that size; enlarging a 1× drawing (the old way) does not.
{
  const s = 3;
  const h = zoomAbout(s, box.centerX, box.centerY);
  const sharp = projected(h, true);
  const blurry = projected(h, false);
  // The truth: the same text drawn on a 3× canvas, then shifted so its centre sits where h puts it.
  const big = make(W * s, H * s);
  drawCaptionFrameForExport(big.getContext('2d'), textOptsAtScale(frame, s));
  const truth = make(W, H);
  truth.getContext('2d').drawImage(big, -(box.centerX * s - box.centerX), -(box.centerY * s - box.centerY));
  const t = alphaOf(truth);
  const dSharp = meanDiff(sharp, t);
  const dBlurry = meanDiff(blurry, t);
  ok(dSharp < dBlurry * 0.5, `enlarged 3×: matches text drawn at that size (difference ${dSharp.toFixed(1)}, was ${dBlurry.toFixed(1)})`);
  // Crisp edges: few half-covered px for the area covered.
  const soft = (d) => { let part = 0, full = 0; for (let i = 3; i < d.length; i += 4) { if (d[i] > 250) full += 1; else if (d[i] > 5) part += 1; } return part / Math.max(1, full); };
  ok(soft(sharp) < soft(blurry) * 0.6, `enlarged 3×: edges crisp (soft-edge ratio ${soft(sharp).toFixed(3)}, was ${soft(blurry).toFixed(3)})`);
}

// 4. Shrunk to a fifth: each px averages enough samples to match the true area average.
{
  const s = 0.2;
  const h = zoomAbout(s, box.centerX, box.centerY);
  const small = projected(h, true);
  // The truth: the flat text averaged over each 5×5 block it shrinks into.
  const flat = make(W, H);
  drawCaptionFrameForExport(flat.getContext('2d'), frame);
  const f = alphaOf(flat);
  const truth = new Uint8ClampedArray(W * H * 4);
  const inv = 1 / s;
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const sx0 = (x - box.centerX) * inv + box.centerX, sy0 = (y - box.centerY) * inv + box.centerY;
      let sum = 0, n = 0;
      for (let j = 0; j < inv; j++) for (let i = 0; i < inv; i++) {
        const sx = Math.floor(sx0 + i), sy = Math.floor(sy0 + j);
        if (sx >= 0 && sy >= 0 && sx < W && sy < H) sum += f[(sy * W + sx) * 4 + 3];
        n += 1;
      }
      truth[(y * W + x) * 4 + 3] = sum / n;
    }
  }
  const d = meanDiff(small, truth);
  ok(d < 25, `shrunk 5×: close to the true average (mean difference ${d.toFixed(1)} of 255)`);
}

// 5. A pinned text element's own placement: its bounds hold the whole drawing.
{
  const pin = { surfaceKey: 's', samples: [{ t: 0, quad: [[0.2, 0.3], [0.8, 0.3], [0.9, 0.9], [0.1, 0.9]] }] };
  const placed = textElementPinPlacement({ ...element, pin }, 1, box, W, H);
  ok(placed && placed.bounds.width >= box.width * 1.5, 'a pinned text: room round it for outline, glow and pop-in');
  const canvas = make(W, H);
  drawWithHomography(canvas.getContext('2d'), placed.h, { bounds: placed.bounds, canvasWidth: W, canvasHeight: H, createOffscreenCanvas: make, scalable: true },
    (c, k) => drawCaptionFrameForExport(c, textOptsAtScale(frame, k)));
  const d = alphaOf(canvas);
  let n = 0, low = 0;
  for (let i = 3; i < d.length; i += 4) if (d[i] > 20) { n += 1; if (i / 4 / W > H * 0.3) low += 1; }
  ok(n > 500 && low / n > 0.97, 'a pinned text draws inside its surface');
}

console.log(`\nOK — ${checks} checks`);
