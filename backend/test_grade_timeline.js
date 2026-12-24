/**
 * COLOUR OVER TIME AND PER PART (V2.9.60, shared/gradeTimeline.js and
 * backend/utils/videoGradeFilter.js): which grade is seen when, kept through a
 * project load, and the EXPORT matching the preview's maths frame by frame
 * (a real FFmpeg run on a grey picture, read back pixel by pixel), whole
 * renders and render windows alike.
 */
import assert from 'assert';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { execFileSync } from 'child_process';
import ffmpegPath from 'ffmpeg-static';
import {
  gradeKeysOf, wholeGradeStateAt, gradeStateAt, isGradedAnywhere, mixGradeParams, gradeParamsAt,
  applyGradeStateToPixels, copyPartGrade, withoutGradeKeyframes, partGradeSpans
} from '../shared/gradeTimeline.js';
import { normalizeGrade, defaultGrade } from '../shared/grade.js';
import { normalizeKeyframeList } from '../shared/keyframes.js';
import { hasAnyVideoKeyframes } from '../shared/videoTransform.js';
import { buildVideoGradeStage } from './utils/videoGradeFilter.js';

let passed = 0;
const check = async (name, fn) => { await fn(); passed += 1; console.log(`  ok  ${name}`); };

const warm = normalizeGrade({ basic: { exposure: 40, temperature: 80 } });
const cold = normalizeGrade({ basic: { exposure: -30, temperature: -90, saturation: 30 } });
const mono = normalizeGrade({ basic: { saturation: -100, contrast: 40 } });
const segments = [
  { id: 'p1', timelineStart: 0, timelineEnd: 3 },
  { id: 'p2', timelineStart: 3, timelineEnd: 4 },
  { id: 'p3', timelineStart: 4, timelineEnd: 6 }
];
// Keyframes: as shot at 0, warm at 2 (linear), cold at 5 (ease-in); its position keyed at 1 too.
const vt = {
  grade: mono,
  keyframes: [
    { t: 0, easing: 'linear', values: { grade: defaultGrade() } },
    { t: 1, easing: 'linear', values: { scale: 1.2 } },
    { t: 2, easing: 'linear', values: { grade: warm } },
    { t: 5, easing: 'ease-in', values: { grade: cold } }
  ],
  gradeParts: { p2: mono }
};
const near = (a, b, tol = 1e-6) => Math.abs(a - b) <= tol;

console.log('Colour over time and per part');

await check('the colour keyframes are read in order, other keyframes ignored', () => {
  assert.deepEqual(gradeKeysOf(vt).map((k) => k.t), [0, 2, 5]);
  assert.equal(gradeKeysOf({ grade: warm }).length, 0);
});

await check('before, between and after the keyframes; the curve into each one is its own', () => {
  assert.equal(wholeGradeStateAt(vt, -1).b, null);
  const half = wholeGradeStateAt(vt, 1);
  assert.equal(half.b, warm);
  assert.ok(near(half.mix, 0.5));
  const easeIn = wholeGradeStateAt(vt, 3.5);
  assert.equal(easeIn.a, warm);
  assert.ok(near(easeIn.mix, 0.25), 'ease-in: half way is a quarter');
  assert.equal(wholeGradeStateAt(vt, 9).a, cold);
  assert.equal(wholeGradeStateAt({ grade: mono }, 3).a, mono, 'no keyframes: the whole video grade');
});

await check('a part with its own colour wins while it plays, and only then', () => {
  assert.equal(gradeStateAt(vt, 3.5, segments).a, mono);
  assert.equal(gradeStateAt(vt, 3.5, segments).part, 'p2');
  assert.equal(gradeStateAt(vt, 4, segments).part, undefined, 'its end belongs to the next part');
  assert.equal(gradeStateAt(vt, 3.5, null).a, warm, 'no pieces known: the whole video');
  assert.deepEqual(partGradeSpans(vt, segments).map((p) => [p.start, p.end]), [[3, 4]]);
  assert.equal(partGradeSpans({ gradeParts: { gone: mono } }, segments).length, 0, 'a deleted piece is not shown');
});

await check('graded anywhere, and settings mixed for a new keyframe between two', () => {
  assert.ok(isGradedAnywhere(vt, segments));
  assert.ok(!isGradedAnywhere({ keyframes: [{ t: 0, values: { grade: defaultGrade() } }] }));
  const m = mixGradeParams(defaultGrade(), warm, 0.5);
  assert.ok(near(m.basic.exposure, 20) && near(m.basic.temperature, 40));
  assert.ok(near(gradeParamsAt(vt, 1).basic.exposure, 20));
});

