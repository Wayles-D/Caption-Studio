/**
 * PINNED INTO A SURFACE (V2.9.70) — shared/objects/pin.js: a layer drawn into
 * a tracked surface's four corners, checked on real pixels through the same
 * draw calls the preview and the export make.
 */
import assert from 'assert';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { spawnSync } from 'child_process';
import { fileURLToPath } from 'url';
import ffmpegPath from 'ffmpeg-static';
import { tryRenderCaptionsWithGraphics } from './utils/graphicsExport.js';
import { setExportGpu } from './utils/graphicsCompositor.js';
import { makeSurfaceScene } from '../tests/fixtures/surfaceSynth.js';
import { createCanvas } from '@napi-rs/canvas';
import { normalizePin, pinQuadAt, pinHomographyAt, pinSpans } from '../shared/objects/pin.js';
import { projectPoint } from '../shared/transform3d.js';
import { createShapeLayer, normalizeShapeLayer, drawShapeLayer, shapeLayerMotionSpans } from '../shared/shapeLayer.js';
import { createGraphicLayer, normalizeGraphicLayer, drawGraphicLayer, graphicLayerMotionSpans } from '../shared/graphicLayer.js';
import { normalizeImageLayer, imageLayerMotionSpans } from '../shared/imageLayer.js';
import { createTextElement, normalizeTextElement, textElementPinPlacement, textElementPinSpans } from '../shared/textElement.js';

let checks = 0;
const ok = (c, m) => { assert.ok(c, m); checks += 1; };
const near = (a, b, tol, m) => ok(Math.abs(a - b) <= tol, `${m} (${a} vs ${b})`);
console.log('--- Pinned into a surface ---');

const W = 640;
const H = 360;
// A floor seen at an angle: narrow far edge, wide near edge.
const quadA = [[0.40, 0.50], [0.60, 0.50], [0.80, 0.90], [0.20, 0.90]];
const quadB = [[0.50, 0.50], [0.70, 0.50], [0.90, 0.90], [0.30, 0.90]];
const pin = { surfaceKey: 'srf1', label: 'Surface 1', samples: [{ t: 2, quad: quadA }, { t: 4, quad: quadB }] };

// 1. The data.
{
  const p = normalizePin(pin);
  ok(p && p.samples.length === 2 && p.label === 'Surface 1', 'a pin keeps its samples and name');
  ok(normalizePin({ samples: [{ t: 1, quad: [[0, 0], [1, 0]] }] }) === null, 'corners that are not four: no pin');
  ok(normalizePin(null) === null && normalizePin({}) === null, 'nothing: no pin');
  const sorted = normalizePin({ samples: [{ t: 4, quad: quadB }, { t: 2, quad: quadA }] });
  ok(sorted.samples[0].t === 2, 'samples sorted by time');
}

// 2. The corners over time.
{
  ok(pinQuadAt(pin, 1) === quadA, 'before the tracked stretch: holds the first corners');
  ok(pinQuadAt(pin, 9) === quadB, 'after it: holds the last');
  const mid = pinQuadAt(pin, 3);
  near(mid[0][0], 0.45, 1e-9, 'half way: the corners half way');
  ok(pinQuadAt(null, 3) === null, 'no pin, no corners');
}

// 3. The homography takes the box onto the corners.
{
  const box = { centerX: 320, centerY: 180, width: 200, height: 100 };
  const h = pinHomographyAt(pin, 2, box, W, H);
  const corners = [[220, 130], [420, 130], [420, 230], [220, 230]].map(([x, y]) => projectPoint(h, x, y));
  corners.forEach((c, i) => {
    near(c.x, quadA[i][0] * W, 1e-6, `box corner ${i + 1} lands on surface corner x`);
    near(c.y, quadA[i][1] * H, 1e-6, `box corner ${i + 1} lands on surface corner y`);
  });
}

