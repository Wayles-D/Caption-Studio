/**
 * COLOUR GRADING (V2.9.33, shared/grade.js), the maths and the export
 * measured on real decoded frames:
 *   - a neutral grade is exactly nothing; every look stays inside 0..1;
 *   - curves are smooth and never double back; the eight colours add up;
 *   - .cube files: read (3D, 1D, a domain, comments), written, and refused
 *     in plain words when broken; an imported LUT reproduces its look;
 *   - Auto: a cold, dark frame comes out warmer and brighter;
 *   - the export: FFmpeg's lut3d on the grade's table gives the shared
 *     formula's colour (within the video's 8-bit rounding), with Adjust on
 *     top in the preview's order; a gradient keeps its order (no banding
 *     reversals).
 */
import assert from 'assert';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { spawn } from 'child_process';
import ffmpegPath from 'ffmpeg-static';
import {
  defaultGrade, normalizeGrade, isNeutralGrade, prepareGrade, bakeGradeLut, curveTable, parseCube, cubeText, lutFromCube,
  applyGradeToPixels, autoGrade, GRADE_LOOKS, lookById, sampleLut, GRADE_LUT_SIZE, HSL_RANGES
} from '../shared/grade.js';
import { applyAdjustToPixels } from '../shared/adjust.js';
import { buildFullTimelineSegments } from './utils/graphicsFrameGenerator.js';
import { compositeGraphicsCaptionTrack } from './utils/graphicsCompositor.js';
import { filtergraphPath } from './utils/videoGradeFilter.js';

console.log('--- Colour grading: maths and export (real ffmpeg renders) ---');
let checks = 0;
const ok = (c, m) => { assert.ok(c, m); checks += 1; };
const near = (a, b, tol) => a.every((v, i) => Math.abs(v - b[i]) <= tol);
const fmt = (c) => `(${c.map((v) => Math.round(v)).join(', ')})`;

// 1. The model.
{
  ok(isNeutralGrade(null) && isNeutralGrade(defaultGrade()) && isNeutralGrade({ amount: 0, basic: { exposure: 50 } }), 'nothing, the default, or strength 0 is neutral');
  ok(!isNeutralGrade({ basic: { contrast: 5 } }) && !isNeutralGrade({ curves: { r: [[0, 0], [0.5, 0.6], [1, 1]] } }), 'a contrast or a curve is a grade');
  const g = normalizeGrade({ amount: 250, basic: { exposure: 900, bogus: 4 }, wheels: { lift: { x: 3, y: 4 } }, curves: { master: [[0.5, 0.2], ['x', 1], [2, 2]] }, lut: { data: 5 } });
  ok(g.amount === 100 && g.basic.exposure === 100 && !('bogus' in g.basic), 'values held to their ranges, unknown ones dropped');
  ok(Math.abs(Math.hypot(g.wheels.lift.x, g.wheels.lift.y) - 1) < 1e-9, 'a wheel never goes past its edge');
  ok(g.curves.master[0][0] === 0 && g.curves.master[g.curves.master.length - 1][0] === 1, 'a curve always has its two ends');
  ok(g.lut === null, 'a broken LUT is dropped');
  const id = bakeGradeLut(defaultGrade());
  let worst = 0; let o = 0;
  for (let b = 0; b < GRADE_LUT_SIZE; b++) for (let gg = 0; gg < GRADE_LUT_SIZE; gg++) for (let r = 0; r < GRADE_LUT_SIZE; r++) {
    worst = Math.max(worst, Math.abs(id[o++] - r / 32), Math.abs(id[o++] - gg / 32), Math.abs(id[o++] - b / 32));
  }
  ok(worst < 1e-6, 'a neutral grade bakes to the identity table');
}
console.log('  the model: ranges, neutral, identity');

