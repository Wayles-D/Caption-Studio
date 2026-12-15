/**
 * V2.5.0 stage 3 — EXPORTING AN EDITED VIDEO, on a short cut of a real video.
 *
 * The same project is exported twice: uncut, and with two cuts. Then:
 *  1. every sampled frame of the cut export is the uncut export's frame at the
 *     source moment the edit list puts there — picture AND captions (the
 *     captions are drawn in source time and laid onto the timeline), on both
 *     sides of each cut;
 *  2. its sound follows the cuts: the sound just after a cut is the uncut
 *     sound at the moment the cut jumps to;
 *  3. picture and sound are exactly the edited length;
 *  4. the background render (renderCache.js) gives the same file, and a cut
 *     moved later re-renders only the chunks it changes.
 *
 *   node backend/test_cut_export.js <video> [startAt=0] [hd|original]  (the video must run 26 s past startAt)
 */
import fs from 'fs';
import os from 'os';
import path from 'path';
import { spawnSync } from 'child_process';
import ffmpegPath from 'ffmpeg-static';
import { tryRenderCaptionsWithGraphics } from './utils/graphicsExport.js';
import { renderFromChunks, requestPrerender, prerenderStatus } from './utils/renderCache.js';
import { getVideoInfo, frameRateValue, setExportGpu } from './utils/graphicsCompositor.js';
import { normalizeVideoEdits, snapEditsToFrames, resolveSegments, timelineToSource } from '../shared/timelineMap.js';

