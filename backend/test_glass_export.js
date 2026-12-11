/**
 * GLASS AND COLOUR TONES IN THE EXPORT (V2.9.30), measured on real decoded
 * frames of a busy test pattern: behind a glass shape and a glass graphic
 * the video is really blurred (far less fine detail there than before the
 * layer starts, and than beside it), a colour's tone changes what is drawn
 * (opacity, darker), and a picture's glass card reaches past the picture.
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
import { createShapeLayer } from '../shared/shapeLayer.js';
import { graphicFromCaption, resolveGraphicGeometry } from '../shared/graphicLayer.js';
import { normalizeImageLayer } from '../shared/imageLayer.js';
import { toneColour, glassSigma } from '../shared/glass.js';
import { glassLayers, drawGlassMasks } from '../shared/glassLayers.js';

console.log('--- Glass Export Verification (real ffmpeg renders) ---');

const W = 540, H = 960, DURATION = 5;
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'cs-glass-'));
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
// A fine 4px checkerboard: detail everywhere, so blur is easy to measure.
await run(['-y', '-f', 'lavfi', '-i', `color=c=gray:s=${W}x${H}:d=${DURATION}:r=25,geq=lum='if(mod(floor(X/4)+floor(Y/4)\\,2)\\,225\\,30)':cb=128:cr=128`, '-c:v', 'libx264', '-crf', '12', '-pix_fmt', 'yuv420p', src]);

async function frameAt(file, time) {
  const raw = path.join(work, `f-${Math.random().toString(36).slice(2)}.rgb`);
  await run(['-y', '-ss', String(time), '-i', file, '-frames:v', '1', '-f', 'rawvideo', '-pix_fmt', 'rgb24', raw]);
  const buf = fs.readFileSync(raw);
  fs.rmSync(raw, { force: true });
  return buf;
}
/** Fine detail in a box (x0..x1, y0..y1 in px): the mean step between neighbouring pixels. */
function detail(buf, x0, y0, x1, y1) {
  let sum = 0; let n = 0;
  for (let y = y0; y < y1; y++) {
    for (let x = x0; x < x1 - 1; x++) {
      const i = (y * W + x) * 3;
      sum += Math.abs(buf[i] - buf[i + 3]) + Math.abs(buf[i + 1] - buf[i + 4]) + Math.abs(buf[i + 2] - buf[i + 5]);
      n++;
    }
  }
  return sum / n;
}

const params = { preset: 'caps-white', fontFamily: 'Poppins', fontSize: '20', position: 'bottom', captionMode: 'sentence', animationMode: 'karaoke' };
async function exportWith(name, extra) {
  const frames = path.join(work, `fr-${name}`);
  fs.mkdirSync(frames, { recursive: true });
  const out = path.join(work, `o-${name}.mp4`);
  const p = { ...params, ...extra };
  const { captions, runs, objectEffects } = await buildFullTimelineSegments([], p, W, H, DURATION, frames, { frameRate: 25 });
  await compositeGraphicsCaptionTrack(src, captions, out, { duration: DURATION, canvasWidth: W, canvasHeight: H, layerRuns: runs, objectEffects });
  return { out, objectEffects };
}

// 1. Tones, as drawn.
assert.strictEqual(toneColour('#FF0000', { opacity: 50, shade: 0 }), 'rgba(255, 0, 0, 0.5)');
assert.strictEqual(toneColour('#808080', { opacity: 100, shade: -100 }), 'rgb(0, 0, 0)');
assert.strictEqual(toneColour('#000000', { opacity: 100, shade: 100 }), 'rgb(255, 255, 255)');
assert.ok(glassSigma(100, 1080) > glassSigma(20, 1080), 'more frost, more blur');
console.log('✓ A tone changes the colour drawn (opacity, darker, lighter); frost sets the blur');

