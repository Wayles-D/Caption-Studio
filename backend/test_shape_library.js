/**
 * THE SHAPE LIBRARY (V2.8.6, shared/shapeLayer.js) — every new outline draws,
 * and a REAL ffmpeg export of the fills:
 *   - a triangle filled with a picture is the picture inside and the video
 *     outside its slanted sides (cut to the outline, not a box);
 *   - a hexagon filled with an icon has the icon's ink at its centre;
 *   - rounded corners take the corner off a square.
 */
import assert from 'assert';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { spawn } from 'child_process';
import ffmpegPath from 'ffmpeg-static';
import { createCanvas } from '@napi-rs/canvas';
import { tryRenderCaptionsWithGraphics } from './utils/graphicsExport.js';
import { IMAGE_UPLOADS_DIR } from './utils/imageAssets.js';
import { createShapeLayer, drawShapeLayer, LIBRARY_KINDS, libraryPoints } from '../shared/shapeLayer.js';
import './utils/frameCanvas.js';

console.log('--- Shape library (every outline, and a real ffmpeg render of the fills) ---');

const WIDTH = 360;
const HEIGHT = 640;
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'cs-shapes-'));
// Where the export reads pictures from.
const uploads = IMAGE_UPLOADS_DIR;

function run(args) {
  return new Promise((resolve, reject) => {
    const proc = spawn(ffmpegPath, args);
    let stderr = '';
    proc.stderr.on('data', (d) => { stderr += d.toString(); });
    proc.on('error', reject);
    proc.on('close', (code) => (code === 0 ? resolve() : reject(new Error(stderr.slice(-2000)))));
  });
}

console.log('\n[1] Every outline draws inside its box');
for (const kind of LIBRARY_KINDS) {
  const shape = createShapeLayer({ kind, start: 0, transform: { x: 50, y: 50, width: 60, height: 60 }, appearance: { fill: { color: '#FF0000' } } });
  const c = createCanvas(200, 200);
  drawShapeLayer(c.getContext('2d'), shape, { canvasWidth: 200, canvasHeight: 200, time: 0.5, createOffscreenCanvas: (w, h) => createCanvas(w, h) });
  const d = c.getContext('2d').getImageData(0, 0, 200, 200).data;
  let red = 0;
  for (let i = 0; i < d.length; i += 4) if (d[i] > 200 && d[i + 3] > 200) red++;
  const area = red / (120 * 120);
  assert.ok(area > 0.2 && area <= 1.01, `${kind}: drawn, filling ${Math.round(area * 100)}% of its box`);
  if (libraryPoints(kind, 10, 10)) assert.ok(libraryPoints(kind, 10, 10).every(([x, y]) => x >= -1e-9 && x <= 10 + 1e-9 && y >= -1e-9 && y <= 10 + 1e-9), `${kind}: its points stay in the box`);
}
console.log(`✓ all ${LIBRARY_KINDS.length} library shapes draw`);

console.log('\n[2] Rounded corners take the corner off');
{
  const fillAt = (radius, x, y) => {
    const shape = createShapeLayer({ kind: 'square', start: 0, transform: { x: 50, y: 50, width: 80, height: 80 }, appearance: { fill: { color: '#FF0000' }, cornerRadius: radius } });
    const c = createCanvas(200, 200);
    drawShapeLayer(c.getContext('2d'), shape, { canvasWidth: 200, canvasHeight: 200, time: 0.5, createOffscreenCanvas: (w, h) => createCanvas(w, h) });
    return c.getContext('2d').getImageData(x, y, 1, 1).data[3];
  };
  assert.ok(fillAt(0, 22, 22) > 200, 'sharp: the corner is filled');
  assert.ok(fillAt(30, 22, 22) < 20, 'rounded: the corner is gone');
  console.log('✓ sharp and rounded corners');
}

console.log('\n[3] Fills in the exported file');
const src = path.join(work, 'src.mp4');
await run(['-y', '-f', 'lavfi', '-i', `color=c=0x0000FF:s=${WIDTH}x${HEIGHT}:d=2:r=25`,
  '-f', 'lavfi', '-i', 'sine=frequency=440:sample_rate=48000:duration=2',
  '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-shortest', src]);
// A solid red picture, in the uploads folder where the export reads pictures from.
fs.mkdirSync(uploads, { recursive: true });
const assetId = `test-shape-fill-${Date.now()}.png`;
const pic = createCanvas(80, 80);
const pc = pic.getContext('2d'); pc.fillStyle = '#FF0000'; pc.fillRect(0, 0, 80, 80);
fs.writeFileSync(path.join(uploads, assetId), pic.toBuffer('image/png'));

const triangle = createShapeLayer({ kind: 'triangle', start: 0, duration: 2, transform: { x: 30, y: 30, width: 40, height: 40 },
  appearance: { fill: { kind: 'image', assetId, naturalWidth: 80, naturalHeight: 80, color: '#00FF00' } } });
const hexagon = createShapeLayer({ kind: 'hexagon', start: 0, duration: 2, transform: { x: 70, y: 70, width: 40, height: 40 },
  appearance: { fill: { kind: 'icon', icon: 'Star', iconColor: '#000000', color: '#FFFFFF' } } });
const out = path.join(work, 'fills.mp4');
let ok;
try {
  ok = await tryRenderCaptionsWithGraphics(src, [], { preset: 'caps-white', fontFamily: 'Poppins', fontSize: '20', position: 'bottom', captionMode: 'sentence', shapeLayers: [triangle, hexagon] }, out, path.join(work, 'frames'));
} finally {
  fs.rmSync(path.join(uploads, assetId), { force: true });
}
assert.strictEqual(ok, true, 'rendered by the graphics pipeline');
const raw = path.join(work, 'f.raw');
await run(['-y', '-ss', '1', '-i', out, '-frames:v', '1', '-f', 'rawvideo', '-pix_fmt', 'rgb24', raw]);
const buf = fs.readFileSync(raw);
const px = (xPct, yPct) => { const x = Math.round(xPct / 100 * WIDTH); const y = Math.round(yPct / 100 * HEIGHT); const i = (y * WIDTH + x) * 3; return [buf[i], buf[i + 1], buf[i + 2]]; };
// The triangle's box: x 10–50%, y 30 ± (40% of WIDTH)/2 → in height %.
const halfH = (40 * WIDTH / HEIGHT) / 2;
const inside = px(30, 30 + halfH * 0.5);
const outsideCorner = px(12, 30 - halfH * 0.85);
console.log(`  triangle: inside ${inside}, its box's top-left corner ${outsideCorner}`);
assert.ok(inside[0] > 180 && inside[2] < 90, 'the picture (red) inside the triangle');
assert.ok(outsideCorner[2] > 150 && outsideCorner[0] < 90, 'the video (blue) outside its slanted side — cut to the outline, not a box');
let ink = 0;
// The icon (an outline star) sits in the middle of the white hexagon: its
// dark strokes anywhere within the central part of the shape.
for (let dy = -30; dy <= 30; dy++) for (let dx = -30; dx <= 30; dx++) { const [r, g, b] = px(70 + (dx * 50) / WIDTH, 70 + (dy * 50) / HEIGHT); if (r + g + b < 200) ink++; }
console.log(`  hexagon icon: ${ink} dark pixels in its middle`);
assert.ok(ink > 5, 'the icon is drawn on the hexagon');
console.log('✓ a picture cut to a triangle, an icon on a hexagon, in the export');

fs.rmSync(work, { recursive: true, force: true });
console.log('\nAll shape library checks passed.');
