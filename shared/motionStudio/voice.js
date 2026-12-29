/**
 * SCENES THAT FOLLOW THE VOICE (V2.9.91): each word on screen comes in as it
 * is said, and what a word brings with it (a photo with a name) lands on it.
 *
 * `heard` is what is said while a scene is on: [{ w, t, e }], the word and the
 * scene seconds it starts and ends (src/js/components/voiceFollow.js keeps it
 * on the layer; from a made voice's own word times, or the captions' words).
 *
 * Pure. Matching forgives what people change on screen: capitals, commas,
 * "1878" for "eighteen seventy eight" is NOT guessed (it falls back to the
 * scene's own timing), a word left out or added is.
 */

import { findWords } from './typeset.js';
import { ALL_WORDS } from './wordMoves.js';

/** A word as it is compared: letters and numbers only, accents kept apart from nothing else. */
export const plainWord = (w) => String(w ?? '').toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/[^\p{L}\p{N}]+/gu, '');

/** Seconds a word starts coming in before it is said: it is there when it is heard. */
export const LEAD = 0.1;

/**
 * When each word of `content` is said: [seconds | null per word], or null when
 * fewer than half of them are heard in this order. The best run is found, not
 * the first, so a common word earlier in the sentence does not steal it.
 */
export function timesFor(content, heard) {
  const want = String(content ?? '').split(/\s+/).filter(Boolean).map(plainWord);
  const said = (heard || []).map((h) => ({ ...h, p: plainWord(h.w) }));
  if (!want.length || !said.length) return null;
  let best = null;
  for (let from = 0; from < said.length; from++) {
    if (!want.includes(said[from].p)) continue;
    const at = want.map(() => null); let j = from; let hits = 0; let last = from;
    for (let i = 0; i < want.length; i++) {
      if (!want[i]) continue;
      // Up to six words may be said between two that are shown.
      for (let k = j; k < Math.min(said.length, j + 7); k++) if (said[k].p === want[i]) { at[i] = said[k].t; j = k + 1; last = k; hits++; break; }
    }
    const score = hits - (last - from) * 0.01;
    if (hits && (!best || score > best.score)) best = { at, hits, score };
  }
  const real = want.filter(Boolean).length;
  return best && best.hits >= Math.max(1, Math.ceil(real / 2)) ? best.at : null;
}

/** Those times with the gaps filled: a word not heard comes in between its neighbours. */
export function filledTimes(at) {
  const out = [...at]; const known = out.map((t, i) => (t == null ? -1 : i)).filter((i) => i >= 0);
  if (!known.length) return null;
  for (let i = 0; i < out.length; i++) {
    if (out[i] != null) continue;
    const before = known.filter((k) => k < i).pop(); const after = known.find((k) => k > i);
    out[i] = before == null ? at[after] : after == null ? at[before] + 0.12 * (i - before) : at[before] + ((at[after] - at[before]) * (i - before)) / (after - before);
  }
  // Never backwards.
  for (let i = 1; i < out.length; i++) out[i] = Math.max(out[i], out[i - 1]);
  return out;
}