// 2. The maths.
{
  const t = curveTable([[0, 0], [0.25, 0.1], [0.5, 0.5], [0.75, 0.9], [1, 1]]);
  let rising = true; for (let i = 1; i < t.length; i++) if (t[i] < t[i - 1] - 1e-6) rising = false;
  ok(rising, 'an S-curve never doubles back');
  ok(Math.abs(t[512] - 0.5) < 0.01 && t[256] < 0.15, 'and passes through its points');
  const flat = curveTable([[0, 0.2], [0.5, 0.2], [1, 0.9]]);
  ok(flat.slice(0, 500).every((v) => Math.abs(v - 0.2) < 1e-3), 'a level stretch stays level (no overshoot)');
  GRADE_LOOKS.forEach((l) => {
    const tb = bakeGradeLut(l.grade);
    ok(tb.every((v) => v >= 0 && v <= 1 && Number.isFinite(v)), `${l.label}: every colour stays in range`);
  });
  const mono = prepareGrade(lookById('mono').grade)(0.9, 0.3, 0.2);
  ok(Math.abs(mono[0] - mono[1]) < 1e-3 && Math.abs(mono[1] - mono[2]) < 1e-3, 'Black and white is grey');
  const warm = prepareGrade({ basic: { temperature: 60 } })(0.5, 0.5, 0.5);
  ok(warm[0] > warm[2] + 0.05, 'warmer: more red than blue');
  const brighter = prepareGrade({ basic: { exposure: 50 } })(0.3, 0.3, 0.3);
  ok(brighter[0] > 0.38, 'exposure up: brighter');
  const greens = prepareGrade({ hsl: { green: { h: 0, s: -100, l: 0 } } });
  const leaf = greens(0.2, 0.7, 0.2); const sky = greens(0.2, 0.4, 0.9);
  ok(Math.abs(leaf[0] - leaf[1]) < 0.05, 'greens desaturated: a leaf goes grey');
  ok(sky[2] - sky[0] > 0.5, 'and the blue sky is left alone');
  const grey = greens(0.5, 0.5, 0.5);
  ok(near(grey, [0.5, 0.5, 0.5], 1e-6), 'and grey is untouched by any colour');
  ok(HSL_RANGES.length === 8, 'eight colours');
  const half = prepareGrade({ amount: 50, basic: { saturation: -100 } })(1, 0, 0);
  ok(Math.abs(half[0] - (1 + 0.2126) / 2) < 0.01, 'strength 50: half way between as shot and graded');
  const lifted = prepareGrade({ wheels: { lift: { x: 0, y: 0, l: 50 } } })(0, 0, 0);
  ok(lifted[0] > 0.08, 'lift raises the blacks');
  const teal = prepareGrade({ wheels: { lift: { x: -0.8, y: -0.5, l: 0 } } })(0.1, 0.1, 0.1);
  ok(teal[2] > teal[0] + 0.03, 'a lift pushed toward teal tints the shadows blue-green');
}
console.log('  the maths: curves, looks, white balance, eight colours, wheels, strength');

// 3. .cube files.
{
  const text = cubeText(bakeGradeLut(lookById('teal-orange').grade), GRADE_LUT_SIZE, 'Teal');
  const parsed = parseCube(text);
  ok(parsed.size === 33 && parsed.title === 'Teal' && !parsed.error, 'a .cube written is read back');
  const imported = lutFromCube(text, 'teal.cube');
  ok(imported.lut && imported.lut.name === 'Teal' && imported.lut.size === GRADE_LUT_SIZE, 'imported, kept at 33 points');
  const viaLut = prepareGrade({ lut: imported.lut }); const direct = prepareGrade(lookById('teal-orange').grade);
  let maxd = 0;
  for (let i = 0; i < 200; i++) { const c = [Math.random(), Math.random(), Math.random()]; const a = viaLut(...c); const b = direct(...c); maxd = Math.max(maxd, ...a.map((v, k) => Math.abs(v - b[k]))); }
  // Within a 33-point table's own interpolation (the preview and export both use the table, so they agree exactly).
  ok(maxd < 0.02, `the imported LUT reproduces the look (worst ${maxd.toFixed(4)})`);
  const small = ['# a comment', 'TITLE "tiny"', 'DOMAIN_MIN 0 0 0', 'DOMAIN_MAX 2 2 2', 'LUT_3D_SIZE 2',
    '0 0 0', '2 0 0', '0 2 0', '2 2 0', '0 0 2', '2 0 2', '0 2 2', '2 2 2'].join('\n');
  const s = parseCube(small);
  ok(s.size === 2 && Math.abs(s.table[3] - 1) < 1e-9, 'a domain other than 0..1 is read');
  const oneD = parseCube(['LUT_1D_SIZE 3', '0 0 0', '0.25 0.5 0.5', '1 1 1'].join('\n'));
  const px = sampleLut(oneD.table, oneD.size, 0.5, 0.5, 0.5);
  ok(!oneD.error && Math.abs(px[0] - 0.25) < 0.02 && Math.abs(px[1] - 0.5) < 0.02, 'a 1D LUT becomes 3D');
  ok(/cut short/.test(parseCube('LUT_3D_SIZE 4\n0 0 0\n1 1 1').error), 'a short file: said so');
  ok(/not a \.cube/.test(parseCube('hello').error || parseCube('LUT_FOO 3').error), 'not a LUT: said so');
  ok(/empty/.test(parseCube('').error), 'an empty file: said so');
  ok(filtergraphPath('C:\\Temp\\a b.cube') === "'C\\:/Temp/a b.cube'", 'a Windows path is escaped for the filtergraph');
}
console.log('  .cube files: written, read, imported, refused in plain words');

