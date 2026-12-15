/**
 * GRAPHICS IN THE EXPORT (V2.9.29), measured on real decoded frames: each of
 * the five pieces appears for its own span (not before it, gone after it),
 * in its colours, animating in (fewer of its pixels early in its way in than
 * at rest), and a graphic-only video (no transcript) still exports.
 */
import assert from 'assert';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { spawn } from 'child_process';
import ffmpegPath from 'ffmpeg-static';
import { buildFullTimelineSegments } from './utils/graphicsFrameGenerator.js';
import { compositeGraphicsCaptionTrack } from './utils/graphicsCompositor.js';
import { createGraphicLayer, GRAPHIC_KINDS } from '../shared/graphicLayer.js';
import { createCanvas } from '@napi-rs/canvas';

console.log('--- Graphics Export Verification (real ffmpeg renders) ---');

const W = 540, H = 960, DURATION = 5;
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'cs-gfx-'));
function run(args) {
  return new Promise((resolve, reject) => {
    const proc = spawn(ffmpegPath, args);
    let stderr = '';
    proc.stderr.on('data', (d) => { stderr += d.toString(); });
    proc.on('error', reject);
    proc.on('close', (code) => (code === 0 ? resolve() : reject(new Error(stderr.slice(-2500)))));
  });
}
const src = path.join(work, 'src.mp4');
await run(['-y', '-f', 'lavfi', '-i', `color=c=0x202833:s=${W}x${H}:d=${DURATION}:r=25`, '-c:v', 'libx264', '-pix_fmt', 'yuv420p', src]);

/** Pixels near a colour (within `tol` per channel) in the frame at `time`. */
async function countColour(file, time, rgb, tol = 40) {
  const raw = path.join(work, `f-${Math.random().toString(36).slice(2)}.rgb`);
  await run(['-y', '-ss', String(time), '-i', file, '-frames:v', '1', '-f', 'rawvideo', '-pix_fmt', 'rgb24', raw]);
  const buf = fs.readFileSync(raw);
  fs.rmSync(raw, { force: true });
  let n = 0;
  for (let i = 0; i < buf.length; i += 3) if (Math.abs(buf[i] - rgb[0]) <= tol && Math.abs(buf[i + 1] - rgb[1]) <= tol && Math.abs(buf[i + 2] - rgb[2]) <= tol) n++;
  return n;
}
const hexRgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));

const params = { preset: 'caps-white', fontFamily: 'Poppins', fontSize: '20', position: 'bottom', captionMode: 'sentence', animationMode: 'karaoke' };

for (const kind of GRAPHIC_KINDS) {
  const g = createGraphicLayer({ kind, start: 1, duration: 3, transform: { x: 50, y: 50, scale: 1.4 } });
  const frames = path.join(work, `fr-${kind}`);
  fs.mkdirSync(frames, { recursive: true });
  const out = path.join(work, `o-${kind}.mp4`);
  const p = { ...params, graphicLayers: [g] };
  const { captions, text } = await buildFullTimelineSegments([], p, W, H, DURATION, frames, { frameRate: 25 });
  await compositeGraphicsCaptionTrack(src, captions, out, { duration: DURATION, canvasWidth: W, canvasHeight: H, textElementSegments: text });
  // Its most telling colour: the accent (the card for the typed card and the photo card).
  const colour = hexRgb(kind === 'typed' || kind === 'photocard' ? g.style.panel : g.style.accent);
  const before = await countColour(out, 0.5, colour);
  const early = await countColour(out, 1.08, colour);
  const rest = await countColour(out, 2.6, colour);
  const after = await countColour(out, 4.6, colour);
  console.log(`  ${kind.padEnd(11)} accent pixels — before ${before}, way in ${early}, at rest ${rest}, after ${after}`);
  assert.ok(before < 20, `${kind}: nothing before its start`);
  assert.ok(rest > 400, `${kind}: it shows at rest, in its colour`);
  assert.ok(early < rest * 0.9, `${kind}: it animates in (fewer of its pixels early in its way in)`);
  assert.ok(after < 20, `${kind}: gone after its end`);
}
console.log('✓ Every graphic exports for its span, in its colours, animating in');

// V2.9.44: the photo card and the logo outro draw their picture in the export.
{
  const pic = createCanvas(200, 200);
  const pctx = pic.getContext('2d');
  pctx.fillStyle = '#E01010'; pctx.fillRect(0, 0, 200, 200);
  const imageSources = new Map([['pic-1', pic]]);
  for (const kind of ['photocard', 'logooutro']) {
    const frames = path.join(work, `pic-${kind}`);
    fs.mkdirSync(frames, { recursive: true });
    const out = path.join(work, `pic-${kind}.mp4`);
    const withPic = createGraphicLayer({ kind, start: 1, duration: 3, transform: { x: 50, y: 50, scale: 1.4 }, picture: { assetId: 'pic-1', naturalWidth: 200, naturalHeight: 200 } });
    const { captions, text } = await buildFullTimelineSegments([], { ...params, graphicLayers: [withPic] }, W, H, DURATION, frames, { frameRate: 25, imageSources });
    await compositeGraphicsCaptionTrack(src, captions, out, { duration: DURATION, canvasWidth: W, canvasHeight: H, textElementSegments: text });
    const red = await countColour(out, 2.6, [224, 16, 16], 50);
    console.log(`  ${kind.padEnd(11)} picture pixels at rest: ${red}`);
    assert.ok(red > 1500, `${kind}: its picture is drawn in the export`);
  }
  console.log('✓ The photo card and the logo outro export with their picture');
}

fs.rmSync(work, { recursive: true, force: true });
console.log('\nAll graphics export checks passed.');
