/**
 * ADJUST AND FADES IN THE EXPORT (V2.9.27), measured on real decoded frames.
 *
 * The video's colour is ONE matrix (shared/adjust.js) for the preview's SVG
 * filter and the export's FFmpeg stage, so the exported colour must be what
 * the shared formula gives for the source colour — not merely "different".
 * A keyframed colour must change over the clip; a fade must ramp from the
 * canvas background. Pictures, texts and captions draw through shared code,
 * checked here on the server's own canvas.
 */
import assert from 'assert';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { spawn } from 'child_process';
import ffmpegPath from 'ffmpeg-static';
import { createCanvas } from '@napi-rs/canvas';
import { buildFullTimelineSegments } from './utils/graphicsFrameGenerator.js';
import { compositeGraphicsCaptionTrack } from './utils/graphicsCompositor.js';
import { applyAdjustToPixels } from '../shared/adjust.js';
import { drawImageLayer, normalizeImageLayer } from '../shared/imageLayer.js';
import { resolveTextElementParams, normalizeTextElement } from '../shared/textElement.js';
import { resolvePhraseParams } from '../shared/captionTransform.js';
import { createInterlude } from '../shared/textElement.js';

console.log('--- Adjust and Fades Export Verification (real ffmpeg renders) ---');

const W = 320, H = 568, DURATION = 4;
const SOURCE = [128, 96, 200];
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'cs-adj-'));

function run(args) {
  return new Promise((resolve, reject) => {
    const proc = spawn(ffmpegPath, args);
    let stderr = '';
    proc.stderr.on('data', (d) => { stderr += d.toString(); });
    proc.on('error', reject);
    proc.on('close', (code) => (code === 0 ? resolve() : reject(new Error(stderr.slice(-2500)))));
  });
}

const hex = SOURCE.map((v) => v.toString(16).padStart(2, '0')).join('');
const src = path.join(work, 'src.mp4');
await run(['-y', '-f', 'lavfi', '-i', `color=c=0x${hex}:s=${W}x${H}:d=${DURATION}:r=25`, '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-crf', '8', src]);

/** The mean colour of the frame's centre at `time`. */
async function colourAt(file, time) {
  const raw = path.join(work, `f-${Math.random().toString(36).slice(2)}.rgb`);
  await run(['-y', '-ss', String(time), '-i', file, '-frames:v', '1', '-f', 'rawvideo', '-pix_fmt', 'rgb24', raw]);
  const buf = fs.readFileSync(raw);
  fs.rmSync(raw, { force: true });
  const sum = [0, 0, 0];
  let n = 0;
  for (let y = Math.floor(H * 0.4); y < H * 0.6; y++) {
    for (let x = Math.floor(W * 0.4); x < W * 0.6; x++) {
      const i = (y * W + x) * 3;
      sum[0] += buf[i]; sum[1] += buf[i + 1]; sum[2] += buf[i + 2]; n++;
    }
  }
  return sum.map((s) => s / n);
}

const params = { preset: 'caps-white', fontFamily: 'Poppins', fontSize: '20', position: 'bottom', captionMode: 'sentence', animationMode: 'karaoke' };

async function render(label, videoTransform) {
  const frames = path.join(work, `fr-${label}`);
  fs.mkdirSync(frames, { recursive: true });
  const out = path.join(work, `o-${label}.mp4`);
  const vt = { ...videoTransform, timelineEnd: DURATION };
  const { captions, text } = await buildFullTimelineSegments([], { ...params, videoTransform: vt }, W, H, DURATION, frames);
  await compositeGraphicsCaptionTrack(src, captions, out, { videoTransform: vt, duration: DURATION, canvasWidth: W, canvasHeight: H, textElementSegments: text });
  return out;
}

const expected = (adjust, rgb) => Array.from(applyAdjustToPixels(new Uint8ClampedArray([...rgb, 255]), adjust)).slice(0, 3);
const near = (a, b, tol) => a.every((v, i) => Math.abs(v - b[i]) <= tol);
const fmt = (c) => `(${c.map((v) => Math.round(v)).join(', ')})`;

const base = await colourAt(src, 1);
console.log(`  source decodes as ${fmt(base)}`);

console.log('\n[Test 1] A still colour change: the export gives the shared formula\'s colour');
const ADJ = { brightness: 10, contrast: 30, saturation: -60, warmth: 40 };
const still = await colourAt(await render('still', ADJ), 2);
const want = expected(ADJ, base);
console.log(`  exported ${fmt(still)}  formula ${fmt(want)}`);
assert.ok(near(still, want, 6), `the exported colour ${fmt(still)} is not the formula's ${fmt(want)}`);
console.log('✓ The video\'s colour in the export is the preview\'s');

console.log('\n[Test 2] A keyframed colour changes over the clip');
const kf = await render('keyed', { keyframes: [
  { t: 0.5, easing: 'linear', values: { saturation: 0, warmth: 0 } },
  { t: DURATION - 0.5, easing: 'linear', values: { saturation: -100, warmth: 0 } }
] });
const early = await colourAt(kf, 0.3);
const late = await colourAt(kf, DURATION - 0.3);
const wantLate = expected({ saturation: -100 }, base);
console.log(`  start ${fmt(early)}  end ${fmt(late)}  (end formula ${fmt(wantLate)})`);
assert.ok(near(early, base, 6), 'before its first keyframe the colour is as shot');
assert.ok(near(late, wantLate, 6), 'after its last keyframe the colour is the keyed one');
console.log('✓ Keyframed colour animates in the export');

