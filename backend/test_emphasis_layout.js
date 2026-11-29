/**
 * EMPHASIS LAYOUT (V2.6.8), measured with the export's own renderer:
 *
 *  1. Flow is unchanged.
 *  2. Emphasis: the keyword is alone on its own, taller line; the words before
 *     it are above, the words after below; nothing overlaps; all in frame.
 *  3. Grow when said: in line before the keyword is said, on its own line
 *     after, and every word part way between the two while it grows.
 *  4. Grow off: on its own line from the caption's start. Large > Medium. A
 *     keyword too long for the frame is kept inside it.
 *  5. The export samples densely while keywords grow.
 *
 *   node backend/test_emphasis_layout.js
 */
import assert from 'assert';
import os from 'os';
import path from 'path';
import fs from 'fs';
import { createCanvas } from '@napi-rs/canvas';
import { getCSSPreviewFromConfig } from '../shared/captionConfig.js';
import { measureSentenceFrameForExport } from '../shared/captionGraphics.js';
import { registerBackendCanvasFonts } from './utils/graphicsFontLoader.js';
import { buildFullTimelineSegments } from './utils/graphicsFrameGenerator.js';
import { emphasisSpans, EMPHASIS_GROW_SECONDS } from '../shared/emphasisLayout.js';

registerBackendCanvasFonts();
const W = 1080, H = 1920;
const make = (text, keyword) => {
  const words = text.split(' ').map((word, i) => ({ word, start: 1 + i * 0.3, end: 1.25 + i * 0.3, wordIndex: i, isKeyword: word === keyword }));
  return { start: 1, end: 1 + words.length * 0.3 + 0.5, words, breakAfterIndices: [] };
};
const phrase = make('I built a software for myself', 'software');
const KEY = 3;
const SAID = phrase.words[KEY].start;

/** Word rects at `t` (by caption index). */
function rects(extra, t, p = phrase) {
  const params = { preset: 'bold-yellow', enableKeywordHighlighting: true, animationMode: 'karaoke', fontSize: 16, ...extra };
  const ctx = createCanvas(W, H).getContext('2d');
  const m = measureSentenceFrameForExport(ctx, { canvasWidth: W, canvasHeight: H, activePhrase: p, currentTime: t, cssConfig: getCSSPreviewFromConfig(params), params });
  return m.words;
}
const overlap = (a, b) => a.x < b.x + b.width - 0.5 && b.x < a.x + a.width - 0.5 && a.y < b.y + b.height - 0.5 && b.y < a.y + a.height - 0.5;

// 1. Flow is unchanged (and is the default).
const plain = rects({}, 2.8);
assert.deepStrictEqual(rects({ captionLayout: 'flow' }, 2.8), plain, 'flow = no layout setting');
assert.strictEqual(new Set(plain.map((r) => r.y)).size, 1, 'flow: one line');
console.log('✓ Flow unchanged');

// 2. Emphasis, grown.
const grown = rects({ captionLayout: 'emphasis' }, 2.8);
const key = grown[KEY];
assert.ok(grown.every((r, i) => i === KEY || Math.abs(r.y - key.y) > 1), 'the keyword is alone on its line');
assert.ok(key.height > plain[KEY].height * 1.3, `its line is taller (${key.height.toFixed(0)} vs ${plain[KEY].height.toFixed(0)})`);
assert.ok(key.width > plain[KEY].width * 1.3, 'and it is bigger');
assert.ok(grown.slice(0, KEY).every((r) => r.y < key.y), 'the words before it are above');
assert.ok(grown.slice(KEY + 1).every((r) => r.y > key.y), 'the words after it are below');
grown.forEach((a, i) => grown.forEach((b, j) => { if (i < j) assert.ok(!overlap(a, b), `words ${i} and ${j} do not overlap`); }));
assert.ok(grown.every((r) => r.x >= 0 && r.x + r.width <= W), 'everything inside the frame');
console.log('✓ Emphasis: keyword alone on a bigger line, words stacked above and below, no overlaps');

// 3. Grow when said.
const before = rects({ captionLayout: 'emphasis' }, SAID - 0.05);
assert.deepStrictEqual(before.map((r) => r.y), plain.map((r) => r.y), 'before it is said: in line');
const mid = rects({ captionLayout: 'emphasis' }, SAID + EMPHASIS_GROW_SECONDS * 0.4);
const between = (a, m, b) => (m >= Math.min(a, b) - 0.5 && m <= Math.max(a, b) + 0.5);
mid.forEach((r, i) => {
  const cy = (x) => x.y + x.height / 2;
  assert.ok(between(cy(before[i]), cy(r), cy(grown[i])), `word ${i} part way between the two layouts while it grows`);
});
assert.ok(Math.abs(mid[0].y - before[0].y) > 1 && Math.abs(mid[0].y - grown[0].y) > 1, 'and actually moving');
console.log('✓ Grow when said: in line, then sliding, then on its own line');

// 4. Grow off; sizes; a keyword too long for the frame.
const off = rects({ captionLayout: 'emphasis', emphasisGrow: false }, 1.05);
assert.ok(off.every((r, i) => i === KEY || Math.abs(r.y - off[KEY].y) > 1), 'grow off: on its own line from the start');
const large = rects({ captionLayout: 'emphasis', emphasisSize: 'large' }, 2.8);
assert.ok(large[KEY].width > grown[KEY].width * 1.1, 'large is bigger than medium');
const long = make('this is supercalifragilisticexpialidocious', 'supercalifragilisticexpialidocious');
// At this size it fits the frame in line, but Large (1.8x) would not: it is grown only as far as fits.
const fits = rects({ fontSize: 14 }, 3, long);
assert.ok(fits.every((r) => r.x + r.width <= W), 'fixture: it fits in line');
const huge = rects({ captionLayout: 'emphasis', emphasisSize: 'large', fontSize: 14 }, 3, long);
assert.ok(huge.every((r) => r.x >= -1 && r.x + r.width <= W + 1), 'a long keyword is grown only as far as fits in the frame');
assert.ok(huge[2].width > fits[2].width, '…but still grown');
// Keywords off: emphasis needs keywords, so it lays out as flow.
assert.deepStrictEqual(rects({ captionLayout: 'emphasis', enableKeywordHighlighting: false }, 2.8).map((r) => r.y), rects({ enableKeywordHighlighting: false }, 2.8).map((r) => r.y));
console.log('✓ Grow off, Large, long keywords kept in frame, keywords off = flow');

// 5. Export sampling.
assert.deepStrictEqual(emphasisSpans({ captionLayout: 'emphasis', enableKeywordHighlighting: true }, phrase), [{ start: SAID, end: SAID + EMPHASIS_GROW_SECONDS }]);
assert.deepStrictEqual(emphasisSpans({ captionLayout: 'emphasis', enableKeywordHighlighting: true, emphasisGrow: false }, phrase), []);
const out = fs.mkdtempSync(path.join(os.tmpdir(), 'bhynd-emph-'));
const build = (p, dir) => buildFullTimelineSegments([phrase], { preset: 'bold-yellow', enableKeywordHighlighting: true, ...p }, 540, 960, 4, path.join(out, dir), { frameRate: '30' });
const flowFrames = (await build({}, 'a')).captions.length;
const growFrames = (await build({ captionLayout: 'emphasis' }, 'b')).captions.length;
assert.ok(growFrames > flowFrames + 5, `the export samples the growth (${growFrames} vs ${flowFrames})`);
fs.rmSync(out, { recursive: true, force: true });
console.log('✓ export samples while keywords grow');

console.log('\nAll emphasis layout checks passed.');
