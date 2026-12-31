/**
 * WORDS SPELLED YOUR WAY (V2.9.139). A name the listener keeps mishearing is
 * corrected once: everywhere in this video, and in every video after it. Pure.
 *
 * A rule is { from, to }: the word as it was heard, and as it should read. Only
 * the word itself changes: the punctuation around it, and a possessive ('s) it
 * carries, stay ("Bihind's," -> "bhYnd's,").
 */
export const MAX_SPELLINGS = 200;
const EDGE = /^([^\p{L}\p{N}]*)(.*?)(['’]s)?([^\p{L}\p{N}]*)$/su;

function parts(text) {
  const [, before, core, owned = '', after] = String(text ?? '').trim().match(EDGE) || ['', '', '', '', ''];
  return { before, core, owned, after };
}
/** The word on its own: no punctuation, no possessive. */
export const wordCore = (text) => parts(text).core;
/** Two spellings of one word, whatever their capitals and punctuation. */
const key = (text) => wordCore(text).normalize('NFC').toLowerCase().replace(/’/g, "'");

/** `text` with its word changed to `to`, or `text` itself when that changes nothing. */
export function respell(text, to) {
  const p = parts(text);
  if (!p.core) return text;
  const next = `${p.before}${to}${p.owned}${p.after}`;
  return next === String(text).trim() ? text : next;
}

/** What changing `before` into `after` by hand says about the word: { from, to }, or null (only punctuation changed, nothing left, or a sentence typed). */
export function spellingFrom(before, after) {
  const from = wordCore(before); let to = wordCore(after);
  // "Siobhan" typed over "Shivon's": the possessive was on the old word only.
  if (!to && String(after ?? '').trim()) to = String(after).trim();
  if (!from || !to || from === to || to.length > 60) return null;
  return { from, to };
}

/** Every place in `words` that still reads the old way: their indices. */
export function wordsToFix(words, rule) {
  const k = key(rule.from); const out = [];
  (words || []).forEach((w, i) => { const t = w?.word ?? w?.text; if (key(t) === k && wordCore(t) !== rule.to) out.push(i); });
  return out;
}

/** The rules as stored: safe, one per misheard word (the newest wins). */
export function cleanSpellings(list) {
  const byWord = new Map();
  (Array.isArray(list) ? list : []).forEach((r) => {
    const from = wordCore(r?.from); const to = String(r?.to ?? '').trim().slice(0, 60);
    if (from && to && from !== to) { byWord.delete(key(from)); byWord.set(key(from), { from, to }); }
  });
  return [...byWord.values()].slice(-MAX_SPELLINGS);
}

/** Words fresh from the listener, spelled your way. Same list back when nothing changes. */
export function spellWords(words, rules) {
  const map = new Map(cleanSpellings(rules).map((r) => [key(r.from), r.to]));
  if (!map.size) return words;
  let changed = false;
  const next = (words || []).map((w) => {
    const text = w?.word ?? w?.text; const to = map.get(key(text));
    const fixed = to ? respell(text, to) : text;
    if (fixed === text) return w;
    changed = true;
    return { ...w, ...('word' in w ? { word: fixed } : {}), ...('text' in w ? { text: fixed } : {}) };
  });
  return changed ? next : words;
}

/**
 * The names told to the listener beforehand, so it hears them right in the
 * first place. It takes a short text only: the newest that fit.
 */
export function spellingHint(rules, max = 400) {
  const seen = new Set(); const out = []; let size = 0;
  for (const { to } of cleanSpellings(rules).reverse()) {
    if (seen.has(to.toLowerCase())) continue;
    if (size + to.length + 2 > max) break;
    seen.add(to.toLowerCase()); out.push(to); size += to.length + 2;
  }
  return out.length ? `${out.join(', ')}.` : '';
}
