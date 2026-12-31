/**
 * CLEAN UP THE TALKING (V2.9.137) — pauses and repeats together, planned as
 * joins: what is cut out, and where each cut may fall. Rules only.
 *
 * findCleanUps lists what could go (a repeat, a long pause); planJoins turns
 * the chosen ones into joins. Neighbours become ONE join (a pause, a repeat
 * and the pause after it are a single cut), and a pause is shortened, not
 * removed: some silence stays, more after a sentence than inside one, so it
 * still sounds like someone talking. Where exactly a join falls, within its
 * room, is chosen by the picture (shared/smoothJoin.js) on the server.
 */
import { findRepeats } from './repeats.js';
import { measureRoom } from './silence.js';

/** The silence that stays: after a sentence, after a comma, inside a run of words. */
export const KEEP = { sentence: 0.42, comma: 0.28, inside: 0.2 };
/** Only a pause this much longer than what stays is worth a cut. */
const WORTH = 0.28;
/** Left before the first word and after the last. */
export const EDGE = { start: 0.15, end: 0.45 };

const ends = (w) => /[.!?…]["')\]]*\s*$/.test(String(w?.word ?? ''));
const comma = (w) => /[,;:-]["')\]]*\s*$/.test(String(w?.word ?? ''));
const wantedAfter = (w) => (ends(w) ? KEEP.sentence : comma(w) ? KEEP.comma : KEEP.inside);
const usable = (words) => (words || []).map((w, index) => ({ ...w, index })).filter((w) => Number.isFinite(w.start) && Number.isFinite(w.end) && w.end > w.start);

/**
 * What could go: [{ id, type: 'pause'|'repeat', kind, start, end, length, text?, words? , again? }]
 * in order; a pause's `length` is what a cut there would save.
 */
export function findCleanUps(words, duration) {
  const list = usable(words);
  if (!list.length) return [];
  const items = findRepeats(list).map((r) => ({
    id: `rep_${Math.round(list[r.from].start * 100)}`, type: 'repeat', kind: r.kind, text: r.text,
    words: list.slice(r.from, r.to + 1).map((w) => w.index),
    again: r.again === null ? null : list.slice(r.again, r.again + 6).map((w) => w.word).join(' '),
    start: list[r.from].start, end: list[r.to].end, length: +(list[r.to].end - list[r.from].start).toFixed(2)
  }));
  const pause = (start, end, keep, where) => {
    if (end - start - keep < WORTH) return;
    items.push({ id: `gap_${Math.round(start * 100)}`, type: 'pause', kind: where, start, end, length: +(end - start - keep).toFixed(2) });
  };
  pause(0, list[0].start, EDGE.start, 'start');
  for (let i = 1; i < list.length; i += 1) pause(list[i - 1].end, list[i].start, wantedAfter(list[i - 1]), 'between');
  if (Number.isFinite(duration)) pause(list.at(-1).end, duration, EDGE.end, 'end');
  return items.sort((a, b) => a.start - b.start || a.end - b.end);
}

/**
 * The joins for the chosen items (ids in a Set): [{ id, kind: 'join'|'start'|'end',
 * items, words, out: [from, to], in: [from, to], endsAt, startsAt, target }].
 * The last picture kept lies in `out`, the first kept after the cut in `in`
 * (source seconds); speech ends at `endsAt` and starts again at `startsAt`.
 * `energy` ({ db, windowSeconds }) corrects word times that clip a sound.
 */
export function planJoins(words, items, chosen, { duration, energy = null } = {}) {
  const list = usable(words);
  const picked = (items || []).filter((it) => chosen.has(it.id));
  if (!list.length || !picked.length) return [];
  const gone = new Set(picked.flatMap((it) => it.words || []));
  const kept = list.filter((w) => !gone.has(w.index));
  if (!kept.length) return [];
  const cutGap = new Set(picked.filter((it) => it.type === 'pause').map((it) => it.start));
  const loud = energy?.db?.length ? { db: energy.db, step: energy.windowSeconds, over: measureRoom(energy.db).threshold } : null;
  const isLoud = (t) => { const v = loud?.db[Math.floor(t / loud.step)]; return Number.isFinite(v) && v >= loud.over; };
  /** Where a word's sound is really over (up to 0.15 s after its time), and really begins. */
  const over = (t, limit) => { if (!loud) return t; let e = t; while (e < limit && e - t < 0.15 && isLoud(e)) e += loud.step; return Math.min(e, limit); };
  const begins = (t, limit) => { if (!loud) return t; let s = t; while (s > limit && t - s < 0.15 && isLoud(s - loud.step)) s -= loud.step; return Math.max(s, limit); };
  const joins = [];
  const add = (join) => { if (join.in[1] - join.out[0] > 0.12) joins.push(join); };

  const first = kept[0];
  if (list[0].index !== first.index || cutGap.has(0)) {
    const prev = list[list.indexOf(first) - 1];
    const to = Math.max(prev ? prev.end : 0, begins(first.start, prev ? prev.end : 0) - EDGE.start);
    if (to > 0.1) joins.push({ id: 'start', kind: 'start', items: picked.filter((it) => it.end <= first.start + 1e-6).map((it) => it.id), words: list.filter((w) => gone.has(w.index) && w.end <= first.start + 1e-6).map((w) => w.index), out: [0, 0], in: [to, to], endsAt: 0, startsAt: first.start, target: EDGE.start });
  }
  for (let i = 1; i < kept.length; i += 1) {
    const a = kept[i - 1]; const b = kept[i];
    const between = list.slice(list.indexOf(a) + 1, list.indexOf(b));
    if (!between.length && !cutGap.has(a.end)) continue;
    const nextSaid = between.length ? between[0].start : b.start; // the first thing after a, kept or not
    const lastSaid = between.length ? between.at(-1).end : a.end;
    const endsAt = over(a.end, nextSaid);
    const startsAt = begins(b.start, lastSaid);
    const target = wantedAfter(a);
    // The cut may use any of the silence on either side, never a word.
    const outTo = Math.max(endsAt, Math.min(nextSaid - 0.03, endsAt + 1.1));
    const inFrom = Math.min(startsAt, Math.max(lastSaid + 0.03, startsAt - 1.1));
    add({ id: `join_${Math.round(a.end * 100)}`, kind: 'join', items: picked.filter((it) => it.start >= a.end - 1e-6 && it.end <= b.start + 1e-6).map((it) => it.id), words: between.map((w) => w.index), out: [endsAt, outTo], in: [inFrom, startsAt], endsAt, startsAt, target });
  }
  const last = kept.at(-1); const lastGap = picked.find((it) => it.kind === 'end');
  if (Number.isFinite(duration) && (lastGap || list.at(-1).index !== last.index)) {
    const next = list[list.indexOf(last) + 1];
    const from = Math.min(over(last.end, next ? next.start : duration) + EDGE.end, next ? next.start : duration);
    if (duration - from > 0.1) joins.push({ id: 'end', kind: 'end', items: picked.filter((it) => it.start >= last.end - 1e-6).map((it) => it.id), words: list.filter((w) => gone.has(w.index) && w.start >= last.end - 1e-6).map((w) => w.index), out: [from, from], in: [duration, duration], endsAt: last.end, startsAt: duration, target: EDGE.end });
  }
  return joins;
}
