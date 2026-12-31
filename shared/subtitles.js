/**
 * THE SUBTITLE FILE (V2.9.139): what is said, as a file YouTube, LinkedIn and
 * other players read (.srt, .vtt), or as plain text. Pure.
 *
 * Not the captions on the picture: those come three words at a time. These are
 * lines to read, at most two of 42 letters, broken where a sentence, a pause or
 * a comma falls, each up long enough to be read, never two at once.
 */
import { sourceSpanToTimeline } from './timelineMap.js';

export const LINE = 42;
const MOST_SECONDS = 6; const LEAST_SECONDS = 1; const PAUSE = 0.7; const GAP = 0.04;

/**
 * The words still heard, at their moments in the finished video. `segments`:
 * the timeline's pieces, laid out (null: uncut). A word is said where its middle is; a
 * piece used twice says its words twice.
 */
export function wordsOnTimeline(words, segments = null) {
  const list = (words || []).map((w) => ({ text: String(w?.word ?? w?.text ?? '').trim(), start: Number(w?.start), end: Number(w?.end) })).filter((w) => w.text && Number.isFinite(w.start) && w.end >= w.start);
  if (!segments) return list.sort((a, b) => a.start - b.start);
  return list.flatMap((w) => {
    const long = Math.max(1e-3, w.end - w.start);
    return segments.flatMap((s) => {
      const middle = w.start + long / 2;
      if (s.blank || middle < s.sourceIn || middle >= s.sourceOut) return [];
      const [p] = sourceSpanToTimeline([s], w.start, w.start + long);
      return p ? [{ ...w, start: p.start, end: p.end }] : [];
    });
  }).sort((a, b) => a.start - b.start);
}

const joined = (ws) => ws.map((w) => w.text).join(' ').replace(/ +([,.!?;:])/g, '$1');
const ends = (w) => /[.!?…。！？؟।]["'”’)]*$/u.test(w.text);

/** One or two lines, as even as the words allow. */
function wrap(text) {
  if (text.length <= LINE) return text;
  const spots = [...text.matchAll(/ /g)].map((m) => m.index).filter((i) => i <= LINE && text.length - i - 1 <= LINE);
  if (!spots.length) return text;
  const at = spots.reduce((a, b) => (Math.abs(b - text.length / 2) < Math.abs(a - text.length / 2) ? b : a));
  return `${text.slice(0, at)}\n${text.slice(at + 1)}`;
}
const fits = (text) => text.length <= LINE || wrap(text).includes('\n');

/** The lines: [{ start, end, text }]. */
export function subtitleCues(words, duration = Infinity) {
  const groups = []; let now = [];
  const close = () => { if (now.length) groups.push(now); now = []; };
  (words || []).forEach((w) => {
    const last = now[now.length - 1];
    if (last && (w.start - last.end > PAUSE || w.end - now[0].start > MOST_SECONDS || !fits(joined([...now, w])))) {
      // Full: broken at the last comma rather than in the middle of a phrase, when there is one late enough.
      const comma = w.start - last.end > PAUSE ? -1 : now.findLastIndex((x) => /[,;:]$/.test(x.text));
      const carry = comma >= Math.floor(now.length / 2) && comma < now.length - 1 ? now.splice(comma + 1) : [];
      close(); now = carry;
    }
    now.push(w);
    if (ends(w)) close();
  });
  close();
  return groups.map((g, i) => {
    const start = Math.max(0, g[0].start); const next = groups[i + 1]?.[0].start ?? duration;
    const end = Math.min(Math.max(g[g.length - 1].end, start + LEAST_SECONDS), Math.max(start + 0.2, next - GAP));
    return { start, end, text: wrap(joined(g)) };
  });
}

function clock(seconds, mark) {
  const ms = Math.max(0, Math.round(seconds * 1000)); const p = (v, n = 2) => String(v).padStart(n, '0');
  return `${p(Math.floor(ms / 3600000))}:${p(Math.floor(ms / 60000) % 60)}:${p(Math.floor(ms / 1000) % 60)}${mark}${p(ms % 1000, 3)}`;
}
export const toSrt = (cues) => cues.map((c, i) => `${i + 1}\r\n${clock(c.start, ',')} --> ${clock(c.end, ',')}\r\n${c.text.replace(/\n/g, '\r\n')}\r\n`).join('\r\n');
export const toVtt = (cues) => `WEBVTT\n\n${cues.map((c) => `${clock(c.start, '.')} --> ${clock(c.end, '.')}\n${c.text.replace(/&/g, '&amp;').replace(/</g, '&lt;')}\n`).join('\n')}`;
/** To read or paste: sentences run on, a long pause starts a new paragraph. */
export function toPlainText(words) {
  const paragraphs = [[]];
  (words || []).forEach((w, i) => { if (i && w.start - words[i - 1].end > 1.5 && ends(words[i - 1])) paragraphs.push([]); paragraphs[paragraphs.length - 1].push(w); });
  return paragraphs.filter((p) => p.length).map(joined).join('\n\n') + '\n';
}
