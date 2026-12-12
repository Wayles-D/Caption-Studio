/**
 * End-to-end export verification for CINEMATIC TEXT INTERLUDES
 * (shared/textElement.js, kind 'interlude') — a REAL ffmpeg render of a
 * moving test pattern with a tone, sampled frame by frame and sample by
 * sample.
 *
 * What an interlude must do in the exported file, and what this checks:
 *   - the picture is REPLACED for exactly [start, end): its background fills
 *     the whole frame, captions (transcript and manual) are covered, text
 *     overlays stay on top;
 *   - the video comes back afterwards;
 *   - the audio is untouched: with no sound effects the source audio stream
 *     is copied through bit for bit, interlude or not;
 *   - overlapping interludes resolve to the latest-starting one;
 *   - an interlude with no words still renders its background;
 *   - a video with no speech still gets its interludes (the graphics pipeline
 *     is the only one that can draw them).
 */
import assert from 'assert';
import fs from 'fs';
import os from 'os';
import path from 'path';
import crypto from 'crypto';
import { spawn } from 'child_process';
import ffmpegPath from 'ffmpeg-static';
import { buildFullTimelineSegments } from './utils/graphicsFrameGenerator.js';
import { compositeGraphicsCaptionTrack } from './utils/graphicsCompositor.js';
import { tryRenderCaptionsWithGraphics } from './utils/graphicsExport.js';
import { getASSStyleFromConfig } from '../shared/captionConfig.js';
import { createInterlude, getActiveTextElements, orderForCompositing, textElementFromCaption, normalizeTextElementList } from '../shared/textElement.js';
import { withScenePushes, scenePushOffsetAt } from '../shared/scene.js';
import { normalizeUploadedClip, CLIP_UPLOADS_DIR } from './utils/clipAssets.js';
import { cutZoomScaleAt } from '../shared/cutEffects.js';

console.log('--- Cinematic Text Interlude Export Verification (real ffmpeg render) ---');

const WIDTH = 360;
const HEIGHT = 640;
const DURATION = 4;
const FPS = 25;
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'cs-interlude-'));

function run(args) {
  return new Promise((resolve, reject) => {
    const proc = spawn(ffmpegPath, args);
    let stderr = '';
    proc.stderr.on('data', (d) => { stderr += d.toString(); });
    proc.on('error', reject);
    proc.on('close', (code) => (code === 0 ? resolve() : reject(new Error(stderr.slice(-2000)))));
  });
}

/** A moving, colourful test pattern plus a 440 Hz tone — nothing about it is uniform, so a full-frame fill is unmistakable. */
async function makeSourceVideo(file) {
  await run(['-y',
    '-f', 'lavfi', '-i', `testsrc2=s=${WIDTH}x${HEIGHT}:d=${DURATION}:r=${FPS}`,
    '-f', 'lavfi', '-i', `sine=frequency=440:sample_rate=48000:duration=${DURATION}`,
    '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-shortest', file]);
}

async function readFrame(file, time) {
  const raw = path.join(work, `frame-${path.basename(file)}-${Math.round(time * 1000)}.rawvideo`);
  await run(['-y', '-ss', String(time), '-i', file, '-frames:v', '1', '-f', 'rawvideo', '-pix_fmt', 'rgb24', raw]);
  const buf = fs.readFileSync(raw);
  assert.strictEqual(buf.length, WIDTH * HEIGHT * 3, 'decoded frame size must match the source dimensions');
  const px = (x, y) => { const i = (y * WIDTH + x) * 3; return [buf[i], buf[i + 1], buf[i + 2]]; };
  const count = (pred, box = [0, 0, WIDTH, HEIGHT]) => {
    let n = 0;
    for (let y = box[1]; y < box[3]; y++) for (let x = box[0]; x < box[2]; x++) if (pred(px(x, y))) n++;
    return n;
  };
  return { px, count };
}

const near = (c, [r, g, b], tol = 18) => Math.abs(c[0] - r) < tol && Math.abs(c[1] - g) < tol && Math.abs(c[2] - b) < tol;
const isWhite = (c) => near(c, [255, 255, 255]);
const isBlack = (c) => near(c, [0, 0, 0]);
const isRed = (c) => c[0] > 180 && c[1] < 80 && c[2] < 80;

/** The four corner patches — a full-frame background reaches them; nothing else does. */
function cornersAre(frame, pred) {
  const patches = [[2, 2], [WIDTH - 12, 2], [2, HEIGHT - 12], [WIDTH - 12, HEIGHT - 12]];
  return patches.every(([x0, y0]) => frame.count(pred, [x0, y0, x0 + 10, y0 + 10]) === 100);
}

async function decodeAudio(file) {
  const raw = path.join(work, `audio-${path.basename(file)}.f32`);
  await run(['-y', '-i', file, '-vn', '-f', 'f32le', '-ac', '1', '-ar', '48000', raw]);
  return new Float32Array(fs.readFileSync(raw).buffer.slice(0));
}

const baseParams = (extra = {}) => ({
  preset: 'caps-white', fontFamily: 'Poppins', fontSize: '20', position: 'bottom',
  captionMode: 'sentence', animationMode: 'karaoke',
  inactiveWordColor: '#FFFF00', activeWordColor: '#FFFF00',
  ...extra
});
const phrases = [{ start: 0, end: DURATION, breakAfterIndices: [], words: [{ word: 'CAPTION', start: 0, end: DURATION, wordIndex: 0 }] }];

// Interlude A: white, black text, [1.0, 2.0). Interlude B: black, white text,
// [2.6, 3.4). A red overlay spans A; a manual caption spans A too (it must be
// covered). C and D overlap at the end: D starts later, so D wins.
const A = createInterlude({ id: 'intl_a', start: 1.0, end: 2.0, text: 'THIS CHANGED\nEVERYTHING.', style: { fontSize: 26 } });
const B = createInterlude({ id: 'intl_b', start: 2.6, end: 3.4, text: 'NEXT', background: { color: '#000000' }, style: { activeWordColor: '#FFFFFF', inactiveWordColor: '#FFFFFF', captionAnimationType: 'none' } });
const C = createInterlude({ id: 'intl_c', start: 3.5, end: 3.96, text: '', background: { color: '#FFFFFF' } });
const D = createInterlude({ id: 'intl_d', start: 3.6, end: 3.96, text: '', background: { color: '#000000' } });
const overlay = {
  id: 'txt_red', kind: 'overlay', start: 1.0, end: 2.0, text: 'OVERLAY', enabled: true, keyframes: [],
  style: { position: 'manual', customPosX: 50, customPosY: 15, fontSize: 30, inactiveWordColor: '#FF0000', activeWordColor: '#FF0000', outlineSize: 0, shadowMode: 'none' }
};
const manualCaption = {
  id: 'mcap_x', kind: 'caption', start: 1.0, end: 2.0, text: 'MANUAL', enabled: true, keyframes: [],
  style: { position: 'manual', customPosX: 50, customPosY: 70, fontSize: 30, inactiveWordColor: '#FF0000', activeWordColor: '#FF0000' }
};

