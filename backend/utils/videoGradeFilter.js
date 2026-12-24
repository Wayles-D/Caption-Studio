/**
 * THE VIDEO'S GRADE IN THE EXPORT (V2.9.33, shared/grade.js): the grade baked
 * into the very table the preview's WebGL pass uses, written once as a .cube
 * file, applied by FFmpeg's lut3d (tetrahedral, the most exact of its
 * interpolations) — before the video's Adjust stage, as in the preview.
 *
 * COLOUR OVER TIME AND PER PART (V2.9.60, shared/gradeTimeline.js): every
 * grade on the timeline gets its own lut3d stream (each switched on only
 * while it can be seen), and the streams are joined by blends, the way the
 * preview's shader mixes two tables:
 *
 *   the first keyframe's grade
 *     -> blend into the next keyframe's: its amount ramps with timed
 *        commands from that keyframe's previous one to it (its curve),
 *        then stays fully the next one; and so on
 *     -> each part with its own grade on top, only while that part plays.
 *
 * FFmpeg's blend (normal) gives top x opacity + bottom x (1 - opacity), so
 * opacity is 1 - the mix the preview uses.
 */
import fs from 'fs';
import os from 'os';
import path from 'path';
import crypto from 'crypto';
import { bakeGradeLut, cubeText, isNeutralGrade, normalizeGrade, GRADE_LUT_SIZE } from '../../shared/grade.js';
import { gradeKeysOf, partGradeSpans, hasGradeTimeline, isGradedAnywhere } from '../../shared/gradeTimeline.js';
import { applyEasing } from '../../shared/motion/easing.js';

const DIR = path.join(os.tmpdir(), 'bhynd-grades');
// How finely a flow between two keyframes is followed: one step per frame at 50 fps.
const STEP_SECONDS = 0.02;
const MAX_STEPS_PER_FLOW = 600;
// A stream is switched on a little before it is needed and off a little after.
const MARGIN = 0.05;

/** A path inside a filtergraph option: forward slashes, the drive's colon escaped, quoted. */
export function filtergraphPath(file) {
  return `'${file.replace(/\\/g, '/').replace(/'/g, "'\\''").replace(/:/g, '\\:')}'`;
}

/** The .cube file for a grade (written once per grade, reused after). */
export function gradeCubeFile(grade) {
  const g = normalizeGrade(grade);
  const hash = crypto.createHash('sha1').update(JSON.stringify(g)).digest('hex').slice(0, 16);
  const file = path.join(DIR, `grade-${hash}.cube`);
  if (!fs.existsSync(file)) {
    fs.mkdirSync(DIR, { recursive: true });
    const tmp = `${file}.${process.pid}.tmp`;
    fs.writeFileSync(tmp, cubeText(bakeGradeLut(g, GRADE_LUT_SIZE), GRADE_LUT_SIZE));
    fs.renameSync(tmp, file);
  }
  return file;
}

const lut3d = (grade) => `lut3d=file=${filtergraphPath(gradeCubeFile(grade))}:interp=tetrahedral`;
const sameGrade = (a, b) => JSON.stringify(normalizeGrade(a)) === JSON.stringify(normalizeGrade(b));
const n = (v) => Number(v.toFixed(4));

/** `enable` for a stream needed from `from` to `to` (stage time; null = open). */
function window(from, to) {
  const parts = [];
  if (from != null) parts.push(`gte(t,${n(from - MARGIN)})`);
  if (to != null) parts.push(`lte(t,${n(to + MARGIN)})`);
  return parts.length ? `:enable='${parts.join('*')}'` : '';
}

/**
 * The grade stage from `inputLabel` to `[vgrade]`, or null when no moment is
 * graded. `offset` is this render window's start on the timeline (the
 * stage's own clock starts at 0), `seconds` its length; `segments` the
 * picture's pieces (for the parts with their own grade).
 */
