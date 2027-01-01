/**
 * NON-DESTRUCTIVE EDITING (V2.5.0) — the video's EDIT LIST and the one
 * mapping between SOURCE time (a moment in the original file) and TIMELINE
 * time (a moment in the edited video). Pure: no DOM, no FFmpeg — the editor,
 * the preview, the exporter and the background renderer all map through this
 * module, so they cannot disagree about which frame belongs where.
 *
 * The original upload is never changed. The video on the timeline is an
 * ordered list of SEGMENTS, each a piece of the original:
 *
 *   { id, sourceIn, sourceOut, speed, keepPitch, blank }
 *
 * played end to end with no gaps (a magnetic main track): segment k starts on
 * the timeline where segment k-1 ends. Splitting, trimming, deleting,
 * restoring, reordering and speed only ever change this list. A segment at
 * `speed` 2 plays its footage in half the time; `keepPitch: false` (stored
 * only then, and only off 1×) lets the voice rise and fall with it — by
 * default it keeps its natural pitch.
 *
 * A BLANK segment is a piece that was DELETED without closing the gap: it
 * keeps its place and its length, and shows black and silence (the player
 * runs on through it, hidden and muted, so the clock never stops). Restoring
 * it is clearing the flag. A ripple delete removes the segment instead.
 *
 * NO EDITS is `null` (or absent): one segment covering the whole source, so
 * timeline time IS source time — every project made before V2.5.0, and every
 * project nobody has cut, behaves exactly as it always did.
 *
 * Which things live in which time (see private-notes/non-destructive-editing.md):
 *  - SOURCE time: transcript words, caption events and their keyframes,
 *    object tracks/masks, the video's own audio — they belong to the speech
 *    and the picture, so they follow every cut automatically through this map;
 *  - TIMELINE time: text, images, shapes, interludes, sound effects, imported
 *    audio, object effects, occlusion spans, the video's own keyframes —
 *    placed by the user, moved explicitly when a cut ripples.
 */

/** Shortest segment kept: below this a piece is not worth a clip (and can't be grabbed). */
export const MIN_SEGMENT_SECONDS = 0.05;
/** The id of the one segment an uncut video is. */
const UNCUT_ID = 'seg_source';
/** The speeds a segment can play at. */
export const SPEED_RANGE = [0.25, 4];

const finite = (v, fallback) => (Number.isFinite(Number(v)) ? Number(v) : fallback);

let idCounter = 0;
export function createSegmentId() {
  idCounter += 1;
  return `seg_${Date.now().toString(36)}${idCounter.toString(36)}`;
}

/**
 * WHICH VIDEO a piece came from, in a project made of several (V2.9.142): the
 * stretch of the file that video takes, { clipIn, clipOut }. Trimming a piece
 * outward and a transition out of it both stop there, so neither shows a moment
 * of the next video. Left out for a video on its own.
 */
const clipOf = (s) => (Number.isFinite(s?.clipIn) && Number.isFinite(s?.clipOut) && s.clipOut - s.clipIn >= MIN_SEGMENT_SECONDS
  ? { clipIn: Math.max(0, s.clipIn), clipOut: s.clipOut } : {});

/**
 * A safe edit list, or null for "no edits". `sourceDuration` (seconds, when
 * known) clamps every segment to the file; unknown, segments are kept as given.
 */
export function normalizeVideoEdits(raw, sourceDuration = null) {
  if (!raw || typeof raw !== 'object' || !Array.isArray(raw.segments)) return null;
  const limit = Number.isFinite(sourceDuration) && sourceDuration > 0 ? sourceDuration : Infinity;
  const segments = raw.segments
    .map((s) => {
      if (!s || typeof s !== 'object') return null;
      const sourceIn = Math.max(0, finite(s.sourceIn, NaN));
      const sourceOut = Math.min(limit, finite(s.sourceOut, NaN));
      if (!Number.isFinite(sourceIn) || !Number.isFinite(sourceOut) || sourceOut - sourceIn < MIN_SEGMENT_SECONDS) return null;
      const speed = finite(s.speed, 1) > 0 ? Math.min(SPEED_RANGE[1], Math.max(SPEED_RANGE[0], finite(s.speed, 1))) : 1;
      return {
        id: typeof s.id === 'string' && s.id ? s.id : createSegmentId(), sourceIn, sourceOut, speed,
        ...(s.keepPitch === false && speed !== 1 ? { keepPitch: false } : {}),
        ...(s.blank ? { blank: true } : {}),
        ...clipOf(s)
      };
    })
    .filter(Boolean);
  if (!segments.length) return null;
  return { segments };
}

