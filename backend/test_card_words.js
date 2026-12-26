/**
 * WHO SHOWS A SPOKEN WORD (V2.9.74, shared/cardWords.js): a word card made from
 * captions and the Captions lane never show the same word twice, and never
 * lose one. Cut, trim, lengthen and "Back to caption".
 */
import assert from 'assert';
import { textElementFromCaption, normalizeTextElement, activeTiming } from '../shared/textElement.js';
import { splitTimingAt, placeCardWords, captionsBackFrom, holdsTimedWords } from '../shared/cardWords.js';

let checks = 0;
const ok = (cond, name) => { assert.ok(cond, name); checks += 1; console.log(`✓ ${name}`); };

// "most people think | dopamine is a feel-good chemical | but dopamine is"
const text = 'most people think dopamine is a feel-good chemical but dopamine is';
const words = text.split(' ').map((word, i) => ({ word, start: 1 + i * 0.4, end: 1 + i * 0.4 + 0.3 }));
const cap = (id, from, to) => ({ id, start: words[from].start, end: words[to].end, wordIndices: Array.from({ length: to - from + 1 }, (_, k) => from + k), breakAfterIndices: [], enabled: true });
const c0 = cap('c0', 0, 2);
const c1 = cap('c1', 3, 7);
const c2 = cap('c2', 8, 10);
const say = (el) => (activeTiming(el) || []).map((t) => t.word).join(' ');
const laneWords = (lane) => lane.flatMap((e) => e.wordIndices).sort((a, b) => a - b);

// A card made from c0 + c1 (as captionsToScene makes it); c2 stays a caption.
const merged = { ...c0, end: c1.end, wordIndices: [...c0.wordIndices, ...c1.wordIndices], breakAfterIndices: [] };
const made = textElementFromCaption({ kind: 'interlude', event: merged, words });
const card = normalizeTextElement({ ...made, source: { kind: 'caption', event: c0, transform: null, more: [{ event: c1, transform: null }] } });
ok(holdsTimedWords(card), 'a card made from captions holds their timed words');
ok(say(card) === 'most people think dopamine is a feel-good chemical', 'the card says both captions');

// --- Cut ----------------------------------------------------------------------
{
  const cut = words[3].start; // at "dopamine"
  const halves = splitTimingAt(card, cut);
  ok(halves.left.text === 'most people think', 'cut at "dopamine": the first half keeps only "most people think"');
  ok(halves.right.text === 'dopamine is a feel-good chemical', 'cut at "dopamine": the second half starts at "dopamine"');
  const both = [...halves.left.timing, ...halves.right.timing].map((t) => t.wordIndex);
  ok(new Set(both).size === both.length && both.length === 8, 'no word is in both halves, none is lost');

  // Cut the second half again: still no duplicate.
  const right = normalizeTextElement({ ...card, id: 'r', start: cut, timeOrigin: card.start, timing: halves.right.timing, text: halves.right.text });
  ok(say(right) === 'dopamine is a feel-good chemical', 'the second half reads from "dopamine" (its words keep their clock)');
  const again = splitTimingAt(right, words[5].start);
  ok(again.left.text === 'dopamine is' && again.right.text === 'a feel-good chemical', 'a second cut splits only that half\'s words');

  // A half trimmed does not take the other half's words.
  const left = normalizeTextElement({ ...card, end: cut, timing: halves.left.timing, text: halves.left.text });
  const placed = placeCardWords(left, { start: left.start, end: card.end, words, captionEvents: [c2] });
  ok(say(placed.element) === 'most people think', 'lengthening the first half does not take words the second half holds');
}

