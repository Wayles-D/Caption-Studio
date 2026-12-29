/**
 * WHAT ONE WORD DOES (V2.9.120): a word stretches out, is sliced, turns into
 * another word… with one tap, where it took code or a keyframe on every letter.
 *
 *   node.wordMoves = [{ words, nth, kind, start, each, said, to, letter, times, color, stay }]
 *     words   the word or phrase that moves; '*' is all of them
 *     nth     which one, when it is there more than once
 *     kind    stretch, slice, turn, wave, float, shake, beat, colours
 *     start   scene seconds it starts; `each` how long it takes
 *     said    it starts when a voice says the word (./voice.js puts that in `start`)
 *     to      turn: the word it becomes. Letters both have slide to their new places
 *     letter  stretch: which letter of the word repeats (from 0); left out: its first vowel
 *     times   stretch: how many more of it
 *     color   slice: the blade; turn: the letters that are new
 *     stay    slice: it stays cut
 *
 * Pure. moveLine() changes a line ./typeset.js has laid out: where letters
 * stand, more or other letters, and `mv` on a letter: { dx, dy, rot, sx, sy,
 * alpha, color } (px, degrees). The line makes room, so words beside it are
 * pushed along and a box that fits the text grows with it.
 */
export const MAX_WORD_MOVES = 40;
export const ALL_WORDS = '*';
/** The colours a word runs through. */
export const MOVE_COLOURS = ['#FF6A1F', '#4A3DFF', '#00A5C8', '#FF3366'];
export const WORD_MOVES = [
  { id: 'stretch', label: 'Stretch', each: 0.8, hint: 'One letter repeats, so the word grows: loooong.' },
  { id: 'slice', label: 'Slice', each: 0.9, hint: 'A blade goes through it, the halves slip apart and close again.' },
  { id: 'turn', label: 'Turn into', each: 0.7, hint: 'It becomes another word. Letters both have slide to their new places.' },
  { id: 'wave', label: 'Wave', each: 0.9, hint: 'Its letters hop one after another.' },
  { id: 'float', label: 'Float', each: 2, hint: 'Its letters drift as if they weigh nothing.' },
  { id: 'shake', label: 'Shake', each: 0.5, hint: 'It shakes, then stops.' },
  { id: 'beat', label: 'Beat', each: 0.45, hint: 'It grows for a moment, like a heartbeat.' },
  { id: 'colours', label: 'Colours', each: 1.2, hint: 'It runs through colours and back to its own.' }
];
const DEFS = new Map(WORD_MOVES.map((m) => [m.id, m]));
export const STRETCH_TIMES = 6;

const HEX6 = /^#[0-9a-f]{6}$/i;
const VOWEL = /[aeiouyáàâäãåéèêëíìîïóòôöõúùûü]/i;
const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const span = (p, a, b) => clamp((p - a) / (b - a), 0, 1);
const out3 = (p) => 1 - (1 - p) ** 3;
const inOut = (p) => (p < 0.5 ? 4 * p ** 3 : 1 - (-2 * p + 2) ** 3 / 2);
const backOut = (p) => 1 + 2.70158 * (p - 1) ** 3 + 1.70158 * (p - 1) ** 2;
const mix = (a, b, p) => `#${[1, 3, 5].map((i) => Math.round(parseInt(a.slice(i, i + 2), 16) + (parseInt(b.slice(i, i + 2), 16) - parseInt(a.slice(i, i + 2), 16)) * p).toString(16).padStart(2, '0')).join('')}`;