/** The edit list as a timeline: every segment with its timeline [start, end). */
export function resolveSegments(edits, sourceDuration) {
  const list = edits?.segments?.length
    ? edits.segments
    : [{ id: UNCUT_ID, sourceIn: 0, sourceOut: Math.max(0, finite(sourceDuration, 0)), speed: 1 }];
  let at = 0;
  return list.map((s) => {
    const speed = s.speed > 0 ? s.speed : 1;
    const length = (s.sourceOut - s.sourceIn) / speed;
    const seg = { id: s.id, sourceIn: s.sourceIn, sourceOut: s.sourceOut, speed, keepPitch: s.keepPitch !== false, blank: !!s.blank, ...clipOf(s), timelineStart: at, timelineEnd: at + length };
    at += length;
    return seg;
  });
}

/** Whether the list leaves the video exactly as it is: no edits at all. */
export function isIdentityEdits(edits, sourceDuration) {
  if (!edits?.segments?.length) return true;
  if (edits.segments.length !== 1) return false;
  const [s] = edits.segments;
  return !s.blank && (s.speed ?? 1) === 1 && Math.abs(s.sourceIn) < 1e-6 && Math.abs(s.sourceOut - sourceDuration) < 1e-3;
}

/** The edited video's length on the timeline. */
export function timelineDuration(edits, sourceDuration) {
  if (!edits?.segments?.length) return Math.max(0, finite(sourceDuration, 0));
  const segs = resolveSegments(edits, sourceDuration);
  return segs.length ? segs[segs.length - 1].timelineEnd : 0;
}

/**
 * TIMELINE → SOURCE: the segment playing at timeline time `t` and the source
 * moment it shows. Clamped to the timeline; at a cut, the LATER segment owns
 * its first instant (a segment is [start, end)), except at the very end.
 * @returns {{ index:number, segment:object, source:number }}
 */
export function timelineToSource(segments, t) {
  const segs = segments;
  if (!segs.length) return { index: -1, segment: null, source: Math.max(0, t) };
  const end = segs[segs.length - 1].timelineEnd;
  const time = Math.max(0, Math.min(end, t));
  let index = segs.findIndex((s) => time >= s.timelineStart && time < s.timelineEnd);
  if (index === -1) index = segs.length - 1;
  const s = segs[index];
  return { index, segment: s, source: s.sourceIn + (time - s.timelineStart) * s.speed };
}

/**
 * SOURCE → TIMELINE: where source moment `s` appears on the timeline, or null
 * when it has been cut away (or blanked). When several segments show the same
 * source (a duplicated piece), `preferIndex` picks one; otherwise the first.
 */
export function sourceToTimeline(segments, s, preferIndex = -1) {
  const hit = (seg) => !seg.blank && s >= seg.sourceIn - 1e-9 && s < seg.sourceOut + 1e-9;
  const preferred = segments[preferIndex];
  const seg = preferred && hit(preferred) ? preferred : segments.find(hit);
  if (!seg) return null;
  return seg.timelineStart + (Math.min(s, seg.sourceOut) - seg.sourceIn) / seg.speed;
}

/**
 * A SOURCE span [start, end) as the timeline pieces it shows up in — none if
 * it was cut away entirely, several if a cut runs through it. What a caption
 * or a word that crosses an edit is drawn from.
 */
export function sourceSpanToTimeline(segments, start, end) {
  const out = [];
  segments.forEach((seg) => {
    if (seg.blank) return;
    const a = Math.max(start, seg.sourceIn);
    const b = Math.min(end, seg.sourceOut);
    if (b - a <= 1e-9) return;
    out.push({
      start: seg.timelineStart + (a - seg.sourceIn) / seg.speed,
      end: seg.timelineStart + (b - seg.sourceIn) / seg.speed,
      segmentId: seg.id
    });
  });
  return out;
}

/** Timeline instants where one segment hands over to the next — the cuts. */
export function cutTimes(segments) {
  return segments.slice(1).map((s) => s.timelineStart);
}

// --- The export ------------------------------------------------------------------

/**
 * The edit list with every cut on the video's frame grid — what the export
 * renders, so a piece is a whole number of the file's own frames and the
 * edited video stays on the grid end to end. Pieces that snap to nothing are
 * dropped; null when nothing is left (or there were no edits).
 */