await check('the mixed picture is the two looks mixed', () => {
  const px = () => new Uint8ClampedArray([128, 100, 80, 255]);
  const a = applyGradeStateToPixels(px(), { a: warm, b: null, mix: 0 });
  const b = applyGradeStateToPixels(px(), { a: cold, b: null, mix: 0 });
  const m = applyGradeStateToPixels(px(), { a: warm, b: cold, mix: 0.25 });
  for (let i = 0; i < 3; i++) assert.ok(Math.abs(m[i] - (a[i] * 0.75 + b[i] * 0.25)) <= 1);
});

await check('kept through a project load; colour-only keyframes move nothing', () => {
  const { list, repaired } = normalizeKeyframeList(vt.keyframes);
  assert.equal(repaired, 0);
  assert.equal(list.filter((k) => k.values.grade).length, 3);
  assert.ok(hasAnyVideoKeyframes(vt));
  assert.ok(!hasAnyVideoKeyframes({ keyframes: [{ t: 0, values: { grade: warm } }] }));
});

await check('a split keeps the part colour on both halves; a style takes the keyframes out', () => {
  assert.equal(copyPartGrade(vt, 'p2', 'p9').gradeParts.p9, mono);
  assert.equal(copyPartGrade(vt, 'p1', 'p9'), null);
  const plain = withoutGradeKeyframes(vt);
  assert.deepEqual(plain.keyframes.map((k) => k.t), [1]);
  assert.equal(plain.gradeParts.p2, mono);
});

// ── The export, through FFmpeg ───────────────────────────────────────────
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bhynd-grade-timeline-'));
const W = 8; const H = 8; const FPS = 10;
const GREY = [150, 120, 90];
function exportFrames(stageOpts, seconds) {
  const stage = buildVideoGradeStage(vt, { inputLabel: '[0:v]', ...stageOpts });
  assert.ok(stage, 'a grade stage');
  const out = path.join(dir, `o${passed}.raw`);
  const colour = `0x${GREY.map((c) => c.toString(16).padStart(2, '0')).join('')}`;
  execFileSync(ffmpegPath, [
    '-v', 'error', '-y', '-f', 'lavfi', '-i', `color=c=${colour}:s=${W}x${H}:d=${seconds}:r=${FPS},format=rgb24`,
    '-filter_complex', `${stage.text};${stage.label}format=rgb24[out]`, '-map', '[out]',
    '-f', 'rawvideo', '-pix_fmt', 'rgb24', out
  ]);
  const raw = fs.readFileSync(out);
  const frame = W * H * 3;
  return Array.from({ length: raw.length / frame }, (_, f) => [raw[f * frame], raw[f * frame + 1], raw[f * frame + 2]]);
}
function expectFrames(frames, offset) {
  let worst = 0;
  frames.forEach((got, f) => {
    const t = offset + f / FPS;
    const want = applyGradeStateToPixels(new Uint8ClampedArray([...GREY, 255]), gradeStateAt(vt, t, segments));
    for (let i = 0; i < 3; i++) worst = Math.max(worst, Math.abs(got[i] - want[i]));
    if (process.env.GT_DEBUG && [0, 1, 2].some((i) => Math.abs(got[i] - want[i]) > 1)) console.log("     ", t.toFixed(1), got, Array.from(want.slice(0, 3)));
    assert.ok(Math.abs(got[0] - want[0]) <= 2 && Math.abs(got[1] - want[1]) <= 2 && Math.abs(got[2] - want[2]) <= 2,
      `t=${t.toFixed(1)}: export ${got} vs preview ${Array.from(want.slice(0, 3))}`);
  });
  return worst;
}

await check('the whole export matches the preview at every frame (flows, curves, a part)', () => {
  const frames = exportFrames({ offset: 0, seconds: 6, segments }, 6);
  assert.equal(frames.length, 60);
  const worst = expectFrames(frames, 0);
  console.log(`      largest difference: ${worst} of 255`);
});

await check('a render window starting mid-flow matches too', () => {
  const frames = exportFrames({ offset: 1.5, seconds: 3, segments }, 3);
  expectFrames(frames, 1.5);
});

await check('no change on the timeline: one plain stage, as before', () => {
  const stage = buildVideoGradeStage({ grade: warm }, { inputLabel: '[0:v]' });
  assert.ok(/^\[0:v\]format=rgb24,lut3d=/.test(stage.text) && !stage.text.includes('blend'));
  assert.equal(buildVideoGradeStage({}, { inputLabel: '[0:v]' }), null);
  // A window inside a part's own colour only: no blends either.
  const inPart = buildVideoGradeStage({ ...vt, keyframes: [] }, { inputLabel: '[0:v]', offset: 0, seconds: 2, segments });
  assert.ok(!inPart.text.includes('blend'));
});

fs.rmSync(dir, { recursive: true, force: true });
console.log(`\n${passed} checks passed`);
