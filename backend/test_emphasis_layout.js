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
import { emphasisSpans, EMPHASIS_GROW_SECONDS, stackBig, stackRows } from '../shared/emphasisLayout.js';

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

// 4b. Hierarchy (V2.7.1): lead-in small at the hero's LEFT edge above, trailing small at its RIGHT edge below.
{
  const h = make('to understand your value', 'understand');
  const HERO = 1;
  const flowH = rects({}, 3, h);
  const hier = rects({ captionLayout: 'hierarchy' }, 3, h);
  const hero = hier[HERO];
  assert.ok(hero.width > flowH[HERO].width * 1.9 && hero.height > flowH[HERO].height * 1.4, `the hero is huge (${(hero.width / flowH[HERO].width).toFixed(2)}x wide)`); // its line packed tight (0.8)
  assert.ok(hier[0].height < flowH[0].height, 'the other words are small');
  assert.ok(hier[0].y + hier[0].height <= hero.y + 1, 'the lead-in is above');
  assert.ok(Math.abs(hier[0].x - hero.x) < 1, "starting at the hero's left edge");
  assert.ok(hier[2].y >= hero.y + hero.height - 1, 'the trailing words are below');
  assert.ok(Math.abs((hier[3].x + hier[3].width) - (hero.x + hero.width)) < 1, "ending at the hero's right edge");
  hier.forEach((a, i) => hier.forEach((b, j) => { if (i < j) assert.ok(!overlap(a, b), `hierarchy words ${i} and ${j} do not overlap`); }));
  assert.ok(hier.every((r) => r.x >= 0 && r.x + r.width <= W));
  // Forming as it is said: before, the plain line; part way, between.
  const at = (t) => rects({ captionLayout: 'hierarchy' }, t, h);
  assert.deepStrictEqual(at(h.words[HERO].start - 0.02).map((r) => r.y), flowH.map((r) => r.y), 'before the hero is said: a plain line');
  const mid = at(h.words[HERO].start + EMPHASIS_GROW_SECONDS * 0.4);
  const cy = (r) => r.y + r.height / 2;
  assert.ok(Math.abs(cy(mid[0]) - cy(flowH[0])) > 1 && Math.abs(cy(mid[0]) - cy(hier[0])) > 1, 'part way: the lead-in moving between the two places');
  assert.ok(rects({ captionLayout: 'hierarchy', emphasisGrow: false }, 1.05, h)[HERO].width > hero.width * 0.99, 'grow off: a hierarchy from the start');
  // The small lines' alignment is the creator's (V2.7.2): left, centre or right of the hero.
  const edge = (r) => ({ left: r.x, center: r.x + r.width / 2, right: r.x + r.width });
  for (const lead of ['left', 'center', 'right']) {
    for (const trail of ['left', 'center', 'right']) {
      const r = rects({ captionLayout: 'hierarchy', hierarchyLeadAlign: lead, hierarchyTrailAlign: trail }, 3, h);
      const heroEdges = edge(r[HERO]);
      const leadLine = { x: r[0].x, width: r[0].width };
      const trailLine = { x: r[2].x, width: r[3].x + r[3].width - r[2].x };
      assert.ok(Math.abs(edge(leadLine)[lead] - heroEdges[lead]) < 1, `words above: ${lead}`);
      assert.ok(Math.abs(edge(trailLine)[trail] - heroEdges[trail]) < 1, `words below: ${trail}`);
    }
  }
  console.log('✓ Hierarchy: hero huge in the middle, lead-in small at its left edge above, trailing small at its right edge below; forms as said; every alignment');
}

