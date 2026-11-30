/**
 * FINDING LISTS IN WHAT WAS SAID (V2.8.6) — "here are five home office
 * hacks… first… my next one… another one is…". From the import's analysis
 * marks first (the AI pass that already read the transcript), then from the
 * words themselves. Used by the List tool (src/components/ListPanel.jsx);
 * the AI's own list pass (backend/services/listAnalysisService.js) refines it.
 */
export const MAX_LIST_ITEMS = 10;

// ── Finding lists in what was said ───────────────────────────────────────

const NUMBER_WORDS = { two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10 };
const LIST_NOUNS = new Set(('things thing ways tips steps reasons mistakes rules habits secrets lessons ideas signs tools apps books '
  + 'questions facts keys strategies hacks places foods exercises products skills truths ingredients stages types kinds levels '
  + 'methods principles pillars benefits problems myths reasons tricks lies phases rules').split(' '));
const ORDINALS = { first: 1, firstly: 1, second: 2, secondly: 2, third: 3, thirdly: 3, fourth: 4, fifth: 5, sixth: 6, seventh: 7, eighth: 8, ninth: 9, tenth: 10 };
const LOOSE_MARKERS = new Set(['next', 'another', 'also', 'finally', 'lastly', 'last', 'moving', 'plus', 'additionally']);
/** Whether word `j` is among the first three of its sentence ("My next one is…"). */
const nearSentenceStart = (ws, j) => {
  for (let k = 1; k <= 3; k++) {
    if (j - k < 0) return true;
    if (/[.!?]$/.test(String(ws[j - k]?.word ?? ws[j - k]?.text ?? '').trim())) return true;
  }
  return j < 3;
};
const FILLER = new Set(('is to the a an and you your we i it this that of be will should need must have has is are was one thing tip step '
  + 'number reason way rule point item okay so um uh like just really').split(' '));

