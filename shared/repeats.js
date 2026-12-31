/**
 * SAID TWICE (V2.9.137) — the parts of a recording the speaker said again:
 * found in the transcript's words by plain rules, no model. Proposals, never
 * edits (src/components/CleanUpCard.jsx shows them; shared/cleanUp.js plans
 * the cuts).
 *
 * WHAT COUNTS
 *  - restart   the same words straight after each other: "this year, this year has"
 *  - retake    the same sentence said again, a word or so changed: "This year
 *              has been a crazy one. 2026 has been a crazy one."
 *  - unfinished  a start given up on, then begun again: "I went to the, I went home"
 *  - hanging   a lone "and" or "so" left between two long silences
 *  - filler    um, uh, erm
 * The LAST try is the one kept: people stop when they have said it right.
 *
 * WHAT DOES NOT: saying a thing twice on purpose. A list ("looking for money,
 * looking for ways"), two halves joined by and / but / or, emphasis ("very very good") and
 * three in a row that open alike stay.
 */
const FILLERS = new Set(['um', 'umm', 'uh', 'uhh', 'uhm', 'erm', 'er', 'hmm', 'mmm']);
const JOINERS = new Set(['and', 'but', 'or', 'nor', 'also', 'then', 'yet', 'plus']);
const HANGING = new Set(['and', 'so', 'but', 'then', 'like', 'or', 'because', 'the', 'a', 'to']);
// One word doubled is a slip only when it is a small word nobody doubles on purpose.
const SLIPS = new Set(['i', 'the', 'a', 'an', 'and', 'to', 'of', 'in', 'is', 'it', 'my', 'we', 'he', 'she', 'they', 'you', 'for', 'with', 'on', 'at', 'was', 'were', 'this', 'but', 'so', 'if', 'as', 'i\'m', 'it\'s', 'or', 'are', 'be', 'your', 'our']);
/** A silence this long on both sides leaves a word hanging. */
const HANGING_GAP = 0.8;
/** A silence that shows a start was given up on. */
const BREAK_GAP = 0.35;
const MAX_RESTART = 8;
const MAX_SENTENCE = 24;

const clean = (w) => String(w?.word ?? '').toLowerCase().replace(/[’`]/g, '\'').replace(/[^\p{L}\p{N}']/gu, '');
const ends = (w) => /[.!?…]["')\]]*\s*$/.test(String(w?.word ?? ''));
const pauses = (w) => /[,;:.!?…-]["')\]]*\s*$/.test(String(w?.word ?? ''));

/** How many words two runs share, in order. */
function shared(a, b) {
  let row = new Array(b.length + 1).fill(0);
  for (let i = 0; i < a.length; i += 1) {
    const next = [0];
    for (let j = 0; j < b.length; j += 1) next.push(a[i] === b[j] ? row[j] + 1 : Math.max(row[j + 1], next[j]));
    row = next;
  }
  return row[b.length];
}

/**
 * @param {{word:string,start:number,end:number}[]} words
 * @returns {{ from:number, to:number, again:number|null, kind:string, text:string }[]}
 *   words from..to (both included) to take out; `again`: where it is said again
 */
export function findRepeats(words) {
  const list = Array.isArray(words) ? words : [];
  const n = list.length;
  const w = list.map(clean);
  const gap = (i) => (i > 0 && i < n ? list[i].start - list[i - 1].end : Infinity); // the silence before word i
  const found = [];
  const add = (from, to, again, kind, style = false) => found.push({ from, to, again, kind, style, text: list.slice(from, to + 1).map((x) => x.word).join(' ') });

  for (let i = 0; i < n;) {
    if (!w[i]) { i += 1; continue; }
    if (FILLERS.has(w[i])) { add(i, i, null, 'filler'); i += 1; continue; }
    if (HANGING.has(w[i]) && gap(i) >= HANGING_GAP && gap(i + 1) >= HANGING_GAP && i + 1 < n) { add(i, i, null, 'hanging'); i += 1; continue; }

    const k = retakeAt(i) ?? restartAt(i);
    if (k) { add(i, k.again - 1, k.again, k.kind, k.style); i = k.again; continue; }
    i += 1;
  }
  // Three or more in a row that open alike and end differently ("That is what I
  // said. That is what I meant. That is what I need.") are said on purpose.
  const linked = (a, b) => a?.style && b?.style && a.again === b.from;
  return found.filter((f, k) => !linked(found[k - 1], f) && !linked(f, found[k + 1])).map(({ style, ...f }) => f);

  /** Whether the words from i are said again further on: { again, kind }. */
  function restartAt(i) {
    for (let m = Math.min(MAX_RESTART, Math.floor((n - i) / 2)); m >= 1; m -= 1) {
      let same = true;
      for (let j = 0; j < m && same; j += 1) same = !!w[i + j] && w[i + j] === w[i + m + j];
      if (!same || (m === 1 && !SLIPS.has(w[i]))) continue;
      // The whole of a short sentence, said twice on purpose, ends like one both times.
      if (ends(list[i + m - 1]) && ends(list[i + 2 * m - 1])) continue;
      return { again: i + m, kind: 'restart' };
    }
    // Begun, given up on a word or two later, begun again after a break.
    for (let m = 2; m <= 6; m += 1) {
      for (let left = 1; left <= 2; left += 1) {
        const again = i + m + left;
        if (again + m > n || gap(again) < BREAK_GAP || ends(list[again - 1])) continue;
        let same = true;
        for (let j = 0; j < m && same; j += 1) same = !!w[i + j] && w[i + j] === w[again + j];
        if (same) return { again, kind: 'unfinished' };
      }
    }
    return null;
  }

  /** A whole try and the next one, nearly the same. */
  function retakeAt(i) {
    if (i > 0 && !pauses(list[i - 1]) && gap(i) < BREAK_GAP) return null; // a try begins where a breath does
    if (JOINERS.has(w[i])) return null;
    for (let k = i + 3; k < Math.min(n - 2, i + MAX_SENTENCE); k += 1) {
      if (!pauses(list[k - 1]) && gap(k) < BREAK_GAP) continue;
      if (JOINERS.has(w[k])) continue; // "..., and I'll" goes on: a list, not another try
      let e = k; // the next try, to where it ends
      while (e < n - 1 && !(pauses(list[e]) && e - k >= 2) && e - k < MAX_SENTENCE) e += 1;
      const a = w.slice(i, k); const b = w.slice(k, e + 1);
      const same = shared(a, b);
      const like = (2 * same) / (a.length + b.length);
      const opens = a[0] === b[0] && a[1] === b[1] && a[2] === b[2];
      const closes = a.at(-1) === b.at(-1) && a.at(-2) === b.at(-2) && a.at(-3) === b.at(-3);
      if (same >= 4 && like >= 0.7 && (opens || closes)) return { again: k, kind: 'retake', style: opens && !closes };
    }
    return null;
  }
}