// 6. Stacked words (V2.9.132): rows, sizes, steps, the frame, one caption's own layout, a word's own size.
{
  const S = { captionLayout: 'stacked', fontSize: 14, preset: 'wayles-poppins', animationMode: 'karaoke' };
  const say = (text, ...keys) => { const p = make(text); p.words.forEach((w) => { w.isKeyword = keys.includes(w.word); }); return p; };
  const p = say('I am constantly aware of my habits today', 'aware', 'habits');
  assert.deepStrictEqual(stackRows(p, stackBig(p)).map((r) => r.items), [[0, 1], [2], [3], [4, 5], [6], [7]]);
  assert.deepStrictEqual(stackRows(say('my habits', 'habits'), new Set([1])).map((r) => r.items), [[0, 1]], 'one short word shares the big word\'s row');
  assert.deepStrictEqual([...stackBig(say('just remember it'))], [1], 'no keyword: the longest real word');
  assert.deepStrictEqual([...stackBig(say('it is what it is'))], [], 'only little words: none is big');
  const r = rects(S, 3.4, p);
  // Set tight, as big type is: only the last tenth of a box, under the letters, may reach the next row.
  const trim = (b) => ({ ...b, height: b.height * 0.9 });
  const none = r.every((a, i) => r.every((b, j) => i === j || !overlap(trim(a), trim(b))));
  assert.ok(none, 'no word covers another');
  assert.ok(r[3].height > r[2].height * 1.5 && r[6].height > r[4].height * 2, 'keywords far bigger');
  assert.ok(rects({ ...S, emphasisSize: 'large' }, 3.4, say('so aware now', 'aware'))[1].height > rects(S, 3.4, say('so aware now', 'aware'))[1].height, 'large is larger');
  for (const text of ['Responsibility', 'I am extraordinarily uncharacteristically loud']) rects({ ...S, fontSize: 30 }, 3, say(text)).forEach((w) => assert.ok(w.x >= 0 && w.x + w.width <= W, `${text}: in frame`));
  const lefts = (align) => { const q = rects({ ...S, stackAlign: align }, 3.4, p); return [q[0].x, q[2].x, q[4].x, q[7].x]; };
  assert.ok(Math.max(...lefts('left')) - Math.min(...lefts('left')) < 1, 'left: one edge');
  assert.ok(Math.max(...lefts('stagger')) - Math.min(...lefts('stagger')) > 20, 'stepped: not one edge');
  assert.ok(rects({ ...S, enableKeywordHighlighting: false }, 3.4, p).some((w) => w.height > r[0].height * 2), 'stacked with keywords off too');
  const { resolvePhraseParams } = await import('../shared/captionTransform.js');
  const one = { ...p, captionEventId: 'c1' };
  const own = { captionLayout: 'flow', captionTransforms: { 'event:c1': { captionLayout: 'stacked', stackAlign: 'right' } } };
  assert.strictEqual(resolvePhraseParams(own, one).captionLayout, 'stacked', 'one caption\'s own layout');
  assert.strictEqual(resolvePhraseParams(own, { ...p, captionEventId: 'c2' }).captionLayout, 'flow', 'the others keep theirs');
  // Two-colour keywords, drawn: its first letters one colour, its last the other.
  const { drawCaptionFrameForExport } = await import('../shared/captionGraphics.js');
  const canvas = createCanvas(W, H); const ctx = canvas.getContext('2d');
  const params = { ...S, keywordColor: '#FF0000', keywordColor2: '#0000FF', enableKeywordHighlighting: true, position: 'center' };
  const word = say('Responsibility', 'Responsibility');
  drawCaptionFrameForExport(ctx, { canvasWidth: W, canvasHeight: H, activePhrase: word, currentTime: 1.2, cssConfig: getCSSPreviewFromConfig(params), params, createOffscreenCanvas: (a, b) => createCanvas(a, b), clearCanvas: false });
  const d = ctx.getImageData(0, 0, W, H).data;
  const mean = (x0, x1) => { let red = 0; let blue = 0; for (let y = 0; y < H; y += 2) for (let x = x0; x < x1; x += 2) { const i = (y * W + x) * 4; if (d[i + 3] > 250) { red += d[i]; blue += d[i + 2]; } } return red - blue; };
  assert.ok(mean(0, W / 3) > 0 && mean((W * 2) / 3, W) < 0, 'red to blue across the word');
  // The font chosen is the font drawn, in a keyword look as in the others.
  const wide = (fontFamily) => rects({ ...S, captionLayout: 'flow', fontFamily }, 3, say('constantly here'))[0].width;
  assert.ok(Math.abs(wide('Anton') - wide('Poppins')) > 5, 'choosing a font changes a keyword look\'s words');
  console.log('✓ Stacked: rows, sizes, steps, inside the frame, per caption, two colours, the chosen font');
}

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