// 4. Auto.
{
  const w = 64; const h = 64; const data = new Uint8ClampedArray(w * h * 4);
  for (let i = 0; i < data.length; i += 4) { const v = (i / 4) % w; data[i] = 20 + v * 0.6; data[i + 1] = 30 + v * 0.8; data[i + 2] = 60 + v * 1.2; data[i + 3] = 255; }
  const g = autoGrade(data);
  ok(g.basic.temperature > 0, 'a cold frame is warmed');
  ok(g.basic.exposure > 0, 'a dark frame is brightened');
  const mean = (d, c) => { let s = 0; for (let i = c; i < d.length; i += 4) s += d[i]; return s / (d.length / 4); };
  const after = applyGradeToPixels(new Uint8ClampedArray(data), g);
  ok(mean(after, 0) > mean(data, 0) + 5 && mean(after, 0) - mean(after, 2) > mean(data, 0) - mean(data, 2), 'and the pixels show it: brighter on average, less blue');
}
console.log('  Auto: a starting correction from a frame');

// 5. The export.
const W = 256; const H = 64; const DURATION = 2;
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'cs-grade-'));
function run(args) {
  return new Promise((resolve, reject) => {
    const proc = spawn(ffmpegPath, args);
    let stderr = '';
    proc.stderr.on('data', (d) => { stderr += d.toString(); });
    proc.on('error', reject);
    proc.on('close', (code) => (code === 0 ? resolve() : reject(new Error(stderr.slice(-2500)))));
  });
}
// Four colour patches, then a grey ramp along the bottom half.
const src = path.join(work, 'src.mp4');
await run(['-y', '-f', 'lavfi', '-i', `color=c=0x6070C0:s=${W}x${H}:d=${DURATION}:r=25`,
  '-vf', `drawbox=x=0:y=0:w=64:h=32:c=0xD08060:t=fill,drawbox=x=64:y=0:w=64:h=32:c=0x40A050:t=fill,drawbox=x=128:y=0:w=64:h=32:c=0x808080:t=fill,drawbox=x=192:y=0:w=64:h=32:c=0x3060D0:t=fill,geq=r='if(gt(Y,40),X,r(X,Y))':g='if(gt(Y,40),X,g(X,Y))':b='if(gt(Y,40),X,b(X,Y))'`,
  '-c:v', 'libx264', '-pix_fmt', 'yuv444p', '-crf', '0', src]);

