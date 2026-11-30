/**
 * KEYWORD FOCUS FLASH (V2.8.3, shared/motion/focusFlash.js) — a REAL ffmpeg
 * export of a colourful moving pattern, read back frame by frame.
 *
 *   - mono: black and white for a beat from the keyword, colour before and after;
 *   - dim: the picture at 45% brightness for that beat (the preview's CSS
 *     brightness(0.45));
 *   - blur: the picture loses its fine detail for that beat;
 *   - a cut before the keyword moves the flash with it (the word is on the
 *     edited timeline, so is its flash);
 *   - the spans: held 0.7 s, never closer than 1.5 s apart, per caption.
 */
import assert from 'assert';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { spawn } from 'child_process';
import ffmpegPath from 'ffmpeg-static';
import { tryRenderCaptionsWithGraphics } from './utils/graphicsExport.js';
import { focusFlashSpans, focusFlashCss, focusFlashFfmpeg, FOCUS_HOLD_SECONDS } from '../shared/motion/focusFlash.js';

console.log('--- Keyword focus flash (real ffmpeg render) ---');

const WIDTH = 360;
const HEIGHT = 640;
const DURATION = 4;
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'cs-focus-'));

function run(args) {
  return new Promise((resolve, reject) => {
    const proc = spawn(ffmpegPath, args);
    let stderr = '';
    proc.stderr.on('data', (d) => { stderr += d.toString(); });
    proc.on('error', reject);
    proc.on('close', (code) => (code === 0 ? resolve() : reject(new Error(stderr.slice(-2000)))));
  });
}

async function readFrame(file, time) {
  const raw = path.join(work, `f-${path.basename(file)}-${Math.round(time * 1000)}.raw`);
  await run(['-y', '-ss', String(time), '-i', file, '-frames:v', '1', '-f', 'rawvideo', '-pix_fmt', 'rgb24', raw]);
  const buf = fs.readFileSync(raw);
  // The top 60% of the frame: the picture, clear of the caption at the bottom.
  let colour = 0; let light = 0; let edges = 0; let n = 0;
  for (let y = 10; y < HEIGHT * 0.6; y++) {
    for (let x = 1; x < WIDTH; x++) {
      const i = (y * WIDTH + x) * 3;
      const [r, g, b] = [buf[i], buf[i + 1], buf[i + 2]];
      colour += Math.abs(r - g) + Math.abs(g - b);
      light += (r + g + b) / 3;
      // Squared, so a softened edge counts for less (a plain sum is the same for a
      // hard step and the same step blurred).
      edges += (buf[i] - buf[i - 3]) ** 2;
      n++;
    }
  }
  return { colour: colour / n, light: light / n, edges: edges / n };
}

const src = path.join(work, 'src.mp4');
await run(['-y', '-f', 'lavfi', '-i', `testsrc2=s=${WIDTH}x${HEIGHT}:d=${DURATION}:r=25`,
  '-f', 'lavfi', '-i', `sine=frequency=440:sample_rate=48000:duration=${DURATION}`,
  '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-shortest', src]);

// "this is real money" — the keyword "money" is said at 1.6 s.
const words = [['this', 0.4], ['is', 0.7], ['real', 1.0], ['money', 1.6]].map(([word, start], wordIndex) => ({ word, start, end: start + 0.3, wordIndex, isKeyword: word === 'money' }));
const params = (extra = {}) => ({
  preset: 'caps-white', fontFamily: 'Poppins', fontSize: '20', position: 'bottom', captionMode: 'sentence', animationMode: 'karaoke',
  enableKeywordHighlighting: true, ...extra
});
const render = async (name, extra) => {
  const out = path.join(work, `${name}.mp4`);
  const ok = await tryRenderCaptionsWithGraphics(src, words, params(extra), out, path.join(work, `frames-${name}`));
  assert.strictEqual(ok, true, `${name}: rendered by the graphics pipeline`);
  return out;
};