// ---------------------------------------------------------------------------
console.log('\n[Test 1] Draw order and overlap rule are defined, shared, and tested directly');
const at15 = orderForCompositing(getActiveTextElements([A, overlay, manualCaption], 1.5)).map((e) => e.id);
assert.deepStrictEqual(at15, ['mcap_x', 'intl_a', 'txt_red'], 'manual caption, then the interlude, then overlays');
const at37 = orderForCompositing(getActiveTextElements([C, D], 3.7)).map((e) => e.id);
assert.deepStrictEqual(at37, ['intl_d'], 'overlapping interludes: only the latest-starting one draws');
assert.deepStrictEqual(getActiveTextElements([C], 3.6).map((e) => e.id), ['intl_c'], 'an interlude with no words is still on screen');
// Half-open at both edges.
assert.strictEqual(getActiveTextElements([A], 0.9999).length, 0, 'just before start: not active');
assert.strictEqual(getActiveTextElements([A], 1.0).length, 1, 'exactly at start: active');
assert.strictEqual(getActiveTextElements([A], 1.9999).length, 1, 'just before end: active');
assert.strictEqual(getActiveTextElements([A], 2.0).length, 0, 'exactly at end: not active');
console.log('✓ [start, end) half-open; captions under, overlays over, latest interlude wins');

// ---------------------------------------------------------------------------
console.log('\n[Test 2] The segment stream cuts EXACTLY at the interlude edges, and its frames are opaque');
const src = path.join(work, 'src.mp4');
await makeSourceVideo(src);
const frames = path.join(work, 'frames');
fs.mkdirSync(frames, { recursive: true });
const params = baseParams({ textElements: [A, B, C, D, overlay, manualCaption] });
const layers = await buildFullTimelineSegments(phrases, params, WIDTH, HEIGHT, DURATION, frames);
const cutAt = (t) => layers.text.some((s) => Math.abs(s.start - t) < 1e-9);
[1.0, 2.0, 2.6, 3.4, 3.5, 3.6].forEach((t) => assert.ok(cutAt(t), `a text-layer segment must start exactly at ${t}s`));
console.log(`✓ ${layers.text.length} text segments, cut at every interlude edge`);

// ---------------------------------------------------------------------------
console.log('\n[Test 3] A real render: picture replaced, captions covered, overlay on top, video returns');
const out = path.join(work, 'out.mp4');
await compositeGraphicsCaptionTrack(src, layers.captions, out, {
  duration: DURATION, canvasWidth: WIDTH, canvasHeight: HEIGHT,
  textBlendMode: getASSStyleFromConfig(params).textBlendMode,
  manualCaptionSegments: layers.manualCaptions,
  textElementSegments: layers.text
});

const before = await readFrame(out, 0.52);
assert.ok(!cornersAre(before, isWhite), 'before the interlude the video is on screen');

const during = await readFrame(out, 1.52);
assert.ok(cornersAre(during, isWhite), 'during interlude A every corner is its white background');
const darkText = during.count((c) => c[0] < 70 && c[1] < 70 && c[2] < 70, [0, 200, WIDTH, 440]);
assert.ok(darkText > 300, `interlude A's black text is drawn (${darkText} dark px in the middle band)`);
const redTop = during.count(isRed, [0, 40, WIDTH, 160]);
assert.ok(redTop > 150, `the red overlay is drawn ON TOP of the interlude (${redTop} red px)`);
const redCaptionBand = during.count(isRed, [0, 400, WIDTH, 520]);
assert.strictEqual(redCaptionBand, 0, 'the red MANUAL caption is covered by the interlude');
const yellowCaption = during.count((c) => c[0] > 200 && c[1] > 200 && c[2] < 90);
assert.strictEqual(yellowCaption, 0, 'the yellow transcript caption is covered by the interlude');
console.log(`  dark text px ${darkText}, red overlay px ${redTop}, covered caption px ${redCaptionBand + yellowCaption}`);

const after = await readFrame(out, 2.28);
assert.ok(!cornersAre(after, isWhite) && !cornersAre(after, isBlack), 'after the interlude the video is back');
const afterCaption = after.count((c) => c[0] > 200 && c[1] > 200 && c[2] < 90);
assert.ok(afterCaption > 50, 'and so is the transcript caption');

const bFrame = await readFrame(out, 3.0);
assert.ok(cornersAre(bFrame, isBlack), 'interlude B fills the frame with its black background');
assert.ok(bFrame.count(isWhite, [0, 200, WIDTH, 440]) > 150, "interlude B's white text is drawn");

const overlapFrame = await readFrame(out, 3.8);
assert.ok(cornersAre(overlapFrame, isBlack), 'where C and D overlap, the later one (D, black) is what shows');
const emptyFrame = await readFrame(out, 3.52);
assert.ok(cornersAre(emptyFrame, isWhite), 'an interlude with no words still shows its background');
console.log('✓ Replaced for its span, covered captions, overlay on top, video and captions return');

// ---------------------------------------------------------------------------
console.log('\n[Test 4] Boundaries in the file: last video frame before, first interlude frame at start');
// 25 fps: frames at multiples of 0.04 s. 0.96 is the last frame before A's
// start, 1.00 the first inside; 1.96 the last inside, 2.00 the first after.
for (const [t, inside] of [[0.96, false], [1.0, true], [1.96, true], [2.0, false]]) {
  const f = await readFrame(out, t);
  assert.strictEqual(cornersAre(f, isWhite), inside, `frame at ${t}s must be ${inside ? 'the interlude' : 'the video'}`);
}
console.log('✓ Switches on the exact frame, both ways');

// ---------------------------------------------------------------------------
console.log('\n[Test 5] Audio is untouched: copied through bit for bit');
const srcAudio = await decodeAudio(src);
const outAudio = await decodeAudio(out);
const md5 = (a) => crypto.createHash('md5').update(Buffer.from(a.buffer)).digest('hex');
assert.strictEqual(outAudio.length, srcAudio.length, 'same number of audio samples');
assert.strictEqual(md5(outAudio), md5(srcAudio), 'the exported audio is identical to the source audio');
console.log(`✓ ${outAudio.length} samples, identical — the interlude never touches sound`);

