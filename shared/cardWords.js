/**
 * WHO SHOWS A SPOKEN WORD (V2.9.74) — a word card (or any scene or overlay
 * made from captions, its words still timed to the voice) and the Captions
 * lane share the transcript's words, and every word is shown by exactly ONE
 * of them:
 *
 *   - Cut a card in two: each half keeps only the words said on its side of
 *     the cut (both used to keep all of them, so the second half opened with
 *     the first half's words already on screen).
 *   - Trim a card: the words now outside it go back to the Captions lane, in
 *     the captions they came from, so the captions carry on where the card
 *     stops (they used to belong to nothing and vanish). Lengthen it again
 *     and it takes its own words back from the captions.
 *   - "Back to caption": only the words the card still holds come back.
 *
 * A word's place is decided by when it is SAID on the edited timeline
 * (spanAt), so a card always holds the words spoken while it is up.
 * Pure: the editor (src/js/components/textElements.js, splitClip.js) writes
 * what these return.
 */
import { activeTiming, normalizeTextElement } from './textElement.js';
import { normalizeCaptionEvent } from './captionEvent.js';

const EPS = 1e-3;

/** The captions a caption-made element came from (a word card: several). */
export function sourceEventsOf(element) {
  const src = element?.source;
  if (src?.kind !== 'caption' || !src.event) return [];
  return [src.event, ...(src.more || []).map((m) => m.event)].filter((e) => e && Array.isArray(e.wordIndices));
}

/** Whether the element's words are still the timed words of captions (not typed over). */
export function holdsTimedWords(element) {
  return !!activeTiming(element) && sourceEventsOf(element).length > 0;
}

const originOf = (el) => (Number.isFinite(el.timeOrigin) ? el.timeOrigin : el.start);
const textOf = (timing) => timing.map((t) => t.word).join(' ');

/**
 * Per-word edits are kept by a word's PLACE in the element ("w0", "w1"…):
 * when its words change, each edit follows its spoken word to that word's
 * new place, and an edit whose word left goes with it. Undefined when there
 * is nothing to carry.
 */
export function carryWordTransforms(element, timing) {
  const own = element?.wordTransforms;
  if (!own || !Object.keys(own).length) return undefined;
  const before = activeTiming(element) || [];
  const at = new Map(timing.map((t, k) => [t.wordIndex, k]));
  const out = {};
  Object.entries(own).forEach(([key, entry]) => {
    const m = /^w(\d+)$/.exec(key);
    if (!m) { out[key] = entry; return; }
    const k = at.get(before[Number(m[1])]?.wordIndex);
    if (k != null) out[`w${k}`] = entry;
  });
  return out;
}
const half = (element, timing) => ({ timing, text: textOf(timing), wordTransforms: carryWordTransforms(element, timing) });

/**
 * The element cut at `time` into its two halves' word timing: words said
 * before the cut stay left, the rest go right. Null when its words are not
 * timed (typed text keeps every word on both halves, as before).
 */
export function splitTimingAt(element, time) {
  const timing = activeTiming(element);
  if (!timing) return null;
  const origin = originOf(element);
  const left = timing.filter((t) => origin + t.offset < time - EPS);
  const right = timing.filter((t) => origin + t.offset >= time - EPS);
  return { left: half(element, left), right: half(element, right) };
}

/**
 * The element over [start, end] and the captions round it, with every word
 * of its source captions placed where it is said: inside the span, in the
 * element; outside, on the Captions lane. Words another element holds (the
 * other half of a cut) are left alone. Returns { element, captionEvents,
 * changed } or null when the element does not hold timed caption words.
 *
 * @param {object} element      a normalized text element
 * @param {object} o
 * @param {number} o.start      its span on the timeline (default: its own)
 * @param {number} o.end
 * @param {Array}  o.words      the transcript (source-time seconds)
 * @param {Array}  o.captionEvents  the Captions lane now
 * @param {Function} o.spanAt   source (start, end) → timeline { start, end } or null when cut away
 */
