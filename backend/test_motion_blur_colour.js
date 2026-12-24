/**
 * MOTION BLUR AND COLOUR INSIDE SCENES (V2.9.64) — Motion Studio's motion
 * blur rendered on the export's canvas and measured in pixels (a still part
 * is untouched, a fast one streaks, the streak is the same every time), and
 * the export's frames of the video shown INSIDE a motion wearing the video's
 * grade, as the main video does.
 */
import assert from 'assert';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { spawnSync } from 'child_process';
import ffmpegPath from 'ffmpeg-static';
import { createCanvas, Path2D } from '@napi-rs/canvas';
import { normalizeScene, drawMotionScene, normalizeMotionBlur, blurMoments, blurNeeded, blurSteps } from '../shared/motionStudio/index.js';
import { setMotionBlur } from '../shared/motionStudio/edit.js';
import { prepareSceneFrames } from './utils/sceneFrames.js';

if (typeof globalThis.Path2D !== 'function') globalThis.Path2D = Path2D;
let checks = 0;
const ok = (c, m) => { assert.ok(c, m); checks += 1; };
const near = (a, b, tol, m) => ok(Math.abs(a - b) <= tol, `${m} (${a} vs ${b})`);
console.log('--- Motion blur and colour inside scenes ---');

const W = 600; const H = 400;
const canvas = (w, h) => createCanvas(w, h);
function render(scene, time) {
  const c = createCanvas(W, H); const ctx = c.getContext('2d');
  drawMotionScene(ctx, scene, { width: W, height: H, time, sources: { canvas } });
  return ctx.getImageData(0, 0, W, H).data;
}
/** Along the row y: how many columns are lit at all, and how many are fully lit. */
function row(px, y) {
  let any = 0; let full = 0;
  for (let x = 0; x < W; x += 1) {
    const a = px[(y * W + x) * 4 + 3];
    if (a > 8) any += 1;
    if (a > 245) full += 1;
  }
  return { any, full };
}
const sceneOf = (...nodes) => normalizeScene({ width: W, height: H, nodes });
// A 40px square crossing 600px in one second (20px a frame at 30 fps).
const mover = (extra = {}) => ({
  id: 'sq', kind: 'shape', shape: { type: 'rect', w: 40, h: 40 }, fill: { color: '#FFFFFF' },
  transform: { x: { k: [{ t: 0, v: 0 }, { t: 1, v: 600, e: 'linear' }] }, y: 200 }, ...extra
});
const still = (extra = {}) => ({ id: 'st', kind: 'shape', shape: { type: 'rect', w: 40, h: 40 }, fill: { color: '#FFFFFF' }, transform: { x: 300, y: 200 }, ...extra });

// 1. The setting.
{
  ok(normalizeMotionBlur(null) === null && normalizeMotionBlur(false) === null, 'nothing means no blur');
  const d = normalizeMotionBlur(true);
  ok(d.shutter === 180 && d.samples === 32, 'true means the film look');
  const c = normalizeMotionBlur({ shutter: 9999, samples: 1 });
  ok(c.shutter === 720 && c.samples === 2, 'held to sensible limits');
  const m = blurMoments({ shutter: 360, samples: 3 }, 1);
  near(m[0], 1 - 1 / 60, 1e-6, 'a full-frame shutter opens half a frame before');
  near(m[2], 1 + 1 / 60, 1e-6, 'and closes half a frame after');
  ok(m[1] === 1, 'centred on the moment itself');
  ok(blurSteps({ samples: 32 }, 0) === 3 && blurSteps({ samples: 32 }, 20) === 9, 'a short travel needs few drawings');
  ok(blurSteps({ samples: 32 }, 900) === 32 && blurSteps({ samples: 8 }, 900) === 8, 'a long one as many as the quality allows');
  const s = setMotionBlur(sceneOf(mover()), 'sq', { shutter: 360 });
  ok(s.nodes[0].motionBlur.shutter === 360 && s.nodes[0].motionBlur.samples === 32, 'setMotionBlur starts from the defaults');
  ok(!setMotionBlur(s, 'sq', null).nodes[0].motionBlur, 'and null takes it off');
  ok(normalizeScene(s).nodes[0].motionBlur.shutter === 360, 'kept by the scene');
}

// 2. Only where it moves.
{
  const s = sceneOf(mover({ motionBlur: true }), still({ motionBlur: true }));
  ok(blurNeeded(s, 'sq', s.nodes[0].motionBlur, 0.5), 'a moving part needs it');
  ok(!blurNeeded(s, 'st', s.nodes[1].motionBlur, 0.5), 'a still part does not');
  ok(!blurNeeded(s, 'sq', s.nodes[0].motionBlur, 2), 'nor a part that has stopped');
  const kid = sceneOf({ id: 'g', kind: 'group', transform: { x: { k: [{ t: 0, v: 0 }, { t: 1, v: 300 }] } } }, still({ parent: 'g', motionBlur: true }));
  ok(blurNeeded(kid, 'st', kid.nodes[1].motionBlur, 0.5), 'a part carried by a moving group needs it');
}

// 3. A still part is drawn exactly as before.
{
  const a = render(sceneOf(still()), 0.5);
  const b = render(sceneOf(still({ motionBlur: { shutter: 720, samples: 32 } })), 0.5);
  ok(Buffer.compare(Buffer.from(a), Buffer.from(b)) === 0, 'still: pixel for pixel the same');
}