export function buildVideoGradeStage(videoTransform, { inputLabel, offset = 0, seconds = 0, segments = null } = {}) {
  const label = '[vgrade]';
  if (!hasGradeTimeline(videoTransform, segments)) {
    const grade = videoTransform?.grade;
    if (isNeutralGrade(grade)) return null;
    return { text: `${inputLabel}format=rgb24,${lut3d(grade)}${label}`, label };
  }
  if (!isGradedAnywhere(videoTransform, segments)) return null;
  const end = seconds > 0 ? seconds : Infinity;

  // The whole video's chain, in stage time: each change of grade and when it flows.
  const keys = gradeKeysOf(videoTransform).map((k) => ({ ...k, t: k.t - offset }));
  if (!keys.length) keys.push({ t: 0, grade: videoTransform?.grade || null, easing: null });
  const chain = [{ grade: keys[0].grade, from: null, to: null }];
  for (let i = 1; i < keys.length; i++) {
    if (sameGrade(keys[i].grade, keys[i - 1].grade)) continue;
    chain.push({ grade: keys[i].grade, from: keys[i - 1].t, to: keys[i].t, easing: keys[i].easing, key: i });
  }
  // A flow wholly before this window is already done; one wholly after it never starts.
  while (chain.length > 1 && chain[1].to <= 0) chain.splice(0, 2, { grade: chain[1].grade, from: null, to: null });
  while (chain.length > 1 && chain[chain.length - 1].from >= end) chain.pop();

  const parts = partGradeSpans(videoTransform, segments)
    .map((p) => ({ ...p, start: p.start - offset, end: p.end - offset }))
    .filter((p) => p.end > 0 && p.start < end);

  // Nothing changes inside this window: one plain stage.
  if (chain.length === 1 && !parts.length) {
    const only = chain[0].grade;
    if (isNeutralGrade(only)) return null;
    return { text: `${inputLabel}format=rgb24,${lut3d(only)}${label}`, label };
  }

  const streams = [];
  const stages = [];
  const commands = [];
  const stream = (grade, from, to) => {
    const i = streams.length;
    streams.push(`[gs${i}]`);
    const look = isNeutralGrade(grade) ? 'null' : `${lut3d(grade)}${window(from, to)}`;
    stages.push(`[gs${i}]${look},format=gbrp[gl${i}]`);
    return `[gl${i}]`;
  };

  let acc = stream(chain[0].grade, null, chain[1] ? chain[1].to : null);
  for (let c = 1; c < chain.length; c++) {
    const step = chain[c];
    const next = chain[c + 1];
    const into = stream(step.grade, step.from, next ? next.to : null);
    const name = `blend@gk${c}`;
    const span = step.to - step.from;
    const opacityAt = (t) => {
      const mix = span > 0 ? applyEasing(Math.min(1, Math.max(0, (t - step.from) / span)), step.easing) : 1;
      return n(1 - Math.min(1, Math.max(0, mix)));
    };
    // The flow, sampled; before it the earlier grade, after it fully this one.
    const first = Math.max(0, step.from);
    const last = Math.min(end, step.to);
    const stepSeconds = Math.max(STEP_SECONDS, (last - first) / MAX_STEPS_PER_FLOW);
    let previous = null;
    for (let t = first; t < last + 1e-9; t += stepSeconds) {
      const o = opacityAt(Math.min(t, last));
      if (o !== previous) commands.push(`${n(t)} ${name} all_opacity ${o}`);
      previous = o;
    }
    if (step.to <= end && previous !== 0) commands.push(`${n(Math.max(0, step.to))} ${name} all_opacity 0`);
    const out = `[gb${c}]`;
    stages.push(`${acc}${into}${name}=all_mode=normal:all_opacity=${opacityAt(0)}${out}`);
    acc = out;
  }
  parts.forEach((p, i) => {
    const into = stream(p.grade, p.start, p.end);
    const out = `[gp${i}]`;
    stages.push(`${acc}${into}blend=all_mode=normal:all_opacity=0:enable='gte(t,${n(p.start)})*lt(t,${n(p.end)})'${out}`);
    acc = out;
  });

  // One command per moment, so no commas; `;` escaped for the filtergraph parser.
  const timed = commands.length ? `sendcmd=c='${commands.join('\\;')}',` : '';
  const head = `${inputLabel}${timed}format=rgb24,split=${streams.length}${streams.join('')}`;
  const text = [head, ...stages].join(';').replace(new RegExp(`${acc.replace(/[[\]]/g, '\\$&')}$`), label);
  return { text, label };
}
