/**
 * TYPEWRITER (build-up captions) in the EXPORT.
 *
 *  1. The graphics renderer (the export's own frames, drawn with the same code
 *     as the preview): each word appears when it is said and stays; the line
 *     never moves — for the keyword-driven looks (Poppins + Editorial, WAYLES = signature-v1)
 *     too, which used to show the whole line at once.
 *  2. The ASS fallback (the Unified Shadow look): the same, by laying each
 *     not-yet-said word out transparent; the shadow track builds up with it.
 *
 *   node backend/test_caption_build_up.js
 */
import assert from 'assert';
import { createCanvas } from '@napi-rs/canvas';
import { getCSSPreviewFromConfig } from '../shared/captionConfig.js';
import { drawCaptionFrameForExport } from '../shared/captionGraphics.js';
import { registerBackendCanvasFonts } from './utils/graphicsFontLoader.js';
import { generateASSDialogueLine, generateUnifiedShadowDialogueLine } from './utils/assWriter.js';

registerBackendCanvasFonts();
const W = 1080, H = 1920;
const said = "it's a software I created".split(' ');
const words = said.map((word, i) => ({ word, start: 1 + i * 0.5, end: 1.4 + i * 0.5, wordIndex: i, isKeyword: word === 'software' }));
const phrase = { start: 1, end: 4.1, words, breakAfterIndices: [] };
const moments = [...words.map((w) => w.start + 0.1), 3.9];

/** Ink on the export frame at `t`: how many painted pixels, and the leftmost one. */
function frame(look, mode, t) {
  const params = { preset: look, enableKeywordHighlighting: true, animationMode: mode, fontSize: 14 };
  const canvas = createCanvas(W, H);
  const ctx = canvas.getContext('2d');
  drawCaptionFrameForExport(ctx, { canvasWidth: W, canvasHeight: H, activePhrase: phrase, currentTime: t, cssConfig: getCSSPreviewFromConfig(params), params, createOffscreenCanvas: (w, h) => createCanvas(w, h) });
  const d = ctx.getImageData(0, 0, W, H).data;
  let count = 0, minX = Infinity;
  for (let i = 3; i < d.length; i += 4) if (d[i] > 40) { count++; minX = Math.min(minX, ((i - 3) / 4) % W); }
  return { count, minX };
}

for (const look of ['poppins-editorial', 'signature-v1', 'bold-yellow']) {
  const seen = moments.map((t) => frame(look, 'typewriter', t));
  for (let i = 1; i < words.length; i++) assert.ok(seen[i].count > seen[i - 1].count * 1.02, `${look}: "${said[i]}" appears when said`);
  assert.ok(seen.at(-1).count >= seen.at(-2).count * 0.98, `${look}: every word stays until the caption ends`);
  // The finished line's first word is where it was from the start (a few px
  // while it is the word being said: its highlight style).
  seen.forEach((s, i) => assert.ok(Math.abs(s.minX - seen.at(-1).minX) <= (i === 0 ? 12 : 2), `${look}: the line never re-centres (moment ${i}: ${s.minX} vs ${seen.at(-1).minX})`));
  const karaoke = frame(look, 'karaoke', moments[0]);
  assert.ok(karaoke.count > seen[0].count * 2, `${look}: karaoke still shows the whole line at once`);
  console.log(`✓ ${look}: builds up ${seen.map((s) => s.count).join(' → ')}, never moves`);
}

// 2. The ASS fallback.
const options = { animationMode: 'typewriter', textCase: 'uppercase' };
const events = generateASSDialogueLine(phrase, options).split('\n');
const hiddenIn = (line) => (line.match(/\\alpha&HFF&/g) || []).length;
const at = (t) => events.find((e) => {
  const [, a, b] = e.match(/Dialogue: 0,([^,]+),([^,]+),/);
  const s = (x) => x.split(':').reduce((acc, v) => acc * 60 + Number(v), 0);
  return t >= s(a) && t < s(b);
});
moments.slice(0, -1).forEach((t, i) => {
  assert.strictEqual(hiddenIn(at(t)), words.length - 1 - i, `ASS at ${t}s: the ${words.length - 1 - i} words not yet said are hidden`);
});
assert.strictEqual(hiddenIn(at(3.95)), 0, 'ASS: after the last word, all of them show');
assert.ok(events.every((e) => /IT'S.*A.*SOFTWARE.*I.*CREATED/.test(e)), 'ASS: every event lays out the whole line (hidden words keep their place)');
const shadow = generateUnifiedShadowDialogueLine(phrase, options).split('\n');
assert.strictEqual(shadow.length, words.length, 'the shadow builds up: one step per word');
assert.strictEqual(hiddenIn(shadow[0]), words.length - 1);
assert.strictEqual(hiddenIn(shadow.at(-1)), 0);
assert.strictEqual(generateUnifiedShadowDialogueLine(phrase, { animationMode: 'karaoke' }).split('\n').length, 1, 'karaoke\'s shadow is unchanged');
assert.strictEqual(hiddenIn(generateASSDialogueLine(phrase, { animationMode: 'karaoke' })), 0, 'karaoke hides nothing');
const twoLines = generateASSDialogueLine({ ...phrase, breakAfterIndices: [1] }, options).split('\n');
assert.ok(twoLines.every((e) => e.includes('\\N')), 'a line break is kept in every step (the old writer dropped it)');
console.log('✓ ASS fallback: words hidden until said, kept in place; shadow builds up with them; line breaks kept');

console.log('\nAll caption build-up checks passed.');