export function placeCardWords(element, { start = element.start, end = element.end, words = [], captionEvents = [], spanAt = (s, e) => ({ start: s, end: e }) }) {
  if (!holdsTimedWords(element)) return null;
  const timing = activeTiming(element);
  const sources = sourceEventsOf(element);
  const held = new Map(timing.map((t) => [t.wordIndex, t]));
  const inCaptions = new Set(captionEvents.flatMap((e) => e.wordIndices || []));
  // The card's own words, in the order they are said: those it holds, and those it gave back.
  const own = [...new Set(sources.flatMap((e) => e.wordIndices))].filter((i) => held.has(i) || inCaptions.has(i));
  // Its words' clock: unchanged by a trim of its head (they stay where they are
  // said). Lengthened before it, the clock starts at the new start and every
  // word's offset grows by as much, so each still shows when it is said.
  const origin = originOf(element);
  const base = Math.min(origin, start);
  const lift = origin - base;
  const keep = [];
  const giveBack = new Set();
  own.forEach((i) => {
    const w = words[i];
    const said = w ? spanAt(Number(w.start), Number(w.end)) : null;
    const mine = held.has(i) ? { ...held.get(i), offset: held.get(i).offset + lift } : null;
    if (!said) { if (mine) keep.push(mine); return; } // cut out of the video: left as it was
    if (said.start >= start - EPS && said.start < end - EPS) {
      keep.push(mine || {
        word: String(w.word ?? w.text ?? '').trim(),
        offset: Math.max(0, said.start - base),
        duration: Math.max(0.01, said.end - said.start),
        wordIndex: i,
        isKeyword: !!w.isKeyword,
        breakAfter: false
      });
    } else giveBack.add(i);
  });
  // Anything it held that is not one of its source words (none, normally) stays.
  timing.forEach((t) => { if (!own.includes(t.wordIndex)) keep.push({ ...t, offset: t.offset + lift }); });
  keep.sort((a, b) => a.offset - b.offset);

  // The Captions lane: the card's words taken off it, then those it gives back
  // put on it, grouped as the captions they came from.
  const moving = new Set(own);
  const lane = captionEvents
    .map((e) => (e.wordIndices.some((i) => moving.has(i)) ? normalizeCaptionEvent({ ...e, wordIndices: e.wordIndices.filter((i) => !moving.has(i)), breakAfterIndices: [] }) : e))
    .filter(Boolean);
  sources.forEach((src) => {
    const back = src.wordIndices.filter((i) => giveBack.has(i));
    if (!back.length) return;
    const times = back.map((i) => words[i]).filter(Boolean);
    const whole = back.length === src.wordIndices.length;
    lane.push(normalizeCaptionEvent({
      // The whole caption comes back as itself (its id keeps its own edits); a part is a new caption.
      ...(whole && !lane.some((e) => e.id === src.id) ? { id: src.id, breakAfterIndices: src.breakAfterIndices } : {}),
      start: Math.min(...times.map((w) => Number(w.start))),
      end: Math.max(...times.map((w) => Number(w.end))),
      wordIndices: back,
      enabled: src.enabled !== false
    }));
  });
  lane.sort((a, b) => a.start - b.start);

  const sameWords = keep.length === timing.length && keep.every((t, k) => t.wordIndex === timing[k].wordIndex);
  const next = normalizeTextElement({
    ...element,
    start,
    end,
    // Its words' clock, when it is not its start (a trimmed head, the second half of a cut).
    ...(Number.isFinite(element.timeOrigin) || base !== start ? { timeOrigin: base } : {}),
    ...(sameWords && !lift ? {} : half(element, keep))
  });
  const lanesSame = lane.length === captionEvents.length && lane.every((e, k) => e === captionEvents[k]);
  return { element: next, captionEvents: lane, changed: !sameWords || !lanesSame || lift > 0 };
}

/**
 * "Back to caption": the captions that come back for an element — the words it
 * still holds, grouped as the captions they came from. Pieces of those same
 * captions already back on the Captions lane (given back by a trim) are joined
 * in, so a caption comes back WHOLE, as itself, with its own edits, rather than
 * in pieces. Each entry: { event, transform, replaces } — `replaces` the ids
 * of the lane pieces it takes the place of. Null when its words are not timed
 * captions any more (typed over): then every source caption comes back whole,
 * as before. `heldElsewhere`: the words other elements show (the other half of
 * a cut) — those stay there; any other word of its captions (one hidden from
 * the card, say) comes back with them.
 */
export function captionsBackFrom(element, words = [], captionEvents = [], heldElsewhere = new Set()) {
  if (!holdsTimedWords(element)) return null;
  const held = new Set(activeTiming(element).map((t) => t.wordIndex));
  const src = element.source;
  const entries = [{ event: src.event, transform: src.transform }, ...(src.more || [])];
  return entries.map(({ event, transform }) => {
    const all = event.wordIndices || [];
    const inSource = new Set(all);
    const pieces = captionEvents.filter((e) => e.wordIndices?.length && e.wordIndices.every((i) => inSource.has(i)));
    const onLane = new Set(pieces.flatMap((e) => e.wordIndices));
    const mine = all.filter((i) => held.has(i) || onLane.has(i) || !heldElsewhere.has(i));
    if (!all.some((i) => held.has(i))) return null;
    const replaces = pieces.map((e) => e.id);
    if (mine.length === all.length) return { event: normalizeCaptionEvent(event), transform: transform || null, replaces };
    const times = mine.map((i) => words[i]).filter(Boolean);
    return {
      event: normalizeCaptionEvent({ start: Math.min(...times.map((w) => Number(w.start))), end: Math.max(...times.map((w) => Number(w.end))), wordIndices: mine, enabled: event.enabled !== false }),
      transform: transform || null,
      replaces
    };
  }).filter((b) => b && b.event);
}

/**
 * The caption next to an element made from captions, on the Captions lane:
 * the nearest one that ends before it starts ('before') or starts after it
 * ends ('after'). { event, span } or null. Its words can then be taken in
 * with withCaption.
 */
export function neighbourCaption(element, side, { captionEvents = [], spanAt = (s, e) => ({ start: s, end: e }) } = {}) {
  if (!holdsTimedWords(element)) return null;
  const placed = captionEvents.map((event) => ({ event, span: spanAt(event.start, event.end) })).filter((x) => x.span);
  if (side === 'before') {
    return placed.filter((x) => x.span.end <= element.start + 0.05).sort((a, b) => b.span.end - a.span.end)[0] || null;
  }
  return placed.filter((x) => x.span.start >= element.end - 0.05).sort((a, b) => a.span.start - b.span.start)[0] || null;
}

/**
 * The element grown to take in a caption (its neighbour, from neighbourCaption):
 * the caption becomes one of its sources, it reaches over the caption's span,
 * and its words come off the Captions lane into it, still timed to the voice.
 * Returns placeCardWords' { element, captionEvents, changed }.
 */
export function withCaption(element, neighbour, transform, { words = [], captionEvents = [], spanAt } = {}) {
  if (!neighbour || !holdsTimedWords(element)) return null;
  const src = element.source;
  const grown = { ...element, source: { ...src, more: [...(src.more || []), { event: { ...neighbour.event }, transform: transform || null }] } };
  return placeCardWords(grown, {
    start: Math.min(element.start, neighbour.span.start),
    end: Math.max(element.end, neighbour.span.end),
    words,
    captionEvents,
    spanAt
  });
}
