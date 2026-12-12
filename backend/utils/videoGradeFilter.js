/**
 * THE VIDEO'S GRADE IN THE EXPORT (V2.9.33, shared/grade.js): the grade baked
 * into the very table the preview's WebGL pass uses, written once as a .cube
 * file, applied by FFmpeg's lut3d (tetrahedral, the most exact of its
 * interpolations) — before the video's Adjust stage, as in the preview.
 */
import fs from 'fs';
import os from 'os';
import path from 'path';
import crypto from 'crypto';
import { bakeGradeLut, cubeText, isNeutralGrade, normalizeGrade, GRADE_LUT_SIZE } from '../../shared/grade.js';

const DIR = path.join(os.tmpdir(), 'bhynd-grades');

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

/** The grade stage from `inputLabel` to `[vgrade]`, or null when there is no grade. */
export function buildVideoGradeStage(videoTransform, { inputLabel } = {}) {
  const grade = videoTransform?.grade;
  if (isNeutralGrade(grade)) return null;
  const label = '[vgrade]';
  return { text: `${inputLabel}format=rgb24,lut3d=file=${filtergraphPath(gradeCubeFile(grade))}:interp=tetrahedral${label}`, label };
}