// --- Trim ---------------------------------------------------------------------
{
  const end = words[5].start; // trim the tail back to before "a"
  const placed = placeCardWords(card, { end, words, captionEvents: [c2] });
  ok(placed.changed, 'a tail trim changes who shows the words');
  ok(say(placed.element) === 'most people think dopamine is', 'the card keeps the words said while it is up');
  const lane = placed.captionEvents;
  const back = lane.find((e) => e.wordIndices.includes(5));
  ok(back && back.wordIndices.join() === '5,6,7', 'the trimmed words go back to the Captions lane as a caption');
  ok(lane.some((e) => e.id === 'c2'), 'the caption after it is untouched');
  ok(laneWords(lane).join() === '5,6,7,8,9,10', 'the captions carry on from where the card stops: no word lost');

  // Lengthen it again: it takes its words back from the captions.
  const trimmed = placed.element;
  const grown = placeCardWords(trimmed, { end: card.end, words, captionEvents: lane });
  ok(say(grown.element) === 'most people think dopamine is a feel-good chemical', 'lengthening takes its own words back');
  ok(laneWords(grown.captionEvents).join() === '8,9,10', 'and the Captions lane no longer shows them');
  ok(!grown.captionEvents.some((e) => e.wordIndices.includes(5)), 'no word is shown twice');

  // Trimmed so all of one source caption falls outside: it comes back as itself.
  const short = placeCardWords(card, { end: words[3].start, words, captionEvents: [c2] });
  ok(short.captionEvents.some((e) => e.id === 'c1' && e.wordIndices.join() === '3,4,5,6,7'), 'a whole caption trimmed off comes back as itself (its id keeps its edits)');

  // Lengthening a card never takes a caption that is not its own.
  const greedy = placeCardWords(card, { end: words[10].end + 1, words, captionEvents: [c2] });
  ok(greedy.captionEvents.some((e) => e.id === 'c2' && e.wordIndices.length === 3), 'a caption that was never in the card stays a caption');
}

// --- Head trim ----------------------------------------------------------------
{
  const start = words[3].start;
  const placed = placeCardWords(card, { start, words, captionEvents: [c2] });
  ok(say(placed.element) === 'dopamine is a feel-good chemical', 'a head trim gives back the words before it');
  ok(placed.element.timeOrigin === card.start, 'a head trim keeps its words\' clock');
  const t = activeTiming(placed.element).find((x) => x.wordIndex === 3);
  ok(Math.abs(placed.element.timeOrigin + t.offset - words[3].start) < 1e-6, 'so "dopamine" still shows when it is said');
  ok(placed.captionEvents.some((e) => e.id === 'c0'), '"most people think" is a caption again, as itself');
}

// --- Back to caption ----------------------------------------------------------
{
  const half = normalizeTextElement({ ...card, timing: activeTiming(card).filter((t) => t.wordIndex >= 3), text: 'dopamine is a feel-good chemical' });
  const back = captionsBackFrom(half, words);
  ok(back.length === 1 && back[0].event.id === 'c1', 'Back to caption brings back only the caption it still holds');
  const part = normalizeTextElement({ ...card, timing: activeTiming(card).filter((t) => t.wordIndex <= 4), text: 'most people think dopamine is' });
  const parts = captionsBackFrom(part, words);
  ok(parts.length === 2 && parts[0].event.id === 'c0' && parts[1].event.wordIndices.join() === '3,4', 'a part of a caption comes back as a caption of those words');
  const typed = normalizeTextElement({ ...card, text: 'something typed over it' });
  ok(captionsBackFrom(typed, words) === null, 'typed-over text falls back to the whole captions, as before');
  ok(splitTimingAt(typed, words[3].start) === null, 'and a cut keeps typed text on both halves, as before');
}

// --- Per-word edits follow their word -----------------------------------------
{
  const styled = normalizeTextElement({ ...card, wordTransforms: { w3: { color: '#ff0000' }, w0: { color: '#ffffff' } } });
  const halves = splitTimingAt(styled, words[3].start);
  ok(halves.right.wordTransforms?.w0?.color === '#ff0000', 'cut: "dopamine" keeps its colour on the second half (now its first word)');
  ok(halves.left.wordTransforms?.w0?.color === '#ffffff' && !halves.left.wordTransforms.w3, 'and the first half keeps only its own words\' edits');
  const trimmed = placeCardWords(styled, { start: words[3].start, words, captionEvents: [c2] });
  ok(trimmed.element.wordTransforms?.w0?.color === '#ff0000', 'head trim: the edit stays on "dopamine"');
}

console.log(`\n${checks} checks passed`);
