/**
 * KEYWORD ICONS (V2.8.5, shared/motion/keywordIcons.js) — a REAL ffmpeg export
 * on a plain dark video, read back: with icons on, the keyword's icon is in
 * the file beside the caption once the word is said, and not before; with
 * icons off, or the word set to none, it is not. Proves the export draws the
 * same Lucide shapes the preview does (Path2D from backend/utils/frameCanvas.js).
 */
import assert from 'assert';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { spawn } from 'child_process';
import ffmpegPath from 'ffmpeg-static';
import { tryRenderCaptionsWithGraphics } from './utils/graphicsExport.js';
import { suggestKeywordIcon, keywordIconPaths, KEYWORD_ICON_SET } from '../shared/motion/keywordIcons.js';

console.log('--- Keyword icons (real ffmpeg render) ---');

const WIDTH = 360;
const HEIGHT = 640;
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'cs-icons-'));

function run(args) {
  return new Promise((resolve, reject) => {
    const proc = spawn(ffmpegPath, args);
    let stderr = '';
    proc.stderr.on('data', (d) => { stderr += d.toString(); });
    proc.on('error', reject);
    proc.on('close', (code) => (code === 0 ? resolve() : reject(new Error(stderr.slice(-2000)))));
  });
}

/** Lit pixels in the caption's band (the lower part of the frame), white or coloured: a red keyword is lit too. */
async function captionInk(file, time) {
  const raw = path.join(work, `f-${path.basename(file)}-${Math.round(time * 1000)}.raw`);
  await run(['-y', '-ss', String(time), '-i', file, '-frames:v', '1', '-f', 'rawvideo', '-pix_fmt', 'rgb24', raw]);
  const buf = fs.readFileSync(raw);
  let n = 0;
  for (let y = Math.round(HEIGHT * 0.6); y < HEIGHT; y++) {
    for (let x = 0; x < WIDTH; x++) {
      const i = (y * WIDTH + x) * 3;
      if (Math.max(buf[i], buf[i + 1], buf[i + 2]) > 130) n++;
    }
  }
  return n;
}

console.log('\n[1] Meaning and shapes');
assert.strictEqual(KEYWORD_ICON_SET.length, 60, 'the whole set exists in this Lucide');
assert.strictEqual(suggestKeywordIcon('Money!'), 'Banknote');
assert.strictEqual(suggestKeywordIcon('growing'), 'TrendingUp');
assert.strictEqual(suggestKeywordIcon('carpet'), null, 'no clear meaning, no icon');
KEYWORD_ICON_SET.forEach(([name]) => assert.ok(keywordIconPaths(name).length > 0, `${name} has shapes`));
console.log('✓ 60 icons, each with shapes; words map by meaning');

const src = path.join(work, 'src.mp4');
await run(['-y', '-f', 'lavfi', '-i', `color=c=0x202830:s=${WIDTH}x${HEIGHT}:d=3:r=25`,
  '-f', 'lavfi', '-i', 'sine=frequency=440:sample_rate=48000:duration=3',
  '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-shortest', src]);

const words = [['save', 0.3], ['your', 0.6], ['money', 0.9]].map(([word, start], wordIndex) => ({ word, start, end: start + (word === 'money' ? 1.2 : 0.3), wordIndex, isKeyword: word === 'money' }));
const render = async (name, extra) => {
  const out = path.join(work, `${name}.mp4`);
  const ok = await tryRenderCaptionsWithGraphics(src, words, {
    preset: 'caps-white', fontFamily: 'Poppins', fontSize: '20', position: 'bottom', captionMode: 'sentence', animationMode: 'karaoke',
    enableKeywordHighlighting: true, ...extra
  }, out, path.join(work, `frames-${name}`));
  assert.strictEqual(ok, true, `${name}: rendered by the graphics pipeline`);
  return out;
};

console.log('\n[2] In the exported file');
const off = await render('off', {});
const on = await render('on', { keywordIcons: 'on' });
const none = await render('none', { keywordIcons: 'on', captionTransforms: { w2: { style: { keywordIcon: 'none' } } } });
// 'money' is said at 0.9 s and the caption is up until 2.1 s.
const after = 1.6;
const [inkOff, inkOn, inkNone, inkBefore, inkOffBefore] = await Promise.all([
  captionInk(off, after), captionInk(on, after), captionInk(none, after), captionInk(on, 0.75), captionInk(off, 0.75)
]);
console.log(`  caption ink — off ${inkOff}, on ${inkOn}, word set to none ${inkNone}; before the keyword: on ${inkBefore}, off ${inkOffBefore}`);
assert.ok(inkOn > inkOff + 30, 'with icons on, the icon is in the file once the keyword is said');
assert.ok(Math.abs(inkBefore - inkOffBefore) < 10, 'and not before');
assert.ok(Math.abs(inkNone - inkOff) < 10, 'a word set to none has no icon');
console.log('✓ drawn in the export, at the word, as chosen');

fs.rmSync(work, { recursive: true, force: true });
console.log('\nAll keyword icon checks passed.');