const clean = (w) => String(w?.word ?? w?.text ?? '').toLowerCase().replace(/[^a-z0-9']/g, '');
const endsSentence = (w) => /[.!?]$/.test(String(w?.word ?? w?.text ?? '').trim());
const endsClause = (w) => /[.!?,;:]$/.test(String(w?.word ?? w?.text ?? '').trim());
const countOf = (token) => (NUMBER_WORDS[token] ?? (/^\d+$/.test(token) && +token >= 2 && +token <= 10 ? +token : null));

/** A short card title from the words after an item's marker: up to three that say something. */
function titleAfter(words, from) {
  const picked = [];
  for (let i = from; i < words.length && i < from + 10 && picked.length < 3; i++) {
    const token = clean(words[i]);
    if (token && !FILLER.has(token) && !ORDINALS[token] && !LOOSE_MARKERS.has(token)) picked.push(String(words[i].word ?? words[i].text).replace(/[^\p{L}\p{N}'-]/gu, ''));
    if (picked.length && endsClause(words[i])) break;
  }
  return picked.join(' ').toUpperCase();
}

// "one" counts as an item number (never as a list's size — a list of one is not a list).
const itemNumber = (token) => (token === 'one' ? 1 : /^\d+$/.test(token) && +token === 1 ? 1 : countOf(token));
// A list noun in the singular: "hack one", "tip two", "step number three".
const singular = (token) => LIST_NOUNS.has(token) || LIST_NOUNS.has(`${token}s`);

/** Where the item marked at word `j` is, if it is the item numbered `expect`. */
function markerAt(ws, j, expect, started) {
  const token = clean(ws[j]);
  const prevEnded = j === 0 || endsSentence(ws[j - 1]) || endsClause(ws[j - 1]);
  const after = clean(ws[j + 1]);
  let m = null;
  if (ORDINALS[token]) m = { n: ORDINALS[token], next: j + 1 };
  else if (token === 'number' && itemNumber(after) != null) m = { n: itemNumber(after), next: j + 2 };
  // "hack one", "tip two", "step number three"
  else if (singular(token) && itemNumber(after) != null) m = { n: itemNumber(after), next: j + 2 };
  else if (singular(token) && after === 'number' && itemNumber(clean(ws[j + 2])) != null) m = { n: itemNumber(clean(ws[j + 2])), next: j + 3 };
  // "One, …  Two, …" — a bare number opening a sentence
  else if (prevEnded && itemNumber(token) != null) m = { n: itemNumber(token), next: j + 1 };
  // "Next…", "My next one…", "Another one is…", "Moving on…", "The last one…":
  // a loose marker near the start of a sentence, once the list has begun.
  else if (LOOSE_MARKERS.has(token) && started && nearSentenceStart(ws, j)) m = { n: expect, next: j + 1 };
  return m && m.n === expect ? m : null;
}

/** Where the sentence holding word `i` ends (the index after its last word). */
function sentenceEndAfter(ws, i) {
  let j = i;
  while (j < ws.length && !endsSentence(ws[j])) j += 1;
  return Math.min(ws.length, j + 1);
}

/** The announcement around word `at`: "5 home office hacks…", and how many it promises. */
function announcementNear(ws, at) {
  for (let i = Math.max(0, at - 4); i <= Math.min(ws.length - 1, at + 6); i++) {
    const count = countOf(clean(ws[i]));
    if (!count) continue;
    const nounAt = [1, 2, 3].map((d) => i + d).find((j) => j < ws.length && LIST_NOUNS.has(clean(ws[j])));
    if (nounAt != null) return { i, nounAt, count };
  }
  return null;
}
const announceText = (ws, a) => ws.slice(a.i, Math.min(ws.length, a.nounAt + 4)).map((w) => w.word ?? w.text).join(' ');

/**
 * Lists from the ANALYSIS (the import's AI pass marks each list's start and
 * every item — audioTimeline.js keeps them as appState.semanticEvents): the
 * strongest signal there is, whatever the wording.
 */
function listsFromEvents(ws, events) {
  const marks = (Array.isArray(events) ? events : [])
    .filter((e) => (e?.type === 'list_start' || e?.type === 'list_item') && Number.isInteger(e.wordIndex) && ws[e.wordIndex])
    .sort((a, b) => a.wordIndex - b.wordIndex);
  const found = [];
  let current = null;
  marks.forEach((e) => {
    if (e.type === 'list_start' || !current) {
      if (current && current.items.length >= 2) found.push(current);
      const a = announcementNear(ws, e.wordIndex);
      current = { start: ws[e.wordIndex].start, count: a?.count || 0, announce: a ? announceText(ws, a) : ws.slice(e.wordIndex, e.wordIndex + 5).map((w) => w.word ?? w.text).join(' '), items: [] };
      if (e.type === 'list_start') return;
    }
    // The item's word is its marker ("First", "Two") or its name: the title
    // starts after a marker, or at the name itself.
    const token = clean(ws[e.wordIndex]);
    const isMarker = ORDINALS[token] || LOOSE_MARKERS.has(token) || itemNumber(token) != null || token === 'number' || singular(token);
    const from = token === 'number' || (singular(token) && itemNumber(clean(ws[e.wordIndex + 1])) != null) ? e.wordIndex + 2 : isMarker ? e.wordIndex + 1 : e.wordIndex;
    current.items.push({ at: ws[e.wordIndex].start, title: titleAfter(ws, from), wordIndex: e.wordIndex });
  });
  if (current && current.items.length >= 2) found.push(current);
  return found.map((f) => ({ ...f, count: Math.max(f.count, f.items.length), source: 'analysis' }));
}

// ── Reading the stretch after an announcement, sentence by sentence ─────

const LEAD_INS = new Set(['and', 'so', 'now', 'okay', 'ok', 'then', 'well', 'the', 'my', 'our', 'your']);
// Words that start a sentence ABOUT the item just named ("It's a low-profile…").
const ELABORATION_STARTS = new Set(['it', "it's", 'its', 'they', "they're", 'that', "that's", 'which', 'he', 'she', 'you', "you'll", 'plus,']);
// "…is this X", "we have this X", "my favourite is X": a sentence bringing something in.
const INTRO_WORDS = new Set(['favorite', 'favourite', 'pick', 'essential', 'must-have', 'musthave', 'staple', 'gamechanger', 'game-changer']);
const INTRO_PAIRS = ['we have', 'i have', 'i use', 'we use', 'is this', 'are these', "there's", "here's", 'i got', "we've got", "i've got", 'i love', 'is a', 'is an'];
// After the copula the title starts; these end it ("hook THAT mounts…").
const COPULAS = new Set(['is', 'are', 'was', 'have', 'has', "here's", "there's"]);
const TITLE_STOPS = new Set(['that', 'which', 'who', 'to', 'for', 'with', 'so', 'because', 'where', 'when', 'while', 'and', 'but', 'from', 'by', 'in', 'on']);
const NOT_AN_ITEM_AFTER_ORDINAL = new Set(['time', 'times', 'day', 'days', 'week', 'year', 'thing', 'things']);

/** The sentences from word `from` to word `to`: [{ s, e }] (e exclusive). */
function sentencesBetween(ws, from, to) {
  const out = [];
  let s = from;
  while (s < to) {
    const e = Math.min(to, sentenceEndAfter(ws, s));
    out.push({ s, e });
    s = e;
  }
  return out;
}

/** The first few words of a sentence, past "and", "so", "the"…: [index] */
function openingWords(ws, sen, n = 4) {
  const out = [];
  for (let j = sen.s; j < sen.e && out.length < n; j++) {
    if (!out.length && LEAD_INS.has(clean(ws[j]))) continue;
    out.push(j);
  }
  return out;
}

/**
 * The card a sentence names outright, if any: "First, …" → 1, "Fourth is…"
 * → 4, "Number two…", "Hack three…", "One, …" → that number, "Last is…",
 * "Finally…", "And the last one…" → the final card. Returns { slot, after }.
 */
function fixedSlot(ws, sen, count) {
  const open = openingWords(ws, sen);
  for (let k = 0; k < open.length; k++) {
    const j = open[k];
    const token = clean(ws[j]);
    const next = clean(ws[j + 1]);
    if (ORDINALS[token] && !NOT_AN_ITEM_AFTER_ORDINAL.has(next)) return { slot: ORDINALS[token], after: j + 1 };
    if (token === 'number' && itemNumber(next) != null) return { slot: itemNumber(next), after: j + 2 };
    if (singular(token) && itemNumber(next) != null) return { slot: itemNumber(next), after: j + 2 };
    if (singular(token) && next === 'number' && itemNumber(clean(ws[j + 2])) != null) return { slot: itemNumber(clean(ws[j + 2])), after: j + 3 };
    if (k === 0 && itemNumber(token) != null && endsClause(ws[j])) return { slot: itemNumber(token), after: j + 1 };
    if (token === 'lastly' || token === 'finally') return { slot: count, after: j + 1 };
    if ((token === 'last' || token === 'final') && (endsClause(ws[j]) || ['is', 'one', 'but', 'up', 'on', 'pick'].includes(next) || singular(next))) return { slot: count, after: j + 1 };
  }
  return null;
}

/** How strongly a sentence reads as bringing in the next item (no number said). */
function introScore(ws, sen, marked) {
  const open = openingWords(ws, sen, 6);
  const first = clean(ws[open[0]]);
  if (ELABORATION_STARTS.has(first) || ELABORATION_STARTS.has(String(ws[open[0]]?.word ?? '').toLowerCase())) return marked ? 1 : -2;
  let score = marked ? 3 : 0;
  const opening = open.slice(0, 4).map((j) => clean(ws[j]));
  if (opening.some((t) => LOOSE_MARKERS.has(t))) score = Math.max(score, 3);
  else if (first === 'then') score = Math.max(score, 2);
  const text = ` ${open.map((j) => clean(ws[j])).join(' ')} `;
  if (open.some((j) => INTRO_WORDS.has(clean(ws[j]))) || INTRO_PAIRS.some((p) => text.includes(` ${p} `))) score = Math.max(score, 2);
  return score;
}

/** The card title in a sentence: what comes after "is / have" if it is said early, else after the marker. */
function titleIn(ws, sen, from = sen.s) {
  let start = from;
  for (let j = from; j < Math.min(sen.e, from + 7); j++) if (COPULAS.has(clean(ws[j]))) { start = j + 1; break; }
  const picked = [];
  for (let i = start; i < sen.e && picked.length < 3; i++) {
    const token = clean(ws[i]);
    if (picked.length && TITLE_STOPS.has(token)) break;
    if (token && !FILLER.has(token) && !ORDINALS[token] && !LOOSE_MARKERS.has(token) && !['these', 'those', 'our', 'my'].includes(token)) picked.push(String(ws[i].word ?? ws[i].text).replace(/[^\p{L}\p{N}'-]/gu, ''));
    if (picked.length && endsClause(ws[i])) break;
  }
  return picked.join(' ').toUpperCase();
}

/**
 * Chooses `m` of `candidates` (in order) whose scores add up highest —
 * earliest on a tie. Returns the chosen ones.
 */
function bestInOrder(candidates, m) {
  const L = candidates.length;
  if (m <= 0 || !L) return [];
  if (L <= m) return candidates.slice();
  // best[i][k]: the highest total choosing k from candidates[i..].
  const best = Array.from({ length: L + 1 }, () => new Array(m + 1).fill(-Infinity));
  for (let i = 0; i <= L; i++) best[i][0] = 0;
  for (let i = L - 1; i >= 0; i--) {
    for (let k = 1; k <= m; k++) best[i][k] = Math.max(best[i + 1][k], best[i + 1][k - 1] + candidates[i].score);
  }
  const out = [];
  let k = m;
  for (let i = 0; i < L && k > 0; i++) {
    if (best[i + 1][k - 1] + candidates[i].score >= best[i + 1][k]) { out.push(candidates[i]); k -= 1; }
  }
  return out;
}

/**
 * The items of a list announced at words [i, nounAt], read from the
 * sentences up to `to`: cards named outright keep their number ("Fourth"
 * is card 4, "Last" the final card, whatever came before); the cards
 * between them are the sentences in between that best bring something in
 * ("Next…", "Another…", "My favourite is this…", the analysis's marks) —
 * never one that only describes the last item ("It's a low-profile…").
 * Returns `count` slots, each { at, title, wordIndex, guessed? } or null.
 */
function readItems(ws, nounAt, count, to, marks) {
  const sentences = sentencesBetween(ws, sentenceEndAfter(ws, nounAt), to).map((sen) => ({
    ...sen,
    fixed: fixedSlot(ws, sen, count),
    marked: marks.some((w) => w >= sen.s && w < sen.e)
  }));
  sentences.forEach((sen) => { sen.score = introScore(ws, sen, sen.marked); });
  const slots = new Array(count).fill(null);
  const item = (sen, from, guessed = false) => ({ at: ws[sen.s].start, title: titleIn(ws, sen, from), wordIndex: ws[sen.s].wordIndex ?? sen.s, ...(guessed ? { guessed: true } : {}) });

  // Cards named outright, kept in rising order (a stray "first" later on is ignored).
  const anchors = [];
  sentences.forEach((sen, k) => {
    const f = sen.fixed;
    if (!f || f.slot < 1 || f.slot > count) return;
    if (anchors.length && f.slot <= anchors[anchors.length - 1].slot) return;
    anchors.push({ slot: f.slot, k });
    slots[f.slot - 1] = item(sen, f.after);
  });

  // The cards between: before the first named card, between each pair, and after the last.
  const bounds = [{ slot: 0, k: -1 }, ...anchors, { slot: count + 1, k: sentences.length }];
  for (let b = 0; b < bounds.length - 1; b++) {
    const lo = bounds[b];
    const hi = bounds[b + 1];
    const owed = hi.slot - lo.slot - 1;
    if (owed <= 0) continue;
    const between = sentences.slice(lo.k + 1, hi.k).filter((sen) => !sen.fixed && sen.score > -2);
    // Between two named cards the missing ones ARE in there: take the best.
    // Open-ended (after the last named card, or with none named), only
    // sentences that clearly bring something in.
    const closed = b > 0 && hi.slot <= count;
    const chosen = bestInOrder(closed ? between : between.filter((sen) => sen.score >= 2), owed);
    chosen.forEach((sen, n) => { slots[lo.slot + n] = item(sen, sen.s, sen.score < 2); });
  }
  return slots;
}

/**
 * Lists in what was said: an announcement ("3 things", "five tips", "5 home
 * office hacks"), then its items, read sentence by sentence (readItems) —
 * cards named outright ("first", "number two", "hack three", "fourth",
 * "last") keep their number, the ones said without a number ("next", "my
 * favourite is this…", the import analysis's marks) fill the cards between.
 * The announced count is always kept: cards nobody said wait empty (null).
 * With no item found at all, each following sentence is an item (`guessed`).
 * Lists the analysis marks that have no number announced come too.
 * Returns [{ start, count, announce, items: [slot|null], source, guessed? }],
 * in source time.
 */
export function detectLists(words, events = []) {
  const ws = Array.isArray(words) ? words : [];
  const itemMarks = (Array.isArray(events) ? events : []).filter((e) => e?.type === 'list_item' && Number.isInteger(e.wordIndex)).map((e) => e.wordIndex);
  const announcements = [];
  for (let i = 0; i < ws.length; i++) {
    const count = countOf(clean(ws[i]));
    if (!count) continue;
    const nounAt = [1, 2, 3].map((d) => i + d).find((j) => j < ws.length && LIST_NOUNS.has(clean(ws[j])));
    if (nounAt != null) { announcements.push({ i, nounAt, count }); i = nounAt; }
  }
  const found = [];
  announcements.forEach((a, n) => {
    const limit = (ws[a.i].start ?? 0) + 120;
    let to = n + 1 < announcements.length ? announcements[n + 1].i : ws.length;
    while (to > a.nounAt + 1 && (ws[to - 1].start ?? 0) >= limit) to -= 1;
    const to0 = to;
    const marks = itemMarks.filter((w) => w > a.nounAt && w < to0);
    let items = readItems(ws, a.nounAt, a.count, to, marks);
    let guessed = items.some((it) => it?.guessed);
    if (items.filter(Boolean).length < 2) {
      // Nothing marked at all: one item per following sentence.
      const sentences = sentencesBetween(ws, sentenceEndAfter(ws, a.nounAt), to).slice(0, a.count);
      if (sentences.length < 2) return;
      items = Array.from({ length: a.count }, (_, k) => (sentences[k] ? { at: ws[sentences[k].s].start, title: titleIn(ws, sentences[k]), wordIndex: ws[sentences[k].s].wordIndex ?? sentences[k].s } : null));
      guessed = true;
    }
    const usedMarks = marks.length > 0;
    found.push({ start: ws[a.i].start, count: a.count, announce: announceText(ws, a), items, source: usedMarks ? 'analysis' : 'words', ...(guessed ? { guessed: true } : {}) });
  });
  // The analysis's own lists where no number was announced.
  const covered = (t) => found.some((f) => t >= f.start - 0.5 && t <= Math.max(...f.items.filter(Boolean).map((it) => it.at)) + 0.5);
  listsFromEvents(ws, events).forEach((f) => { if (!covered(f.start) && !f.items.some((it) => covered(it.at))) found.push(f); });
  return found.sort((a, b) => a.start - b.start);
}