export function snapEditsToFrames(edits, fps, sourceDuration = null) {
  if (!edits?.segments?.length || !(fps > 0)) return edits || null;
  const snap = (t) => Math.round(t * fps) / fps;
  const segments = edits.segments
    .map((s) => ({ ...s, sourceIn: snap(s.sourceIn), sourceOut: Number.isFinite(sourceDuration) && Math.abs(s.sourceOut - sourceDuration) < 0.5 / fps ? sourceDuration : snap(s.sourceOut) }))
    .filter((s) => s.sourceOut - s.sourceIn > 0.5 / fps);
  return segments.length ? { segments } : null;
}

/**
 * The pieces of the original that timeline stretch [from, to) is made of, in
 * timeline order: `{ sourceIn, sourceOut, timelineStart }`. Pieces that carry
 * straight on in the file (a split nobody moved) are joined into one — there
 * is no cut between them to render.
 */
export function sourcePiecesForRange(segments, from, to) {
  const pieces = [];
  segments.forEach((seg) => {
    const a = Math.max(from, seg.timelineStart);
    const b = Math.min(to, seg.timelineEnd);
    if (b - a <= 1e-9) return;
    const piece = {
      sourceIn: seg.sourceIn + (a - seg.timelineStart) * seg.speed,
      sourceOut: seg.sourceIn + (b - seg.timelineStart) * seg.speed,
      timelineStart: a,
      speed: seg.speed,
      keepPitch: seg.keepPitch !== false,
      blank: !!seg.blank
    };
    const last = pieces[pieces.length - 1];
    if (last && last.speed === piece.speed && last.keepPitch === piece.keepPitch && last.blank === piece.blank && Math.abs(last.sourceOut - piece.sourceIn) < 1e-6) last.sourceOut = piece.sourceOut;
    else pieces.push(piece);
  });
  return pieces;
}

/**
 * A track drawn in SOURCE time (the transcript's captions: a list of
 * `{ start, end, file }` slices tiling the original) laid onto the TIMELINE:
 * each piece of the edit shows the slices of its stretch of the original,
 * shifted to where that piece plays. Exact — the drawn frames are untouched,
 * only their times move — and it keeps every caption keyframe (which lives
 * in source time) on the moment of speech it was set on.
 */
export function remapSourceTrack(track, segments, blankFile = null) {
  const out = [];
  segments.forEach((seg) => {
    // A blank piece shows no captions: its speech was deleted.
    if (seg.blank) {
      if (blankFile) out.push({ start: seg.timelineStart, end: seg.timelineEnd, file: blankFile });
      return;
    }
    track.forEach((slice) => {
      const a = Math.max(slice.start, seg.sourceIn);
      const b = Math.min(slice.end, seg.sourceOut);
      if (b - a <= 1e-9) return;
      out.push({
        ...slice,
        start: seg.timelineStart + (a - seg.sourceIn) / seg.speed,
        end: seg.timelineStart + (b - seg.sourceIn) / seg.speed
      });
    });
  });
  return out;
}

// --- Editing (V2.5.0 stage 4) ---------------------------------------------------
//
// Every operation is pure: it takes the stored edit list (null = uncut) and the
// file's length, and returns the next list, or null when nothing changes. The
// editor applies it, and moves whatever lives in timeline time by the
// returned \`ripple\` (see rippleTime / rippleSpan below).

/** The list as explicit segments (an uncut video is one segment over the whole file). */
export function explicitEdits(edits, sourceDuration) {
  const normalized = normalizeVideoEdits(edits, sourceDuration);
  if (normalized) return normalized;
  // The same id resolveSegments gives the untouched video, so the piece the
  // timeline shows (and the editor selects) is the one the edit finds.
  return { segments: [{ id: UNCUT_ID, sourceIn: 0, sourceOut: sourceDuration, speed: 1 }] };
}

/** null again once the list is back to the untouched video (nothing to store, nothing to map). */
export function simplifyEdits(edits, sourceDuration) {
  return !edits || isIdentityEdits(edits, sourceDuration) ? null : edits;
}

const stored = (seg) => ({
  id: seg.id, sourceIn: seg.sourceIn, sourceOut: seg.sourceOut, speed: seg.speed,
  ...(seg.keepPitch === false && seg.speed !== 1 ? { keepPitch: false } : {}),
  ...(seg.blank ? { blank: true } : {}),
  ...clipOf(seg)
});

/**
 * SPLIT at timeline time \`t\`: the segment there becomes two. The left keeps
 * its id, the right is new. Nothing moves. null if \`t\` is too near an edge.
 * @returns {{ edits, leftId, rightId } | null}
 */