/** The moves, cleaned; null when there are none. */
export function normalizeWordMoves(raw) {
  if (!Array.isArray(raw)) return null;
  const out = raw.filter((m) => m && typeof m === 'object' && DEFS.has(m.kind) && typeof m.words === 'string' && m.words.trim()).slice(0, MAX_WORD_MOVES).map((m) => ({
    words: m.words.trim().slice(0, 200),
    ...(isNum(m.nth) && m.nth >= 1 ? { nth: Math.round(m.nth) } : {}),
    kind: m.kind,
    start: isNum(m.start) ? clamp(m.start, 0, 36000) : 0,
    each: isNum(m.each) ? clamp(m.each, 0.05, 30) : DEFS.get(m.kind).each,
    ...(m.said === true ? { said: true } : {}),
    ...(m.kind === 'turn' ? { to: String(m.to ?? '').replace(/\s+/g, ' ').trim().slice(0, 60) } : {}),
    ...(m.kind === 'stretch' ? { times: isNum(m.times) ? clamp(Math.round(m.times), 1, 60) : STRETCH_TIMES, ...(isNum(m.letter) && m.letter >= 0 ? { letter: Math.round(m.letter) } : {}) } : {}),
    ...((m.kind === 'slice' || m.kind === 'turn') && HEX6.test(m.color) ? { color: m.color } : {}),
    ...(m.kind === 'slice' && m.stay === true ? { stay: true } : {})
  }));
  return out.length ? out : null;
}

/** Which letter of a word repeats when none is chosen: its first vowel, else its middle one. */
export function stretchLetter(word) {
  const s = [...String(word)];
  const v = s.findIndex((c) => VOWEL.test(c));
  return v >= 0 ? v : Math.floor(s.length / 2);
}

/** The letters two words share, in order: [[index in a, index in b], …]. */
export function sharedLetters(a, b) {
  const n = a.length; const m = b.length;
  const best = Array.from({ length: n + 1 }, () => new Array(m + 1).fill(0));
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) best[i][j] = a[i] === b[j] ? best[i + 1][j + 1] + 1 : Math.max(best[i + 1][j], best[i][j + 1]);
  const out = [];
  for (let i = 0, j = 0; i < n && j < m;) {
    if (a[i] === b[j] && best[i][j] === best[i + 1][j + 1] + 1) { out.push([i, j]); i += 1; j += 1; } else if (best[i + 1][j] >= best[i][j + 1]) i += 1; else j += 1;
  }
  return out;
}

/** One letter's change added to those it already has (a word can move inside a line that does). */
function add(l, c) {
  const m = l.mv || { dx: 0, dy: 0, rot: 0, sx: 1, sy: 1, alpha: 1 };
  l.mv = { dx: m.dx + (c.dx || 0), dy: m.dy + (c.dy || 0), rot: m.rot + (c.rot || 0), sx: m.sx * (c.sx ?? 1), sy: m.sy * (c.sy ?? 1), alpha: m.alpha * (c.alpha ?? 1), ...(c.color || m.color ? { color: c.color || m.color } : {}) };
}

/**
 * One line's letters, moved: { line, width, cuts }. `hits(move)` gives the
 * [from, to] places of its words in the text; `ctx` is { time, measure, track, width }.
 */