const [, , src, startArg = '0', exportSize = 'hd'] = process.argv;
if (!src || !fs.existsSync(src)) {
  console.error('usage: node backend/test_cut_export.js <video> [startAt=0] [hd|original]');
  process.exit(1);
}
const SECONDS = 26;
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'bhynd-cutexport-'));
// The picture is re-encoded at a CONSTANT 30 fps: every check below compares
// frames by index (frame i is i/fps), which only holds for a constant-rate
// file — a phone records at a variable rate (28-30 fps), and its frames do not
// fall on any one grid. The SOUND is re-encoded too. A stream-copied cut of an
// AAC track keeps its pre-roll and an edit list, and ffmpeg decodes that
// file's audio to about three times its length (packets read more than once)
// — which wrecks any comparison of sound. Checked below before anything runs.
const clip = path.join(work, 'clip.mp4');
const r = spawnSync(ffmpegPath, ['-y', '-v', 'error', '-ss', startArg, '-i', src, '-t', String(SECONDS), '-map', '0:v', '-map', '0:a', '-vf', 'fps=30', '-fps_mode', 'cfr', '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '16', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '160k', '-avoid_negative_ts', 'make_zero', '-map_metadata', '0', clip]);
if (r.status !== 0) { console.error(r.stderr.toString()); process.exit(1); }
// The CPU encoder gives the same output every run: two exports compare frame for frame.
setExportGpu(false);

const said = 'every cut keeps the words that were spoken in the pieces you kept and drops the ones you cut away';
const words = [];
for (let t = 0.2, i = 0; t < SECONDS - 0.4; i++) {
  const w = said.split(' ')[i % said.split(' ').length];
  words.push({ word: w, start: +t.toFixed(2), end: +(t + 0.32).toFixed(2), isKeyword: w === 'cut' });
  t += 0.38;
}
const base = {
  currentPreset: 'bold-yellow', preset: 'bold-yellow', fontFamily: 'Montserrat', fontSize: 14,
  captionMode: 'sentence', animationMode: 'karaoke', textCase: 'uppercase', position: 'bottom',
  marginV: 300, customPosX: 50, customPosY: 85, enableKeywordHighlighting: true, keywordColor: '#EF4444',
  wordSpacing: 4, lineHeight: 1.2, popScale: 118, shadowMode: 'individual', textOpacity: 100, keywordOpacity: 100,
  captionAnimationType: 'none', scaleOverflow: 'stack'
};
// Two cuts: 6–9s and 15–17s removed. 21s on the timeline, three 10s chunks.
const EDITS = { segments: [{ id: 'a', sourceIn: 0, sourceOut: 6 }, { id: 'b', sourceIn: 9, sourceOut: 15 }, { id: 'c', sourceIn: 17, sourceOut: SECONDS }] };

let failures = 0;
const check = (ok, label) => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${label}`); if (!ok) failures += 1; };

function probe(file) {
  const v = spawnSync(ffmpegPath, ['-i', file, '-map', '0:v', '-f', 'null', '-'], { encoding: 'utf8' }).stderr;
  const a = spawnSync(ffmpegPath, ['-i', file, '-map', '0:a', '-f', 'null', '-'], { encoding: 'utf8' }).stderr;
  const frames = Number((v.match(/frame=\s*(\d+)/g) || []).pop()?.match(/\d+/)[0] || 0);
  const at = (out) => { const m = (out.match(/time=(\d+):(\d+):([\d.]+)/g) || []).pop()?.match(/(\d+):(\d+):([\d.]+)/); return m ? (+m[1]) * 3600 + (+m[2]) * 60 + (+m[3]) : 0; };
  return { frames, video: at(v), audio: at(a) };
}
/**
 * Every frame of a file, decoded once, as small grey images — compared by
 * index, so a frame is never confused with its neighbour the way seeking to a
 * time can (a seek near a frame edge may land on either side).
 */
function framesOf(file) {
  const W = 90, H = 160;
  const out = spawnSync(ffmpegPath, ['-v', 'error', '-i', file, '-map', '0:v', '-vf', `scale=${W}:${H},format=gray`, '-f', 'rawvideo', '-'], { maxBuffer: 1 << 29 }).stdout;
  const frames = [];
  for (let i = 0; i + W * H <= out.length; i += W * H) frames.push(out.subarray(i, i + W * H));
  return frames;
}
function psnr(a, b) {
  if (!a?.length || a.length !== b?.length) return 0;
  let se = 0;
  for (let i = 0; i < a.length; i++) { const d = a[i] - b[i]; se += d * d; }
  const mse = se / a.length;
  return mse === 0 ? 99 : 10 * Math.log10((255 * 255) / mse);
}
/** A file's whole sound, decoded once, mono 16 kHz — sliced by sample index, never by seeking. */
const soundCache = new Map();
function soundOf(file) {
  if (!soundCache.has(file)) {
    // aresample async + first_pts=0: sample 0 is the file's time 0, with
    // silence wherever the sound starts later than the picture — so an index
    // is a moment, the same moment the picture shows.
    const buf = spawnSync(ffmpegPath, ['-v', 'error', '-i', file, '-map', '0:a', '-af', 'aresample=async=1:first_pts=0', '-ac', '1', '-ar', '16000', '-f', 's16le', '-'], { maxBuffer: 1 << 28 }).stdout;
    const samples = new Float64Array(Math.floor(buf.length / 2));
    for (let i = 0; i < samples.length; i++) samples[i] = buf.readInt16LE(i * 2);
    soundCache.set(file, samples);
  }
  return soundCache.get(file);
}
/** Samples [from, from+len) seconds, with 10 ms either side for the alignment search. */
function soundAt(file, from, len) {
  const all = soundOf(file);
  const a = Math.max(0, Math.round((from - 0.0125) * 16000));
  return all.subarray(a, a + Math.round((len + 0.025) * 16000));
}
/**
 * How well sound `a` matches sound `b`, at the best alignment within ±10 ms
 * (16 kHz samples) — speech decorrelates within a few milliseconds, and a
 * seek into compressed audio is only accurate to a few. Returns the
 * correlation there and the offset in ms.
 */
function soundMatch(a, b) {
  const n = Math.min(a.length, b.length) - 400;
  let best = { c: -1, ms: 0 };
  for (let lag = -160; lag <= 160; lag++) {
    let ab = 0, aa = 0, bb = 0;
    for (let i = 200; i < n; i++) { const x = a[i], y = b[i + lag]; ab += x * y; aa += x * x; bb += y * y; }
    const c = aa && bb ? ab / Math.sqrt(aa * bb) : 0;
    if (c > best.c) best = { c, ms: lag / 16 };
  }
  return best;
}
const chunkFiles = (dir) => fs.readdirSync(dir).filter((f) => /^chunk-/.test(f)).sort();

const { frameRate, duration: clipDuration } = await getVideoInfo(clip);
const clipSound = soundOf(clip).length / 16000;
if (Math.abs(clipSound - clipDuration) > 0.5) { console.error(`the test clip's sound decodes to ${clipSound.toFixed(2)}s for ${clipDuration.toFixed(2)}s of video — not a usable clip`); process.exit(1); }
const fps = frameRateValue(frameRate);
const segments = resolveSegments(snapEditsToFrames(normalizeVideoEdits(EDITS, SECONDS), fps, SECONDS), SECONDS);
const timelineLength = segments[segments.length - 1].timelineEnd;
console.log(`  ${fps.toFixed(3)} fps; timeline ${timelineLength.toFixed(3)}s from ${SECONDS}s`);

// 1. Uncut and cut, one pass each.
let t0 = Date.now();
const uncut = path.join(work, 'uncut.mp4');
check(await tryRenderCaptionsWithGraphics(clip, words, base, uncut, path.join(work, 'f1'), { exportSize }) === true, 'the uncut export renders');
console.log(`  uncut: ${((Date.now() - t0) / 1000).toFixed(1)}s`);
t0 = Date.now();
const cutStyles = { ...base, videoEdits: EDITS };
const cut = path.join(work, 'cut.mp4');
check(await tryRenderCaptionsWithGraphics(clip, words, cutStyles, cut, path.join(work, 'f2'), { exportSize }) === true, 'the cut export renders');
console.log(`  cut: ${((Date.now() - t0) / 1000).toFixed(1)}s`);

const info = probe(cut);
console.log(`  cut export: ${JSON.stringify(info)}`);
check(Math.abs(info.frames - Math.round(timelineLength * fps)) <= 1, `the cut export has the edited length in frames (${Math.round(timelineLength * fps)})`);
check(Math.abs(info.video - timelineLength) < 0.07 && Math.abs(info.audio - timelineLength) < 0.07, 'picture and sound both run the edited length');

// 2. Frame parity, EVERY frame: frame k of the cut export is the uncut
// export's frame at the source moment the edit list maps it to.
const U = framesOf(uncut);
const C = framesOf(cut);
const expectedFrame = (k) => Math.floor(timelineToSource(segments, (k + 0.5) / fps).source * fps + 1e-6);
const parity = (frames, against, mapIndex) => {
  let worst = { psnr: 99, k: -1 };
  frames.forEach((f, k) => {
    const j = mapIndex(k);
    const p = against[j] ? psnr(f, against[j]) : 0;
    if (p < worst.psnr) worst = { psnr: p, k, j };
  });
  return worst;
};
const w = parity(C, U, expectedFrame);
console.log(`  worst frame, cut vs uncut at the mapped moment: ${w.psnr.toFixed(1)}dB (frame ${w.k} vs uncut ${w.j}) over all ${C.length} frames`);
check(w.psnr > 40, 'every frame (picture and captions) is the one the edit list puts there');
// ...and right after each cut it is NOT the cut-away picture: the cut really moved it.
segments.slice(1).forEach((seg) => {
  const k = Math.round(seg.timelineStart * fps);
  check(psnr(C[k], U[k]) < psnr(C[k], U[expectedFrame(k)]) - 10, `after the cut at ${seg.timelineStart.toFixed(2)}s the picture is the later piece`);
});

// 3. The sound follows the cuts.
for (const seg of segments.slice(1)) {
  const t = seg.timelineStart + 0.05;
  const m = soundMatch(soundAt(cut, t, 0.6), soundAt(uncut, seg.sourceIn + 0.05, 0.6));
  const wrong = soundMatch(soundAt(cut, t, 0.6), soundAt(uncut, t, 0.6));
  console.log(`  sound after the cut at ${seg.timelineStart.toFixed(2)}s: ${m.c.toFixed(3)} with source ${seg.sourceIn.toFixed(2)}s, offset ${m.ms.toFixed(2)}ms (${wrong.c.toFixed(3)} with the uncut sound at the same time)`);
  check(m.c > 0.9 && Math.abs(m.ms) <= 5, `the sound after the cut at ${seg.timelineStart.toFixed(2)}s is the kept piece's, in sync`);
}

// 4. The background render gives the same file; moving the last cut renders only what it changes.
const baseName = 'job_cutexport';
const dir = path.join(work, 'cache');
t0 = Date.now();
requestPrerender(baseName, { videoPath: clip, words, styles: cutStyles, exportSize, dir });
await new Promise((res) => { const iv = setInterval(() => { const s = prerenderStatus(baseName); if (s && s.upToDate && !s.rendering) { clearInterval(iv); res(); } }, 200); });
const chunked = path.join(work, 'chunked.mp4');
check(await renderFromChunks(baseName, { videoPath: clip, words, styles: cutStyles, exportSize, dir, outputPath: chunked }) === true, 'the cut project exports from the background render');
console.log(`  background render + export: ${((Date.now() - t0) / 1000).toFixed(1)}s`);
const ci = probe(chunked);
check(ci.frames === info.frames && Math.abs(ci.audio - info.audio) < 0.07, `chunked: same number of frames (${ci.frames}) and the same length of sound`);
const wc = parity(framesOf(chunked), C, (k) => k);
console.log(`  worst frame, chunked vs one pass: ${wc.psnr.toFixed(1)}dB (frame ${wc.k})`);
check(wc.psnr > 40, 'chunked: the same pictures as the one-pass export, frame for frame');
for (const seg of segments.slice(1)) {
  const m = soundMatch(soundAt(chunked, seg.timelineStart + 0.05, 0.6), soundAt(cut, seg.timelineStart + 0.05, 0.6));
  check(m.c > 0.95 && Math.abs(m.ms) <= 2, `chunked: the same sound after the cut at ${seg.timelineStart.toFixed(2)}s (${m.c.toFixed(3)}, ${m.ms.toFixed(2)}ms)`);
}

const before = chunkFiles(dir);
const moved = { segments: [EDITS.segments[0], EDITS.segments[1], { id: 'c', sourceIn: 18, sourceOut: SECONDS }] };
const moved2 = path.join(work, 'moved.mp4');
check(await renderFromChunks(baseName, { videoPath: clip, words, styles: { ...base, videoEdits: moved }, exportSize, dir, outputPath: moved2 }) === true, 'export after moving the second cut');
const changed = chunkFiles(dir).filter((f) => !before.includes(f));
console.log(`  chunks re-rendered after moving the cut at 12s: ${changed.join(', ') || 'none'}`);
check(!changed.some((f) => f.startsWith('chunk-0000')), 'the chunk before the moved cut is kept');
check(changed.some((f) => f.startsWith('chunk-0001')), 'the chunk the moved cut is in is rendered again');

// 5. A piece DELETED but its gap kept (blank): black, silent and captionless
// there; the same length as the uncut video; everything else where it was.
{
  const gapStyles = { ...base, videoEdits: { segments: [{ id: 'a', sourceIn: 0, sourceOut: 6 }, { id: 'g', sourceIn: 6, sourceOut: 9, blank: true }, { id: 'c', sourceIn: 9, sourceOut: SECONDS }] } };
  const gapFile = path.join(work, 'gap.mp4');
  check(await tryRenderCaptionsWithGraphics(clip, words, gapStyles, gapFile, path.join(work, 'f3'), { exportSize }) === true, 'gap: the export renders');
  const G = framesOf(gapFile);
  console.log(`  gap export: ${G.length} frames`);
  // The list ends at SECONDS; the clip itself runs a little longer (its streams start late).
  check(Math.abs(G.length - Math.round(SECONDS * fps)) <= 1, `gap: the length of the edit list, nothing removed (${Math.round(SECONDS * fps)} frames)`);
  const brightest = (f) => f.reduce((m, v) => Math.max(m, v), 0);
  const inGap = [6.2, 7.5, 8.8].map((t) => brightest(G[Math.floor(t * fps)]));
  console.log(`  brightest pixel inside the gap: ${inGap.join(', ')}`);
  check(inGap.every((v) => v < 40), 'gap: black, with no captions on it');
  let worstOutside = 99;
  for (const t of [1, 5.5, 9.2, 15, 25]) worstOutside = Math.min(worstOutside, psnr(G[Math.floor(t * fps)], U[Math.floor(t * fps)]));
  check(worstOutside > 40, `gap: everything outside it is untouched (${worstOutside.toFixed(1)}dB)`);
  const quiet = soundAt(gapFile, 6.3, 2.4).reduce((m, v) => Math.max(m, Math.abs(v)), 0);
  const loud = soundAt(uncut, 6.3, 2.4).reduce((m, v) => Math.max(m, Math.abs(v)), 0);
  console.log(`  loudest sample inside the gap: ${quiet} (uncut there: ${loud})`);
  check(quiet < 50 && loud > 500, 'gap: silent');
}

// 6. REORDERED and at other SPEEDS: the last piece moved to the front, the
// first at 2×, the middle at 0.5× with its pitch following. Each frame is
// the footage the edit list puts there (at 2× every other frame, at 0.5×
// each twice — so the nearest source frame, or its neighbour); picture and
// sound run the edited length.
{
  const speedEdits = { segments: [{ id: 'c', sourceIn: 17, sourceOut: 23 }, { id: 'a', sourceIn: 0, sourceOut: 6, speed: 2 }, { id: 'b', sourceIn: 9, sourceOut: 15, speed: 0.5, keepPitch: false }] };
  const speedSegs = resolveSegments(snapEditsToFrames(normalizeVideoEdits(speedEdits, SECONDS), fps, SECONDS), SECONDS);
  const speedLength = speedSegs[speedSegs.length - 1].timelineEnd; // 6 + 3 + 12
  const speedFile = path.join(work, 'speed.mp4');
  check(await tryRenderCaptionsWithGraphics(clip, words, { ...base, videoEdits: speedEdits }, speedFile, path.join(work, 'f4'), { exportSize }) === true, 'speed/reorder: the export renders');
  const si = probe(speedFile);
  console.log(`  speed/reorder export: ${si.frames} frames, picture ${si.video.toFixed(2)}s, sound ${si.audio.toFixed(2)}s (edit list ${speedLength.toFixed(2)}s)`);
  check(Math.abs(si.frames - Math.round(speedLength * fps)) <= 1, `speed/reorder: the edited length in frames (${Math.round(speedLength * fps)})`);
  check(Math.abs(si.video - speedLength) < 0.07 && Math.abs(si.audio - speedLength) < 0.1, 'speed/reorder: picture and sound both run the edited length');
  const S = framesOf(speedFile);
  // Slowed down, a frame is shown twice — and a caption can change between
  // the two (it changes when its word plays, at the timeline's own pace): the
  // picture is that source frame, the caption the next moment's. The uncut
  // reference cannot hold that pairing, so such a frame is judged band by
  // band: all but one eighth of it (the caption's) must match.
  const bands = (a, b) => [0, 1, 2, 3, 4, 5, 6, 7].map((q) => psnr(a.subarray(q * 20 * 90, (q + 1) * 20 * 90), b.subarray(q * 20 * 90, (q + 1) * 20 * 90)));
  let worst = { psnr: 99, k: -1 };
  let captionOnly = 0;
  S.forEach((f, k) => {
    const j = Math.floor(timelineToSource(speedSegs, (k + 0.5) / fps).source * fps + 1e-6);
    const near = [j - 1, j, j + 1].filter((i) => U[i]);
    let best = Math.max(...near.map((i) => psnr(f, U[i])));
    if (best <= 40 && near.some((i) => bands(f, U[i]).filter((p) => p > 40).length >= 7)) { captionOnly += 1; best = 99; }
    if (best < worst.psnr) worst = { psnr: best, k, j };
  });
  console.log(`  worst frame against the footage the edit list puts there: ${worst.psnr.toFixed(1)}dB (frame ${worst.k} vs uncut ${worst.j}); ${captionOnly} frame(s) where only the caption had moved on`);
  check(worst.psnr > 40, 'speed/reorder: every frame is the footage the edit list puts there');
  // The moved piece leads: its sound is the source's at 17s, in sync.
  const lead = soundMatch(soundAt(speedFile, 0.5, 0.6), soundAt(uncut, 17.5, 0.6));
  check(lead.c > 0.9 && Math.abs(lead.ms) <= 5, `speed/reorder: the moved piece's sound leads, in sync (${lead.c.toFixed(3)})`);
  // The sped pieces have sound all through (not silence, not cut short).
  const level = (from, len) => soundAt(speedFile, from, len).reduce((m, v) => Math.max(m, Math.abs(v)), 0);
  console.log(`  loudest sample in the 2× piece: ${level(6.2, 2.6)}, in the 0.5× piece: ${level(9.2, 11.6)}`);
  check(level(6.2, 2.6) > 300 && level(9.2, 11.6) > 300, 'speed/reorder: the sped-up and slowed-down pieces have their sound');
}

console.log(failures ? `\n${failures} check(s) FAILED  (files in ${work})` : `\nAll cut-export checks passed.  (files in ${work})`);
if (!failures) fs.rmSync(work, { recursive: true, force: true });
process.exit(failures ? 1 : 0);