// 4. Every layer kind keeps its pin through its normalizer; and its export sampling covers it.
{
  const shape = normalizeShapeLayer({ ...createShapeLayer({ start: 0, duration: 6 }), pin });
  ok(shape.pin?.samples.length === 2, 'a shape keeps its pin');
  ok(shapeLayerMotionSpans(shape).some((s) => s.start <= 2 && s.end >= 4), 'a pinned shape is sampled every frame over the tracked stretch');
  const graphic = normalizeGraphicLayer({ ...createGraphicLayer({ start: 0, duration: 6 }), pin });
  ok(graphic.pin && graphicLayerMotionSpans(graphic).some((s) => s.start <= 2 && s.end >= 4), 'a graphic keeps its pin, sampled every frame');
  const image = normalizeImageLayer({ assetId: 'a1', naturalWidth: 100, naturalHeight: 100, start: 0, end: 6, pin });
  ok(image.pin && imageLayerMotionSpans(image).some((s) => s.start <= 2 && s.end >= 4), 'a picture keeps its pin, sampled every frame');
  const text = normalizeTextElement({ ...createTextElement({ start: 0, text: 'ROAD' }), end: 6, pin });
  ok(text.pin && textElementPinSpans(text).some((s) => s.start <= 2 && s.end >= 4), 'a text keeps its pin, sampled every frame');
  ok(!normalizeShapeLayer(createShapeLayer({})).pin, 'an unpinned layer carries no pin');
  ok(pinSpans({ start: 5, end: 6, pin }).length === 0, 'a layer that starts after the stretch has no pinned span to sample');
  const placed = textElementPinPlacement(text, 3, { centerX: 320, centerY: 180, width: 120, height: 40 }, W, H);
  ok(placed?.h && placed.bounds.width > 120, 'text: a homography and room for its outline');
  ok(textElementPinPlacement({ ...text, pin: undefined }, 3, { centerX: 1, centerY: 1, width: 1, height: 1 }, W, H) === null, 'unpinned text: none');
}

// 5. Real pixels: a red shape fills the surface, nothing outside it.
const red = (data, x, y) => {
  const o = (Math.round(y) * W + Math.round(x)) * 4;
  return data[o] > 200 && data[o + 1] < 60 && data[o + 3] > 200;
};
const empty = (data, x, y) => data[(Math.round(y) * W + Math.round(x)) * 4 + 3] < 10;
const inside = (q, u, v) => {
  // Bilinear point inside the quad (u, v in 0-1).
  const top = [q[0][0] + (q[1][0] - q[0][0]) * u, q[0][1] + (q[1][1] - q[0][1]) * u];
  const bot = [q[3][0] + (q[2][0] - q[3][0]) * u, q[3][1] + (q[2][1] - q[3][1]) * u];
  return [(top[0] + (bot[0] - top[0]) * v) * W, (top[1] + (bot[1] - top[1]) * v) * H];
};
{
  const shape = normalizeShapeLayer({
    ...createShapeLayer({ kind: 'rectangle', start: 0, duration: 6 }),
    transform: { x: 50, y: 20, width: 30, height: 10 },
    appearance: { fill: { enabled: true, color: '#FF0000' }, border: { enabled: false } },
    pin
  });
  for (const [t, q] of [[2, quadA], [4, quadB], [3, pinQuadAt(pin, 3)]]) {
    const canvas = createCanvas(W, H);
    const ctx = canvas.getContext('2d');
    const g = drawShapeLayer(ctx, shape, { canvasWidth: W, canvasHeight: H, time: t, createOffscreenCanvas: (w, h) => createCanvas(w, h) });
    const { data } = ctx.getImageData(0, 0, W, H);
    ok(Array.isArray(g.homography), `t=${t}: the shape hands back the homography for its selection box`);
    [[0.5, 0.5], [0.1, 0.1], [0.9, 0.1], [0.9, 0.9], [0.1, 0.9]].forEach(([u, v]) => {
      const [x, y] = inside(q, u, v);
      ok(red(data, x, y), `t=${t}: red inside the surface at ${u},${v}`);
    });
    ok(empty(data, W * 0.5, H * 0.2), `t=${t}: nothing left where the shape sat flat`);
    ok(empty(data, q[0][0] * W - 12, q[0][1] * H + 4) && empty(data, q[1][0] * W + 12, q[1][1] * H + 4), `t=${t}: nothing outside the narrow far edge`);
  }
}