export function moveLine(letters, moves, hits, { time, measure, track, width }) {
  let line = letters; const cuts = [];
  moves.forEach((move) => hits(move).forEach(([from, to]) => {
    const inside = line.filter((l) => l.index >= from && l.index < to && !l.gone);
    if (!inside.length || time < move.start) return;
    const p = clamp((time - move.start) / move.each, 0, 1);
    const size = inside[0].style.size;
    const last = inside[inside.length - 1];
    const after = line.slice(line.indexOf(last) + 1);
    const push = (by) => { after.forEach((l) => { l.x += by; }); width += by; };
    const seen = inside.filter((l) => l.ch.trim());

    if (move.kind === 'stretch') {
      const at = move.letter ?? stretchLetter(seen.map((l) => l.ch).join(''));
      const letter = seen[Math.min(at, seen.length - 1)];
      if (!letter) return;
      const adv = letter.w + track; const grown = move.times * (1 - (1 - p) ** 2);
      const rest = line.slice(line.indexOf(letter) + 1);
      const copies = Array.from({ length: Math.ceil(grown) }, (_, k) => ({ ...letter, copy: k + 1, x: letter.x + adv * (k + 1), mv: undefined }));
      copies.forEach((c, k) => { const q = clamp(grown - k, 0, 1); if (q < 1) add(c, { alpha: Math.min(1, q * 2), sx: Math.max(0.01, q), dx: -adv * (1 - q) * 0.5 }); });
      const by = adv * grown * (letter.share ?? 1);
      rest.forEach((l) => { l.x += by; }); width += by;
      line = [...line.slice(0, line.indexOf(letter) + 1), ...copies, ...rest];
    } else if (move.kind === 'turn') {
      if (!move.to || p <= 0) return;
      const { style } = inside[0]; const want = [...move.to];
      const pairs = sharedLetters(inside.map((l) => l.ch), want);
      const x0 = inside[0].x; const q = inOut(p);
      let before = '';
      const places = want.map((ch, k) => { const w = measure(style.font, ch); const x = x0 + measure(style.font, before + ch) - w + k * track; before += ch; return { ch, w, x }; });
      const end = places[places.length - 1];
      const by = (end.x + end.w - (last.x + last.w)) * q;
      const kept = new Set(pairs.map(([i]) => i)); const known = new Map(pairs.map(([i, j]) => [j, inside[i]]));
      const fresh = places.map((b, j) => {
        const l = known.get(j);
        if (l) { l.x += (b.x - l.x) * q; return l; }
        const n = { ...inside[0], ch: b.ch, w: b.w, x: b.x, style, copy: 1000 + j, mv: undefined };
        const g = span(p, 0.45, 1);
        add(n, { alpha: clamp(g * 3, 0, 1), sx: Math.max(0.001, backOut(g)), sy: Math.max(0.001, backOut(g)), ...(move.color ? { color: move.color } : {}) });
        return n;
      });
      const leaving = p >= 1 ? [] : inside.filter((_, i) => !kept.has(i));
      const g = span(p, 0, 0.45);
      leaving.forEach((l) => { l.gone = true; add(l, { alpha: 1 - g, sx: 1 - g * 0.6, sy: 1 - g * 0.6 }); });
      line = [...line.slice(0, line.indexOf(inside[0])), ...leaving, ...fresh, ...after];
      push(by);
    } else if (move.kind === 'slice') {
      const open = out3(span(p, 0.22, 0.42)) * (move.stay ? 1 : 1 - inOut(span(p, 0.72, 1)));
      const blade = [out3(span(p, 0.1, 0.4)), out3(span(p, 0, 0.3))];
      if (open <= 0 && blade[1] - blade[0] <= 0) return;
      const cut = { letters: inside, open: open * size * 0.17, blade: blade[1] > blade[0] + 0.001 ? blade : null, color: move.color || null, size };
      inside.forEach((l) => { l.cut = cut; });
      cuts.push(cut);
    } else if (p < 1) {
      const n = seen.length;
      if (move.kind === 'wave') seen.forEach((l, i) => add(l, { dy: -Math.sin(Math.PI * clamp((p * (n + 2) - i) / 3, 0, 1)) * size * 0.34 }));
      else if (move.kind === 'float') {
        const on = time - move.start; const ease = Math.min(0.4, move.each / 3);
        const k = inOut(clamp(Math.min(on, move.each - on) / ease, 0, 1));
        seen.forEach((l, i) => add(l, { dy: -(0.08 + Math.sin(on * 4.2 - i * 0.5) * 0.13) * size * k, rot: Math.sin(on * 3 - i * 0.6) * 6 * k }));
      } else if (move.kind === 'shake') {
        const dx = Math.sin(p * Math.PI * Math.max(4, Math.round(move.each * 24))) * size * 0.12 * (1 - p);
        seen.forEach((l) => add(l, { dx }));
      } else if (move.kind === 'beat') {
        const s = 1 + 0.28 * (p < 0.3 ? out3(p / 0.3) : 1 - inOut((p - 0.3) / 0.7));
        const middle = (inside[0].x + last.x + last.w) / 2;
        seen.forEach((l) => add(l, { dx: (l.x + l.w / 2 - middle) * (s - 1), sx: s, sy: s }));
      } else if (move.kind === 'colours') {
        const stops = [null, ...MOVE_COLOURS, null]; const at = p * (stops.length - 1); const i = Math.floor(at); const k = inOut(at - i);
        seen.forEach((l) => { const own = HEX6.test(l.style.color) ? l.style.color : '#FFFFFF'; add(l, { color: mix(stops[i] || own, stops[i + 1] || own, k) }); });
      }
    }
  }));
  return { line, width, cuts };
}

/** The scene-time spans words move in (what the export samples densely). */
export const wordMoveSpans = (moves) => (moves || []).map((m) => ({ start: m.start, end: m.start + m.each + 1 / 60 }));
