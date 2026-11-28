/**
 * V2.5.0 — the ASS fallback burns the captions the user has: their caption
 * events (retimes, splits, merges), without switched-off words, laid onto an
 * edited timeline (cuts, reordered pieces, speed).
 *
 *   node backend/test_caption_fallback.js
 */
import assert from 'assert';
import { captionPhrasesFor } from './services/subtitleService.js';
import { phrasesOnTimeline } from './utils/editedFallback.js';
import { normalizeVideoEdits, resolveSegments } from '../shared/timelineMap.js';

const near = (a, b) => Math.abs(a - b) < 1e-6;
const words = ['one', 'two', 'three', 'four', 'five', 'six'].map((word, i) => ({ word, start: i, end: i + 0.8 }));

// --- Caption events win over the grouper ---------------------------------------------
{
  const captionEvents = [
    { id: 'a', start: 0, end: 1.8, wordIndices: [0, 1] },
    { id: 'b', start: 2, end: 5.8, wordIndices: [2, 3, 4, 5], breakAfterIndices: [1] },
    { id: 'off', start: 9, end: 9.5, wordIndices: [], enabled: false }
  ];
  const phrases = captionPhrasesFor({ words }, { captionEvents });
  assert.deepStrictEqual(phrases.map((p) => p.words.map((w) => w.word)), [['one', 'two'], ['three', 'four', 'five', 'six']]);
  assert.strictEqual(phrases[1].captionEventId, 'b');
  console.log('✓ the user\'s own captions are burned, not regrouped');

  // Hidden words left out; a caption with nothing left dropped; a break after
  // a hidden word moves to the word before it.
  const captionTransforms = { w0: { hidden: true }, w1: { hidden: true }, w3: { hidden: true } };
  const shown = captionPhrasesFor({ words }, { captionEvents, captionTransforms });
  assert.deepStrictEqual(shown.map((p) => p.words.map((w) => w.word)), [['three', 'five', 'six']]);
  assert.deepStrictEqual(shown[0].breakAfterIndices, [0]);
  console.log('✓ switched-off words are not burned');
}

// --- Without events: the grouper, still without hidden words -----------------------------
{
  const phrases = captionPhrasesFor({ words }, { captionTransforms: { w2: { hidden: true } } });
  assert.ok(phrases.length > 0);
  assert.ok(phrases.every((p) => p.words.every((w) => w.word !== 'three')));
  console.log('✓ grouped captions skip hidden words too');
}

// --- Laid onto an edited timeline ------------------------------------------------------
{
  const D = 10;
  const phrase = { start: 0, end: 5.8, words: words.slice(0, 6).map((w, i) => ({ ...w, wordIndex: i })), breakAfterIndices: [2] };
  // 2.5–3.5 cut away ("three" starts at 2, cut at its middle... kept by the piece playing most of it).
  const cut = resolveSegments(normalizeVideoEdits({ segments: [{ id: 'a', sourceIn: 0, sourceOut: 2.5 }, { id: 'b', sourceIn: 3.5, sourceOut: D }] }, D), D);
  const onCut = phrasesOnTimeline([phrase], cut);
  assert.strictEqual(onCut.length, 2, 'a caption across a cut: one per piece');
  assert.deepStrictEqual(onCut.map((p) => p.words.map((w) => w.word)), [['one', 'two', 'three'], ['five', 'six']]);
  assert.ok(near(onCut[1].start, 2.5) && near(onCut[1].words[0].start, 2.5 + 0.5), '"five" (source 4) plays at 3');
  assert.deepStrictEqual(onCut[0].breakAfterIndices, [], 'no break after the last word of a piece');
  assert.ok(onCut.every((p) => p.words.every((w) => w.word !== 'four')), '"four" (3–3.8) was cut away');

  // Reordered: the later piece plays first.
  const swapped = resolveSegments(normalizeVideoEdits({ segments: [{ id: 'b', sourceIn: 4, sourceOut: D }, { id: 'a', sourceIn: 0, sourceOut: 2 }] }, D), D);
  const onSwap = phrasesOnTimeline([phrase], swapped);
  assert.deepStrictEqual(onSwap.map((p) => [p.words[0].word, +p.start.toFixed(2)]), [['five', 0], ['one', 6]]);

  // 2× speed: word timings halve within the piece.
  const fast = resolveSegments(normalizeVideoEdits({ segments: [{ id: 'f', sourceIn: 0, sourceOut: D, speed: 2 }] }, D), D);
  const onFast = phrasesOnTimeline([phrase], fast);
  assert.ok(near(onFast[0].words[4].start, 2) && near(onFast[0].words[4].end, 2.4));
  console.log('✓ captions follow cuts, reordered pieces and speed on the edited timeline');
}

console.log('\nAll caption fallback checks passed.');
