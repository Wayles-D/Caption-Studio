/**
 * Makes tests/fixtures/objects/surface.mp4 (V2.9.70): three seconds of a
 * textured floor seen by a moving, leaning camera, with a dark "car" crossing
 * it — tests/fixtures/surfaceSynth.js's scene, whose true corners at any
 * moment are known (truthAt). For tests/e2e/surface-pin.spec.js.
 *
 *   node tests/fixtures/objects/make-surface.mjs            (surface.mp4)
 *   node tests/fixtures/objects/make-surface.mjs textured   (surface-busy.mp4)
 */
import fs from 'fs';
import os from 'os';
import path from 'path';
import { spawnSync } from 'child_process';
import { fileURLToPath, pathToFileURL } from 'url';
import { createRequire } from 'module';
import { makeSurfaceScene } from '../surfaceSynth.js';

export const SURFACE_FPS = 24;
export const SURFACE_SECONDS = 3;

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(here, '..', '..', '..');

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { createCanvas } = createRequire(path.join(root, 'backend', 'package.json'))('@napi-rs/canvas');
  // 'textured' makes surface-busy.mp4: a busy panel drives across instead (V2.9.71).
  const car = process.argv[2] === 'textured' ? 'textured' : 'plain';
  const scene = makeSurfaceScene({ createCanvas, car });
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'surface-'));
  const frames = SURFACE_FPS * SURFACE_SECONDS;
  for (let i = 0; i < frames; i++) {
    const f = scene.frameAt(i / SURFACE_FPS);
    const c = createCanvas(f.width, f.height);
    const ctx = c.getContext('2d');
    const img = ctx.createImageData(f.width, f.height);
    img.data.set(f.data);
    ctx.putImageData(img, 0, 0);
    fs.writeFileSync(path.join(tmp, `f${String(i).padStart(3, '0')}.png`), c.toBuffer('image/png'));
  }
  const ffmpegPath = (await import(pathToFileURL(path.join(root, 'backend', 'node_modules', 'ffmpeg-static', 'index.js')).href)).default;
  const out = path.join(here, car === 'textured' ? 'surface-busy.mp4' : 'surface.mp4');
  // A keyframe every 6 frames, so seeking lands on the exact frame quickly.
  const r = spawnSync(ffmpegPath, ['-y', '-v', 'error', '-framerate', String(SURFACE_FPS), '-i', path.join(tmp, 'f%03d.png'), '-c:v', 'libx264', '-crf', '16', '-g', '6', '-pix_fmt', 'yuv420p', out]);
  fs.rmSync(tmp, { recursive: true, force: true });
  if (r.status !== 0) throw new Error(String(r.stderr));
  console.log(`wrote ${out} (${fs.statSync(out).size} bytes)`);
}