console.log('\n[1] The spans');
{
  const phrase = { start: 0, end: 4, words: [
    { word: 'a', start: 0.5, end: 0.7, isKeyword: true },
    { word: 'b', start: 1.2, end: 1.4, isKeyword: true },
    { word: 'c', start: 2.4, end: 2.6, isKeyword: true }
  ] };
  const spans = focusFlashSpans([phrase], { focusFlash: 'dim' });
  assert.deepStrictEqual(spans.map((s) => [s.start, +s.end.toFixed(2), s.mode]), [[0.5, 1.2, 'dim'], [2.4, 3.1, 'dim']], 'held 0.7 s; a keyword 0.7 s after the last is skipped, 1.9 s after is not');
  assert.deepStrictEqual(focusFlashSpans([phrase], { focusFlash: 'none' }), [], 'none: no flash');
  const onlyThis = focusFlashSpans([{ ...phrase, captionEventId: 'e1' }], { focusFlash: 'none', captionTransforms: { 'event:e1': { focusFlash: 'mono' } } });
  assert.strictEqual(onlyThis[0]?.mode, 'mono', 'one caption can flash on its own');
  assert.strictEqual(focusFlashCss('dim', 500), 'brightness(0.45)');
  assert.strictEqual(focusFlashCss('blur', 500), 'blur(5.00px)', 'blur: 1% of the video\'s height');
  assert.ok(focusFlashFfmpeg('blur', 1000, '1').includes('sigma=10.00'), 'the export\'s blur is the same share of ITS height');
  console.log('✓ held, spaced, per caption; preview and export filters agree');
}

console.log('\n[2] Black & white, only for the beat');
const plain = await render('plain', {});
const mono = await render('mono', { focusFlash: 'mono' });
{
  const before = await readFrame(mono, 1.2);
  const during = await readFrame(mono, 1.6 + FOCUS_HOLD_SECONDS / 2);
  const after = await readFrame(mono, 2.6);
  console.log(`  colour before ${before.colour.toFixed(1)}, during ${during.colour.toFixed(1)}, after ${after.colour.toFixed(1)}`);
  assert.ok(before.colour > 20, 'colourful before the keyword');
  assert.ok(during.colour < 4, 'black and white while it flashes');
  assert.ok(after.colour > 20, 'colour again afterwards');
  console.log('✓ mono');
}

console.log('\n[3] Dim: 45% of the picture\'s brightness');
{
  const dim = await render('dim', { focusFlash: 'dim' });
  const t = 1.6 + FOCUS_HOLD_SECONDS / 2;
  const ref = await readFrame(plain, t);
  const got = await readFrame(dim, t);
  const ratio = got.light / ref.light;
  console.log(`  brightness ratio ${ratio.toFixed(3)}`);
  assert.ok(Math.abs(ratio - 0.45) < 0.05, 'the preview\'s brightness(0.45)');
  const later = await readFrame(dim, 2.6);
  const refLater = await readFrame(plain, 2.6);
  assert.ok(Math.abs(later.light / refLater.light - 1) < 0.03, 'full brightness after the beat');
  console.log('✓ dim');
}

console.log('\n[4] Blur: the fine detail goes for the beat');
{
  const blur = await render('blur', { focusFlash: 'blur' });
  const t = 1.6 + FOCUS_HOLD_SECONDS / 2;
  const ref = await readFrame(plain, t);
  const got = await readFrame(blur, t);
  console.log(`  edge energy ${ref.edges.toFixed(1)} -> ${got.edges.toFixed(1)}`);
  assert.ok(got.edges < ref.edges * 0.6, 'softer than the plain frame');
  console.log('✓ blur');
}

console.log('\n[5] A cut before the keyword moves its flash with it');
{
  // Cut 0.1–0.6 s of the source: "money" (1.6 s) now lands at 1.1 s.
  const edits = { segments: [{ id: 'a', sourceIn: 0, sourceOut: 0.1 }, { id: 'b', sourceIn: 0.6, sourceOut: DURATION }] };
  const cut = await render('cut', { focusFlash: 'mono', videoEdits: edits });
  const early = await readFrame(cut, 1.1 + FOCUS_HOLD_SECONDS / 2);
  const late = await readFrame(cut, 1.1 + FOCUS_HOLD_SECONDS + 0.2);
  console.log(`  colour at the moved flash ${early.colour.toFixed(1)}, after it ${late.colour.toFixed(1)}`);
  assert.ok(early.colour < 4, 'black and white where the word now is');
  assert.ok(late.colour > 20, 'and colour once it has passed');
  console.log('✓ follows the edit');
}

fs.rmSync(work, { recursive: true, force: true });
console.log('\nAll focus flash checks passed.');
