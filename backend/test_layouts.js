/**
 * LAYOUTS (V2.9.52, shared/layout.js): the window and the video always agree
 * (it covers it, whatever the type, size, crop and moment), one layout hands
 * over to the next, an untouched project is untouched; then REAL exports
 * compared with the picture the preview draws, still and part way in and out.
 */
import assert from 'assert';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { spawnSync } from 'child_process';
import ffmpegPath from 'ffmpeg-static';
import { createCanvas, loadImage } from '@napi-rs/canvas';
import { LAYOUT_TYPES, normalizeLayout, layoutsOf, layoutAt, layoutWindowAt, layoutTransformAt, layoutWindow, layoutSampleTimes } from '../shared/layout.js';
import { createInterlude, normalizeTextElement, isVideoCoveredAt } from '../shared/textElement.js';
import { paintScene, withScenePushes, sceneMotionSpans, scenePushesOf } from '../shared/scene.js';
import { resolveVideoTransformAtTime, isIdentityVideoTransform } from '../shared/videoTransform.js';
import { videoTransformFor } from '../shared/objects/subject.js';
import { resolveLayerStack } from '../shared/visualLayers.js';
import { tryRenderCaptionsWithGraphics } from './utils/graphicsExport.js';

let checks = 0;
const ok = (c, m) => { assert.ok(c, m); checks += 1; console.log(`✓ ${m}`); };
const make = (id, start, end, layout, more = {}) => ({ ...createInterlude({ start, end, layout, background: { type: 'color', color: '#2040C0' }, ...more }), id });

// --- The video always covers its window ------------------------------------------------
for (const { id, size } of LAYOUT_TYPES) {
  let covers = true; let still = true;
  for (const s of [size.min, size.default, size.max]) for (const focus of [0, 30, 100]) {
    const list = layoutsOf([make('a', 1, 5, { type: id, size: s, focus })]);
    for (let t = 1; t < 5; t += 0.02) {
      const w = layoutWindowAt(list, t); const v = layoutTransformAt(list, t);
      const left = 50 + v.dx - 50 * v.scale; const top = 50 + v.dy - 50 * v.scale;
      if (left > w.x + 1e-6 || top > w.y + 1e-6 || left + 100 * v.scale < w.x + w.w - 1e-6 || top + 100 * v.scale < w.y + w.h - 1e-6) covers = false;
      if (w.x < -1e-6 || w.y < -1e-6 || w.x + w.w > 100 + 1e-6 || w.y + w.h > 100 + 1e-6) still = false;
    }
    const a = layoutTransformAt(list, 1);
    if (Math.abs(a.scale - 1) > 1e-9 || Math.abs(a.dx) > 1e-9 || Math.abs(a.dy) > 1e-9) still = false;
  }
  ok(covers, `${id}: the video covers its window at every size, crop and moment`);
  ok(still, `${id}: starts from the full frame, and the window stays inside it`);
}

// --- The record -------------------------------------------------------------------------
ok(normalizeLayout(null) === null && normalizeLayout({ type: 'constructor' }) === null && normalizeLayout({ type: 'card', size: 'x', corner: 999 }).corner === 50, 'made safe');
ok(!('layout' in normalizeTextElement({ kind: 'interlude', start: 0, end: 1 })) && !('layout' in normalizeTextElement({ kind: 'overlay', layout: { type: 'card' } })), 'absent on every other scene and text');
const vt = { scale: 1 };
ok(withScenePushes(vt, [createInterlude({ start: 0, text: 'x' })]) === vt && !isIdentityVideoTransform(withScenePushes(vt, [make('a', 1, 2, { type: 'card' })])), 'a project without one is untouched');
ok(!isVideoCoveredAt([make('a', 1, 3, { type: 'card' })], 2), 'the video is not covered by it');
ok(scenePushesOf([make('a', 1, 3, { type: 'card' }, { transition: { in: { type: 'push-up' } } })]).length === 0, 'an old transition on it moves nothing');