// ---------------------------------------------------------------------------
console.log('\n[Test 6] A video with NO speech still gets its interludes');
const silentOut = path.join(work, 'no-words.mp4');
const ok = await tryRenderCaptionsWithGraphics(src, [], baseParams({ textElements: [A] }), silentOut, path.join(work, 'frames-nowords'));
assert.strictEqual(ok, true, 'with text elements present, an empty transcript does not force the fallback');
assert.ok(cornersAre(await readFrame(silentOut, 1.52), isWhite), 'and the interlude is in the file');
const noText = await tryRenderCaptionsWithGraphics(src, [], baseParams(), path.join(work, 'nothing.mp4'), path.join(work, 'frames-nothing'));
assert.strictEqual(noText, false, 'with nothing to draw at all, it still reports the fallback as before');
console.log('✓ Interludes render on a speechless video; an empty project still falls back');

// ---------------------------------------------------------------------------
console.log('\n[Test 7] A caption turned into text keeps its karaoke in the export, word by word');
{
  const spoken = 'changed everything so'.split(' ').map((w, i) => ({ word: w, start: 1 + i * 0.5, end: 1 + i * 0.5 + 0.45 }));
  const event = { id: 'cap_k', start: 1, end: 2.45, wordIndices: [0, 1, 2], breakAfterIndices: [] };
  const fromCaption = textElementFromCaption({ kind: 'overlay', event, words: spoken });
  const kDir = path.join(work, 'frames-karaoke');
  fs.mkdirSync(kDir, { recursive: true });
  const { text } = await buildFullTimelineSegments([], baseParams({ preset: 'bold-yellow', activeWordColor: '#FFFF00', inactiveWordColor: '#FFFFFF', textElements: [fromCaption] }), WIDTH, HEIGHT, DURATION, kDir);
  // Cut at every spoken word edge, exactly as the caption stream is.
  [1.45, 1.5, 1.95, 2.0].forEach((t) => assert.ok(text.some((s) => Math.abs(s.start - t) < 1e-9), `a segment must start at the word edge ${t}s`));
  const { createCanvas, loadImage } = await import('@napi-rs/canvas');
  const highlightX = async (t) => {
    const seg = text.find((s) => s.start <= t && s.end > t);
    const img = await loadImage(seg.file);
    const c = createCanvas(WIDTH, HEIGHT); const ctx = c.getContext('2d'); ctx.drawImage(img, 0, 0);
    const d = ctx.getImageData(0, 0, WIDTH, HEIGHT).data;
    let sum = 0, n = 0;
    for (let i = 0; i < d.length; i += 4) if (d[i + 3] > 200 && d[i] > 200 && d[i + 1] > 200 && d[i + 2] < 90) { sum += (i / 4) % WIDTH; n++; }
    return n ? sum / n : null;
  };
  const [x1, x2, x3] = [await highlightX(1.1), await highlightX(1.6), await highlightX(2.1)];
  console.log(`  highlight centre: word 1 ${x1?.toFixed(0)}px, word 2 ${x2?.toFixed(0)}px, word 3 ${x3?.toFixed(0)}px`);
  assert.ok(x1 != null && x2 != null && x3 != null && x1 < x2 && x2 < x3, 'the highlight moves across the words in spoken order');
}
console.log('✓ Word timing reaches the file: the highlight follows the speech');

// ---------------------------------------------------------------------------
console.log('\n[Test 8] On a 29.97 fps video, every frame at an off-grid edge matches the preview rule');
{
  const ntscSrc = path.join(work, 'src-ntsc.mp4');
  await run(['-y', '-f', 'lavfi', '-i', `testsrc2=s=${WIDTH}x${HEIGHT}:d=${DURATION}:r=30000/1001`,
    '-c:v', 'libx264', '-pix_fmt', 'yuv420p', ntscSrc]);
  const { getVideoInfo } = await import('./utils/graphicsCompositor.js');
  const info = await getVideoInfo(ntscSrc);
  assert.strictEqual(info.frameRate, '30000/1001', 'the frame rate is read exactly');
  const fps = 30000 / 1001;
  // Starts and ends chosen to fall BETWEEN frames, where the old fixed 20 ms
  // grid could land on the wrong side of a frame.
  const spans = [[0.513, 1.271], [1.9, 2.66], [3.047, 3.518]];
  const els = spans.map(([s, e], i) => createInterlude({ id: `intl_n${i}`, start: s, end: e, text: '' }));
  const nDir = path.join(work, 'frames-ntsc');
  fs.mkdirSync(nDir, { recursive: true });
  const layers2 = await buildFullTimelineSegments(phrases, baseParams({ textElements: els }), WIDTH, HEIGHT, DURATION, nDir);
  const nOut = path.join(work, 'out-ntsc.mp4');
  await compositeGraphicsCaptionTrack(ntscSrc, layers2.captions, nOut, {
    duration: DURATION, canvasWidth: WIDTH, canvasHeight: HEIGHT, frameRate: info.frameRate,
    textBlendMode: getASSStyleFromConfig(baseParams()).textBlendMode,
    manualCaptionSegments: layers2.manualCaptions, textElementSegments: layers2.text
  });
  let checked = 0;
  for (const [s, e] of spans) {
    for (const edge of [s, e]) {
      const k0 = Math.floor(edge * fps);
      for (let k = k0 - 2; k <= k0 + 2; k++) {
        const t = k / fps;
        const expected = spans.some(([a, b]) => t >= a && t < b); // the preview's own rule
        // Accurate seek returns the first frame at or after the time, so ask just before it.
        const f = await readFrame(nOut, Math.max(0, t - 0.004));
        assert.strictEqual(cornersAre(f, isWhite), expected, `frame ${k} (${t.toFixed(4)}s) must ${expected ? '' : 'not '}be the interlude`);
        checked++;
      }
    }
  }
  console.log(`  ${checked} frames around ${spans.length * 2} off-grid edges`);
}
console.log('✓ Every frame agrees with the preview, on the video\'s own frame grid');