// 4. A fast part streaks.
{
  const sharp = row(render(sceneOf(mover()), 0.5), 200);
  const blurred = row(render(sceneOf(mover({ motionBlur: { shutter: 720, samples: 32 } })), 0.5), 200);
  near(sharp.any, 40, 2, 'sharp: the square is 40px wide');
  ok(blurred.any >= 70, `blurred: the streak covers the 40px plus about two frames' travel (${blurred.any})`);
  ok(blurred.full < sharp.full, `blurred: its edges are soft, fewer columns fully lit (${blurred.full} vs ${sharp.full})`);
  const light = row(render(sceneOf(mover({ motionBlur: { shutter: 90, samples: 32 } })), 0.5), 200);
  ok(light.any > sharp.any && light.any < blurred.any, `Light streaks less than Extra (${light.any})`);
  // The middle of the streak is covered by every moment (half a frame either
  // side is 10px, the square 40px): still solid.
  const solid = render(sceneOf(mover({ motionBlur: { shutter: 360, samples: 32 } })), 0.5);
  const px = render(sceneOf(mover({ motionBlur: { shutter: 720, samples: 32 } })), 0.5);
  const mid = (200 * W + 300) * 4;
  ok(solid[mid + 3] >= 245 && solid[mid] >= 245, `the streak's middle stays solid white (${solid[mid]}, ${solid[mid + 3]})`);
  // Smooth: along the streak no gaps between drawings (no ghost copies).
  let jump = 0;
  for (let x = 262; x < 338; x += 1) jump = Math.max(jump, Math.abs(px[(200 * W + x + 1) * 4 + 3] - px[(200 * W + x) * 4 + 3]));
  ok(jump <= 16, `the streak is smooth, no ghost steps (largest jump ${jump})`);
  // The colour stays true: a violet part's streak middle is still that violet.
  {
    const v = render(sceneOf(mover({ fill: { color: '#7C5CFF' }, motionBlur: { shutter: 360, samples: 32 } })), 0.5);
    const i = (200 * W + 300) * 4;
    ok(Math.abs(v[i] - 0x7C) <= 4 && Math.abs(v[i + 1] - 0x5C) <= 4 && Math.abs(v[i + 2] - 0xFF) <= 4, `the colour stays true (${v[i]}, ${v[i + 1]}, ${v[i + 2]})`);
    // With an outline over its fill it is drawn whole first: the same colour.
    const o = render(sceneOf(mover({ fill: { color: '#7C5CFF' }, stroke: { color: '#7C5CFF', width: 4 }, motionBlur: { shutter: 360, samples: 32 } })), 0.5);
    ok(Math.abs(o[i] - 0x7C) <= 4 && Math.abs(o[i + 1] - 0x5C) <= 4 && o[i + 3] >= 250, `an outlined part too, not added twice where they meet (${o[i]}, ${o[i + 1]}, ${o[i + 3]})`);
  }
  const again = render(sceneOf(mover({ motionBlur: { shutter: 720, samples: 32 } })), 0.5);
  ok(Buffer.compare(Buffer.from(px), Buffer.from(again)) === 0, 'the same every time (the export and the preview agree)');
  // Without a canvas factory (an old caller) it is simply drawn sharp.
  const c = createCanvas(W, H); const ctx = c.getContext('2d');
  drawMotionScene(ctx, sceneOf(mover({ motionBlur: true })), { width: W, height: H, time: 0.5 });
  near(row(ctx.getImageData(0, 0, W, H).data, 200).any, 40, 2, 'no canvas factory: drawn sharp, nothing breaks');
}

// 5. The video inside a motion wears the video's grade in the export.
{
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bhynd-motion-colour-'));
  const src = path.join(dir, 'grey.mp4');
  const made = spawnSync(ffmpegPath, ['-y', '-hide_banner', '-loglevel', 'error', '-f', 'lavfi', '-i', 'color=c=0xC8C8C8:s=320x240:d=2:r=30', '-pix_fmt', 'yuv420p', src]);
  ok(made.status === 0 && fs.existsSync(src), 'a plain light-grey test video');
  const motionLayers = [{ id: 'motion-1', start: 0, end: 1 }];
  const grey = async (videoTransform) => {
    const frames = await prepareSceneFrames({ elements: [], motionLayers, sourcePath: src, fps: 30, canvasWidth: 320, canvasHeight: 240, outDir: dir, videoTransform });
    await frames.prepare(0.5);
    const img = frames.getVideoFrame({ type: 'speaker' }, 0.5, motionLayers[0], 0.5);
    const c = createCanvas(img.width, img.height); const ctx = c.getContext('2d');
    ctx.drawImage(img, 0, 0);
    return ctx.getImageData(Math.floor(img.width / 2), Math.floor(img.height / 2), 1, 1).data[0];
  };
  const plain = await grey(null);
  const graded = await grey({ grade: { curves: { master: [[0, 0], [1, 0.5]] } } });
  near(plain, 200, 6, 'ungraded: the video inside the motion is as shot');
  ok(graded < plain * 0.65, `graded: the video inside the motion wears the grade (${graded} vs ${plain})`);
  fs.rmSync(dir, { recursive: true, force: true });
}

console.log(`All ${checks} motion blur and colour checks passed.`);