const pair = layoutsOf([make('a', 1, 3, { type: 'card' }), make('b', 3, 5, { type: 'top' })]);
ok(layoutWindowAt(pair, 2.99).w === 78 && Math.abs(layoutWindowAt(pair, 3).w - 78) < 1e-6 && layoutWindowAt(pair, 4).w === 100, 'back to back: straight from one place to the next');
const over = layoutsOf([make('a', 1, 4, { type: 'card' }), make('b', 3, 5, { type: 'top' })]);
ok(over[0].end === 3 && layoutAt(over, 3.5).id === 'b', 'overlapping: the later one takes over');
ok(layoutSampleTimes(pair).every((t) => t >= 0.99 && t <= 5) && sceneMotionSpans(make('a', 1, 5, { type: 'card' })).length === 2, 'drawn frame by frame only where it moves');

const caption = { id: 'pic', layer: 'under-captions' };
const card = make('lay', 1, 5, { type: 'card' });
ok(resolveLayerStack({ textElements: [card], imageLayers: [caption] })[0].id === 'lay' && resolveLayerStack({ layerOrder: ['captions', 'pic'], textElements: [card], imageLayers: [caption] })[0].id === 'lay', 'under the captions and every picture, restacked project or not');

// --- Real exports, against the preview's own drawing -------------------------------------
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'cs-layout-'));
const run = (args) => { const r = spawnSync(ffmpegPath, args, { maxBuffer: 1 << 28 }); if (r.status !== 0) throw new Error(String(r.stderr).slice(-1500)); return r.stdout; };
const W = 360; const H = 640;
const off = (w, h) => createCanvas(w, h);
try {
  // A picture where every place looks different: soft colour ramps and a few blocks.
  const pic = createCanvas(W, H); const pc = pic.getContext('2d');
  const px = pc.createImageData(W, H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) px.data.set([40 + (170 * x) / W, 40 + (170 * y) / H, 120, 255], (y * W + x) * 4);
  pc.putImageData(px, 0, 0);
  pc.fillStyle = '#E0E0E0'; pc.fillRect(130, 120, 100, 100); pc.fillStyle = '#202020'; pc.fillRect(60, 420, 80, 80);
  fs.writeFileSync(path.join(work, 'p.png'), pic.toBuffer('image/png'));
  const src = path.join(work, 'src.mp4');
  run(['-y', '-loop', '1', '-i', path.join(work, 'p.png'), '-t', '9', '-r', '25', '-c:v', 'libx264', '-crf', '4', '-pix_fmt', 'yuv420p', src]);
  const frameOf = (file, t) => run(['-ss', t.toFixed(3), '-i', file, '-frames:v', '1', '-f', 'rawvideo', '-pix_fmt', 'rgba', '-']);
  const plain = createCanvas(W, H); const plainPx = plain.getContext('2d').createImageData(W, H);
  plainPx.data.set(frameOf(src, 1)); plain.getContext('2d').putImageData(plainPx, 0, 0);

  const expected = (elements, videoTransform, t) => {
    const c = createCanvas(W, H); const ctx = c.getContext('2d');
    ctx.fillStyle = '#000'; ctx.fillRect(0, 0, W, H);
    const drawn = withScenePushes(videoTransform, elements);
    ctx.save();
    ctx.setTransform(...videoTransformFor({ canvasWidth: W, canvasHeight: H, boxWidth: W, boxHeight: H, transform: resolveVideoTransformAtTime(drawn, t) }, W, H));
    ctx.drawImage(plain, 0, 0, 1, 1);
    ctx.restore();
    elements.filter((el) => t >= el.start && t < el.end).forEach((el) => paintScene(ctx, el, t, { canvasWidth: W, canvasHeight: H, createOffscreenCanvas: off, layouts: drawn.layouts, getVideoFrame: () => plain }, () => null));
    return ctx.getImageData(0, 0, W, H).data;
  };
  const compare = (got, want) => { let n = 0; for (let i = 0; i < want.length; i += 4) if (Math.abs(got[i] - want[i]) + Math.abs(got[i + 1] - want[i + 1]) + Math.abs(got[i + 2] - want[i + 2]) > 60) n += 1; return (100 * n) / (W * H); };

  const cases = [
    ['card, split, corner', [make('a', 1, 3, { type: 'card' }), make('b', 3, 5, { type: 'top' }), make('c', 6, 8, { type: 'corner' }, { background: { type: 'gradient', colors: ['#FF8800', '#0088FF'] } })], { scale: 1 }],
    ['the video itself blurred behind the card', [make('a', 1, 3, { type: 'card' }, { background: { type: 'speaker', blur: 60, dim: 30 } }), make('b', 3, 5, { type: 'bottom' }, { background: { type: 'speaker', blur: 40, dim: 0 } })], { scale: 1 }],
    ['headline, below, sides, on a zoomed video', [make('a', 0.4, 2, { type: 'headline', in: 0 }), make('b', 3, 5, { type: 'bottom', focus: 80 }), make('c', 6, 8, { type: 'left', size: 40 })], { scale: 1.3, offsetXPct: 5, offsetYPct: -4 }]
  ];
  for (const [name, elements, videoTransform] of cases) {
    const framesDir = path.join(work, name.replace(/\W/g, '')); fs.mkdirSync(framesDir);
    const out = path.join(work, `${name.replace(/\W/g, '')}.mp4`);
    const began = Date.now();
    const done = await tryRenderCaptionsWithGraphics(src, [], { fontFamily: 'Poppins', textElements: elements, videoTransform }, out, framesDir);
    assert.ok(done, `${name}: rendered`);
    console.log(`  exported in ${((Date.now() - began) / 1000).toFixed(1)}s`);
    let worst = [0, 0]; let late = 0;
    const moves = withScenePushes(null, elements).layouts;
    const moving = (t) => Math.abs(layoutTransformAt(moves, t + 0.04)?.scale - layoutTransformAt(moves, t - 0.04)?.scale) > 0.05;
    for (const f of [5, 24, 26, 29, 31, 34, 37, 50, 63, 70, 74, 76, 79, 81, 84, 87, 100, 114, 118, 122, 124, 126, 140, 152, 157, 161, 175, 190, 194, 198, 210]) {
      const t = f / 25;
      const got = frameOf(out, t - 0.01);
      const share = compare(got, expected(elements, videoTransform, t));
      // Moving fast, a frame early or late is plainly worse: it is on time, not only close.
      if (moving(t) && [-0.04, 0.04].some((d) => compare(got, expected(elements, videoTransform, t + d)) < share * 1.5)) late += 1;
      if (share > worst[0]) worst = [share, t];
    }
    ok(late === 0, `${name}: on the same frame as the preview`);
    // (About 1.5% is what compressing the test picture costs, layout or not.)
    ok(worst[0] < 2.5, `${name}: the file is what the preview draws, still and moving (at worst ${worst[0].toFixed(2)}% of pixels off, at ${worst[1]}s)`);
  }

  // A minute and a half with a layout every five seconds, moving in and out.
  const longSrc = path.join(work, 'long.mp4');
  run(['-y', '-loop', '1', '-i', path.join(work, 'p.png'), '-t', '90', '-r', '25', '-c:v', 'libx264', '-preset', 'ultrafast', '-crf', '4', '-pix_fmt', 'yuv420p', longSrc]);
  const many = Array.from({ length: 17 }, (_, i) => make(`m${i}`, 2 + i * 5, 5 + i * 5, { type: LAYOUT_TYPES[i % 7].id }));
  const longDir = path.join(work, 'long'); fs.mkdirSync(longDir);
  const longOut = path.join(work, 'longout.mp4');
  assert.ok(await tryRenderCaptionsWithGraphics(longSrc, [], { fontFamily: 'Poppins', textElements: many, videoTransform: null }, longOut, longDir), 'the long one renders');
  const off17 = [2.2, 3.5, 4.8, 42.2, 43.6, 82.2, 83.6, 84.72].map((t) => compare(frameOf(longOut, t - 0.01), expected(many, null, t)));
  ok(Math.max(...off17) < 3, `seventeen layouts in 90 seconds: all right to the last (${Math.max(...off17).toFixed(2)}%)`);
} finally { if (!process.env.KEEP) fs.rmSync(work, { recursive: true, force: true }); else console.log(work); }
console.log(`test_layouts: ${checks} checks passed`);
