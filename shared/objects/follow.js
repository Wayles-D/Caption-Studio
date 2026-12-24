/**
 * WHO TO FOLLOW, AND THROUGH WHICH FOOTAGE — the rules behind "put this behind
 * me" (src/js/components/tamSegmentation.js runs the model; nothing here does).
 *
 * A layer is on screen over TIMELINE time; a person is followed in the
 * ORIGINAL's time, where their masks are kept. On a video with cuts the two
 * differ, and one layer can show several separate stretches of the original:
 * those stretches are its RANGES ({ start, end } in the original's seconds),
 * and only they are followed — never what was cut out between them.
 */
import { sourcePiecesForRange } from '../timelineMap.js';

/** Ranges nearer than this are one: not worth a break in the follow. */
const JOIN_SECONDS = 0.25;
/** A person smaller than this share of the frame is not who the video is about. */
const MIN_SPEAKER_AREA = 0.03;
/** How much more of the frame the speaker takes than anyone else, for there to be no doubt. */
const CLEARLY_LARGER = 2;

const round4 = (t) => +t.toFixed(4);

/** Ranges in order, overlapping and near-touching ones joined. */
export function joinRanges(ranges, within = JOIN_SECONDS) {
  const out = [];
  [...(ranges || [])].filter((r) => r.end > r.start).sort((a, b) => a.start - b.start).forEach((r) => {
    const last = out[out.length - 1];
    if (last && r.start - last.end <= within) last.end = Math.max(last.end, r.end);
    else out.push({ start: r.start, end: r.end });
  });
  return out;
}

/** The stretches of the original shown between timeline times `start` and `end` (`segments`: timelineMap.js's resolveSegments). */
export function footageRanges(segments, start, end) {
  if (!segments?.length) return end > start ? [{ start, end }] : [];
  return joinRanges(sourcePiecesForRange(segments, start, end).filter((p) => !p.blank).map((p) => ({ start: p.sourceIn, end: p.sourceOut })));
}

/** The stretches a track has been followed through: its length, less its gaps. */
export function followedRanges(track) {
  if (!track || !(track.endTime >= track.startTime)) return [];
  const out = [];
  let from = track.startTime;
  [...(track.gaps || [])].sort((a, b) => a.start - b.start).forEach((g) => {
    if (g.start >= from) out.push({ start: from, end: g.start });
    from = Math.max(from, g.end);
  });
  out.push({ start: from, end: track.endTime });
  return out;
}

/** What of `wanted` is not in `have`; slivers up to `slack` seconds do not count. */
export function missingRanges(wanted, have, slack = 0) {
  let left = wanted.map((r) => ({ ...r }));
  have.forEach((h) => {
    left = left.flatMap((r) => (h.end <= r.start || h.start >= r.end ? [r] : [{ start: r.start, end: h.start }, { start: h.end, end: r.end }]));
  });
  return left.filter((r) => r.end - r.start > slack + 1e-9);
}

/**
 * The frames to look at, outward from `at` (where the person's place is
 * known): { forward, backward }, each starting with `at` itself. Every range
 * has a frame at its own first and last moment, so no instant of a layer is
 * left without a mask.
 */
export function followTimes(ranges, at, fps) {
  const forward = [round4(at)];
  const backward = [round4(at)];
  const add = (list, t) => { if (Math.abs(list[list.length - 1] - t) > 1e-3) list.push(round4(t)); };
  ranges.filter((r) => r.end >= at).forEach((r) => {
    const from = Math.max(at, r.start);
    for (let t = from; t <= r.end + 1e-6; t += 1 / fps) add(forward, t);
    add(forward, r.end);
  });
  [...ranges].reverse().filter((r) => r.start <= at).forEach((r) => {
    const from = Math.min(at, r.end);
    for (let t = from; t >= r.start - 1e-6; t -= 1 / fps) add(backward, t);
    add(backward, r.start);
  });
  return { forward, backward };
}

/** `at`, or the nearest moment to it that is inside a range. */
export function nearestIn(ranges, at) {
  let best = null;
  ranges.forEach((r) => {
    const t = Math.max(r.start, Math.min(r.end, at));
    if (best === null || Math.abs(t - at) < Math.abs(best - at)) best = t;
  });
  return best;
}

/** Where followed frames stop and start again: the breaks a track has no claim to. */
export function followGaps(times, fps) {
  const gaps = [];
  for (let i = 1; i < times.length; i++) {
    if (times[i] - times[i - 1] > 1.5 / fps) gaps.push({ start: times[i - 1], end: times[i], reason: 'not followed' });
  }
  return gaps;
}

/**
 * WHO IS TALKING, from one frame's detections: the person who takes up most of
 * it — when there is no doubt. `person` is null when it has to be asked:
 * `reason` 'none' (nobody, or only someone small in the background) or
 * 'several' (someone else is nearly as large).
 */
export function speakerIn(detections) {
  const area = (d) => d.box.width * d.box.height;
  const people = (detections || []).filter((d) => d.class === 'person').sort((a, b) => area(b) - area(a));
  const [first, second] = people;
  if (!first || area(first) < MIN_SPEAKER_AREA) return { person: null, reason: 'none' };
  if (second && area(first) < CLEARLY_LARGER * area(second)) return { person: null, reason: 'several' };
  return { person: first, reason: null };
}