const ONES = 'zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen'.split(' ');
const TENS = 'twenty thirty forty fifty sixty seventy eighty ninety'.split(' ');
/** Whole numbers said in a list of words, as figures or in words ("seventy-two", "1,200"): [{ value, from, to }], `to` not included. */
export function numbersIn(list) {
  const out = []; let open = null; const shut = () => { if (open) out.push({ value: open.sum + open.now, from: open.from, to: open.to }); open = null; };
  list.forEach((word, i) => {
    const raw = String(word).replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '');
    if (/^\d[\d,]*$/.test(raw)) { shut(); out.push({ value: Number(raw.replace(/,/g, '')), from: i, to: i + 1 }); return; }
    const parts = raw.toLowerCase().split('-'); const kinds = parts.map((p) => (ONES.includes(p) ? ['one', ONES.indexOf(p)] : TENS.includes(p) ? ['ten', (TENS.indexOf(p) + 2) * 10] : p === 'hundred' ? ['x', 100] : p === 'thousand' ? ['k', 1000] : null));
    if (kinds.some((k) => !k)) { if (!(raw.toLowerCase() === 'and' && open && open.now >= 100 && open.now % 100 === 0)) shut(); return; }
    kinds.forEach(([kind, v]) => {
      // "one two three" is three numbers, "twenty one" is one.
      if (open && ((kind === 'one' && !(open.now % 10 === 0 && open.now % 100 !== 10 && (open.now > 0 || open.sum > 0) && (v < 10 || open.now % 100 === 0))) || (kind === 'ten' && open.now % 100 !== 0))) shut();
      if (!open) { if (kind === 'x' || kind === 'k') return; open = { sum: 0, now: 0, from: i, to: i + 1 }; }
      if (kind === 'x') open.now *= v; else if (kind === 'k') { open.sum += open.now * v; open.now = 0; } else open.now += v;
      open.to = i + 1;
    });
    if (/[.,;:!?…]["')\]”’]*$/.test(String(word))) shut();
  });
  shut(); return out;
}
/** When a number is said, as figures or in words; else `otherwise`. */
export function numberCue(value, heard, otherwise) {
  const hit = numbersIn((heard || []).map((h) => h.w)).find((x) => x.value === value);
  return hit ? Math.max(0, heard[hit.from].t - LEAD) : otherwise;
}

/** When `content` starts being said, for something that should land with it; else `otherwise`. */
export function cue(content, heard, otherwise) {
  const at = timesFor(content, heard);
  const first = at?.find((t) => t != null);
  return first == null ? otherwise : Math.max(0, first - LEAD);
}

/**
 * A scene's words timed to the voice: every text part that comes in a word at
 * a time gets the moment of each word; one that comes in by the letter starts
 * with its first word. Parts whose words are not said keep their own timing.
 */
/** The moves of a text part that wait for their word, started when it is said (one that turns into another: once it has been). */
function movesSaid(nd, heard) {
  if (!nd.wordMoves?.some((m) => m.said) || typeof nd.text?.content !== 'string') return nd;
  const { content } = nd.text;
  const at = timesFor(content, heard);
  if (!at) return nd;
  const places = [...content.matchAll(/\S+/g)].map((m) => m.index);
  return { ...nd, wordMoves: nd.wordMoves.map((m) => {
    if (!m.said) return m;
    const from = m.words === ALL_WORDS ? 0 : findWords(content, m)[0]?.[0];
    const t = from === undefined ? null : at[places.findLastIndex((p) => p <= from)];
    if (t == null) return m;
    const end = heard.find((h) => h.t === t)?.e ?? t;
    return { ...m, start: Math.max(0, Math.round((m.kind === 'turn' ? end + 0.1 : t + 0.05) * 1000) / 1000) };
  }) };
}

export function followVoice(scene, heard) {
  if (!heard?.length || !scene?.nodes) return scene;
  return { ...scene, nodes: scene.nodes.map((node) => {
    const nd = movesSaid(node, heard);
    const enter = nd.kind === 'text' ? nd.textAnim?.in : null;
    if (!enter || enter.at || typeof nd.text?.content !== 'string') return nd;
    const found = timesFor(nd.text.content, heard);
    if (!found) return nd;
    const at = filledTimes(found).map((t) => Math.max(0, Math.round((t - LEAD) * 1000) / 1000));
    const next = enter.by === 'word' ? { ...enter, order: 'start', start: at[0], at } : { ...enter, start: at[0] };
    return { ...nd, ...(nd.in !== undefined ? { in: Math.min(nd.in, at[0]) } : {}), textAnim: { ...nd.textAnim, in: next } };
  }) };
}

/** What is said during a clip, in its own seconds: `words` are [{ w, t, e }] on the timeline. */
export const heardDuring = (words, start, end) => (words || []).filter((x) => x.e > start && x.t < end)
  .map((x) => ({ w: x.w, t: Math.round((x.t - start) * 1000) / 1000, e: Math.round((x.e - start) * 1000) / 1000 }));

const MAX_HEARD = 400;
/** The stored words, cleaned. */
export const cleanHeard = (raw) => (Array.isArray(raw) ? raw.filter((x) => x && typeof x.w === 'string' && Number.isFinite(x.t) && Number.isFinite(x.e)).slice(0, MAX_HEARD).map((x) => ({ w: x.w.slice(0, 60), t: x.t, e: x.e })) : []);
