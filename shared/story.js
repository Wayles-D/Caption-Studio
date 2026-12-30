/**
 * A SCRIPT INTO A STORY (V2.9.91): what is said, cut into scenes, each with a
 * few of its own words on screen and a picture that belongs there. Rules, not
 * AI: it costs nothing, works with no account, and never writes a word the
 * person did not. Every choice can be changed before it is made and after.
 *
 * Pure, no DOM: src/js/components/story.js makes the scenes and the voice.
 */
import { plainWord, cue, heardDuring, numbersIn } from './motionStudio/voice.js';
import { placeAt } from './motionStudio/worldMap.js';
import { ARRIVE } from './motionStudio/collageScenes.js';

export const MAX_SCRIPT = 6000;
/** A story made on an empty canvas is up to this long. */
export const MAX_STORY_SECONDS = 180;

const SMALL = new Set('a an the and or but so to of in on at by for with from as is are was were be been it its this that these those then than into their his her your my our we you they he she i just really very can could should would will do does did what who which when if not there here about like have has had up out over more'.split(' '));
const OPENERS = new Set('and but so then because that while just also like'.split(' '));
const COUNTS = new Set('one two three four five six seven eight nine ten eleven twelve twenty thirty fifty hundred thousand million billion'.split(' '));
const isSmall = (w) => SMALL.has(plainWord(w));
const endsSentence = (w) => /[.?!…]["')\]”’]*$/.test(w);
const endsClause = (w) => endsSentence(w) || /[,;:—–]["')\]”’]*$/.test(w);

/** The script as said: notes to a voice ([whispers]) left out, paragraphs kept apart. [{ word, para }] */
export function scriptWords(script) {
  return String(script || '').slice(0, MAX_SCRIPT).replace(/\[[^\[\]]*\]/g, ' ').split(/\n\s*\n/)
    .map((p) => p.split(/\s+/).filter(Boolean)).filter((p) => p.some((w) => plainWord(w)))
    .flatMap((words, para) => words.reduce((out, word) => {
      // A dash on its own belongs to the word before it.
      if (!plainWord(word)) { if (out.length) out[out.length - 1].word += word; return out; }
      out.push({ word, para }); return out;
    }, []));
}

// --- When each word is said ---------------------------------------------------------------------

const weightOf = (word) => 1.4 + plainWord(word).length + (endsSentence(word) ? 5 : endsClause(word) ? 2.5 : 0);

/** Times by reading speed, for a script nobody has read out yet: [{ t, e }]. */
export function readingTimes(words, letterSeconds = 0.062) {
  let t = 0.3;
  return words.map(({ word }) => { const long = (1.4 + plainWord(word).length) * letterSeconds; const at = { t, e: t + long }; t += weightOf(word) * letterSeconds; return at; });
}

/** Times from a voice's own words ([{ word, start, end }]), matched to the script's; gaps filled. */
export function timesFromVoice(words, voice) {
  const a = words.map((w) => plainWord(w.word)); const b = voice.map((w) => plainWord(w.word)); const n = a.length; const m = b.length;
  // The longest run of the same words in the same order.
  const best = Array.from({ length: n + 1 }, () => new Uint16Array(m + 1));
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) best[i][j] = a[i] && a[i] === b[j] ? best[i + 1][j + 1] + 1 : Math.max(best[i + 1][j], best[i][j + 1]);
  const out = Array(n).fill(null); let i = 0; let j = 0;
  while (i < n && j < m) { if (a[i] && a[i] === b[j]) { out[i] = { t: voice[j].start, e: voice[j].end }; i++; j++; } else if (best[i + 1][j] >= best[i][j + 1]) i++; else j++; }
  if (out.filter(Boolean).length < n * 0.4) return null;
  const end = voice[m - 1]?.end || 0;
  for (let k = 0; k < n; k++) {
    if (out[k]) continue;
    let q = k; while (q < n && !out[q]) q++;
    const from = k ? out[k - 1].e : 0; const to = q < n ? out[q].t : Math.max(end, from + 0.25 * (q - k)); const step = (to - from) / (q - k);
    for (let z = k; z < q; z++) out[z] = { t: from + step * (z - k), e: from + step * (z - k + 1) };
  }
  return out;
}

/** Where someone is speaking in a recording: [{ s, e }], from its loudness every `step` seconds. */
export function speechSpans(levels, step) {
  const sorted = [...levels].sort((x, y) => x - y); const at = (p) => sorted[Math.floor((sorted.length - 1) * p)] || 0;
  const floor = at(0.08); const loud = at(0.9); if (!(loud > 0)) return [];
  const line = floor + (loud - floor) * 0.12; const spans = [];
  levels.forEach((v, i) => { if (v < line) return; const s = i * step; const last = spans[spans.length - 1]; if (last && s - last.e < 0.16) last.e = s + step; else spans.push({ s, e: s + step }); });
  return spans.filter((x) => x.e - x.s > 0.07);
}

/**
 * Times for a script someone read into a recording that comes with no words:
 * its pauses are matched to the script's commas and full stops, and the words
 * between two pauses share the time by their length. Close enough to put a
 * picture on a word; not a transcript.
 */
export function timesFromPauses(words, spans) {
  const n = words.length; const m = spans.length; if (!n || !m) return null;
  const letters = [0]; words.forEach(({ word }) => letters.push(letters[letters.length - 1] + 1.4 + plainWord(word).length));
  const rate = spans.reduce((s, x) => s + x.e - x.s, 0) / letters[n];
  // cost[i][k]: the first i spans hold the first k words.
  let cost = new Float64Array(n + 1).fill(Infinity); cost[0] = 0; const from = [];
  for (let i = 0; i < m; i++) {
    const long = spans[i].e - spans[i].s; const pause = i + 1 < m ? spans[i + 1].s - spans[i].e : 9; const next = new Float64Array(n + 1).fill(Infinity); const back = new Int32Array(n + 1).fill(-1);
    for (let k = 0; k <= n; k++) {
      if (cost[k] === Infinity) continue;
      for (let q = k; q <= n; q++) {
        const want = (letters[q] - letters[k]) * rate; if (want > long * 2.5 + 0.8) break;
        const last = q > k ? words[q - 1].word : null;
        const c = cost[k] + (want - long) ** 2 / Math.max(0.15, long) + (last == null ? 0.25 : endsSentence(last) ? (pause < 0.25 ? 0.1 : 0) : endsClause(last) ? 0.04 : Math.min(0.5, pause) * 0.7);
        if (c < next[q]) { next[q] = c; back[q] = k; }
      }
    }
    cost = next; from.push(back);
  }
  if (cost[n] === Infinity) return null;
  const out = Array(n); let q = n;
  for (let i = m - 1; i >= 0; i--) {
    const k = from[i][q]; const total = letters[q] - letters[k] || 1; const { s, e } = spans[i];
    for (let z = k; z < q; z++) out[z] = { t: s + ((letters[z] - letters[k]) / total) * (e - s), e: s + ((letters[z + 1] - letters[k]) / total) * (e - s) };
    q = k;
  }
  return out;
}

// --- Scenes -------------------------------------------------------------------------------------

const LONGEST = 5.4; const SHORTEST = 1.9;
/** The words in scenes: [{ from, to }] (word numbers, `to` not included), each a sentence or a good part of one. */
export function splitBeats(words, times, { paragraphs = false } = {}) {
  const long = (a, b) => (b < times.length ? times[b].t : times[b - 1].e) - times[a].t; const beats = []; let from = 0;
  for (let i = 0; i < words.length; i++) {
    const last = i === words.length - 1; if (!last && !endsClause(words[i].word)) continue;
    const stop = last || endsSentence(words[i].word) || words[i + 1].para !== words[i].para;
    // Told by the paragraph (V2.9.92): a new one is a new scene, unless it was only a word or so.
    if (paragraphs && (last || words[i + 1].para !== words[i].para) && long(from, i + 1) >= 0.75) { beats.push({ from, to: i + 1 }); from = i + 1; continue; }
    let q = i + 1; while (q < words.length && !(endsClause(words[q].word) || q === words.length - 1)) q++;
    const withNext = last ? Infinity : long(from, Math.min(words.length, q + 1));
    if (last || (stop && long(from, i + 1) >= SHORTEST) || (long(from, i + 1) >= SHORTEST && withNext > LONGEST)) { beats.push({ from, to: i + 1 }); from = i + 1; }
  }
  // A leftover too short to read joins the one before it.
  const end = beats[beats.length - 1];
  if (beats.length > 1 && long(end.from, end.to) < (paragraphs ? 0.7 : SHORTEST * 0.7)) { beats.pop(); beats[beats.length - 1].to = end.to; }
  // One with no comma to breathe at is cut near its middle, before a small word.
  return beats.flatMap((b) => {
    if (long(b.from, b.to) <= LONGEST * 1.35 || b.to - b.from < 10) return [b];
    const mid = (b.from + b.to) / 2; let at = null;
    for (let i = b.from + 4; i < b.to - 3; i++) if ((isSmall(words[i].word) && !isSmall(words[i - 1].word)) && (at == null || Math.abs(i - mid) < Math.abs(at - mid))) at = i;
    return at ? [{ from: b.from, to: at }, { from: at, to: b.to }] : [b];
  });
}

const tidy = (list) => { const s = list.join(' ').replace(/^["'“‘(]+/, '').replace(/[.,;:…—–"'”’)\s]+$/u, ''); return s.charAt(0).toUpperCase() + s.slice(1); };

/** The few words of a scene worth showing: always words that are said, in their own order. */
export function keyWords(list) {
  const clauses = []; let open = [];
  list.forEach((w, i) => { open.push(w); if (endsClause(w) || i === list.length - 1) { clauses.push(open); open = []; } });
  let best = null;
  const consider = (part, whole, c, next) => {
    while (part.length > 2 && OPENERS.has(plainWord(part[0]))) part = part.slice(1);
    const plain = part.map(plainWord); const strong = part.filter((w) => !isSmall(w)); if (!strong.length) return;
    let score = strong.length * 1.1 - part.length * 0.25 + (whole ? 1.6 : 0) - c * 0.05;
    if (isSmall(part[part.length - 1])) score -= 3;
    // "decided to…": stopping there leaves it hanging.
    if (next && /^(to|out|of|up|off|for|with)$/.test(plainWord(next))) score -= 1.5;
    if (!whole && isSmall(part[0]) && !/^(the|a|no|all|one)$/.test(plain[0])) score -= 1.2;
    part.forEach((w, i) => { if (/\d/.test(w) || COUNTS.has(plainWord(w))) score += 1.2; else if (i && /^\p{Lu}/u.test(w)) score += 0.8; if (plainWord(w).length > 7) score += 0.3; });
    if (!best || score > best.score) best = { score, part };
  };
  clauses.forEach((clause, c) => {
    if (clause.length <= 8) { consider(clause, clause.length > 1 || clauses.length === 1, c); return; }
    for (let a = 0; a < clause.length; a++) for (let n = 3; n <= 6 && a + n <= clause.length; n++) consider(clause.slice(a, a + n), false, c - (a === 0 ? 0.5 : 0) - (a + n === clause.length ? 0.8 : 0), clause[a + n]);
  });
  return tidy(best?.part || list.slice(0, 6));
}

/** The one big word: a year or number, else a name, else the longest. */
export function bigWord(list) {
  const clean = list.map((w) => tidy([w])).filter(Boolean);
  return clean.find((w) => /\d/.test(w)) || clean.slice(1).filter((w) => /^\p{Lu}/u.test(w) && !isSmall(w)).pop() || [...clean].sort((a, b) => b.length - a.length)[0] || '';
}

/** What a scene may be, with the name the person sees. `needs`: how many pictures it wants. */
export const STORY_KINDS = [
  { id: 'photoSlide', label: 'Photo slides in', needs: 1 }, { id: 'standOut', label: 'Cut-out and big word', needs: 1 }, { id: 'photoWalk', label: 'Walk past pictures', needs: 2 },
  { id: 'comeAlive', label: 'Pictures start to move', needs: 2 }, { id: 'screenShow', label: 'Your screen in 3D', needs: 1 }, { id: 'pictureWall', label: 'Wall of pictures', needs: 3 }, { id: 'caseFile', label: 'Case file on a table', needs: 1 }, { id: 'wordsStand', label: 'Only words', needs: 0 }
];

/** The other way to tell it (V2.9.92): flat, bold and moving a different way every time. */
export const COLLAGE_KINDS = [
  { id: 'throughWord', label: 'Dive through a word', needs: 1 }, { id: 'turnWords', label: 'Turning words', needs: 0 }, { id: 'stackWords', label: 'Stacking words', needs: 0 }, { id: 'cutPop', label: 'Cut-out and slamming words', needs: 1 }, { id: 'pictureArrives', label: 'Picture makes an entrance', needs: 1 },
  { id: 'pointOut', label: 'Point things out', needs: 1, line: 'What to point at, with commas' }, { id: 'photoToss', label: 'Pictures thrown in', needs: 2, line: 'A word for each picture, with commas' }, { id: 'travelMap', label: 'Travel map', needs: 0, line: 'Places, with commas' }, { id: 'countRoll', label: 'Rolling number', needs: 0 }
];
export const STORY_STYLES = [{ id: 'collage', label: 'Moving collage', kinds: COLLAGE_KINDS }, { id: 'rooms', label: '3D rooms', kinds: STORY_KINDS }];
export const kindsOf = (style) => (STORY_STYLES.find((s) => s.id === style) || STORY_STYLES[1]).kinds;

const nameOf = (p) => String(p.name || '').replace(/\.[^.]+$/, '');
const root = (w) => { const p = plainWord(w); return p.length > 5 ? p.slice(0, 5) : p.replace(/s$/, ''); };
const rootsOf = (list) => new Set(list.filter((w) => plainWord(w).length > 2 && !isSmall(w)).map(root));
const ratioOf = (p) => (p.width > 0 && p.height > 0 ? p.width / p.height : 1);
const byNumber = (a, b) => nameOf(a).localeCompare(nameOf(b), 'en', { numeric: true });

/** Pictures that are one run (run-01, run-02…): four or more, named alike but for a number, one shape. */
function runsOf(pictures) {
  const groups = new Map();
  pictures.forEach((p) => { if (!/\d/.test(nameOf(p))) return; const key = `${nameOf(p).replace(/\d+/g, '#')}|${ratioOf(p).toFixed(1)}`; groups.set(key, [...(groups.get(key) || []), p]); });
  return [...groups.values()].filter((g) => g.length >= 4).map((g) => g.sort(byNumber));
}

/**
 * The plan: [{ from, to, start, end, said, kind, line, pictures }]. `pictures`
 * are Media items, in the order picked; each goes where its file's name is
 * said, else where there is room.
 */
export function planStory({ words, times, pictures = [], style = 'rooms' }) {
  if (!words.length) return [];
  if (style === 'collage') return planCollage({ words, times, pictures });
  const beats = splitBeats(words, times).map((b, i, all) => {
    const said = words.slice(b.from, b.to).map((w) => w.word); const next = all[i + 1];
    return { ...b, start: i ? Math.max(0, times[b.from].t - 0.18) : 0, end: next ? Math.max(0, times[next.from].t - 0.18) : times[b.to - 1].e + 0.6, said: said.join(' '), roots: rootsOf(said), list: said, kind: null, pictures: [] };
  });
  const free = () => beats.filter((b) => !b.kind);
  const give = (b, kind, list) => { if (b) Object.assign(b, { kind, pictures: list }); return !!b; };
  const saying = (b, names) => [...names].filter((n) => b.roots.has(n)).length;
  const bestFor = (names, among = free()) => among.map((b) => [saying(b, names), b]).filter(([n]) => n).sort((x, y) => y[0] - x[0])[0]?.[1] || null;
  const hint = (text) => rootsOf(text.split(' '));
  const runs = runsOf(pictures); const inRun = new Set(runs.flat()); const rest = pictures.filter((p) => !inRun.has(p));
  const isScreen = (p) => /screen|editor|dashboard|website|\bapp\b/i.test(nameOf(p));
  // Pictures whose names are said come first: that is what the person meant.
  const left = [];
  rest.forEach((p) => { const b = bestFor(rootsOf(nameOf(p).split(/[^\p{L}\p{N}]+/u))); if (b && !isScreen(p)) give(b, p.cutFrom ? 'standOut' : 'photoSlide', [p]); else left.push(p); });
  runs.forEach((run) => {
    give(bestFor(hint('camera cameras frames series steps row track sequence')) || free()[Math.floor(free().length / 3)], 'photoWalk', run);
    give(bestFor(hint('moving movement motion move alive film running galloping')) || null, 'comeAlive', run);
  });
  // Many pictures: the last scene steps back to show them all.
  if (pictures.length >= 5 && beats.length > 4 && !beats[beats.length - 1].kind) give(beats[beats.length - 1], 'pictureWall', [...rest.filter((p) => !p.cutFrom && !isScreen(p)), ...runs.flat()].slice(0, 15));
  left.filter(isScreen).forEach((p) => { const open = free(); give(bestFor(hint('editing editor tools creating building video videos app screen click'), open.slice(Math.floor(open.length / 2))) || open[open.length - 1], 'screenShow', [p]); });
  // The others, spread evenly over the scenes still without one.
  const others = left.filter((p) => !isScreen(p)); const open = free();
  others.slice(0, open.length).forEach((p, i) => give(open[Math.floor(((i + 0.5) * open.length) / Math.min(others.length, open.length))], p.cutFrom ? 'standOut' : 'photoSlide', [p]));
  return beats.map(({ roots, list, ...b }) => { const kind = b.kind || 'wordsStand'; return { ...b, kind, line: kind === 'standOut' ? bigWord(list) : keyWords(list) }; });
}

/** Places named in some words, in order: capital letters only, so "nice" is not a city. Two- and three-word names first. */
export function placesSaid(list) {
  const out = [];
  for (let i = 0; i < list.length; i++) {
    for (let n = Math.min(3, list.length - i); n > 0; n--) {
      const part = list.slice(i, i + n); if (!/^["'“‘(]*\p{Lu}/u.test(part[0]) || !/^["'“‘(]*\p{Lu}/u.test(part[n - 1]) || part.slice(0, -1).some((w) => endsClause(w)) || (n === 1 && isSmall(part[0]))) continue;
      const name = tidy(part); if (!placeAt(name)) continue;
      out.push(name); i += n - 1; break;
    }
  }
  return out;
}
/** What is shown of a scene of words: all of a short sentence, the heart of a long one. */
const sentence = (list, most = 9) => (list.length <= most ? tidy(list) : keyWords(list));
/** The clauses of a list, when that is what it is: "one coat, one dress, one small bag". */
const listed = (list) => { const parts = list.join(' ').split(/[,;:.!?…—–]+/).map((x) => x.trim().replace(/^and /i, '')).filter(Boolean); const firsts = new Set(parts.map((p) => plainWord(p.split(' ')[0])));
  // Things side by side start alike ("one coat, one dress") or are three or more short names; "very well, she said" is neither.
  return parts.length >= 2 && parts.length <= 5 && parts.every((p) => p.split(' ').length <= 4) && (firsts.size === 1 || (parts.length > 2 && parts.every((p) => p.split(' ').length <= 2))) ? parts.map((p) => tidy([p])) : null; };

const TURN = { colours: ['yellow', 'blue', 'black', 'white'], arrivals: ['tear', 'up', 'swing', 'left', 'circle', 'down', 'right'] };
function planCollage({ words, times, pictures }) {
  // A row of places is one journey, however long it takes to say.
  const cut = splitBeats(words, times, { paragraphs: true }).map((b) => ({ ...b, places: placesSaid(words.slice(b.from, b.to).map((w) => w.word)) })); const joined = [];
  const mostly = (b, some = 2) => b.places.length >= some && b.places.join(' ').split(' ').length >= (b.to - b.from) * 0.6;
  cut.forEach((b) => { const last = joined[joined.length - 1]; if (last && mostly(last) && mostly(b, 1)) { last.to = b.to; last.places.push(...b.places); } else joined.push(b); });
  const beats = joined.map((b, i, all) => {
    const list = words.slice(b.from, b.to).map((w) => w.word); const next = all[i + 1];
    return { ...b, list, start: i ? Math.max(0, times[b.from].t - 0.18) : 0, end: next ? Math.max(0, times[next.from].t - 0.18) : times[b.to - 1].e + 0.6, said: list.join(' '), roots: rootsOf(list), kind: null, pictures: [], line: '' };
  });
  const free = () => beats.filter((b) => !b.kind); const give = (b, kind, list, line, more = {}) => { if (b) Object.assign(b, { kind, pictures: list, line }, more); };
  beats.forEach((b) => { if (new Set(b.places).size >= 3 || mostly(b)) give(b, 'travelMap', [], b.places.join(', ')); });
  // Pictures go where their names are said; the first scene opens through its own name.
  const left = []; let entrances = 0;
  const show = (b, p) => {
    const items = listed(b.list);
    if (b === beats[0] && !p.cutFrom) { const names = rootsOf(nameOf(p).split(/[^\p{L}\p{N}]+/u)); const own = b.list.find((w) => !isSmall(w) && names.has(root(w))); give(b, 'throughWord', [p], own ? tidy([own]).replace(/[’']s$/, '') : bigWord(b.list)); }
    else if (items && items.length >= 2) give(b, 'pointOut', [p], items.join(', '));
    else if (p.cutFrom) give(b, 'cutPop', [p], sentence(b.list)); else give(b, 'pictureArrives', [p], keyWords(b.list), { how: entrances++ % 2 ? 'spin' : 'strips' });
  };
  // A list of things with a picture of each ("by ship, by train"): one picture a word.
  const namesOf = (p) => rootsOf(nameOf(p).split(/[^\p{L}\p{N}]+/u)); const used = new Set();
  free().forEach((b) => { const items = listed(b.list); if (!items) return; const row = items.map((it) => { const roots = rootsOf(it.split(' ')); return pictures.find((p) => !used.has(p) && !p.cutFrom && [...namesOf(p)].some((n) => roots.has(n))); }); if (row.length > 1 && row.every(Boolean) && new Set(row).size === row.length) { row.forEach((p) => used.add(p)); give(b, 'photoToss', row, items.join(', ')); } });
  pictures.filter((p) => !used.has(p)).forEach((p) => { const names = namesOf(p); const b = free().map((x) => [[...names].filter((n) => x.roots.has(n)).length, x]).filter(([n]) => n).sort((x, y) => y[0] - x[0])[0]?.[1]; if (b) show(b, p); else left.push(p); });
  // A short number worth stopping for: not a year said in passing, not "one".
  free().forEach((b) => { const n = numbersIn(b.list).filter((x) => x.value >= 10 && !(x.value > 1000 && x.value < 2100)).pop(); if (n) { const rest = b.list.slice(n.to, n.to + 3); while (rest.length && isSmall(rest[rest.length - 1])) rest.pop(); give(b, 'countRoll', [], rest.length ? rest.join(' ').replace(/[.,;:!?…]+$/, '') : '', { number: n.value }); } });
  // Several left for one list of words: thrown in together. The rest are spread out.
  const row = free().find((b) => { const items = listed(b.list); return items && left.length >= items.length && items.length >= 2; });
  if (row) { const items = listed(row.list); give(row, 'photoToss', left.splice(0, items.length), items.join(', ')); }
  if (left.length && beats[0] && !beats[0].kind) show(beats[0], left.shift());
  const open = free(); const some = Math.min(left.length, Math.ceil(open.length * 0.7)); left.slice(0, some).forEach((p, i) => show(open[Math.floor(((i + 0.5) * open.length) / some)], p));
  let turn = 0; free().forEach((b) => give(b, turn++ % 2 ? 'stackWords' : 'turnWords', [], sentence(b.list, 12), { strong: tidy([bigWord(b.list)]) }));
  // Never the same colour, nor the same way in, twice in a row.
  return beats.map(({ roots, list, places, ...b }, i) => ({ ...b, look: TURN.colours[i % 4], arrive: i ? TURN.arrivals[(i - 1) % 7] : 'cut' }));
}

/** Collage scenes as motion layers' settings: each starts a moment early and covers the one before, which waits under it. */
function collageScenes(plan, { ending, logo, source }) {
  const ratios = (p) => Math.round(ratioOf(p) * 1000) / 1000; const ends = ending.trim() || logo; let side = 0; const last = plan.length - 1;
  const at = plan.map((b, i) => (i ? Math.max(plan[i - 1].start + 0.3, b.start - (b.arrive === 'cut' ? 0 : 0.2)) : b.start));
  const over = (arrive) => (arrive === 'cut' ? 0 : ARRIVE);
  const out = plan.map((b, i) => {
    const [p] = b.pictures; const one = p ? { picture: source(p), pictureRatio: ratios(p) } : {};
    const params = {
      throughWord: () => ({ word: b.line, line: '', focus: p && ratioOf(p) < 0.9 ? 'upper' : 'middle', ...one }), turnWords: () => ({ line: b.line, strong: b.strong || '' }), stackWords: () => ({ line: b.line, strong: b.strong || '' }),
      cutPop: () => ({ line: b.line, side: side++ % 2 ? 'left' : 'right', ...(p ? { front: source(p), frontRatio: ratios(p) } : {}) }), pictureArrives: () => ({ line: b.line, how: b.how || 'strips', focus: p && ratioOf(p) < 0.9 ? 'upper' : 'middle', ...one }),
      pointOut: () => ({ line: b.line, ...one }), photoToss: () => ({ line: b.line, ...(p ? { pictures: b.pictures.map(source), picturesRatio: ratios(p) } : {}) }),
      travelMap: () => ({ places: b.line, line: '' }), countRoll: () => ({ from: '0', to: String(b.number ?? numbersIn(b.said.split(' '))[0]?.value ?? 100), line: b.line })
    }[b.kind]();
    const next = plan[i + 1]; return { recipe: b.kind, params: { ...params, look: b.look, arrive: b.arrive }, start: at[i], end: next ? at[i + 1] + over(next.arrive) : b.end + (ends ? ARRIVE : 0) };
  });
  if (ends) { const start = plan[last].end; const look = plan[last].look === 'black' ? 'blue' : 'black'; out.push({ recipe: 'fullStop', params: { line: ending.trim() || ' ', look, arrive: 'circle', ...(logo ? { picture: source(logo), pictureRatio: ratios(logo) } : { picture: '' }) }, start, end: start + 3.4 }); }
  return out;
}

/** A story's scenes as motion layers' settings: [{ recipe, params, start, end }]. `heard`: [{ w, t, e }], the voice's words, if there is one. `sources(item)` names a picture for a scene. */
export function storyScenes(plan, { look = 'gallery', ending = '', logo = null, source, heard = [], style = 'rooms' }) {
  if (style === 'collage') return plan.length ? collageScenes(plan, { ending, logo, source }) : [];
  // A scene of only words has nothing to show until they are said, so the picture before it stays till then.
  const starts = plan.map((b, i) => {
    if (!i || b.kind !== 'wordsStand') return b.start;
    const first = cue(b.line, heardDuring(heard, b.start, b.end), 0);
    return first > 0.7 ? Math.min(b.start + first - 0.45, b.end - 1.2) : b.start;
  }).map((t, i) => Math.max(t, plan[i].start));
  let side = 0; const last = plan.length - 1; const ends = ending.trim() || logo;
  const ratios = (p) => Math.round(ratioOf(p) * 1000) / 1000;
  const out = plan.map((b, i) => {
    const flow = i === 0 ? (last || ends ? 'out' : 'none') : i === last && !ends ? 'in' : 'both'; const room = b.look || look; const [p] = b.pictures; const many = b.pictures.length ? { pictures: b.pictures.map(source), picturesRatio: ratios(p) } : {};
    const one = p ? { picture: source(p), pictureRatio: ratios(p) } : {};
    const params = {
      photoSlide: () => ({ line: b.line, under: '', ...one, side: side++ % 2 ? 'left' : 'right' }),
      standOut: () => ({ word: b.line, line: '', ...(p ? { front: source(p), frontRatio: ratios(p) } : {}) }),
      photoWalk: () => ({ line: b.line, under: '', ...many }), comeAlive: () => ({ line: b.line, under: '', ...many }), pictureWall: () => ({ line: b.line, ...many }), caseFile: () => ({ line: b.line, under: '', tag: '', ...many }),
      screenShow: () => ({ line: b.line, shows: 'picture', ...one }), wordsStand: () => ({ line: b.line, under: '', lie: 'stand' })
    }[b.kind]();
    return { recipe: b.kind, params: { ...params, look: room, flow }, start: starts[i], end: i < last ? starts[i + 1] : b.end };
  });
  if (ends && out.length) { const at = out[out.length - 1].end; out.push({ recipe: 'quietEnd', params: { line: ending.trim() || ' ', look: plan[last].look || look, ...(logo ? { picture: source(logo), pictureRatio: ratios(logo) } : { picture: '' }) }, start: at, end: at + 3.2 }); }
  return out;
}
