/**
 * MOTION LAYERS IN THE EXPORT (V2.10, shared/motionLayer.js), measured on
 * real decoded frames:
 *   - the full stop's ball: not there before its layer, there (in its colour)
 *     once grown, moving between frames, gone after the layer ends;
 *   - the shape reveal: a dark screen with the video inside the shape, then
 *     the video filling the whole frame — the SOURCE video's real frames
 *     (left half red, right half blue), playing.
 * And the model: normalizing, trimming keeps the scene's own timing, spans.
 */
import assert from 'assert';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { spawn } from 'child_process';
import ffmpegPath from 'ffmpeg-static';
import { buildFullTimelineSegments } from './utils/graphicsFrameGenerator.js';
import { compositeGraphicsCaptionTrack } from './utils/graphicsCompositor.js';
import { createMotionLayer, normalizeMotionLayer, normalizeMotionLayerList, motionLayerMotionSpans, isMotionLayerActive } from '../shared/motionLayer.js';
import { exportGlyphs, loadMotionGlyphs } from './utils/motionGlyphs.js';

console.log('--- Motion layers: model and export (real ffmpeg renders) ---');
let checks = 0;
const ok = (c, m) => { assert.ok(c, m); checks += 1; };

// 1. The model.
{
  const m = createMotionLayer({ recipe: 'ball', start: 2 });
  ok(m.kind === 'motion' && m.start === 2 && m.end === 7, 'a ball motion lasts its recipe\'s 5 s');
  ok(m.params.text === 'That is the whole idea.' && m.params.ballColor === '#FF4D6D', 'with the recipe\'s defaults');
  const bad = normalizeMotionLayer({ recipe: 'nope', params: { text: '', color: 'red', ballColor: '#00ff00' }, start: -3, end: -4 });
  ok(bad.recipe === 'ball' && bad.start === 0 && bad.end > 0, 'unknown recipe and broken times are made safe');
  ok(bad.params.text === 'That is the whole idea.' && bad.params.color === '#FFFFFF' && bad.params.ballColor === '#00FF00', 'empty text and bad colours fall back; good ones are kept');
  ok(normalizeMotionLayerList([m, m, null, 5]).length === 1, 'duplicates and junk are dropped from a list');
  const r = createMotionLayer({ recipe: 'reveal', start: 1, params: { shape: 'hexagon' } });
  ok(r.params.shape === 'ellipse' && r.params.backdrop === '#0A0A0F', 'reveal: an unknown shape falls back to a circle, dark backdrop by default');
  ok(isMotionLayerActive(m, 2) && !isMotionLayerActive(m, 7) && !isMotionLayerActive({ ...m, enabled: false }, 3), 'on screen for [start, end), never when off');
  loadMotionGlyphs([m]);
  const spans = motionLayerMotionSpans(m, { canvasWidth: 540, canvasHeight: 960, glyphs: exportGlyphs });
  ok(spans.length && spans.every((s) => s.start >= 2 && s.end <= 7), 'its moving spans sit inside the layer, on the timeline');
  const rs = motionLayerMotionSpans(r, { canvasWidth: 540, canvasHeight: 960 });
  ok(rs.some((s) => s.start <= 1.8 && s.end >= 4.99), 'a scene showing the video moves for as long as it shows it');
}
console.log('  model: defaults, safe data, spans');

const W = 540, H = 960, DURATION = 8;
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'cs-motion-'));
function run(args) {
  return new Promise((resolve, reject) => {
    const proc = spawn(ffmpegPath, args);
    let stderr = '';
    proc.stderr.on('data', (d) => { stderr += d.toString(); });
    proc.on('error', reject);
    proc.on('close', (code) => (code === 0 ? resolve() : reject(new Error(stderr.slice(-2500)))));
  });
}
// The source video: left half red, right half blue, a white bar sweeping across (so it visibly plays).
const src = path.join(work, 'src.mp4');
// (overlay, not drawbox: overlay moves the bar frame by frame.)
await run(['-y', '-f', 'lavfi', '-i', `color=c=red:s=${W / 2}x${H}:d=${DURATION}:r=25`, '-f', 'lavfi', '-i', `color=c=blue:s=${W / 2}x${H}:d=${DURATION}:r=25`,
  '-f', 'lavfi', '-i', `color=c=white:s=24x${H}:d=${DURATION}:r=25`,
  '-filter_complex', `[0][1]hstack[bg];[bg][2]overlay=x='mod(t*200,${W})':y=0`, '-c:v', 'libx264', '-pix_fmt', 'yuv420p', src]);

