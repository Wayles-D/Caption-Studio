/**
 * HOW MUCH OF THE VIDEO A JOB COVERS: tracking an object (V2.9.38) and
 * segmenting it (V2.9.37). Each can run over a part — the default on
 * anything longer than WHOLE_BY_DEFAULT_SECONDS: a talking head needs its few
 * seconds, not the whole video — or the whole of it.
 *
 * One choice per job and object, keyed `track:<object>` or `segment:<track>`
 * (see trackSpanKey / segmentSpanKey). A part's ends are pinned with "Use
 * playhead" or typed; until then it starts at the playhead (tracking: at the
 * moment the object was picked) and runs DEFAULT_PART_SECONDS. Kept for the
 * session only: it is a choice about the next job, not part of the project.
 */
import { create } from 'zustand';

/** How long a part runs when only its start is set, in seconds. */
export const DEFAULT_PART_SECONDS = 5;

/** Anything this short is covered whole unless a part is chosen: a part would be most of it anyway. */
export const WHOLE_BY_DEFAULT_SECONDS = 10;

export const trackSpanKey = (objectKey) => `track:${objectKey}`;
export const segmentSpanKey = (trackKey) => `segment:${trackKey}`;

export const useSpanStore = create((set) => ({
  byKey: {}, // key → { whole: boolean|null, start: number|null, end: number|null } (null: not chosen yet)
  patch: (key, fields) => set((s) => ({
    byKey: { ...s.byKey, [key]: { whole: null, start: null, end: null, ...s.byKey[key], ...fields } }
  }))
}));

const fmt = (t) => `${t.toFixed(1)}s`;

/**
 * The part a job covers, worked out: { whole, start, end, error }.
 *
 * @param {object|null} choice   the stored choice
 * @param {object} bounds
 * @param {number} bounds.min, bounds.max   what can be covered (a track's ends; the video's)
 * @param {number} bounds.from   where an unset start goes (the playhead; the moment the object was picked)
 * @param {number} [bounds.anchor]  a moment the part must hold (tracking starts there)
 * @param {number} [bounds.minLength]  the shortest part
 * @returns `error`: why the part cannot be used, in plain words — or null
 */
export function resolveSpan(choice, { min, max, from, anchor = null, minLength = 0.2 }) {
  const c = choice || {};
  const whole = c.whole ?? (max - min <= WHOLE_BY_DEFAULT_SECONDS);
  const inside = (t) => Math.min(max, Math.max(min, t));
  const start = inside(c.start ?? from);
  const end = inside(c.end ?? start + DEFAULT_PART_SECONDS);
  let error = null;
  if (!whole) {
    if (end - start < minLength - 1e-6) error = 'To has to be later than From. Set To further on, or press Use playhead after moving the playhead.';
    else if (anchor != null && (anchor < start - 1e-6 || anchor > end + 1e-6)) {
      error = `The part has to include ${fmt(anchor)}, where the object was picked: tracking starts there. Move From or To, or pick the object again at another moment.`;
    }
  }
  return { whole, start, end, error };
}

/** The part to segment of a track (V2.9.37): inside the track, from the playhead. */
export function resolveSegmentSpan(choice, track, playhead) {
  if (!track) return { whole: true, start: 0, end: 0, error: null };
  return resolveSpan(choice, { min: track.startTime, max: track.endTime, from: playhead });
}

/** The part of the video to track an object over (V2.9.38): inside the video, from where it was picked, holding that moment. */
export function resolveTrackSpan(choice, pickedAt, duration) {
  if (!(duration > 0) || !Number.isFinite(pickedAt)) return { whole: true, start: 0, end: 0, error: null };
  return resolveSpan(choice, { min: 0, max: duration, from: pickedAt, anchor: pickedAt, minLength: 0.5 });
}