// ---------------------------------------------------------------------------
console.log('\n[Test 9] A render that fell back to the subtitle burn still gets its interludes');
{
  // Stands in for the ASS-burned file: the source video, captions and all.
  const { compositeTextElementsOnto } = await import('./utils/graphicsExport.js');
  const withText = path.join(work, 'fallback-with-text.mp4');
  const added = await compositeTextElementsOnto(src, baseParams({ textElements: [A, overlay] }), withText, path.join(work, 'frames-fallback'));
  assert.strictEqual(added, true, 'text elements were composited onto the fallback render');
  const f = await readFrame(withText, 1.52);
  assert.ok(cornersAre(f, isWhite), 'the interlude is in the file');
  assert.ok(f.count(isRed, [0, 40, WIDTH, 160]) > 150, 'and the overlay on top of it');
  assert.ok(!cornersAre(await readFrame(withText, 0.52), isWhite), 'the burned video is untouched outside it');
  const a1 = await decodeAudio(src), a2 = await decodeAudio(withText);
  assert.strictEqual(md5(a2), md5(a1), 'the already-mixed audio is copied through untouched');
  const none = await compositeTextElementsOnto(src, baseParams(), path.join(work, 'nothing2.mp4'), path.join(work, 'frames-none2'));
  assert.strictEqual(none, false, 'nothing to add: reports so, writes nothing');
  assert.ok(!fs.existsSync(path.join(work, 'nothing2.mp4')));
}
console.log('✓ Overlays and interludes survive a fallback render, audio untouched');

// ---------------------------------------------------------------------------
console.log('\n[Test 10] Scenes (V2.9.20): a slide-up transition, a gradient and a picture reach the file');
{
  const { createCanvas } = await import('@napi-rs/canvas');
  // A red scene sliding up over the video in its first 0.6 s, then a
  // gradient scene that leaves with a slide down, then a picture scene.
  const slide = createInterlude({ start: 0.4, end: 1.8, text: '', background: { type: 'color', color: '#FF0000' }, transition: { in: { type: 'slide-up', duration: 0.6 } } });
  const grad = createInterlude({ start: 1.8, end: 2.8, text: '', background: { type: 'gradient', colors: ['#0000FF', '#00FF00'], angle: 180 } });
  const pic = createInterlude({ start: 2.8, end: 3.8, text: '', background: { type: 'picture', assetId: 'scene-pic', move: 'none', dim: 0 } });
  const picture = createCanvas(40, 40);
  const pctx = picture.getContext('2d');
  pctx.fillStyle = '#FF00FF';
  pctx.fillRect(0, 0, 40, 40);
  const sceneParams = baseParams({ textElements: [slide, grad, pic] });
  const sceneLayers = await buildFullTimelineSegments(phrases, sceneParams, WIDTH, HEIGHT, DURATION, path.join(work, 'frames-scenes'), { frameRate: FPS, imageSources: new Map([['scene-pic', picture]]) });
  const sceneOut = path.join(work, 'scenes.mp4');
  await compositeGraphicsCaptionTrack(src, sceneLayers.captions, sceneOut, {
    duration: DURATION, canvasWidth: WIDTH, canvasHeight: HEIGHT,
    textBlendMode: getASSStyleFromConfig(sceneParams).textBlendMode,
    manualCaptionSegments: sceneLayers.manualCaptions,
    textElementSegments: sceneLayers.text
  });
  const isPureRed = (c) => c[0] > 200 && c[1] < 50 && c[2] < 50;
  // Half-way through the 0.6 s slide (eased: three quarters up): red from the bottom up, the video still at the top.
  const mid = await readFrame(sceneOut, 0.7);
  const bottomRed = mid.count(isPureRed, [0, HEIGHT - 60, WIDTH, HEIGHT]);
  // (The test pattern has red in it too, so "still the video" is checked against the source itself.)
  const source = await readFrame(src, 0.7);
  let same = 0;
  for (let y = 0; y < 60; y++) for (let x = 0; x < WIDTH; x++) if (near(mid.px(x, y), source.px(x, y), 40)) same++;
  assert.ok(bottomRed > WIDTH * 55, `mid-slide the bottom of the frame is the red scene (${bottomRed} px)`);
  assert.ok(same > WIDTH * 60 * 0.8, `mid-slide the top is still the video (${same} of ${WIDTH * 60} px match the source)`);
  // Earlier in the slide, less of it is up.
  const early = await readFrame(sceneOut, 0.5);
  const redRows = (f) => { let rows = 0; for (let y = 0; y < HEIGHT; y += 4) if (f.count(isPureRed, [0, y, WIDTH, y + 1]) > WIDTH * 0.9) rows++; return rows; };
  assert.ok(redRows(early) < redRows(mid), `the scene rises over time (${redRows(early)} → ${redRows(mid)} red rows of ${HEIGHT / 4})`);
  // Fully in.
  const full = await readFrame(sceneOut, 1.6);
  assert.ok(cornersAre(full, isRed), 'after the slide the red scene fills the frame');
  // The gradient: blue at the top, green at the bottom.
  const g = await readFrame(sceneOut, 2.3);
  assert.ok(g.px(WIDTH / 2, 4)[2] > 200 && g.px(WIDTH / 2, 4)[1] < 60, `the gradient starts blue at the top (${g.px(WIDTH / 2, 4)})`);
  assert.ok(g.px(WIDTH / 2, HEIGHT - 5)[1] > 200 && g.px(WIDTH / 2, HEIGHT - 5)[2] < 60, `and ends green at the bottom (${g.px(WIDTH / 2, HEIGHT - 5)})`);
  // The picture covers the frame.
  assert.ok(cornersAre(await readFrame(sceneOut, 3.3), (c) => c[0] > 200 && c[1] < 60 && c[2] > 200), 'the picture scene fills the frame with its picture');
}
console.log('✓ Scene transitions, gradients and pictures are in the exported file');

