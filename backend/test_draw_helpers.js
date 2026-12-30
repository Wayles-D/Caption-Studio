/**
 * FASTER EXPORT (V2.9.93): drawing shared out to helper processes
 * (utils/drawHelpers.js), and a window of the export that reads only its own
 * pictures (utils/graphicsCompositor.js).
 *
 *  1. shared or not, every frame is the same file, byte for byte — motion
 *     scenes, a scene over the moving video, text and shapes;
 *  2. whatever a helper cannot finish (killed, or stopped by an error) is
 *     drawn by the exporter: nothing missing, nothing different;
 *  3. a cancel ends the helpers with it, and none outlive a build;
 *  4. a small server gets none, a container's share is what counts;
 *  5. a window never opens a picture outside it, and shows the same frames.
 *
 *   node backend/test_draw_helpers.js
 */
import fs from 'fs';
import os from 'os';
import path from 'path';
import crypto from 'crypto';
import { spawnSync, execFileSync } from 'child_process';
import ffmpegPath from 'ffmpeg-static';
import { createCanvas } from '@napi-rs/canvas';
import { makeTestClip } from './testClip.js';
import { buildFullTimelineSegments } from './utils/graphicsFrameGenerator.js';
import { compositeGraphicsCaptionTrack } from './utils/graphicsCompositor.js';
import { helperCount } from './utils/drawHelpers.js';
import { localProgress, runInProgress } from './utils/exportProgress.js';
import { createMotionLayer } from '../shared/motionLayer.js';

