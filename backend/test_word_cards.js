/**
 * WORD CARDS (V2.9.48, shared/wordCards.js): which captions make the sentence,
 * the size its words fit at, and a real export of every look: its own
 * background, its words, its keyword in its own colour, and the video back
 * afterwards.
 */
import assert from 'assert';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { spawnSync } from 'child_process';
import ffmpegPath from 'ffmpeg-static';
import { sentenceCaptions, fitCardFontSize, WORD_CARD_LOOKS, MAX_CARD_WORDS } from '../shared/wordCards.js';
import { textElementFromCaption, normalizeTextElement } from '../shared/textElement.js';
import { tryRenderCaptionsWithGraphics } from './utils/graphicsExport.js';
import { setExportGpu } from './utils/graphicsCompositor.js';

let checks = 0;
const ok = (cond, name) => { assert.ok(cond, name); checks += 1; console.log(`✓ ${name}`); };

// --- The sentence ---------------------------------------------------------------
const say = (text, start = 0) => text.split(' ').map((word, i) => ({ word, start: start + i * 0.3, end: start + i * 0.3 + 0.25 }));
const chunk = (words, size) => Array.from({ length: Math.ceil(words.length / size) }, (_, c) => {
  const wordIndices = words.map((_, i) => i).slice(c * size, (c + 1) * size);
  return { id: `c${c}`, start: words[wordIndices[0]].start, end: words[wordIndices.at(-1)].end, wordIndices, enabled: true };
});
const ids = (list) => list.map((e) => e.id).join(',');
{
  const words = say('one two three four five six. seven eight nine ten');
  const events = chunk(words, 3);
  ok(ids(sentenceCaptions(events, words, 'c0')) === 'c0,c1' && ids(sentenceCaptions(events, words, 'c1')) === 'c0,c1', 'any caption of a sentence gives all of it');
  ok(ids(sentenceCaptions(events, words, 'c2')) === 'c2,c3', 'a full stop ends it');
  ok(ids(sentenceCaptions(events.map((e) => (e.id === 'c3' ? { ...e, enabled: false } : e)), words, 'c2')) === 'c2', 'a hidden caption is left out');
  const paused = [...say('one two three'), ...say('four five six', 3)];
  ok(ids(sentenceCaptions(chunk(paused, 3), paused, 'c0')) === 'c0', 'with no punctuation, a pause ends it');
  const long = say(Array.from({ length: 60 }, (_, i) => `w${i}`).join(' '));
  const got = sentenceCaptions(chunk(long, 3), long, 'c10');
  ok(got.some((e) => e.id === 'c10') && got.flatMap((e) => e.wordIndices).length <= MAX_CARD_WORDS, 'a run-on sentence gives only what a card can hold, round the caption tapped');
  ok(sentenceCaptions(events, words, 'gone').length === 0, 'no such caption, no card');
}
{
  const box = { maxWidth: 260, maxHeight: 350, wordSpacing: 7 };
  const w = (word) => word.length * 60;
  const few = fitCardFontSize(['STOP'], w, box);
  const many = fitCardFontSize('a sentence of rather more words than one should ever put on a single card'.split(' '), w, box);
  ok(few > many && many >= 14, 'fewer words, bigger type');
  ok((w('extraordinarily') * fitCardFontSize(['extraordinarily'], w, box)) / 100 <= 260, 'a long word still fits across');
}

// --- Every look, exported ---------------------------------------------------------
setExportGpu(false);
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'cs-cards-'));
const W = 360;
const H = 640;
try {
  const clip = path.join(work, 'clip.mp4');
  spawnSync(ffmpegPath, ['-y', '-v', 'error', '-f', 'lavfi', '-i', `testsrc2=s=${W}x${H}:d=4:r=30`, '-f', 'lavfi', '-i', 'sine=d=4', '-pix_fmt', 'yuv420p', '-shortest', clip]);
  const words = say('nobody tells you this', 1).map((w, i) => ({ ...w, wordIndex: i, isKeyword: w.word === 'nobody' }));
  const event = { id: 'c', start: 1, end: 2.8, wordIndices: [0, 1, 2, 3], enabled: true };
  const frameAt = (file, t) => {
    const b = spawnSync(ffmpegPath, ['-v', 'error', '-ss', String(t), '-i', file, '-frames:v', '1', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'], { maxBuffer: 1 << 26 }).stdout;
    return (x, y) => [b[(y * W + x) * 3], b[(y * W + x) * 3 + 1], b[(y * W + x) * 3 + 2]];
  };
  const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
  const near = (a, b, tol = 40) => a.every((v, i) => Math.abs(v - b[i]) <= tol);
  const count = (px, colour) => { let n = 0; for (let y = 0; y < H; y += 1) for (let x = 0; x < W; x += 1) if (near(px(x, y), colour)) n += 1; return n; };
  await Promise.all(WORD_CARD_LOOKS.map(async (look) => {
    const card = normalizeTextElement({ ...textElementFromCaption({ event, words }), style: { ...look.style, fontSize: 36 }, background: look.background, transition: look.transition });
    const out = path.join(work, `${look.id}.mp4`);
    const done = await tryRenderCaptionsWithGraphics(clip, words, { fontFamily: 'Poppins', captionMode: 'sentence', animationMode: 'karaoke', captionEvents: [], textElements: [card] }, out, path.join(work, look.id));
    ok(done === true, `${look.label}: exports`);
    const during = frameAt(out, 2.35);
    if (look.background.type === 'color') ok([[5, 5], [W - 6, 5], [5, H - 6], [W - 6, H - 6]].every(([x, y]) => near(during(x, y), rgb(look.background.color), 12)), `${look.label}: its background fills the frame`);
    ok(count(during, rgb(look.style.activeWordColor)) > 400, `${look.label}: its words are there`);
    if (look.background.type === 'color') ok(count(during, rgb(look.style.keywordColor)) > 300, `${look.label}: the keyword keeps its colour`);
    // "tells" (said at 1.3) moves in frame by frame: no picture held while it does, and it lands.
    const strip = spawnSync(ffmpegPath, ['-v', 'error', '-i', out, '-vf', `trim=start_frame=39:end_frame=60,setpts=N/30/TB,scale=180:320`, '-f', 'rawvideo', '-pix_fmt', 'gray', '-'], { maxBuffer: 1 << 26 }).stdout;
    const N = 180 * 320;
    const moved = Array.from({ length: Math.floor(strip.length / N) - 1 }, (_, i) => { let d = 0; for (let p = N * 0.4 | 0; p < N * 0.6; p += 1) if (Math.abs(strip[i * N + p] - strip[(i + 1) * N + p]) > 12) d += 1; return d; });
    if (look.background.type === 'color') ok(moved.slice(0, 4).filter((d) => d > 3).length >= 3, `${look.label}: words move in smoothly (${moved.slice(0, 9).join(' ')})`);
    const after = frameAt(out, 3.5);
    const plain = frameAt(clip, 3.5);
    ok(near(after(40, 40), plain(40, 40), 25) && near(after(300, 500), plain(300, 500), 25), `${look.label}: then the video is back`);
  }));
} finally {
  if (process.env.KEEP) console.log(work); else fs.rmSync(work, { recursive: true, force: true });
}
console.log(`test_word_cards: ${checks} checks passed`);