console.log('\n[Test 3] The video fades in from the background and out to it');
const faded = await render('fade', { fadeIn: 1, fadeOut: 1 });
const at = async (t) => (await colourAt(faded, t)).reduce((a, b) => a + b, 0) / 3;
const full = base.reduce((a, b) => a + b, 0) / 3;
const [a0, aHalf, aMid, aEnd] = [await at(0.02), await at(0.5), await at(2), await at(DURATION - 0.1)];
console.log(`  brightness: start ${a0.toFixed(1)}  0.5s ${aHalf.toFixed(1)}  middle ${aMid.toFixed(1)}  near end ${aEnd.toFixed(1)}  (full ${full.toFixed(1)})`);
assert.ok(a0 < full * 0.15, 'it starts from the background');
assert.ok(aHalf > full * 0.3 && aHalf < full * 0.7, 'half way through its fade in it is half way');
assert.ok(Math.abs(aMid - full) < 6, 'between its fades it is untouched');
assert.ok(aEnd < full * 0.25, 'it fades out to the background');
console.log('✓ The video\'s fades reach the export');

console.log('\n[Test 4] A picture\'s colour and fade, drawn by the shared code on the server canvas');
const pic = createCanvas(40, 40);
const pctx = pic.getContext('2d');
pctx.fillStyle = `rgb(${SOURCE.join(',')})`;
pctx.fillRect(0, 0, 40, 40);
const layer = normalizeImageLayer({ assetId: 'x.png', naturalWidth: 40, naturalHeight: 40, start: 0, end: 4, transform: { x: 50, y: 50, width: 100, scale: 1, rotation: 0, opacity: 100 }, adjust: { saturation: -100 }, fadeIn: 1 });
const draw = (time) => {
  const out = createCanvas(100, 100);
  const ctx = out.getContext('2d');
  drawImageLayer(ctx, layer, pic, { canvasWidth: 100, canvasHeight: 100, time, createOffscreenCanvas: (w, h) => createCanvas(w, h) });
  return Array.from(ctx.getImageData(50, 50, 1, 1).data);
};
const picFull = draw(2);
const picWant = expected({ saturation: -100 }, SOURCE);
console.log(`  picture at 2s ${fmt(picFull.slice(0, 3))} (formula ${fmt(picWant)}); alpha at 0.5s ${draw(0.5)[3]}`);
assert.ok(near(picFull.slice(0, 3), picWant, 2), 'the picture wears the formula\'s colour');
assert.ok(Math.abs(draw(0.5)[3] - 128) < 8, 'half way through its fade in, the picture is half seen');
console.log('✓ Pictures take their colour and fades on the server too');

console.log('\n[Test 5] A text\'s and a caption\'s fades reach their opacity');
const el = normalizeTextElement({ kind: 'overlay', start: 1, end: 5, text: 'HI', fadeIn: 1, fadeOut: 2 });
const textOpacity = (t) => resolveTextElementParams({}, el, t).opacity ?? 100; // unset = fully seen
console.log(`  text opacity: 1.5s ${textOpacity(1.5)}  3s ${textOpacity(3)}  4s ${textOpacity(4)}`);
assert.strictEqual(Math.round(textOpacity(1.5)), 50);
assert.strictEqual(Math.round(textOpacity(3)), 100);
assert.strictEqual(Math.round(textOpacity(4)), 50);
const phrase = { start: 2, end: 6, words: [], captionEventId: 'c1' };
const capOpacity = (t, extra) => resolvePhraseParams({ captionFadeIn: 2, ...extra }, phrase, t).opacity ?? 100;
console.log(`  every caption's 2s fade in, at 3s: ${capOpacity(3)};  this caption's own 1s, at 2.5s: ${capOpacity(2.5, { captionTransforms: { 'event:c1': { fadeIn: 1 } } })}`);
assert.strictEqual(Math.round(capOpacity(3)), 50);
assert.strictEqual(Math.round(capOpacity(2.5, { captionTransforms: { 'event:c1': { fadeIn: 1 } } })), 50);
console.log('✓ Texts and captions fade');

console.log('\n[Test 6] A speaker scene is the video: it wears the video\'s colour');
{
  const frames = path.join(work, 'fr-speaker');
  fs.mkdirSync(frames, { recursive: true });
  const out = path.join(work, 'o-speaker.mp4');
  const vt = { saturation: -100, timelineEnd: DURATION };
  const speaker = createInterlude({ start: 1, end: 3, text: '', background: { type: 'speaker', blur: 0, dim: 0 } });
  const { captions, text } = await buildFullTimelineSegments([], { ...params, videoTransform: vt, textElements: [speaker] }, W, H, DURATION, frames, { frameRate: 25, sourcePath: src });
  await compositeGraphicsCaptionTrack(src, captions, out, { videoTransform: vt, duration: DURATION, canvasWidth: W, canvasHeight: H, textElementSegments: text });
  const inScene = await colourAt(out, 2);
  const grey = expected({ saturation: -100 }, base);
  console.log(`  inside the scene ${fmt(inScene)}  (the video's colour ${fmt(grey)}; as shot it would be ${fmt(base)})`);
  assert.ok(near(inScene, grey, 8), `the speaker scene ${fmt(inScene)} does not wear the video's colour ${fmt(grey)}`);
  console.log('✓ The speaker scene wears the video\'s colour in the export');
}

fs.rmSync(work, { recursive: true, force: true });
console.log('\nAll adjust and fade export checks passed.');