// 6. A graphic draws into the surface too.
{
  const graphic = normalizeGraphicLayer({ ...createGraphicLayer({ kind: 'highlight', start: 0, duration: 6 }), animIn: 0, animOut: 0, pin });
  const flat = createCanvas(W, H);
  drawGraphicLayer(flat.getContext('2d'), { ...graphic, pin: undefined }, { canvasWidth: W, canvasHeight: H, time: 3 });
  const pinned = createCanvas(W, H);
  const g = drawGraphicLayer(pinned.getContext('2d'), graphic, { canvasWidth: W, canvasHeight: H, time: 3, createOffscreenCanvas: (w, h) => createCanvas(w, h) });
  ok(Array.isArray(g.homography), 'a pinned graphic hands back its homography');
  const count = (c) => { const d = c.getContext('2d').getImageData(0, 0, W, H).data; let n = 0; let low = 0; for (let i = 3; i < d.length; i += 4) if (d[i] > 20) { n += 1; if (i / 4 / W > H * 0.5) low += 1; } return { n, low }; };
  const a = count(flat);
  const b = count(pinned);
  ok(a.n > 0 && b.n > 0, 'it draws both ways');
  ok(b.low / b.n > 0.95, 'pinned: it lies in the lower half, where the surface is');
}

// 7. A real export: the generated floor video, a red shape pinned to the
// floor's true corners — the MP4's own frames have it there, moving with it.
{
  setExportGpu(false);
  const here = path.dirname(fileURLToPath(import.meta.url));
  const src = path.join(here, '..', 'tests', 'fixtures', 'objects', 'surface.mp4');
  const scene = makeSurfaceScene({ createCanvas });
  const samples = [];
  for (let t = 0; t <= 3.0001; t += 1 / 15) samples.push({ t: +t.toFixed(4), quad: scene.truthAt(t) });
  const shape = normalizeShapeLayer({
    ...createShapeLayer({ kind: 'rectangle', start: 0, duration: 3 }),
    appearance: { fill: { enabled: true, color: '#FF0000' }, border: { enabled: false } },
    pin: { surfaceKey: 'srf1', label: 'Surface 1', samples }
  });
  const work = fs.mkdtempSync(path.join(os.tmpdir(), 'bhynd-pin-'));
  const out = path.join(work, 'pin.mp4');
  const params = { preset: 'caps-white', fontFamily: 'Poppins', fontSize: '20', position: 'bottom', captionMode: 'sentence', shapeLayers: [shape] };
  ok(await tryRenderCaptionsWithGraphics(src, [], params, out, path.join(work, 'frames')) === true, 'the export renders on the graphics path');
  const frame = (t) => {
    const r = spawnSync(ffmpegPath, ['-v', 'error', '-ss', String(t), '-i', out, '-frames:v', '1', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'], { maxBuffer: 1 << 26 });
    const buf = r.stdout;
    return (x, y) => { const i = (Math.round(y) * W + Math.round(x)) * 3; return [buf[i], buf[i + 1], buf[i + 2]]; };
  };
  const isRed = (c) => c[0] > 200 && c[1] < 70 && c[2] < 70;
  for (const t of [0.5, 1.5, 2.5]) {
    const f = frame(t);
    const q = scene.truthAt(t);
    [[0.5, 0.5], [0.12, 0.12], [0.88, 0.12], [0.88, 0.88], [0.12, 0.88]].forEach(([u, v]) => {
      const [x, y] = inside(q, u, v);
      ok(isRed(f(x, y)), `in the file at ${t}s: red inside the floor's corners at ${u},${v}`);
    });
    const [ox, oy] = inside(q, 0.5, -0.25);
    ok(!isRed(f(ox, oy)), `in the file at ${t}s: not red past the far edge`);
  }
  fs.rmSync(work, { recursive: true, force: true });
}

console.log(`OK — ${checks} checks`);