console.log('\n[Test 11] Scenes part 2: a push moves the video itself away; shards lock into place');
{
  // A red scene pushing up over 0.6 s from 0.4 s, then one coming in as shards.
  const push = createInterlude({ start: 0.4, end: 1.8, text: '', background: { type: 'color', color: '#FF0000' }, transition: { in: { type: 'push-up', duration: 0.6 } } });
  const shards = createInterlude({ start: 2, end: 3.4, text: '', background: { type: 'color', color: '#FF0000' }, transition: { in: { type: 'shards', duration: 0.8 } } });
  const pushParams = baseParams({ textElements: [push, shards] });
  const layers = await buildFullTimelineSegments(phrases, pushParams, WIDTH, HEIGHT, DURATION, path.join(work, 'frames-push'), { frameRate: FPS });
  const out = path.join(work, 'push.mp4');
  await compositeGraphicsCaptionTrack(src, layers.captions, out, {
    duration: DURATION, canvasWidth: WIDTH, canvasHeight: HEIGHT, frameRate: String(FPS),
    // What graphicsExport.js hands the compositor.
    videoTransform: withScenePushes(undefined, normalizeTextElementList(pushParams.textElements)),
    textBlendMode: getASSStyleFromConfig(pushParams).textBlendMode,
    manualCaptionSegments: layers.manualCaptions,
    textElementSegments: layers.text
  });
  // Mid-push the top of the frame is the source picture moved up by the
  // push's own amount: output row y shows source row y + shift. The frame
  // at 0.72 s (on the 25 fps grid; reading at 0.70 lands on it for certain).
  const t = 0.72;
  const shift = Math.round((scenePushOffsetAt([push], t).yPct / -100) * HEIGHT);
  assert.ok(shift > HEIGHT * 0.3 && shift < HEIGHT * 0.95, `the push is part-way at ${t}s (${shift} px)`);
  const mid = await readFrame(out, t - 0.02);
  const source = await readFrame(src, t - 0.02);
  const matchAt = (off) => {
    let same = 0;
    for (let y = 0; y < 40; y++) for (let x = 0; x < WIDTH; x += 2) if (near(mid.px(x, y), source.px(x, y + off), 40)) same++;
    return same / (40 * WIDTH / 2);
  };
  // A few px of slack: ffmpeg joins the sampled path with straight lines.
  const best = Math.max(...[-3, 0, 3].map((d) => matchAt(Math.min(HEIGHT - 41, shift + d))));
  assert.ok(best > 0.8, `the video has moved up with the scene (${(best * 100).toFixed(0)}% of the top rows match the source ${shift} px lower)`);
  assert.ok(matchAt(0) < best - 0.2, `and is not where it was (${(matchAt(0) * 100).toFixed(0)}% match unmoved)`);
  // Once the scene is fully in, it fills the frame; after it the video is back in place.
  assert.ok(cornersAre(await readFrame(out, 1.5), isRed), 'after the push the scene fills the frame');
  const after = await readFrame(out, 1.9);
  const back = await readFrame(src, 1.9);
  let same = 0;
  for (let y = 0; y < HEIGHT; y += 8) for (let x = 0; x < WIDTH; x += 8) if (near(after.px(x, y), back.px(x, y), 40)) same++;
  assert.ok(same > (HEIGHT / 8) * (WIDTH / 8) * 0.85, 'after the scene the video is back where it was');
  // Shards: part of the scene mid-way, all of it once they lock.
  const redShare = (f) => f.count(isRed, [0, 0, WIDTH, HEIGHT]) / (WIDTH * HEIGHT);
  const part = redShare(await readFrame(out, 2.3));
  assert.ok(part > 0.05 && part < 0.9, `mid-shards some pieces are in, not all (${(part * 100).toFixed(0)}% red)`);
  assert.ok(cornersAre(await readFrame(out, 3), isRed), 'once the shards lock the scene fills the frame');
}
console.log('✓ A push moves the video with the scene in the exported file; shards lock into place');

console.log('\n[Test 11b] A page peel: the scene lies down from the top-left; the video shows where it is still lifted');
{
  const peel = createInterlude({ start: 0.4, end: 1.8, text: '', background: { type: 'color', color: '#FF0000' }, transition: { in: { type: 'peel', duration: 0.8 }, out: { type: 'peel', duration: 0.4 } } });
  const params = baseParams({ textElements: [peel] });
  const layers = await buildFullTimelineSegments(phrases, params, WIDTH, HEIGHT, DURATION, path.join(work, 'frames-peel'), { frameRate: FPS });
  const out = path.join(work, 'peel.mp4');
  await compositeGraphicsCaptionTrack(src, layers.captions, out, {
    duration: DURATION, canvasWidth: WIDTH, canvasHeight: HEIGHT, frameRate: String(FPS),
    textBlendMode: getASSStyleFromConfig(params).textBlendMode,
    manualCaptionSegments: layers.manualCaptions,
    textElementSegments: layers.text
  });
  const mid = await readFrame(out, 0.7);
  assert.ok(isRed(mid.px(3, 3)), `mid-peel the laid part (top-left) is the scene (${mid.px(3, 3)})`);
  assert.ok(!isRed(mid.px(WIDTH - 4, HEIGHT - 4)), `and the lifted corner (bottom-right) still shows the video (${mid.px(WIDTH - 4, HEIGHT - 4)})`);
  // The flap: the paper's light back, somewhere along the fold.
  const light = mid.count((c) => c[0] > 190 && c[1] > 190 && c[2] > 180, [0, 0, WIDTH, HEIGHT]);
  assert.ok(light > WIDTH * HEIGHT * 0.02, `the folded flap shows the page's light back (${light} px)`);
  assert.ok(cornersAre(await readFrame(out, 1.3), isRed), 'once laid down the scene fills the frame');
}
console.log('✓ A page peel lays the scene down in the exported file');