async function frameAt(file, time) {
  const raw = path.join(work, `f-${Math.random().toString(36).slice(2)}.rgb`);
  await run(['-y', '-ss', String(time), '-i', file, '-frames:v', '1', '-f', 'rawvideo', '-pix_fmt', 'rgb24', raw]);
  const buf = fs.readFileSync(raw); fs.rmSync(raw, { force: true });
  return buf;
}
const patch = (buf, x0) => {
  const sum = [0, 0, 0]; let n = 0;
  for (let y = 8; y < 24; y++) for (let x = x0 + 16; x < x0 + 48; x++) { const i = (y * W + x) * 3; sum[0] += buf[i]; sum[1] += buf[i + 1]; sum[2] += buf[i + 2]; n++; }
  return sum.map((v) => v / n);
};
const params = { preset: 'caps-white', fontFamily: 'Poppins', fontSize: '20', position: 'bottom', captionMode: 'sentence', animationMode: 'karaoke' };
async function render(label, videoTransform) {
  const frames = path.join(work, `fr-${label}`); fs.mkdirSync(frames, { recursive: true });
  const out = path.join(work, `o-${label}.mp4`);
  const vt = { ...videoTransform, timelineEnd: DURATION };
  const { captions, text } = await buildFullTimelineSegments([], { ...params, videoTransform: vt }, W, H, DURATION, frames);
  await compositeGraphicsCaptionTrack(src, captions, out, { videoTransform: vt, duration: DURATION, canvasWidth: W, canvasHeight: H, textElementSegments: text });
  return out;
}
const source = await frameAt(src, 1);
const patches = [0, 64, 128, 192].map((x) => patch(source, x));
const expectGrade = (grade, rgb, adjust) => {
  const px = new Uint8ClampedArray([...rgb.map(Math.round), 255]);
  applyGradeToPixels(px, grade);
  if (adjust) applyAdjustToPixels(px, adjust);
  return Array.from(px.slice(0, 3));
};

for (const id of ['teal-orange', 'mono', 'golden', 'moody']) {
  const grade = lookById(id).grade;
  const out = await frameAt(await render(id, { grade }), 1);
  patches.forEach((p, i) => {
    const got = patch(out, i * 64); const want = expectGrade(grade, p);
    ok(near(got, want, 7), `${id}, patch ${i + 1}: exported ${fmt(got)}, the preview's formula ${fmt(want)}`);
  });
}
console.log('  four looks exported exactly as the shared formula grades them');

{
  const grade = { basic: { contrast: 30 }, curves: { b: [[0, 0.1], [1, 0.9]] }, hsl: { blue: { h: 30, s: 20, l: 0 } } };
  const adjust = { brightness: 10, saturation: -30, contrast: 0, warmth: 20 };
  const out = await frameAt(await render('both', { grade, ...adjust }), 1);
  patches.forEach((p, i) => {
    const got = patch(out, i * 64); const want = expectGrade(grade, p, adjust);
    ok(near(got, want, 8), `grade then Adjust, patch ${i + 1}: exported ${fmt(got)}, formula ${fmt(want)}`);
  });
  // The grey ramp keeps its order after a strong S-curve.
  const ramp = await frameAt(await render('ramp', { grade: { curves: { master: [[0, 0], [0.3, 0.12], [0.7, 0.88], [1, 1]] } } }), 1);
  let reversals = 0; let prev = -1;
  for (let x = 4; x < W - 4; x += 4) { const v = ramp[(56 * W + x) * 3 + 1]; if (v < prev - 2) reversals++; prev = v; }
  ok(reversals === 0, 'a gradient through a strong curve never steps backwards');
}
console.log('  grade with Adjust on top; a gradient stays smooth');

{
  const imported = lutFromCube(cubeText(bakeGradeLut(lookById('vintage').grade), 33, 'Vintage'), 'v.cube');
  const grade = { lut: { ...imported.lut, amount: 60 } };
  const out = await frameAt(await render('lut', { grade }), 1);
  patches.forEach((p, i) => {
    const got = patch(out, i * 64); const want = expectGrade(grade, p);
    ok(near(got, want, 7), `an imported LUT at 60%, patch ${i + 1}: exported ${fmt(got)}, formula ${fmt(want)}`);
  });
}
console.log('  an imported LUT at its own strength');

fs.rmSync(work, { recursive: true, force: true });
console.log(`\n✓ Colour grading: ${checks} checks passed`);