// 2. A glass shape: a clear tint (opacity 0) — the video behind it, blurred.
{
  const shape = createShapeLayer({
    kind: 'rounded', start: 1, duration: 3,
    transform: { x: 50, y: 50, width: 70, height: 50 },
    appearance: { fill: { enabled: true, color: '#FFFFFF', opacity: 0 } },
    glass: { enabled: true, frost: 80 }
  });
  const { out, objectEffects } = await exportWith('shape', { shapeLayers: [shape] });
  assert.ok(objectEffects.masks.length === 1, 'one blur pass for the glass');
  // Inside the shape (the frame's centre) and beside it (near the top).
  const box = [200, 400, 340, 560];
  const beside = [200, 60, 340, 160];
  const before = await frameAt(out, 0.5);
  const during = await frameAt(out, 2.5);
  const dBefore = detail(before, ...box);
  const dDuring = detail(during, ...box);
  const dBeside = detail(during, ...beside);
  console.log(`  glass shape — detail inside before ${dBefore.toFixed(1)}, inside during ${dDuring.toFixed(1)}, beside during ${dBeside.toFixed(1)}`);
  assert.ok(dDuring < dBefore * 0.45, 'the video behind the glass is blurred');
  assert.ok(dBeside > dDuring * 2, 'only behind the glass');
}

// 3. A glass graphic — a caption's words as a typed card on glass.
{
  const g = graphicFromCaption({ kind: 'typed', words: ['Glass', 'cards', 'look', 'great'], start: 1, end: 4, x: 50, y: 50 });
  g.transform.scale = 1.4;
  g.glass = { enabled: true, frost: 70 };
  g.tones = { panel: { opacity: 25, shade: 0 } };
  const { out } = await exportWith('graphic', { graphicLayers: [g] });
  const before = await frameAt(out, 0.5);
  const during = await frameAt(out, 3.2);
  // A strip just inside the card's left edge, clear of its words.
  const geo = resolveGraphicGeometry(g, W, H, createCanvas(10, 10).getContext('2d'));
  const left = Math.round(geo.centerX - geo.width / 2);
  const box = [left + 3, Math.round(geo.centerY - geo.height / 4), left + 14, Math.round(geo.centerY + geo.height / 4)];
  const dBefore = detail(before, ...box);
  const dDuring = detail(during, ...box);
  console.log(`  glass graphic — detail on its card before ${dBefore.toFixed(1)}, during ${dDuring.toFixed(1)}`);
  assert.ok(dDuring < dBefore * 0.6, 'the card is frosted glass');
}
console.log('✓ Glass shapes and graphics blur the video behind them, only there');

// 4. A picture's glass card reaches past the picture (its mask, drawn by its own code).
{
  const img = normalizeImageLayer({ assetId: 'a', naturalWidth: 100, naturalHeight: 100, start: 0, end: 3, transform: { x: 50, y: 50, width: 40 }, glass: { enabled: true, padding: 20 } });
  const c = createCanvas(W, H);
  drawGlassMasks(c.getContext('2d'), glassLayers({ imageLayers: [img] }), { canvasWidth: W, canvasHeight: H, time: 1, createOffscreenCanvas: (w, h) => createCanvas(w, h) });
  const data = c.getContext('2d').getImageData(0, 0, W, H).data;
  let white = 0;
  for (let i = 3; i < data.length; i += 4) if (data[i] > 200) white++;
  const picture = (W * 0.4) ** 2;
  console.log(`  picture card — mask ${white} px, the picture ${Math.round(picture)} px`);
  assert.ok(white > picture * 1.3, 'the card is bigger than the picture');
}
console.log('✓ A picture\'s glass card sits behind it, reaching past its edges');

// 5. A caption becomes a graphic: its words, its span, its place.
{
  const g = graphicFromCaption({ kind: 'highlight', words: ['this', 'is', 'the', 'big', 'idea'], start: 2, end: 3.5, x: 50, y: 84 });
  assert.strictEqual(g.content.line1, 'this is the');
  assert.strictEqual(g.content.line2, 'big idea');
  assert.strictEqual(g.start, 2); assert.strictEqual(g.end, 3.5);
  assert.strictEqual(g.transform.y, 84);
  const word = graphicFromCaption({ kind: 'tag', words: ['WOW'], start: 1, end: 1.4 });
  assert.strictEqual(word.content.text, 'WOW');
}
console.log('✓ A caption\'s words fill the graphic over its own span and place');

fs.rmSync(work, { recursive: true, force: true });
console.log('\nAll glass export checks passed.');