export function splitEditsAt(edits, sourceDuration, t) {
  const list = resolveSegments(explicitEdits(edits, sourceDuration), sourceDuration);
  const index = list.findIndex((seg) => t > seg.timelineStart && t < seg.timelineEnd);
  if (index === -1) return null;
  const seg = list[index];
  const cut = seg.sourceIn + (t - seg.timelineStart) * seg.speed;
  if (cut - seg.sourceIn < MIN_SEGMENT_SECONDS || seg.sourceOut - cut < MIN_SEGMENT_SECONDS) return null;
  const right = { ...stored(seg), id: createSegmentId(), sourceIn: cut };
  const segments = list.map(stored);
  segments.splice(index, 1, { ...stored(seg), sourceOut: cut }, right);
  return { edits: { segments }, leftId: seg.id, rightId: right.id };
}

/**
 * TRIM one edge of segment \`id\` to source moment \`sourceTime\`. Inward hides
 * footage; outward brings hidden footage back (up to the file's own ends).
 * The main track is magnetic, so the timeline shortens or lengthens there:
 * \`ripple\` says where and by how much ({ at, delta }, delta < 0 = removed).
 * @returns {{ edits, ripple } | null}
 */
export function trimSegmentEdge(edits, sourceDuration, id, edge, sourceTime) {
  const list = resolveSegments(explicitEdits(edits, sourceDuration), sourceDuration);
  const index = list.findIndex((seg) => seg.id === id);
  if (index === -1 || !Number.isFinite(sourceTime)) return null;
  const seg = list[index];
  const segments = list.map(stored);
  if (edge === 'in') {
    const next = Math.max(seg.clipIn ?? 0, Math.min(seg.sourceOut - MIN_SEGMENT_SECONDS, sourceTime));
    if (Math.abs(next - seg.sourceIn) < 1e-6) return null;
    segments[index] = { ...segments[index], sourceIn: next };
    const delta = (seg.sourceIn - next) / seg.speed; // > 0: footage brought back
    // Removed or inserted at the segment's start.
    return { edits: { segments }, ripple: { at: seg.timelineStart, delta } };
  }
  const next = Math.min(sourceDuration, seg.clipOut ?? Infinity, Math.max(seg.sourceIn + MIN_SEGMENT_SECONDS, sourceTime));
  if (Math.abs(next - seg.sourceOut) < 1e-6) return null;
  segments[index] = { ...segments[index], sourceOut: next };
  const delta = (next - seg.sourceOut) / seg.speed;
  // At the segment's end: where it now ends, when shortened; where it ended, when lengthened.
  return { edits: { segments }, ripple: { at: delta < 0 ? seg.timelineEnd + delta : seg.timelineEnd, delta } };
}

/** DELETE segment \`id\`, leaving its gap: it turns blank (or back: \`blank\` false = restore). Nothing moves. */
export function setSegmentBlank(edits, sourceDuration, id, blank = true) {
  const list = explicitEdits(edits, sourceDuration).segments;
  const index = list.findIndex((seg) => seg.id === id);
  if (index === -1 || !!list[index].blank === !!blank) return null;
  const segments = list.map((seg, i) => (i === index ? stored({ ...seg, blank: !!blank }) : stored(seg)));
  return { edits: { segments } };
}

/**
 * RIPPLE DELETE segment \`id\`: it goes, and everything after closes the gap.
 * The last remaining segment cannot be removed. \`ripple\` is the timeline
 * stretch that disappeared.
 * @returns {{ edits, ripple } | null}
 */
export function rippleDeleteSegment(edits, sourceDuration, id) {
  const list = resolveSegments(explicitEdits(edits, sourceDuration), sourceDuration);
  const index = list.findIndex((seg) => seg.id === id);
  if (index === -1 || list.length < 2) return null;
  const seg = list[index];
  const segments = list.filter((_, i) => i !== index).map(stored);
  return { edits: { segments }, ripple: { at: seg.timelineStart, delta: -(seg.timelineEnd - seg.timelineStart) } };
}

/**
 * SPEED of segment `id` (clamped to SPEED_RANGE), and whether its voice keeps
 * its natural pitch. Its footage stays the same; its length on the timeline
 * changes, and the magnetic track closes up (or opens) at its end: `ripple`,
 * as a trim of that end would give — plus a STRETCH (`from`, `to`, `scale`):
 * what lies inside the piece is re-timed with its footage instead of squashed
 * at the edit point, so 1× → 2× → 1× puts everything back where it was.
 * @returns {{ edits, ripple } | null}
 */