async function frame(file, time) {
  const raw = path.join(work, `f-${Math.random().toString(36).slice(2)}.rgb`);
  await run(['-y', '-ss', String(time), '-i', file, '-frames:v', '1', '-f', 'rawvideo', '-pix_fmt', 'rgb24', raw]);
  const buf = fs.readFileSync(raw);
  fs.rmSync(raw, { force: true });
  return buf;
}
function measure(buf, test) {
  let n = 0; let sx = 0; let x0 = W; let x1 = -1;
  for (let i = 0, p = 0; i < buf.length; i += 3, p++) {
    if (!test(buf[i], buf[i + 1], buf[i + 2])) continue;
    const x = p % W; n++; sx += x; if (x < x0) x0 = x; if (x > x1) x1 = x;
  }
  return { n, cx: n ? sx / n : null, x0, x1 };
}
const near = (rgb, tol = 50) => (r, g, b) => Math.abs(r - rgb[0]) <= tol && Math.abs(g - rgb[1]) <= tol && Math.abs(b - rgb[2]) <= tol;
const params = { preset: 'caps-white', fontFamily: 'Poppins', fontSize: '20', position: 'bottom', captionMode: 'sentence', animationMode: 'karaoke' };

async function exportWith(layer, name) {
  const frames = path.join(work, `fr-${name}`);
  fs.mkdirSync(frames, { recursive: true });
  const out = path.join(work, `o-${name}.mp4`);
  const { captions, text } = await buildFullTimelineSegments([], { ...params, motionLayers: [layer] }, W, H, DURATION, frames, { frameRate: 25, sourcePath: src });
  await compositeGraphicsCaptionTrack(src, captions, out, { duration: DURATION, canvasWidth: W, canvasHeight: H, textElementSegments: text });
  return out;
}

// 2. The ball, from 1 s to 6 s on the timeline (scene time = timeline − 1).
{
  const layer = createMotionLayer({ recipe: 'ball', start: 1, params: { ballColor: '#22C55E' } });
  const out = await exportWith(layer, 'ball');
  const green = near([0x22, 0xC5, 0x5E], 60);
  const before = measure(await frame(out, 0.5), green);
  const a = measure(await frame(out, 1 + 2.8), green);
  const b = measure(await frame(out, 1 + 3.4), green);
  const after = measure(await frame(out, 6.5), green);
  console.log(`  ball pixels — before ${before.n}, rolling ${a.n} at x≈${a.cx?.toFixed(0)} then ${b.n} at x≈${b.cx?.toFixed(0)}, after ${after.n}`);
  ok(before.n < 20, 'ball: nothing before its layer');
  ok(a.n > 300, 'ball: there once grown, in its own colour');
  ok(b.cx > a.cx + 15, 'ball: it rolls on between frames (not one frozen picture)');
  ok(after.n < 20, 'ball: gone after its layer');
  const white = measure(await frame(out, 1 + 1.2), near([255, 255, 255], 30));
  ok(white.n > 800, 'ball: its line of text is drawn too');
}

// 3. The reveal, from 1 s to 5 s.
{
  const layer = createMotionLayer({ recipe: 'reveal', start: 1 });
  const out = await exportWith(layer, 'reveal');
  const red = near([255, 0, 0], 70); const blue = near([0, 0, 255], 70); const dark = near([10, 10, 15], 14);
  const pre = await frame(out, 0.5);
  ok(measure(pre, red).n > W * H * 0.3, 'reveal: before it, the video itself');
  const mid = await frame(out, 1 + 1.5);
  const midDark = measure(mid, dark).n; const midRed = measure(mid, red); const midBlue = measure(mid, blue);
  console.log(`  reveal at 1.5 s — dark ${(midDark / (W * H) * 100).toFixed(0)}%, red ${midRed.n}, blue ${midBlue.n}`);
  ok(midDark > W * H * 0.7, 'reveal: it opens on a dark screen');
  ok(midRed.n > 300 && midBlue.n > 300, 'reveal: the source video\'s real frames fill the shape');
  ok(midRed.x0 > W * 0.25 && midBlue.x1 < W * 0.75, 'reveal: only inside the shape');
  const full = await frame(out, 1 + 3.8);
  const fr = measure(full, red).n; const fb = measure(full, blue).n;
  ok(fr > W * H * 0.35 && fb > W * H * 0.35, `reveal: then the video fills the frame (${(((fr + fb) / (W * H)) * 100).toFixed(0)}%)`);
  const bar = (buf) => measure(buf, near([255, 255, 255], 40)).cx;
  const b1 = bar(await frame(out, 1 + 3.6)); const b2 = bar(await frame(out, 1 + 3.9));
  console.log(`  bar at x≈${b1?.toFixed(0)} then x≈${b2?.toFixed(0)}`);
  ok(b1 != null && b2 != null && Math.abs(b2 - b1) > 20, 'reveal: and it keeps playing inside the scene');
}