let failures = 0;
const check = (ok, label) => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${label}`); if (!ok) failures += 1; };
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'bhynd-draw-'));
const W = 640; const H = 360;
const clip = makeTestClip(work, { startAt: 0, seconds: 5 });

const motion = (recipe, props) => ({ ...createMotionLayer({ recipe, start: 0, ...props }), start: 0, end: 4 });
const params = {
  currentPreset: 'bold-yellow', preset: 'bold-yellow', captionMode: 'sentence', fontFamily: 'Montserrat', fontSize: 14,
  motionLayers: [motion('stackWords', {}), motion('cutPop', {})],
  textElements: [
    { id: 'scene', kind: 'interlude', text: 'Over the video', start: 1, end: 3, enabled: true, x: 50, y: 50, background: { type: 'speaker', blur: 40 } },
    { id: 'moving', kind: 'text', text: 'It moves', start: 0, end: 4, enabled: true, x: 20, y: 20, keyframes: [{ time: 0, customPosX: 20 }, { time: 4, customPosX: 80 }] }
  ],
  shapeLayers: [{ id: 'box', shape: 'rect', start: 0.5, end: 3.5, x: 70, y: 70, width: 20, height: 20, enabled: true }]
};
const children = () => spawnSync('pgrep', ['-P', String(process.pid), '-f', 'drawHelper.js'], { encoding: 'utf8' }).stdout.trim().split('\n').filter(Boolean).map(Number);

async function build(name, helpers, { imageSources = null, onHelpers = null } = {}) {
  process.env.BHYND_DRAW_HELPERS = String(helpers);
  const dir = path.join(work, name);
  fs.mkdirSync(dir);
  let seen = 0;
  const watch = setInterval(() => { const pids = children(); seen = Math.max(seen, pids.length); if (pids.length) onHelpers?.(pids); }, 40);
  try {
    const out = await buildFullTimelineSegments([], params, W, H, 4, dir, { frameRate: '30', sourcePath: clip, imageSources });
    const files = Object.fromEntries(fs.readdirSync(dir).filter((f) => f.endsWith('.png')).sort().map((f) => [f, crypto.createHash('md5').update(fs.readFileSync(path.join(dir, f))).digest('hex')]));
    return { files, seen, times: JSON.stringify(out.runs.map((r) => r.segments.map((s) => [s.start, s.end, path.basename(s.file)]))) };
  } finally { clearInterval(watch); }
}
const same = (a, b) => a.times === b.times && JSON.stringify(a.files) === JSON.stringify(b.files);

const alone = await build('alone', 0);
check(Object.keys(alone.files).length > 100 && alone.seen === 0, `drawn here alone: ${Object.keys(alone.files).length} frames, no helper started`);
const shared = await build('shared', 3);
check(shared.seen === 3, `shared out: ${shared.seen} helpers drew`);
check(same(alone, shared), 'shared out, every frame is the same, byte for byte');

let killed = 0;
const hurt = await build('killed', 2, { onHelpers: (pids) => { if (!killed) { process.kill(pids[0], 'SIGKILL'); killed = 1; } } });
check(killed === 1 && same(alone, hurt), 'one helper killed half way: the same frames');
let all = 0;
const none = await build('all-killed', 2, { onHelpers: (pids) => { if (all < 4) pids.forEach((pid) => { try { process.kill(pid, 'SIGKILL'); all += 1; } catch { /* gone */ } }); } });
check(all >= 2 && same(alone, none), 'every helper killed: the same frames');
// A picture only this process holds: the helpers cannot open it and stop.
const refused = await build('refused', 2, { imageSources: new Map([['not-on-the-server', createCanvas(4, 4)]]) });
check(refused.seen > 0 && same(alone, refused), 'helpers that stop with an error: the same frames');

const job = localProgress();
const cancelled = await runInProgress(job, () => build('cancelled', 2, { onHelpers: () => setTimeout(() => { job.cancelled = true; }, 300) })).then(() => 'finished', (err) => err.name);
check(cancelled === 'ExportCancelled', `a cancel stops it (${cancelled})`);
await new Promise((r) => setTimeout(r, 200));
check(children().length === 0, 'no helper outlives its build');

const MB = 1024 * 1024;
const hd = { width: 1920, height: 1080, setting: '' };
check(helperCount({ ...hd, cores: 4, freeBytes: 8000 * MB }) === 4, '4 cores and room: 4 helpers');
check(helperCount({ ...hd, cores: 4, freeBytes: 8000 * MB, background: true }) === 2, 'behind an editor at work: half the cores');
check(helperCount({ ...hd, cores: 1, freeBytes: 8000 * MB }) === 0, 'one core: none');
check(helperCount({ ...hd, cores: 8, freeBytes: 400 * MB }) === 0, 'a small server: none');
check(helperCount({ width: 2160, height: 3840, setting: '', cores: 4, freeBytes: 3000 * MB }) < helperCount({ ...hd, cores: 4, freeBytes: 3000 * MB }), '4K frames need more room: fewer');

// 5. Pictures: one a frame, each its own grey; those outside the window do not even exist.
const pics = path.join(work, 'pics');
fs.mkdirSync(pics);
const track = Array.from({ length: 120 }, (_, i) => {
  const file = path.join(pics, `${i}.png`);
  const c = createCanvas(W, H); const x = c.getContext('2d');
  x.fillStyle = `rgb(${i * 2},${i * 2},${i * 2})`; x.fillRect(0, 0, W, H);
  fs.writeFileSync(file, c.toBuffer('image/png'));
  return { start: i / 30, end: (i + 1) / 30, file };
});
const opts = { duration: 4, canvasWidth: W, canvasHeight: H, frameRate: '30', window: { start: 2, frames: 30 } };
const levels = (file) => { const b = execFileSync(ffmpegPath, ['-v', 'error', '-i', file, '-vf', 'crop=500:300:0:0,scale=1:1,format=gray', '-f', 'rawvideo', '-'], { maxBuffer: 1e8 }); return [...b]; };
track.forEach((s, i) => { if (i < 50 || i > 100) fs.rmSync(s.file); });
const windowed = path.join(work, 'window.mp4');
await compositeGraphicsCaptionTrack(clip, track, windowed, opts);
const got = levels(windowed);
const base = got[0];
check(got.length === 30 && Math.abs(base - 120) <= 6, `a window reads only its own pictures (${got.length} frames)`);
check(got.every((v, i) => Math.abs((v - base) - i * 2 * (255 / 219)) <= 3), 'and every one is on its own frame');
// A layer that ended before the window, and one that starts after it.
const late = path.join(work, 'late.mp4');
const blank = path.join(work, 'blank.png'); fs.writeFileSync(blank, createCanvas(W, H).toBuffer('image/png'));
await compositeGraphicsCaptionTrack(clip, [{ start: 0, end: 4, file: blank }], late, { ...opts, textElementSegments: [{ start: 0, end: 1, file: blank }] });
check(levels(late).length === 30, 'a layer that ended before the window does no harm');

fs.rmSync(work, { recursive: true, force: true });
console.log(failures ? `\n${failures} FAILED` : '\nAll draw helper checks passed.');
process.exit(failures ? 1 : 0);
