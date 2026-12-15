/**
 * V2.5.0 — the ASS FALLBACK on an edited video (utils/editedFallback.js).
 *
 * The same steps the export takes when the graphics renderer cannot take a
 * project (here: the Unified Shadow look), on a short cut of a real video with
 * 6–9s cut out:
 *  1. the edited video is the kept pieces end to end: the edited length, each
 *     frame the one the edit list puts there, its sound in sync;
 *  2. the words are on the edited timeline: those in the cut are gone, the
 *     ones after it have moved up by the cut's length;
 *  3. the burned export is the edited length, with captions on it.
 *
 *   node backend/test_edited_fallback.js <video> [startAt=30]
 *   (run from the repo root or backend/ — the ASS is written to backend/subtitles)
 */
import fs from 'fs';
import os from 'os';
import path from 'path';
import { spawnSync } from 'child_process';
import { fileURLToPath } from 'url';
import ffmpegPath from 'ffmpeg-static';
import { prepareEditedFallback } from './utils/editedFallback.js';
import { generateSubtitleFromTranscript, generateUnifiedShadowSubtitle } from './services/subtitleService.js';
import { burnSubtitles } from './utils/ffmpeg.js';
import { getVideoInfo, frameRateValue } from './utils/graphicsCompositor.js';

const here = path.dirname(fileURLToPath(import.meta.url));
process.chdir(here); // burnSubtitles resolves the ASS and fonts relative to the backend folder
const [, , src, startArg = '0'] = process.argv;
if (!src || !fs.existsSync(src)) {
  console.error('usage: node backend/test_edited_fallback.js <video> [startAt=0]');
  process.exit(1);
}
const SECONDS = 20;
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'bhynd-fallback-'));
const clip = path.join(work, 'clip.mp4');
// Picture re-encoded at a constant 30fps and sound re-encoded (see
// test_cut_export.js on why): frame-index checks need CFR, phone footage is VFR.
const r = spawnSync(ffmpegPath, ['-y', '-v', 'error', '-ss', startArg, '-i', src, '-t', String(SECONDS), '-map', '0:v', '-map', '0:a', '-vf', 'fps=30', '-fps_mode', 'cfr', '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '16', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '160k', '-avoid_negative_ts', 'make_zero', clip]);
if (r.status !== 0) { console.error(r.stderr.toString()); process.exit(1); }

let failures = 0;
const check = (ok, label) => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${label}`); if (!ok) failures += 1; };

const framesOf = (file) => {
  const W = 90, H = 160;
  const out = spawnSync(ffmpegPath, ['-v', 'error', '-i', file, '-map', '0:v', '-vf', `scale=${W}:${H},format=gray`, '-f', 'rawvideo', '-'], { maxBuffer: 1 << 29 }).stdout;
  const frames = [];
  for (let i = 0; i + W * H <= out.length; i += W * H) frames.push(out.subarray(i, i + W * H));
  return frames;
};
const psnr = (a, b) => { let se = 0; for (let i = 0; i < a.length; i++) { const d = a[i] - b[i]; se += d * d; } const m = se / a.length; return m === 0 ? 99 : 10 * Math.log10(65025 / m); };
const soundOf = (file) => {
  const buf = spawnSync(ffmpegPath, ['-v', 'error', '-i', file, '-map', '0:a', '-af', 'aresample=async=1:first_pts=0', '-ac', '1', '-ar', '16000', '-f', 's16le', '-'], { maxBuffer: 1 << 28 }).stdout;
  const s = new Float64Array(Math.floor(buf.length / 2));
  for (let i = 0; i < s.length; i++) s[i] = buf.readInt16LE(i * 2);
  return s;
};
const match = (a, aFrom, b, bFrom, len = 0.5) => {
  let best = { c: -1, ms: 0 };
  const n = Math.round(len * 16000), A = Math.round(aFrom * 16000), B = Math.round(bFrom * 16000);
  for (let lag = -160; lag <= 160; lag++) {
    let ab = 0, aa = 0, bb = 0;
    for (let i = 0; i < n; i++) { const x = a[A + i], y = b[B + i + lag] ?? 0; ab += x * y; aa += x * x; bb += y * y; }
    const c = aa && bb ? ab / Math.sqrt(aa * bb) : 0;
    if (c > best.c) best = { c, ms: lag / 16 };
  }
  return best;
};

const said = 'the fallback burns captions with libass and now it plays the cut video too';
const words = [];
for (let t = 0.2, i = 0; t < SECONDS - 0.4; i++) {
  words.push({ word: said.split(' ')[i % said.split(' ').length], start: +t.toFixed(2), end: +(t + 0.32).toFixed(2) });
  t += 0.38;
}
const styles = {
  currentPreset: 'bold-yellow', preset: 'bold-yellow', fontFamily: 'Montserrat', fontSize: 14,
  captionMode: 'sentence', animationMode: 'karaoke', textCase: 'uppercase', position: 'bottom',
  shadowMode: 'unified', textOpacity: 100,
  videoEdits: { segments: [{ id: 'a', sourceIn: 0, sourceOut: 6 }, { id: 'b', sourceIn: 9, sourceOut: SECONDS }] }
};

const info = await getVideoInfo(clip);
const fps = frameRateValue(info.frameRate);
const edited = await prepareEditedFallback(clip, words, styles, path.join(work, 'edited'));
check(!!edited, 'an edited project gets an edited video for the fallback');
const uncutResult = await prepareEditedFallback(clip, words, { ...styles, videoEdits: null }, path.join(work, 'uncut'));
check(uncutResult === null, 'an uncut project does not (the fallback runs as it always has)');

// 1. The edited video.
const E = framesOf(edited.videoPath);
const C = framesOf(clip);
const expected = Math.round((SECONDS - 3) * fps);
console.log(`  edited video: ${E.length} frames (expected ${expected})`);
check(Math.abs(E.length - expected) <= 1, 'the edited video is the edited length');
let worst = 99;
E.forEach((f, k) => {
  const t = (k + 0.5) / fps;
  const sourceFrame = Math.floor((t < 6 ? t : t + 3) * fps + 1e-6);
  if (C[sourceFrame]) worst = Math.min(worst, psnr(f, C[sourceFrame]));
});
console.log(`  worst frame vs the original at the mapped moment: ${worst.toFixed(1)}dB`);
check(worst > 35, 'every frame is the one the edit list puts there');
const m = match(soundOf(edited.videoPath), 6.05, soundOf(clip), 9.05);
console.log(`  sound after the cut: ${m.c.toFixed(3)} at ${m.ms.toFixed(2)}ms`);
check(m.c > 0.9 && Math.abs(m.ms) <= 5, 'the sound after the cut is the kept piece\'s, in sync');

// 2. The words, in the captions laid onto the timeline.
const placedWords = edited.phrases.flatMap((p) => p.words);
const inCut = words.filter((w) => w.start >= 6 && w.end <= 9).length;
check(placedWords.length === words.length - inCut, `the ${inCut} words in the cut are gone`);
const later = words.find((w) => w.start > 10);
// (A caption's words carry their text as `text`: phraseGrouper.js.)
const moved = placedWords.find((w) => (w.word ?? w.text) === later.word && Math.abs(w.start - (later.start - 3)) < 1e-6);
check(!!moved, 'a word after the cut moved up by the cut\'s length');

// 3. The burn: the export the fallback makes.
const ass = path.join(here, 'subtitles', `test_fallback_${Date.now()}.ass`);
const shadow = ass.replace(/\.ass$/, '.shadow.ass');
await generateSubtitleFromTranscript(null, ass, { words, phrases: edited.phrases, styles });
await generateUnifiedShadowSubtitle(null, shadow, { words, phrases: edited.phrases, styles });
const burned = path.join(work, 'burned.mp4');
await burnSubtitles(edited.videoPath, ass, burned, { shadowAssPath: shadow });
const B = framesOf(burned);
console.log(`  burned export: ${B.length} frames`);
check(Math.abs(B.length - expected) <= 1, 'the burned export is the edited length');
const withWord = placedWords.find((w) => w.start > 7);
const k = Math.floor(((withWord.start + withWord.end) / 2) * fps);
check(psnr(B[k], E[k]) < 40, 'captions are burned onto the edited video');
[ass, shadow].forEach((f) => fs.rmSync(f, { force: true }));

console.log(failures ? `\n${failures} check(s) FAILED  (files in ${work})` : '\nAll edited-fallback checks passed.');
if (!failures) fs.rmSync(work, { recursive: true, force: true });
process.exit(failures ? 1 : 0);