// 3b. Parts that only appear or leave, nothing moving (V2.9.112): each change is in the exported video.
{
  const box = (id, x, color, times) => ({ id, name: id, kind: 'shape', shape: { type: 'rect', w: 100, h: 100, r: 0 }, fill: { color }, transform: { x, y: 400 }, ...times });
  const layer = normalizeMotionLayer({ start: 1, end: 5, scene: { width: W, height: H, duration: 4, nodes: [box('stays', 100, '#00FF00', {}), box('comes', 300, '#FFFF00', { in: 1 }), box('goes', 450, '#FF00FF', { out: 2.5 })] } });
  const out = await exportWith(layer, 'edges');
  const count = async (t, rgb) => measure(await frame(out, t), near(rgb, 60)).n;
  ok(await count(1.8, [255, 255, 0]) < 50, 'a part that appears later is not there yet');
  ok(await count(2.3, [255, 255, 0]) > 5000, 'and is there from its own moment, with nothing else moving');
  ok(await count(3.3, [255, 0, 255]) > 5000, 'a part that leaves is there until then');
  ok(await count(3.8, [255, 0, 255]) < 50, 'and gone after');
}

// 4. A picture from Media (V2.9.34): in a media part, and as the background — decoded
// through the export's own picture loader from a stored file.
{
  const { createCanvas } = await import('@napi-rs/canvas');
  const { loadImageSources, IMAGE_UPLOADS_DIR } = await import('./utils/imageAssets.js');
  const { motionLayerPictureAssets } = await import('../shared/motionLayer.js');
  const assetId = `test-motion-picture-${process.pid}.png`;
  const file = path.join(IMAGE_UPLOADS_DIR, assetId);
  fs.mkdirSync(IMAGE_UPLOADS_DIR, { recursive: true });
  const pic = createCanvas(40, 20); const pc = pic.getContext('2d'); pc.fillStyle = '#FFFF00'; pc.fillRect(0, 0, 40, 20);
  fs.writeFileSync(file, pic.toBuffer('image/png'));
  try {
    const sw = 1080; const sh = 1920;
    const layer = normalizeMotionLayer({ start: 1, end: 4, scene: { width: sw, height: sh,
      background: { color: '#FF00FF', picture: `image:${assetId}`, opacity: 1 },
      nodes: [{ id: 'logo', name: 'Logo', kind: 'media', transform: { x: sw / 2, y: sh / 2 }, media: { source: `image:${assetId}`, w: sw / 2, h: sh / 4, fit: 'stretch' } }] } });
    const imageSources = await loadImageSources(motionLayerPictureAssets([layer]));
    ok(imageSources.has(assetId), 'the export decodes the picture a motion part shows');
    const frames = path.join(work, 'fr-picture');
    fs.mkdirSync(frames, { recursive: true });
    const out = path.join(work, 'o-picture.mp4');
    const { captions, text } = await buildFullTimelineSegments([], { ...params, motionLayers: [layer] }, W, H, DURATION, frames, { frameRate: 25, sourcePath: src, imageSources });
    await compositeGraphicsCaptionTrack(src, captions, out, { duration: DURATION, canvasWidth: W, canvasHeight: H, textElementSegments: text });
    const yellow = near([255, 255, 0], 60); const magenta = near([255, 0, 255], 60);
    const during = await frame(out, 2);
    const y = measure(during, yellow).n; const m = measure(during, magenta).n;
    console.log(`  picture motion at 2 s — yellow ${((y / (W * H)) * 100).toFixed(0)}%, magenta ${m}`);
    ok(y > W * H * 0.4, 'the picture fills the frame in the exported file (background and part)');
    ok(m < W * H * 0.05, 'and the colour under it does not show once it is in');
    ok(measure(await frame(out, 0.5), yellow).n < W * H * 0.05, 'nothing before the motion starts');
  } finally {
    fs.rmSync(file, { force: true });
  }
}

fs.rmSync(work, { recursive: true, force: true });
console.log(`\n✓ Motion export: ${checks} checks passed`);