console.log('\n[Test 12] Scenes part 2: a b-roll clip plays (and loops) behind a scene; the speaker, blurred');
{
  // A clip that is red for 1 s, then green for 1 s — uploaded the way the app
  // does it (re-encoded by clipAssets.js), so its length is the server's.
  const rawClip = path.join(work, 'clip-raw.mp4');
  await run(['-y',
    '-f', 'lavfi', '-i', 'color=c=red:s=200x120:d=1:r=25',
    '-f', 'lavfi', '-i', 'color=c=lime:s=200x120:d=1:r=25',
    '-filter_complex', '[0:v][1:v]concat=n=2:v=1[v]', '-map', '[v]', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', rawClip]);
  const clip = await normalizeUploadedClip(rawClip);
  assert.ok(Math.abs(clip.duration - 2) < 0.1, `the stored clip keeps its length (${clip.duration}s)`);
  assert.ok(!fs.existsSync(rawClip), 'the upload itself is removed once stored');
  try {
    // A 3 s scene: the clip plays from its start and loops after 2 s.
    const broll = createInterlude({ start: 0.4, end: 3.4, text: '', background: { type: 'clip', assetId: clip.assetId, duration: clip.duration, dim: 0 } });
    const params = baseParams({ textElements: [broll] });
    const layers = await buildFullTimelineSegments(phrases, params, WIDTH, HEIGHT, DURATION, path.join(work, 'frames-clip'), { frameRate: FPS, sourcePath: src });
    const out = path.join(work, 'clip.mp4');
    await compositeGraphicsCaptionTrack(src, layers.captions, out, {
      duration: DURATION, canvasWidth: WIDTH, canvasHeight: HEIGHT, frameRate: String(FPS),
      textBlendMode: getASSStyleFromConfig(params).textBlendMode,
      manualCaptionSegments: layers.manualCaptions,
      textElementSegments: layers.text
    });
    const isGreen = (c) => c[1] > 180 && c[0] < 80 && c[2] < 80;
    assert.ok(cornersAre(await readFrame(out, 0.9), isRed), '0.5 s into the scene the clip is in its red second, filling the frame');
    assert.ok(cornersAre(await readFrame(out, 1.9), isGreen), '1.5 s in, its green second');
    assert.ok(cornersAre(await readFrame(out, 2.9), isRed), '2.5 s in, it has looped back to red');
  } finally {
    fs.rmSync(path.join(CLIP_UPLOADS_DIR, clip.assetId), { force: true });
  }

  // The speaker, blurred: the same picture as the video at that moment, softened.
  const speaker = createInterlude({ start: 1, end: 2, text: '', background: { type: 'speaker', blur: 70, dim: 0 } });
  const sParams = baseParams({ textElements: [speaker] });
  const sLayers = await buildFullTimelineSegments(phrases, sParams, WIDTH, HEIGHT, DURATION, path.join(work, 'frames-speaker'), { frameRate: FPS, sourcePath: src });
  const sOut = path.join(work, 'speaker.mp4');
  await compositeGraphicsCaptionTrack(src, sLayers.captions, sOut, {
    duration: DURATION, canvasWidth: WIDTH, canvasHeight: HEIGHT, frameRate: String(FPS),
    textBlendMode: getASSStyleFromConfig(sParams).textBlendMode,
    manualCaptionSegments: sLayers.manualCaptions,
    textElementSegments: sLayers.text
  });
  const blurred = await readFrame(sOut, 1.5);
  const sharp = await readFrame(src, 1.5);
  // Sharpness: squared steps between neighbouring pixels (a blur spreads a
  // hard edge into a ramp of small steps, so this falls; a plain sum would not).
  const edges = (f) => {
    let sum = 0;
    for (let y = 20; y < HEIGHT - 20; y += 6) for (let x = 20; x < WIDTH - 21; x++) {
      const a = f.px(x, y); const b = f.px(x + 1, y);
      sum += (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2;
    }
    return sum;
  };
  const mean = (f) => {
    const m = [0, 0, 0]; let n = 0;
    for (let y = 0; y < HEIGHT; y += 4) for (let x = 0; x < WIDTH; x += 4) { const c = f.px(x, y); m[0] += c[0]; m[1] += c[1]; m[2] += c[2]; n++; }
    return m.map((v) => v / n);
  };
  assert.ok(edges(blurred) < edges(sharp) * 0.25, `the speaker scene is soft (${edges(blurred)} vs ${edges(sharp)} edge energy)`);
  const [mb, ms] = [mean(blurred), mean(sharp)];
  assert.ok(mb.every((v, i) => Math.abs(v - ms[i]) < 30), `and it is the speaker's own picture (mean colour ${mb.map(Math.round)} vs ${ms.map(Math.round)})`);
  // Outside the scene, the video is sharp as ever.
  const before = await readFrame(sOut, 0.5);
  assert.ok(edges(before) > edges(sharp) * 0.8, 'before the scene the video is untouched');
}
console.log('✓ A b-roll clip plays and loops behind its scene; the speaker shows blurred');

console.log('\n[Test 13] Scenes part 2: effects at the video\'s own cuts (flash, blur, zoom punch) in a real export');
{
  // The video cut once: 0–1.5 s then 2.5–4 s of the source, so the join sits
  // at 1.5 s on the timeline and shows source 2.5 s after it.
  const videoEdits = { segments: [{ id: 'a', sourceIn: 0, sourceOut: 1.5 }, { id: 'b', sourceIn: 2.5, sourceOut: 4 }] };
  const exportWith = async (name, cutEffects) => {
    const out = path.join(work, `cut-${name}.mp4`);
    const ok = await tryRenderCaptionsWithGraphics(src, [], baseParams({ videoEdits, cutEffects }), out, path.join(work, `frames-cut-${name}`));
    assert.strictEqual(ok, true, `the ${name} export renders through the graphics pipeline`);
    return out;
  };
  // The sharpness measure Test 12 uses: squared steps between neighbours.
  const steps = (f) => {
    let sum = 0;
    for (let y = 20; y < HEIGHT - 20; y += 6) for (let x = 20; x < WIDTH - 21; x++) {
      const a = f.px(x, y); const b = f.px(x + 1, y);
      sum += (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2;
    }
    return sum;
  };
  const sameAs = (a, b, map = (x, y) => [x, y]) => {
    let same = 0; let n = 0;
    for (let y = 8; y < HEIGHT - 8; y += 8) for (let x = 8; x < WIDTH - 8; x += 8) {
      const [sx, sy] = map(x, y);
      if (sx < 0 || sy < 0 || sx >= WIDTH || sy >= HEIGHT) continue;
      n++;
      if (near(a.px(x, y), b.px(Math.round(sx), Math.round(sy)), 45)) same++;
    }
    return same / n;
  };

  // FLASH for every cut: white at the join, gone after it.
  const flash = await exportWith('flash', { all: { type: 'flash', duration: 0.4 } });
  const white = (await readFrame(flash, 1.5)).count((c) => c[0] > 225 && c[1] > 225 && c[2] > 225) / (WIDTH * HEIGHT);
  assert.ok(white > 0.8, `the first frame after the cut is the white flash (${(white * 100).toFixed(0)}% white)`);
  const settled = sameAs(await readFrame(flash, 2.18), await readFrame(src, 3.18));
  assert.ok(settled > 0.9, `after the flash the picture is the source after the cut (${(settled * 100).toFixed(0)}% match)`);
  const beforeCut = sameAs(await readFrame(flash, 1.0), await readFrame(src, 1.0));
  assert.ok(beforeCut > 0.9, `before the cut nothing is touched (${(beforeCut * 100).toFixed(0)}% match)`);

  // BLUR on this one cut: the new shot starts soft, then is sharp again.
  const blur = await exportWith('blur', { bySegment: { b: { type: 'blur', duration: 0.6 } } });
  const softAtCut = steps(await readFrame(blur, 1.5));
  const sharpSource = steps(await readFrame(src, 2.5));
  assert.ok(softAtCut < sharpSource * 0.5, `at the cut the new shot is soft (${softAtCut} vs ${sharpSource})`);
  const sharpAfter = sameAs(await readFrame(blur, 2.3), await readFrame(src, 3.3));
  assert.ok(sharpAfter > 0.9, `and sharp once it settles (${(sharpAfter * 100).toFixed(0)}% match)`);

  // ZOOM PUNCH: the frame after the cut is the new shot, closer (scaled about the centre).
  const zoom = await exportWith('zoom', { all: { type: 'zoom-punch', duration: 0.6 } });
  const t = 1.56;
  const scale = cutZoomScaleAt([{ at: 1.5, duration: 0.6 }], t);
  assert.ok(scale > 1.05, `the punch is still well in at ${t}s (×${scale.toFixed(3)})`);
  const zf = await readFrame(zoom, t - 0.02);
  const zs = await readFrame(src, 2.5 + (t - 1.5) - 0.02);
  const cx = WIDTH / 2; const cy = HEIGHT / 2;
  const zoomed = sameAs(zf, zs, (x, y) => [cx + (x - cx) / scale, cy + (y - cy) / scale]);
  const unzoomed = sameAs(zf, zs);
  assert.ok(zoomed > 0.8 && zoomed > unzoomed + 0.15, `the new shot is punched in (×${scale.toFixed(3)}: ${(zoomed * 100).toFixed(0)}% match zoomed, ${(unzoomed * 100).toFixed(0)}% unzoomed)`);
  const zoomBack = sameAs(await readFrame(zoom, 2.4), await readFrame(src, 3.4));
  assert.ok(zoomBack > 0.9, `and settles back to its own size (${(zoomBack * 100).toFixed(0)}% match)`);
}
console.log('✓ Flash, blur and zoom punch at a cut are in the exported file');

console.log('\n[Test 13b] V2.9.35: transitions BETWEEN the two shots at a cut (page peel, crossfade, push) in a real export');
{
  // A source in colours: red 0–1 s, magenta 1–1.6 s, green 1.6–2.5 s, blue 2.5–4 s.
  // Cut at 1.5 s on the timeline: the outgoing shot ends in magenta at source
  // 1.5 and — playing on past its cut point — is GREEN at source 1.8; holding
  // its last frame it would stay magenta. The incoming shot is BLUE (source 2.5+).
  const colours = path.join(work, 'colours.mp4');
  await run(['-y',
    '-f', 'lavfi', '-i', `color=c=red:s=${WIDTH}x${HEIGHT}:d=1:r=${FPS}`,
    '-f', 'lavfi', '-i', `color=c=magenta:s=${WIDTH}x${HEIGHT}:d=0.6:r=${FPS}`,
    '-f', 'lavfi', '-i', `color=c=lime:s=${WIDTH}x${HEIGHT}:d=0.9:r=${FPS}`,
    '-f', 'lavfi', '-i', `color=c=blue:s=${WIDTH}x${HEIGHT}:d=1.5:r=${FPS}`,
    '-f', 'lavfi', '-i', `sine=frequency=440:sample_rate=48000:duration=${DURATION}`,
    '-filter_complex', '[0:v][1:v][2:v][3:v]concat=n=4:v=1[v]', '-map', '[v]', '-map', '4:a',
    '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-shortest', colours]);
  const videoEdits = { segments: [{ id: 'a', sourceIn: 0, sourceOut: 1.5 }, { id: 'b', sourceIn: 2.5, sourceOut: 4 }] };
  const exportWith = async (name, cutEffects) => {
    const out = path.join(work, `tr-${name}.mp4`);
    const done = await tryRenderCaptionsWithGraphics(colours, [], baseParams({ videoEdits, cutEffects }), out, path.join(work, `frames-tr-${name}`));
    assert.strictEqual(done, true, `the ${name} export renders through the graphics pipeline`);
    return out;
  };
  const isGreen = (c) => c[1] > 180 && c[0] < 90 && c[2] < 90;
  const isBlue = (c) => c[2] > 180 && c[0] < 90 && c[1] < 90;
  const isMagenta = (c) => c[0] > 180 && c[2] > 180 && c[1] < 90;
  const share = (f, pred, box) => f.count(pred, box) / ((box[2] - box[0]) * (box[3] - box[1]));

  // PAGE PEEL, every cut, 0.8 s: 0.3 s in, the outgoing shot (still playing:
  // green) mostly lies on the frame; its lifted bottom-right corner shows the
  // incoming shot (blue) under it.
  const peel = await exportWith('peel', { all: { type: 'tr-peel', duration: 0.8 } });
  const p = await readFrame(peel, 1.8);
  assert.ok(isGreen(p.px(10, 10)), `mid-peel the laid part is the OUTGOING shot, playing on past its cut (${p.px(10, 10)}; magenta would mean a held frame)`);
  assert.ok(isBlue(p.px(WIDTH - 6, HEIGHT - 6)), `the lifted corner shows the INCOMING shot (${p.px(WIDTH - 6, HEIGHT - 6)})`);
  assert.ok(share(p, isMagenta, [0, 0, WIDTH, HEIGHT]) < 0.02, 'no held frame anywhere');
  const pBefore = await readFrame(peel, 1.3);
  assert.ok(share(pBefore, isMagenta, [0, 0, WIDTH, HEIGHT]) > 0.95, 'before the cut the outgoing shot is untouched');
  const pAfter = await readFrame(peel, 2.5);
  assert.ok(share(pAfter, isBlue, [0, 0, WIDTH, HEIGHT]) > 0.95, `after it only the incoming shot (${(share(pAfter, isBlue, [0, 0, WIDTH, HEIGHT]) * 100).toFixed(0)}% blue)`);

  // CROSSFADE: half way, a mix of the two (green + blue).
  const fade = await exportWith('fade', { all: { type: 'tr-fade', duration: 0.8 } });
  const mid = (await readFrame(fade, 1.86)).px(WIDTH / 2, HEIGHT / 2);
  assert.ok(mid[1] > 50 && mid[2] > 50 && mid[0] < 80, `mid-crossfade both shots show (${mid})`);

  // PUSH LEFT: the incoming shot comes in from the right and pushes the outgoing out to the left.
  const push = await exportWith('push', { all: { type: 'tr-push-left', duration: 0.8 } });
  const pf = await readFrame(push, 1.7);
  assert.ok(isGreen(pf.px(6, HEIGHT / 2)), `mid-push the outgoing shot is on the left (${pf.px(6, HEIGHT / 2)})`);
  assert.ok(isBlue(pf.px(WIDTH - 6, HEIGHT / 2)), `and the incoming one comes in on the right (${pf.px(WIDTH - 6, HEIGHT / 2)})`);
}
console.log('✓ Transitions between two shots at a cut are in the exported file');
console.log('\n[Test 14] V2.9.24: the picture cut on its own — a gap shows black while the voice plays on; a moved piece shows its footage over the same voice');
{
  // The sound's list: uncut. The picture's: 0-1.5, a GAP over 1.5-2.5, then
  // 2.5-4 — and, in a second render, its pieces reordered (b-roll from the
  // same footage).
  const gapEdits = { segments: [{ id: 'a', sourceIn: 0, sourceOut: 1.5 }, { id: 'b', sourceIn: 1.5, sourceOut: 2.5, blank: true }, { id: 'c', sourceIn: 2.5, sourceOut: 4 }] };
  const gapOut = path.join(work, 'picture-gap.mp4');
  assert.strictEqual(await tryRenderCaptionsWithGraphics(src, [{ word: 'HI', start: 0, end: 0.4 }], baseParams({ pictureEdits: gapEdits, textElements: [] }), gapOut, path.join(work, 'frames-picture-gap')), true, 'the picture-cut export renders through the graphics pipeline');
  const inGap = await readFrame(gapOut, 2.0);
  const dark = inGap.count((c) => c[0] < 24 && c[1] < 24 && c[2] < 24) / (WIDTH * HEIGHT);
  assert.ok(dark > 0.97, `the picture's gap is black (${(dark * 100).toFixed(1)}%)`);
  const before = await readFrame(gapOut, 1.0);
  const srcBefore = await readFrame(src, 1.0);
  let same = 0;
  for (let y = 0; y < HEIGHT; y += 8) for (let x = 0; x < WIDTH; x += 8) if (near(before.px(x, y), srcBefore.px(x, y), 40)) same++;
  assert.ok(same / ((HEIGHT / 8) * (WIDTH / 8)) > 0.85, 'before the gap the picture is the video');
  // The VOICE plays on through the gap: the sound there is the source's own.
  const a = await decodeAudio(gapOut);
  const b = await decodeAudio(src);
  const level = (arr, from, to) => { let m = 0; for (let i = Math.floor(from * 48000); i < Math.floor(to * 48000); i++) m = Math.max(m, Math.abs(arr[i] || 0)); return m; };
  assert.ok(level(a, 1.7, 2.3) > level(b, 1.7, 2.3) * 0.7, `the sound plays on through the picture's gap (${level(a, 1.7, 2.3).toFixed(3)} vs ${level(b, 1.7, 2.3).toFixed(3)})`);
  // The video is as long as the voice's list.
  assert.ok(Math.abs(a.length / 48000 - DURATION) < 0.15, `the file runs the whole length (${(a.length / 48000).toFixed(2)}s)`);

  // MOVED: the picture's last piece first, on a source that is one colour a
  // second (red, green, blue, yellow) with a tone under it. At 0.5s the frame
  // is the source's 3.0s (yellow) while the voice is still its own 0.5s.
  const colours = path.join(work, 'colours.mp4');
  await run(['-y',
    ...['red', 'lime', 'blue', 'yellow'].flatMap((c) => ['-f', 'lavfi', '-i', `color=c=${c}:s=${WIDTH}x${HEIGHT}:d=1:r=${FPS}`]),
    '-f', 'lavfi', '-i', 'sine=frequency=440:sample_rate=48000:duration=4',
    '-filter_complex', '[0:v][1:v][2:v][3:v]concat=n=4:v=1[v]', '-map', '[v]', '-map', '4:a',
    '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-shortest', colours]);
  const moved = { segments: [{ id: 'c', sourceIn: 2.5, sourceOut: 4 }, { id: 'a', sourceIn: 0, sourceOut: 2.5 }] };
  const movedOut = path.join(work, 'picture-moved.mp4');
  assert.strictEqual(await tryRenderCaptionsWithGraphics(colours, [{ word: 'HI', start: 0, end: 0.4 }], baseParams({ pictureEdits: moved, textElements: [] }), movedOut, path.join(work, 'frames-picture-moved')), true, 'the moved-picture export renders');
  const isYellow = (c) => c[0] > 200 && c[1] > 200 && c[2] < 80;
  assert.ok(cornersAre(await readFrame(movedOut, 0.5), isYellow), 'at 0.5s the moved piece (the source at 3s, yellow) is on screen');
  assert.ok(cornersAre(await readFrame(movedOut, 1.9), isRed), 'and after it the source from its start (red)');
  const b2 = await decodeAudio(colours);
  const ma = await decodeAudio(movedOut);
  // The voice is untouched: the same samples as the source near the start.
  let diff = 0;
  for (let i = 4800; i < 4800 * 4; i++) diff += Math.abs((ma[i] || 0) - (b2[i] || 0));
  assert.ok(diff / (4800 * 3) < 0.05, `the voice stays where it was (mean difference ${(diff / (4800 * 3)).toFixed(4)})`);
}
console.log('✓ A gap in the picture is black with the voice playing on; a moved piece shows its footage over the same voice');
console.log('\n[Test 15] V2.9.25: the video\'s sound as parts — a silenced part is silent, a part at half level is half as loud, the rest untouched');
{
  const clips = [
    { id: 'p1', start: 0, end: 1.5 },
    { id: 'p2', start: 1.5, end: 2.5, muted: true },
    { id: 'p3', start: 2.5, end: 4, volume: 0.5 }
  ];
  const out = path.join(work, 'video-sound.mp4');
  const params = baseParams({ textElements: [], audio: { soundEvents: [], audioTracks: [], video: { volume: 1, muted: false, clips } } });
  assert.strictEqual(await tryRenderCaptionsWithGraphics(src, [{ word: 'HI', start: 0, end: 0.4 }], params, out, path.join(work, 'frames-video-sound')), true, 'the export renders');
  const a = await decodeAudio(out);
  const b = await decodeAudio(src);
  const rms = (arr, from, to) => { let s = 0; let n = 0; for (let i = Math.floor(from * 48000); i < Math.floor(to * 48000); i++) { s += (arr[i] || 0) ** 2; n++; } return Math.sqrt(s / Math.max(1, n)); };
  const first = rms(a, 0.3, 1.3) / rms(b, 0.3, 1.3);
  const silenced = rms(a, 1.7, 2.3) / rms(b, 1.7, 2.3);
  const half = rms(a, 2.8, 3.8) / rms(b, 2.8, 3.8);
  assert.ok(Math.abs(first - 1) < 0.1, `the first part is as recorded (×${first.toFixed(2)})`);
  assert.ok(silenced < 0.02, `the silenced part is silent (×${silenced.toFixed(3)})`);
  assert.ok(Math.abs(half - 0.5) < 0.08, `the part at 50% plays at half level (×${half.toFixed(2)})`);
}
console.log('✓ The video\'s sound parts reach the exported file: silenced, half level, untouched');



fs.rmSync(work, { recursive: true, force: true });
console.log('\n--- All cinematic text interlude export checks passed ---');