export function setSegmentSpeed(edits, sourceDuration, id, speed, keepPitch = true) {
  const list = resolveSegments(explicitEdits(edits, sourceDuration), sourceDuration);
  const index = list.findIndex((seg) => seg.id === id);
  if (index === -1 || !Number.isFinite(speed) || speed <= 0) return null;
  const seg = list[index];
  const next = Math.min(SPEED_RANGE[1], Math.max(SPEED_RANGE[0], speed));
  const pitch = next === 1 || keepPitch !== false;
  if (Math.abs(next - seg.speed) < 1e-9 && pitch === (seg.keepPitch !== false)) return null;
  const segments = list.map(stored);
  segments[index] = stored({ ...seg, speed: next, keepPitch: pitch });
  const span = seg.sourceOut - seg.sourceIn;
  const delta = span / next - span / seg.speed;
  return { edits: { segments }, ripple: { at: delta < 0 ? seg.timelineEnd + delta : seg.timelineEnd, delta, from: seg.timelineStart, to: seg.timelineEnd, scale: seg.speed / next } };
}

/**
 * MOVE segment `id` to position `toIndex` in the list (the others close up
 * around it). The timeline's length is unchanged, so nothing ripples: what is
 * placed in timeline time stays where it is, and what lives in source time
 * (captions, words, tracks) travels with its footage through the mapping.
 * @returns {{ edits } | null}
 */
export function moveSegment(edits, sourceDuration, id, toIndex) {
  const list = explicitEdits(edits, sourceDuration).segments.map(stored);
  const from = list.findIndex((seg) => seg.id === id);
  if (from === -1 || list.length < 2) return null;
  const to = Math.max(0, Math.min(list.length - 1, Math.round(toIndex)));
  if (to === from) return null;
  const [seg] = list.splice(from, 1);
  list.splice(to, 0, seg);
  return { edits: { segments: list } };
}

/**
 * A timeline moment after a ripple: before the edit point it stays; after it,
 * it moves by delta. Inside a removed stretch it lands on the edit point.
 */
export function rippleTime(t, { at, delta, from, to, scale }) {
  if (!Number.isFinite(t) || !delta) return t;
  // A stretch (a speed change): inside the piece, scaled with its footage.
  if (Number.isFinite(scale)) {
    if (t <= from + 1e-9) return t;
    if (t >= to - 1e-9) return t + delta;
    return from + (t - from) * scale;
  }
  if (delta > 0) return t >= at - 1e-9 ? t + delta : t;
  const end = at - delta;
  if (t <= at + 1e-9) return t;
  if (t >= end - 1e-9) return t + delta;
  return at;
}

/**
 * A timed item's span [start, end) after a ripple. Spanning the edit point it
 * is shortened (or lengthened) by the change. One lying wholly inside a
 * removed stretch is NOT discarded: it keeps its length and is placed at the
 * edit point, where the user can still see, move or delete it.
 */
export function rippleSpan(start, end, ripple) {
  let s = rippleTime(start, ripple);
  let e = rippleTime(end, ripple);
  if (!Number.isFinite(ripple.scale) && ripple.delta < 0 && e - s < 1e-6 && end - start > 1e-6) {
    s = ripple.at;
    e = ripple.at + (end - start);
  }
  return { start: s, end: e };
}

/**
 * REMOVE several stretches of the TIMELINE at once (silence removal: every
 * accepted pause in one go). Each [t0, t1) is cut out and the gap closed.
 * They are taken last first, so each one's place is still where it was
 * measured — removing a later stretch never moves an earlier one. Returns the
 * ripples in that order: applied one after another to what lives in timeline
 * time, they move it exactly as the cuts do.
 * @returns {{ edits, ripples: {at, delta}[] } | null}
 */
export function removeTimelineRanges(edits, sourceDuration, intervals) {
  let current = explicitEdits(edits, sourceDuration);
  const ripples = [];
  const sorted = (intervals || []).filter(([a, b]) => b - a > 1e-6).sort((x, y) => y[0] - x[0]);
  for (const [t0, t1] of sorted) {
    // Cut at both ends (an end within a sliver of an existing cut uses that cut).
    current = splitEditsAt(current, sourceDuration, t1)?.edits || current;
    current = splitEditsAt(current, sourceDuration, t0)?.edits || current;
    const segs = resolveSegments(current, sourceDuration);
    const gone = segs.filter((s) => s.timelineStart >= t0 - MIN_SEGMENT_SECONDS / 2 && s.timelineEnd <= t1 + MIN_SEGMENT_SECONDS / 2);
    if (!gone.length || gone.length === segs.length) continue;
    const at = gone[0].timelineStart;
    const length = gone.reduce((sum, s) => sum + (s.timelineEnd - s.timelineStart), 0);
    current = { segments: segs.filter((s) => !gone.includes(s)).map(stored) };
    ripples.push({ at, delta: -length });
  }
  return ripples.length ? { edits: current, ripples } : null;
}
